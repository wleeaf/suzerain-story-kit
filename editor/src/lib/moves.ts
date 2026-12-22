// Moving the game's own lines in a "game conversation edit": where a dragged line can go in the script (script.ts), and
// the edits that put it there. A move is stored like any edit, as the line it moves and the line it goes beside, never
// their text (op "move", lib/edits.ts and runtime/ConversationEdits.cs). The script the writer sees has the moves in it.
import type { FlowGraph, FlowNode } from './compile.ts';
import { startsOf } from './dialogue.ts';
import { applyEdits, gather } from './edits.ts';
import type { Row } from './script.ts';
import { moveOp, newEdit, type ConvEdit } from './types/convedit.ts';

/** A place in the script: beside a node of the game (on a condition, where it holds: 0, or where it doesn't: 1). */
export interface MovePlace { to: string; place: 'after' | 'before'; pin: number; depth: number; where: string }
/** The script as dragging sees it: its rows (by their index; "else:<index of the test>" for an "Otherwise" the script
 *  leaves out, shown only while a line is dragged), and between them the places a line, or an answer, can go. */
export type MoveItem = { row: string } | MovePlace;

const isOption = (g: FlowGraph, n?: FlowNode) => n?.type === 'FlowDialogueFragment' && (g.players ?? []).includes(n.Speaker ?? '');
/** A rule that only leads to answers: it is a part of a menu, so no line goes under it. */
function gated(g: FlowGraph, id: string, seen = new Set<string>()): boolean {
  const n = g.nodes[id];
  if (!n || seen.has(id)) return false;
  seen.add(id);
  if (n.type !== 'FlowCondition') return isOption(g, n);
  const o = n.OutputPins.flatMap(p => p.NextNodeIds).filter(x => g.nodes[x]);
  return o.length > 0 && o.every(x => gated(g, x, seen));
}

/** Whether a row of the game's can be moved: a line, an answer, changes, or a part of the conversation. */
export const canMove = (r: Row) => !!r.id && ['line', 'option', 'do', 'scene'].includes(r.kind);

/** The end of what is under a row: the index of the next row at its depth or above it. */
export function endOf(rows: Row[], i: number): number {
  let j = i + 1;
  while (j < rows.length && rows[j].depth > rows[i].depth) j++;
  return j;
}
/** The tests (their row index) whose "Otherwise" the script leaves out, by the index of the row it would stand before. */
export function hiddenElse(rows: Row[], g: FlowGraph): Map<number, number[]> {
  const m = new Map<number, number[]>();
  rows.forEach((r, i) => {
    if (r.kind !== 'if' || !r.id || gated(g, r.id)) return;
    const j = endOf(rows, i);
    if (rows[j]?.kind === 'else' && rows[j].depth === r.depth) return;
    m.set(j, [i, ...(m.get(j) ?? [])]);   // (the innermost first)
  });
  return m;
}

export function movePlaces(rows: Row[], g: FlowGraph, option: boolean): MoveItem[] {
  const out: MoveItem[] = [];
  const several = new Set<string>(), ways = new Map<string, number>();
  for (const n of Object.values(g.nodes)) for (const p of n.OutputPins) for (const id of p.NextNodeIds) {
    ways.set(id, (ways.get(id) ?? 0) + 1);
    if (p.NextNodeIds.length > 1) several.add(id);
  }
  const hidden = option ? new Map<number, number[]>() : hiddenElse(rows, g);
  /** The test an "Otherwise" row belongs to. */
  const testOf = (i: number) => { for (let k = i - 1; k >= 0; k--) if (rows[k].depth === rows[i].depth && rows[k].kind === 'if') return rows[k].id; return ''; };
  /** Answers whose follow-up ends before a row (the innermost first). */
  const closing = new Map<number, Row[]>();
  if (option) rows.forEach((r, i) => { if (r.kind === 'option' && r.id) { const j = endOf(rows, i); closing.set(j, [r, ...(closing.get(j) ?? [])]); } });

  for (let i = 0; i <= rows.length; i++) {
    const p = rows[i - 1] as Row | undefined, n = rows[i] as Row | undefined;
    const here = new Set<number>();
    const add = (to: string, place: 'after' | 'before', pin: number, depth: number, where = '') => { if (to && !here.has(depth)) { here.add(depth); out.push({ to, place, pin, depth, where }); } };
    if (option) {
      for (const r of closing.get(i) ?? []) add(r.id, 'after', 0, r.depth);
      if (n?.kind === 'option' && n.id) add(n.id, 'before', 0, n.depth);
    } else {
      if (p?.id) {
        if (p.kind === 'line' || p.kind === 'do' || p.kind === 'hub') add(p.id, 'after', 0, p.depth);
        else if (p.kind === 'option') add(p.id, 'after', 0, p.depth + 1, 'After this answer');
        else if (p.kind === 'if' && !gated(g, p.id)) add(p.id, 'after', 0, p.depth + 1, 'If the test is true');
      } else if (p?.kind === 'else') { const t = testOf(i - 1); if (t && !gated(g, t)) add(t, 'after', 1, p.depth + 1, 'Otherwise'); }
      for (const t of hidden.get(i) ?? []) {
        out.push({ row: `else:${t}` });
        here.clear();
        add(rows[t].id, 'after', 1, rows[t].depth + 1, 'Otherwise');
      }
      if (n?.id && n.kind !== 'option' && !several.has(n.id) && !(n.kind === 'if' && gated(g, n.id)))
        add(n.id, 'before', 0, n.depth, (ways.get(n.id) ?? 0) > 1 ? 'On every way that leads here' : '');
    }
    if (n) out.push({ row: String(i) });
  }
  return out;
}

type Move = Pick<ConvEdit, 'id' | 'op' | 'anchor' | 'expect' | 'target' | 'targetExpect' | 'place' | 'pin'>;
const copy = (g: FlowGraph): FlowGraph => ({ ...g, nodes: Object.fromEntries(Object.entries(g.nodes).map(([id, n]) => [id, { ...n, OutputPins: n.OutputPins.map(p => ({ NextNodeIds: [...p.NextNodeIds] })) }])) });
/** The game's conversation with the moves among some edits made (the rest are shown at their lines), and why the last
 *  one can't be (''). With `only`, as they are made while a rule holds. */
export function withMoves(g: FlowGraph, edits: Move[], only = ''): { g: FlowGraph; why: string } {
  const moves = edits.filter(e => e.op === 'move' && e.target);
  if (!moves.length) return { g, why: '' };
  const c = copy(g);
  const res = applyEdits(c, moves.map((e, i) => moveOp(e, '', only, k => `$move/${i}/${k}`)), { player: '', check: () => null });
  return { g: c, why: res.at(-1)!.reason };
}

/** How a conversation plays, to tell whether two orders of moves come to the same: where every node leads (past the
 *  hubs moves leave), what each part starts with, and the order of each menu's answers. */
export function flowKey(g: FlowGraph): string {
  const past = (ids: string[]): string[] => ids.flatMap(id => (g.nodes[id]?.quiet ? past(g.nodes[id].OutputPins.flatMap(p => p.NextNodeIds)) : [id]));
  const out: string[] = [];
  for (const id of Object.keys(g.nodes).sort()) {
    const n = g.nodes[id];
    if (n.quiet) continue;
    const pins = n.OutputPins.map((p, i) => {
      const opts = p.NextNodeIds.length ? gather(g, id, i).filter(o => isOption(g, g.nodes[o])) : [];
      const order = opts.length > 1 ? opts.map(o => g.nodes[o]).sort((a, b) => a.Position.y - b.Position.y || a.Position.x - b.Position.x || (a.Id < b.Id ? -1 : 1)).map(o => o.Id) : [];
      return [...new Set(past(p.NextNodeIds))].sort().join(',') + (order.length ? '/' + order.join(',') : '');
    });
    const box = n.type === 'FlowFragment' || n.type === 'FlowDialogue';
    // (an exit with nothing after it, and a node with no way on, leave the part all the same)
    out.push([id, n.Parent, n.IsExitNode && pins.some(Boolean) ? 'x' : '', n.Target ? past([n.Target]).join(',') : '', pins.join('|'), box ? past(startsOf(g, id)).join(',') : ''].join(' '));
  }
  return out.join('\n');
}

/** Whether a line can go to a place of the script (g: with the moves made so far): '' when it can, "home" when it is
 *  there already, else why not. `key`: the script's flowKey, for asking about many places. */
export function tryMove(g: FlowGraph, id: string, p: MovePlace, only = '', key = flowKey(g)): string {
  if (p.to === id) return 'home';
  const e = fresh(g, id, p), always = withMoves(g, [e]);
  const why = always.why || (only ? withMoves(g, [e], only).why : '');
  return why || (flowKey(always.g) === key ? 'home' : '');
}
/** (a node an in-place edit changed isn't one the script of the game shows: every node here has its fingerprint) */
function fresh(g: FlowGraph, id: string, p: MovePlace): ConvEdit {
  const n = g.nodes[id];
  const e = newEdit('move', id, n.f ?? '', isOption(g, n) ? 'option' : n.type === 'FlowDialogueFragment' ? 'line' : n.type === 'FlowInstruction' ? 'step' : 'box');
  return Object.assign(e, { target: p.to, targetExpect: g.nodes[p.to]?.f ?? '', place: p.place, pin: p.pin });
}

/**
 * The edits after a line of the game goes to a place of the script the writer sees. A line that moved before has one
 * move, not a trail of them: its old one is changed, or goes when the line is back where the game has it; it stays only
 * when another line moved beside it since, and the new move alone wouldn't come to the same.
 */
export function moveLine(game: FlowGraph, edits: ConvEdit[], id: string, p: MovePlace): ConvEdit[] {
  const e = fresh(game, id, p);
  const all = [...edits, e], want = flowKey(withMoves(game, all).g);
  const mine = edits.filter(x => x.op === 'move' && x.anchor === id);
  if (!mine.length) return all;
  const without = edits.filter(x => !mine.includes(x));
  const kept = { ...e, id: mine[0].id };
  for (const way of [without, edits.flatMap(x => (x === mine[0] ? [kept] : mine.includes(x) ? [] : [x])), [...without, kept]])
    if (flowKey(withMoves(game, way).g) === want) return way;
  return all;
}
