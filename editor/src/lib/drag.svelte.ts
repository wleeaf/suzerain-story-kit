// Dragging steps and options in the conversation table (components/conv/LineTable). Every table on the page registers
// itself, so a step can go from the script into a section, or from one edit of a game conversation into another. It
// uses pointer events, not the browser's own drag and drop, which leaves out buttons (Firefox) and touch screens: a
// mouse drags a row by any part of it, a finger by its handle (the number column), so the page still scrolls.
// The rows of a game conversation's script are dragged the same way (startDrag with their own places: GameEditor).
import { tick } from 'svelte';
import type { Block, Section } from './model.ts';
import { LETTER, canDrop, drop, dropItems, flat, locate, stepLabel, type DropPlace, type Found, type Sel } from './steps.ts';

export interface Table { blocks: Block[]; sections: Section[]; depth: number }
/** What the page shows while a step is dragged: its name by the pointer, the line where it would go, and the rows that
 *  move with it (by their keys). */
export const drag = $state<{ on: boolean; label: string; where: string; x: number; y: number; line: { x: number; y: number; w: number } | null; moving: Set<string>; table: HTMLElement | null;
  /** a step (not an option) is dragged: every test shows its "Otherwise", so the step can go there */ slots: boolean; /** why it can't go where the pointer is */ no: string }>(
  { on: false, label: '', where: '', x: 0, y: 0, line: null, moving: new Set(), table: null, slots: false, no: '' });

const tables = new Map<HTMLElement, () => Table>();
export function register(el: HTMLElement, get: () => Table) { tables.set(el, get); return () => { tables.delete(el); }; }

const START = 5;     // px moved before a press is a drag
const STEP = 28;     // px sideways for one step in or out, where a place has more than one depth
const EDGE = 90;     // px from the top or bottom of the window where the page scrolls along

/** Places at one height of the page (the end of an option and the place after its choice share one). */
export interface Gap<P> { top: number; bottom: number; left: number; right: number; places: P[]; /** where the line shows, when not at the top */ at?: number }
type Placed = { depth: number; where: string };
/** What a drag needs to know: what is dragged, the places it can go, and what to do with it. */
export interface Dragged<P> {
  label: string; moving: Set<string>; depth: number; slots: boolean;
  gaps: () => Gap<P>[];
  /** '' when it can go there, "home" when it is there, else why not */
  test: (p: P) => string;
  drop: (p: P) => void;
}

/** The gaps between the rows of every table, in page coordinates, each with the places it stands for. */
function gapsFor(f: Found, home: Section[]): Gap<DropPlace>[] {
  // a step that continues at a section stays with the script that has the section
  const tied = !!(f.option ? f.option.body : [f.b]).some(function has(b: Block): boolean {
    return b.t === 'goto' ? b.expect === undefined && home.some(s => s.id === b.to) : b.t === 'choice' ? b.options.some(o => o.body.some(has)) : b.t === 'if' ? b.then.some(has) || b.else.some(has) : false;
  });
  const out: Gap<DropPlace>[] = [];
  for (const [el, get] of tables) {
    const t = get();
    if (tied && t.sections !== home) continue;
    const box = el.getBoundingClientRect();
    if (!box.width) continue;
    const rects = new Map<string, DOMRect>();
    for (const r of el.querySelectorAll<HTMLElement>('[data-row], [data-lab]')) rects.set(r.dataset.row ?? r.dataset.lab!, r.getBoundingClientRect());
    let places: DropPlace[] = [], prev: DOMRect | undefined, hidden = false;
    const close = (next?: DOMRect) => {
      const ok = places.filter(p => canDrop(f, p));
      const top = prev?.bottom ?? next?.top ?? box.top + 8;
      if (ok.length) out.push({ top: top + scrollY, bottom: (next?.top ?? top) + scrollY, left: box.left, right: box.right, places: ok });
      places = [];
    };
    const items = dropItems(t.blocks, t.depth);
    for (const [k, it] of items.entries()) {
      if (!('row' in it)) { if (!hidden) places.push(it); hidden = false; continue; }
      const r = rects.get(it.row);
      // (an "otherwise" the table doesn't show: its one place is left out too)
      if (!r) { hidden = it.row.startsWith('else:'); continue; }
      close(r);
      prev = r;
      // an "Otherwise" with nothing in it takes a step dropped on it, however far in or out the pointer is
      const inside = items[k + 1];
      if (it.row.startsWith('else:') && 'list' in inside && !inside.list!.length && canDrop(f, inside))
        out.push({ top: r.top + scrollY, bottom: r.bottom + scrollY, left: box.left, right: box.right, places: [inside], at: r.bottom + scrollY });
    }
    close();
  }
  return out;
}

/** The row under a pointer press, if the press may drag it. */
function rowOf(e: PointerEvent): HTMLElement | null {
  if (e.button !== 0 || !e.isPrimary || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return null;
  const row = (e.target as HTMLElement).closest<HTMLElement>('[data-row]');
  const grip = row?.querySelector('.no')?.getBoundingClientRect();
  if (!row || !grip) return null;
  // (by its place: a browser may give the row, a button, as the target of a press on what is in it)
  if (e.clientX <= grip.right) return row;
  return e.pointerType === 'mouse' && !row.classList.contains('writing') ? row : null;
}

/** A press in a table: once the pointer has moved, its row is dragged until it is let go (Escape puts it back). */
export function press(e: PointerEvent, el: HTMLElement, sel: Sel) {
  const row = rowOf(e), get = tables.get(el);
  if (!row || !get) return;
  const [id, opt = ''] = row.dataset.row!.split(':');
  const keys = (bs: Block[]) => flat(bs).map(r => (r.opt ? `${r.id}:${r.opt}` : r.id));
  const source = () => locate(get().blocks, [], id, opt);
  track(e, el, row, () => {
    const f = source();
    if (!f) return null;
    let depth = get().depth + (f.outer?.length ?? 0);
    // the "or if"s of a chain are shown at one depth
    for (let up = f.outer?.length ?? 0, inIf = f.b.t === 'if' && f.list.length === 1; inIf && up > 0;) {
      const o = f.outer![--up];
      if (o.slot !== 1 || o.list[o.i].t !== 'if') break;
      depth--; inIf = o.list.length === 1;
    }
    return {
      label: f.option ? `Option ${LETTER(f.optionIndex!)}${f.option.menu.trim() ? `: ${f.option.menu.trim().slice(0, 30)}` : ''}` : stepLabel(f.b),
      moving: new Set(f.option ? [`${id}:${opt}`, ...keys(f.option.body)] : keys([f.b])), depth, slots: !f.option,
      gaps: () => gapsFor(f, get().sections),
      test: (p: DropPlace) => (!source() || (f.option ? p.choice === f.b && (p.at === f.optionIndex || p.at === f.optionIndex! + 1) : p.list === f.list && (p.at === f.i || p.at === f.i + 1)) ? 'home' : ''),
      drop: (to: DropPlace) => {
        const now = source();
        if (!now || !drop(now, to)) return;
        sel.id = to.choice ? to.choice.id : now.b.id;
        sel.opt = now.option?.id ?? '';
        focusRow(sel.opt ? `${sel.id}:${sel.opt}` : sel.id);
      },
    };
  });
}
export const focusRow = (key: string) => tick().then(() => document.querySelector<HTMLElement>(`[data-row="${CSS.escape(key)}"]`)?.focus({ preventScroll: true }));

/** A press on a row of a table that says itself where its rows can go (the game's script): `begin` is asked once the
 *  pointer moves, and says no with null. */
export function startDrag<P extends Placed>(e: PointerEvent, el: HTMLElement, begin: (row: HTMLElement) => Dragged<P> | null) {
  const row = rowOf(e);
  if (row) track(e, el, row, () => begin(row));
}

function track<P extends Placed>(e: PointerEvent, el: HTMLElement, row: HTMLElement, start: () => Dragged<P> | null) {
  if (drag.on) return;
  const x0 = e.clientX, y0 = e.clientY, pointer = e.pointerId;
  // a press on the handle of a line being written would start selecting text
  if (row.classList.contains('writing')) e.preventDefault();
  let d: Dragged<P> | null = null, gaps: Gap<P>[] = [], place: P | null = null, frame = 0, x = x0, y = y0;

  function begin() {
    d = start();
    if (!d) { stop(); return; }
    getSelection()?.removeAllRanges();
    drag.label = d.label; drag.moving = d.moving; drag.table = el; drag.slots = d.slots; drag.no = '';
    document.documentElement.classList.add('dragging-step');
    // the rows only a drag shows push the others down: the page follows, so the row stays under the pointer
    const top = row.getBoundingClientRect().top;
    drag.on = true;
    const mine = d;
    tick().then(() => {
      if (d !== mine) return;
      scrollBy({ top: row.getBoundingClientRect().top - top, behavior: 'instant' });
      gaps = mine.gaps();
      aim();
    });
    frame = requestAnimationFrame(scroll);
  }
  function aim() {
    const py = y + scrollY;
    let best: Gap<P> | undefined, far = Infinity;
    for (const g of gaps) {
      const o = py < g.top ? g.top - py : py > g.bottom ? py - g.bottom : 0;
      if (o < far) { far = o; best = g; }
    }
    drag.x = x; drag.y = y;
    if (!best || !d) { place = null; drag.line = null; drag.where = ''; drag.no = ''; return; }
    // pulled to the table's left edge: all the way out (a finger on the handle has no more room than that)
    const want = x < x0 - 8 && x <= best.left + 8 ? 0 : d.depth + Math.round((x - x0) / STEP);
    place = best.places.reduce((a, b) => (Math.abs(b.depth - want) < Math.abs(a.depth - want) ? b : a));
    // where it already is, or can't go: no line, and letting go changes nothing
    const why = d.test(place);
    if (why) { place = null; drag.line = null; drag.where = ''; drag.no = why === 'home' ? '' : why; return; }
    const narrow = innerWidth <= 700;
    const left = best.left + (narrow ? 40 + place.depth * 12 : 56 + place.depth * 18);
    drag.line = { x: left, y: (best.at ?? best.top) - scrollY, w: Math.max(40, best.right - left - (narrow ? 12 : 24)) };
    drag.where = place.where; drag.no = '';
  }
  function scroll() {
    const over = y < EDGE ? y - EDGE : y > innerHeight - EDGE ? y - (innerHeight - EDGE) : 0;
    if (over) { scrollBy({ top: Math.max(-22, Math.min(22, over / 4)), behavior: 'instant' }); aim(); }
    frame = requestAnimationFrame(scroll);
  }
  function move(ev: PointerEvent) {
    if (ev.pointerId !== pointer) return;
    x = ev.clientX; y = ev.clientY;
    if (!drag.on) { if (Math.hypot(x - x0, y - y0) < START) return; begin(); if (!drag.on) return; }
    ev.preventDefault();
    aim();
  }
  function up(ev: PointerEvent) {
    if (ev.pointerId !== pointer) return;
    const was = drag.on, to = place, end = d;
    stop();
    if (!was) return;
    // the click that ends a drag doesn't select a row
    const eat = (c: MouseEvent) => { c.stopPropagation(); c.preventDefault(); };
    addEventListener('click', eat, { capture: true, once: true });
    setTimeout(() => removeEventListener('click', eat, { capture: true }), 0);
    if (to && end) end.drop(to);
  }
  function key(ev: KeyboardEvent) { if (ev.key === 'Escape' && drag.on) { ev.preventDefault(); ev.stopPropagation(); stop(); } }
  function stop() {
    cancelAnimationFrame(frame);
    removeEventListener('pointermove', move); removeEventListener('pointerup', up); removeEventListener('pointercancel', stop);
    removeEventListener('blur', stop); removeEventListener('keydown', key, true);
    if (drag.on) {
      // the rows only the drag showed go: what is under the pointer stays there
      const near = [...el.querySelectorAll<HTMLElement>('[data-row]')].find(r => !r.classList.contains('moving') && r.getBoundingClientRect().bottom > Math.max(0, Math.min(y, innerHeight)));
      const top = near?.getBoundingClientRect().top ?? 0;
      tick().then(() => { if (near?.isConnected) scrollBy({ top: near.getBoundingClientRect().top - top, behavior: 'instant' }); document.documentElement.classList.remove('dragging-step'); });
    }
    d = null;
    drag.on = false; drag.slots = false; drag.line = null; drag.where = ''; drag.no = ''; drag.moving = new Set();
  }
  addEventListener('pointermove', move, { passive: false }); addEventListener('pointerup', up); addEventListener('pointercancel', stop);
  addEventListener('blur', stop); addEventListener('keydown', key, true);
}
