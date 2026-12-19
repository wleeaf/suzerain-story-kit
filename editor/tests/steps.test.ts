// node --experimental-strip-types tests/steps.test.ts — moving and copying steps of a conversation's script
// (lib/steps.ts): up and down past the step beside it, out of an option or a branch at its top or bottom (into the one
// beside it, else above or below what holds it), options reordered, copies with ids of their own.
import { newLine, newChoice, newIf, type Block } from '../src/lib/model.ts';
import { locate, canMove, moveStep, moveOption, copyStep, flat, stepLabel } from '../src/lib/steps.ts';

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

console.log(`steps: ${passes} passed, ${fails} failed`);
process.exit(fails ? 1 : 0);
