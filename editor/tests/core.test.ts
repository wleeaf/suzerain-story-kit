// node --experimental-strip-types tests/core.test.ts <game-index.json>
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { compile } from '../src/lib/compile.ts';
import { Preview } from '../src/lib/preview.ts';
import { refs } from '../src/lib/expr.ts';
import type { Mod } from '../src/lib/model.ts';

const ix = JSON.parse(readFileSync(process.argv[2], 'utf8'));
let fails = 0;
const ok = (c: boolean, m: string) => { if (!c) { fails++; console.log('FAIL', m); } else console.log('ok  ', m); };

ok(JSON.stringify(refs('A.B >= 3 && !C.D || Fn(E.F)')) === JSON.stringify({ reads: ['A.B', 'C.D', 'E.F'], writes: [], calls: ['Fn'] }), 'refs');
ok(JSON.stringify(refs('X.Y += 2; Z.W = true;').writes) === '["X.Y","Z.W"]', 'writes');

const mod: Mod = {
  format: 1, id: 'test-mod', name: 'Test Mod', version: '0.1.0', description: '', pack: 'StoryPack_Rizia', idSeed: '4D4B',
  variables: [{ name: 'TestMod.Met', type: 'Boolean', value: 'False', description: '' }, { name: 'TestMod.Count', type: 'Integer', value: '0', description: '' }],
  conversations: [{
    key: 'TestMod_Hello', title: 'Hello', subtitle: 'A test', type: 'Administration', token: 'Rizia_City_PorteDrazon',
    placement: { mode: 'with', fragment: 'Turn01_A_TorasPoliticalOverview' }, condition: '', onBegin: '', onEnd: '',
    body: [
      { t: 'if', id: 'i1', cond: 'TestMod.Met == false', then: [{ t: 'line', id: 'l1', speaker: 'Hugo Toras', text: 'First time, Your Majesty.' }], else: [{ t: 'line', id: 'l2', speaker: 'Hugo Toras', text: 'Again?' }] },
      { t: 'choice', id: 'c1', options: [
        { id: 'o1', menu: 'Be kind.', text: '', cond: '', effects: 'TestMod.Count += 1;', body: [{ t: 'line', id: 'l3', speaker: 'Hugo Toras', text: 'Thank you.' }] },
        { id: 'o2', menu: 'Hidden option', text: '', cond: 'TestMod.Count > 5', effects: '', body: [] },
        { id: 'o3', menu: 'Leave.', text: 'I left.', cond: '', effects: '', body: [{ t: 'end', id: 'e1' }] },
      ] },
      { t: 'set', id: 's1', code: 'TestMod.Met = true;' },
      { t: 'line', id: 'l4', speaker: 'Hugo Toras', text: 'Goodbye.' },
    ],
  }],
};
const hugo = ix.entities.CharacterData.find((c: any) => c.name === 'Hugo Toras');
ok(!!hugo, 'Hugo is in the index');
const out = compile(mod, ix);
console.log('errors', out.errors, 'warnings', out.warnings);
ok(out.errors.length === 0, 'compiles without errors');
ok(Object.keys(out.files).sort().join() === ['ConversationData', 'FlowConditionData', 'FlowDialogueData', 'FlowDialogueFragmentData', 'FlowFragmentData', 'FlowInstructionData', '_GameFlow', '_StoryPacks', '_Variables'].sort().join(), 'files: ' + Object.keys(out.files).join());
ok(out.files.ConversationData.items[0].ConversationProperties.Dialogue === 'Rizia/Test Mod/TestMod_Hello', 'dialogue path');
ok(compile(mod, ix).files.FlowDialogueFragmentData.items[0].Id === out.files.FlowDialogueFragmentData.items[0].Id, 'ids are stable');

{
  const other = structuredClone(mod);
  other.conversations[0].condition = 'BaseGame.Agnolia_Alliance == false && RiziaDLC.Resources_Budget >= 1';
  const w = compile(other, ix).warnings;
  ok(w.some(x => x.includes('BaseGame.Agnolia_Alliance') && x.includes('belongs to Sordland')) && !w.some(x => x.includes('RiziaDLC.Resources_Budget')), 'warns about another story\'s value: ' + w.join(' / '));
}
const names = new Map(ix.entities.CharacterData.map((c: any) => [c.id, c.name]));
const p = new Preview(out.graphs.TestMod_Hello, mod.variables, id => names.get(id) as string);
let s = p.advance();
console.log(s);
ok(s[0].k === 'line' && (s[0] as any).text === 'First time, Your Majesty.', 'first branch');
ok(s.at(-1)!.k === 'choices' && (s.at(-1) as any).options.length === 2, 'menu hides the conditional option');
s = p.choose((s.at(-1) as any).options[0].id);
console.log(s);
ok(s.some(x => x.k === 'set') && s.some(x => x.k === 'line' && (x as any).text === 'Thank you.'), 'option runs effects and its lines');
s = p.advance(); console.log(s);
ok(s.some(x => x.k === 'set' && (x as any).changes[0].startsWith('TestMod.Met')) && s.some(x => (x as any).text === 'Goodbye.'), 'continues after the choice');
s = p.advance(); console.log(s);
ok(s.at(-1)!.k === 'end' && p.vars.get('TestMod.Count') === 1, 'ends with the count set');

const p2 = new Preview(out.graphs.TestMod_Hello, mod.variables, id => names.get(id) as string, { 'TestMod.Met': true });
const m = p2.advance(); ok((m[0] as any).text === 'Again?', 'second branch'); s = p2.choose((m.at(-1) as any).options[1].id);
console.log(s);
ok(s.some(x => x.k === 'line' && (x as any).text === 'I left.') && s.at(-1)!.k === 'end', 'leave ends the conversation');

// A repeating menu: two questions, each once, and a way out.
const menuMod: Mod = structuredClone(mod);
menuMod.conversations[0].body = [
  { t: 'line', id: 'm0', speaker: 'Hugo Toras', text: 'Ask, then.' },
  { t: 'choice', id: 'm1', repeat: true, options: [
    { id: 'q1', menu: 'About the army?', text: '', cond: '', effects: '', once: true, body: [{ t: 'line', id: 'a1', speaker: 'Hugo Toras', text: 'Loyal, for now.' }] },
    { id: 'q2', menu: 'About the church?', text: '', cond: '', effects: '', once: true, body: [{ t: 'line', id: 'a2', speaker: 'Hugo Toras', text: 'Restless.' }] },
    { id: 'q3', menu: 'That is all.', text: '', cond: '', effects: '', leave: true, body: [] },
  ] },
  { t: 'line', id: 'm9', speaker: 'Hugo Toras', text: 'Good night.' },
];
const mo = compile(menuMod, ix);
ok(mo.errors.length === 0, 'repeating menu compiles ' + mo.errors.join('; '));
ok(mo.files._Variables.items.some((v: any) => v.name.startsWith('TestMod.TestMod_Hello_')), 'once flags become variables');
const pm = new Preview(mo.graphs.TestMod_Hello, mo.files._Variables.items, id => names.get(id) as string);
let st = pm.advance();
const menu = () => (st.at(-1) as any).options.map((o: any) => o.menu);
ok(menu().length === 3, 'menu has three options');
st = pm.choose((st.at(-1) as any).options[0].id); if (st.at(-1)!.k !== 'choices') st = [...st, ...pm.advance()];
ok(menu().join() === 'About the church?,That is all.', 'asked question is gone: ' + menu().join());
st = pm.choose((st.at(-1) as any).options[1].id); if (st.at(-1)!.k === 'line') st = [...st, ...pm.advance()];
ok(st.some(x => (x as any).text === 'Good night.'), 'leaving goes on with the story');
const bad = structuredClone(menuMod); (bad.conversations[0].body[1] as any).options[2].leave = false;
ok(compile(bad, ix).errors.some(e => e.includes('option that leaves it')), 'a menu with no way out is an error');

// Rules as rows.
import('../src/lib/rules.ts').then(r => {
  const c = r.parseCondition('RiziaDLC.Resources_Budget >= 3 && !MyMod.Met');
  ok(!!c && c.items.length === 2 && c.items[1].val === 'false' && r.formatCondition(c!) === 'RiziaDLC.Resources_Budget >= 3 && MyMod.Met == false', 'condition rows');
  ok(r.parseCondition('(A.B || C.D) && E.F') === null, 'mixed and/or stays code');
  const ch = r.parseChanges('MyMod.Met = true;\nRiziaDLC.Resources_Budget -= 2;');
  ok(!!ch && ch.length === 2 && ch[1].op === 'sub' && r.formatChanges(ch!) === 'MyMod.Met = true;\nRiziaDLC.Resources_Budget -= 2;', 'change rows');
  ok(r.parseChanges('AddConversant("x");') === null, 'function calls stay code');
  });
if (process.argv[3]) {
  mkdirSync(process.argv[3] + '/data', { recursive: true });
  writeFileSync(process.argv[3] + '/mod.json', JSON.stringify(out.manifest, null, 2));
  for (const [f, v] of Object.entries(out.files)) writeFileSync(`${process.argv[3]}/data/${f}.json`, JSON.stringify(v, null, 1));
  console.log('wrote', process.argv[3]);
}
