// The steps of a conversation's script, without the page: where a step is (its list, number, the steps around it),
// moving, copying and finding steps. The table and the inspector (components/conv, through lib/convtable.ts) use these,
// and the tests use them as they are.
import { type Block, type ChoiceOption, type Section, uid } from './model.ts';

/** What is selected in the table: a step (`id`), or one of its answers (`opt`); `focus` counts the times the inspector
 *  should take the cursor (a step just added). */
export interface Sel { id: string; opt: string; focus: number }

export const LETTER = (k: number) => String.fromCharCode(65 + (k % 26));
export const KIND_NAMES: Record<Block['t'], string> = { line: 'Line', choice: 'Choice', if: 'Only if', set: 'Change memory', end: 'End', goto: 'Continue at' };

/** Where a step is: the list that holds it (live, so it can be changed), its place, its number in the script ("4",
 *  "4A.2", "5b.1", "S1.3"), the speaker of the line above it (new lines start with it), and its answer when an answer
 *  of a choice is meant. */
export interface Found {
  list: Block[]; i: number; b: Block; num: string; inherit: string;
  option?: ChoiceOption; optionIndex?: number;
  /** The steps that hold it, outermost first: each one's list and place, and which of its lists (an option's, or
   *  0 "then" and 1 "otherwise") holds the next. Empty for a step of the script or a section itself. */
  outer?: Outer[];
}
export interface Outer { list: Block[]; i: number; slot: number }

/** The speaker of the last line above position i of a list, else the one inherited from outside it. */
export function speakerBefore(list: Block[], i: number, inherit: string): string {
  for (let j = i - 1; j >= 0; j--) { const b = list[j]; if (b.t === 'line' && b.speaker) return b.speaker; }
  return inherit;
}

/** Finds a step (and, with `opt`, one of its answers) in a conversation's script and its sections. */
export function locate(body: Block[], sections: Section[], id: string, opt = ''): Found | null {
  if (!id) return null;
  const walk = (list: Block[], prefix: string, inherit: string, outer: Outer[] = []): Found | null => {
    for (let i = 0; i < list.length; i++) {
      const b = list[i], num = `${prefix}${i + 1}`;
      if (b.id === id) {
        const found: Found = { list, i, b, num, inherit: speakerBefore(list, i, inherit), outer };
        if (opt && b.t === 'choice') {
          const k = b.options.findIndex(o => o.id === opt);
          if (k >= 0) { found.option = b.options[k]; found.optionIndex = k; }
        }
        return found;
      }
      const here = speakerBefore(list, i, inherit);
      if (b.t === 'choice') for (let k = 0; k < b.options.length; k++) {
        const f = walk(b.options[k].body, `${num}${LETTER(k)}.`, here, [...outer, { list, i, slot: k }]); if (f) return f;
      }
      if (b.t === 'if') {
        const f = walk(b.then, `${num}a.`, here, [...outer, { list, i, slot: 0 }]) ?? walk(b.else, `${num}b.`, here, [...outer, { list, i, slot: 1 }]);
        if (f) return f;
      }
    }
    return null;
  };
  const top = walk(body, '', '');
  if (top) return top;
  for (let s = 0; s < sections.length; s++) { const f = walk(sections[s].body, `S${s + 1}.`, ''); if (f) return f; }
  return null;
}

/** The lists a step holds, in the table's order: a choice's options' steps, an "only if"'s "then" and "otherwise". */
const inner = (b: Block): Block[][] => (b.t === 'choice' ? b.options.map(o => o.body) : b.t === 'if' ? [b.then, b.else] : []);

/** Whether a step can move up (d = -1) or down (1): past the step beside it, or, at the top or the bottom of an option
 *  or a branch, out of it (into the option or branch beside it, else above or below the step that holds it). */
export function canMove(f: Found, d: number): boolean {
  const j = f.i + d;
  return (j >= 0 && j < f.list.length) || !!f.outer?.length;
}

/** Moves a step up (d = -1) or down (1), as `canMove` says. Everything is read before anything changes, and each list
 *  changes in one splice (the selection, found again from the script, is briefly lost in between). Returns whether it
 *  moved. */
export function moveStep(f: Found, d: number): boolean {
  const list = f.list, i = f.i, j = i + d, outer = f.outer ?? [];
  if (j >= 0 && j < list.length) {
    const lo = Math.min(i, j);
    list.splice(lo, 2, list[lo + 1], list[lo]);
    return true;
  }
  const up = outer[outer.length - 1];
  if (!up) return false;
  const holder = up.list[up.i], lists = inner(holder), next = lists[up.slot + d];
  const [b] = list.splice(i, 1);
  if (next) { if (d < 0) next.push(b); else next.unshift(b); }
  else up.list.splice(d < 0 ? up.i : up.i + 1, 0, b);
  return true;
}

/** Moves an option of a choice up (d = -1) or down (1) in its menu, in one splice. */
export function moveOption(c: Extract<Block, { t: 'choice' }>, k: number, d: number): boolean {
  const j = k + d;
  if (j < 0 || j >= c.options.length) return false;
  const lo = Math.min(k, j);
  c.options.splice(lo, 2, c.options[lo + 1], c.options[lo]);
  return true;
}

type If = Extract<Block, { t: 'if' }>;
type Choice = Extract<Block, { t: 'choice' }>;
/** An "only if" and the "or if"s chained to it (an "otherwise" that is only another "only if"). */
export function chainOf(b: If): If[] {
  const out = [b];
  let x = b;
  while (x.else.length === 1 && x.else[0].t === 'if') { x = x.else[0]; out.push(x); }
  return out;
}

/** Where a new step goes when it goes right after the selected one: under it; under the whole chain for an "or if" (a
 *  step beside it in its "otherwise" would break the chain); for an option, the first of what follows it. */
export function placeAfter(f: Found): { list: Block[]; at: number } {
  if (f.option) return { list: f.option.body, at: 0 };
  let { list, i } = f;
  const outer = [...(f.outer ?? [])];
  while (f.b.t === 'if' && list.length === 1) {
    const up = outer.pop();
    if (!up || up.slot !== 1 || up.list[up.i].t !== 'if') break;
    list = up.list; i = up.i;
  }
  return { list, at: i + 1 };
}

/** The table as dragging sees it, top to bottom: its rows (by their key: a step's id, "step:option", or "else:step" for
 *  the word Otherwise), and between them the places a dragged step (`list`) or option (`choice`) can go. `where` names
 *  what holds the place, `depth` its indent. */
export type DropItem = { row: string } | DropPlace;
export type DropPlace = { at: number; depth: number; where: string } & ({ list: Block[]; choice?: undefined } | { choice: Choice; list?: undefined });
export function dropItems(list: Block[], depth = 0, where = ''): DropItem[] {
  const out: DropItem[] = [];
  list.forEach((b, i) => {
    out.push({ list, at: i, depth, where }, { row: b.id });
    if (b.t === 'choice') {
      b.options.forEach((o, k) => {
        out.push({ choice: b, at: k, depth, where: '' }, { row: `${b.id}:${o.id}` });
        out.push(...dropItems(o.body, depth + 1, `In option ${LETTER(k)}`));
      });
      out.push({ choice: b, at: b.options.length, depth, where: '' });
    } else if (b.t === 'if') {
      const chain = chainOf(b), last = chain[chain.length - 1];
      chain.forEach((x, k) => {
        if (k) out.push({ row: x.id });
        out.push(...dropItems(x.then, depth + 1, 'If the test is true'));
      });
      out.push({ row: `else:${last.id}` }, ...dropItems(last.else, depth + 1, 'Otherwise'));
    }
  });
  out.push({ list, at: list.length, depth, where });
  return out;
}

/** Whether a list is one of those a step holds, at any depth (a step can't go into itself). */
export const within = (b: Block, list: Block[]): boolean => inner(b).some(l => l === list || l.some(x => within(x, list)));

/** Moves item i of a list to place `at` (counted before it is taken out) of the same or another list. */
function relocate<T>(from: T[], i: number, to: T[], at: number): boolean {
  if (from === to) {
    if (at === i || at === i + 1) return false;
    const lo = Math.min(i, at), hi = Math.max(i + 1, at), part = from.slice(lo, hi);
    if (at < i) part.unshift(part.pop()!); else part.push(part.shift()!);
    from.splice(lo, hi - lo, ...part);
  } else to.splice(at, 0, ...from.splice(i, 1));
  return true;
}
/** Whether a dragged step (or option) may go to a place at all; where it already is counts as one. A choice keeps at
 *  least one option. */
export function canDrop(f: Found, p: DropPlace): boolean {
  if (f.option) return !!p.choice && f.b.t === 'choice' && (p.choice === f.b || (f.b.options.length > 1 && !f.option.body.some(x => x === p.choice || inner(x).some(l => holds(l, p.choice!.id)))));
  return !!p.list && !within(f.b, p.list);
}
/** Puts a dragged step (or option) at a place. Returns whether anything moved. */
export function drop(f: Found, p: DropPlace): boolean {
  if (!canDrop(f, p)) return false;
  if (f.option) return relocate((f.b as Choice).options, f.optionIndex!, p.choice!.options, p.at);
  return relocate(f.list, f.i, p.list!, p.at);
}

/** A copy of a step (and all it holds) as plain data, with ids of its own: it can go anywhere, beside the original
 *  too, and as many times as wanted. */
export function copyStep(b: Block): Block {
  const c = JSON.parse(JSON.stringify(b)) as Block;
  const fresh = (x: Block) => {
    x.id = uid();
    if (x.t === 'choice') for (const o of x.options) { o.id = uid(); o.body.forEach(fresh); }
    if (x.t === 'if') { x.then.forEach(fresh); x.else.forEach(fresh); }
  };
  fresh(c);
  return c;
}

/** A step in a few words, for a "Paste" button. */
export function stepLabel(b: Block): string {
  if (b.t !== 'line') return KIND_NAMES[b.t];
  const t = b.text.trim().replace(/\s+/g, ' ');
  return t ? `“${t.replace(/^[“"]|[”"]$/g, '').slice(0, 22)}${t.length > 24 ? '…' : ''}”` : 'Line';
}

/** Whether a list holds the step (at any depth). */
export function holds(list: Block[], id: string): boolean {
  for (const b of list) {
    if (b.id === id) return true;
    if (b.t === 'choice' && b.options.some(o => o.id === id || holds(o.body, id))) return true;
    if (b.t === 'if' && (holds(b.then, id) || holds(b.else, id))) return true;
  }
  return false;
}

/** The steps in the order the table shows them, for moving through it with the arrow keys. */
export function flat(list: Block[]): { id: string; opt: string }[] {
  const out: { id: string; opt: string }[] = [];
  const walk = (bs: Block[]) => { for (const b of bs) {
    out.push({ id: b.id, opt: '' });
    if (b.t === 'choice') for (const o of b.options) { out.push({ id: b.id, opt: o.id }); walk(o.body); }
    if (b.t === 'if') { walk(b.then); walk(b.else); }
  } };
  walk(list);
  return out;
}

/** The lines of a script numbered 1, 2, 3… in reading order (an option's steps under it, "then" before "otherwise"),
 *  over the lists given in the order they are shown (the script, then its sections). */
export function lineNumbers(lists: Block[][]): Map<string, number> {
  const m = new Map<string, number>();
  let n = 0;
  const walk = (bs: Block[]) => { for (const b of bs) {
    if (b.t === 'line') m.set(b.id, ++n);
    else if (b.t === 'choice') for (const o of b.options) walk(o.body);
    else if (b.t === 'if') { walk(b.then); walk(b.else); }
  } };
  for (const l of lists) walk(l);
  return m;
}

/** The sections in the order a reader meets them: those the script continues at first, in the order it does, then
 *  those they continue at, and last the ones nothing continues at. Gives indexes into `sections`. */
export function sectionOrder(body: Block[], sections: Section[]): number[] {
  const out: number[] = [];
  const seen = new Set<string>();
  const walk = (bs: Block[]) => { for (const b of bs) {
    if (b.t === 'goto' && b.expect === undefined && !seen.has(b.to)) {
      const i = sections.findIndex(s => s.id === b.to);
      if (i >= 0) { seen.add(b.to); out.push(i); }
    } else if (b.t === 'choice') for (const o of b.options) walk(o.body);
    else if (b.t === 'if') { walk(b.then); walk(b.else); }
  } };
  walk(body);
  for (let k = 0; k < out.length; k++) walk(sections[out[k]].body);
  sections.forEach((s, i) => { if (!seen.has(s.id)) out.push(i); });
  return out;
}
