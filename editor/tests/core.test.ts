// node --experimental-strip-types tests/core.test.ts <game-index.json>
import { readFileSync, writeFileSync, mkdirSync, rmSync } from 'node:fs';
import { compile } from '../src/lib/compile.ts';
import { Preview } from '../src/lib/preview.ts';
import { refs, parse, isTrue, run, tokenize, type Env, type Value } from '../src/lib/expr.ts';
import { type Mod, keyFor, migrateMod } from '../src/lib/model.ts';
import { parseCondition, formatCondition, parseChanges, formatChanges } from '../src/lib/rules.ts';
import { zip } from '../src/lib/zip.ts';
import { modFiles } from '../src/lib/exporter.ts';
import { normalizeIndex } from '../src/lib/gameindex.ts';
import { sampleMod } from './sample-mod.ts';
import { TYPES, newItem } from '../src/lib/types/index.ts';
import { councillors } from '../src/lib/types/schema.ts';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';

const ix = JSON.parse(readFileSync(process.argv[2], 'utf8'));
let fails = 0;
const ok = (c: boolean, m: string) => { if (!c) { fails++; console.log('FAIL', m); } else console.log('ok  ', m); };

ok(JSON.stringify(refs('A.B >= 3 && !C.D || Fn(E.F)')) === JSON.stringify({ reads: ['A.B', 'C.D', 'E.F'], writes: [], calls: ['Fn'] }), 'refs');
ok(JSON.stringify(refs('X.Y += 2; Z.W = true;').writes) === '["X.Y","Z.W"]', 'writes');

const mod: Mod = {
  format: 1, id: 'test-mod', name: 'Test Mod', version: '0.1.0', description: '', pack: 'StoryPack_Rizia', idSeed: '4D4B', items: [],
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
{
  const r = { parseCondition, formatCondition, parseChanges, formatChanges };
  const c = r.parseCondition('RiziaDLC.Resources_Budget >= 3 && !MyMod.Met');
  ok(!!c && c.items.length === 2 && c.items[1].val === 'false' && r.formatCondition(c!) === 'RiziaDLC.Resources_Budget >= 3 && MyMod.Met == false', 'condition rows');
  ok(r.parseCondition('(A.B || C.D) && E.F') === null, 'mixed and/or stays code');
  const ch = r.parseChanges('MyMod.Met = true;\nRiziaDLC.Resources_Budget -= 2;');
  ok(!!ch && ch.length === 2 && ch[1].op === 'sub' && r.formatChanges(ch!) === 'MyMod.Met = true;\nRiziaDLC.Resources_Budget -= 2;', 'change rows');
  ok(r.parseChanges('AddConversant("x");') === null, 'function calls stay code');
}

// --- Bugs found 2026-12-13 ---
const env = (vars: Record<string, Value>): Env => ({ get: k => vars[k], set: (k, v) => { vars[k] = v; }, call: () => undefined });
const throws = (f: () => unknown) => { try { f(); return false; } catch { return true; } };

// expr: the game reads newlines as spaces (247 of its own conditions span lines).
ok(!throws(() => parse('BaseGame.Agnolia_Alliance == true ||\nBaseGame.Agnolia_HeljilandRecognised == true\n')) &&
  parse('BaseGame.Agnolia_Alliance == true ||\nBaseGame.Agnolia_HeljilandRecognised == true\n').length === 1, 'a condition may span lines');
ok(isTrue('A.X \n+\nA.Y >= 6', env({ 'A.X': 3, 'A.Y': 3 })), 'a sum across lines is one expression');
// expr: Lua truth (MoonSharp CastToBool): 0 and "" are true; only false and nil are false.
ok(isTrue('A.Count', env({ 'A.Count': 0 })) && !isTrue('!A.Count', env({ 'A.Count': 0 })) && isTrue('A.Text', env({ 'A.Text': '' })), 'Lua truth: 0 and "" are true');
ok(run('A.Count || 5', env({ 'A.Count': 0 })) === 0, 'Lua "or" keeps a true-ish 0');
// expr: EvalBool returns true when nothing is left after the comments are stripped.
ok(isTrue('// RENATA IS HERE', env({})), 'a comment-only condition is true, as in the game');
// expr: "//" inside quotes is text; an unclosed quote is an error, not silently accepted.
ok(tokenize('PlayMusic("a//b")').some(t => t.k === 'str' && t.v === 'a//b'), '"//" inside quotes is not a comment');
ok(throws(() => parse('AddConversant("Hugo Toras)')), 'an unclosed quote is an error');
ok(run('"a\\nb"', env({})) === 'a\nb' && run('"say \\"hi\\""', env({})) === 'say "hi"', 'string escapes');
// expr: the game turns "X++" / "X--" into X = X + 1 / X - 1; "--" elsewhere starts a Lua comment.
{
  const v: Record<string, Value> = { 'A.C': 2 };
  run('A.C++;\nA.C++', env(v)); run('A.C--;', env(v));
  ok(v['A.C'] === 3, 'X++ and X-- statements: ' + v['A.C']);
  ok(JSON.stringify(refs('A.B = 3 -- note to self')) === JSON.stringify({ reads: [], writes: ['A.B'], calls: [] }), '-- starts a Lua comment');
}
ok(run('-3 % 2', env({})) === 1, 'Lua modulo floors');

// rules: negative numbers survive the rows round trip.
{
  const c = parseCondition('BaseGame.Capitalist <= -10');
  ok(!!c && c.items[0].val === '-10' && formatCondition(c) === 'BaseGame.Capitalist <= -10', 'negative number in a rule row');
  const ch = parseChanges(formatChanges([{ v: 'A.B', op: 'add', val: '-2' }, { v: 'A.C', op: 'set', val: '-1' }]));
  ok(!!ch && ch[0].val === '-2' && ch[1].val === '-1', 'negative number in a change row');
}

// compile: what the game can't read is an error, not a warning.
const withConv = (f: (m: Mod) => void) => { const m = structuredClone(mod); f(m); return compile(m, ix); };
{
  const twoTests = withConv(m => { m.conversations[0].condition = 'TestMod.Met == true; TestMod.Count > 1'; });
  ok(twoTests.errors.some(e => e.includes('more than one test')), 'two tests in a condition is an error');
  const assignInCond = withConv(m => { (m.conversations[0].body[0] as any).cond = 'TestMod.Met = true'; });
  ok(assignInCond.errors.some(e => e.includes('“==”')), '"=" in a condition is an error');
  const testInSet = withConv(m => { (m.conversations[0].body[2] as any).code = 'TestMod.Met == true;'; });
  ok(testInSet.errors.some(e => e.includes('holds a test')), 'a test in a change is an error');
  const call = withConv(m => { (m.conversations[0].body[2] as any).code = 'AddConversant("Hugo Toras");\nTestMod.Count++;'; });
  ok(call.errors.length === 0, 'calls and ++ in a change compile: ' + call.errors.join('; '));
  const semi = withConv(m => { (m.conversations[0].body[2] as any).code = 'Concat("TestMod.Note", "Well; fine");'; });
  ok(semi.errors.some(e => e.includes('“;”')), '";" inside quotes is an error');
  const multi = withConv(m => { m.conversations[0].condition = 'TestMod.Met == false &&\nTestMod.Count >= 0'; });
  ok(multi.errors.length === 0, 'a multi-line condition compiles: ' + multi.errors.join('; '));
  const stage = withConv(m => { (m.conversations[0].body[3] as any).stage = '(smiles)'; });
  ok(stage.errors.some(e => e.includes('stage directions')), 'stage directions are checked (the game runs them as Lua)');
}

// compile: placement must name a fragment of this story's schedule, and own anchors come first.
{
  const missing = withConv(m => { m.conversations[0].placement = { mode: 'with', fragment: 'Turn01_NoSuchThing' }; });
  ok(missing.errors.some(e => e.includes('Turn01_NoSuchThing')), 'an anchor not in the schedule is an error');
  const sordland = ix.gameflow.find((g: any) => g.StoryPack === 'StoryPack_Main').Turns[0].Steps[0].Fragments[0];
  const other = withConv(m => { m.conversations[0].placement = { mode: 'after', fragment: sordland }; });
  ok(other.errors.some(e => e.includes('Sordland')), 'an anchor from another story is an error: ' + other.errors.join('; '));
  const two = withConv(m => {
    const b = structuredClone(m.conversations[0]);
    b.key = 'TestMod_Later'; b.title = 'Later';
    b.placement = { mode: 'after', fragment: 'TestMod_Hello' };
    m.conversations.unshift(b);   // placed before its anchor in the list
  });
  const steps = two.files._GameFlow.items[0].$steps;
  ok(two.errors.length === 0 && steps.length === 2 && steps[0].add[0] === 'TestMod_Hello' && steps[1].add[0] === 'TestMod_Later',
    'a conversation placed after another of the mod comes after it in $steps: ' + JSON.stringify(steps) + two.errors.join('; '));
  const stale = withConv(m => {
    const b = structuredClone(m.conversations[0]);
    b.key = 'TestMod_Later'; b.placement = { mode: 'after', fragment: 'TestMod_OldName' };
    m.conversations.push(b);
  });
  ok(stale.errors.some(e => e.includes('TestMod_OldName')), 'an anchor to a renamed conversation is an error');
  const loop = withConv(m => {
    const b = structuredClone(m.conversations[0]);
    b.key = 'TestMod_B'; b.placement = { mode: 'after', fragment: 'TestMod_Hello' };
    m.conversations[0].placement = { mode: 'after', fragment: 'TestMod_B' };
    m.conversations.push(b);
  });
  ok(loop.errors.some(e => e.includes('circle')), 'placements in a circle are an error');
  const gf = out.files._GameFlow.items[0];
  ok(gf.StoryPack === 'StoryPack_Rizia' && gf.$patch === true && Array.isArray(gf.$steps) && gf.$steps[0].with === 'Turn01_A_TorasPoliticalOverview', '_GameFlow item shape');
}

// compile: memory defaults are text, as the game stores them; bad ones are errors.
{
  const num = withConv(m => { (m.variables[1] as any).value = 3; (m.variables[0] as any).value = 'true'; });
  const vs = num.files._Variables.items;
  ok(vs.find((v: any) => v.name === 'TestMod.Count').value === '3' && vs.find((v: any) => v.name === 'TestMod.Met').value === 'True', 'defaults are written as text: ' + JSON.stringify(vs.slice(0, 2)));
  const empty = withConv(m => { (m.variables[1] as any).value = null; });
  ok(empty.files._Variables.items.find((v: any) => v.name === 'TestMod.Count').value === '0' && empty.errors.length === 0, 'an empty number field starts at 0');
  ok(withConv(m => { m.variables[1].value = 'lots'; }).errors.some(e => e.includes('whole number')), 'a non-number default is an error');
  ok(withConv(m => { m.variables.push({ ...m.variables[0] }); }).errors.some(e => e.includes('Two memory items')), 'two memory items with one name is an error');
  ok(withConv(m => { m.variables.push({ name: 'RiziaDLC.Resources_Budget', type: 'Boolean', value: 'False', description: '' }); }).errors.some(e => e.includes('already exists in the game')), 'redefining a game value with another type is an error');
}

// compile: a question menu whose every way out can disappear; a line by another story's player.
{
  const w = compile((() => { const m = structuredClone(menuMod); (m.conversations[0].body[1] as any).options[2].once = true; return m; })(), ix).warnings;
  ok(w.some(x => x.includes('Every way out')), 'a once-only way out of a question menu is warned about');
  const pl = withConv(m => { (m.conversations[0].body[3] as any).speaker = 'Player'; });
  ok(pl.warnings.some(x => x.includes('player of another story')), 'a line by another story\'s player is warned about');
  const none = compile({ ...structuredClone(mod), pack: 'StoryPack_Nowhere' }, ix);
  ok(none.errors.length === 1 && none.manifest && none.manifest.id === 'test-mod', 'a missing story still gives a manifest');
}

// model: older projects migrate instead of crashing; hand-typed internal names stay put.
{
  const old: any = structuredClone(mod);
  old.conversations[0].key = 'TestMod_HandTyped';   // typed by the writer, not made from the title "Hello"
  delete old.idSeed; delete old.conversations[0].autoKey; delete old.conversations[0].condition; delete old.conversations[0].onEnd;
  delete (old.conversations[0].body[1] as any).options[0].cond; delete (old.conversations[0].body[0] as any).else;
  old.conversations.push({ ...structuredClone(mod.conversations[0]), key: keyFor(mod, 'Auto Named'), title: 'Auto Named', placement: undefined });
  delete old.conversations[1].autoKey;
  let crashed = false, o2: any;
  try { o2 = compile(structuredClone(old), ix); } catch (e) { crashed = true; console.log(e); }
  ok(!crashed && o2.errors.length === 0, 'compile reads an older project: ' + (o2?.errors ?? []).join('; '));
  const mg = migrateMod(old);
  ok(/^[0-9A-F]{4}$/.test(mg.idSeed) && mg.conversations[0].autoKey === false && mg.conversations[1].autoKey === true &&
    mg.conversations[0].condition === '' && mg.conversations[1].placement === null, 'migrateMod fills new fields and keeps typed names');
}

// gameindex: an index from an older runtime without newer lists doesn't crash the compiler.
{
  const partial = normalizeIndex({ ...structuredClone(ix), luaFunctions: undefined, gameflow: undefined } as any);
  let crashed = false;
  try { compile(mod, partial); } catch (e) { crashed = true; console.log(e); }
  ok(!crashed, 'a partial game index compiles');
}


// ===================== Content types (milestone 1) =====================
// Field sets of the game's own records (Suzerain 4.0, every vanilla item of these files has exactly these).
const KEYS: Record<string, string[]> = {
  DecisionData: ['AssignedTokenProperties', 'DecisionProperties', 'Id', 'IsWIP', 'NameInDatabase', 'Notes', 'Path', 'StoryFragmentProperties', 'StoryPacks', 'TagsProperties'],
  'DecisionData.DecisionProperties': ['Description', 'HubDescription', 'HubTitle', 'Options', 'Title'],
  'DecisionData.StoryFragmentProperties': ['IsDone', 'OnStoryFragmentBeginInstruction', 'OnStoryFragmentEndInstruction', 'StoryFragmentCondition'],
  DecreeData: ['DecreeProperties', 'Id', 'IsWIP', 'NameInDatabase', 'Notes', 'Path', 'StoryPacks'],
  'DecreeData.DecreeProperties': ['AssignedDecreePanel', 'CostText', 'DecreeApprovals', 'DecreeCategoryString', 'DecreeCounselCondition', 'DecreeCounselConfirmationText', 'DecreeCounselConversation', 'Description', 'ErrorValidationDatas', 'HiddenUntilStepNo', 'HiddenUntilTurnNo', 'IsEnabled', 'IsEnacted', 'IsNotificationActive', 'OnDecreeEnact', 'Title'],
  DecreeApprovalData: ['DecreeApprovalProperties', 'Id', 'IsWIP', 'NameInDatabase', 'Notes', 'Path', 'StoryPacks'],
  'DecreeApprovalData.DecreeApprovalProperties': ['DecreeApprovalCharacter', 'DecreeApprovalConditions'],
  NewsData: ['Id', 'IsWIP', 'NameInDatabase', 'NewsProperties', 'Notes', 'Path', 'StoryPacks', 'TagsProperties'],
  'NewsData.NewsProperties': ['Description', 'Index', 'IsEnabledVariable', 'IsNotificationActive', 'IsRead', 'Newspaper', 'Title', 'TurnNo'],
  ReportData: ['AssignedTokenProperties', 'Id', 'IsWIP', 'NameInDatabase', 'Notes', 'Path', 'ReportProperties', 'StoryPacks', 'TagsProperties'],
  'ReportData.ReportProperties': ['Description', 'IsDone', 'IsEnabledVariable', 'IsNotificationActive', 'Title', 'TurnNo', 'TypeString'],
  PolicyData: ['Id', 'IsWIP', 'NameInDatabase', 'Notes', 'OverviewCategoryProperties', 'Path', 'PolicyProperties', 'StoryPacks', 'TagsProperties'],
  'PolicyData.PolicyProperties': ['Description', 'IsEnabledVariable', 'IsNotificationActive', 'Title'],
  SituationData: ['Id', 'IsWIP', 'NameInDatabase', 'Notes', 'OverviewCategoryProperties', 'Path', 'SituationProperties', 'StoryPacks', 'TagsProperties'],
  'SituationData.SituationProperties': ['Description', 'IsEnabledVariable', 'IsNotificationActive', 'SituationSeverityString', 'Title'],
  HUDPeriodicStatModifierData: ['HUDPeriodicStatModifierProperties', 'Id', 'IsWIP', 'NameInDatabase', 'Notes', 'Path', 'StoryPacks'],
  'HUDPeriodicStatModifierData.HUDPeriodicStatModifierProperties': ['Condition', 'Description', 'Variable'],
  ConditionalInstructionData: ['ConditionalInstructionProperties', 'Id', 'IsWIP', 'NameInDatabase', 'Notes', 'Path', 'StoryPacks'],
  'ConditionalInstructionData.ConditionalInstructionProperties': ['CheckOnStepNo', 'CheckOnTurnNo', 'CheckPerStep', 'CheckPerStoryFragment', 'CheckPerTurn', 'ConditionalInstructions', 'IsDone', 'IsOneTime', 'Priority'],
};
const keysOf = (o: any) => Object.keys(o).sort().join();
const shape = (file: string, rec: any) => {
  const bad = [keysOf(rec) === KEYS[file].join() ? '' : `${file}: ${keysOf(rec)}`];
  for (const [k, v] of Object.entries(KEYS)) if (k.startsWith(file + '.')) { const g = k.split('.')[1]; if (keysOf(rec[g] ?? {}) !== v.join()) bad.push(`${k}: ${keysOf(rec[g] ?? {})}`); }
  return bad.filter(Boolean);
};
const sample = sampleMod();
const so = compile(sample, ix);
const rec = (file: string, name: string) => so.files[file]?.items.find((i: any) => i.NameInDatabase === name);
const v = (name: string) => so.files._Variables.items.find((x: any) => x.name === name);
console.log('sample problems', so.problems);
ok(so.problems.length === 0, 'the sample mod with every type compiles with no problems: ' + so.problems.map(p => p.text).join(' / '));
for (const f of ['DecisionData', 'DecreeData', 'DecreeApprovalData', 'NewsData', 'ReportData', 'PolicyData', 'SituationData', 'HUDPeriodicStatModifierData', 'ConditionalInstructionData'])
  ok(so.files[f]?.items.length > 0 && so.files[f].items.every((r: any) => shape(f, r).length === 0) && so.files[f].items.every((r: any) => /^0xB71D[0-9A-F]{12}$/.test(r.Id) && r.IsWIP === false && r.StoryPacks.join() === 'StoryPack_Rizia'),
    `${f}: same fields as the game's own records, ids from the seed: ` + so.files[f]?.items.flatMap((r: any) => shape(f, r)).join('; '));
ok(compile(sampleMod(), ix).files.DecreeData.items[0].Id === so.files.DecreeData.items[0].Id, 'item ids are stable');

// Decision
{
  const d = rec('DecisionData', 'BridgeMod_ABridgeForHavas');
  ok(d.DecisionProperties.Options.length === 2 && d.DecisionProperties.Options[0].Condition === 'RiziaDLC.Resources_Budget >= 2' &&
    d.DecisionProperties.Options[1].Instruction === 'EnableReport("BridgeMod_BridgeWorksBegin");' && d.DecisionProperties.HubTitle === 'A Bridge for Havas' &&
    d.AssignedTokenProperties.AssignedToken === 'Rizia_City_Havas' && d.Path === 'Rizia/Decisions/Bridge Mod', 'decision: options, hub title from the title, token, path');
  const steps = so.files._GameFlow.items[0].$steps;
  ok(JSON.stringify(steps) === JSON.stringify([{ add: ['BridgeMod_ABridgeForHavas'], with: 'Turn01_A_TorasPoliticalOverview' }, { add: ['BridgeMod_TheEngineer'], after: 'BridgeMod_ABridgeForHavas' }]),
    'decision placed in the schedule; a conversation placed after it comes after it: ' + JSON.stringify(steps));
}
// Decree and its approvals
{
  const d = rec('DecreeData', 'BridgeMod_TollTheHavasBridge').DecreeProperties;
  const council = (ix.entities.DecreeApprovalCharacterData ?? []).filter((c: any) => c.packs?.includes('StoryPack_Rizia'));
  ok(d.IsEnabled === 'BridgeMod.DecreeAvailable_TollTheHavasBridge == true && BridgeMod.BridgeBuilt == true', 'decree: available after a change and while its rule holds: ' + d.IsEnabled);
  ok(d.AssignedDecreePanel === 'Royal Decrees Panel' && d.DecreeCategoryString === 'Economy' && d.HiddenUntilTurnNo === 2 && d.HiddenUntilStepNo === -1, 'decree: the story\'s only panel, category, hidden until turn 2');
  ok(d.ErrorValidationDatas.length === 1 && d.ErrorValidationDatas[0].ErrorCondition === 'RiziaDLC.Resources_Authority <= 1' && d.ErrorValidationDatas[0].ErrorMessage.startsWith('Not enough'), 'decree: blocked-if rows');
  ok(council.length === 13 && d.DecreeApprovals.length === council.length && council.every((c: any) => d.DecreeApprovals.includes(`${c.name}_BridgeMod_TollTheHavasBridge`)),
    'decree: one approval per councillor of the story, named like the game\'s');
  const approvals = so.files.DecreeApprovalData.items;
  ok(approvals.every((a: any) => council.some((c: any) => c.name === a.DecreeApprovalProperties.DecreeApprovalCharacter)), 'approvals point at the game\'s DecreeApprovalCharacterData');
  const hugo = rec('DecreeApprovalData', 'DecreeApproval_HugoToras_BridgeMod_TollTheHavasBridge').DecreeApprovalProperties.DecreeApprovalConditions;
  const angelica = rec('DecreeApprovalData', 'DecreeApproval_AngelicaSazon_BridgeMod_TollTheHavasBridge').DecreeApprovalProperties.DecreeApprovalConditions;
  const axel = rec('DecreeApprovalData', 'DecreeApproval_AxelReinhart_BridgeMod_TollTheHavasBridge').DecreeApprovalProperties.DecreeApprovalConditions;
  ok(JSON.stringify(hugo) === '[{"Approval":1,"Condition":""}]' && JSON.stringify(axel) === '[{"Approval":0,"Condition":""}]', 'approvals: set and untouched (neutral) councillors');
  ok(JSON.stringify(angelica) === JSON.stringify([{ Approval: -1, Condition: 'RiziaDLC.Resources_Budget >= 5' }, { Approval: 1, Condition: '!(RiziaDLC.Resources_Budget >= 5)' }]), 'approvals: a reaction with a rule and an otherwise');
  ok(rec('DecreeApprovalData', 'DecreeApproval_HugoToras_BridgeMod_TollTheHavasBridge').Path === 'Rizia/Royal Decrees Panel/Decree Approvals/Hugo Toras/Bridge Mod', 'approval path under the councillor');
  ok(v('BridgeMod.DecreeAvailable_TollTheHavasBridge')?.value === 'False', 'the decree\'s availability flag is a memory item');
}
// News
{
  const n = rec('NewsData', 'BridgeMod_HavasBridgeOpens').NewsProperties;
  ok(n.Newspaper === 'Newspaper_RoyalHerald' && n.IsEnabledVariable === 'BridgeMod.News_HavasBridgeOpens' && n.TurnNo === -1 && n.Index === -1 && v(n.IsEnabledVariable)?.type === 'Boolean', 'news: newspaper, its own flag, unstamped turn');
  const ci = rec('ConditionalInstructionData', 'BridgeMod_TollsAngerMerchants_Publish').ConditionalInstructionProperties;
  ok(ci.IsOneTime && ci.CheckPerStep && !ci.CheckPerTurn && !ci.CheckPerStoryFragment && JSON.stringify(ci.ConditionalInstructions) === JSON.stringify([{ Condition: 'BridgeMod.Tolls == true', Instruction: 'EnableNews("BridgeMod_TollsAngerMerchants");' }]),
    'news by a rule: a one-time check-per-step instruction that publishes it');
  ok(!rec('ConditionalInstructionData', 'BridgeMod_HavasBridgeOpens_Publish'), 'news published by a change has no automatic trigger');
}
// Report, situation, policy
{
  const r = rec('ReportData', 'BridgeMod_BridgeWorksBegin');
  ok(r.ReportProperties.TypeString === 'Default' && r.ReportProperties.IsEnabledVariable === 'BridgeMod.Report_BridgeWorksBegin' && r.AssignedTokenProperties.AssignedToken === 'Rizia_City_Havas', 'report: kind, flag, place');
  const s = rec('SituationData', 'BridgeMod_HavasBridgeTolls');
  ok(s.SituationProperties.SituationSeverityString === 'Low' && s.SituationProperties.IsEnabledVariable === 'BridgeMod.Tolls' && s.OverviewCategoryProperties.OverviewCategoryString === 'Economy' && s.Path === 'Rizia/Situations/Bridge Mod', 'situation: severity, shown while, category');
  const p = rec('PolicyData', 'BridgeMod_FreeCrossing');
  ok(p.PolicyProperties.IsEnabledVariable === 'BridgeMod.BridgeBuilt' && p.OverviewCategoryProperties.OverviewCategoryString === 'Welfare' && !('SituationSeverityString' in p.PolicyProperties), 'policy: no severity');
}
// Resource line
{
  const m = rec('HUDPeriodicStatModifierData', 'BridgeMod_BridgeTolls').HUDPeriodicStatModifierProperties;
  ok(m.Variable === 'BridgeMod.Modifier_BridgeTolls' && m.Condition === 'BridgeMod.Tolls == true' && m.Description === '{0} per turn from the Havas bridge tolls', 'resource line: amount variable, rule, {0} description');
  ok(v('BridgeMod.Modifier_BridgeTolls')?.type === 'Integer' && v('BridgeMod.Modifier_BridgeTolls')?.value === '1', 'resource line: the amount is a number memory item starting at the amount');
  ok(JSON.stringify(so.files.HUDStatData.items) === JSON.stringify([{ NameInDatabase: 'Rizia_HUDStat_Budget', $patch: true, HUDStatProperties: { $append: { Modifiers: ['BridgeMod_BridgeTolls'] } } }]), 'resource line: appended to the stat\'s Modifiers');
  ok(rec('HUDPeriodicStatModifierData', 'BridgeMod_BridgeTolls').Path === 'Rizia/HUD Panel/Modifiers/Bridge Mod', 'resource line path under the stat');
}
ok(JSON.stringify(so.files._StoryPacks.items[0].$append.VariableSets) === '["BridgeMod"]', 'the mod\'s value set is saved with the story');

// Validation: broken items give plain problems.
const withItem = (f: (m: Mod) => void) => { const m = sampleMod(); f(m); return compile(m, ix); };
const it = (m: Mod, key: string) => m.items.find(i => i.key === key)!;
{
  const has = (o: any, lvl: 'errors' | 'warnings', s: string) => o[lvl].some((x: string) => x.includes(s));
  ok(has(withItem(m => { it(m, 'BridgeMod_ABridgeForHavas').options = []; }), 'errors', 'no options'), 'decision without options is an error');
  ok(has(withItem(m => { it(m, 'BridgeMod_ABridgeForHavas').options[1].text = ''; }), 'errors', 'Option 2 has no text'), 'option without text is an error');
  ok(has(withItem(m => { it(m, 'BridgeMod_ABridgeForHavas').options[1].cond = 'BridgeMod.Tolls == true'; }), 'warnings', 'Every option has a rule'), 'every option with a rule is warned about');
  ok(has(withItem(m => { it(m, 'BridgeMod_ABridgeForHavas').options[0].cond = 'BridgeMod.Tolls = true'; }), 'errors', '“==”'), 'option rules are checked like conversation rules');
  ok(has(withItem(m => { it(m, 'BridgeMod_ABridgeForHavas').placement = null; }), 'warnings', 'never comes up'), 'an unplaced, never offered decision is warned about');
  ok(!withItem(m => { it(m, 'BridgeMod_ABridgeForHavas').placement = null; m.conversations[0].placement = null; m.conversations[0].onEnd = 'EnableDecision("BridgeMod_ABridgeForHavas");'; })
    .problems.some(x => x.item === 'd1' && x.text.includes('never comes up')), 'a decision offered by a change is not warned about');
  ok(has(withItem(m => { it(m, 'BridgeMod_TollTheHavasBridge').panel = 'Panel_PresidentialDecrees'; }), 'errors', 'isn’t one of Rizia’s'), 'a decree on another story\'s panel is an error');
  ok(has(withItem(m => { it(m, 'BridgeMod_TollTheHavasBridge').category = 'Cheese'; }), 'errors', 'decree category'), 'an unknown decree category is an error');
  ok(has(withItem(m => { it(m, 'BridgeMod_TollTheHavasBridge').blocked.push({ rule: '', message: 'x' }); }), 'errors', 'Block 2 has no rule'), 'a block without a rule is an error');
  ok(has(withItem(m => { it(m, 'BridgeMod_ABridgeForHavas').options[0].effects = 'RiziaDLC.Resources_Budget -= 2;'; }), 'warnings', 'no change in your mod does'), 'a decree nothing makes available is warned about');
  ok(has(withItem(m => { it(m, 'BridgeMod_TollTheHavasBridge').reactions.push({ councillor: 'DecreeApproval_Nobody', approval: 1, rule: '', otherwise: 0 }); }), 'warnings', 'isn’t a councillor'), 'a reaction of an unknown councillor is warned about');
  ok(has(withItem(m => { it(m, 'BridgeMod_HavasBridgeOpens').newspaper = ''; }), 'errors', 'Pick the newspaper'), 'news without a newspaper is an error');
  ok(has(withItem(m => { it(m, 'BridgeMod_HavasBridgeOpens').newspaper = 'Newspaper_HolsordPost'; }), 'errors', 'isn’t a newspaper of Rizia'), 'a Sordland newspaper in a Rizia mod is an error');
  ok(has(withItem(m => { it(m, 'BridgeMod_TollsAngerMerchants').rule = ''; }), 'errors', 'published by a rule, but has none'), 'news by a rule without a rule is an error');
  ok(has(withItem(m => { it(m, 'BridgeMod_ABridgeForHavas').options[0].effects = 'EnableNews("BridgeMod_Nothing");'; }), 'errors', 'neither in your mod nor in the game'), 'publishing a news article that doesn\'t exist is an error');
  ok(has(withItem(m => { it(m, 'BridgeMod_ABridgeForHavas').options[0].effects = 'EnableNews("BridgeMod_BridgeWorksBegin");'; }), 'errors', 'which is a report'), 'publishing a report as news is an error');
  ok(has(withItem(m => { it(m, 'BridgeMod_ABridgeForHavas').options[0].effects = 'BridgeMod.DecreeAvailable_TollTheHavasBridge = true;'; }), 'warnings', 'No change in your mod publishes it'), 'news nothing publishes is warned about');
  ok(withItem(m => { it(m, 'BridgeMod_ABridgeForHavas').options[0].effects += '\nEnableNews("Floating_Decision_G_AuthorityCollapse_L3_Parade");'; }).problems.length === 0, 'publishing a game news article of the story is fine');
  ok(has(withItem(m => { it(m, 'BridgeMod_BridgeWorksBegin').token = 'Sordland_City_Nowhere'; }), 'errors', 'isn’t a place on Rizia’s map'), 'a report at an unknown place is an error');
  ok(has(withItem(m => { it(m, 'BridgeMod_HavasBridgeTolls').shownWhile = ''; }), 'errors', 'Choose the memory item'), 'a situation without a memory item is an error');
  ok(has(withItem(m => { it(m, 'BridgeMod_HavasBridgeTolls').shownWhile = 'RiziaDLC.Resources_Budget'; }), 'errors', 'Pick a yes/no memory item'), 'a situation shown while a number is an error');
  ok(has(withItem(m => { it(m, 'BridgeMod_HavasBridgeTolls').shownWhile = 'BaseGame.Agnolia_Alliance'; }), 'warnings', 'belongs to Sordland'), 'a situation shown while another story\'s value is warned about');
  ok(has(withItem(m => { it(m, 'BridgeMod_BridgeTolls').amount = 'lots'; }), 'errors', 'whole number'), 'a resource line without a whole number is an error');
  ok(has(withItem(m => { it(m, 'BridgeMod_BridgeTolls').stat = 'Sordland_HUDStat_GovernmentBudget'; }), 'errors', 'isn’t a resource of Rizia'), 'a resource of another story is an error');
  ok(has(withItem(m => { it(m, 'BridgeMod_BridgeTolls').key = 'BridgeMod_HavasBridgeTolls'; }), 'errors', 'same internal name'), 'two items with one internal name is an error');
  ok(has(withItem(m => { it(m, 'BridgeMod_BridgeTolls').key = 'Rizia_HUDStat_Budget'; }), 'errors', 'already has something called'), 'an item with a game name is an error');
  ok(has(withItem(m => { m.items.push({ id: 'x', type: 'warmachine', key: 'BridgeMod_X', title: 'X' }); }), 'errors', 'doesn’t know'), 'an item of an unknown type is an error, not a crash');
  const p = withItem(m => { it(m, 'BridgeMod_ABridgeForHavas').options = []; }).problems.find(x => x.text.includes('no options'));
  ok(p?.item === 'd1' && p.conv === undefined, 'item problems name the item');
}

// gameindex 4: councillors carry their character; an older index falls back to the folder name.
{
  const ix4 = structuredClone(ix);
  for (const c of ix4.entities.DecreeApprovalCharacterData) { delete c.character; }
  const old = councillors(ix4, 'StoryPack_Rizia');
  for (const c of ix4.entities.DecreeApprovalCharacterData) c.character = c.name === 'DecreeApproval_RustyMontoro' ? 'Russello Montoro' : 'X';
  ok(old.find(c => c.name === 'DecreeApproval_HugoToras')?.character === 'Hugo Toras' && councillors(ix4, 'StoryPack_Rizia').find(c => c.name === 'DecreeApproval_RustyMontoro')?.character === 'Russello Montoro',
    'councillor names come from the index (format 4) or the folder name (older)');
}

// Action rows: change rows that trigger things, to and from the game's notation.
{
  const src = 'EnableNews("A_B");\nEnableReport("C");\nEnableDecision("D");\nForceStartDecision("E");\nX.DecreeAvailable_F = true;\nX.Y += 2;';
  const rows = parseChanges(src);
  ok(!!rows && rows.map(r => r.act ?? '-').join() === 'news,report,decision,forcedecision,decree,-' && rows[0].v === 'A_B' && rows[4].v === 'X.DecreeAvailable_F', 'action rows read back: ' + JSON.stringify(rows));
  ok(formatChanges(rows!) === src, 'action rows write the game\'s Lua functions');
  ok(parseChanges('EnableNews(X.Y);') === null && parseChanges('AddNews("x");') === null, 'other calls stay code');
}

// New items and older projects.
{
  const m = sampleMod();
  const fresh = TYPES.map(t => newItem(m, t));
  ok(fresh.every((f, i) => f.type === TYPES[i].id && f.key && f.autoKey && Object.keys(TYPES[i].defaults()).every(k => k in f)), 'every type makes a new item with its defaults');
  const twice = newItem({ ...m, items: [...m.items, newItem(m, TYPES[0])] }, TYPES[0]);
  ok(twice.title === 'New decision 2' && twice.key !== fresh[0].key, 'a second new item gets its own title and key');
  const old: any = sampleMod();
  delete old.items[0].hubDescription; delete old.items[0].options[0].cond; old.items[1].reactions = undefined; delete old.items[7].reason; delete old.items[0].id;
  const mg = migrateMod(old);
  ok(mg.items[0].hubDescription === '' && mg.items[0].options[0].cond === '' && Array.isArray(mg.items[1].reactions) && mg.items[7].reason === '' && typeof mg.items[0].id === 'string', 'migrateMod fills an item\'s missing fields from its type');
  const noItems: any = structuredClone(mod); delete noItems.items;
  const before = compile(noItems, ix);
  ok(Array.isArray(migrateMod(structuredClone(noItems)).items) && before.errors.length === 0 && JSON.stringify(before.files) === JSON.stringify(compile(mod, ix).files), 'a project from before items opens and compiles the same');
  ok(!('FlowFragmentData' in compile({ ...sampleMod(), conversations: [] }, ix).files), 'a mod without conversations has no dialogue folder');
}

// zip: a large mod with non-ASCII names is a valid zip (checked with python's zipfile).
await (async () => {
  const big = structuredClone(mod);
  for (let i = 0; i < 60; i++) big.conversations.push({ ...structuredClone(mod.conversations[0]), key: `TestMod_Çok${i}`, title: `Çok ${i}` });
  const files = Object.fromEntries(Object.entries(modFiles(big, compile(big, ix))).map(([k, v]) => [`test-mod/${k}`, v]));
  files['test-mod/data/Ünicode “x”.json'] = JSON.stringify({ items: [{ t: 'Çağrı' }] });
  const path = `${tmpdir()}/modkit-test-${process.pid}.zip`;
  writeFileSync(path, new Uint8Array(await zip(files).arrayBuffer()));
  try {
    const r = execFileSync('python3', ['-I', '-c', 'import sys,zipfile; z=zipfile.ZipFile(sys.argv[1]); print(z.testzip(), len(z.namelist()))', path]).toString().trim();
    ok(r === `None ${Object.keys(files).length}`, 'zip passes testzip: ' + r);
  } catch (e: any) { console.log('skip zip check (no python3):', e.message); }
  finally { rmSync(path, { force: true }); }
})();

console.log(fails ? `${fails} FAILED` : 'all passed');
process.exitCode = fails ? 1 : 0;
if (process.argv[3]) {
  mkdirSync(process.argv[3] + '/data', { recursive: true });
  writeFileSync(process.argv[3] + '/mod.json', JSON.stringify(out.manifest, null, 2));
  for (const [f, v] of Object.entries(out.files)) writeFileSync(`${process.argv[3]}/data/${f}.json`, JSON.stringify(v, null, 1));
  console.log('wrote', process.argv[3]);
}
