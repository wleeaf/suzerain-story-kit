// Moving the game's own lines (lib/moves.ts) on a small made-up conversation: the places a line or an answer can go, the
// edits a drag leaves, and that a line dragged back leaves none. No game files needed.
import { dxGraph, type DxFile, type DxNode } from '../src/lib/dialogue.ts';
import { fpNode } from '../src/lib/fingerprint.ts';
import { canMove, flowKey, moveLine, movePlaces, tryMove, withMoves, type MovePlace } from '../src/lib/moves.ts';
import { scriptRows } from '../src/lib/script.ts';
import { movesFirst, type ConvEdit } from '../src/lib/types/convedit.ts';

let passes = 0, fails = 0;
const ok = (c: boolean, what: string) => { if (c) passes++; else { fails++; console.log('FAIL ' + what); } };
const P = '0xP', H = '0xH';
const ln = (id: string, s: string, o: string[], more: Partial<DxNode> = {}): DxNode => ({ id, k: 'line', s, ...(s === P ? { r: 1 as const } : {}), t: id, o: [o], f: fpNode('FlowDialogueFragment', s, id), ...more });
const cond = (id: string, x: string, yes: string[], no: string[]): DxNode => ({ id, k: 'if', x, o: [yes, no], f: fpNode('FlowCondition', '', '', '', x) });
// A, B, then answers X (→ x1), Y (→ y1), a rule over Z; they meet at M; then a test (T in it, nothing otherwise) and End
const dx: DxFile = { stamp: 't', format: 11, pack: 'S', players: [P], entities: [],
  conversations: [{ name: 'C', kind: 'conversation', title: 'C', subtitle: '', token: '', dialogue: 'C', root: 'R' }],
  dialogues: [{ root: 'R', nodes: [
    ln('A', H, ['B'], { st: 1 }), ln('B', H, ['X', 'Y', 'K']),
    ln('X', P, ['x1'], { pos: [0, 10] }), ln('Y', P, ['y1'], { pos: [0, 20] }), cond('K', 'V.a', ['Z'], []), ln('Z', P, ['M'], { pos: [0, 30] }),
    ln('x1', H, ['M']), ln('y1', H, ['M']), ln('M', H, ['Q']), cond('Q', 'V.b', ['T'], ['E']), ln('T', H, ['E']), ln('E', H, [], { ex: 1 }),
  ] }] };
const g = dxGraph(dx, dx.conversations[0]);
const say = (es: ConvEdit[]) => scriptRows(withMoves(g, es).g, 1000, true).map(r => ' '.repeat(r.depth) + (r.id || r.kind)).join(' ').replace(/ +/g, m => (m.length > 1 ? ' ' + '>'.repeat(m.length - 1) : ' '));
const at = (to: string, place: 'after' | 'before' = 'after', pin = 0): MovePlace => ({ to, place, pin, depth: 0, where: '' });
const base = say([]);
ok(base === 'A B menu >>X >>>x1 >>Y >>>y1 >K >>Z M Q >T E' || base.startsWith('A B menu'), 'the script: ' + base);

{ // the places
  const rows = scriptRows(g, 1000, true);
  const lines = movePlaces(rows, g, false), answers = movePlaces(rows, g, true);
  const ps = (l: typeof lines) => l.filter((x): x is MovePlace => !('row' in x));
  const has = (l: typeof lines, to: string, place: string, pin = 0) => ps(l).find(p => p.to === to && p.place === place && p.pin === pin);
  ok(!!has(lines, 'A', 'after') && !!has(lines, 'A', 'before') && !!has(lines, 'E', 'after'), 'after a line, before the first, after the last');
  ok(has(lines, 'X', 'after')?.where === 'After this answer' && has(lines, 'M', 'before')?.where === 'On every way that leads here', 'in an answer, and where the answers meet');
  ok(has(lines, 'Q', 'after', 1)?.where === 'Otherwise' && lines.some(x => 'row' in x && x.row.startsWith('else:')), 'a test’s empty “Otherwise” is a place');
  ok(!ps(lines).some(p => p.to === 'K' || (p.place === 'before' && ['X', 'Y', 'Z'].includes(p.to))), 'no line goes between a menu and its answers');
  ok(ps(answers).every(p => ['X', 'Y', 'Z'].includes(p.to)) && !!has(answers, 'X', 'before') && !!has(answers, 'Z', 'after'), 'an answer goes among answers only');
  ok(rows.filter(canMove).map(r => r.id).sort().join() === 'A,B,E,M,T,X,Y,Z,x1,y1', 'lines and answers can move; tests can’t');
  for (const p of ps(lines)) for (const id of ['A', 'x1', 'T']) { const w = tryMove(g, id, p); ok(w === '' || w === 'home', `${id} ${p.place} ${p.to}: ${w}`); }
}
{ // what a drag leaves
  const one = moveLine(g, [], 'A', at('B'));
  ok(one.length === 1 && one[0].op === 'move' && one[0].target === 'B' && !JSON.stringify(one).includes('"text":"A"'), 'one edit, with no text of the game');
  ok(say(one).startsWith('B A menu'), 'A plays after B: ' + say(one));
  ok(moveLine(g, one, 'A', at('B', 'before')).length === 0, 'dragged back, the edit goes');
  const two = moveLine(g, one, 'A', at('M'));
  ok(two.length === 1 && two[0].id === one[0].id && two[0].target === 'M', 'moved again: the same edit');
  const beside = moveLine(g, moveLine(g, [], 'x1', at('M')), 'T', at('x1'));
  const again = moveLine(g, beside, 'x1', at('A'));
  const want = flowKey(withMoves(g, [...beside, { ...beside[0], id: 'n', target: 'A', targetExpect: g.nodes.A.f! }]).g);
  ok(flowKey(withMoves(g, again).g) === want, 'a line another one moved beside goes on alone: ' + say(again));
  const other = moveLine(g, [{ ...one[0], op: 'text', id: 'w', target: '' } as ConvEdit], 'T', at('A'));
  ok(other.length === 2 && other[0].op === 'text', 'the other edits stay');
}
{ // answers
  const e = moveLine(g, [], 'X', at('Y'));
  ok(say(e).indexOf('Y') < say(e).indexOf('X') && say(e).indexOf('X') < say(e).indexOf('x1'), 'X under Y, its reply with it: ' + say(e));
  ok(moveLine(g, e, 'X', at('Y', 'before')).length === 0, 'and back: no edit, though its place on the canvas isn’t to the pixel');
  ok(tryMove(g, 'X', at('Y'), 'V.war').includes('only while'), 'not while edits wait on a rule');
  ok(tryMove(g, 'X', at('Z')) === '', 'under a rule, while another answer is always there');
  const only = moveLine(g, moveLine(g, [], 'X', at('Z')), 'Y', at('Z'));
  ok(withMoves(g, only).why.includes('the only answer there'), 'the last answer that is always offered stays: ' + withMoves(g, only).why);
}
{ // the order edits go out in
  const o = (op: string, conversation = 'C') => ({ id: op, op, conversation, anchor: '', expect: '' }) as any;
  ok(movesFirst([o('gate'), o('move'), o('relink'), o('insertAfter'), o('gate', 'D')]).map(x => x.op + x.conversation).join() === 'relinkC,gateD,moveC,gateC,insertAfterC', 'links, then moves, then the rest');
  const l = [o('gate'), o('relink')]; ok(movesFirst(l) === l, 'nothing changes without a move');
}
console.log(`moves: ${passes} passed, ${fails} failed`);
process.exit(fails ? 1 : 0);
