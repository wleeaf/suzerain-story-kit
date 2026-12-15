// Live sync between the editor's tabs: every open tab shows the same project and takes edits, and an edit made in one
// appears in the others within a moment, without either tab losing its work.
//
// Each tab's build worker (build.worker.ts) keeps a copy of the project exactly as its page last sent it. When the page
// sends a part again (a conversation, an item, the project's own fields, the memory list, the pictures, a list's order),
// the worker compares it with its copy; what differs are this tab's own edits, each one a field (a path in the part) and
// its new value. Those go to the other tabs on a BroadcastChannel, each with a stamp (a Lamport clock and the tab's id).
//
// A tab takes another tab's edit unless it already has a later one for the same field (or for a part around it): last
// edit wins per field, never a whole project. Its page applies the edits it takes, and sends the parts back to the
// worker as for any change, marked as the echo of those edits, so they aren't sent on again. Should the page have
// applied an edit over a later one of its own (both crossing on the way), the worker puts its own back.
//
// Conversations and items are known across tabs by an id of their own (`gid`), kept beside the saved project (not in it:
// the project's text and the mod compiled from it are unchanged). Arrays whose elements carry an `id` (lines, options,
// sections) or a `name` (memory items, pictures) are followed by it, so an edit lands on the right line even when
// another tab moved it.
//
// Nothing here needs a browser: the tests use it as it is.

export type Seg = string | number;
/** When an edit was made: a hybrid clock (the time in ms, kept ahead of every edit seen), then the tab's id (so two
 *  tabs never tie). */
export type Stamp = [number, string];
export const later = (a: Stamp, b: Stamp) => (a[0] !== b[0] ? a[0] > b[0] : a[1] > b[1]);
const same = (a: Stamp, b: Stamp) => a[0] === b[0] && a[1] === b[1];

/**
 * One edit. `root` is the part: "c:<gid>" a conversation, "i:<gid>" an item, "t:<field>" a field of the project (the
 * memory list and the pictures too), "L:conversations" / "L:items" the list of conversations or items. `path` is where
 * in the part (empty: all of it); `v` the new value, or `del` when the field was removed; `lst` a change of the elements
 * of a list.
 */
export interface Op {
  s: Stamp;
  root: string;
  path: Seg[];
  v?: unknown;
  del?: true;
  lst?: ListChange;
}
/**
 * A change of the elements of a list whose elements are named (by id or name: conversations and items by their ids
 * across tabs, lines, options, sections, memory items, pictures): the elements it removed, and for the ones it added or
 * moved, their new places (`pos`) and, for the added ones, the elements (`add`) and when each was first added (`born`).
 *
 * Every element of a list has a place: a string, the list sorted by them (then by name). A place is kept per element and
 * the later one wins, so every tab that has the same changes has the same order, whatever order they came in. Two tabs
 * adding at the same spot at the same moment both keep both (their places differ by the tab); a move or an addition in
 * one tab and a move in another keep both; an element removed stays removed (an edit of it is dropped), unless it is
 * added again later. `order` is the list after the change, as the tab that made it has it (for its page).
 */
export interface ListChange { kf: 'id' | 'name'; order: string[]; removed: string[]; add: Record<string, unknown>; pos: Record<string, string>; born?: Record<string, Stamp> }
/** The version of what tabs send each other. Tabs of another version (one still open from before the site was updated)
 *  don't understand it, so each version talks on its own channels (syncChannel): bump it whenever an op, a ListChange
 *  or a message between tabs changes. */
export const SYNC_VERSION = 2;
export const syncChannel = (name: string) => `${name}.v${SYNC_VERSION}`;
/** Where a list's places are kept: apart from the list itself (an edit of an element isn't a change of the order). */
export const ORDER = '#order';

export const LIST_ROOT = { conversations: 'L:conversations', items: 'L:items' } as const;
export const elRoot = (key: 'conversations' | 'items', gid: string) => (key === 'conversations' ? 'c:' : 'i:') + gid;

// --- values ---

const isObj = (x: unknown): x is Record<string, any> => typeof x === 'object' && x !== null && !Array.isArray(x);

export function equal(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false;
  if (Array.isArray(a)) {
    if (!Array.isArray(b) || a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) if (!equal(a[i], b[i])) return false;
    return true;
  }
  if (Array.isArray(b)) return false;
  const ka = Object.keys(a as object), kb = Object.keys(b as object);
  if (ka.length !== kb.length) return false;
  for (const k of ka) if (!Object.prototype.hasOwnProperty.call(b, k) || !equal((a as any)[k], (b as any)[k])) return false;
  return true;
}

/** The field that names an array's elements ("id" or "name", each a string, all different), or '' if none does. */
function keyField(arr: unknown[]): '' | 'id' | 'name' {
  if (!arr.length) return '';
  for (const f of ['id', 'name'] as const) {
    const seen = new Set<string>();
    let ok = true;
    for (const x of arr) {
      const k = isObj(x) ? x[f] : undefined;
      if (typeof k !== 'string' || seen.has(k)) { ok = false; break; }
      seen.add(k);
    }
    if (ok) return f;
  }
  return '';
}
/** The field that names the elements of both arrays (either may be empty), or ''. */
function keyFieldOf(a: unknown[], b: unknown[]): '' | 'id' | 'name' {
  if (!a.length && !b.length) return '';
  for (const f of ['id', 'name'] as const) {
    const ok = (arr: unknown[]) => { const seen = new Set<string>(); for (const x of arr) { const k = isObj(x) ? x[f] : undefined; if (typeof k !== 'string' || seen.has(k)) return false; seen.add(k); } return true; };
    if (ok(a) && ok(b)) return f;
  }
  return '';
}
/** A path step to the element of an array named by its id or name: "@id:<id>", "@name:<name>". */
const keySeg = (f: 'id' | 'name', k: string) => `@${f}:${k}`;
function findSeg(arr: unknown[], seg: Seg): number {
  if (typeof seg === 'number') return seg < arr.length ? seg : -1;
  const m = /^@(id|name):([\s\S]*)$/.exec(seg);
  if (!m) return -1;
  return arr.findIndex(x => isObj(x) && x[m[1]] === m[2]);
}

/** The edits that make `a` into `b`, under `path`. Arrays whose elements are named (by id or name) are compared
 *  element by element, with their additions, removals and order as a ListChange; arrays without names element by
 *  element when they keep their length; others are replaced whole. */
export function diff(a: unknown, b: unknown, path: Seg[] = [], out: Omit<Op, 's' | 'root'>[] = []): Omit<Op, 's' | 'root'>[] {
  if (a === b) return out;
  if (Array.isArray(a) && Array.isArray(b)) {
    const f = keyFieldOf(a, b);
    if (f) {
      const ka = a.map(x => (x as any)[f] as string), kb = b.map(x => (x as any)[f] as string);
      const inA = new Map(a.map((x, i) => [ka[i], x]));
      if (ka.length !== kb.length || ka.some((k, i) => k !== kb[i])) {
        const inB = new Set(kb), add: Record<string, unknown> = {};
        b.forEach((x, i) => { if (!inA.has(kb[i])) add[kb[i]] = x; });
        out.push({ path, lst: { kf: f, order: kb, removed: ka.filter(k => !inB.has(k)), add, pos: {} } });
      }
      b.forEach((x, i) => { if (inA.has(kb[i])) diff(inA.get(kb[i]), x, [...path, keySeg(f, kb[i])], out); });
      return out;
    }
    if (!keyField(a) && !keyField(b) && a.length === b.length) {
      for (let i = 0; i < a.length; i++) diff(a[i], b[i], [...path, i], out);
      return out;
    }
    if (!equal(a, b)) out.push({ path, v: b });
    return out;
  }
  if (isObj(a) && isObj(b)) {
    for (const k of Object.keys(b)) {
      if (!Object.prototype.hasOwnProperty.call(a, k)) { if (b[k] !== undefined) out.push({ path: [...path, k], v: b[k] }); }
      else diff(a[k], b[k], [...path, k], out);
    }
    for (const k of Object.keys(a)) if (!Object.prototype.hasOwnProperty.call(b, k) && a[k] !== undefined) out.push({ path: [...path, k], del: true });
    return out;
  }
  if (!equal(a, b)) out.push({ path, v: b });
  return out;
}

/** The value at `path` in `x` (undefined when it isn't there). */
export function getAt(x: unknown, path: Seg[]): unknown {
  let cur: any = x;
  for (const seg of path) {
    if (Array.isArray(cur)) { const i = findSeg(cur, seg); if (i < 0) return undefined; cur = cur[i]; }
    else if (isObj(cur)) cur = cur[String(seg)];
    else return undefined;
  }
  return cur;
}

/**
 * Makes `target` equal to `value` by changing only what differs (so a reactive page redraws only that). Objects and
 * arrays keep their identity when both sides are of the same kind.
 */
export function assign(target: any, value: any): boolean {
  if (Array.isArray(target) && Array.isArray(value)) {
    const f = keyField(target), g = keyField(value);
    if (target.length === value.length && (!f || (f === g && target.every((x: any, i: number) => x[f] === value[i][f])))) {
      for (let i = 0; i < value.length; i++) setChild(target, i, value[i]);
    } else target.splice(0, target.length, ...value);
    return true;
  }
  if (isObj(target) && isObj(value)) {
    for (const k of Object.keys(value)) setChild(target, k, value[k]);
    for (const k of Object.keys(target)) if (!Object.prototype.hasOwnProperty.call(value, k)) delete target[k];
    return true;
  }
  return false;
}
function setChild(parent: any, k: string | number, v: any) {
  const cur = parent[k];
  if (equal(cur, v)) return;
  if (typeof cur === 'object' && cur !== null && typeof v === 'object' && v !== null && Array.isArray(cur) === Array.isArray(v) && assign(cur, v)) return;
  parent[k] = v;
}

/** Applies an edit at `path` in `x` (in place). False when the place isn't there (its part was removed, say). */
export function setAt(x: any, path: Seg[], v: unknown, del = false): boolean {
  if (!path.length) return assign(x, v);
  let cur: any = x;
  for (let i = 0; i < path.length - 1; i++) {
    const seg = path[i];
    if (Array.isArray(cur)) { const j = findSeg(cur, seg); if (j < 0) return false; cur = cur[j]; }
    else if (isObj(cur)) cur = cur[String(seg)];
    else return false;
    if (typeof cur !== 'object' || cur === null) return false;
  }
  const last = path[path.length - 1];
  if (Array.isArray(cur)) {
    const j = findSeg(cur, last);
    if (j < 0) return false;
    if (del) cur.splice(j, 1); else setChild(cur, j, v);
    return true;
  }
  if (!isObj(cur)) return false;
  if (del) delete cur[String(last)]; else setChild(cur, String(last), v);
  return true;
}

/** The elements of `b` that moved from where they were in `a`: all but a longest run kept in the same order. */
export function movedKeys<K>(a: K[], b: K[]): K[] {
  const at = new Map(a.map((k, i) => [k, i]));
  const common = b.filter(k => at.has(k));
  const seq = common.map(k => at.get(k)!);
  // longest increasing subsequence of their old places (patience sorting)
  const tails: number[] = [], tailAt: number[] = [], prev: number[] = [];
  for (let i = 0; i < seq.length; i++) {
    let lo = 0, hi = tails.length;
    while (lo < hi) { const m = (lo + hi) >> 1; if (tails[m] < seq[i]) lo = m + 1; else hi = m; }
    tails[lo] = seq[i]; tailAt[lo] = i; prev[i] = lo > 0 ? tailAt[lo - 1] : -1;
  }
  const keep = new Set<number>();
  for (let i = tails.length ? tailAt[tails.length - 1] : -1; i >= 0; i = prev[i]) keep.add(i);
  return common.filter((_, i) => !keep.has(i));
}

// --- places in a list ---

const DIGITS = '0123456789abcdefghijklmnopqrstuvwxyz';
/** A place between `a` and `b` (strings of base-36 digits; '' for no bound), ending with `tag` (so that two tabs
 *  placing at the same spot don't get the same place). */
export function between(a: string, b: string, tag = ''): string {
  let out = '', upper = b !== '';
  for (let i = 0; ; i++) {
    const da = i < a.length ? DIGITS.indexOf(a[i]) : 0;
    const db = upper && i < b.length ? DIGITS.indexOf(b[i]) : 36;
    if (db - da > 1) return out + DIGITS[(da + db) >> 1] + tag;
    out += DIGITS[da];
    if (da < db) upper = false;   // below b from here on
  }
}
/** The places of a list as first seen (the same in every tab for the same list). */
export function firstPlaces(n: number): string[] {
  const w = Math.max(2, (n + 1).toString(36).length + 1);
  return Array.from({ length: n }, (_, i) => ((i + 1) * 36).toString(36).padStart(w, '0'));
}

interface Place { pos: string; s: Stamp; gone?: Stamp; born?: Stamp }
const ZERO: Stamp = [0, ''];
const removedNow = (p: Place) => !!p.gone && (!p.born || !later(p.born, p.gone));
/** A list's elements with their places, and the list they make. */
export class Places {
  m = new Map<string, Place>();
  constructor(keys: string[] = []) { const ps = firstPlaces(keys.length); keys.forEach((k, i) => this.m.set(k, { pos: ps[i], s: ZERO })); }
  order(): string[] {
    const ks: string[] = [];
    for (const [k, p] of this.m) if (!removedNow(p)) ks.push(k);
    return ks.sort((x, y) => { const a = this.m.get(x)!.pos, b = this.m.get(y)!.pos; return a < b ? -1 : a > b ? 1 : x < y ? -1 : x > y ? 1 : 0; });
  }
  /** Places for the elements this tab added or moved (`place`), so that the list is `order`. */
  placeFor(order: string[], place: Set<string>, tag: string): Record<string, string> {
    const out: Record<string, string> = {};
    const posOf = (k: string) => out[k] ?? this.m.get(k)?.pos;
    for (let i = 0; i < order.length; i++) {
      const k = order[i];
      if (!place.has(k)) continue;
      const a = i > 0 ? posOf(order[i - 1]) ?? '' : '';
      let b = '';
      for (let j = i + 1; j < order.length; j++) if (!place.has(order[j])) { b = this.m.get(order[j])?.pos ?? ''; break; }
      out[k] = between(a, b !== '' && b <= a ? '' : b, tag);
    }
    return out;
  }
  /** Takes a change (this tab's or another's): what it changed of each element, unless that element has a later one. */
  take(ch: ListChange, s: Stamp): { add: Record<string, unknown>; removed: string[] } {
    const add: Record<string, unknown> = {}, removed: string[] = [];
    for (const k of ch.removed) {
      const p = this.m.get(k);
      if (!p) { this.m.set(k, { pos: '', s: ZERO, gone: s }); removed.push(k); continue; }
      if (!p.gone || later(s, p.gone)) p.gone = s;
      if (removedNow(p)) removed.push(k);
    }
    for (const [k, pos] of Object.entries(ch.pos)) {
      let p = this.m.get(k);
      const born = Object.prototype.hasOwnProperty.call(ch.add, k) ? ch.born?.[k] ?? s : undefined;
      if (!p) { p = { pos, s: ZERO }; this.m.set(k, p); }
      if (born && (!p.born || later(born, p.born))) p.born = born;
      if (later(s, p.s)) { p.pos = pos; p.s = s; }
      if (born && !removedNow(p)) add[k] = ch.add[k];
    }
    return { add, removed };
  }
  bornOf(k: string): Stamp | undefined { return this.m.get(k)?.born; }
}

/**
 * Applies another tab's change of a list to an array (in place, keeping the elements it keeps): the elements in
 * `ch.order` (those here, and the added ones), then those it doesn't know yet (this tab's newest), each after the one
 * before it here. The removed ones go.
 */
export function applyList(arr: any[], ch: { kf: string; order: string[]; removed: string[]; add: Record<string, unknown> }) {
  const key = (x: any) => (isObj(x) ? x[ch.kf] : undefined);
  const have = new Map<string, any>();
  for (const x of arr) { const k = key(x); if (typeof k === 'string') have.set(k, x); }
  const local = arr.map(key) as string[];
  const next = withExtras(ch.order.filter(k => have.has(k) || Object.prototype.hasOwnProperty.call(ch.add, k)), local, new Set(ch.removed));
  if (next.length === local.length && next.every((k, i) => k === local[i])) return;
  arr.splice(0, arr.length, ...next.map(k => (have.has(k) ? have.get(k) : structuredClone(ch.add[k]))));
}
/** `order`, then each element of `local` it lacks (and not removed) after the one before it in `local` (or first). */
export function withExtras<K>(order: K[], local: K[], removed: Set<K>): K[] {
  const out = [...order];
  const has = new Set(out);
  for (let i = 0; i < local.length; i++) {
    const k = local[i];
    if (has.has(k) || removed.has(k)) continue;
    let at = 0;
    for (let j = i - 1; j >= 0; j--) { const p = out.indexOf(local[j]); if (p >= 0) { at = p + 1; break; } }
    out.splice(at, 0, k);
    has.add(k);
  }
  return out;
}
/** Applies an edit at `path` in `x`: a value, a removal or a change of a list. False when its place is gone. */
export function applyOp(x: any, op: { path: Seg[]; v?: unknown; del?: true; lst?: ListChange }): boolean {
  if (op.lst) {
    const arr = getAt(x, op.path);
    if (!Array.isArray(arr)) return false;
    applyList(arr, op.lst);
    return true;
  }
  return setAt(x, op.path, op.v, !!op.del);
}

// --- a tab's stamps ---

const SEP = '\u0001';
export const pathKey = (root: string, path: Seg[]) => (path.length ? root + SEP + path.join(SEP) : root);
const ancestorsOrSelf = (root: string, path: Seg[]) => {
  const out = [root];
  let k = root;
  for (const seg of path) { k += SEP + seg; out.push(k); }
  return out;
};
const orderKey = (root: string, path: Seg[]) => pathKey(root, [...path, ORDER]);
const sameList = (a: string[], b: string[]) => a.length === b.length && a.every((x, i) => x === b[i]);
/** Two lists in the same order, as far as both have the elements (the page may lack one whose element hasn't come). */
const sameOrder = (want: string[], have: string[]) => {
  const h = new Set(have), w = new Set(want);
  return sameList(want.filter(k => h.has(k)), have.filter(k => w.has(k)));
};

/** An edit as the page applies it. */
export interface Batch { n: number; ops: Op[] }

/** A list as the tab has it now (its elements' names, in order), for the places of a list seen for the first time. */
export type BaseOf = (root: string, path: Seg[], kf: string) => string[] | undefined;

/**
 * A tab's side of the sync (kept by its worker): its clock, the stamp of every field edited since the project was opened,
 * the places of the lists edited, and the edits its page was asked to apply and hasn't sent back yet.
 */
export class TabSync {
  clock = 0;
  readonly tab: string;
  /** Short and unique to the tab: the end of the places it makes. */
  private readonly tag: string;
  /** The stamp of each field's value, by its path key. */
  stamps = new Map<string, Stamp>();
  /** The places of each list edited, by its order key. */
  places = new Map<string, { root: string; path: Seg[]; kf: 'id' | 'name'; p: Places }>();
  /** The edits sent to the page, by path key, with the batch they went in. */
  private forwarded = new Map<string, { s: Stamp; batch: number }>();
  private batches = 0;
  /** The batch the page is sending back now, or 0. */
  echoing = 0;
  /** The edits of the last minute (this tab's and those it took), for a tab that opens or wakes. */
  log: { t: number; op: Op }[] = [];
  /** The list as the tab has it now (see BaseOf); set by the worker. */
  baseOf: BaseOf = () => undefined;

  constructor(tab: string) { this.tab = tab; this.tag = tab.replace(/[^0-9a-z]/g, '').slice(0, 4) || 'x'; }
  reset() { this.stamps.clear(); this.forwarded.clear(); this.log = []; this.places.clear(); this.echoing = 0; }

  private remember(op: Op, now: number) {
    this.log.push({ t: now, op });
    const cut = now - 60_000;
    let i = 0;
    while (i < this.log.length && (this.log[i].t < cut || this.log.length - i > 4000)) i++;
    if (i) this.log.splice(0, i);
  }
  /** The places of a list (made from the list as it is, the first time). */
  placesOf(root: string, path: Seg[], kf: 'id' | 'name', base?: string[]): Places {
    const k = orderKey(root, path);
    let e = this.places.get(k);
    if (!e) { e = { root, path, kf, p: new Places(base ?? this.baseOf(root, path, kf) ?? []) }; this.places.set(k, e); }
    return e.p;
  }
  /** The list a list's places make, for the page (what it should have). */
  orderOf(root: string, path: Seg[]): string[] | undefined { return this.places.get(orderKey(root, path))?.p.order(); }
  /** The fields edited at or around `path` (itself, the parts around it, or one inside it). */
  private newestRelated(root: string, path: Seg[]): { key: string; s: Stamp }[] {
    const key = pathKey(root, path);
    const out: { key: string; s: Stamp }[] = [];
    for (const k of ancestorsOrSelf(root, path)) { const s = this.stamps.get(k); if (s) out.push({ key: k, s }); }
    for (const [k, s] of this.stamps) if (k.startsWith(key + SEP)) out.push({ key: k, s });
    return out;
  }

  /**
   * Stamps this tab's own edits (made by its page), to be sent to the others. A list's change comes from diff as its
   * new order, removals and additions (`lst` without `pos`); `base` is the list before it (for its places, the first
   * time). Its moved and added elements get their places here.
   */
  local(edits: (Omit<Op, 's' | 'lst'> & { lst?: Omit<ListChange, 'pos'> & { pos?: Record<string, string> }; base?: string[] })[], now = Date.now()): Op[] {
    const out: Op[] = [];
    for (const { base, ...e } of edits) {
      // a hybrid clock: never behind the clock of any edit seen, and otherwise the time, so that of two edits of a field
      // made at nearly the same moment in two tabs, the later one wins
      this.clock = Math.max(this.clock + 1, now);
      const s: Stamp = [this.clock, this.tab];
      let op: Op;
      if (e.lst) {
        const pl = this.placesOf(e.root, e.path, e.lst.kf, base);
        const was = pl.order(), wasSet = new Set(was);
        const place = new Set([...movedKeys(was, e.lst.order), ...e.lst.order.filter(k => !wasSet.has(k))]);
        const gone = new Set(e.lst.order);
        const removed = [...new Set([...e.lst.removed, ...was.filter(k => !gone.has(k))])];
        const lst: ListChange = { kf: e.lst.kf, order: e.lst.order, removed, add: e.lst.add, pos: pl.placeFor(e.lst.order, place, this.tag) };
        const born: Record<string, Stamp> = {};
        for (const k of Object.keys(lst.add)) { const b = pl.bornOf(k); born[k] = b && !removedOf(pl, k) ? b : s; }
        lst.born = born;
        pl.take(lst, s);
        op = { s, root: e.root, path: e.path, lst };
        this.stamps.set(orderKey(e.root, e.path), s);
      } else {
        op = { ...e, s } as Op;
        const key = pathKey(op.root, op.path);
        // what was edited inside this field before is now part of it (a list's places too)
        for (const k of [...this.stamps.keys()]) if (k.startsWith(key + SEP)) this.stamps.delete(k);
        for (const k of [...this.places.keys()]) if (k.startsWith(key + SEP)) this.places.delete(k);
        this.stamps.set(key, s);
      }
      this.remember(op, now);
      out.push(op);
    }
    return out;
  }

  /**
   * Another tab's edits: the ones this tab takes, to be applied by its page (as batch `n`). A list's change comes out as
   * the list this tab should now have (`order`), with the elements to add and to remove.
   */
  remote(ops: Op[], now = Date.now()): { n: number; ops: Op[] } {
    const taken: Op[] = [];
    for (const op of [...ops].sort((a, b) => (later(a.s, b.s) ? 1 : later(b.s, a.s) ? -1 : 0))) {
      if (op.s[0] > this.clock) this.clock = op.s[0];
      if (op.lst) {
        const ok = orderKey(op.root, op.path);
        const had = this.stamps.get(ok);
        if (had && same(had, op.s)) continue;   // had it already (a tab's catch-up)
        // the list replaced whole later (or a part around it) wins
        if (ancestorsOrSelf(op.root, op.path).some(k => { const s = this.stamps.get(k); return s && later(s, op.s); })) continue;
        // (a list this tab doesn't have: its part was removed here)
        let base: string[] | undefined;
        if (!this.places.has(ok) && !(base = this.baseOf(op.root, op.path, op.lst.kf))) continue;
        if (!had || later(op.s, had)) this.stamps.set(ok, op.s);
        const pl = this.placesOf(op.root, op.path, op.lst.kf, base);
        const r = pl.take(op.lst, op.s);
        taken.push({ ...op, lst: { ...op.lst, order: pl.order(), removed: r.removed, add: r.add } });
      } else {
        const key = pathKey(op.root, op.path);
        const had = this.stamps.get(key);
        if (had && same(had, op.s)) continue;
        // a part removed from its list (conversations, items) stays removed
        if (!op.path.length && /^[ci]:/.test(op.root)) {
          const pl = this.places.get(orderKey(op.root[0] === 'c' ? LIST_ROOT.conversations : LIST_ROOT.items, []))?.p;
          const p = pl?.m.get(op.root.slice(2));
          if (p && removedNow(p)) continue;
        }
        // a later edit of this field, or of a part around it, wins
        if (ancestorsOrSelf(op.root, op.path).some(k => { const s = this.stamps.get(k); return s && !later(op.s, s); })) continue;
        for (const k of [...this.stamps.keys()]) if (k.startsWith(key + SEP) && later(op.s, this.stamps.get(k)!)) this.stamps.delete(k);
        for (const k of [...this.places.keys()]) if (k.startsWith(key + SEP)) this.places.delete(k);
        this.stamps.set(key, op.s);
        taken.push(op);
      }
      this.remember(op, now);
    }
    const n = ++this.batches;
    for (const op of taken) this.forwarded.set(op.lst ? orderKey(op.root, op.path) : pathKey(op.root, op.path), { s: op.s, batch: n });
    return { n, ops: taken };
  }

  /** The edit sent to the page that covers `path` in `root` (itself or a part around it), if any. */
  private covering(root: string, path: Seg[]) {
    const ks = ancestorsOrSelf(root, path);
    for (let i = ks.length - 1; i >= 0; i--) { const f = this.forwarded.get(ks[i]); if (f) return f; }
    return undefined;
  }

  /**
   * What the page sent back while applying batch `this.echoing`: the differences from the worker's copy (`edits`, made
   * by diff of `old` and the new value `value` of the part `root`). Those that come from the batch's edits are only
   * taken in; any other is this tab's own edit (`local`, to be sent). When the page applied an edit over a later one of
   * this tab's (both crossing on the way), or its list isn't in the order its places make, that is put right (`fix`, a
   * batch for the page).
   */
  echo(root: string, old: unknown, value: unknown, edits: Omit<Op, 's' | 'root'>[], now = Date.now()): { local: Op[]; fix: Op[] } {
    const own: Parameters<TabSync['local']>[0] = [], fix: Op[] = [], fixed = new Set<string>();
    for (const e of edits) {
      if (e.lst) {
        const f = this.forwarded.get(orderKey(root, e.path)) ?? this.covering(root, e.path);
        if (!f) { own.push({ ...e, root, base: (getAt(old, e.path) as any[] | undefined)?.map(x => x?.[e.lst!.kf]) }); continue; }
        const want = this.orderOf(root, e.path);
        if (want && !sameOrder(want, e.lst.order)) fix.push({ s: f.s, root, path: e.path, lst: { kf: e.lst.kf, order: want, removed: [], add: {}, pos: {} } });
        continue;
      }
      const f = this.covering(root, e.path);
      if (!f) { own.push({ ...e, root }); continue; }
      // (a part new here: nothing of this tab's in it to put back)
      if (old === undefined) continue;
      for (const r of this.newestRelated(root, e.path)) {
        if (!later(r.s, f.s) || fixed.has(r.key) || r.key.includes(SEP + ORDER)) continue;
        // a later edit sent to the page too (in this batch or one after) is applied by the page anyway
        const fw = this.forwarded.get(r.key);
        if (fw && same(fw.s, r.s)) continue;
        fixed.add(r.key);
        const path = r.key === root ? [] : r.key.slice(root.length + 1).split(SEP).map(s => (/^\d+$/.test(s) ? Number(s) : s));
        const v = getAt(old, path);
        fix.push(v === undefined ? { s: r.s, root, path, del: true } : { s: r.s, root, path, v });
      }
    }
    return { local: this.local(own, now), fix };
  }
  /** A list of parts (conversations, items) as the page has it after applying a batch: put right if it isn't in the
   *  order its places make. */
  echoOrder(root: string, order: string[]): Op[] {
    const want = this.orderOf(root, []);
    if (!want || sameOrder(want, order)) return [];
    return [{ s: this.stamps.get(orderKey(root, [])) ?? [this.clock, this.tab], root, path: [], lst: { kf: 'id', order: want, removed: [], add: {}, pos: {} } }];
  }
  /** Batch `n` is applied: what it covered is now in the page. */
  done(n: number) {
    for (const [k, f] of this.forwarded) if (f.batch <= n) this.forwarded.delete(k);
    this.echoing = 0;
  }
  /** A batch of fixes (from echo) to send to the page. */
  fixBatch(ops: Op[]): Batch {
    const n = ++this.batches;
    for (const op of ops) this.forwarded.set(op.lst ? orderKey(op.root, op.path) : pathKey(op.root, op.path), { s: op.s, batch: n });
    return { n, ops };
  }
  /** The edits of the last minute, for a tab that just opened or woke, and the places of the lists edited. */
  recent(): Op[] { return this.log.map(l => l.op); }
  placesNow(): [string, { root: string; path: Seg[]; kf: 'id' | 'name'; m: [string, Place][] }][] {
    return [...this.places].map(([k, e]) => [k, { root: e.root, path: e.path, kf: e.kf, m: [...e.p.m] }]);
  }
  /** Takes another tab's places (a tab just opened or woke): the lists they make, for the page. */
  adoptPlaces(list: ReturnType<TabSync['placesNow']>): Op[] {
    const out: Op[] = [];
    for (const [k, e] of list) {
      const p = new Places();
      p.m = new Map(e.m);
      this.places.set(k, { root: e.root, path: e.path, kf: e.kf, p });
      out.push({ s: [this.clock, this.tab], root: e.root, path: e.path, lst: { kf: e.kf, order: p.order(), removed: [], add: {}, pos: {} } });
    }
    return out;
  }
}
const removedOf = (pl: Places, k: string) => { const p = pl.m.get(k); return !!p && removedNow(p); };

/** The id of the i-th part of a list in a project saved without ids (by an older editor): every tab gives the same. */
export const loadGid = (proj: string, key: 'conversations' | 'items', i: number) => `${proj}.${key[0]}${i}`;

/** A new id, unique across tabs. */
export const newTabId = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
