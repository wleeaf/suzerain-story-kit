// Undo and redo for the whole project. Nothing here needs a browser: the page's side (lib/history.svelte.ts) feeds it
// the project's parts as the build sync copies them (lib/sync.svelte.ts), and the tests use it as it is.
//
// The project is followed in parts, as the sync sends it: each conversation and each item, the project's own fields
// ("top"), the memory list and the pictures, and the order of the two lists. Of each part the history keeps its last
// copy (the "shadow", the plain copy the sync made anyway: its texts are the project's own strings, not copies of them).
// A step is what changed between two shadows: for a part, the edits that make the old copy into the new one and back
// (lib/tabsync.ts diff: a field and its value, so another tab's edit of another field of the same part stays when a
// step is taken back); for a list, its elements before and after. A big project is never copied whole for a step.
//
// A step is one meaningful change: what one action changed together (a click that adds, deletes or reorders; a rename
// with its references), or a burst of typing in one field (until a pause, or another field). A step taken back that
// brings back a conversation or an item brings back a copy of it, as it was; the history follows the copy from then on.
import { applyOp, diff, equal, withExtras } from './tabsync.ts';

export type ListKey = 'conversations' | 'items';
/** A part: an element of a list (the conversation or item itself), or the project's own fields, its memory list or its
 *  pictures, by name. */
export type Part = object | 'top' | 'variables' | 'images' | 'audio';
export type Edit = ReturnType<typeof diff>[number];

interface Content { part: Part; fwd: Edit[]; back: Edit[] }
interface ListMove { key: ListKey; before: object[]; after: object[] }
export interface Step {
  content: Content[];
  lists: ListMove[];
  /** The text field typed in, for a burst of typing. */
  field: string | null;
  /** More than the typing: what leaving the field changed too (a title's rename). The browser's own undo in the field
   *  can't take that back, so the history does. */
  mixed?: boolean;
  /** Roughly how much memory it holds. */
  size: number;
  /** A project opened in place of another: the other one, whole (swapped on each undo and redo). */
  project?: { other: unknown };
}

/** What a change is: the action (`tick`: all changes made in one go are one step), the text field it was typed in, and
 *  whether it is the browser's own undo or redo in that field, or the field's change (it was left, or Enter pressed). */
export interface Ctx { tick: number; field: string | null; native?: 'undo' | 'redo' | null; join?: boolean }

/** The page's project, as a step changes it. */
export interface Host {
  /** Applies edits to a part of the live project. */
  edit(part: Part, edits: Edit[]): void;
  /** A list of the live project. */
  list(key: ListKey): object[];
  /** Puts a list in this order: its own elements, and copies brought back; returns the live elements. */
  setList(key: ListKey, els: (object | Revive)[]): object[];
  /** Puts another project in place of this one (a plain copy); returns a plain copy of the one it replaces. */
  swap?(other: unknown): unknown;
}

/** An element a step brings back, as a plain copy for the page to put in its list. */
export class Revive { value: unknown; constructor(value: unknown) { this.value = value; } }

const clone = <T>(x: T): T => (x === undefined ? x : structuredClone(x));

/** Roughly the memory a value holds (its texts' lengths and a little per object), at most `cap`. */
export function sizeOf(x: unknown, cap = Infinity): number {
  let n = 0;
  const walk = (v: unknown) => {
    if (n > cap) return;
    if (typeof v === 'string') n += v.length + 16;
    else if (Array.isArray(v)) { n += 16 + v.length * 8; for (const y of v) walk(y); }
    else if (v && typeof v === 'object') { n += 32; for (const k in v) { n += 16 + k.length; walk((v as any)[k]); } }
    else n += 8;
  };
  walk(x);
  return n;
}

export interface HistoryOptions { maxSteps?: number; maxBytes?: number; pause?: number; now?: () => number }

export class History {
  undo: Step[] = [];
  redo: Step[] = [];
  /** Changes noted while quiet > 0 aren't the writer's own (another tab's, or a step taken back): followed, not kept. */
  quiet = 0;
  readonly maxSteps: number;
  readonly maxBytes: number;
  readonly pause: number;
  private now: () => number;
  private els = new WeakMap<object, unknown>();
  private named = new Map<string, unknown>();
  private orders = new Map<ListKey, object[]>();
  private pending: { tick: number; field: string | null; at: number; bases: Map<Part, unknown>; lists: Map<ListKey, object[]>; mixed?: boolean } | null = null;
  /** The next reset keeps the steps (a project swapped by a step). */
  private keep = false;
  /** Changes since the last reset or step (for the page: the buttons). */
  version = 0;

  constructor(o: HistoryOptions = {}) {
    this.maxSteps = o.maxSteps ?? 300;
    this.maxBytes = o.maxBytes ?? 40e6;
    this.pause = o.pause ?? 1000;
    this.now = o.now ?? (() => Date.now());
  }

  /** Another project is given (opened, started, loaded): the steps of the one before don't apply to it. */
  reset() {
    this.els = new WeakMap();
    this.named.clear();
    this.orders.clear();
    this.pending = null;
    if (this.keep) this.keep = false;
    else { this.undo = []; this.redo = []; }
    this.version++;
  }

  get canUndo() { return !!this.pending || this.undo.length > 0; }
  get canRedo() { return !this.pending && this.redo.length > 0; }
  /** Whether the last change is typing in this field (the browser's own undo in it then takes back the same). */
  typingOnTop(field: string): boolean {
    const s = this.pending ?? this.undo.at(-1);
    return !!s && s.field === field && !s.mixed;
  }
  /** Whether the next step to redo is typing in this field (the browser's own redo in it then brings back the same).
   *  Typing still open in that field doesn't stand in the way: it is what the browser's undo left (nativeUndo). */
  redoTyping(field: string): boolean {
    const s = this.redo.at(-1);
    return (!this.pending || (this.pending.field === field && !this.pending.mixed && !this.pending.lists.size)) && !!s && s.field === field && !s.mixed;
  }

  private shadow(part: Part): unknown { return typeof part === 'string' ? this.named.get(part) : this.els.get(part); }
  private setShadow(part: Part, v: unknown) { if (typeof part === 'string') this.named.set(part, v); else this.els.set(part, v); }

  /** A part as it is now, first seen or changed by someone else: followed, not a step. */
  seen(part: Part, value: unknown) {
    if (this.pending?.bases.has(part)) this.commit();
    this.setShadow(part, value);
  }
  seenList(key: ListKey, els: object[]) {
    if (this.pending?.lists.has(key)) this.commit();
    this.orders.set(key, [...els]);
  }

  /** A part changed (its new plain copy). */
  note(part: Part, value: unknown, ctx: Ctx) {
    const had = this.shadow(part);
    if (this.quiet || had === undefined) { this.seen(part, value); return; }
    if (ctx.native && ctx.field && (ctx.native === 'undo' ? this.nativeUndo(part, value, ctx) : this.nativeRedo(part, value, ctx.field))) { this.version++; return; }
    this.open(ctx);
    const p = this.pending!;
    if (!p.bases.has(part)) p.bases.set(part, had);
    if (ctx.join) p.mixed = true;
    this.setShadow(part, value);
    this.redo = [];
    this.version++;
  }
  /** A list's elements changed (added, removed or moved). */
  noteList(key: ListKey, els: object[], ctx: Ctx) {
    const had = this.orders.get(key);
    if (this.quiet || had === undefined) { this.seenList(key, els); return; }
    if (had.length === els.length && had.every((x, i) => x === els[i])) return;
    this.open(ctx);
    const p = this.pending!;
    if (!p.lists.has(key)) p.lists.set(key, had);
    if (ctx.join) p.mixed = true;
    this.orders.set(key, [...els]);
    this.redo = [];
    this.version++;
  }

  /** The step the change belongs to: the open one (the same action, or more typing in its field), or a new one. */
  private open(ctx: Ctx) {
    const p = this.pending, now = this.now();
    if (p) {
      if (p.tick === ctx.tick || (ctx.field !== null && p.field === ctx.field && (ctx.join || now - p.at <= this.pause))) { p.at = now; p.tick = ctx.tick; return; }
      this.commit();
    }
    // the field left just after a pause in its typing (a title's rename follows it): the same step as that typing
    const top = this.undo.at(-1);
    if (ctx.join && ctx.field !== null && top && top.field === ctx.field && !top.project) { this.reopen(top, ctx); return; }
    this.pending = { tick: ctx.tick, field: ctx.field, at: now, bases: new Map(), lists: new Map() };
  }
  /** Takes the last step back into the open one (its parts as they were before it). */
  private reopen(top: Step, ctx: Ctx) {
    this.undo.pop();
    const bases = new Map<Part, unknown>(), lists = new Map<ListKey, object[]>();
    for (const c of top.content) bases.set(c.part, this.before(c.part, c.back));
    for (const l of top.lists) lists.set(l.key, l.before);
    this.pending = { tick: ctx.tick, field: top.field, at: this.now(), bases, lists, mixed: top.mixed };
  }
  /** A part as it was before edits that are now in it (`back` takes them back). */
  private before(part: Part, back: Edit[]): unknown {
    const v = clone(this.shadow(part));
    for (const e of back) applyOp(v, clone(e));
    return v;
  }

  /**
   * The browser's own undo in a text field: when it takes back typing that the last steps hold (typing in that field),
   * those steps are taken back too (kept for redo when it lands where one of them started), so that the next undo, once
   * the field has nothing left to take back, takes back what came before them, not this.
   */
  private nativeUndo(part: Part, value: unknown, ctx: Ctx): boolean {
    this.commit();
    let state = clone(this.shadow(part)), last = -1, base: unknown;
    for (let i = this.undo.length - 1; i >= 0; i--) {
      const s = this.undo[i];
      if (s.field !== ctx.field || s.mixed || s.project || s.lists.length || s.content.length !== 1 || s.content[0].part !== part) break;
      for (const e of s.content[0].back) applyOp(state, clone(e));
      last = i; base = clone(state);
      if (equal(state, value)) { this.redo.push(...this.undo.splice(i).reverse()); this.setShadow(part, value); return true; }
    }
    if (last < 0) return false;
    // back to somewhere inside those steps: they become one, open again from where the first of them started, and
    // what the browser took back is a step to redo (its own redo brings it back: nativeRedo)
    this.undo.splice(last);
    this.pushRedo(this.typingStep(part, ctx.field!, value, this.shadow(part)));
    this.pending = { tick: ctx.tick, field: ctx.field, at: this.now(), bases: new Map([[part, base]]), lists: new Map() };
    this.setShadow(part, value);
    return true;
  }
  /** A step of typing in a field: one part, from one value to another. */
  private typingStep(part: Part, field: string, from: unknown, to: unknown): Step {
    const fwd = diff(from, to), back = diff(to, from);
    return { content: fwd.length ? [{ part, fwd, back }] : [], lists: [], field, size: 64 + sizeOf(fwd) + sizeOf(back) };
  }
  private pushRedo(step: Step) { if (step.content.length) this.redo.push(step); }
  /** The browser's own redo in a text field: when it brings back what the next steps to redo hold, they are redone. */
  private nativeRedo(part: Part, value: unknown, field: string): boolean {
    const typing = (s: Step | undefined): s is Step => !!s && s.field === field && !s.mixed && !s.project && !s.lists.length && s.content.length === 1 && s.content[0].part === part;
    if (!typing(this.redo.at(-1))) return false;
    // typing left open in the field (what the browser's undo left): a step of its own, below what is redone
    if (this.pending) {
      if (this.pending.field !== field || this.pending.mixed || this.pending.lists.size || [...this.pending.bases.keys()].some(k => k !== part)) return false;
      this.commit();
    }
    let state = clone(this.shadow(part));
    for (let i = this.redo.length - 1; i >= 0; i--) {
      const s = this.redo[i];
      if (!typing(s)) break;
      for (const e of s.content[0].fwd) applyOp(state, clone(e));
      if (equal(state, value)) { this.undo.push(...this.redo.splice(i).reverse()); this.setShadow(part, value); return true; }
    }
    // the browser brought back part of a step (its own groups differ from the history's): that part is done, the rest
    // stays to redo
    const top = this.redo.pop()!;
    const target = clone(this.shadow(part));
    for (const e of top.content[0].fwd) applyOp(target, clone(e));
    this.undo.push(this.typingStep(part, field, this.shadow(part), value));
    this.pushRedo(this.typingStep(part, field, value, target));
    this.setShadow(part, value);
    return true;
  }

  /** Closes the open step (a pause, another action, or before undo): what changed in it, if anything did. */
  commit() {
    const p = this.pending;
    if (!p) return;
    this.pending = null;
    const step: Step = { content: [], lists: [], field: p.field, size: 64, mixed: p.mixed };
    for (const [key, before] of p.lists) {
      const after = this.orders.get(key) ?? [];
      if (before.length === after.length && before.every((x, i) => x === after[i])) continue;
      step.lists.push({ key, before, after });
      const a = new Set(after), b = new Set(before);
      step.size += 8 * (before.length + after.length);
      for (const el of before) if (!a.has(el)) step.size += sizeOf(this.shadow(el));
      for (const el of after) if (!b.has(el)) step.size += sizeOf(this.shadow(el));
    }
    for (const [part, base] of p.bases) {
      const now = this.shadow(part);
      const fwd = diff(base, now);
      if (!fwd.length) continue;
      const back = diff(now, base);
      step.content.push({ part, fwd, back });
      step.size += sizeOf(fwd) + sizeOf(back);
    }
    if (!step.lists.length && !step.content.length) return;
    this.push(step);
  }
  private push(step: Step) {
    this.undo.push(step);
    let total = 0;
    for (const s of this.undo) total += s.size;
    for (const s of this.redo) total += s.size;
    // the oldest go first; the last step always stays (a project opened over a big one is one big step)
    while (this.undo.length > 1 && (this.undo.length > this.maxSteps || total > this.maxBytes)) total -= this.undo.shift()!.size;
    this.version++;
  }

  /** Takes the last step back. */
  undoStep(host: Host): Step | null {
    this.commit();
    const s = this.undo.pop();
    if (!s) return null;
    if (s.project) { this.swap(s, host, [], [...this.redo, s]); return s; }
    this.apply(s, false, host);
    this.redo.push(s);
    this.version++;
    return s;
  }
  /** Makes the last step taken back again. */
  redoStep(host: Host): Step | null {
    this.commit();
    const s = this.redo.pop();
    if (!s) return null;
    if (s.project) { this.swap(s, host, [s], []); return s; }
    this.apply(s, true, host);
    this.undo.push(s);
    this.version++;
    return s;
  }
  private swap(s: Step, host: Host, undo: Step[], redo: Step[]) {
    // the parts of the project now are not those of the other one: only this step stays
    this.undo = undo; this.redo = redo.filter(x => x === s);
    this.keep = true;
    s.project!.other = host.swap!(s.project!.other);
    this.version++;
  }

  /**
   * A project opened in place of `other` (a plain copy of the one before): one step, taken back by putting that one
   * back. The steps before it don't apply to the new project's parts, so they go.
   */
  opened(other: unknown) {
    this.pending = null;
    this.undo = [{ content: [], lists: [], field: null, size: sizeOf(other), project: { other } }];
    this.redo = [];
    this.keep = true;
    this.version++;
  }

  private apply(s: Step, forward: boolean, host: Host) {
    // the lists first: the parts they bring back are there for the edits after
    for (const l of s.lists) {
      const from = forward ? l.before : l.after, to = forward ? l.after : l.before;
      const live = host.list(l.key);
      const isLive = new Set(live), inFrom = new Set(from), inTo = new Set(to);
      // `to`, but not the elements someone else removed since; the ones this step removed come back (as copies)
      const order = to.filter(el => isLive.has(el) || !inFrom.has(el));
      const next = withExtras(order, live, new Set(from.filter(el => !inTo.has(el))));
      const got = host.setList(l.key, next.map(el => (isLive.has(el) ? el : new Revive(clone(this.shadow(el))))));
      next.forEach((el, i) => { if (!isLive.has(el) && got[i] && got[i] !== el) { this.setShadow(got[i], this.shadow(el)); this.remap(el, got[i], s); } });
    }
    for (const c of s.content) host.edit(c.part, forward ? c.fwd : c.back);
  }
  /** An element brought back as a copy: the steps that name it name the copy. */
  private remap(old: object, now: object, current: Step) {
    for (const s of new Set([...this.undo, ...this.redo, current])) {
      for (const c of s.content) if (c.part === old) c.part = now;
      for (const l of s.lists) {
        l.before = l.before.map(x => (x === old ? now : x));
        l.after = l.after.map(x => (x === old ? now : x));
      }
    }
    const o = this.orders;
    for (const [k, els] of o) o.set(k, els.map(x => (x === old ? now : x)));
  }

  /** The elements a step changed or brought back (for the page: to show one of them). */
  touched(s: Step): object[] {
    const out: object[] = [];
    for (const c of s.content) if (typeof c.part === 'object') out.push(c.part);
    for (const l of s.lists) { const b = new Set(l.before), a = new Set(l.after); out.push(...l.before.filter(x => !a.has(x)), ...l.after.filter(x => !b.has(x))); }
    return out;
  }
}
