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

if (process.argv[3]) {
  mkdirSync(process.argv[3] + '/data', { recursive: true });
  writeFileSync(process.argv[3] + '/mod.json', JSON.stringify(out.manifest, null, 2));
  for (const [f, v] of Object.entries(out.files)) writeFileSync(`${process.argv[3]}/data/${f}.json`, JSON.stringify(v, null, 1));
  console.log('wrote', process.argv[3]);
}
process.exit(fails ? 1 : 0);
