// The page's side of undo and redo (lib/history.ts): what the sync's effects copy of each part (lib/sync.svelte.ts) is
// noted here with what made the change (the action, the text field typed in), and a step is taken back or made again in
// the live project. A step taken back is a change like any other: the sync sends it to the build worker, which saves it
// and passes it to the other tabs.
//
// Ctrl+Z (Cmd+Z), Ctrl+Shift+Z and Ctrl+Y work across the project. In a text field whose typing is the last step, the
// browser's own undo goes first (it keeps the cursor where it was), and the history follows it (lib/history.ts
// nativeUndo); once the field has nothing left to take back, the history takes back what came before.
import { flushSync } from 'svelte';
import { History, Revive, type Ctx, type Host, type ListKey, type Part, type Step } from './history.ts';
import { app } from './state.svelte.ts';
import { applyOp } from './tabsync.ts';
import { route } from './router.svelte.ts';
import { goNow, writeParts } from './write.svelte.ts';
import type { Conversation, Item, Mod } from './model.ts';

export const history = new History();

/** What the Undo and Redo buttons show. */
export const undoState = $state({ canUndo: false, canRedo: false });
function refresh() {
  if (undoState.canUndo !== history.canUndo) undoState.canUndo = history.canUndo;
  if (undoState.canRedo !== history.canRedo) undoState.canRedo = history.canRedo;
}

// --- what made a change ---

/** All changes made in one task (one click, one keystroke and what follows from it) are one action. */
let tick = 1, armed = false;
function nowTick() {
  if (!armed) { armed = true; setTimeout(() => { armed = false; tick++; }, 0); }
  return tick;
}
const TEXT = new Set(['text', 'number', 'url', 'email', 'tel', '']);
export function isTextField(t: unknown): t is HTMLInputElement | HTMLTextAreaElement {
  return t instanceof HTMLTextAreaElement || (t instanceof HTMLInputElement && TEXT.has(t.type));
}
const tokens = new WeakMap<Element, string>();
let tokenN = 0;
const fieldOf = (el: Element) => { let t = tokens.get(el); if (!t) tokens.set(el, (t = 'f' + ++tokenN)); return t; };

/** The text field the current task's input or change event came from (the sync's effects run before the task ends). */
let ev: { field: string; native: 'undo' | 'redo' | null; join: boolean } | null = null;
let evArmed = false;
function mark(field: string, native: 'undo' | 'redo' | null, join: boolean) {
  ev = { field, native, join };
  if (!evArmed) { evArmed = true; setTimeout(() => { ev = null; evArmed = false; }, 0); }
}
addEventListener('input', e => {
  const it = (e as InputEvent).inputType;
  const native = it === 'historyUndo' ? 'undo' : it === 'historyRedo' ? 'redo' : null;
  if (isTextField(e.target)) mark(fieldOf(e.target), native, false);
}, true);
// a text field left or Enter pressed in it: what follows (a title's rename) goes with the typing in it
addEventListener('change', e => { if (isTextField(e.target)) mark(fieldOf(e.target), null, true); }, true);
// ...but not a click that comes next: leaving the field by clicking a button (Move up, Delete) is a step of its own,
// even when the click comes in the same moment (a tap on a phone, a quick click)
addEventListener('click', () => { ev = null; }, true);

const ctx = (): Ctx => ({ tick: nowTick(), field: ev?.field ?? null, native: ev?.native ?? null, join: ev?.join ?? false });

// --- what the sync's effects report ---

/** Another project was given (opened, started, loaded, or another tab's): its own history starts. */
export function histGiven() { history.reset(); refresh(); }
/** A part as it is first seen (no step). */
export function histSeen(part: Part, value: unknown) { history.seen(part, value); }
export function histSeenList(key: ListKey, els: object[]) { history.seenList(key, els); }
/** A part changed. */
export function histNote(part: Part, value: unknown) { history.note(part, value, ctx()); refresh(); }
export function histNoteList(key: ListKey, els: object[]) { history.noteList(key, els, ctx()); refresh(); }
/** Runs `f`, and makes everything it changes in the project one step of its own (a wizard's run, which may add a
 *  conversation, items and memory and change others): what was still open before is closed first, the changes are
 *  noted at once, and the step is closed, so nothing that follows joins it. */
export function histOneStep<T>(f: () => T): T {
  flushSync();
  history.commit();
  try { return f(); }
  finally { flushSync(); history.commit(); refresh(); }
}
/** Runs `f` with what changes noted as not the writer's own (another tab's edits). */
export function histQuiet<T>(f: () => T): T {
  history.quiet++;
  try { return f(); } finally { history.quiet--; }
}

// --- taking a step back, making it again ---

const host: Host = {
  edit(part, edits) {
    const mod = app.mod as unknown as Record<string, unknown>;
    for (const e of edits) {
      const op = structuredClone(e);
      if (typeof part === 'object') applyOp(part, op);
      else if (part === 'top') applyOp(mod, op);
      else applyOp(mod, { ...op, path: [part, ...op.path] });
    }
  },
  list: key => app.mod[key] as object[],
  setList(key, els) {
    const list = app.mod[key] as object[];
    list.splice(0, list.length, ...els.map(e => (e instanceof Revive ? e.value as object : e)));
    return [...list];
  },
  swap(other) {
    const was = $state.snapshot(app.mod);
    app.mod = other as Mod;
    return was;
  },
};

/** A project opened from a file in place of this one: one step, which undo takes back by putting this one back. */
export function openProject(m: Mod) {
  flushSync();
  history.opened($state.snapshot(app.mod));
  app.mod = m;
  refresh();
}

export const undo = () => run(false);
export const redo = () => run(true);
function run(forward: boolean) {
  flushSync();   // changes not noted yet
  const active = document.activeElement, was = isTextField(active) ? active.value : null;
  const where = writeParts();
  const openConv = where.index >= 0 ? app.mod.conversations[where.index] : undefined;
  let step: Step | null = null;
  history.quiet++;
  try {
    step = forward ? history.redoStep(host) : history.undoStep(host);
    flushSync();
  } finally { history.quiet--; }
  refresh();
  if (!step) return;
  // the cursor in a field whose text the step changed: where the change ends, not at the end of the text
  if (was !== null && isTextField(active) && active.isConnected && active.value !== was) {
    const now = active.value;
    let a = 0, b = 0;
    while (a < now.length && a < was.length && now[a] === was[a]) a++;
    while (b < now.length - a && b < was.length - a && now[now.length - 1 - b] === was[was.length - 1 - b]) b++;
    try { active.setSelectionRange(now.length - b, now.length - b); } catch { /* a number field */ }
  }
  if (step.project) return;
  show(step, openConv);
}

/** After a step: the conversation open stays open (its number may have changed), or, when the step changed something
 *  else, that is opened, so the writer sees what changed. */
function show(step: Step, openConv: Conversation | undefined) {
  const convs = app.mod.conversations as object[], items = app.mod.items as object[];
  const touched = history.touched(step).filter(el => convs.includes(el) || items.includes(el));
  const where = writeParts();
  const open: object | undefined = where.index >= 0 ? openConv : where.itemId ? items.find(i => (i as Item).id === where.itemId) : undefined;
  if (open && convs.includes(open) && where.index >= 0 && convs.indexOf(open) !== where.index) {
    const parts = route.path.split('/').filter(Boolean);
    goNow(`/write/${convs.indexOf(open)}${parts.length > 2 ? '/' + parts.slice(2).join('/') : ''}`, true);
  }
  if (!touched.length || (open && touched.includes(open))) return;
  const el = touched[0], i = convs.indexOf(el);
  goNow(i >= 0 ? `/write/${i}` : `/write/item/${(el as Item).id}`);
}

/** The shortcuts, in the Write pages. */
const mac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
export const undoKeys = mac ? '⌘Z' : 'Ctrl+Z';
export const redoKeys = mac ? '⇧⌘Z' : 'Ctrl+Y';
addEventListener('keydown', e => {
  if (!(mac ? e.metaKey : e.ctrlKey) || e.altKey || e.isComposing) return;
  // the letter as typed (Z and Y swap places on some keyboards); on a keyboard without Latin letters, its key's place
  const k = /^[a-z]$/i.test(e.key) ? e.key.toLowerCase() : e.code === 'KeyZ' ? 'z' : e.code === 'KeyY' ? 'y' : '';
  const back = k === 'z' && !e.shiftKey, fwd = (k === 'z' && e.shiftKey) || (k === 'y' && !e.shiftKey && !mac);
  if (!back && !fwd) return;
  if (!route.path.startsWith('/write')) return;
  const t = e.target;
  if (t instanceof HTMLInputElement && t.type === 'search') return;   // a search box: the browser's own undo
  if (isTextField(t)) {
    const f = fieldOf(t);
    if (back ? history.typingOnTop(f) : history.redoTyping(f)) {
      // the browser's own undo takes back that same typing; if it has nothing left (the text stays as it was), the
      // history goes on
      const was = t.value;
      setTimeout(() => { if (t.value === was) run(fwd); }, 0);
      return;
    }
  }
  e.preventDefault();
  run(fwd);
}, true);
