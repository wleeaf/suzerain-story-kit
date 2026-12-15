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
 * memory list and the pictures too), "L:conversations" / "L:items" a list's order. `path` is where in the part (empty:
 * all of it); `v` the new value, or `del` when the field was removed. A list's order carries `order` (the gids in order)
 * and `removed` (the gids taken out).
 */
export interface Op {
  s: Stamp;
  root: string;
  path: Seg[];
  v?: unknown;
  del?: true;
  order?: string[];
  removed?: string[];
}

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
/** A path step to the element of an array named by its id or name: "@id:<id>", "@name:<name>". */
const keySeg = (f: 'id' | 'name', k: string) => `@${f}:${k}`;
function findSeg(arr: unknown[], seg: Seg): number {
  if (typeof seg === 'number') return seg < arr.length ? seg : -1;
  const m = /^@(id|name):([\s\S]*)$/.exec(seg);
  if (!m) return -1;
  return arr.findIndex(x => isObj(x) && x[m[1]] === m[2]);
}

/** The edits that make `a` into `b`, under `path`. Arrays whose elements keep their names and order are compared
 *  element by element (by name, or by place when they have none and keep their length); others are replaced whole. */
export function diff(a: unknown, b: unknown, path: Seg[] = [], out: Omit<Op, 's' | 'root'>[] = []): Omit<Op, 's' | 'root'>[] {
  if (a === b) return out;
  if (Array.isArray(a) && Array.isArray(b)) {
    const fa = keyField(a), fb = keyField(b);
    if (fa && fa === fb && a.length === b.length && a.every((x, i) => (x as any)[fa] === (b[i] as any)[fa])) {
      for (let i = 0; i < a.length; i++) diff(a[i], b[i], [...path, keySeg(fa, (a[i] as any)[fa])], out);
      return out;
    }
    if (!fa && !fb && a.length === b.length) {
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

// --- lists of parts ---

/** `base` in its order, each element of `other` that `base` lacks put in after the one before it in `other` (or first). */
export function mergeOrder<T>(base: T[], other: T[]): T[] {
  const out = [...base];
  const have = new Set(out);
  for (let i = 0; i < other.length; i++) {
    const x = other[i];
    if (have.has(x)) continue;
    let at = 0;
    for (let j = i - 1; j >= 0; j--) { const p = out.indexOf(other[j]); if (p >= 0) { at = p + 1; break; } }
    out.splice(at, 0, x);
    have.add(x);
  }
  return out;
}
/**
 * A list after another tab's order: the elements it removed go, the ones it added come in, and the order is its own
 * (`take`, its order is the later one) or this tab's.
 */
export function listAfter<T>(local: T[], remote: T[], removed: Set<T>, take: boolean): T[] {
  const l = local.filter(x => !removed.has(x)), r = remote.filter(x => !removed.has(x));
  return take ? mergeOrder(r, l) : mergeOrder(l, r);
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

/** An edit as the page applies it: list orders and new parts as this tab knows them. */
export interface Batch { n: number; ops: Op[] }

/**
 * A tab's side of the sync (kept by its worker): its clock, the stamp of every field edited since the project was opened,
 * and the edits its page was asked to apply and hasn't sent back yet.
 */
export class TabSync {
  clock = 0;
  readonly tab: string;
  /** The stamp of each field's value, by its path key. */
  stamps = new Map<string, Stamp>();
  /** The edits sent to the page, by path key, with the batch they went in. */
  private forwarded = new Map<string, { s: Stamp; batch: number }>();
  private batches = 0;
  /** The batch the page is sending back now, or 0. */
  echoing = 0;
  /** The edits of the last minute (this tab's and those it took), for a tab that opens or wakes. */
  log: { t: number; op: Op }[] = [];
  /** The last order taken of each list, for parts that arrive after their place. */
  lastOrder = new Map<string, Op>();

  constructor(tab: string) { this.tab = tab; }
  reset() { this.stamps.clear(); this.forwarded.clear(); this.log = []; this.lastOrder.clear(); this.echoing = 0; }

  private remember(op: Op, now: number) {
    this.log.push({ t: now, op });
    const cut = now - 60_000;
    let i = 0;
    while (i < this.log.length && (this.log[i].t < cut || this.log.length - i > 4000)) i++;
    if (i) this.log.splice(0, i);
  }
  /** The newest stamp held by a field at or around `path` (itself, the parts around it, or one inside it). */
  private newestRelated(root: string, path: Seg[]): { key: string; s: Stamp }[] {
    const key = pathKey(root, path);
    const out: { key: string; s: Stamp }[] = [];
    for (const k of ancestorsOrSelf(root, path)) { const s = this.stamps.get(k); if (s) out.push({ key: k, s }); }
    for (const [k, s] of this.stamps) if (k.startsWith(key + SEP)) out.push({ key: k, s });
    return out;
  }

  /** Stamps this tab's own edits (made by its page), to be sent to the others. */
  local(edits: Omit<Op, 's'>[], now = Date.now()): Op[] {
    const out: Op[] = [];
    for (const e of edits) {
      // a hybrid clock: never behind the clock of any edit seen, and otherwise the time, so that of two edits of a field
      // made at nearly the same moment in two tabs, the later one wins
      this.clock = Math.max(this.clock + 1, now);
      const op = { ...e, s: [this.clock, this.tab] as Stamp } as Op;
      const key = pathKey(op.root, op.path);
      // what was edited inside this field before is now part of it
      if (!op.order) for (const k of [...this.stamps.keys()]) if (k.startsWith(key + SEP)) this.stamps.delete(k);
      this.stamps.set(key, op.s);
      this.remember(op, now);
      out.push(op);
    }
    return out;
  }

  /**
   * Another tab's edits: the ones this tab takes, to be applied by its page (as batch `n`). A list's order is always
   * taken for the elements it adds and removes; its order only when it is the later one (`take`).
   */
  remote(ops: Op[], now = Date.now()): { n: number; ops: (Op & { take?: boolean })[] } {
    const taken: (Op & { take?: boolean })[] = [];
    for (const op of [...ops].sort((a, b) => (later(a.s, b.s) ? 1 : later(b.s, a.s) ? -1 : 0))) {
      if (op.s[0] > this.clock) this.clock = op.s[0];
      const key = pathKey(op.root, op.path);
      const had = this.stamps.get(key);
      if (had && same(had, op.s)) continue;   // had it already (a tab's catch-up)
      if (op.order) {
        const take = !had || later(op.s, had);
        if (take) this.stamps.set(key, op.s);
        this.lastOrder.set(op.root, op);
        taken.push({ ...op, take });
      } else {
        // a later edit of this field, or of a part around it, wins
        if (ancestorsOrSelf(op.root, op.path).some(k => { const s = this.stamps.get(k); return s && !later(op.s, s); })) continue;
        for (const k of [...this.stamps.keys()]) if (k.startsWith(key + SEP) && later(op.s, this.stamps.get(k)!)) this.stamps.delete(k);
        this.stamps.set(key, op.s);
        taken.push(op);
      }
      this.remember(op, now);
    }
    const n = ++this.batches;
    for (const op of taken) if (!op.order) this.forwarded.set(pathKey(op.root, op.path), { s: op.s, batch: n });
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
   * by diff of `old` and the new value of the part `root`). Those that come from the batch's edits are only taken in;
   * any other is this tab's own edit (`local`, to be sent). When the page applied an edit over a later one of this tab's
   * (both crossing on the way), the later one is put back (`fix`, a batch for the page).
   */
  echo(root: string, old: unknown, edits: Omit<Op, 's' | 'root'>[], now = Date.now()): { local: Op[]; fix: Op[] } {
    const own: Omit<Op, 's'>[] = [], fix: Op[] = [], fixed = new Set<string>();
    for (const e of edits) {
      const f = this.covering(root, e.path);
      if (!f) { own.push({ ...e, root }); continue; }
      // (a part new here: nothing of this tab's in it to put back)
      if (old === undefined) continue;
      for (const r of this.newestRelated(root, e.path)) {
        if (!later(r.s, f.s) || fixed.has(r.key)) continue;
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
  /** Batch `n` is applied: what it covered is now in the page. */
  done(n: number) {
    for (const [k, f] of this.forwarded) if (f.batch <= n) this.forwarded.delete(k);
    this.echoing = 0;
  }
  /** A batch of fixes (from echo) to send to the page. */
  fixBatch(ops: Op[]): Batch {
    const n = ++this.batches;
    for (const op of ops) this.forwarded.set(pathKey(op.root, op.path), { s: op.s, batch: n });
    return { n, ops };
  }
  /** The edits of the last minute, for a tab that just opened or woke. */
  recent(): Op[] { return this.log.map(l => l.op); }
}

/** The id of the i-th part of a list in a project saved without ids (by an older editor): every tab gives the same. */
export const loadGid = (proj: string, key: 'conversations' | 'items', i: number) => `${proj}.${key[0]}${i}`;

/** A new id, unique across tabs. */
export const newTabId = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
