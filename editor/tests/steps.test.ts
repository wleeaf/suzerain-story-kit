// node --experimental-strip-types tests/steps.test.ts — moving and copying steps of a conversation's script
// (lib/steps.ts): up and down past the step beside it, out of an option or a branch at its top or bottom (into the one
// beside it, else above or below what holds it), options reordered, copies with ids of their own.
import { newLine, newChoice, newIf, type Block } from '../src/lib/model.ts';
import { locate, canMove, moveStep, moveOption, copyStep, flat, stepLabel, lineNumbers, sectionOrder, placeAfter, dropItems, canDrop, drop, type DropPlace } from '../src/lib/steps.ts';
import { newGoto, newSection } from '../src/lib/model.ts';
import { scriptRows, buttonText } from '../src/lib/script.ts';
import { GamePreview, type Step } from '../src/lib/preview.ts';
import { startsOf } from '../src/lib/dialogue.ts';
import type { FlowGraph, FlowNode } from '../src/lib/compile.ts';

let fails = 0, passes = 0;
function ok(cond: unknown, what: string) { if (cond) passes++; else { fails++; console.error('FAIL ' + what); } }

const line = (text: string): Block => ({ ...newLine('Hugo'), text } as Block);
/** A script: 1 "one", 2 a choice (A: "a1" "a2"; B: "b1"), 3 an only-if (then: "t1"; otherwise: "e1"), 4 "four". */
function script() {
  const c = newChoice() as Extract<Block, { t: 'choice' }>;
  c.options[0].menu = 'A'; c.options[0].body.push(line('a1'), line('a2'));
  c.options[1].menu = 'B'; c.options[1].body.push(line('b1'));
  const i = newIf() as Extract<Block, { t: 'if' }>;
  i.then.push(line('t1')); i.else.push(line('e1'));
  return { body: [line('one'), c, i, line('four')] as Block[], c, i };
}
const text = (bs: Block[]) => bs.map(b => b.t === 'line' ? b.text : b.t);
const idOf = (bs: Block[], t: string) => { let id = ''; for (const r of flat(bs)) { const f = locate(bs, [], r.id); if (f?.b.t === 'line' && f.b.text === t) id = r.id; } return id; };
function mv(body: Block[], t: string, d: number) { const f = locate(body, [], idOf(body, t))!; return moveStep(f, d); }

{ // past the step beside it, a choice moved whole
  const { body } = script();
  ok(mv(body, 'one', 1) && text(body).join() === 'choice,one,if,four', 'a line moves down past a choice, whole');
  ok(mv(body, 'one', -1) && text(body).join() === 'one,choice,if,four', 'and back up');
  const top = locate(body, [], idOf(body, 'one'))!;
  ok(!canMove(top, -1) && !moveStep(top, -1), 'the first step of the script can’t move up');
  const last = locate(body, [], idOf(body, 'four'))!;
  ok(!canMove(last, 1), 'the last can’t move down');
}
{ // out of an option, into the one beside it
  const { body, c } = script();
  ok(mv(body, 'a2', 1) && text(c.options[0].body).join() === 'a1' && text(c.options[1].body).join() === 'a2,b1', 'the bottom of option A moves down to the top of B');
  ok(mv(body, 'a2', -1) && text(c.options[0].body).join() === 'a1,a2' && text(c.options[1].body).join() === 'b1', 'and back up to the bottom of A');
  ok(canMove(locate(body, [], idOf(body, 'a1'))!, -1), 'the top of an option can move up');
  ok(mv(body, 'a1', -1) && text(body).join() === 'one,a1,choice,if,four' && text(c.options[0].body).join() === 'a2', 'the top of option A moves up, above the choice');
  ok(mv(body, 'b1', 1) && text(body).join() === 'one,a1,choice,b1,if,four' && c.options[1].body.length === 0, 'the bottom of the last option moves down, below the choice');
}
{ // out of a branch
  const { body, i } = script();
  ok(mv(body, 't1', 1) && i.then.length === 0 && text(i.else).join() === 't1,e1', '"then"’s bottom moves down to the top of "otherwise"');
  ok(mv(body, 'e1', 1) && text(body).join() === 'one,choice,if,e1,four', '"otherwise"’s bottom moves down, below the only-if');
  ok(mv(body, 't1', -1) && text(i.then).join() === 't1' && i.else.length === 0, '"otherwise"’s top moves up to the bottom of "then"');
  ok(mv(body, 't1', -1) && text(body).join() === 'one,choice,t1,if,e1,four', '"then"’s top moves up, above the only-if');
}
{ // deeper: a step in an only-if inside an option goes out one level at a time
  const { body, c } = script();
  const inner = newIf() as Extract<Block, { t: 'if' }>; inner.then.push(line('deep'));
  c.options[0].body.push(inner);
  const f = locate(body, [], idOf(body, 'deep'))!;
  ok(f.outer?.length === 2 && f.num === '2A.3a.1', `a step two levels in knows both: ${f.num}`);
  ok(mv(body, 'deep', -1) && text(c.options[0].body).join() === 'a1,a2,deep,if', 'it moves up, out of the only-if, still in option A');
}
{ // a step in a section
  const s = [line('s1'), line('s2')];
  const f = locate([], [{ id: 'S', name: 'S', body: s }], s[1].id)!;
  ok(moveStep(f, -1) && text(s).join() === 's2,s1' && !canMove(locate([], [{ id: 'S', name: 'S', body: s }], s[1].id)!, 1), 'a section’s steps move and stay in their section');
}
{ // options reordered
  const { c } = script();
  const a = c.options[0].id;
  ok(moveOption(c, 0, 1) && c.options[1].id === a && c.options.length === 2, 'an option moves down');
  ok(!moveOption(c, 1, 1) && moveOption(c, 1, -1) && c.options[0].id === a, 'not past the end; and back up');
}
{ // copies
  const { body, c } = script();
  const k = copyStep(c);
  const ids = (bs: Block[]) => flat(bs).map(r => r.opt || r.id);
  const all = ids(body), mine = ids([k]);
  ok(mine.length === ids([c]).length && mine.every(id => !all.includes(id)) && new Set(mine).size === mine.length, 'a copy of a choice has ids of its own, all through');
  ok(k.t === 'choice' && k.options[0].menu === 'A' && text(k.options[0].body).join() === 'a1,a2', 'and the same content');
  k.t === 'choice' && (k.options[0].menu = 'changed');
  ok(c.options[0].menu === 'A', 'changing the copy leaves the original');
  ok(stepLabel(line('“Romus. The treasury is thin. My family could lend.”')).startsWith('“Romus. The treasury') && stepLabel(c) === 'Choice', `labels: ${stepLabel(line('“Romus. The treasury is thin.”'))}`);
}

// Line numbers in reading order, and sections in the order a reader meets them.
{
  const { body } = script();
  const n = lineNumbers([body]);
  const byText = (t: string) => { let id = ''; const walk = (bs: Block[]) => bs.forEach(b => { if (b.t === 'line' && b.text === t) id = b.id; if (b.t === 'choice') b.options.forEach(o => walk(o.body)); if (b.t === 'if') { walk(b.then); walk(b.else); } }); walk(body); return n.get(id); };
  ok(['one', 'a1', 'a2', 'b1', 't1', 'e1', 'four'].map(byText).join() === '1,2,3,4,5,6,7', 'lines are numbered 1, 2, 3… in reading order: ' + ['one', 'a1', 'a2', 'b1', 't1', 'e1', 'four'].map(byText).join());
  const s1 = newSection('Late', [line('late')]), s2 = newSection('Early', [line('early'), newGoto('')]), s3 = newSection('Unused', [line('x')]);
  (s2.body[1] as Extract<Block, { t: 'goto' }>).to = s1.id;
  const main = [line('start'), newGoto(s2.id)];
  ok(sectionOrder(main, [s1, s2, s3]).join() === '1,0,2', 'sections: the one the script goes on at first, then the one it goes on at, then unused ones');
}

// A game conversation in parts: branches that meet only at the end don't sink the script ever deeper.
{
  const nodes: Record<string, FlowNode> = {};
  const P = 'PLAYER', V = 'VINA';
  let y = 0;
  const node = (Id: string, type: string, outs: string[][], extra: Partial<FlowNode> = {}) =>
    (nodes[Id] = { Id, type, Parent: 'D', IsStartNode: false, IsExitNode: false, OutputPins: outs.map(o => ({ NextNodeIds: o })), Position: { x: 0, y: y++ }, ...extra });
  const say = (Id: string, who: string, text: string, next: string[]) => node(Id, 'FlowDialogueFragment', [next], { Speaker: who, Text: text });
  nodes.D = { Id: 'D', type: 'FlowDialogue', Parent: '', IsStartNode: false, IsExitNode: false, OutputPins: [{ NextNodeIds: [] }], Position: { x: 0, y: 0 } };
  // L1, then a menu A/B/C; A and B have a short reply and meet at L2; C goes a long way (8 lines) and meets at END.
  // L2, then a rule: when it holds, a long run to END; otherwise END straight away.
  say('L1', V, 'Hello.', ['A', 'B', 'C']); nodes.L1.IsStartNode = true;
  say('A', P, 'Yes.', ['RA']); say('RA', V, 'Good.', ['L2']);
  say('B', P, 'No.', ['RB']); say('RB', V, 'Pity.', ['L2']);
  say('C', P, 'Tell me more.', ['C1']);
  for (let i = 1; i <= 8; i++) say('C' + i, V, 'More ' + i, [i < 8 ? 'C' + (i + 1) : 'END']);
  say('L2', V, 'Anyway.', ['K']);
  node('K', 'FlowCondition', [['K1'], ['END']], { Expression: 'X.Y == true' });
  for (let i = 1; i <= 7; i++) say('K' + i, V, 'Rule ' + i, [i < 7 ? 'K' + (i + 1) : 'END']);
  say('END', V, 'Bye.', []); nodes.END.IsExitNode = true;
  const g: FlowGraph = { dialogueId: 'D', start: 'D', nodes, players: [P] };
  const rows = scriptRows(g);
  const show = rows.map(r => `${'  '.repeat(r.depth)}${r.kind}${r.part ? ' ' + r.part : ''}${r.text ? ' ' + r.text : ''}`).join('\n');
  ok(Math.max(...rows.map(r => r.depth)) <= 2, 'the script stays shallow:\n' + show);
  ok(rows.filter(r => r.kind === 'line' || r.kind === 'option').map(r => r.no).join() === Array.from({ length: rows.filter(r => r.kind === 'line' || r.kind === 'option').length }, (_, i) => i + 1).join(), 'lines and options are numbered in the order shown');
  const iA = rows.findIndex(r => r.text === 'Good.'), iL2 = rows.findIndex(r => r.text === 'Anyway.');
  ok(rows[iA].depth === 2 && rows.slice(iA + 1, iL2).every(r => r.kind !== 'part'), 'a short reply sits under its option: ' + rows[iA].depth);
  const c = rows.findIndex(r => r.text === 'Tell me more.');
  ok(rows[c + 1]?.kind === 'goto' && !!rows[c + 1].part, 'a long branch is a part of its own, pointed to from its option');
  const partC = rows.findIndex(r => r.kind === 'part' && r.part === rows[c + 1].part);
  ok(partC > iL2 && rows[partC + 1]?.text === 'More 1' && rows[partC + 1].depth === 0, 'and comes after the main line of the scene, unindented');
  const end = rows.findIndex(r => r.text === 'Bye.');
  ok(end > rows.findIndex(r => r.text === 'Rule 7') && end > rows.findIndex(r => r.text === 'More 8') && rows[end - 1]?.kind === 'part', 'where everything meets is last, a part of its own');
  ok(rows.filter(r => r.id === 'END').length === 1 && rows.filter(r => r.kind === 'line' && r.id).length === new Set(rows.filter(r => r.kind === 'line').map(r => r.id)).size, 'no line is shown twice');
}

// The game's flow rules, in the script and in "Try it": boxes with several starts, exits, menus after answers, loops.
{
  const P = 'PLAYER', V = 'VINA';
  const graph = (add: (say: (id: string, who: string, next: string[], x?: Partial<FlowNode>) => void, node: (id: string, type: string, outs: string[][], x?: Partial<FlowNode>) => void) => void): FlowGraph => {
    const nodes: Record<string, FlowNode> = {};
    let y = 1;
    const node = (Id: string, type: string, outs: string[][], x: Partial<FlowNode> = {}) => {
      nodes[Id] = { Id, type, Parent: 'D', IsStartNode: false, IsExitNode: false, OutputPins: outs.map(o => ({ NextNodeIds: o })), Position: { x: 0, y: y++ }, ...x };
    };
    node('D', 'FlowDialogue', [[]], { Parent: '' });
    add((id, who, next, x = {}) => node(id, 'FlowDialogueFragment', [next], { Speaker: who, Text: id, ...x }), node);
    return { dialogueId: 'D', start: 'D', nodes, players: [P] };
  };
  const said = (st: Step[]) => st.map(s => s.k === 'line' ? s.text : s.k === 'choices' ? `[${s.options.map(o => o.menu).join('|')}]` : s.k === 'set' ? `set ${s.code}` : s.k).join(' ');
  /** Plays on, picking the first option of every menu. */
  const play = (g: FlowGraph, vars: Record<string, any> = {}, picks: string[] = []) => {
    const p = new GamePreview(g, [], x => x, vars), out: Step[] = [];
    for (let i = 0; i < 20 && !p.done; i++) {
      let st = p.advance();
      out.push(...st);
      for (let m = st.find(s => s.k === 'choices'); m && m.k === 'choices'; m = st.find(s => s.k === 'choices')) { st = p.choose(picks.shift() ?? m.options[0].id); out.push(...st); }
    }
    return said(out);
  };
  const shown = (g: FlowGraph) => new Set(scriptRows(g).filter(r => r.id).map(r => r.id));

  // an answer that leads straight to more answers shows them; one reached on its own is an option too
  const again = graph(say => { say('Hi', V, ['A', 'B'], { IsStartNode: true }); say('A', P, ['A1', 'A2']); say('B', P, []); say('A1', P, ['Bye']); say('A2', P, ['Bye']); say('Bye', V, []); });
  ok(play(again) === 'Hi [A|B] A [A1|A2] A1 Bye end', 'an answer that leads to answers is followed by their menu: ' + play(again));
  const alone = graph((say, node) => { node('S', 'FlowInstruction', [['A', 'B']], { Expression: 'X.N = 1;', IsStartNode: true }); say('A', P, []); say('B', P, []); });
  ok(play(alone) === 'set X.N = 1; [A|B] A end', 'answers reached after a change, with no line before them, are a menu: ' + play(alone));

  // changes that follow a line straight on count for the rules of its answers; those on the way to one answer run when it is picked
  const ruled = graph((say, node) => { say('Hi', V, ['S'], { IsStartNode: true }); node('S', 'FlowInstruction', [['K', 'S2']], { Expression: 'X.N = 1;' });
    node('K', 'FlowCondition', [['A'], ['B']], { Expression: 'X.N == 1' }); node('S2', 'FlowInstruction', [['C']], { Expression: 'X.N = 2;' }); say('A', P, []); say('B', P, []); say('C', P, []); });
  ok(play(ruled, { 'X.N': 0 }, ['C']) === 'Hi set X.N = 1; [A|C] set X.N = 2; C end', 'changes before a menu run before it: ' + play(ruled, { 'X.N': 0 }, ['C']));

  // a box with several starts: every start's answers are offered; without answers the first it can enter plays
  const inBox = { Parent: 'BOX' };
  const starts = graph((say, node) => { say('Hi', V, ['BOX'], { IsStartNode: true }); node('BOX', 'FlowFragment', [['After']]);
    say('A', P, ['RA'], { ...inBox, IsStartNode: true }); node('K', 'FlowCondition', [['B'], []], { ...inBox, IsStartNode: true, Expression: 'X.Y == true' }); say('B', P, [], inBox); say('RA', V, [], { ...inBox, IsExitNode: true });
    say('After', V, []); });
  ok(startsOf(starts, 'BOX').join() === 'A,K', 'all marked starts of a box: ' + startsOf(starts, 'BOX').join());
  ok(play(starts, { 'X.Y': true }) === 'Hi [A|B] A RA After end' && play(starts) === 'Hi [A] A RA After end', 'the menu offers the answers of every start, and an exit goes on after the box: ' + play(starts, { 'X.Y': true }));
  ok(['A', 'B', 'RA', 'After'].every(x => shown(starts).has(x)), 'the script shows every start');
  const ends = structuredClone(starts); ends.nodes.After.IsExitNode = true;
  ok(scriptRows(ends).filter(r => r.exit).map(r => r.id).join() === 'After', 'a line is marked as the end only where the conversation ends, not where it leaves a box');
  const either = graph((say, node) => { node('BOX', 'FlowFragment', [[]], { IsStartNode: true }); node('K1', 'FlowCondition', [['State'], []], { ...inBox, IsStartNode: true, Expression: 'X.State == true' });
    node('K2', 'FlowCondition', [['Plain'], []], { ...inBox, IsStartNode: true, Expression: 'X.State == false' }); say('State', V, [], inBox); say('Plain', V, [], inBox); });
  ok(play(either, { 'X.State': true }) === 'State end' && play(either, { 'X.State': false }) === 'Plain end', 'the first start the rules let in: ' + play(either, { 'X.State': false }));
  ok(shown(either).has('State') && shown(either).has('Plain'), 'the script shows both');
  // (today's index gives no position to most starts: they keep the order of the index)
  const bare0 = structuredClone(either); for (const n of Object.values(bare0.nodes)) n.Position = { x: 0, y: 0 };
  ok(startsOf(bare0, 'BOX').join() === 'K1,K2', 'starts without a position keep their order');
  const free = graph((say, node) => { node('BOX', 'FlowFragment', [[]], { IsStartNode: true }); say('R', V, [], { ...inBox, Position: { x: 9, y: 1 } }); say('L', V, [], { ...inBox, Position: { x: 2, y: 5 } }); });
  ok(startsOf(free, 'BOX').join() === 'L', 'with no start marked, the leftmost one');

  // a part that loops back to its own first step, through an "End()" with a link left on it
  const loop = graph((say, node) => { say('Hi', V, ['K'], { IsStartNode: true }); node('K', 'FlowCondition', [['One'], ['Two']], { Expression: 'X.Y == true' });
    say('One', V, ['E']); say('Two', V, ['E']); node('E', 'FlowInstruction', [['S']], { Expression: 'End();', IsExitNode: true }); node('S', 'FlowInstruction', [['E']], { Expression: 'X.N = 1;' }); });
  const lr = scriptRows(loop);
  ok(lr.length < 12 && lr.at(-1)?.kind !== 'more' && ['One', 'Two'].every(x => lr.some(r => r.id === x)), 'End() goes nowhere: ' + lr.length);
  const ring = graph((say) => { say('Hi', V, ['R1'], { IsStartNode: true }); say('R1', V, ['R2']); say('R2', V, ['R1']); });
  const rr = scriptRows(ring);
  ok(rr.length < 10 && rr.filter(r => r.kind === 'line').length === 3, 'a part that leads back to its own first line is shown once: ' + rr.map(r => r.kind).join());
}

// An option's button text is shown only when it says something its spoken line doesn't start with.
{
  ok(buttonText('“Lileas, can you explain the situation?”', '"Lileas, can you explain the situation?"') === undefined, 'other quote marks: the same sentence, shown once');
  ok(buttonText('"O Lord, bless the blasphemers..."', '"O Lord, bless the blasphemers, for they too stand"') === undefined, 'a button cut short with … is the start of the line');
  ok(buttonText('"Deal."\r\n', '"Deal."') === undefined && buttonText('. ', 'Anything.') === undefined, 'trailing spaces and an empty button');
  ok(buttonText('Bow.', "I returned Duke Reinhart's bow.") === 'Bow.' && buttonText('Go faster yourself.', 'I urged my own horse on.') === 'Go faster yourself.', 'a button that says something else is kept');
}

// --- a new step goes right after the selected one ---
{
  const { body, c, i } = script();
  const at = (t: string, opt = '') => { const f = locate(body, [], opt ? c.id : idOf(body, t), opt)!; return placeAfter(f); };
  ok(at('one').list === body && at('one').at === 1, 'after a line: right under it, not at the end');
  ok(at('a1').list === c.options[0].body && at('a1').at === 1, 'after a line in an option: under it, in the option');
  ok(at('', c.options[0].id).list === c.options[0].body && at('', c.options[0].id).at === 0, 'after an option: the first thing that follows it');
  const p = placeAfter(locate(body, [], i.id)!);
  ok(p.list === body && p.at === 3, 'after an only-if: under the whole of it');
  const or = newIf() as Extract<Block, { t: 'if' }>, or2 = newIf() as Extract<Block, { t: 'if' }>;
  i.else.splice(0, 1, or); or.else.push(or2);
  const q = placeAfter(locate(body, [], or2.id)!);
  ok(q.list === body && q.at === 3, 'after an "or if": under the whole chain, which stays a chain');
  or2.then.push(newIf());
  const r = placeAfter(locate(body, [], or2.then[0].id)!);
  ok(r.list === or2.then && r.at === 1, 'an only-if alone in a "then" isn’t part of the chain');
}
// --- dragging: the places in the table's order, and what a drop does ---
{
  const { body, c, i } = script();
  const places = (b = body) => dropItems(b).filter((x): x is DropPlace => !('row' in x));
  const rows = dropItems(body).flatMap(x => ('row' in x ? [x.row] : []));
  ok(rows.filter(r => !r.startsWith('else:')).join() === flat(body).map(r => (r.opt ? `${r.id}:${r.opt}` : r.id)).join(), 'the rows are the table’s, in its order');
  const find = (list: Block[], at: number) => places().find(p => p.list === list && p.at === at)!;
  const f = (t: string) => locate(body, [], idOf(body, t))!;
  const under = dropItems(body), a2 = under.findIndex(x => 'row' in x && x.row === `${c.id}:${c.options[1].id}`);
  ok((under[a2 - 2] as DropPlace).list === c.options[0].body && (under[a2 - 2] as DropPlace).at === 2, 'above option B is the end of option A');
  ok(places().filter(p => p.list === c.options[0].body).every(p => p.depth === 1 && p.where === 'In option A'), 'places in an option are one step in, and say so');

  ok(!drop(f('one'), find(body, 0)) && !drop(f('one'), find(body, 1)), 'dropped where it is: nothing changes');
  ok(drop(f('one'), find(body, 3)) && text(body).join() === 'choice,if,one,four', 'down, past two steps');
  ok(drop(f('four'), find(body, 0)) && text(body).join() === 'four,choice,if,one', 'up to the top');
  ok(drop(f('one'), find(c.options[0].body, 1)) && text(c.options[0].body).join() === 'a1,one,a2' && text(body).join() === 'four,choice,if', 'into an option, between its lines');
  ok(drop(f('b1'), find(i.else, 1)) && text(i.else).join() === 'e1,b1' && !c.options[1].body.length, 'from an option into an otherwise');
  ok(drop(f('b1'), find(c.options[1].body, 0)) && text(c.options[1].body).join() === 'b1', 'and into an option with nothing under it');
  ok(!canDrop(locate(body, [], c.id)!, find(c.options[0].body, 0)) && !drop(locate(body, [], c.id)!, find(c.options[0].body, 0)), 'a choice can’t go into its own option');
  ok(drop(locate(body, [], c.id)!, find(i.then, 1)) && text(i.then).join() === 't1,choice' && text(c.options[0].body).join() === 'a1,one,a2', 'a choice moves whole');
  const n = flat(body).length;
  ok(new Set(flat(body).map(r => r.id + r.opt)).size === n && n === rows.length - 1, 'nothing is lost or doubled');

  // options
  const opt = (k: number) => locate(body, [], c.id, c.options[k].id)!;
  const spot = (at: number) => places().find(p => p.choice === c && p.at === at)!;
  ok(!canDrop(opt(0), find(body, 0)) && !canDrop(f('four'), spot(0)), 'an option goes only among options, a step only among steps');
  ok(drop(opt(0), spot(2)) && c.options.map(o => o.menu).join() === 'B,A' && c.options[1].body.length === 3, 'an option moves with what follows it');
  const c2 = newChoice() as typeof c; body.push(c2);
  const other = places().find(p => p.choice === c2 && p.at === 1)!;
  ok(drop(opt(0), other) && c2.options[1].menu === 'B' && c.options.length === 1, 'and into another choice');
  ok(!canDrop(opt(0), other), 'a choice keeps its last option');
  const deep = newChoice() as typeof c; c2.options[1].body.push(deep);
  ok(!canDrop(locate(body, [], c2.id, c2.options[1].id)!, places().find(p => p.choice === deep)!), 'an option can’t go into a choice it holds');
}

console.log(`steps: ${passes} passed, ${fails} failed`);
process.exit(fails ? 1 : 0);
