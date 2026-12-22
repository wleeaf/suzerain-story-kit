// node --experimental-strip-types tests/core.test.ts [<game-index.json>]   (without the index, the tests that compile against it are skipped)
import { readFileSync, writeFileSync, mkdirSync, rmSync } from 'node:fs';
import { compile, menuAlwaysLeaves } from '../src/lib/compile.ts';
import { Builder } from '../src/lib/builder.ts';
import { Preview } from '../src/lib/preview.ts';
import { refs, parse, isTrue, run, tokenize, toLua, exprLua, sharedRules, canHold, neverTaken, repeatedChoices, fallbackRepeats, type Env, type Value } from '../src/lib/expr.ts';
import { type Mod, keyFor, migrateMod, renameMod, folderFor, folderTies, folderIsAuto } from '../src/lib/model.ts';
import { parseCondition, formatCondition, parseChanges, formatChanges } from '../src/lib/rules.ts';
import { kindOptions } from '../src/lib/luafns.ts';
import { zip } from '../src/lib/zip.ts';
import { modFiles } from '../src/lib/exporter.ts';
import { normalizeIndex, storyName, storyPacks } from '../src/lib/gameindex.ts';
import { artImage, sampleMod } from './sample-mod.ts';
import { addImage, fromBase64, imageName, pngSize, pngHasClear, toBase64 } from '../src/lib/images.ts';
import { MENU_BAND, MENU_LOGO, logoProblems, menuLayout } from '../src/lib/types/menulook.ts';
import { TYPES, FAMILIES, newItem, typeById, familyOf } from '../src/lib/types/index.ts';
import { placeList } from '../src/lib/dropdown.ts';
import { autoGroups, commonOf, facetsOf, gameValueInfo, groupsMatching, nameWords, peopleTokens, searchOptions, valueKind, valueTurn, type PickOption } from '../src/lib/pick.ts';
import { hiddenUntil } from '../src/lib/types/decree.ts';
import { councillors } from '../src/lib/types/schema.ts';
import { fpNode, fpText, fpValue } from '../src/lib/fingerprint.ts';
import { dxFits, dxFp, dxGraph, gamePictures, type DxFile, type DxNode } from '../src/lib/dialogue.ts';
import { applyEdits, combineCode, menusOf, sameCall, stageCalls } from '../src/lib/edits.ts';
import { GamePreview } from '../src/lib/preview.ts';
import { scriptRows } from '../src/lib/script.ts';
import { actionsFor, kindOfNode, newEdit, type ConvEdit } from '../src/lib/types/convedit.ts';
import { decreeExpects } from '../src/lib/types/decreeedit.ts';
import { playerOf } from '../src/lib/gameindex.ts';
import { sampleEdits } from './sample-edits.ts';
import { execFileSync } from 'node:child_process';
import { warFixture } from './war-fixture.ts';
import { checkWar, copyTemplate, boardToKit, boardProblems, effectiveTile, newBoard, warStore, compareTiles } from '../src/lib/warindex.ts';
import { keptFlagBase, newEvent, newOutcome, phaseKey, warFacts } from '../src/lib/types/warop.ts';
import { runsOn, partsLua, type TextParts } from '../src/lib/textvariants.ts';
import { gameText, formatValue, firstReading } from '../src/lib/gametext.ts';
import { makeWar, planWar } from '../src/lib/warwizard.ts';
import { tmpdir } from 'node:os';
import { sampleMapWar } from './war-sample.ts';
import { MAP_PREFIX, autoNeighbours, boardWar, newMapTile } from '../src/lib/types/warmap.ts';
import { sampleStory } from './sample-story.ts';
import { LESSONS } from '../src/lib/lessons.ts';
import { newMod, newConversation, hasOrder } from '../src/lib/model.ts';
import { usualMusic, trackName, conversationTrack } from '../src/lib/music.ts';
import { recountOf } from '../src/lib/types/lasting.ts';
import { planNarrativeWar } from '../src/lib/narrativewar.ts';
import { paintPreview } from '../src/lib/mappaint.ts';
import { NARRATION, TNL, conversationKinds, defaultKind, hasNarration, isNarration, joinHeading, kindLabel, splitHeading } from '../src/lib/kinds.ts';
import { FIRST_KIT, KIT_FEATURES, KIT_VERSION, compareVersions, oldKit, parseVersion, stampKit } from '../src/lib/kitversion.ts';
import { RELEASES, newSince } from '../src/lib/whatsnew.ts';
import { PANEL_FILES, alwaysOnly, fieldPrints, fieldText, textFields } from '../src/lib/types/textedit.ts';
import { gameRecord } from '../src/lib/types/schema.ts';
import { modCharacters } from '../src/lib/ids.ts';

// The game's index (the runtime writes StoryMods/game-index.json from the player's game). Without it, the tests
// that compile against it are skipped, with a note; the rest run.
const ixPath = process.argv[2];
const ix: any = ixPath ? JSON.parse(readFileSync(ixPath, 'utf8')) : null;
const skipped: string[] = [];
/** True when the game's index was given; otherwise the group of tests is noted as skipped. */
const needIndex = (what: string) => { if (ix) return true; skipped.push(what); return false; };
if (!ix) console.log('note: no game index given (npm test -- <game folder>/StoryMods/game-index.json), so the tests that compile against it are skipped');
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
let hugo: any, out: any, names: any, menuMod: Mod = mod, mo: any;
if (needIndex('the first conversation, its preview and a repeating menu')) {
hugo = ix.entities.CharacterData.find((c: any) => c.name === 'Hugo Toras');
ok(!!hugo, 'Hugo is in the index');
out = compile(mod, ix);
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
names = new Map(ix.entities.CharacterData.map((c: any) => [c.id, c.name]));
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
menuMod = structuredClone(mod);
menuMod.conversations[0].body = [
  { t: 'line', id: 'm0', speaker: 'Hugo Toras', text: 'Ask, then.' },
  { t: 'choice', id: 'm1', repeat: true, options: [
    { id: 'q1', menu: 'About the army?', text: '', cond: '', effects: '', once: true, body: [{ t: 'line', id: 'a1', speaker: 'Hugo Toras', text: 'Loyal, for now.' }] },
    { id: 'q2', menu: 'About the church?', text: '', cond: '', effects: '', once: true, body: [{ t: 'line', id: 'a2', speaker: 'Hugo Toras', text: 'Restless.' }] },
    { id: 'q3', menu: 'That is all.', text: '', cond: '', effects: '', leave: true, body: [] },
  ] },
  { t: 'line', id: 'm9', speaker: 'Hugo Toras', text: 'Good night.' },
];
mo = compile(menuMod, ix);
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
}

// Shared sections: two branches continue at one section, written once; a section can continue at itself (a loop).
if (needIndex('Shared sections: two branches continue at one section, written once; a…')) {
  const sm: Mod = structuredClone(mod);
  sm.conversations[0].body = [
    { t: 'choice', id: 'c1', options: [
      { id: 'o1', menu: 'Left.', text: '', cond: '', effects: '', body: [{ t: 'line', id: 'l1', speaker: 'Hugo Toras', text: 'Left it is.' }, { t: 'goto', id: 'g1', to: 'sJoin' }] },
      { id: 'o2', menu: 'Right.', text: '', cond: '', effects: '', body: [{ t: 'goto', id: 'g2', to: 'sJoin' }] },
    ] },
    { t: 'line', id: 'l9', speaker: 'Hugo Toras', text: 'Never reached by the options.' },
  ];
  sm.conversations[0].sections = [
    { id: 'sJoin', name: 'Where they meet', body: [
      { t: 'line', id: 'j1', speaker: 'Hugo Toras', text: 'Both roads end here.' },
      { t: 'choice', id: 'jc', options: [
        { id: 'jo1', menu: 'Again.', text: '', cond: '', effects: 'TestMod.Count += 1;', body: [{ t: 'goto', id: 'g3', to: 'sJoin' }] },
        { id: 'jo2', menu: 'Enough.', text: '', cond: '', effects: '', body: [] },
      ] },
    ] },
    { id: 'sUnused', name: 'Spare', body: [{ t: 'line', id: 'u1', speaker: 'Hugo Toras', text: 'Spare.' }] },
  ];
  const so2 = compile(sm, ix);
  ok(so2.errors.length === 0, 'sections compile: ' + so2.errors.join('; '));
  ok(so2.warnings.some(w => w.includes('“Spare”') && w.includes('never plays')), 'an unused section is a warning');
  const texts = so2.files.FlowDialogueFragmentData.items.map((n: any) => n.Text);
  ok(texts.filter((t: string) => t === 'Both roads end here.').length === 1, 'a section is written once');
  const hubs = so2.files.FlowHubData.items.filter((h: any) => h.DisplayName === 'Where they meet');
  ok(hubs.length === 1, 'a section has one hub');
  const pv = new Preview(so2.graphs.TestMod_Hello, sm.variables, id => names.get(id) as string);
  let ps = pv.advance();
  ps = pv.choose((ps.at(-1) as any).options[1].id);
  ok(ps.some(x => (x as any).text === 'Both roads end here.'), 'the second option continues at the section');
  ps = pv.choose((ps.at(-1) as any).options[0].id);
  ok(ps.some(x => (x as any).text === 'Both roads end here.') && pv.vars.get('TestMod.Count') === 1, 'a section continues at itself (a loop)');
  ps = pv.choose((ps.at(-1) as any).options[1].id);
  ok(ps.at(-1)!.k === 'end' && !ps.some(x => (x as any).text === 'Never reached by the options.'), 'a section ends the conversation when it runs out');
  const missing = structuredClone(sm); (missing.conversations[0].body[0] as any).options[1].body[0].to = 'nope';
  ok(compile(missing, ix).errors.some(e => e.includes('no longer exists')), 'a Continue at a deleted section is an error');
  const gameLine = structuredClone(sm); Object.assign((gameLine.conversations[0].body[0] as any).options[1].body[0], { to: '0x0100000000000001', expect: '12345678' });
  ok(compile(gameLine, ix).errors.some(e => e.includes('Only an edit of a game conversation')), 'a mod conversation cannot continue at a game line');
  const after = structuredClone(sm); (after.conversations[0].body[0] as any).options[0].body.push({ t: 'line', id: 'zz', speaker: 'Hugo Toras', text: 'x' });
  ok(compile(after, ix).warnings.some(w => w.includes('never play')), 'steps after a Continue at are a warning');
  const old = structuredClone(mod) as any; delete old.conversations[0].sections;
  ok(Array.isArray(migrateMod(old).conversations[0].sections), 'an older project gets an empty list of sections');
}

// Changes with "if … then … otherwise …": rows, the preview, and the Lua the game is given.
if (needIndex('Changes with "if … then … otherwise …": rows, the preview, and the Lua the…')) {
  const src = 'if RiziaDLC.Resources_Budget > 3 then RiziaDLC.Resources_Budget -= 1; elseif !BridgeMod.Tolls && RiziaDLC.Resources_Budget != 2 then BridgeMod.Tolls = true; else BridgeMod.BridgeBuilt = true; end\nEnableNews("BridgeMod_HavasBridgeOpens");';
  const rows = parseChanges(src)!;
  ok(!!rows && rows.length === 2 && !!rows[0].iff && rows[0].v === 'RiziaDLC.Resources_Budget > 3' && rows[1].act === 'news', 'an if reads as an if row and an action row');
  ok(parseChanges(rows[0].iff!.else)![0].iff !== undefined, '"elseif" reads as an if row alone under "otherwise"');
  const again = formatChanges(rows);
  ok(JSON.stringify(parse(again)) === JSON.stringify(parse(src)), 'if rows write back the same changes: ' + again);
  const env = (vals: Record<string, any>): Env => ({ get: k => vals[k], set: (k, v) => { vals[k] = v; }, call: () => undefined });
  const v1: Record<string, any> = { 'RiziaDLC.Resources_Budget': 5 }; run(src, env(v1));
  const v2: Record<string, any> = { 'RiziaDLC.Resources_Budget': 2 }; run(src, env(v2));
  ok(v1['RiziaDLC.Resources_Budget'] === 4 && !v1['BridgeMod.Tolls'] && v2['BridgeMod.BridgeBuilt'] === true && !v2['BridgeMod.Tolls'], 'the preview runs the branch whose test holds');
  const lua = toLua(src);
  ok(lua.includes('if Variable["RiziaDLC.Resources_Budget"] > 3 then') && lua.includes('Variable["RiziaDLC.Resources_Budget"] = Variable["RiziaDLC.Resources_Budget"] - 1')
    && lua.includes('elseif not Variable["BridgeMod.Tolls"] and Variable["RiziaDLC.Resources_Budget"] ~= 2 then') && lua.includes('EnableNews("BridgeMod_HavasBridgeOpens")') && !lua.includes(';'), 'Lua for the game: ' + lua.replace(/\n/g, ' | '));
  ok(toLua('if X.Y == Rel.AtWar then X.Z = random(1, 3); end', n => n.startsWith('Rel.')) === 'if Variable["X.Y"] == "AtWar" then\n  Variable["X.Z"] = math.random(1, 3)\nend', 'enum values and random() are written as the game writes them');
  const im = sampleMod();
  im.items.find(i => i.type === 'decision')!.options[1].effects = src.replace('BridgeMod.Tolls = true;', 'BridgeMod.Tolls = true; BridgeMod.Note = "a; b";');
  im.variables.push({ name: 'BridgeMod.Note', type: 'String', value: '', description: '' });
  const io = compile(im, ix);
  ok(io.errors.length === 0, 'changes with an if compile: ' + io.errors.join('; '));
  const instr = JSON.stringify(io.files.DecisionData.items);
  ok(instr.includes('if Variable[\\"RiziaDLC.Resources_Budget\\"] > 3 then') && instr.includes('= \\"a; b\\"'), 'the decision\'s option is given Lua, with ";" allowed inside quotes');
  ok(instr.includes('RiziaDLC.Resources_Budget -= 2;'), 'changes without an if stay as they are');
  const bad = sampleMod(); bad.items.find(i => i.type === 'decision')!.options[0].cond = 'if BridgeMod.Tolls then BridgeMod.Tolls = false; end';
  ok(compile(bad, ix).errors.some(e => e.includes('belongs in changes')), 'an if in a rule is an error');
  const bad2 = sampleMod(); bad2.items.find(i => i.type === 'decision')!.options[0].effects = 'if BridgeMod.Tolls then BridgeMod.Tolls == false; end';
  ok(compile(bad2, ix).errors.some(e => e.includes('holds a test')), 'a test inside an if\'s changes is an error');
}

// Text built from the story's state: values in a text, and versions of a text shown while a rule holds.
if (needIndex('Text built from the story’s state: values in a text, and versions of a text…')) {
  const tm = sampleMod();
  const d = tm.items.find(i => i.type === 'decision')!;
  d.description = 'The engineers want {RiziaDLC.Resources_Budget} guilders.';
  d.variants = { description: [
    { id: 'v1', rule: 'BridgeMod.Tolls == true', text: 'The toll keepers "insist"; budget {RiziaDLC.Resources_Budget}.\nSecond paragraph.' },
    { id: 'v2', rule: 'BridgeMod.BridgeBuilt == true', text: 'The bridge stands.' },
  ] };
  const to = compile(tm, ix);
  ok(to.errors.length === 0, 'versions compile: ' + to.errors.join('; '));
  const slot = 'BridgeMod.Text_BridgeMod_ABridgeForHavas_description';
  ok(JSON.stringify(to.files.DecisionData.items).includes(`{${slot}}`) && !JSON.stringify(to.files.DecisionData.items).includes('The bridge stands.'), 'the description reads the version memory item');
  ok(to.files._Variables.items.some((v: any) => v.name === slot && v.type === 'String'), 'the version memory item is made');
  const ci = to.files.ConditionalInstructionData.items.find((c: any) => c.NameInDatabase === 'BridgeMod_ABridgeForHavas_Text_description');
  const rows = ci?.ConditionalInstructionProperties?.ConditionalInstructions ?? [];
  ok(rows.length === 3 && ci.ConditionalInstructionProperties.CheckPerStep && ci.ConditionalInstructionProperties.CheckPerStoryFragment, 'one row per version and one for the text, checked every step and scene');
  ok(rows[1].Condition === '(BridgeMod.BridgeBuilt == true) && !(BridgeMod.Tolls == true)' && rows[2].Condition === '!(BridgeMod.Tolls == true) && !(BridgeMod.BridgeBuilt == true)', 'the first version that holds wins: ' + rows.map((r: any) => r.Condition).join(' | '));
  ok(rows[0].Instruction === `Variable["${slot}"] = "The toll keepers \\"insist\\"; budget " .. tostring(Variable["RiziaDLC.Resources_Budget"]) .. ".\\nSecond paragraph."`, 'a version is written in Lua with its values joined on: ' + rows[0].Instruction);
  ok(rows[2].Instruction.endsWith('"The engineers want " .. tostring(Variable["RiziaDLC.Resources_Budget"]) .. " guilders."'), 'the text itself is the last row');
  const plain = sampleMod(); plain.items.find(i => i.type === 'decision')!.description = 'Budget: {RiziaDLC.Resources_Budget}, {BridgeMod.Nope}.';
  const po = compile(plain, ix);
  ok(JSON.stringify(po.files.DecisionData.items).includes('Budget: {RiziaDLC.Resources_Budget}'), 'a text without versions keeps its values for the game to fill in');
  ok(po.warnings.some(w => w.includes('{BridgeMod.Nope}')) && !po.warnings.some(w => w.includes('{RiziaDLC.Resources_Budget}')), 'a value that names no memory item is a warning');
  const norule = structuredClone(tm); norule.items.find(i => i.type === 'decision')!.variants.description[1].rule = '';
  ok(compile(norule, ix).errors.some(e => e.includes('has no rule')), 'a version without a rule is an error');
}

// A text made of parts: each part its first choice whose rule holds, kept up to date or written once; number formats.
if (needIndex('A text made of parts: each part its first choice whose rule holds, kept up…')) {
  const tm = sampleMod();
  const d = tm.items.find(i => i.type === 'decision')!;
  d.assembly = { description: { written: '', parts: [
    { id: 'p1', para: false, choices: [{ id: 'c1', rule: 'BridgeMod.Tolls == true', text: 'Tolls are {RiziaDLC.Resources_Budget:N0}.' }, { id: 'c2', rule: '', text: 'No tolls.' }] },
    { id: 'p2', para: false, choices: [{ id: 'c3', rule: 'BridgeMod.BridgeBuilt == true', text: 'The bridge stands.' }] },
    { id: 'p3', para: true, choices: [{ id: 'c4', rule: '', text: 'A new paragraph.' }] },
  ] } };
  const to = compile(tm, ix);
  ok(to.errors.length === 0, 'a text made of parts compiles: ' + to.errors.join('; '));
  const slot = 'BridgeMod.Text_BridgeMod_ABridgeForHavas_description';
  ok(JSON.stringify(to.files.DecisionData.items).includes(`{${slot}}`), 'the description reads its memory item');
  const ci = to.files.ConditionalInstructionData.items.find((c: any) => c.NameInDatabase === 'BridgeMod_ABridgeForHavas_Text_description');
  const rows = ci?.ConditionalInstructionProperties?.ConditionalInstructions ?? [];
  ok(rows.length === 1 && rows[0].Condition === 'true' && rows[0].Instruction.startsWith(`Variable["${slot}"] = (function()`), 'kept up to date: one Lua row: ' + rows[0]?.Instruction.slice(0, 60));
  const lua = rows[0].Instruction as string;
  ok(lua.includes('if Variable["BridgeMod.Tolls"] == true then add(') && lua.includes('else add("No tolls.") end') && lua.includes('math.floor(tonumber(n)'), 'choices in order, a fallback, the number format');
  ok(lua.indexOf('close()') < lua.indexOf('add("A new paragraph.")') && lua.includes('if Variable["BridgeMod.BridgeBuilt"] == true then add("The bridge stands.") end'), 'a paragraph break before the part that starts one');
  // Written once: guarded by its own yes/no, marked for the runtime, after every other instruction (facts included).
  tm.items.push({ ...newItem(tm, typeById('facts')!, 'Bridge state'), facts: [{ flag: 'BridgeMod.BridgeBuilt', mode: 'mirror', rule: 'BridgeMod.Tolls == true', rows: [], otherwise: '', value: '', join: 'and' }] });
  d.assembly.description.written = 'BridgeMod.Tolls == true';
  const tw = compile(tm, ix);
  ok(tw.errors.length === 0, 'written once compiles: ' + tw.errors.join('; '));
  const cis = tw.files.ConditionalInstructionData.items;
  const w = cis.find((c: any) => c.NameInDatabase === 'BridgeMod_ABridgeForHavas_Text_description');
  const wr = w.ConditionalInstructionProperties.ConditionalInstructions[0];
  ok(wr.Condition === `(BridgeMod.Tolls == true) && ${slot}_Written == false` && wr.Instruction.endsWith(`Variable["${slot}_Written"] = true -- written once`), 'written once: its rule, not yet written; then marked: ' + wr.Condition);
  ok(cis.indexOf(w) === cis.length - 1 && cis.length > 1, 'written after the facts');
  ok(tw.files._Variables.items.some((v: any) => v.name === `${slot}_Written` && v.type === 'Boolean'), 'its written flag is a memory item');
  // A format where the game fills the text in itself is an error.
  const plain = sampleMod(); plain.items.find(i => i.type === 'decision')!.description = 'Budget {RiziaDLC.Resources_Budget:N0}.';
  ok(compile(plain, ix).errors.some(e => e.includes('knows no formats')), 'a format in a text the game fills in is an error');
  const bad = structuredClone(tm); bad.items.find(i => i.type === 'decision')!.assembly.description.parts[0].choices[0].text = '{RiziaDLC.Resources_Budget:X9}';
  ok(compile(bad, ix).errors.some(e => e.includes('not a format')), 'an unknown format is an error');
  // The same sentence in two parts that can both be taken prints twice (a chain of cases split into a part per case with
  // a bare "true" for the last: the turn 7 paper's casualty line); exclusive rules print it once.
  const twice = structuredClone(tm), tp = twice.items.find(i => i.type === 'decision')!.assembly.description.parts;
  const line = 'The General Staff counts the dead and the missing.';
  tp.push({ id: 'p4', para: true, choices: [{ id: 'c5', rule: 'BridgeMod.Tolls == true', text: line }] }, { id: 'p5', para: true, choices: [{ id: 'c6', rule: 'true', text: line }] });
  ok(compile(twice, ix).warnings.some(x => x.includes('can print a sentence twice') && x.includes('part 4 and part 5')), 'a sentence two parts can print at once is a warning');
  tp[4].choices[0].rule = 'BridgeMod.Tolls == false';
  ok(!compile(twice, ix).warnings.some(x => x.includes('can print a sentence twice')), 'the same sentence under exclusive rules is not');
  // A chain whose last choice repeats an earlier one word for word (3.1's refugees went to an occupied town).
  const fb = structuredClone(tm);
  fb.items.find(i => i.type === 'decision')!.assembly.description.parts.push({ id: 'p6', para: true, choices: [
    { id: 'c7', rule: 'BridgeMod.Tolls == false', text: 'Refugees reach the ferry.' }, { id: 'c8', rule: 'BridgeMod.BridgeBuilt == false', text: 'Refugees reach the bridge.' }, { id: 'c9', rule: 'true', text: 'Refugees reach the ferry.' }] });
  ok(compile(fb, ix).warnings.some(x => x.includes('says word for word what choice 1 says')), 'a fallback that repeats a ruled choice is a warning');
}

// Facts: yes/no memory items kept up to date from rules, in order, after every scene and step.
if (needIndex('Facts: yes/no memory items kept up to date from rules, in order, after every…')) {
  const fm = sampleMod();
  fm.variables.push({ name: 'BridgeMod.Busy', type: 'Boolean', value: 'False', description: '' });
  fm.items.push({ ...newItem(fm, typeById('facts')!, 'Bridge state'), facts: [
    { flag: 'BridgeMod.Busy', mode: 'mirror', rule: 'BridgeMod.BridgeBuilt == true && BridgeMod.Tolls == false' },
    { flag: 'BridgeMod.Tolls', mode: 'no', rule: 'BridgeMod.Busy == false' },
  ] });
  const fo = compile(fm, ix);
  ok(fo.errors.length === 0, 'facts compile: ' + fo.errors.join('; '));
  const ci = fo.files.ConditionalInstructionData.items.find((c: any) => c.NameInDatabase === fm.items.at(-1)!.key)?.ConditionalInstructionProperties;
  const rows = ci?.ConditionalInstructions ?? [];
  ok(!!ci && ci.CheckPerStep && ci.CheckPerStoryFragment && rows.length === 3, 'one conditional instruction, checked every step and scene');
  ok(rows[0].Instruction === 'BridgeMod.Busy = true;' && rows[1].Condition.startsWith('!(') && rows[1].Instruction === 'BridgeMod.Busy = false;' && rows[2].Condition === 'BridgeMod.Busy == false' && rows[2].Instruction === 'BridgeMod.Tolls = false;', 'a mirrored fact sets both ways, a held one only while its rule holds');
  const bad = structuredClone(fm); (bad.items.at(-1) as any).facts.push({ flag: 'RiziaDLC.Resources_Budget', mode: 'mirror', rule: 'true' }, { flag: '', mode: 'mirror', rule: '' });
  const be = compile(bad, ix).errors;
  ok(be.some(e => e.includes('which is a number')) && be.some(e => e.includes('has no memory item')), 'a fact must keep a yes/no memory item: ' + be.join('; '));
  {
    const m = structuredClone(fm); (m.items.at(-1) as any).facts = [{ flag: 'BridgeMod.Busy', mode: 'yes', rule: 'BridgeMod.Tolls == true' }, { flag: 'BridgeMod.Busy', mode: 'no', rule: 'BridgeMod.Tolls == false' }];
    const m2 = structuredClone(fm); (m2.items.at(-1) as any).facts = [{ flag: 'BridgeMod.Busy', mode: 'yes', rule: 'BridgeMod.Tolls == true' }, { flag: 'BridgeMod.Busy', mode: 'mirror', rule: 'BridgeMod.Tolls == false' }];
    ok(!compile(m, ix).warnings.some(w => w.includes('kept by two facts')) && compile(m2, ix).warnings.filter(w => w.includes('kept by two facts')).length === 1,
      'held at yes while one rule and at no while another keep one item together; any other pair is warned about once');
  }
}

// Facts that keep a text or a number: a list of names, the first value whose rule holds, a copy of a sum.
if (needIndex('Facts that keep a text or a number: a list of names, the first value whose…')) {
  const fm = sampleMod();
  fm.variables.push({ name: 'BridgeMod.Held', type: 'String', value: '', description: '' }, { name: 'BridgeMod.Mood', type: 'String', value: '', description: '' },
    { name: 'BridgeMod.Tier', type: 'Integer', value: '0', description: '' }, { name: 'BridgeMod.Spent', type: 'Integer', value: '0', description: '' });
  fm.items.push({ ...newItem(fm, typeById('facts')!, 'Bridge words'), facts: [
    { flag: 'BridgeMod.Held', mode: 'list', rule: '', rows: [{ value: 'the north bank', rule: 'BridgeMod.BridgeBuilt == true' }, { value: 'the ferry', rule: '!BridgeMod.Tolls' }, { value: 'the toll house', rule: 'RiziaDLC.Resources_Budget >= 3' }], otherwise: '', value: '', join: 'and' },
    { flag: 'BridgeMod.Mood', mode: 'first', rule: '', rows: [{ value: 'busy ({RiziaDLC.Resources_Budget} carts)', rule: 'BridgeMod.Tolls == true' }, { value: 'quiet', rule: 'BridgeMod.BridgeBuilt == true' }], otherwise: 'empty', value: '', join: '' },
    { flag: 'BridgeMod.Tier', mode: 'first', rule: '', rows: [{ value: '2', rule: 'RiziaDLC.Resources_Budget > 5' }, { value: '1', rule: 'RiziaDLC.Resources_Budget > 2' }], otherwise: '', value: '', join: '' },
    { flag: 'BridgeMod.Spent', mode: 'copy', rule: 'BridgeMod.BridgeBuilt == true', rows: [], otherwise: '', value: 'RiziaDLC.Resources_Budget - 2', join: '' },
  ] });
  const fo = compile(fm, ix);
  ok(fo.errors.length === 0, 'text and number facts compile: ' + fo.errors.join('; '));
  const rows = fo.files.ConditionalInstructionData.items.find((c: any) => c.NameInDatabase === fm.items.at(-1)!.key)?.ConditionalInstructionProperties.ConditionalInstructions ?? [];
  ok(rows.length === 4 && rows[0].Condition === 'true' && rows[0].Instruction.includes('Variable["BridgeMod.Held"] = s') && rows[0].Instruction.includes('if Variable["BridgeMod.BridgeBuilt"] == true then') &&
    rows[0].Instruction.includes('not Variable["BridgeMod.Tolls"]') && rows[0].Instruction.includes('" and "'), 'a list fact is Lua that joins the names whose rule holds: ' + rows[0]?.Instruction);
  ok(rows[1].Instruction.includes('if Variable["BridgeMod.Tolls"] == true then Variable["BridgeMod.Mood"] = "busy (" .. tostring(Variable["RiziaDLC.Resources_Budget"]) .. " carts)"') &&
    rows[1].Instruction.includes('elseif') && rows[1].Instruction.endsWith('else Variable["BridgeMod.Mood"] = "empty" end'), 'a first-that-holds text fact, its values filled in: ' + rows[1]?.Instruction);
  ok(rows[2].Instruction.includes('then Variable["BridgeMod.Tier"] = 2') && rows[2].Instruction.endsWith('else Variable["BridgeMod.Tier"] = 0 end'), 'a number fact takes numbers: ' + rows[2]?.Instruction);
  ok(rows[3].Condition === 'BridgeMod.BridgeBuilt == true' && rows[3].Instruction === 'BridgeMod.Spent = RiziaDLC.Resources_Budget - 2;', 'a copy fact sets the value while its rule holds');
  // The list's Lua, run: the names joined as people write them.
  const lua = (src: string, vars: Record<string, any>) => {
    // A tiny run of the list's Lua through JavaScript: enough of Lua for what the compiler writes.
    let js = src.replace(/local s, last = "", ""/, 'let s = "", last = "";').replace(/Variable\["([^"]+)"\]/g, (_m, n) => `V[${JSON.stringify(n)}]`)
      .replace(/~=/g, '!==').replace(/ \.\. /g, ' + ').replace(/\bnot /g, '!').replace(/ == /g, ' === ')
      .replace(/\bif (.*?) then /g, 'if ($1) { ').replace(/ end\b/g, ' }').replace(/ else /g, ' } else { ');
    const V = { ...vars }; new Function('V', js)(V); return V;
  };
  const r0 = rows[0].Instruction.replace(/\n/g, ' ');
  ok(lua(r0, { 'BridgeMod.BridgeBuilt': true, 'BridgeMod.Tolls': false, 'RiziaDLC.Resources_Budget': 4 })['BridgeMod.Held'] === 'the north bank, the ferry and the toll house'
    && lua(r0, { 'BridgeMod.BridgeBuilt': true, 'BridgeMod.Tolls': true, 'RiziaDLC.Resources_Budget': 4 })['BridgeMod.Held'] === 'the north bank and the toll house'
    && lua(r0, { 'BridgeMod.BridgeBuilt': false, 'BridgeMod.Tolls': true, 'RiziaDLC.Resources_Budget': 0 })['BridgeMod.Held'] === '', 'a list reads “A, B and C”, “A and B”, or nothing');
  const bad = structuredClone(fm);
  const bf = (bad.items.at(-1) as any).facts;
  bf[0].flag = 'BridgeMod.Tier'; bf[2].rows[0].value = 'two'; bf[3].value = ''; bf[1].rows = [];
  const be = compile(bad, ix).errors;
  ok(be.some(e => e.includes('which is a number. This kind of fact needs a text')) && be.some(e => e.includes('“BridgeMod.Tier” is a number. Write a whole number')) &&
    be.some(e => e.includes('copies nothing')) && be.some(e => e.includes('has no values')), 'text and number facts are checked: ' + be.join('; '));
}

// A conversation that comes up more than once: more scenes of the game that open the same lines.
if (needIndex('A conversation that comes up more than once: more scenes of the game that…')) {
  const rm = structuredClone(mod);
  rm.conversations[0].repeats = [{ key: 'TestMod_Hello_2', title: 'Hello again', subtitle: 'Later', placement: { mode: 'after', fragment: 'TestMod_Hello' }, token: 'Rizia_City_PorteDrazon', condition: 'TestMod.Met == true' }];
  const ro = compile(rm, ix);
  ok(ro.errors.length === 0, 'a conversation with a second time compiles: ' + ro.errors.join('; '));
  const cds = ro.files.ConversationData.items;
  ok(cds.length === 2 && cds[1].NameInDatabase === 'TestMod_Hello_2' && cds[1].ConversationProperties.Dialogue === cds[0].ConversationProperties.Dialogue &&
    cds[1].ConversationProperties.Title === 'Hello again' && cds[1].StoryFragmentProperties.StoryFragmentCondition === 'TestMod.Met == true', 'the second time is its own scene, opening the same dialogue');
  ok(ro.files._GameFlow.items[0].$steps.map((x: any) => x.add[0]).join() === 'TestMod_Hello,TestMod_Hello_2', 'and is placed after the first, which it names');
  ok((ro.files.FlowDialogueData?.items ?? []).length === 1, 'the lines are written once');
  const dup = structuredClone(rm); dup.conversations[0].repeats![0].key = 'TestMod_Hello';
  ok(compile(dup, ix).errors.some(e => e.includes('used twice')), 'a time with the conversation’s own name is an error');
  ok(JSON.stringify(migrateMod(JSON.parse(JSON.stringify({ ...mod, conversations: [{ ...mod.conversations[0], repeats: undefined }] }))).conversations[0].repeats) === '[]', 'older projects get no repeats');
}

// An action option is said by the story's italic player character, and the preview marks it.
if (needIndex('An action option is said by the story’s italic player character, and the…')) {
  const am = structuredClone(menuMod); (am.conversations[0].body[1] as any).options[2].action = true;
  const ao = compile(am, ix);
  const frags = ao.files.FlowDialogueFragmentData.items.map((f: any) => f.DialogueFragmentProperties ?? f);
  const sp = (menu: string) => (frags.find((f: any) => f.MenuText === menu) ?? {}).Speaker;
  const italic = (ix.entities.CharacterData ?? []).find(c => c.player && /italic/i.test(c.name) && c.packs?.includes('StoryPack_Rizia'));
  ok(!!italic && sp('That is all.') === italic.id && sp('About the army?') !== italic.id, 'an action option is said by the italic player: ' + sp('That is all.'));
  const ap = new Preview(ao.graphs.TestMod_Hello, ao.files._Variables.items, id => names.get(id) as string, {}, id => id === italic?.id);
  const as = ap.advance();
  ok((as.at(-1) as any).options.map((o: any) => !!o.action).join() === 'false,false,true', 'the preview marks the action option');
}

// expr: which parts of a text made of parts can print the same sentence together; a chain's fallback that repeats a case.
{
  const s1 = 'The General Staff counts the dead and the missing.';
  ok(repeatedChoices([{ choices: [{ rule: 'A.x == true', text: s1 }] }, { choices: [{ rule: 'true', text: s1 }] }]).length === 1, 'repeatedChoices: a case and a bare true can both hold');
  ok(repeatedChoices([{ choices: [{ rule: 'A.x == true', text: s1 }] }, { choices: [{ rule: 'A.x == false', text: s1 }] }]).length === 0, 'repeatedChoices: exclusive rules print once');
  ok(repeatedChoices([{ choices: [{ rule: 'A.n == 1', text: s1 }] }, { choices: [{ rule: 'A.n == 2', text: s1 }] }]).length === 0, 'repeatedChoices: two values of one number are exclusive');
  ok(repeatedChoices([{ choices: [{ rule: 'A.x == true', text: 'x' }, { rule: '', text: s1 }] }, { choices: [{ rule: 'A.x == false', text: s1 }] }]).length === 1, 'repeatedChoices: a fallback is taken when the choices before it are not');
  ok(repeatedChoices([{ choices: [{ rule: 'A.x == true', text: 'and' }] }, { choices: [{ rule: '', text: 'and' }] }]).length === 0, 'repeatedChoices: a word or two is no sentence');
  ok(fallbackRepeats([{ rule: 'A.x == false', text: 'Mave Nortus' }, { rule: 'A.y == false', text: 'Dapalle' }, { rule: 'true', text: 'Mave Nortus' }]) === 0, 'fallbackRepeats: the last choice says what the first says');
  ok(fallbackRepeats([{ rule: 'A.x == false', text: 'Mave Nortus' }, { rule: '', text: 'Iza' }]) === -1, 'fallbackRepeats: a fallback of its own');
}

// Rules as rows.
{
  const r = { parseCondition, formatCondition, parseChanges, formatChanges };
  const c = r.parseCondition('RiziaDLC.Resources_Budget >= 3 && !MyMod.Met');
  ok(!!c && c.items.length === 2 && c.items[1].val === 'false' && r.formatCondition(c!) === 'RiziaDLC.Resources_Budget >= 3 && MyMod.Met == false', 'condition rows');
  ok(r.parseCondition('(A.B || C.D) && E.F') === null, 'mixed and/or stays code');
  const ch = r.parseChanges('MyMod.Met = true;\nRiziaDLC.Resources_Budget -= 2;');
  ok(!!ch && ch.length === 2 && ch[1].op === 'sub' && r.formatChanges(ch!) === 'MyMod.Met = true;\nRiziaDLC.Resources_Budget -= 2;', 'change rows');
  ok(r.parseChanges('AddNews("x");') === null && r.parseChanges('AddConversant(MyMod.Who);') === null && r.parseChanges('Wait("1");') === null,
    'stubs, and calls with worked-out values or values of the wrong type, stay code');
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
if (needIndex('compile: what the game can’t read is an error, not a warning')) {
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
if (needIndex('compile: placement must name a fragment of this story’s schedule, and own…')) {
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
if (needIndex('compile: memory defaults are text, as the game stores them; bad ones are errors.')) {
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
if (needIndex('compile: a question menu whose every way out can disappear; a line by…')) {
  const w = compile((() => { const m = structuredClone(menuMod); (m.conversations[0].body[1] as any).options[2].once = true; return m; })(), ix).warnings;
  ok(w.some(x => x.includes('Every way out')), 'a once-only way out of a question menu is warned about');
  const pl = withConv(m => { (m.conversations[0].body[3] as any).speaker = 'Player'; });
  ok(pl.warnings.some(x => x.includes('player of another story')), 'a line by another story\'s player is warned about');
  const none = compile({ ...structuredClone(mod), pack: 'StoryPack_Nowhere' }, ix);
  ok(none.errors.length === 1 && none.manifest && none.manifest.id === 'test-mod', 'a missing story still gives a manifest');
}

// A question menu whose ways out all have a rule: no warning when one of them always shows (the Zille War's menus).
{
  const opt = (menu: string, cond: string, effects: string, leave = false): any => ({ id: menu, menu, text: '', cond, effects, leave, body: [] });
  const topics = ['Houses', 'Army', 'People'].map(t => opt(t, `!Z.Addressed${t}`, `Z.Addressed${t} = true; Z.Addresses += 1;`));
  ok(menuAlwaysLeaves([...topics, opt('Conclude the speech', 'Z.Addresses >= 1', '', true)]), 'an exit that the menu’s own topics open (a counter they raise) always shows when it must');
  ok(menuAlwaysLeaves([opt('Ask', '!Z.Asked', 'Z.Asked = true;'), opt('Yes', 'Z.Count == 1', '', true), opt('No', 'Z.Count != 1', '', true)]), 'exits whose rules cover every case');
  ok(menuAlwaysLeaves([opt('Ask', '', ''), opt('A', '!(Z.Kind != 1 && Z.Phase >= 3)', '', true), opt('B', 'Z.Kind != 1 && Z.Phase >= 3', '', true)]), 'an exit and its opposite');
  ok(!menuAlwaysLeaves([...topics, opt('Leave', 'Z.Other >= 1', '', true)]), 'an exit on a value the menu never sets can leave the player stuck');
  ok(!menuAlwaysLeaves([...topics, opt('Leave', 'Z.Addresses >= 1 && Z.Other', '', true)]), 'an exit that also reads a value the menu never sets');
  ok(!menuAlwaysLeaves([opt('Ask', '', ''), opt('A', 'Z.Count == 1', '', true), opt('B', 'Z.Count == 2', '', true)]), 'exits that can all be hidden at once');
  ok(!menuAlwaysLeaves([opt('Ask', '', 'Z.Count = 1;'), { ...opt('A', 'Z.Count == 1', '', true), once: true }]), 'a once-only exit is no sure way out');
}

// The build worker's copy of the project (lib/builder.ts): sent in parts, it is the project again, its text is the
// project's JSON, and it compiles to the same mod; a part sent again alone changes only that part.
if (needIndex('builder: the project sent in parts compiles to the same mod…')) {
  const m = migrateMod(structuredClone(sampleMod()));
  const b = new Builder(); b.ix = ix;
  const keys = Object.keys(m), top: Record<string, unknown> = {};
  for (const k of keys) if (!['conversations', 'items', 'variables', 'images'].includes(k)) top[k] = structuredClone((m as any)[k]);
  ok(b.project() === null, 'nothing before the first part');
  b.apply({ t: 'top', value: top, keys });
  for (const k of ['variables', 'images']) b.apply({ t: 'whole', key: k, value: structuredClone((m as any)[k]) });
  const uids: Record<string, number[]> = {};
  let n = 0;
  for (const k of ['conversations', 'items'] as const) {
    uids[k] = m[k].map(() => ++n);
    b.apply({ t: 'list', key: k, uids: uids[k] });
  }
  ok(b.project() === null, 'not whole while an element is still on its way');
  for (const k of ['conversations', 'items'] as const) m[k].forEach((el, i) => b.apply({ t: 'el', key: k, uid: uids[k][i], value: structuredClone(el) }));
  const p = b.project()!;
  ok(JSON.stringify(p) === JSON.stringify(m), 'the parts make the project again, fields in order');
  const plain = JSON.stringify({ ...m, images: m.images.map(({ data, ...rest }) => ({ ...rest, data: '' })) });
  ok(b.textWithoutPictures(p) === plain, 'its text is the project\'s JSON, without the pictures\' files');
  const a = b.compile()!, c = compile(m, ix);
  ok(JSON.stringify(a.files) === JSON.stringify(c.files) && JSON.stringify(a.problems) === JSON.stringify(c.problems), 'it compiles to what compile() makes of the page\'s copy');
  ok(b.compile() === a, 'an unchanged project isn\'t compiled again');
  const d = structuredClone(m.items[0]); d.title = 'Another title';
  b.apply({ t: 'el', key: 'items', uid: uids.items[0], value: d });
  m.items[0] = structuredClone(d);
  ok(b.textWithoutPictures(b.project()!) === JSON.stringify({ ...m, images: m.images.map(({ data, ...rest }) => ({ ...rest, data: '' })) }), 'an element sent again replaces only itself');
  b.apply({ t: 'list', key: 'items', uids: uids.items.slice(1) });
  ok(b.project()!.items.length === m.items.length - 1 && JSON.stringify(b.compile()!.files) === JSON.stringify(compile({ ...m, items: m.items.slice(1) }, ix).files), 'a removed element leaves the list');
  const b2 = new Builder(); b2.ix = ix;
  b2.apply({ t: 'top', value: top, keys });
  for (const k of ['variables', 'images']) b2.apply({ t: 'whole', key: k, value: structuredClone((m as any)[k]) });
  b2.apply({ t: 'load', lists: { conversations: structuredClone(m.conversations), items: structuredClone(m.items) }, uids: { conversations: m.conversations.map((_, i) => 100 + i), items: m.items.map((_, i) => 200 + i) } });
  ok(b2.textWithoutPictures(b2.project()!) === JSON.stringify({ ...m, images: m.images.map(({ data, ...rest }) => ({ ...rest, data: '' })) }), 'a project given whole (opened) is the same as one sent in parts');
}

// model: older projects migrate instead of crashing; hand-typed internal names stay put.
if (needIndex('model: older projects migrate instead of crashing; hand-typed internal names…')) {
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

// migrateMod keeps a map paint's drawn order (a number), which is not a scene order.
{
  const pm = sampleMod();
  pm.items.push({ ...newItem(pm, typeById('mappaint')!, 'Isles'), order: 1 } as any);
  const mg = migrateMod(structuredClone(pm));
  ok((mg.items.find((i: any) => i.type === 'mappaint') as any).order === 1, 'a map paint keeps its drawn order');
}

// gameindex: an index from an older runtime without newer lists doesn't crash the compiler.
if (needIndex('gameindex: an index from an older runtime without newer lists doesn’t crash…')) {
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
  // Milestone 5
  BillData: ['AssignedTokenProperties', 'BillProperties', 'Id', 'IsWIP', 'NameInDatabase', 'Notes', 'Path', 'StoryFragmentProperties', 'StoryPacks', 'TagsProperties'],
  'BillData.BillProperties': ['Description', 'HubDescription', 'HubTitle', 'IsVetoDisabledCondition', 'SignVariables', 'Title', 'VetoVariables'],
  'BillData.StoryFragmentProperties': ['IsDone', 'OnStoryFragmentBeginInstruction', 'OnStoryFragmentEndInstruction', 'StoryFragmentCondition'],
  TokenStatusEffectData: ['Id', 'IsWIP', 'NameInDatabase', 'Notes', 'Path', 'StoryPacks', 'TagsProperties', 'TokenStatusEffectProperties'],
  'TokenStatusEffectData.TokenStatusEffectProperties': ['CodexEntryTitle', 'EndingTurn', 'ImageColorString', 'ImagePath', 'IsNotificationActive', 'OnAddStatusEffectInstruction', 'OnProgressCompletedInstruction', 'OnRemoveStatusEffectInstruction', 'ProgressPercentage', 'StartingTurn', 'Subtitle', 'Title'],
  PagedDecisionPanelData: ['Id', 'IsWIP', 'NameInDatabase', 'Notes', 'PagedDecisionPanelProperties', 'Path', 'StoryPacks'],
  'PagedDecisionPanelData.PagedDecisionPanelProperties': ['ConversationOnFinish', 'Description', 'PagedDecisionPanelOnFinish', 'Pages', 'PanelBarMax', 'PanelBarMin', 'PanelBarText', 'PanelBarVariable', 'PanelCounterText', 'PanelCounterVariable', 'PreventFinishOnNoChange', 'Title'],
  MultipleChoicePageData: ['Id', 'IsWIP', 'MultipleChoicePageProperties', 'NameInDatabase', 'Notes', 'Path', 'StoryPacks'],
  'MultipleChoicePageData.MultipleChoicePageProperties': ['MaximumChoiceCount', 'MinimumChoiceCount', 'Options', 'Subtitle', 'Title'],
  MultipleChoiceOptionData: ['Id', 'IsWIP', 'MultipleChoiceOptionProperties', 'NameInDatabase', 'Notes', 'Path', 'StoryPacks'],
  'MultipleChoiceOptionData.MultipleChoiceOptionProperties': ['Condition', 'Instruction', 'PanelBarIncrement', 'PanelCounterIncrement', 'Title'],
  CarouselChoicePageData: ['CarouselChoicePageProperties', 'Id', 'IsWIP', 'NameInDatabase', 'Notes', 'Path', 'StoryPacks'],
  'CarouselChoicePageData.CarouselChoicePageProperties': ['ImagePath', 'Options', 'Title'],
  CarouselChoiceOptionData: ['CarouselChoiceOptionProperties', 'Id', 'IsWIP', 'NameInDatabase', 'Notes', 'Path', 'StoryPacks'],
  'CarouselChoiceOptionData.CarouselChoiceOptionProperties': ['Condition', 'Description', 'Instruction', 'PanelBarIncrement', 'PanelCounterIncrement', 'Title'],
  CodexEntryData: ['CodexEntryProperties', 'Id', 'IsWIP', 'NameInDatabase', 'Notes', 'Path', 'StoryPacks', 'TagsProperties'],
  'CodexEntryData.CodexEntryProperties': ['Category', 'Description', 'ImagePath', 'IsEnabledVariable', 'IsNotificationActive', 'Keywords', 'Title', 'Topic'],
  SummarySegmentData: ['Id', 'IsWIP', 'NameInDatabase', 'Notes', 'Path', 'StoryPacks', 'SummarySegmentProperties'],
  'SummarySegmentData.SummarySegmentProperties': ['DefaultSegmentText', 'SegmentConditions'],
};
const keysOf = (o: any) => Object.keys(o).sort().join();
const shape = (file: string, rec: any) => {
  const bad = [keysOf(rec) === KEYS[file].join() ? '' : `${file}: ${keysOf(rec)}`];
  for (const [k, v] of Object.entries(KEYS)) if (k.startsWith(file + '.')) { const g = k.split('.')[1]; if (keysOf(rec[g] ?? {}) !== v.join()) bad.push(`${k}: ${keysOf(rec[g] ?? {})}`); }
  return bad.filter(Boolean);
};
const sample = sampleMod();
let so: any;
const rec = (file: string, name: string) => so.files[file]?.items.find((i: any) => i.NameInDatabase === name);
const v = (name: string) => so.files._Variables.items.find((x: any) => x.name === name);
if (needIndex('the sample mod with every content type')) {
so = compile(sample, ix);
console.log('sample problems', so.problems);
ok(so.problems.length === 0, 'the sample mod with every type compiles with no problems: ' + so.problems.map(p => p.text).join(' / '));
for (const f of ['DecisionData', 'DecreeData', 'DecreeApprovalData', 'NewsData', 'ReportData', 'PolicyData', 'SituationData', 'HUDPeriodicStatModifierData', 'ConditionalInstructionData'])
  ok(so.files[f]?.items.length > 0 && so.files[f].items.every((r: any) => shape(f, r).length === 0) && so.files[f].items.every((r: any) => /^0xB71D[0-9A-F]{12}$/.test(r.Id) && r.IsWIP === false && r.StoryPacks.join() === 'StoryPack_Rizia'),
    `${f}: same fields as the game's own records, ids from the seed: ` + so.files[f]?.items.flatMap((r: any) => shape(f, r)).join('; '));
ok(compile(sampleMod(), ix).files.DecreeData.items[0].Id === so.files.DecreeData.items[0].Id, 'item ids are stable');
}

// Decision
if (needIndex('Decision')) {
  const d = rec('DecisionData', 'BridgeMod_ABridgeForHavas');
  ok(d.DecisionProperties.Options.length === 2 && d.DecisionProperties.Options[0].Condition === 'RiziaDLC.Resources_Budget >= 2' &&
    d.DecisionProperties.Options[1].Instruction === 'EnableReport("BridgeMod_BridgeWorksBegin");' && d.DecisionProperties.HubTitle === 'A Bridge for Havas' &&
    d.AssignedTokenProperties.AssignedToken === 'Rizia_City_Havas' && d.Path === 'Rizia/Decisions/Bridge Mod', 'decision: options, hub title from the title, token, path');
  const steps = so.files._GameFlow.items[0].$steps;
  ok(JSON.stringify(steps) === JSON.stringify([{ add: ['BridgeMod_ABridgeForHavas'], with: 'Turn01_A_TorasPoliticalOverview' }, { add: ['BridgeMod_TheEngineer'], after: 'BridgeMod_ABridgeForHavas' }]),
    'decision placed in the schedule; a conversation placed after it comes after it: ' + JSON.stringify(steps));
}
// Decree and its approvals
if (needIndex('Decree and its approvals')) {
  const d = rec('DecreeData', 'BridgeMod_TollTheHavasBridge').DecreeProperties;
  const council = (ix.entities.DecreeApprovalCharacterData ?? []).filter((c: any) => c.packs?.includes('StoryPack_Rizia'));
  ok(d.IsEnabled === 'BridgeMod.DecreeAvailable_TollTheHavasBridge == true && BridgeMod.BridgeBuilt == true', 'decree: available after a change and while its rule holds: ' + d.IsEnabled);
  ok(d.AssignedDecreePanel === 'Royal Decrees Panel' && d.DecreeCategoryString === 'Economy' && d.HiddenUntilTurnNo === 1 && d.HiddenUntilStepNo === 999, 'decree: the story\'s only panel, category, hidden until turn 2 (listed once turn 1 is past)');
  ok(JSON.stringify([hiddenUntil(null, null), hiddenUntil(1, null), hiddenUntil(3, null), hiddenUntil(3, 1), hiddenUntil(3, 4)].map(h => [h.HiddenUntilTurnNo, h.HiddenUntilStepNo])) === '[[-1,-1],[-1,-1],[2,999],[2,999],[3,3]]',
    'hidden until: the game lists a decree once past (turn, step), so the kit stores the moment just before');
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
if (needIndex('News')) {
  const n = rec('NewsData', 'BridgeMod_HavasBridgeOpens').NewsProperties;
  ok(n.Newspaper === 'Newspaper_RoyalHerald' && n.IsEnabledVariable === 'BridgeMod.News_HavasBridgeOpens' && n.TurnNo === -1 && n.Index === -1 && v(n.IsEnabledVariable)?.type === 'Boolean', 'news: newspaper, its own flag, unstamped turn');
  const ci = rec('ConditionalInstructionData', 'BridgeMod_TollsAngerMerchants_Publish').ConditionalInstructionProperties;
  ok(!ci.IsOneTime && ci.CheckPerStep && !ci.CheckPerTurn && !ci.CheckPerStoryFragment && JSON.stringify(ci.ConditionalInstructions) === JSON.stringify([{ Condition: 'BridgeMod.News_TollsAngerMerchants == false && (BridgeMod.Tolls == true)', Instruction: 'EnableNews("BridgeMod_TollsAngerMerchants");' }]),
    'news by a rule: checked every step until its rule holds, then published once (its own flag stops it; the game\'s one-time mark would end it at the first check)');
  ok(!rec('ConditionalInstructionData', 'BridgeMod_HavasBridgeOpens_Publish'), 'news published by a change has no automatic trigger');
}
// Report, situation, policy
if (needIndex('Report, situation, policy')) {
  const r = rec('ReportData', 'BridgeMod_BridgeWorksBegin');
  ok(r.ReportProperties.TypeString === 'Default' && r.ReportProperties.IsEnabledVariable === 'BridgeMod.Report_BridgeWorksBegin' && r.AssignedTokenProperties.AssignedToken === 'Rizia_City_Havas', 'report: kind, flag, place');
  const s = rec('SituationData', 'BridgeMod_HavasBridgeTolls');
  ok(s.SituationProperties.SituationSeverityString === 'Low' && s.SituationProperties.IsEnabledVariable === 'BridgeMod.Tolls' && s.OverviewCategoryProperties.OverviewCategoryString === 'Economy' && s.Path === 'Rizia/Situations/Bridge Mod', 'situation: severity, shown while, category');
  const p = rec('PolicyData', 'BridgeMod_FreeCrossing');
  ok(p.PolicyProperties.IsEnabledVariable === 'BridgeMod.BridgeBuilt' && p.OverviewCategoryProperties.OverviewCategoryString === 'Welfare' && !('SituationSeverityString' in p.PolicyProperties), 'policy: no severity');
}
// Resource line
if (needIndex('Resource line')) {
  const m = rec('HUDPeriodicStatModifierData', 'BridgeMod_BridgeTolls').HUDPeriodicStatModifierProperties;
  ok(m.Variable === 'BridgeMod.Modifier_BridgeTolls' && m.Condition === 'BridgeMod.Tolls == true' && m.Description === '{0} per turn from the Havas bridge tolls', 'resource line: amount variable, rule, {0} description');
  ok(v('BridgeMod.Modifier_BridgeTolls')?.type === 'Integer' && v('BridgeMod.Modifier_BridgeTolls')?.value === '1', 'resource line: the amount is a number memory item starting at the amount');
  ok(JSON.stringify(so.files.HUDStatData.items) === JSON.stringify([{ NameInDatabase: 'Rizia_HUDStat_Budget', $patch: true, HUDStatProperties: { $append: { Modifiers: ['BridgeMod_BridgeTolls'] } } }]), 'resource line: appended to the stat\'s Modifiers');
  ok(rec('HUDPeriodicStatModifierData', 'BridgeMod_BridgeTolls').Path === 'Rizia/HUD Panel/Modifiers/Bridge Mod', 'resource line path under the stat');
}
if (so) ok(JSON.stringify(so.files._StoryPacks.items[0].$append.VariableSets) === '["BridgeMod"]', 'the mod\'s value set is saved with the story');

// Validation: broken items give plain problems.
const withItem = (f: (m: Mod) => void) => { const m = sampleMod(); f(m); return compile(m, ix); };
const it = (m: Mod, key: string) => m.items.find(i => i.key === key)!;
if (needIndex('Validation: broken items give plain problems')) {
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
  // A resource line whose amount is read from a number memory item the mod keeps up to date.
  const fromMemory = (name: string) => withItem(m => {
    m.variables.push({ name: 'BridgeMod.TollIncome', type: 'Integer', value: '0', description: '' } as any);
    Object.assign(it(m, 'BridgeMod_BridgeTolls'), { amountFrom: 'memory', amountVar: name, amount: 'ignored' });
  });
  const rm = fromMemory('BridgeMod.TollIncome');
  const rmp = rm.files.HUDPeriodicStatModifierData.items.find((x: any) => x.NameInDatabase === 'BridgeMod_BridgeTolls').HUDPeriodicStatModifierProperties;
  ok(rm.errors.length === 0 && rmp.Variable === 'BridgeMod.TollIncome' && !rm.files._Variables.items.some((x: any) => x.name === 'BridgeMod.Modifier_BridgeTolls'),
    'resource line from a memory item: the line reads that item, and makes no amount item of its own: ' + rm.errors.join(' / '));
  ok(has(fromMemory(''), 'errors', 'Pick the number memory item'), 'a resource line from no memory item is an error');
  ok(has(fromMemory('BridgeMod.Tolls'), 'errors', 'Pick a number memory item'), 'a resource line from a yes/no item is an error');
  // One of the game's lines, hidden while a rule holds: its rule patched around, nothing of the game copied.
  const hideLine = (line: string, rule: string) => withItem(m => { Object.assign(it(m, 'BridgeMod_BridgeTolls'), { kind: 'hide', gameLine: line, hideWhile: rule }); });
  const gl = (ix.entities.HUDPeriodicStatModifierData ?? []).find((e: any) => e.packs?.includes('StoryPack_Rizia'))!.name;
  const rh = hideLine(gl, 'BridgeMod.Tolls == true');
  const rhp = rh.files.HUDPeriodicStatModifierData.items;
  ok(rh.errors.length === 0 && JSON.stringify(rhp) === JSON.stringify([{ NameInDatabase: gl, $patch: true, $prependText: { 'HUDPeriodicStatModifierProperties.Condition': '(' }, $appendText: { 'HUDPeriodicStatModifierProperties.Condition': ') && !(BridgeMod.Tolls == true)' } }])
    && !rh.files.HUDStatData && !rh.files._Variables.items.some((x: any) => x.name === 'BridgeMod.Modifier_BridgeTolls'),
    'a game line hidden while a rule holds: a patch of its rule, no line or amount of its own: ' + JSON.stringify(rhp) + rh.errors.join(' / '));
  ok(has(hideLine('Rizia_Budget_Modifier_Nothing', 'BridgeMod.Tolls == true'), 'errors', 'isn’t one of Rizia’s resource lines'), 'hiding a line the game doesn\'t have is an error');
  ok(has(hideLine(gl, ''), 'errors', 'has no rule for when'), 'hiding a line with no rule is an error');
  ok(has(withItem(m => { it(m, 'BridgeMod_BridgeTolls').key = 'BridgeMod_HavasBridgeTolls'; }), 'errors', 'same internal name'), 'two items with one internal name is an error');
  ok(has(withItem(m => { it(m, 'BridgeMod_BridgeTolls').key = 'Rizia_HUDStat_Budget'; }), 'errors', 'already has something called'), 'an item with a game name is an error');
  ok(has(withItem(m => { m.items.push({ id: 'x', type: 'warmachine', key: 'BridgeMod_X', title: 'X' }); }), 'errors', 'doesn’t know'), 'an item of an unknown type is an error, not a crash');
  const p = withItem(m => { it(m, 'BridgeMod_ABridgeForHavas').options = []; }).problems.find(x => x.text.includes('no options'));
  ok(p?.item === 'd1' && p.conv === undefined, 'item problems name the item');
}

// gameindex 4: councillors carry their character; an older index falls back to the folder name.
if (needIndex('gameindex 4: councillors carry their character; an older index falls back to…')) {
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
if (needIndex('New items and older projects.')) {
  const m = sampleMod();
  const fresh = TYPES.map(t => newItem(m, t));
  ok(fresh.every((f, i) => f.type === TYPES[i].id && f.key && f.autoKey && Object.keys(TYPES[i].defaults()).every(k => k in f)), 'every type makes a new item with its defaults');
  const twice = newItem({ ...m, items: [...m.items, newItem(m, TYPES[0])] }, TYPES[0]);
  ok(twice.title === 'New decision 2' && twice.key !== fresh[0].key, 'a second new item gets its own title and key');
  const old: any = sampleMod();
  const res = old.items.findIndex((i: any) => i.type === 'resource');
  delete old.items[0].hubDescription; delete old.items[0].options[0].cond; old.items[1].reactions = undefined; delete old.items[res].reason; delete old.items[0].id;
  const mg = migrateMod(old);
  ok(mg.items[0].hubDescription === '' && mg.items[0].options[0].cond === '' && Array.isArray(mg.items[1].reactions) && mg.items[res].reason === '' && typeof mg.items[0].id === 'string', 'migrateMod fills an item\'s missing fields from its type');
  const noItems: any = structuredClone(mod); delete noItems.items;
  const before = compile(noItems, ix);
  ok(Array.isArray(migrateMod(structuredClone(noItems)).items) && before.errors.length === 0 && JSON.stringify(before.files) === JSON.stringify(compile(mod, ix).files), 'a project from before items opens and compiles the same');
  ok(!('FlowFragmentData' in compile({ ...sampleMod(), conversations: [] }, ix).files), 'a mod without conversations has no dialogue folder');
}

// Edits to the game's own content, on a small made-up dialogue index (no game files needed).
if (needIndex('Edits to the game’s own content, on a small made-up dialogue index (no game…')) {
  // The same fingerprints as the runtime and tools/dialogue-index.py.
  ok(fpNode('FlowDialogueFragment', '0xC4', 'Hello', '', '') === '23446242' && fpText('  Ünïcode \r\nline\n') === '75eba2db' && fpText('') === '811c9dc5', 'fingerprints match the runtime\'s');
  ok(fpValue([{ b: 1, a: 'x' }]) === fpText('[{"a":"x","b":1}]'), 'a non-text value is fingerprinted as sorted, compact JSON');

  const P = playerOf(ix, 'StoryPack_Rizia')!.id, H = hugo.id;
  const ln = (id: string, s: string, t: string, o: string[][], more: Partial<DxNode> = {}): DxNode =>
    ({ id, k: 'line', s, ...(s === P ? { r: 1 as const } : {}), t, o, f: fpNode('FlowDialogueFragment', s, t, '', ''), ...more });
  const dxf: DxFile = {
    stamp: 'test', format: 1, pack: 'StoryPack_Rizia', players: [P],
    conversations: [{ name: 'Test_Conv', kind: 'conversation', title: 'Test', subtitle: '', token: '', dialogue: 'X/Test', root: 'R' }],
    dialogues: [{ root: 'R', nodes: [
      ln('L1', H, 'Hello', [['L2']], { st: 1 }), ln('L2', H, 'Question?', [['O1', 'K1']]),
      ln('O1', P, 'Yes', [['L3']], { pos: [10, 100] }), ln('O2', P, 'No', [['L4']], { pos: [10, 200] }),
      { id: 'K1', k: 'if', x: 'RiziaDLC.Resources_Budget > 0', o: [['O2'], []], f: fpNode('FlowCondition', '', '', '', 'RiziaDLC.Resources_Budget > 0') },
      ln('L3', H, 'Good', [['L5']]), ln('L4', H, 'Bad', [['L5']]), ln('L5', H, 'Bye', [[]], { ex: 1 }),
    ] }],
    entities: [
      { file: 'NewsData', name: 'News_A', fields: { 'NewsProperties.Title': 'Old title', 'NewsProperties.Description': 'Old text' } },
      { file: 'DecreeData', name: 'Decree_A', fields: { 'DecreeProperties.Title': 'A decree', 'DecreeProperties.CostText': '-1 Budget', 'DecreeProperties.IsEnabled': 'RiziaDLC.Resources_Budget > 1', 'DecreeProperties.OnDecreeEnact': 'RiziaDLC.Resources_Budget -= 1;', 'DecreeProperties.DecreeApprovals': ['AP_Hugo_A', 'AP_Angelica_Shared'],
        'DecreeProperties.ErrorValidationDatas': [{ ErrorMessage: 'Low budget', ErrorCondition: 'RiziaDLC.Resources_Budget <= 1' }, { ErrorMessage: 'Low authority', ErrorCondition: 'RiziaDLC.Resources_Authority <= 1' }] } },
      { file: 'DecreeData', name: 'Decree_B', fields: { 'DecreeProperties.Title': 'B decree', 'DecreeProperties.IsEnabled': '', 'DecreeProperties.DecreeApprovals': ['AP_Angelica_Shared'] } },
      { file: 'DecreeApprovalData', name: 'AP_Hugo_A', fields: { 'DecreeApprovalProperties.DecreeApprovalCharacter': 'DecreeApproval_HugoToras', 'DecreeApprovalProperties.DecreeApprovalConditions': [{ Approval: 1, Condition: '' }] } },
      { file: 'DecreeApprovalData', name: 'AP_Angelica_Shared', fields: { 'DecreeApprovalProperties.DecreeApprovalCharacter': 'DecreeApproval_AngelicaSazon', 'DecreeApprovalProperties.DecreeApprovalConditions': [{ Approval: 0, Condition: '' }] } },
    ],
  };
  const nodeOf = (id: string) => dxf.dialogues[0].nodes.find(n => n.id === id)!;
  const at = (op: ConvEdit['op'], id: string, more: Partial<ConvEdit> = {}): ConvEdit => ({ ...newEdit(op, id, nodeOf(id).f, nodeOf(id).r ? 'option' : 'line'), ...more });
  const editMod = (edits: ConvEdit[], items: any[] = []): Mod => ({ ...structuredClone(mod), conversations: [], variables: mod.variables, id: 'edit-test', idSeed: 'ED17',
    items: [{ id: 'ce', type: 'convedit', key: 'EditTest_Conv', autoKey: false, title: 'Changes', conversation: 'Test_Conv', edits }, ...items] });
  const all = [
    at('after', 'L1', { id: 'a', body: [{ t: 'line', id: 'b1', speaker: 'Hugo Toras', text: 'Added.' }] }),
    at('option', 'O1', { id: 'o', option: { id: 'q', menu: 'Maybe.', text: '', cond: 'TestMod.Met == true', effects: '', once: false, body: [] } }),
    at('only', 'L3', { id: 'g', rule: 'TestMod.Met == true' }),
    at('hide', 'O2', { id: 'h', rule: 'TestMod.Count > 2' }),
    at('text', 'L4', { id: 't', text: 'Worse.' }),
    at('text', 'L5', { id: 'tr', text: 'Bye for now.', rule: 'TestMod.Met == true' }),
    at('changes', 'L2', { id: 'c', code: 'TestMod.Count += 1;' }),
    at('goto', 'L3', { id: 'go', target: 'L4', targetExpect: nodeOf('L4').f, rule: 'TestMod.Count > 5' }),
    at('scene', 'L4', { id: 's', body: [{ t: 'line', id: 's1', speaker: 'Hugo Toras', text: 'A scene.' }], then: 'end' }),
  ];
  const co = compile(editMod(all), ix, dxf);
  ok(co.errors.length === 0, 'game conversation edits compile without errors: ' + co.errors.join(' / '));
  const ops = co.files._ConversationEdits?.items ?? [];
  ok(ops.map(o => o.op).join() === 'insertAfter,addOption,hide,replaceText,replaceText,addChanges,redirect,gate,addScene', 'one op per edit, in order, "show only if" after where its line goes on is set: ' + ops.map(o => o.op).join());
  ok(ops.every(o => o.conversation === 'Test_Conv' && o.expect === nodeOf(o.anchor).f && !JSON.stringify(o).includes('Hello')), 'each op names its anchor and fingerprint, and holds no game text');
  const [after, opt, gate, hide, txt, txtIf, chg, go, scene] = all.map((_, i) => ops.find(o => o.id === `EditTest_Conv/${i + 1}`));
  ok(after.nodes.length === 1 && after.entry === after.nodes[0].Id && after.nodes[0].OutputPins[0].NextNodeIds[0] === '$next' && after.nodes[0].Speaker === hugo.id, 'insertAfter: the new line goes on to "$next"');
  const q = opt.nodes.find((n: any) => n.$option);
  ok(q && q.Speaker === '$player' && q.MenuText === 'Maybe.' && opt.nodes.find((n: any) => n.Id === opt.entry).$type === 'FlowCondition', 'addOption: the option is the story\'s player\'s, behind its rule');
  ok(JSON.stringify(gate.nodes[0].OutputPins) === JSON.stringify([{ NextNodeIds: ['$anchor'] }, { NextNodeIds: ['$next'] }]) && gate.nodes[0].Expression === 'TestMod.Met == true', 'gate: a line is skipped when the rule fails');
  ok(JSON.stringify(hide.nodes[0].OutputPins) === JSON.stringify([{ NextNodeIds: ['$anchor'] }, { NextNodeIds: [] }]) && hide.nodes[0].Expression === '!(TestMod.Count > 2)', 'hide: an option is dropped while the rule holds');
  ok(txt.text === 'Worse.' && !txt.nodes, 'replaceText: in place without a rule');
  ok(txtIf.nodes.some((n: any) => n.$copyOf === '$anchor' && n.Text === 'Bye for now.') && txtIf.nodes.find((n: any) => n.Id === txtIf.entry).OutputPins[1].NextNodeIds[0] === '$anchor', 'replaceText with a rule: a copy with the new text, the game\'s line otherwise');
  ok(chg.nodes[0].$type === 'FlowInstruction' && chg.nodes[0].Expression === 'TestMod.Count += 1;', 'addChanges: an instruction');
  ok(go.to.id === 'L4' && go.to.expect === nodeOf('L4').f && JSON.stringify(go.nodes[0].OutputPins) === JSON.stringify([{ NextNodeIds: ['$to'] }, { NextNodeIds: ['$next'] }]), 'redirect with a rule');
  const box = scene.nodes.find((n: any) => n.Id === scene.entry);
  ok(box.$type === 'FlowFragment' && scene.nodes.filter((n: any) => n.Parent === box.Id).some((n: any) => n.IsStartNode) && scene.nodes.some((n: any) => n.IsExitNode && n.Expression?.includes('End()')), 'addScene: a fragment with its own start, ending the conversation');

  // The engine (as the runtime): applied on the outline, for the preview and the "after your edits" script.
  const g = co.graphs['edit:EditTest_Conv'];
  ok(!!g && Object.keys(g.edited ?? {}).length > 8, 'the edited conversation is kept for the preview');
  ok(g.nodes[chg.entry].OutputPins[0].NextNodeIds.join() === `O1,K1,${opt.entry}` && g.nodes[q.Id].Position.y === 201, 'the option joins the menu (after the changes added to its line), below the others');
  const rows = scriptRows(g);
  ok(rows.some(r => r.kind === 'option' && r.text === 'Maybe.' && r.edit === 1) && rows.some(r => r.kind === 'line' && r.text === 'Added.'), 'the script after the edits shows the new lines, marked');
  const pv = new GamePreview(structuredClone(g), [...mod.variables, { name: 'TestMod.Met', type: 'Boolean', value: 'True', description: '' }], id => id);
  let st: any[] = [];
  for (let i = 0; i < 6 && !st.some(x => x.k === 'choices'); i++) st.push(...pv.advance());
  const menu: any = st.find(x => x.k === 'choices');
  ok(st.filter(x => x.k === 'line').map((x: any) => x.text).join('|') === 'Hello|Added.|Question?' && menu?.options.map((o: any) => o.menu).join('|') === 'Yes|Maybe.', 'the preview plays the edits by the game\'s rules: ' + JSON.stringify(st).slice(0, 200));
  ok(st.findIndex(x => x.k === 'set') > 0 && st.findIndex(x => x.k === 'set') < st.indexOf(menu), 'changes added to a line run with it, before its menu');
  st = pv.choose(menu.options[0].id);
  ok(st.filter(x => x.k === 'line').map((x: any) => x.text).join('|') === 'Yes|Good', 'a gated line shows while its rule holds');

  // An option added to the menus after two lines, whose steps share a section and go on at lines of the game.
  {
    const mo = at('menuoption', 'L2', { id: 'mo', then: 'end', also: [{ id: 'L3', expect: nodeOf('L3').f }],
      option: { id: 'w', menu: 'War.', text: '', cond: 'TestMod.Met == true', effects: '', once: false, body: [
        { t: 'if', id: 'wi', cond: 'TestMod.Count > 1', then: [{ t: 'line', id: 'w1', speaker: 'Hugo Toras', text: 'Many.' }, { t: 'goto', id: 'wg1', to: 'sec' }],
          else: [{ t: 'goto', id: 'wg2', to: 'sec' }] }] },
      sections: [{ id: 'sec', name: 'Together', body: [{ t: 'line', id: 'w2', speaker: 'Hugo Toras', text: 'So be it.' }, { t: 'goto', id: 'wg3', to: 'L5', expect: nodeOf('L5').f }] }] });
    const mc = compile(editMod([mo]), ix, dxf);
    ok(mc.errors.length === 0, 'an option added to the menu after a line compiles: ' + mc.errors.join(' / '));
    const op = mc.files._ConversationEdits.items[0];
    ok(op.op === 'addOption' && op.after === true && op.also[0].id === 'L3' && op.links.length === 1 && op.links[0].id === 'L5' && op.links[0].expect === nodeOf('L5').f, 'it names the menus and the game line it links to: ' + JSON.stringify({ after: op.after, also: op.also, links: op.links }));
    ok(op.nodes.filter((n: any) => n.Text === 'So be it.').length === 1, 'the shared section is written once in the edit');
    const g2 = mc.graphs['edit:EditTest_Conv'];
    ok(g2.nodes.L2.OutputPins[0].NextNodeIds.includes(op.entry) && g2.nodes.L3.OutputPins[0].NextNodeIds.includes(op.entry), 'both menus list the option');
    const so = op.nodes.find((n: any) => n.Text === 'So be it.');
    ok(so.OutputPins[0].NextNodeIds.join() === 'L5', 'the section goes on at the game line');
    const badLink = structuredClone(mo); badLink.sections[0].body[1] = { t: 'goto', id: 'wg3', to: 'L5', expect: 'deadbeef' } as any;
    ok(compile(editMod([badLink]), ix, dxf).errors.some(e => e.includes('line it links to')), 'a game line the game changed is an error');
  }

  // Edits that wait on the item's "only while" rule; lines before a condition; lines where a condition fails; a menu
  // of new options that also keeps a game option; a step that goes on at one of two game lines.
  {
    const K1 = (op: ConvEdit['op'], more: Partial<ConvEdit> = {}): ConvEdit => ({ ...newEdit(op, 'K1', nodeOf('K1').f, 'condition'), ...more });
    const only = 'TestMod.Met == true';
    const withOnly = (edits: ConvEdit[]) => { const m = editMod(edits); (m.items[0] as any).only = only; return m; };
    const es = [
      at('after', 'L1', { id: 'a', body: [{ t: 'line', id: 'b1', speaker: 'Hugo Toras', text: 'Added.' }] }),
      K1('before', { id: 'bf', body: [{ t: 'line', id: 'b2', speaker: 'Hugo Toras', text: 'Before the rule.' }] }),
      K1('after', { id: 'af', pin: 1, body: [{ t: 'line', id: 'b3', speaker: 'Hugo Toras', text: 'Where it fails.' }] }),
      at('only', 'L3', { id: 'g', rule: 'TestMod.Count > 1' }),
      at('hide', 'L4', { id: 'h', rule: '' }),
      at('after', 'L3', { id: 'm', body: [{ t: 'choice', id: 'c', options: [{ id: 'q', menu: 'New.', text: '', cond: '', effects: '', once: false, body: [] }], game: [{ id: 'L4', expect: nodeOf('L4').f }] }] }),
      at('after', 'L4', { id: 'go', body: [{ t: 'goto', id: 'gg', to: 'L5', expect: nodeOf('L5').f, more: [{ id: 'L3', expect: nodeOf('L3').f }] }] }),
    ];
    const oc = compile(withOnly(es), ix, dxf);
    ok(oc.errors.length === 0, 'edits behind an "only while" rule compile: ' + oc.errors.join(' / '));
    const [a, bf, af, g, h, m, go] = es.map((_, i) => oc.files._ConversationEdits.items.find((o: any) => o.id === `EditTest_Conv/${i + 1}`));
    const entry = (o: any) => o.nodes.find((n: any) => n.Id === o.entry);
    ok(entry(a).$type === 'FlowCondition' && entry(a).Expression === only && entry(a).OutputPins[1].NextNodeIds[0] === '$next', 'added lines wait on the rule; the game\'s own continuation plays otherwise');
    ok(bf.op === 'gate' && entry(bf).OutputPins[1].NextNodeIds[0] === '$anchor' && bf.nodes.find((n: any) => n.Text === 'Before the rule.').OutputPins[0].NextNodeIds[0] === '$anchor', 'lines before a condition: the game\'s links go to them, and they go on at the condition');
    ok(af.op === 'insertAfter' && af.pin === 1, 'lines where a condition fails go after its second pin');
    ok(entry(g).Expression === `!(${only}) || (TestMod.Count > 1)` && entry(h).Expression === `!(${only})`, 'a rule on a game line holds only while the item\'s rule holds');
    const menuStart = m.nodes.find((n: any) => n.$type === 'FlowHub' || (n.OutputPins[0].NextNodeIds.includes('L4') && n.$type !== 'FlowCondition'));
    ok(!!menuStart && JSON.stringify(m.links) === JSON.stringify([{ id: 'L4', expect: nodeOf('L4').f }]), 'a game line joins the new menu and is checked like the anchor: ' + JSON.stringify(m.links));
    ok(JSON.stringify(go.links.map((l: any) => l.id).sort()) === '["L3","L5"]' && go.nodes.some((n: any) => n.OutputPins.some((p: any) => p.NextNodeIds.join() === 'L5,L3')), 'a step goes on at two game lines');
    const bad = compile(withOnly([at('before', 'O1', { body: [{ t: 'line', id: 'x', speaker: 'Hugo Toras', text: 'x' }] })]), ix, dxf).errors;
    ok(bad.some(e => e.includes('not before an option')), 'lines can\'t be added before an option: ' + bad.join(' / '));
    const pv = new GamePreview(structuredClone(oc.graphs['edit:EditTest_Conv']), [...mod.variables, { name: 'TestMod.Met', type: 'Boolean', value: 'True', description: '' }], id => id);
    const st: any[] = [];
    for (let i = 0; i < 6 && !st.some(x => x.k === 'choices'); i++) st.push(...pv.advance());
    ok(st.filter(x => x.k === 'line').map((x: any) => x.text).join('|') === 'Hello|Added.|Question?' && st.some(x => x.k === 'choices'), 'the preview plays them in order: ' + JSON.stringify(st.filter(x => x.k === 'line').map((x: any) => x.text)));
    const off = new GamePreview(structuredClone(oc.graphs['edit:EditTest_Conv']), [...mod.variables, { name: 'TestMod.Met', type: 'Boolean', value: 'False', description: '' }], id => id);
    const so: any[] = [];
    for (let i = 0; i < 6 && !so.some(x => x.k === 'choices'); i++) so.push(...off.advance());
    ok(so.filter(x => x.k === 'line').map((x: any) => x.text).join('|') === 'Hello|Question?', 'while the rule fails, the game\'s conversation plays as written: ' + JSON.stringify(so.filter(x => x.k === 'line').map((x: any) => x.text)));
  }

  // Lines that continue at another line, behind the item's "only while" rule: while it fails, the game's own way on plays;
  // after the last line, the conversation then ends as it did. Older exports ("$next" for the picked line) stay as they were.
  {
    const lines = (g: any, met: boolean) => {
      const pv = new GamePreview(structuredClone(g), [...mod.variables, { name: 'TestMod.Met', type: 'Boolean', value: met ? 'True' : 'False', description: '' }], id => id);
      const st: any[] = [];
      for (let i = 0; i < 8 && !st.some(x => x.k === 'choices'); i++) st.push(...pv.advance());
      return st.filter(x => x.k === 'line').map((x: any) => x.text).join('|');
    };
    const run = (anchor: string, target: string, more: Partial<ConvEdit> = {}, only = 'TestMod.Met == true') => {
      const m = editMod([at('after', anchor, { id: 'gt', then: 'goto', target, targetExpect: nodeOf(target).f, body: [{ t: 'line', id: 'b1', speaker: 'Hugo Toras', text: 'Added.' }], ...more })]);
      (m.items[0] as any).only = only;
      const c = compile(m, ix, dxf);
      return { c, op: c.files._ConversationEdits.items[0], g: c.graphs['edit:EditTest_Conv'] };
    };
    const a = run('L1', 'L4');
    ok(a.c.errors.length === 0 && a.op.to.id === 'L4' && a.op.nodes.find((n: any) => n.Text === 'Added.').OutputPins[0].NextNodeIds.join() === '$to' && a.op.nodes.find((n: any) => n.Id === a.op.entry).OutputPins[1].NextNodeIds.join() === '$next', 'the lines end on "$to", the rule\'s other way is "$next": ' + JSON.stringify(a.op.nodes.map((n: any) => n.OutputPins)));
    ok(lines(a.g, true) === 'Hello|Added.|Bad|Bye' && lines(a.g, false) === 'Hello|Question?', `they continue at the line only while the rule holds: ${lines(a.g, true)} / ${lines(a.g, false)}`);
    const last = run('L4', 'L5', {}), end = run('L5', 'L4');
    ok(last.c.errors.length === 0 && end.c.errors.length === 0 && end.g.nodes[end.op.nodes.find((n: any) => n.Text === 'Added.').Id].OutputPins[0].NextNodeIds.join() === 'L4' && !end.g.nodes[end.op.nodes.find((n: any) => n.Text === 'Added.').Id].IsExitNode
      && end.g.nodes[end.op.entry].IsExitNode && !end.g.nodes[end.op.entry].OutputPins[1].NextNodeIds.length, 'after the last line they continue at the picked line, and while the rule fails the conversation ends there');
    const sc = run('L1', 'L4', { op: 'scene' });
    ok(sc.c.errors.length === 0 && sc.op.nodes.find((n: any) => n.$type === 'FlowFragment').OutputPins[0].NextNodeIds.join() === '$to' && lines(sc.g, false) === 'Hello|Question?', 'a scene that continues at another line too: ' + lines(sc.g, false));
    const un = run('L1', 'L4', { body: [{ t: 'line', id: 'b1', speaker: 'Hugo Toras', text: 'Added.' }, { t: 'end', id: 'e1' } as any] });
    ok(un.c.errors.length === 0 && !un.op.to && lines(un.g, false) === 'Hello|Question?', 'a picked line no step goes on to is left out: ' + lines(un.g, false) + un.c.errors.join(' / '));
    const kit = (more: Partial<ConvEdit>, only?: string) => run('L1', 'L4', more, only).c.manifest.requiresKit;
    ok(kit({}) === '0.6.3' && kit({ op: 'scene' }) === '0.6.3' && kit({ op: 'scene', then: 'on', target: '' } as any) === '0.6.3', `with a rule, lines that go on elsewhere and scenes need Story Kit 0.6.3 (older ones refuse or misread them): ${kit({})}, ${kit({ op: 'scene' })}, ${kit({ op: 'scene', then: 'on', target: '' } as any)}`);
    ok(kit({}, '') === FIRST_KIT && kit({ op: 'scene' }, '') === FIRST_KIT && kit({ then: 'on', target: '' } as any) === FIRST_KIT, `without a rule, or going on where the line went, any kit does: ${kit({}, '')}, ${kit({ op: 'scene' }, '')}, ${kit({ then: 'on', target: '' } as any)}`);
    const sp0 = { player: P, check: () => null };
    const oldOp = (anchor: string) => ({ id: 'x', op: 'insertAfter' as const, conversation: 'Test_Conv', anchor, expect: nodeOf(anchor).f, to: { id: 'L4', expect: nodeOf('L4').f }, entry: 'N',
      nodes: [{ $type: 'FlowDialogueFragment', Id: 'N', Speaker: H, Text: 'x', OutputPins: [{ NextNodeIds: ['$next'] }] }] });
    const g1 = dxGraph(dxf, dxf.conversations[0]), g2 = dxGraph(dxf, dxf.conversations[0]);
    ok(applyEdits(g1, [oldOp('L1')], sp0)[0].applied && applyEdits(g2, [oldOp('L5')], sp0)[0].applied && [g1, g2].every(g => g.nodes.N.OutputPins[0].NextNodeIds.join() === 'L4' && !g.nodes.N.IsExitNode), 'an older export still continues at the picked line, after the last line too');
  }

  // Lines, changes and options put at a line play whatever order the edits of the line were made in: "Take it out" (or
  // "show only if", or new words with a rule) made first doesn't pass by what a later edit adds there.
  {
    const added = (op: 'after' | 'before' | 'scene', text: string, more: Partial<ConvEdit> = {}) => at(op, 'L3', { id: op, body: [{ t: 'line', id: 'b-' + op, speaker: 'Hugo Toras', text }], ...more });
    const played = (es: ConvEdit[], set: Record<string, any> = {}) => {
      const c = compile(editMod(es), ix, dxf);
      const pv = new GamePreview(structuredClone(c.graphs['edit:EditTest_Conv']), mod.variables, id => id, set);
      const st: any[] = [];
      for (let i = 0; i < 12; i++) { const got = pv.advance(); st.push(...got); const c = got.find((x: any) => x.k === 'choices') as any; if (c) st.push(...pv.choose(c.options[0].id)); }
      return { c, said: st.filter(x => x.k === 'line').map((x: any) => x.text), order: c.files._ConversationEdits.items.map((o: any) => Number(o.id.split('/')[1])) };
    };
    const hide = at('hide', 'L3', { id: 'h' });
    for (const [name, extra] of [['after', added('after', 'Extra.')], ['before', added('before', 'Extra.')], ['scene', added('scene', 'Extra.')]] as const) {
      const one = played([hide, extra]), two = played([extra, hide]);
      const old = nodeOf('L3').t!;
      ok(one.c.errors.length === 0 && one.said.includes('Extra.') && !one.said.includes(old), `lines added ${name} a line taken out play: ` + JSON.stringify(one.said) + one.c.errors.join(' / '));
      ok(JSON.stringify(one.said) === JSON.stringify(two.said) && one.order.join() === '2,1' && two.order.join() === '1,2', `${name}: the same whichever edit was made first`);
    }
    // The same with the two edits in two items: the added lines' edit goes out first.
    for (const extra of [added('after', 'Extra.'), added('before', 'Extra.')]) {
      const m = editMod([hide]), first = m.items.find(i => i.type === 'convedit')!;
      m.items.push({ ...structuredClone(first), id: 'second', key: first.key + '_2', edits: [extra] });
      const c2 = compile(m, ix, dxf), ids = c2.files._ConversationEdits.items.map((o: any) => o.id);
      ok(c2.errors.length === 0 && ids.join() === `${first.key}_2/1,${first.key}/1`, `lines added ${extra.op} a line another item takes out go out first: ` + ids.join() + c2.errors.join(' / '));
    }
    // A moved line (Story Kit 0.7.0) takes what is added at it along, whichever edit was made first; with "only while",
    // it is at its new place while the rule holds and at its own while it doesn't.
    const mv = at('move', 'L3', { id: 'mv', target: 'L1', targetExpect: nodeOf('L1').f });
    for (const es of [[added('after', 'Extra.'), mv], [mv, added('after', 'Extra.')]]) {
      const m = played(es);
      ok(m.c.errors.length === 0 && m.said.join('|') === 'Hello|Good|Extra.|Question?|Yes|Bye', 'a line moved up plays there, with the line added after it: ' + m.said.join('|') + m.c.errors.join(' / '));
    }
    for (const [met, want] of [[true, 'Hello|Good|Question?|Yes|Bye'], [false, 'Hello|Question?|Yes|Good|Bye']] as const) {
      const m = editMod([mv]); (m.items.find(i => i.type === 'convedit') as any).only = 'TestMod.Met == true';
      const c3 = compile(m, ix, dxf), pv = new GamePreview(structuredClone(c3.graphs['edit:EditTest_Conv']), mod.variables, id => id, { 'TestMod.Met': met });
      const st: any[] = []; for (let i = 0; i < 12; i++) { const got = pv.advance(); st.push(...got); const q = got.find((x: any) => x.k === 'choices') as any; if (q) st.push(...pv.choose(q.options[0].id)); }
      const said = st.filter(x => x.k === 'line').map((x: any) => x.text).join('|');
      ok(c3.errors.length === 0 && said === want, `moved only while a rule holds (${met}): ${said} ${c3.errors.join(' / ')}`);
    }
    ok(compile(editMod([mv]), ix, dxf).manifest.requiresKit === '0.7.0', 'a mod that moves a line needs Story Kit 0.7.0');
    ok(compile(editMod([at('move', 'L3', { id: 'mv' })]), ix, dxf).errors.some(e => e.includes('no place is picked')), 'a move with no place is reported');
    const words = at('text', 'L3', { id: 'w', text: 'New words.', rule: 'TestMod.Met == true' });
    const w = played([words, added('after', 'Extra.')], { 'TestMod.Met': true });
    ok(w.said.join('|').includes('New words.|Extra.'), 'lines added after new words with a rule play after them: ' + JSON.stringify(w.said));
    const o3 = played([at('only', 'L3', { id: 'o', rule: 'TestMod.Met == true' }), words, added('after', 'Extra.'), at('changes', 'L2', { id: 'c', code: 'TestMod.Count += 1;' })]).order.join();
    ok(o3 === '3,1,2,4', 'the edits that take a line’s place keep their own order: ' + o3);
    ok(played([hide, words, at('after', 'L1', { id: 'x', body: [{ t: 'line', id: 'bx', speaker: 'Hugo Toras', text: 'X' }] })]).order.join() === '1,2,3', 'and nothing moves without an edit that needs it');
    // Each row says which edits made it: the reworded line its own first, not the last edit attached to it.
    const both = compile(editMod([at('text', 'L3', { id: 'w', text: 'New words.' }), added('after', 'Extra.')]), ix, dxf);
    const rows = scriptRows(both.graphs['edit:EditTest_Conv']);
    ok(rows.find(r => r.text === 'New words.')?.edits?.join() === '0,1' && rows.find(r => r.text === 'New words.')?.edit === 0 && rows.find(r => r.text === 'Extra.')?.edits?.join() === '1', 'a line two edits change names both, its words’ first: ' + JSON.stringify(rows.map(r => [r.text, r.edits])));
    const swapped = compile(editMod([added('after', 'Extra.'), at('text', 'L3', { id: 'w', text: 'New words.' })]), ix, dxf);
    ok(scriptRows(swapped.graphs['edit:EditTest_Conv']).find(r => r.text === 'New words.')?.edit === 1, 'also when the words were changed later');
  }

  // Lines added before a line play on every way into it, also from a later edit that goes on at that line (The Zille
  // War 2.0.1: Hugo's line went on at a condition whose added lines came first, and the conversation ended).
  {
    const es = [
      at('before', 'L3', { id: 'bf', body: [{ t: 'line', id: 'b1', speaker: 'Hugo Toras', text: 'First.' }] }),
      at('after', 'L1', { id: 'sk', body: [{ t: 'line', id: 'b2', speaker: 'Hugo Toras', text: 'Skip.' }, { t: 'goto', id: 'g', to: 'L3', expect: nodeOf('L3').f }] }),
    ];
    const bc = compile(editMod(es), ix, dxf);
    const bo = bc.files._ConversationEdits.items;
    ok(bc.errors.length === 0 && bo.map((o: any) => `${o.op}:${o.id.split('/')[1]}`).join() === 'insertAfter:2,gate:1', 'a "before" edit is applied after the edit that goes on at its line: ' + bo.map((o: any) => o.op + ':' + o.id).join() + bc.errors.join(' / '));
    const pv = new GamePreview(structuredClone(bc.graphs['edit:EditTest_Conv']), mod.variables, id => id);
    const st: any[] = [];
    for (let i = 0; i < 8; i++) st.push(...pv.advance());
    ok(st.filter(x => x.k === 'line').map((x: any) => x.text).join('|') === 'Hello|Skip.|First.|Good|Bye', 'the added lines play on that way too: ' + JSON.stringify(st.filter(x => x.k === 'line').map((x: any) => x.text)));
    const g = bc.graphs['edit:EditTest_Conv'];
    ok([0, 1].every(i => Object.values(g.edited ?? {}).some(l => l.includes(i))), 'the edited nodes still name their own edits');
    // An edit that also takes the line's links, between the two: their order decides, so it stays, and the writer is told.
    const blocked = compile(editMod([es[0], at('only', 'L3', { id: 'on', rule: 'TestMod.Met == true' }), es[1]]), ix, dxf);
    ok(blocked.files._ConversationEdits.items.map((o: any) => o.op).join() === 'gate,gate,insertAfter' && blocked.warnings.some(w => w.includes('edit 2 of the same line comes between')),
      'with another edit of the line between, the order stays and a warning says so: ' + blocked.warnings.join(' / '));
    // No edit goes on at the line: the order is the edits'.
    ok(compile(editMod([es[0], at('after', 'L1', { id: 'a2', body: [{ t: 'line', id: 'b3', speaker: 'Hugo Toras', text: 'Plain.' }] })]), ix, dxf).files._ConversationEdits.items.map((o: any) => o.op).join() === 'gate,insertAfter', 'otherwise the edits keep their order');
  }

  // A line the game changed since the edit was written, a line it no longer has, and a player of another story.
  const stale = editMod([at('text', 'L4', { text: 'x', expect: 'deadbeef' }), at('changes', 'L2', { code: 'TestMod.Count += 1;', anchor: 'NOPE' })]);
  const sp = compile(stale, ix, dxf).errors;
  ok(sp.some(e => e.includes('Edit 1') && e.includes('the game changed the line')) && sp.some(e => e.includes('Edit 2') && e.includes('not in the game any more')), 'a changed or missing line is an error: ' + sp.join(' / '));
  const otherPlayer = playerOf(ix, 'StoryPack_Main')!;
  const r2 = applyEdits(dxGraph(dxf, dxf.conversations[0]), [{ id: 'x', op: 'addOption', conversation: 'Test_Conv', anchor: 'O1', expect: nodeOf('O1').f, entry: 'N', nodes: [{ $type: 'FlowDialogueFragment', $option: true, Id: 'N', Speaker: otherPlayer.id, Text: 'x', OutputPins: [{ NextNodeIds: ['$next'] }] }] }],
    { player: P, check: id => id === otherPlayer.id ? 'is spoken by the player of another story' : null });
  ok(!r2[0].applied && r2[0].reason.includes('player of another story'), 'an option spoken by another story\'s player is refused');
  {
    // An answer two lines lead to (one menu on each path) gets the new option in both menus, as the runtime does.
    const shared: DxFile = structuredClone(dxf);
    shared.dialogues[0].nodes.push(ln('L6', H, 'Again?', [['O2', 'O1']], { st: 1 }));
    const optOp = (anchor: string, more: any = {}) => ({ id: 'x', op: 'addOption' as const, conversation: 'Test_Conv', anchor, expect: nodeOf(anchor)?.f ?? shared.dialogues[0].nodes.find(n => n.id === anchor)!.f, entry: 'N', ...more,
      nodes: [{ $type: 'FlowDialogueFragment', $option: true, Id: 'N', Speaker: '$player', Text: 'Maybe', OutputPins: [{ NextNodeIds: [more.after ? 'L5' : '$next'] }] }] });
    const sp = { player: P, check: () => null };
    const g = dxGraph(shared, shared.conversations[0]);
    ok(menusOf(g, 'O1').map(m => m.id).join() === 'L2,L6' && menusOf(g, 'O2').map(m => m.id).join() === 'L2,L6', 'menusOf finds both menus, through a condition too');
    const [r] = applyEdits(g, [optOp('O1')], sp);
    ok(r.applied && g.nodes.L2.OutputPins[0].NextNodeIds.join() === 'O1,K1,N' && g.nodes.L6.OutputPins[0].NextNodeIds.join() === 'O2,O1,N' && r.menus?.join() === 'L2,L6',
      'an option added beside a shared answer joins both menus: ' + JSON.stringify(r));
    ok(g.nodes.N.Position?.y === 201 && g.nodes.N.OutputPins[0].NextNodeIds.join() === 'L3', 'it goes last in both, and on as the answer does');
    const rows = scriptRows(g);
    ok(rows.some(x => x.id === 'N') && rows.some(x => x.kind === 'goto' && x.target === 'N'), 'the script after the edits shows it in one menu and points to it from the other: ' + JSON.stringify(rows.filter(x => x.id === 'N' || x.target === 'N').map(x => [x.kind, x.depth])));
    const g2 = dxGraph(shared, shared.conversations[0]);
    const [bad] = applyEdits(g2, [optOp('O1', { to: { id: 'L5', expect: 'deadbeef' } })], sp);
    ok(!bad.applied && !bad.menus && g2.nodes.L2.OutputPins[0].NextNodeIds.join() === 'O1,K1' && g2.nodes.L6.OutputPins[0].NextNodeIds.join() === 'O2,O1', 'all or nothing: a failed one changes neither menu');
    const g3 = dxGraph(shared, shared.conversations[0]);
    const [aft] = applyEdits(g3, [optOp('L6', { after: true, expect: shared.dialogues[0].nodes.find(n => n.id === 'L6')!.f, also: [{ id: 'L2', expect: nodeOf('L2').f }] })], sp);
    ok(aft.applied && aft.menus?.join() === 'L6,L2' && g3.nodes.L2.OutputPins[0].NextNodeIds.join() === 'O1,K1,N', '“Add an option to the menu after this” with “also” still joins the menus it names');    // Story Kit 0.1.0 adds such an option to the first menu only: a mod with one needs 0.2.0.
    const optEdit = (anchor: string) => at('option', anchor, { id: 'm', option: { id: 'q', menu: 'Maybe.', text: '', cond: '', effects: '', once: false, body: [] } });
    const two = compile(editMod([optEdit('O1')]), ix, shared);
    ok(two.errors.length === 0 && two.manifest.requiresKit === '0.2.0' && two.requires?.because.some(b => b.includes('more than one menu')), 'an option added beside an answer in two menus needs Story Kit 0.2.0: ' + two.manifest.requiresKit + ' ' + two.errors.join(' / '));
    ok(compile(editMod([optEdit('O1')]), ix, dxf).manifest.requiresKit === FIRST_KIT, 'beside an answer in one menu, the first kit does');
    ok(compile(editMod([optEdit('O1')]), ix, null).manifest.requiresKit === '0.2.0', 'without the dialogue index, any option added beside an answer counts as needing 0.2.0');
    const after = compile(editMod([{ ...at('menuoption', 'L2'), id: 'm2', option: { id: 'q2', menu: 'Later.', text: '', cond: '', effects: '', once: false, body: [] } }]), ix, null);
    ok(after.manifest.requiresKit === FIRST_KIT, 'an option added to the menu after a line (“after”) needs nothing newer: ' + after.manifest.requiresKit);
  }
  ok(compile(editMod(all), ix, null).warnings.some(w => w.includes('Connect the dialogue index')), 'without the dialogue index, edits compile and say they can\'t be checked');

  // Story Kit 0.3.0: every flow node of the game's conversation is an anchor; its own changes, rules, jumps and links
  // change in place (setCode, relink); the prologue is a conversation of its own.
  {
    const flow: DxFile = structuredClone(dxf);
    const nd = flow.dialogues[0].nodes;
    const x = (id: string) => nd.find(n => n.id === id)!;
    x('L3').o = [['D1']]; x('L4').o = [['H1']];
    nd.push({ id: 'D1', k: 'do', x: 'TestMod.Count += 1;', o: [['L5']], f: fpNode('FlowInstruction', '', '', '', 'TestMod.Count += 1;') },
      { id: 'H1', k: 'hub', o: [['L5', 'L3']], f: fpNode('FlowHub', '', '', '', '') },
      { id: 'J1', k: 'jump', j: 'L4', o: [[]], f: fpNode('FlowJump', '', '', '', '') },
      { id: 'B1', k: 'box', n: 'Part', o: [['L5']], f: fpNode('FlowFragment', '', '', '', '') });
    flow.conversations.push({ name: '$prologue:StoryPack_Rizia', kind: 'prologue', title: 'Prologue', subtitle: '', token: '', dialogue: 'X/Test', root: 'R' });
    const fn = (id: string) => nd.find(n => n.id === id)!;
    const on = (op: ConvEdit['op'], id: string, more: Partial<ConvEdit> = {}): ConvEdit => ({ ...newEdit(op, id, fn(id).f, kindOfNode(fn(id))), ...more });
    ok(['D1', 'K1', 'H1', 'J1', 'B1', 'L1', 'O1'].map(id => kindOfNode(fn(id))).join() === 'step,condition,hub,jump,box,line,option', 'every kind of node is an anchor of its own kind');
    ok(actionsFor('step').includes('code') && actionsFor('condition').includes('either') && actionsFor('jump').join() === 'retarget,before'
      && !actionsFor('hub', false, 1).includes('unlink') && actionsFor('hub', false, 2).includes('unlink') && actionsFor('box').includes('hide'), 'the actions offered fit each kind');
    const flowMod = (edits: ConvEdit[], conv = 'Test_Conv', onlyRule = '') => { const m = editMod(edits); (m.items[0] as any).conversation = conv; (m.items[0] as any).only = onlyRule; return m; };
    const es = [
      on('code', 'D1', { code: 'TestMod.Count += 5;' }),
      on('alsodo', 'D1', { code: 'TestMod.Met = true;' }),
      on('code', 'K1', { rule: 'TestMod.Count > 3' }),
      on('alsoif', 'K1', { rule: 'TestMod.Met == true' }),
      on('either', 'K1', { rule: 'TestMod.Count > 9' }),
      on('retarget', 'J1', { from: 'L4', target: 'L1', targetExpect: fn('L1').f }),
      on('retarget', 'H1', { from: 'L5', target: 'L2', targetExpect: fn('L2').f }),
      on('link', 'H1', { target: 'L1', targetExpect: fn('L1').f }),
      on('unlink', 'H1', { from: 'L3' }),
      on('hide', 'B1', { rule: 'TestMod.Met == true' }),
      on('before', 'H1', { body: [{ t: 'line', id: 'hb', speaker: 'Hugo Toras', text: 'Before the hub.' }] }),
    ];
    const fc = compile(flowMod(es), ix, flow);
    ok(fc.errors.length === 0, 'edits of instructions, conditions, jumps, hubs and parts compile: ' + fc.errors.join(' / '));
    const fo = fc.files._ConversationEdits.items;
    ok(fo.map((o: any) => `${o.op}${o.mode ? ':' + o.mode : ''}`).join() === 'setCode:set,setCode:append,setCode:set,setCode:and,setCode:or,relink,relink,relink,relink,hide,gate', 'ops: ' + fo.map((o: any) => o.op + ':' + (o.mode ?? '')).join());
    ok(fo[5].from === 'L4' && fo[5].to.id === 'L1' && fo[8].from === 'L3' && !fo[8].to && fo[7].to.id === 'L1' && !fo[7].from, 'relinks name the link they change and where it goes');
    ok(fo.every((o: any) => !o.nodes || o.op === 'hide' || o.op === 'gate') && !JSON.stringify(fo).includes('Count += 1'), 'in-place edits add no nodes and copy none of the game\'s code');
    ok(fc.manifest.requiresKit === '0.3.0' && fc.requires?.because.some(b => b.includes('changes, rules, jumps and links')), 'they need Story Kit 0.3.0: ' + fc.manifest.requiresKit);
    const fg = fc.graphs['edit:EditTest_Conv'];
    ok(fg.nodes.D1.Expression === 'TestMod.Count += 5;\nTestMod.Met = true;', 'the instruction after the edits: ' + JSON.stringify(fg.nodes.D1.Expression));
    ok(fg.nodes.K1.Expression === '((TestMod.Count > 3) && (TestMod.Met == true)) || (TestMod.Count > 9)', 'the condition after the edits: ' + fg.nodes.K1.Expression);
    ok(fg.nodes.J1.Target === 'L1' && fg.nodes.H1.OutputPins[0].NextNodeIds.join() === 'L2,L1', 'the jump and the hub lead elsewhere: ' + fg.nodes.H1.OutputPins[0].NextNodeIds.join());
    const hubRows = scriptRows(dxGraph(flow, flow.conversations[0]), 4000, true);
    ok(hubRows.some(r => r.kind === 'hub' && r.id === 'H1' && r.ways === 2) && !scriptRows(dxGraph(flow, flow.conversations[0])).some(r => r.kind === 'hub'), 'the script lists hubs only when asked (the edit view does)');
    // Mistakes the editor reports as the runtime would.
    const bad = compile(flowMod([on('unlink', 'D1', { from: 'L5' }), on('code', 'K1', { rule: '' }), on('alsodo', 'K1', { code: 'x = 1;' }), on('text', 'H1', { text: 'x' }), on('after', 'J1', { body: [{ t: 'line', id: 'j', speaker: 'Hugo Toras', text: 'x' }] })]), ix, flow).errors;
    ok(bad.some(e => e.startsWith('Edit 1') && e.includes('nowhere to go')) && bad.some(e => e.startsWith('Edit 2') && e.includes('no rule')) && bad.some(e => e.startsWith('Edit 3') && e.includes('a condition gets a rule'))
      && bad.some(e => e.startsWith('Edit 4') && e.includes('only be attached to a line')) && bad.some(e => e.startsWith('Edit 5') && e.includes('nothing follows a jump')), 'mistakes are reported: ' + bad.join(' / '));
    const stale = compile(flowMod([on('retarget', 'J1', { from: 'L3', target: 'L1', targetExpect: fn('L1').f })]), ix, flow).errors;
    ok(stale.some(e => e.includes('no longer goes to L3')), 'a jump that goes elsewhere now: ' + stale.join(' / '));
    // "Only while": the change and the game's own code side by side behind the rule, never a copy of the game's code.
    const oc = compile(flowMod([on('remove', 'D1'), on('remove', 'K1', { pin: 1 }), on('retarget', 'J1', { from: 'L4', target: 'L1', targetExpect: fn('L1').f })], 'Test_Conv', 'TestMod.Met == true'), ix, flow);
    const [rmD, rmK] = oc.files._ConversationEdits.items;
    ok(rmD.op === 'setCode' && rmD.expression === '' && rmD.only === 'TestMod.Met == true' && rmK.expression === 'false' && rmK.only === 'TestMod.Met == true', 'removed only while a rule holds');
    ok(oc.graphs['edit:EditTest_Conv'].nodes.D1.Expression === 'if TestMod.Met == true then\n  \nelse\n  TestMod.Count += 1;\nend', 'the instruction keeps the game\'s changes while the rule fails: ' + JSON.stringify(oc.graphs['edit:EditTest_Conv'].nodes.D1.Expression));
    // A relink waits on the rule through a new condition that takes the link's place (Story Kit 0.3.0).
    const jo = oc.files._ConversationEdits.items[2], og = oc.graphs['edit:EditTest_Conv'];
    ok(oc.errors.length === 0 && jo.op === 'relink' && jo.only === 'TestMod.Met == true' && /^0x/.test(jo.entry), 'a jump retargeted only while the rule holds: ' + oc.errors.join(' / '));
    ok(og.nodes.J1.Target === jo.entry && og.nodes[jo.entry].Expression === 'TestMod.Met == true' && og.nodes[jo.entry].OutputPins.map(p => p.NextNodeIds.join()).join('|') === 'L1|L4',
      'the jump goes to the condition: L1 while the rule holds, L4 as before otherwise');
    const lo = compile(flowMod([on('unlink', 'L2', { from: 'O1' }), on('link', 'H1', { target: 'L1', targetExpect: fn('L1').f }), on('link', 'L1', { target: 'O2', targetExpect: fn('O2').f })], 'Test_Conv', 'TestMod.Met == true'), ix, flow);
    const lg = lo.graphs['edit:EditTest_Conv'], [u0, , l2] = lo.files._ConversationEdits.items;
    ok(lg.nodes.L2.OutputPins[0].NextNodeIds.join() === `${u0.entry},K1` && lg.nodes[u0.entry].OutputPins.map(p => p.NextNodeIds.join()).join('|') === '|O1', 'an answer taken out of its menu only while the rule holds');
    ok(lo.errors.some(e => e.startsWith('Edit 2') && e.includes('answer in a menu')) && !lo.errors.some(e => e.startsWith('Edit 3')) && lg.nodes[l2.entry]?.OutputPins[0].NextNodeIds.join() === 'O2',
      'a way on added only while a rule holds must be an answer: ' + lo.errors.join(' / '));
    ok(combineCode(true, 'and', 'A', 'B', 'M') === '(A) && (!(M) || (B))' && combineCode(true, 'or', 'A', 'B', 'M') === '(A) || ((M) && (B))' && combineCode(false, 'append', 'x;', 'y;', 'M') === 'x;\nif M then\n  y;\nend', 'combineCode writes what the runtime writes');
    // The prologue: an edit of "$prologue:<pack>" needs 0.3.0; its slide pictures are offered.
    const pc = compile(flowMod([on('text', 'L1', { text: 'A new first line.' })], '$prologue:StoryPack_Rizia'), ix, flow);
    ok(pc.errors.length === 0 && pc.files._ConversationEdits.items[0].conversation === '$prologue:StoryPack_Rizia' && pc.manifest.requiresKit === '0.3.0', 'a prologue edit compiles and needs Story Kit 0.3.0: ' + pc.errors.join(' / ') + ' ' + pc.manifest.requiresKit);
    const pics: DxFile = structuredClone(flow);
    pics.dialogues[0].nodes.push({ id: 'P1', k: 'do', x: 'PrologueImage("Prologue/pe_city");\nAdvanceTimeline();', o: [[]], f: '' }, { id: 'P2', k: 'do', x: 'PrologueImage("");', o: [[]], f: '' });
    ok(gamePictures([pics, null]).join() === 'Prologue/pe_city', 'the game\'s slide pictures, from the prologues and epilogues');

    // A line's stage directions (dialogue format 11): in its fingerprint; set, added to, a call taken out.
    const SD = 'AddConversant("Lucian Galade"); PlayMusic("S_Choices", "S_Choices_Loop")';
    ok(fpNode('FlowDialogueFragment', '0xC4', 'Good', '', '', 'AddConversant("Monica"); PlayMusic("S_A", "S_A_Loop")') === 'b7e57fc8'
      && fpNode('FlowDialogueFragment', '0xC4', 'Hello', '', '', ' ') === '23446242', 'stage directions in the fingerprint, as the runtime and tools/dialogue-index.py write it; none: as before');
    ok(stageCalls('A("x; y");B() ;; C()').length === 3 && sameCall('A( "a b" )', 'A("a b")') && !sameCall('A("a b")', 'A("ab")'), 'calls split at ; outside quotes');
    const st: DxFile = structuredClone(flow);
    const L3 = st.dialogues[0].nodes.find(n => n.id === 'L3')!;
    L3.sd = SD; L3.f = dxFp(L3);
    const old = fpNode('FlowDialogueFragment', L3.s, L3.t, '', '');
    ok(L3.f !== old && dxFits(L3, old) && dxFits(L3, L3.f), 'an edit written against an older index still fits the line');
    const sOn = (op: ConvEdit['op'], more: Partial<ConvEdit> = {}): ConvEdit => ({ ...newEdit(op, 'L3', dxFp(L3), 'line'), ...more });
    ok(actionsFor('line', false, 1, true).includes('unstage') && !actionsFor('line').includes('unstage') && actionsFor('option').includes('alsostage') && !actionsFor('step').includes('stage'), 'stage direction edits are offered on lines and options');
    const sc = compile(flowMod([sOn('unstage', { from: 'AddConversant("Lucian Galade")' }), sOn('alsostage', { code: 'UnlockAchievement("X");' })]), ix, st);
    const [s1, s2] = sc.files._ConversationEdits.items;
    ok(sc.errors.length === 0 && s1.op === 'setCode' && s1.field === 'StageDirections' && s1.mode === 'remove' && s1.expression === 'AddConversant("Lucian Galade")' && s2.mode === 'append' && s2.expression === 'UnlockAchievement("X")',
      'ops: ' + sc.errors.join(' / ') + JSON.stringify([s1, s2]));
    ok(sc.graphs['edit:EditTest_Conv'].nodes.L3.StageDirections === 'PlayMusic("S_Choices", "S_Choices_Loop"); UnlockAchievement("X")' && s1.expect === L3.f, 'the line after the edits: ' + sc.graphs['edit:EditTest_Conv'].nodes.L3.StageDirections);
    ok(sc.manifest.requiresKit === '0.3.0' && sc.requires?.because.some(b => b.includes('stage directions')), 'they need Story Kit 0.3.0');
    const sbad = compile(flowMod([sOn('unstage', { from: 'AddConversant("Monica")' }), sOn('stage', { code: 'TestMod.Count = 1;' }), sOn('alsostage', { code: '' }), { ...sOn('stage', { code: '' }), expect: old }]), ix, st).errors;
    ok(sbad.some(e => e.startsWith('Edit 1') && e.includes('no longer have')) && sbad.some(e => e.startsWith('Edit 2') && e.includes('isn’t a call')) && sbad.some(e => e.startsWith('Edit 3') && e.includes('adds no'))
      && sbad.some(e => e.startsWith('Edit 4') && e.includes('older dialogue index')), 'mistakes: ' + sbad.join(' / '));
    const so = compile(flowMod([sOn('unstage', { from: 'AddConversant("Lucian Galade")' })], 'Test_Conv', 'TestMod.Met == true'), ix, st);
    const soOp = so.files._ConversationEdits.items[0];
    ok(so.errors.length === 0 && soOp.op === 'replaceText' && soOp.nodes.some((n: any) => n.$copyOf === '$anchor' && n.StageDirections === 'PlayMusic("S_Choices", "S_Choices_Loop")'), 'only while a rule holds: a copy of the line with the new stage directions: ' + so.errors.join(' / '));
  }

  // Game text edits: "$patch" + "$expect"; with a rule, a placeholder, a conditional instruction and "$valueFrom".
  const te = (more: any) => ({ id: 'te', type: 'textedit', key: 'EditTest_News', autoKey: false, title: 'News', target: 'NewsData/News_A', field: 'NewsProperties.Description',
    mode: 'replace', when: 'always', rule: '', text: 'New text', expects: { 'NewsProperties.Description': fpText('Old text') }, ...more });
  const t1 = compile(editMod([], [te({})]), ix, dxf);
  ok(JSON.stringify(t1.files.NewsData.items[0]) === JSON.stringify({ NameInDatabase: 'News_A', $patch: true, $expect: { 'NewsProperties.Description': fpText('Old text') }, NewsProperties: { Description: 'New text' } }), 'text edit: a patch with the fingerprint of the game\'s text');
  const t2 = compile(editMod([], [te({ mode: 'append', when: 'rule', rule: 'TestMod.Met == true' })]), ix, dxf);
  const ci = t2.files.ConditionalInstructionData.items[0].ConditionalInstructionProperties;
  ok(t2.errors.length === 0 && t2.files.NewsData.items[0].$appendText['NewsProperties.Description'] === '{EditMod.Text_News}'.replace('EditMod', 'EditTest') && ci.IsOneTime === false && ci.ConditionalInstructions.length === 2, 'text edit while a rule holds: a placeholder and a repeating instruction: ' + t2.errors.join(' / '));
  const t3 = compile(editMod([], [te({ when: 'rule', rule: 'TestMod.Met == true' })]), ix, dxf);
  const vf = t3.files._Variables.items.filter((v: any) => v.$valueFrom);
  ok(vf.length === 2 && vf.every((v: any) => v.$valueFrom.file === 'NewsData' && v.$valueFrom.expect === fpText('Old text') && v.value === ''), 'a replaced text\'s variables start from the game\'s text, never copied');
  ok(compile(editMod([], [te({ expects: { 'NewsProperties.Description': 'deadbeef' } })]), ix, dxf).errors.some(e => e.includes('The game changed this text')), 'a text the game changed is an error');
  {
    // What an option of a decision says: a part like the others, set through the list, its own fingerprint expected.
    const od: DxFile = structuredClone(dxf);
    const fields = { 'DecisionProperties.Title': 'The bridge', 'DecisionProperties.Options': [{ Text: 'Build it', Condition: '', Instruction: '' }, { Text: 'Wait', Condition: '', Instruction: '' }] };
    od.entities.push({ file: 'DecisionData', id: '0xD9', name: 'Decision_Bridge', fields } as any);
    const at = 'DecisionProperties.Options.1.Text';
    ok(textFields(fields).map(o => o.label).join('|') === 'Title|Option 1: Build it|Option 2: Wait' && fieldText(fields, at) === 'Wait' && fieldPrints(fields)[at] === fpText('Wait'), 'the options of a decision among its parts');
    const oe = (more: any) => compile(editMod([], [te({ target: 'DecisionData/Decision_Bridge', field: at, text: 'Leave it to the army', expects: fieldPrints(fields), ...more })]), ix, od);
    const always = oe({}), rule = oe({ when: 'rule', rule: 'TestMod.Met == true' });
    ok(always.errors.length === 0 && JSON.stringify(always.files.DecisionData.items[0]) === JSON.stringify({ NameInDatabase: 'Decision_Bridge', $patch: true, $expect: { [at]: fpText('Wait') }, $set: { [at]: 'Leave it to the army' } }), 'an option’s words, for good: ' + always.errors.join(' / '));
    ok(rule.errors.length === 0 && rule.files.DecisionData.items[0].$set[at] === '{EditTest.Text_News}' && rule.files._Variables.items.filter((v: any) => v.$valueFrom?.field === at && v.$valueFrom.expect === fpText('Wait')).length === 2, 'an option’s words while a rule holds: ' + rule.errors.join(' / '));
    ok(oe({ expects: { [at]: 'deadbeef' } }).errors.some(e => e.includes('The game changed this text')), 'an option the game reworded is an error');
  }
  {
    // Hidden while a rule holds: the record's own "shown" memory item turned off and back on, its name read from the game.
    const th = compile(editMod([], [te({ mode: 'hide', when: 'rule', rule: 'TestMod.Met == true', field: '', text: '' })]), ix, dxf);
    const hv = th.files._Variables.items.find((v: any) => v.$valueFrom);
    const hci = th.files.ConditionalInstructionData?.items?.[0]?.ConditionalInstructionProperties;
    ok(th.errors.length === 0 && !th.files.NewsData && hv?.$valueFrom.field === 'NewsProperties.IsEnabledVariable' && hv.$valueFrom.name === 'News_A' && !hv.$valueFrom.expect
      && hci?.IsOneTime === false && hci.ConditionalInstructions[0].Instruction.includes('Variable[Variable["EditTest.ShownBy_News"]] = false')
      && !hci.ConditionalInstructions.some((r: any) => r.Instruction.includes(';')) && hci.ConditionalInstructions[1].Condition.includes('EditTest.Hidden_News == true'),
      'a game text hidden while a rule holds: its shown flag off, remembered, and back on after: ' + th.errors.join(' / ') + JSON.stringify(hci));
    ok(compile(editMod([], [te({ mode: 'hide', when: 'rule', rule: '', field: '', text: '' })]), ix, dxf).errors.some(e => e.includes('when it is hidden')), 'hiding needs a rule');
    // A text made of parts, added while a rule holds: the instruction copies the parts' memory item after a blank line.
    const tp = compile(editMod([], [te({ mode: 'append', when: 'rule', rule: 'TestMod.Met == true', text: '', assembly: { text: { written: '', parts: [{ id: 'p1', para: true, choices: [{ id: 'c1', rule: 'TestMod.Count > 1', text: 'Many.' }, { id: 'c2', rule: '', text: 'Few.' }] }] } } })]), ix, dxf);
    const tpi = tp.files.ConditionalInstructionData.items.map((x: any) => x.ConditionalInstructionProperties.ConditionalInstructions.map((r: any) => r.Instruction).join('|')).join('\n');
    ok(tp.errors.length === 0 && tpi.includes('local s = Variable["EditTest.Text_EditTest_News_text"]') && tpi.includes('"\\n\\n" .. s') && !tp.warnings.some(w => w.includes('Your text is empty')),
      'a game text edit made of parts, while a rule holds: ' + tp.errors.join(' / ') + tpi);
    ok(compile(editMod([], [te({ mode: 'hide', when: 'always', target: 'DecisionData/Dec_A', field: '', text: '' })]), ix, dxf).errors.some(e => e.includes('A decision can’t be hidden')), 'a decision can\'t be hidden');
    // Written the day the game shows it: one instruction, after the facts, that writes the parts once when the record's
    // own "shown" item turns yes (and the rule holds then); the shown text starts as the game's.
    const ts = compile(editMod([], [te({ when: 'shown', rule: 'TestMod.Met == true', text: '', assembly: { text: { written: '', parts: [{ id: 'p1', para: true, choices: [{ id: 'c1', rule: 'TestMod.Count > 1', text: 'Many {TestMod.Count:N0}.' }, { id: 'c2', rule: '', text: 'Few.' }] }] } } })]), ix, dxf);
    const tsv = ts.files._Variables.items;
    const tsc = ts.files.ConditionalInstructionData.items;
    const tsi = tsc.at(-1).ConditionalInstructionProperties.ConditionalInstructions;
    ok(ts.errors.length === 0 && ts.files.NewsData.items[0].NewsProperties.Description === '{EditTest.Text_News}' && tsc.length === 1 && tsi.length === 1
      && tsi[0].Condition === 'EditTest.Seen_News == false' && tsi[0].Instruction.startsWith('if Variable[Variable["EditTest.ShownBy_News"]] == true then Variable["EditTest.Seen_News"] = true if ')
      && tsi[0].Instruction.includes('Variable["EditTest.Text_News"] = s') && !tsi[0].Instruction.includes(';')
      && tsv.find((v: any) => v.name === 'EditTest.ShownBy_News')?.$valueFrom.field === 'NewsProperties.IsEnabledVariable' && tsv.find((v: any) => v.name === 'EditTest.Text_News')?.$valueFrom.field === 'NewsProperties.Description'
      && !tsv.some((v: any) => v.name.startsWith('EditTest.Text_EditTest_News')),
      'a game text written the day the game shows it, made of parts: ' + ts.errors.join(' / ') + JSON.stringify(tsi));
    ok(compile(editMod([], [te({ when: 'shown', target: 'DecisionData/Dec_A', field: 'DecisionProperties.Title' })]), ix, dxf).errors.some(e => e.includes('no “shown” item')), 'a decision can\'t be written the day it is shown');
  }

  // Game decree edits.
  const de = (more: any) => ({ id: 'de', type: 'decreeedit', key: 'EditTest_Decree', autoKey: false, title: 'Decree', decree: 'DecreeData/Decree_A', expects: decreeExpects(dxf, 'DecreeData/Decree_A'),
    newTitle: 'A new name', newDescription: '', newCost: '', category: '', alsoIf: 'TestMod.Met == true', fromTurn: null, fromStep: null,
    blocked: [{ rule: 'TestMod.Count > 3', message: 'Too many' }], onEnact: 'TestMod.Count += 1;',
    reactions: [{ councillor: 'DecreeApproval_HugoToras', approval: -1, rule: '', otherwise: 0 }, { councillor: 'DecreeApproval_AngelicaSazon', approval: 1, rule: '', otherwise: 0 }], ...more });
  const d1 = compile(editMod([], [de({})]), ix, dxf);
  const dd = d1.files.DecreeData.items, da = d1.files.DecreeApprovalData.items;
  ok(d1.errors.length === 0, 'decree edit compiles: ' + d1.errors.join(' / '));
  ok(dd[0].$expect['DecreeProperties.Title'] === fpText('A decree') && dd[0].DecreeProperties.Title === 'A new name' && dd[0].$prependText['DecreeProperties.IsEnabled'] === '(' && dd[0].$appendText['DecreeProperties.IsEnabled'] === ') && (TestMod.Met == true)', 'decree edit: new name, and its own rule kept with the new one');
  ok(dd.some((x: any) => x.$appendText?.['DecreeProperties.OnDecreeEnact'] === '\nTestMod.Count += 1;' && !x.$expect) && dd.some((x: any) => x.DecreeProperties?.$append?.ErrorValidationDatas?.[0]?.ErrorMessage === 'Too many'), 'decree edit: more changes when enacted, another reason it is blocked');
  ok(da.some((x: any) => x.NameInDatabase === 'AP_Hugo_A' && x.$patch && x.$expect) && da.some((x: any) => x.NameInDatabase === 'DecreeApproval_AngelicaSazon_EditTest_Decree' && !x.$patch)
    && dd.some((x: any) => JSON.stringify(x.DecreeProperties?.DecreeApprovals) === JSON.stringify(['AP_Hugo_A', 'DecreeApproval_AngelicaSazon_EditTest_Decree']) && x.$expect), 'decree edit: a reaction record of its own changes in place; a shared one is swapped for the mod\'s own');
  const d2 = compile(editMod([], [de({ decree: 'DecreeData/Decree_B', expects: decreeExpects(dxf, 'DecreeData/Decree_B'), reactions: [] })]), ix, dxf);
  ok(d2.files.DecreeData.items[0].DecreeProperties.IsEnabled === 'TestMod.Met == true' && d2.files.DecreeData.items[0].$expect['DecreeProperties.IsEnabled'] === fpText(''), 'a decree with no rule of its own gets the new one');
  ok(compile(editMod([], [de({ expects: { ...decreeExpects(dxf, 'DecreeData/Decree_A'), 'DecreeProperties.Title': 'deadbeef' } })]), ix, dxf).errors.some(e => e.includes('changed this decree')), 'a decree the game changed is an error');
  {
    // either rule, a paragraph, changes with an "if", reactions in grades, a new rule, a changed reason it is blocked
    const only = { newTitle: '', alsoIf: '', blocked: [], onEnact: '', reactions: [] };
    const e1 = compile(editMod([], [de({ ...only, orIf: 'TestMod.Count > 5', alsoIf: 'TestMod.Met == true' })]), ix, dxf);
    const r1 = e1.files.DecreeData.items[0];
    ok(e1.errors.length === 0 && r1.$prependText['DecreeProperties.IsEnabled'] === '((' && r1.$appendText['DecreeProperties.IsEnabled'] === ') || (TestMod.Count > 5)) && (TestMod.Met == true)' && r1.$expect['DecreeProperties.IsEnabled'],
      'decree edit: available if the game\'s rule or another holds, and only if a third: ' + JSON.stringify(r1) + e1.errors.join());
    const e2 = compile(editMod([], [de({ ...only, appendDescription: 'More to say.' })]), ix, dxf);
    ok(JSON.stringify(e2.files.DecreeData.items) === JSON.stringify([{ NameInDatabase: 'Decree_A', $patch: true, $appendText: { 'DecreeProperties.Description': '\n\nMore to say.' } }]), 'decree edit: a paragraph added to the game\'s description, nothing copied: ' + JSON.stringify(e2.files.DecreeData.items));
    const e3 = compile(editMod([], [de({ ...only, onEnact: 'if TestMod.Met == true then\nTestMod.Count += 1;\nend' })]), ix, dxf);
    const ci3 = (e3.files.ConditionalInstructionData?.items ?? []).find((x: any) => x.NameInDatabase === 'EditTest_Decree_Enact')?.ConditionalInstructionProperties;
    ok(e3.errors.length === 0 && ci3 && !ci3.CheckPerStep && !ci3.CheckPerStoryFragment && e3.files.DecreeData.items.some((x: any) => x.$appendText?.['DecreeProperties.OnDecreeEnact'] === '\nEvaluateConditionalInstruction("EditTest_Decree_Enact");'),
      'decree edit: changes with an "if" run as an instruction of the mod\'s own: ' + e3.errors.join());
    const e4 = compile(editMod([], [de({ ...only, graded: [{ councillor: 'DecreeApproval_HugoToras', rows: [{ approval: 1, rule: 'RiziaDLC.Resources_Energy >= 7' }, { approval: 0, rule: 'RiziaDLC.Resources_Energy >= 4' }, { approval: -1, rule: '' }] }] })]), ix, dxf);
    const ap4 = e4.files.DecreeApprovalData?.items?.[0];
    ok(e4.errors.length === 0 && ap4?.NameInDatabase === 'AP_Hugo_A' && ap4.$expect && JSON.stringify(ap4.DecreeApprovalProperties.DecreeApprovalConditions) === JSON.stringify([{ Approval: 1, Condition: 'RiziaDLC.Resources_Energy >= 7' }, { Approval: 0, Condition: 'RiziaDLC.Resources_Energy >= 4' }, { Approval: -1, Condition: '' }]),
      'decree edit: a reaction in grades, in order: ' + JSON.stringify(ap4) + e4.errors.join());
    ok(compile(editMod([], [de({ ...only, reactions: [{ councillor: 'DecreeApproval_HugoToras', approval: 1, rule: '', otherwise: 0 }], graded: [{ councillor: 'DecreeApproval_HugoToras', rows: [{ approval: 1, rule: '' }] }] })]), ix, dxf).errors.some(e => e.includes('keep one of them')), 'a councillor with a reaction and grades is an error');
    const e5 = compile(editMod([], [de({ ...only, newRule: 'TestMod.Count > 1', orIf: 'TestMod.Count > 5', alsoIf: 'TestMod.Met == true' })]), ix, dxf);
    const r5 = e5.files.DecreeData.items[0];
    ok(e5.errors.length === 0 && r5.DecreeProperties.IsEnabled === '((TestMod.Count > 1) || (TestMod.Count > 5)) && (TestMod.Met == true)' && r5.$expect['DecreeProperties.IsEnabled'] === fpText('RiziaDLC.Resources_Budget > 1') && !r5.$prependText,
      'decree edit: a rule instead of the game\'s, with the other two applied to it: ' + JSON.stringify(r5) + e5.errors.join());
    const e6 = compile(editMod([], [de({ ...only, changedBlocks: [{ from: 'RiziaDLC.Resources_Budget <= 1', rule: 'RiziaDLC.Resources_Budget <= 3' }], blocked: [{ rule: 'TestMod.Count > 3', message: 'Too many' }] })]), ix, dxf);
    const r6 = e6.files.DecreeData.items;
    ok(e6.errors.length === 0 && JSON.stringify(r6[0].DecreeProperties.ErrorValidationDatas) === JSON.stringify([{ ErrorMessage: 'Low budget', ErrorCondition: 'RiziaDLC.Resources_Budget <= 3' }, { ErrorMessage: 'Low authority', ErrorCondition: 'RiziaDLC.Resources_Authority <= 1' }])
      && r6[0].$expect['DecreeProperties.ErrorValidationDatas'] && r6.at(-1).DecreeProperties?.$append?.ErrorValidationDatas?.[0]?.ErrorMessage === 'Too many',
      'decree edit: a reason\'s rule changed (the list written whole, fingerprinted), a new reason added after: ' + JSON.stringify(r6) + e6.errors.join());
    ok(compile(editMod([], [de({ ...only, changedBlocks: [{ from: 'RiziaDLC.Resources_Budget <= 9', rule: 'TestMod.Met == true' }] })]), ix, dxf).errors.some(e => e.includes('no reason it is blocked with the rule')), 'a changed reason the game doesn\'t have is an error');
    // Wording with versions: the cost line has a version while a rule holds and the game's own line otherwise (read
    // from the game, never copied); an added paragraph with a version brings its own blank line, and nothing without.
    const e7 = compile(editMod([], [de({ ...only, variants: { newCost: [{ id: 'v1', rule: 'TestMod.Met == true', text: '-3 Budget\nAt war' }], appendDescription: [{ id: 'v2', rule: 'TestMod.Count > 1', text: 'In the war.' }] } })]), ix, dxf);
    const d7 = e7.files.DecreeData.items;
    const cost7 = d7.find((x: any) => x.DecreeProperties?.CostText);
    const app7 = d7.find((x: any) => x.$appendText?.['DecreeProperties.Description']);
    const gv7 = e7.files._Variables.items.find((v: any) => v.name === 'EditTest.TextGame_EditTest_Decree_newCost');
    const ci7 = e7.files.ConditionalInstructionData.items.map((x: any) => x.ConditionalInstructionProperties.ConditionalInstructions.map((r: any) => r.Instruction).join('|')).join('\n');
    ok(e7.errors.length === 0 && cost7?.DecreeProperties.CostText === '{EditTest.Text_EditTest_Decree_newCost}' && cost7.$expect['DecreeProperties.CostText']
      && gv7?.$valueFrom?.field === 'DecreeProperties.CostText' && gv7.$valueFrom.name === 'Decree_A' && gv7.value === ''
      && ci7.includes('Variable["EditTest.TextGame_EditTest_Decree_newCost"]') && app7?.$appendText['DecreeProperties.Description'] === '{EditTest.Text_EditTest_Decree_appendDescription}'
      && ci7.includes('"\\n\\n" .. s') && !e7.files._Variables.items.some((v: any) => v.name.includes('TextGame_EditTest_Decree_appendDescription')),
      'decree edit: a cost line with versions, the game\'s line otherwise, and a paragraph with versions: ' + e7.errors.join(' / ') + JSON.stringify(d7) + ci7);
  }

  // Older projects: edits and items saved before fields existed are filled in; projects from before these types open as before.
  const oldEdits: any = editMod([{ id: 'x', op: 'only', anchor: 'L3', expect: nodeOf('L3').f, rule: 'TestMod.Met == true' } as any], [{ id: 'te', type: 'textedit', key: 'EditTest_Old', title: 'Old', target: 'NewsData/News_A', field: 'NewsProperties.Title', text: 'T' }]);
  delete oldEdits.items[0].conversation;
  const mo = migrateMod(structuredClone(oldEdits));
  const e0: any = mo.items[0].edits[0];
  ok(mo.items[0].conversation === '' && e0.anchorKind === 'line' && Array.isArray(e0.body) && e0.option && Array.isArray(e0.option.body) && e0.then === 'same' && e0.rule === 'TestMod.Met == true', 'migrateMod fills an older edit\'s missing fields and keeps its own');
  ok(mo.items[1].mode === 'replace' && mo.items[1].when === 'always' && typeof mo.items[1].expects === 'object', 'migrateMod fills an older text edit');
  ok(JSON.stringify(compile(sampleMod(), ix).files) === JSON.stringify(compile(sampleMod(), ix, dxf).files), 'a mod without edits compiles the same with the dialogue index connected');
}

// The sample of every edit, on the real dialogue index when it is given (MODKIT_DX=dialogue-index-StoryPack_Rizia.json).
if (process.env.MODKIT_DX) {
  const real = JSON.parse(readFileSync(process.env.MODKIT_DX, 'utf8'));
  const so = compile(sampleEdits(real), ix, real);
  ok(so.problems.length === 0, 'the sample of every edit compiles against the game without problems: ' + so.problems.map(p => p.text).join(' / '));
  const ss = compile(sampleStory(ix), ix, real);
  ok(ss.problems.length === 0, 'the sample story (with its epilogue lines) compiles against the game without problems: ' + ss.problems.map(p => p.text).join(' / '));
}

// ===================== Wars (milestone 3) =====================
if (needIndex('Wars (milestone 3)')) {
  const wf = warFixture();
  const bad = (v: any) => { try { checkWar(v); return false; } catch { return true; } };
  ok(bad(null) && bad({ map: {} }) && bad({ ...warFixture(), format: 2 }) && !bad(warFixture()), 'war index: wrong files and newer formats are refused');
  ok(checkWar({ format: 1, map: { tiles: [] }, unitTypes: [] }).operations.length === 0, 'war index: an older one is filled in');
  ok(['10', '2', 'S1', 'S10', 'S2', '1'].sort(compareTiles).join() === '1,2,10,S1,S2,S10', 'tile order: land by number, then sea');

  // The board: template, copy, the kit format.
  const fresh = newBoard();
  ok(JSON.stringify(boardToKit(wf, fresh)) === '{"template":"Operation_1"}', 'a fresh board is the template’s board (every list left to it)');
  ok(effectiveTile(wf, fresh, '6').owner === 'Enemy' && effectiveTile(wf, fresh, '6').fort === 1 && effectiveTile(wf, fresh, 'S1').owner === 'EmptySea', 'tiles show the template’s setup');
  const cp = copyTemplate(wf, 'Operation_1');
  ok(cp.tiles!.length === 8 && cp.supplyLines!.length === 1 && cp.layouts!.length === 2 && cp.cities!.length === 2 && cp.cities!.some(c => c.unit === 'City_Alpha' && c.side === 'Enemy'),
    'copying the game’s first operation copies its tiles, lines, layouts and cities');
  ok(cp.variants.length === 1 && cp.variants[0].when.includes('CapturedCityCount') && cp.variants[0].tiles['3']?.owner === 'Player' && Object.keys(cp.variants[0].tiles).length === 1,
    'a rule group of the template becomes changes under that rule, only what differs');
  ok(boardProblems(wf, cp).length === 0, 'the copied board has no problems: ' + boardProblems(wf, cp).map(p => p.text).join(' / '));
  const b2 = copyTemplate(wf, 'Operation_1');
  b2.tiles!.push('4', 'S3');
  b2.setup['2'] = { owner: 'Enemy', fort: 2 };
  b2.variants[0].tiles['7'] = { owner: 'Player' };
  const k2 = boardToKit(wf, b2);
  const last = k2.tileSetups!.at(-1)!, first = k2.tileSetups![0];
  ok(k2.tileSetups!.length === 2 && last.when === '' && first.when.includes('CapturedCityCount'), 'rule groups come before the group that always applies (the game takes the first that holds)');
  ok(first.tiles.find(t => t.tile === '2')?.owner === 'Enemy' && first.tiles.find(t => t.tile === '7')?.owner === 'Player' && first.tiles.find(t => t.tile === '3')?.owner === 'Player',
    'a rule group carries the changes that always apply as well as its own');
  ok(last.tiles.find(t => t.tile === 'S3')?.type === 'Sea' && last.tiles.find(t => t.tile === 'S3')?.owner === 'EmptySea' && last.tiles.find(t => t.tile === '4')?.type === 'Land',
    'a tile the template doesn’t set up gets its terrain from the map');
  ok(k2.playerCities![0].units.length === 1 && k2.enemyCities![0].units[0].unit === 'City_Alpha' && k2.enemyUnits!.length === 2, 'cities split by side, layouts kept');

  // Plain-words problems on the board.
  const b3 = copyTemplate(wf, 'Operation_1');
  b3.tiles!.push('99');
  b3.layouts![1].units.push({ tile: 'S1', unit: 'LandUnit_Infantry', side: 'Enemy' }, { tile: '5', unit: 'NavalUnit_MilitaryShip', side: 'Enemy' }, { tile: '2', unit: 'LandUnit_Dragon', side: 'Enemy' }, { tile: '11', unit: 'LandUnit_Armor', side: 'Enemy' });
  b3.supplyLines!.push(['1', '7']);
  const p3 = boardProblems(wf, b3).map(p => p.text);
  for (const [want, what] of [['Tile 99 isn’t on the Pales war map', 'tile off the map'], ['stands on sea tile S1', 'land unit at sea'], ['is a ship, but tile 5 is land', 'ship on land'],
    ['“LandUnit_Dragon” isn’t a unit type', 'unknown unit type'], ['stands on tile 11, which doesn’t take part', 'unit off the board'], ['jumps from tile 1 to tile 7', 'supply line jump']])
    ok(p3.some(x => x.includes(want)), `board problem: ${what}: ` + p3.join(' / '));

  // A war operation in a mod.
  const warMod = (f?: (m: Mod) => void) => {
    const m = sampleMod();
    m.items.push(
      { id: 'rw', type: 'report', key: 'BridgeMod_WarWon', title: 'Iron Gate Succeeds', text: 'Won.', kind: 'Default', token: 'Rizia_Event_InvasionOfPales', show: 'change', rule: '' },
      { id: 'rl', type: 'report', key: 'BridgeMod_WarLost', title: 'Iron Gate Fails', text: 'Lost.', kind: 'Default', token: 'Rizia_Event_InvasionOfPales', show: 'change', rule: '' },
      { id: 'dw', type: 'decision', key: 'BridgeMod_Ambush', title: 'Ambush at the Pass', description: 'The enemy waits.', hubTitle: '', hubDescription: '', options: [{ text: 'Go on.', cond: '', effects: '' }], placement: null, token: 'Rizia_Event_InvasionOfPales', condition: '', onEnd: '' },
      { id: 'w1', type: 'warop', key: 'BridgeMod_IronGate', title: 'Operation: Iron Gate',
        phases: [
          { title: 'Iron Gate – Phase I', subtitle: 'The march', placement: { mode: 'with', fragment: 'Turn01_A_TorasPoliticalOverview' }, token: 'Rizia_Event_InvasionOfPales', condition: '' },
          { title: 'Iron Gate – Phase II', subtitle: 'The siege', placement: { mode: 'after', fragment: 'BridgeMod_IronGate_Phase1' }, token: 'Rizia_Event_InvasionOfPales', condition: 'BridgeMod.War_IronGate_Won == false' }],
        board: copyTemplate(wf, 'Operation_1'),
        events: [{ on: 'capture', phase: 1, turn: 1, tile: '3', to: 'Player', tileSide: 'Enemy', attacker: 'Player', side: 'Player', action: 'Move', fragment: 'BridgeMod_Ambush', instruction: '', once: true, when: '' },
          { on: 'unitAction', phase: 1, turn: 1, tile: '5', to: 'Player', tileSide: 'Enemy', attacker: 'Player', side: 'Player', action: 'Fortify', fragment: '', instruction: 'RiziaDLC.Resources_Budget += 1;', once: false, when: '' }],
        resultRule: 'RiziaDLC.War_CapturedCityCount >= 2', winReport: 'BridgeMod_WarWon', loseReport: 'BridgeMod_WarLost', startRule: '', endsEarly: '',
        objectives: [{ objective: 'BridgeMod_TakeAlpha', start: true }],
        resultVar: '', enemyDead: '', playerDead: '', turnLimit: 8, reinforcementThreshold: null, reinforcementCount: null, paratrooperChance: null, airStrikeDamage: null,
        airSupportValue: null, enemyAirStrikeChance: null, enemyAirStrikeChanceIncrease: null, musicIntro: '', musicLoop: '' },
      { id: 'o1', type: 'objective', key: 'BridgeMod_TakeAlpha', title: 'Take Alpha', description: 'The city.', tile: '3', onStart: '', onComplete: 'RiziaDLC.Resources_Budget += 2;' });
    f?.(m);
    return m;
  };
  const wo = compile(warMod(), ix, null, wf);
  ok(wo.problems.length === 0, 'a mod with a war operation compiles with no problems: ' + wo.problems.map(p => p.text).join(' / '));
  const op = wo.files.OperationData?.items[0];
  ok(op && keysOf(op) === 'Id,IsWIP,NameInDatabase,Notes,OperationProperties,Path,StoryPacks' &&
    keysOf(op.OperationProperties) === 'IsFinished,IsOperationFinishedEarly,IsTutorial,LoseReport,OperationName,OperationStartCondition,Phases,ResultConditionalInstruction,ResultVariable,TotalEnemyDeadVariable,TotalPlayerDeadVariable,WinReport',
    'OperationData: the game’s own fields');
  ok(op.OperationProperties.Phases.join() === 'BridgeMod_IronGate_Phase1,BridgeMod_IronGate_Phase2' && op.OperationProperties.WinReport === 'BridgeMod_WarWon' &&
    op.OperationProperties.ResultVariable === 'BridgeMod.War_IronGate_Won' && op.OperationProperties.TotalEnemyDeadVariable === 'BridgeMod.War_IronGate_EnemyLosses' &&
    op.OperationProperties.ResultConditionalInstruction === 'BridgeMod_IronGate_Result' && op.OperationProperties.OperationName === 'Operation: Iron Gate', 'OperationData: phases, reports, result and losses wired to the war facts');
  const wfr = wo.files.WarFragmentData?.items ?? [];
  ok(wfr.length === 2 && wfr.every((r: any) => keysOf(r) === 'AssignedTokenProperties,Id,IsWIP,NameInDatabase,Notes,Path,StoryFragmentProperties,StoryPacks,TagsProperties,WarFragmentProperties'
    && keysOf(r.WarFragmentProperties) === 'HubWarFragmentSubtitle,HubWarFragmentTitle,Operation' && r.WarFragmentProperties.Operation === 'BridgeMod_IronGate'),
    'WarFragmentData: one per phase, the game’s own fields');
  ok(wfr[1].StoryFragmentProperties.OnStoryFragmentEndInstruction.includes('BridgeMod.War_IronGate_PhasesPlayed = 2;') && wfr[1].StoryFragmentProperties.OnStoryFragmentEndInstruction.includes('BridgeMod.War_IronGate_CitiesTaken = RiziaDLC.War_CapturedCityCount;'),
    'a phase records the war facts when it ends');
  const res = wo.files.ConditionalInstructionData.items.find((r: any) => r.NameInDatabase === 'BridgeMod_IronGate_Result');
  ok(res && shape('ConditionalInstructionData', res).length === 0 && res.ConditionalInstructionProperties.CheckPerStep === false && res.ConditionalInstructionProperties.IsOneTime === false &&
    res.ConditionalInstructionProperties.ConditionalInstructions.map((c: any) => c.Condition).join('|') === '|RiziaDLC.War_CapturedCityCount >= 2|',
    'the result: set lost, then won if the rule holds, then over; run by the game when the operation ends');
  const steps = wo.files._GameFlow.items[0].$steps;
  ok(steps.some((x: any) => x.add[0] === 'BridgeMod_IronGate_Phase1' && x.with === 'Turn01_A_TorasPoliticalOverview') &&
    steps.findIndex((x: any) => x.add[0] === 'BridgeMod_IronGate_Phase2') > steps.findIndex((x: any) => x.add[0] === 'BridgeMod_IronGate_Phase1'), 'phases are placed in the turn schedule, in order');
  ok(['Won', 'Over', 'PhasesPlayed', 'CitiesTaken', 'EnemyLosses', 'PlayerLosses'].every(k => wo.files._Variables.items.some((x: any) => x.name === `BridgeMod.War_IronGate_${k}`)), 'the war facts are memory items of the mod');
  const kit = wo.kit.WarOperation;
  ok(kit?.format === 1 && kit.items.length === 1 && kit.items[0].operation === 'BridgeMod_IronGate' && kit.items[0].template === 'Operation_1' && kit.items[0].tiles.length === 8,
    'the board goes to kit/WarOperation.json');
  const ev = kit.items[0].events;
  ok(ev.length === 2 && ev[0].on === 'capture' && ev[0].tile === '3' && ev[0].fragment === 'BridgeMod_Ambush' && ev[1].on === 'unitAction' && ev[1].action === 'Fortify' && ev[1].instruction.includes('+= 1'),
    'events in the kit format: ' + JSON.stringify(ev));
  ok(kit.items[0].settings?.turnLimit === 8 && Object.keys(kit.items[0].settings).length === 1 && kit.items[0].objectives[0].name === 'BridgeMod_TakeAlpha' && kit.items[0].objectives[0].startWithOperation && !('tile' in kit.items[0].objectives[0]),
    'settings only where set; objectives by name');
  const ko = wo.kit.Objective;
  ok(ko?.format === 1 && ko.items.length === 1 && JSON.stringify(ko.items[0]) === JSON.stringify({ name: 'BridgeMod_TakeAlpha', title: 'Take Alpha', description: 'The city.', tile: '3', onStart: '', onComplete: 'RiziaDLC.Resources_Budget += 2;' }),
    'objectives go to kit/Objective.json: ' + JSON.stringify(ko));
  ok(modFiles(warMod(), wo)['kit/Objective.json']?.includes('"BridgeMod_TakeAlpha"'), 'the exporter writes kit/Objective.json');
  {
    // A project from before objectives were their own items: each inline objective becomes one, under the name the
    // runtime knew it by.
    const old = migrateMod(JSON.parse(JSON.stringify(warMod(m => {
      m.items = m.items.filter(i => i.type !== 'objective');
      m.items.find(i => i.type === 'warop')!.objectives = [{ title: 'Take Alpha', description: 'The city.', tile: '3', onComplete: 'X.Y = true;', start: false }];
    }))));
    const oi = old.items.find(i => i.type === 'objective');
    ok(oi?.key === 'BridgeMod_IronGate_Objective1' && oi.tile === '3' && oi.onComplete === 'X.Y = true;' && oi.title === 'Take Alpha' &&
      JSON.stringify(old.items.find(i => i.type === 'warop')!.objectives) === JSON.stringify([{ objective: 'BridgeMod_IronGate_Objective1', start: false }]),
      'migrateMod turns inline objectives into objective items: ' + JSON.stringify(oi));
    ok(compile(old, ix, null, wf).problems.filter(p => p.level === 'error').length === 0, 'and the migrated project compiles');
  }
  ok(modFiles(warMod(), wo)['kit/WarOperation.json']?.includes('"BridgeMod_IronGate"'), 'the exporter writes kit/WarOperation.json');
  ok(!wo.problems.some(p => p.text.includes('never')), 'reports and scenes the war opens don’t count as “never comes up”');

  // Plain-words validation.
  const probs = (f: (m: Mod) => void, war: any = wf) => compile(warMod(f), ix, null, war).problems.map(p => p.text);
  const wop = (m: Mod) => m.items.find(i => i.type === 'warop')!;
  const has = (list: string[], s: string) => list.some(x => x.includes(s));
  ok(has(probs(m => { wop(m).phases = []; }), 'It has no phases'), 'no phases is an error');
  ok(has(probs(m => { wop(m).phases[1].token = ''; }), 'Phase 2 has no place on the map'), 'a phase without a place is an error');
  ok(has(probs(m => { wop(m).events[0].fragment = 'BridgeMod_Nothing'; }), 'Event 1 opens “BridgeMod_Nothing”, which is neither in your mod nor in the game'), 'an event pointing at a missing item is an error');
  ok(has(probs(m => { wop(m).events[0].tile = '12'; }), 'Event 1 happens on tile 12, which doesn’t take part'), 'an event on a tile off the board is an error');
  ok(has(probs(m => { wop(m).board.layouts[1].units.push({ tile: 'S1', unit: 'LandUnit_Armor', side: 'Enemy' }); }), 'stands on sea tile S1'), 'a land unit on a sea tile is an error');
  ok(has(probs(m => { wop(m).board.layouts[1].units.push({ tile: '5', unit: 'LandUnit_Unicorn', side: 'Enemy' }); }), '“LandUnit_Unicorn” isn’t a unit type'), 'an unknown unit type is an error');
  ok(has(probs(m => { wop(m).board.tiles.push('77'); }), 'Tile 77 isn’t on the Pales war map'), 'a tile not on the map is an error');
  ok(has(probs(m => { wop(m).winReport = 'BridgeMod_Gone'; }), 'is neither in your mod nor in'), 'a missing report is an error');
  ok(!probs(m => { m.pack = 'StoryPack_Main'; }).some(x => /war table|war map, which only/.test(x)), 'a war outside Rizia is allowed (the kit lays out Rizia’s war table there)');
  ok(has(probs(() => {}, null), 'The war index isn’t connected'), 'without the war index the board can’t be checked (a warning)');
  ok(has(probs(m => { wop(m).events[0].on = 'turn'; wop(m).events[0].phase = 3; }), 'happens in phase 3, but the operation has 2 phases'), 'an event in a phase that doesn’t exist');
  ok(has(probs(m => { m.items.push({ ...structuredClone(wop(m)), id: 'w2', key: 'BridgeMod_IronGate_Phase1', title: 'Clash' }); }), 'same internal name “BridgeMod_IronGate_Phase1”'), 'a phase’s name can clash with another item');
  {
    // Landings (enemy units put on the board mid-war), a capture that makes changes, and a phase's own changes at its end.
    const land = { ...newEvent(), on: 'land', phase: 2, turn: 1, side: 'Enemy', when: 'BridgeMod.War_IronGate_PhasesPlayed >= 1',
      units: [{ unit: 'LandUnit_Armor', when: 'RiziaDLC.Resources_Budget > 3' }, { unit: 'LandUnit_Infantry', when: '' }, { unit: 'NavalUnit_MilitaryShip', when: '' }],
      near: [{ tile: '7' }, { tile: '6' }], quiet: true, instruction: 'RiziaDLC.Resources_Budget -= 1;' };
    const lm = warMod(m => {
      wop(m).events.push(land, { ...newEvent(), on: 'capture', tile: '6', to: 'Player', fragment: '', instruction: 'RiziaDLC.Resources_Budget += 1;' });
      wop(m).phases[0].onEnd = 'EnableReport("BridgeMod_WarWon");';
    });
    const lo = compile(lm, ix, null, wf);
    ok(lo.problems.length === 0, 'a landing and a capture with changes compile with no problems: ' + lo.problems.map(p => p.text).join(' / '));
    const kev = lo.kit.WarOperation.items[0].events;
    const kl = kev.find((e: any) => e.on === 'land');
    ok(kl && kl.phase === 2 && kl.turn === 1 && kl.side === 'Enemy' && kl.when.includes('PhasesPlayed') && kl.near.join() === '7,6' && kl.quiet === true &&
      JSON.stringify(kl.units) === JSON.stringify([{ unit: 'LandUnit_Armor', when: 'RiziaDLC.Resources_Budget > 3' }, { unit: 'LandUnit_Infantry' }, { unit: 'NavalUnit_MilitaryShip' }]) &&
      kl.flag === 'BridgeMod.War_IronGate_Landed1' && kl.instruction.includes('-= 1'), 'a landing in the kit format: ' + JSON.stringify(kl));
    ok(lo.files._Variables.items.some((v: any) => v.name === 'BridgeMod.War_IronGate_Landed1' && v.type === 'Boolean') &&
      lo.files._Variables.items.some((v: any) => v.name === 'BridgeMod.War_IronGate_TilesHeld' && v.type === 'Integer' && v.value === '3') && lo.kit.WarOperation.items[0].tilesHeld === 'BridgeMod.War_IronGate_TilesHeld',
      'a landing has its own “landed” memory item, and the operation keeps the tiles held, starting at the board’s (3 land tiles)');
    const k0 = lo.kit.WarOperation.items[0];
    ok(k0.tilesTaken === 'BridgeMod.War_IronGate_PhaseTilesTaken' && k0.tilesLost === 'BridgeMod.War_IronGate_PhaseTilesLost' && k0.phaseOurLosses === 'BridgeMod.War_IronGate_PhaseOurLosses'
      && k0.phaseEnemyLosses === 'BridgeMod.War_IronGate_PhaseEnemyLosses' && k0.phaseStart === 'BridgeMod.War_IronGate_PhaseStart'
      && lo.files._Variables.items.some((v: any) => v.name === 'BridgeMod.War_IronGate_PhaseStart' && v.type === 'String' && v.value === ''),
      'the phase as fought: tiles taken and lost, both sides’ losses, where it began (a text item), named for the runtime');
    const kc = kev.find((e: any) => e.on === 'capture' && e.tile === '6');
    ok(kc && !('fragment' in kc) && kc.instruction.includes('+= 1'), 'a capture event can make changes without opening a scene: ' + JSON.stringify(kc));
    ok(lo.files.WarFragmentData.items[0].StoryFragmentProperties.OnStoryFragmentEndInstruction.endsWith('EnableReport("BridgeMod_WarWon");'), 'a phase’s own changes run when it ends');
    const li = compile(warMod(m => wop(m).events.push({ ...land, instruction: 'if RiziaDLC.Resources_Budget > 3 then\nRiziaDLC.Resources_Budget -= 1;\nend' })), ix, null, wf).kit.WarOperation.items[0].events.find((e: any) => e.on === 'land');
    ok(li?.instruction.startsWith('if Variable["RiziaDLC.Resources_Budget"] > 3 then'), 'changes with an “if” that the runtime runs are written as Lua: ' + li?.instruction);
    const lp = (f: (e: any) => void) => compile(warMod(m => { const e = structuredClone(land); f(e); wop(m).events.push(e); }), ix, null, wf).problems.map(p => p.text);
    ok(has(lp(e => { e.units = []; }), 'lands no units'), 'a landing without units is an error');
    ok(has(lp(e => { e.units[0].unit = 'City_Alpha'; }), 'which can’t land'), 'a city can’t land');
    ok(has(lp(e => { e.units[0].unit = 'LandUnit_Unicorn'; }), 'neither a unit type of the game'), 'an unknown unit can’t land');
    ok(has(lp(e => { e.near = []; }), 'says nowhere to land'), 'a landing needs a place');
    ok(has(lp(e => { e.near = [{ tile: '12' }]; }), 'lands near tile 12, which doesn’t take part'), 'a landing near a tile off the board is an error');
    ok(has(lp(e => { e.phase = 3; }), 'happens in phase 3, but the operation has 2 phases'), 'a landing in a phase that doesn’t exist');
  }
  {
    // A phase settled without the war map: the form compiles to the kit's "settle", with the operation's own memory items.
    const settled = (f?: (op: any) => void) => warMod(m => {
      const op = wop(m);
      Object.assign(op, { settleWhen: 'RiziaDLC.Resources_Budget > 3', settleBoost: 'RiziaDLC.Resources_Budget / 2', settleEnemy: 'RiziaDLC.Resources_Budget + 4', settleLuck: 10,
        settleForces: [{ unit: 'LandUnit_Infantry', weight: 1, when: '' }, { unit: 'LandUnit_Armor', weight: 1.5, when: 'RiziaDLC.Resources_Budget > 5' }],
        settleTargets: [{ tile: '6', when: '' }],
        settleOutcomes: [{ ...newOutcome(), name: 'won', atLeast: 1, ground: 'all', lossShare: 4, enemyShare: 40 }, { ...newOutcome(), name: 'held', atLeast: 0, ground: 'none', instruction: 'RiziaDLC.Resources_Budget -= 1;' }] });
      f?.(op);
    });
    const so = compile(settled(), ix, null, wf);
    ok(so.problems.length === 0, 'a phase settled without the map compiles with no problems: ' + so.problems.map(p => p.text).join(' / '));
    const ks = so.kit.WarOperation.items[0].settle;
    ok(ks && ks.when === 'RiziaDLC.Resources_Budget > 3' && ks.enemy.includes('+ 4') && ks.boost.includes('/ 2') && ks.luck === 10 && ks.forces.length === 2 && ks.forces[1].weight === 1.5 && ks.forces[1].when &&
      ks.targets[0].tile === '6' && ks.outcomes[0].ground === 'all' && ks.outcomes[0].lossShare === 4 && ks.outcomes[1].instruction.includes('-= 1') &&
      ks.ratio === 'BridgeMod.War_IronGate_SettleRatio' && ks.outcome === 'BridgeMod.War_IronGate_SettleOutcome' && ks.settled === 'BridgeMod.War_IronGate_PhaseSettled',
      'the kit format of a settled phase, with its war facts: ' + JSON.stringify(ks));
    ok(so.files._Variables.items.some((v: any) => v.name === 'BridgeMod.War_IronGate_SettleOutcome' && v.type === 'String'), 'the outcome of the last settled phase is a war fact');
    ok(!('settle' in compile(warMod(), ix, null, wf).kit.WarOperation.items[0]), 'an operation fought on the map has no "settle"');
    const sp = (f: (op: any) => void) => compile(settled(f), ix, null, wf).problems.map(p => p.text);
    ok(has(sp(op => { op.settleForces = []; }), 'counts none of our units'), 'no forces is an error');
    ok(has(sp(op => { op.settleForces[0].unit = 'City_Alpha'; }), 'isn’t a unit type of the player’s army'), 'a city is no force');
    ok(has(sp(op => { op.settleEnemy = ''; }), 'needs the enemy’s strength'), 'no enemy strength is an error');
    ok(has(sp(op => { op.settleTargets[0].tile = '12'; }), 'Aim 1 is tile 12, which doesn’t take part'), 'an aim off the board is an error');
    ok(has(sp(op => { op.settleOutcomes = []; }), 'has no outcomes'), 'no outcomes is an error');
    ok(has(sp(op => { op.settleOutcomes.reverse(); }), 'never reached'), 'outcomes out of order are warned about');
    ok(has(sp(op => { op.settleEnemy = 'RiziaDLC.Resources_Budget +'; }), 'enemy’s strength'), 'a broken strength is an error');
    ok(has(compile(warMod(m => { wop(m).settleOutcomes = [newOutcome()]; }), ix, null, wf).problems.map(p => p.text), 'no rule for when that happens'), 'outcomes without a rule are warned about');
  }
  const obj = (m: Mod) => m.items.find(i => i.type === 'objective')!;
  {
    // Unit types: a copy of a game unit, placed on the board like the game's own.
    const unitMod = (f?: (m: Mod) => void) => warMod(m => {
      m.items.push({ id: 'u1', type: 'unittype', key: 'BridgeMod_RoyalGuard', title: 'Royal Guard', ...typeById('unittype')!.defaults(), base: 'LandUnit_Infantry', side: 'HouseToras',
        description: 'Picked men.', attack: 4, defence: 3, skipMountainPenalty: 'yes', trainable: 'yes', cost_manpower: 2, count: 3, image: 'royal_guard' });
      m.images.push(artImage('royal_guard'));
      wop(m).board.layouts[1].units.push({ tile: '5', unit: 'BridgeMod_RoyalGuard', side: 'Enemy' });
      f?.(m);
    });
    const uo = compile(unitMod(), ix, null, wf);
    ok(uo.problems.length === 0, 'a mod unit type on the board compiles with no problems: ' + uo.problems.map(p => p.text).join(' / '));
    const ku = uo.kit.UnitType?.items[0];
    ok(ku && ku.name === 'BridgeMod_RoyalGuard' && ku.base === 'LandUnit_Infantry' && ku.class === 'LandUnit' && ku.side === 'HouseToras' && JSON.stringify(ku.stats) === '{"attack":4,"defence":3}'
      && JSON.stringify(ku.flags) === '{"skipMountainPenalty":true}' && ku.trainable === true && ku.deployable === true && JSON.stringify(ku.costs) === '{"manpower":2}' && ku.image === 'mod:bridge-mod/royal_guard' && !('icon' in ku)
      && ku.variables.total === 'BridgeMod.Unit_RoyalGuard_Total' && Object.keys(ku.variables).length === 5, 'kit/UnitType.json: only what is set, with its count memory: ' + JSON.stringify(ku));
    ok(uo.files._Variables.items.some((v: any) => v.name === 'BridgeMod.Unit_RoyalGuard_Total' && v.value === '3' && v.type === 'Integer'), 'the player starts with the number given');
    ok(uo.kit.WarOperation.items[0].enemyUnits[1].units.some((u: any) => u.unit === 'BridgeMod_RoyalGuard'), 'the board places it like a game unit');
    const up = (f: (m: Mod) => void) => compile(unitMod(f), ix, null, wf).problems.map(p => p.text);
    const uu = (m: Mod) => m.items.find(i => i.type === 'unittype')!;
    ok(has(up(m => { uu(m).class = 'NavalUnit'; }), 'pick a game unit of the same kind'), 'a ship copied from a land unit is an error');
    ok(has(up(m => { uu(m).base = 'LandUnit_Dragon'; }), 'isn’t one of the game’s units'), 'an unknown base is an error');
    ok(has(up(m => { wop(m).board.layouts[1].units.push({ tile: 'S1', unit: 'BridgeMod_RoyalGuard', side: 'Enemy' }); }), 'stands on sea tile S1'), 'a mod land unit at sea is an error');
    ok(has(up(m => { uu(m).count = 0; uu(m).trainable = 'no'; }), 'starts with none and can’t train it'), 'a unit the player can never have is a warning');
    const city = compile(unitMod(m => { Object.assign(uu(m), { class: 'City', base: 'City_Alpha' }); wop(m).board.layouts[1].units.pop(); }), ix, null, wf);
    ok(city.kit.UnitType.items[0].deployable === false && city.kit.UnitType.items[0].trainable === false && JSON.stringify(Object.keys(city.kit.UnitType.items[0].variables)) === '["captured"]',
      'a city is never deployed or trained, and keeps a captured flag: ' + JSON.stringify(city.kit.UnitType.items[0]));
  }
  ok(has(probs(m => { wop(m).objectives[0].objective = 'BridgeMod_Nope'; }), 'which isn’t one of your war objectives'), 'an operation naming a missing objective is an error');
  ok(has(probs(m => { obj(m).tile = '12'; }), 'asks for tile 12, which doesn’t take part'), 'an objective whose tile is off the board is an error');
  ok(has(probs(m => { obj(m).tile = '1'; }), 'which the player already holds'), 'an objective on a tile the player holds is a warning');
  ok(has(probs(m => { wop(m).events[0].tile = '1'; }), 'which the player already holds when the operation starts, so it can only happen after the tile has been lost'), 'a capture event on a tile the taker holds is a warning');
  // A "taken back" event paired with the other side's capture of the same tile is a retaking, on purpose (the Zille
  // War's captured/lost pairs); the fields a capture event doesn't use (tileSide, side, attacker) don't count.
  ok(!has(probs(m => { const ev = wop(m).events[0]; ev.tile = '1'; wop(m).events.push({ ...ev, to: 'Enemy', tileSide: ev.to, side: ev.to }); }), 'already holds when the operation starts'),
    'a capture event paired with the other side taking the same tile is no warning');
  ok(has(probs(m => { const ev = wop(m).events[0]; ev.tile = '1'; wop(m).events.push({ ...ev, tileSide: 'Enemy', side: 'Enemy', attacker: 'Enemy' }); }), 'already holds when the operation starts'),
    'two events of the same side taking the tile are still a warning, whatever their unused fields say');
  ok(has(probs(m => { obj(m).tile = ''; }), 'It has no tile'), 'an objective without a tile is an error');
  ok(has(probs(m => { obj(m).tile = 'Z9'; }), 'Tile Z9 isn’t on the Pales war map'), 'an objective on a tile not on the map is an error');
  ok(has(probs(m => { wop(m).objectives = []; }), 'No war operation starts it'), 'an objective nothing starts is a warning');
  ok(!has(probs(m => { wop(m).objectives = []; m.items.find(i => i.type === 'decision')!.options[0].effects = 'StartObjective("BridgeMod_TakeAlpha");'; }), 'No war operation starts it'),
    'started from a change, it is used');

  // The war facts.
  const facts = warFacts({ id: 'bridge-mod' }, { key: 'BridgeMod_IronGate', title: 'Operation: Iron Gate' });
  ok(facts.won.label === 'Operation: Iron Gate: won' && facts.playerLosses.name === 'BridgeMod.War_IronGate_PlayerLosses', 'war facts have friendly names');

  // The wizard.
  warStore.current = wf;
  const wm = sampleMod();
  const before = wm.items.length;
  const plan = planWar(wm, ix, wf, { name: 'Operation: Iron Gate', enemy: 'Pales', turns: [3, 4], win: 'city', city: 'City_Alpha' });
  ok(wm.items.length === before && plan.problems.length === 0, 'the wizard’s plan doesn’t change the mod');
  const wop2 = makeWar(wm, ix, wf, { name: 'Operation: Iron Gate', enemy: 'Pales', turns: [3, 4], win: 'city', city: 'City_Alpha' });
  const made = wm.items.slice(before);
  ok(made.map(i => i.type).join() === 'warop,report,report,decision,news,news', 'the wizard writes the operation, both reports, the declaration and two news: ' + made.map(i => i.type).join());
  ok(wop2.phases.length === 2 && wop2.phases.every((p: any) => p.token === 'Rizia_Event_InvasionOfPales' && p.placement?.fragment && p.condition.endsWith('_Declared == true')) &&
    wop2.winReport === made[1].key && wop2.loseReport === made[2].key && wop2.resultRule === 'RiziaDLC.War_Objective_Captured_Pales == true', 'the operation: phases placed in their turns, gated by the declaration, reports and result wired');
  ok(made[3].options[0].effects.includes('_Declared = true;') && wm.variables.some(v => v.name.endsWith('_Declared')), 'the declaration sets the memory item the phases wait for');
  ok(made[3].options[0].effects.includes('EnableToken("Rizia_Event_InvasionOfPales");'), 'and shows the map place the phases are opened from (it starts hidden)');
  ok(made[4].rule === `${warFacts(wm, wop2).won.name} == true`, 'the news of victory waits for the war fact');
  const wc = compile(wm, ix, null, wf);
  ok(wc.problems.filter(p => p.level === 'error').length === 0, 'the wizard’s war compiles without errors: ' + wc.problems.map(p => p.text).join(' / '));
  ok(wc.kit.WarOperation?.items[0].operation === wop2.key && wc.files.WarFragmentData.items.length === 2, 'and makes its board and phases');
  const lossPlan = planWar(sampleMod(), ix, wf, { name: 'X', enemy: 'Y', turns: [2], win: 'losses' });
  ok(lossPlan.items[0].resultRule.includes('_EnemyLosses >') && planWar(sampleMod(), ix, wf, { name: 'X', enemy: 'Y', turns: [], win: 'cities', cities: 3 }).problems.length > 0,
    'other ways to win; a war needs a phase');
  // The game's count of cities also counts Rizia's own border cities, so "take N cities" asks for the enemy's cities
  // on the board by their captured flags.
  const cityPlan = planWar(sampleMod(), ix, wf, { name: 'X', enemy: 'Y', turns: [2], win: 'cities', cities: 1 });
  ok(cityPlan.problems.length === 0 && cityPlan.items[0].resultRule === 'RiziaDLC.War_Objective_Captured_Pales == true',
    'taking cities asks for the enemy’s cities on the board: ' + cityPlan.items[0].resultRule);
  ok(planWar(sampleMod(), ix, wf, { name: 'X', enemy: 'Y', turns: [2], win: 'cities', cities: 2 }).problems.some(p => p.includes('1 enemy city')),
    'and can’t ask for more cities than the board has');
  const flags3 = { ...wf, unitTypes: [...wf.unitTypes, { name: 'City_Gamma', title: 'Gamma', class: 'City', side: 'RizianArmy', capturedVariable: 'RiziaDLC.G' }, { name: 'City_Delta', title: 'Delta', class: 'City', side: 'RizianArmy', capturedVariable: 'RiziaDLC.D' }] };
  const cm = sampleMod();
  const cop = makeWar(cm, ix, flags3, { name: 'X', enemy: 'Y', turns: [2], win: 'cities', cities: 1 });
  cop.board.cities = [{ tile: '3', unit: 'City_Alpha', side: 'Enemy' }, { tile: '5', unit: 'City_Gamma', side: 'Enemy' }, { tile: '6', unit: 'City_Delta', side: 'Enemy' }];
  ok(planWar(sampleMod(), ix, { ...flags3, operations: flags3.operations.map((o: any, i: number) => i ? o : { ...o, enemyCities: [{ when: '', units: cop.board.cities }] }) }, { name: 'X', enemy: 'Y', turns: [2], win: 'cities', cities: 2 }).items[0].resultRule ===
    '(RiziaDLC.War_Objective_Captured_Pales == true && RiziaDLC.G == true) || (RiziaDLC.War_Objective_Captured_Pales == true && RiziaDLC.D == true) || (RiziaDLC.G == true && RiziaDLC.D == true)',
    'two of three cities: any pair of them');
  ok(compile(cm, ix, null, flags3).problems.filter(p => p.level === 'error').length === 0, 'and that war compiles without errors');
  ok(migrateMod(JSON.parse(JSON.stringify({ ...wm, items: [{ ...wop2, board: undefined, events: undefined }] }))).items[0].board.template === 'Operation_1', 'migrateMod fills a war operation saved without a board');

  // What each phase keeps, and a text told for each phase: the copies per phase, made after the facts; the text's
  // group run once per phase played, reading each phase's copies (run in Lua when a Lua is at hand).
  {
    const pm = structuredClone(wm);
    const op = pm.items.find(i => i.key === wop2.key)!;
    pm.variables.push({ name: 'BridgeMod.PhaseTook', type: 'Boolean', value: 'False', description: '' }, { name: 'BridgeMod.PhaseWhere', type: 'String', value: '', description: '' });
    pm.items.push({ ...newItem(pm, typeById('facts')!, 'The phase'), facts: [{ flag: 'BridgeMod.PhaseTook', mode: 'mirror', rule: 'RiziaDLC.War_Objective_Captured_Pales == true', rows: [], otherwise: '', value: '', join: 'and' }] });
    op.keeps = [{ item: 'BridgeMod.PhaseTook' }, { item: 'BridgeMod.PhaseWhere' }];
    const pp = warFacts(pm, op).phases.name;
    const cx = { ...newItem(pm, typeById('codex')!, 'The Iron Gate War'), topic: (ix.entities.CodexTopicData ?? [])[0]?.name ?? '', unlock: 'start' };
    cx.assembly = { text: { written: '', parts: [
      { id: 'a', para: false, choices: [{ id: 'a1', rule: '', text: 'A war in two phases.' }] },
      { id: 'g', para: true, choices: [], each: { op: op.key, pick: 'all', para: false, parts: [
        { id: 'g1', para: false, choices: [{ id: 'g11', rule: 'BridgeMod.PhaseTook == true', text: `Phase {${pp}:R} took {BridgeMod.PhaseWhere}.` }, { id: 'g12', rule: '', text: `Phase {${pp}:R} took nothing` }] },
        { id: 'g2', para: false, choices: [{ id: 'g21', rule: 'BridgeMod.PhaseTook == false', text: '.' }] }] } },
      { id: 'h', para: true, choices: [], each: { op: op.key, pick: 'last', para: false, parts: [
        { id: 'h1', para: false, choices: [{ id: 'h11', rule: 'BridgeMod.PhaseTook == true', text: 'The last gain came in phase {' + pp + '}.' }] }] } },
    ] } };
    pm.items.push(cx);
    const po = compile(pm, ix, null, wf);
    const perr = po.problems.filter(p => p.level === 'error').map(p => p.text);
    ok(perr.length === 0, 'a text told for each phase compiles: ' + perr.join(' / '));
    const vars = po.files._Variables.items.map((v: any) => v.name);
    const kf = keptFlagBase(pm, op);
    ok(['BridgeMod.PhaseTook_P1', 'BridgeMod.PhaseTook_P2', 'BridgeMod.PhaseWhere_P2', `${kf}1`, `${kf}2`].every(n => vars.includes(n))
      && po.files._Variables.items.find((v: any) => v.name === 'BridgeMod.PhaseWhere_P1')?.type === 'String', 'each kept item has a copy per phase, of its type, and each phase a kept flag');
    const cis = po.files.ConditionalInstructionData.items;
    const keep = cis.find((c: any) => c.NameInDatabase === `${op.key}_Keep`);
    const krows = keep?.ConditionalInstructionProperties.ConditionalInstructions ?? [];
    ok(krows.length === 2 && krows[1].Condition === `${pp} == 2 && ${kf}2 == false` && krows[1].Instruction.includes('Variable["BridgeMod.PhaseTook_P2"] = Variable["BridgeMod.PhaseTook"]') && krows[1].Instruction.endsWith(`Variable["${kf}2"] = true`),
      'when a phase has ended, its kept items are copied once: ' + JSON.stringify(krows[1]));
    const facts = cis.findIndex((c: any) => c.NameInDatabase === pm.items.find(i => i.type === 'facts' && i.title === 'The phase')!.key);
    const text = cis.findIndex((c: any) => c.NameInDatabase === `${cx.key}_Text_text`);
    ok(facts >= 0 && facts < cis.indexOf(keep) && cis.indexOf(keep) < text, 'the copies are made after the facts, and the text told over the phases after the copies');
    const lua = cis[text].ConditionalInstructionProperties.ConditionalInstructions[0].Instruction as string;
    ok(/for kk = 1, 2 do k = kk( g\d+M = \{\})? if Variable\["[^"]+" \.\. k\] == true then/.test(lua) && lua.includes(`"${kf}" .. k`) && lua.includes('Variable["BridgeMod.PhaseTook_P" .. k] == true') && lua.includes('for kk = 2, 1, -1 do') && lua.includes('if said > before then break end'),
      'the group runs once per phase played, reading that phase’s copies; “the last” stops at the last phase it tells');
    try {
      const slot = lua.match(/^Variable\["([^"]+)"\]/)![1];
      const run = (state: string) => execFileSync('lua', ['-e', `Variable = {${state}}\n${lua}\nio.write(Variable["${slot}"])`]).toString();
      const two = run(`["${kf}1"] = true, ["${kf}2"] = true, ["BridgeMod.PhaseTook_P1"] = true, ["BridgeMod.PhaseWhere_P1"] = "Alpha", ["BridgeMod.PhaseTook_P2"] = false, ["BridgeMod.PhaseWhere_P2"] = ""`);
      ok(two === 'A war in two phases.\n\nPhase I took Alpha. Phase II took nothing.\n\nThe last gain came in phase 1.', 'in Lua: every phase played in order, Roman numerals, the last one that says something: ' + JSON.stringify(two));
      ok(runsOn('.') && runsOn(', and') && !runsOn('and') && !runsOn('{X}'), 'a part that starts with punctuation runs on with no space');
      const one = run(`["${kf}1"] = false, ["${kf}2"] = true, ["BridgeMod.PhaseTook_P2"] = true, ["BridgeMod.PhaseWhere_P2"] = "Beta"`);
      ok(one === 'A war in two phases.\n\nPhase II took Beta.\n\nThe last gain came in phase 2.', 'a phase not played is left out: ' + JSON.stringify(one));
    } catch (e: any) { console.log('skip the Lua run (no lua):', e.message.split('\n')[0]); }
    // Shared tests: written once, read lazily, the same text as with every rule written out; in a group asked again
    // for each phase.
    {
      const long = '(T.Aim == "Zille" && T.GainedZille == true || T.Aim == "Isor" && T.GainedIsor == true)';
      // T.Never is nil: "nil > 3" is an error in Lua, so this test must only be read where its rule would read it
      const never = '(T.Never > 3 && T.Aim == "Nowhere" && T.GainedNowhere == true)';
      const parts: TextParts = { written: '', parts: [
        { id: 's1', para: true, choices: [{ id: 's11', rule: `T.Lib == true && ${long}`, text: 'Taken.' }, { id: 's12', rule: `T.Lib == true && !${long}`, text: 'Missed.' }] },
        { id: 's2', para: false, choices: [{ id: 's21', rule: `T.Lib == false && ${long}`, text: 'Held.' }, { id: 's22', rule: `T.HasNever == true && ${never}`, text: 'Never.' }] },
        { id: 's3', para: false, choices: [{ id: 's31', rule: `${long} && T.Count >= 2`, text: 'Twice.' }, { id: 's32', rule: `T.HasNever == true && T.Count > 5 && ${never}`, text: 'Never.' }] },
        { id: 's4', para: true, choices: [{ id: 's41', rule: '', text: 'Phases:' }] },
        { id: 's5', para: false, choices: [{ id: 's51', rule: '', text: '' }], each: { op: op.key, pick: 'all', para: false, parts: [
          { id: 's6', para: false, choices: [{ id: 's61', rule: 'BridgeMod.PhaseTook == true && (BridgeMod.PhaseWhere == "Alpha" || BridgeMod.PhaseWhere == "Beta")', text: 'won {BridgeMod.PhaseWhere}' },
            { id: 's62', rule: 'BridgeMod.PhaseTook == false && (BridgeMod.PhaseWhere == "Alpha" || BridgeMod.PhaseWhere == "Beta")', text: 'lost {BridgeMod.PhaseWhere}' }] }] } },
      ] };
      const plain = partsLua(parts, r => exprLua(r), pm);
      const shared = partsLua(parts, r => exprLua(r), pm, (r, n) => sharedRules(r, () => false, n));
      const once = (shared.match(/T\.GainedZille/g) ?? []).length;
      ok(once === 1 && (shared.match(/T\.Never/g) ?? []).length === 1 && (plain.match(/T\.GainedZille/g) ?? []).length === 4 && /local m\(i\)|local function m\(i\)/.test(shared) && /g1M = \{\}/.test(shared),
        `a test shared by several rules is written once (${once} time(s) in the shared Lua, ${(plain.match(/T\.GainedZille/g) ?? []).length} plain); a group's tests are forgotten each phase`);
      try {
        const states = [
          `["T.Lib"] = true, ["T.Aim"] = "Zille", ["T.GainedZille"] = true, ["T.Count"] = 2`,
          `["T.Lib"] = true, ["T.Aim"] = "Isor", ["T.GainedIsor"] = false, ["T.Count"] = 1`,
          `["T.Lib"] = false, ["T.Aim"] = "Isor", ["T.GainedIsor"] = true, ["T.Count"] = 3`,
          `["T.Lib"] = false, ["T.Aim"] = "Nanta", ["T.Count"] = 0`,
        ].map(st => `${st}, ["${kf}1"] = true, ["${kf}2"] = true, ["BridgeMod.PhaseTook_P1"] = true, ["BridgeMod.PhaseWhere_P1"] = "Alpha", ["BridgeMod.PhaseTook_P2"] = false, ["BridgeMod.PhaseWhere_P2"] = "Beta"`);
        const go = (code: string, st: string) => execFileSync('lua', ['-e', `Variable = {${st}}\nio.write(${code})`]).toString();
        const a = states.map(st => go(plain, st)), b = states.map(st => go(shared, st));
        ok(JSON.stringify(a) === JSON.stringify(b) && b[0] === 'Taken. Twice.\n\nPhases: won Alpha lost Beta' && b[1] === 'Missed.\n\nPhases: won Alpha lost Beta',
          'in Lua the shared tests give the same text as the rules written out, in every case: ' + JSON.stringify(b));
      } catch (e: any) { ok(false, 'the shared tests run in Lua: ' + e.message.split('\n')[0]); }
    }
    // Older saves: the values of an older version copied by name, rows worked out from them, a kept list worked out
    // again for each phase, the war board's names; run in Lua over a SuzerainModdingKit file's values.
    {
      const sm = structuredClone(pm);
      const sop = sm.items.find(i => i.key === op.key)!;
      sm.variables.push({ name: 'BridgeMod.PhaseWords', type: 'String', value: '', description: '' }, { name: 'BridgeMod.Count', type: 'Integer', value: '0', description: '' });
      sm.variables.push({ name: 'BridgeMod.OldShown', type: 'Boolean', value: 'False', description: '' });
      sm.items.push({ ...newItem(sm, typeById('facts')!, 'Words'), facts: [{ flag: 'BridgeMod.PhaseWords', mode: 'list', rule: '', rows: [{ value: 'the pass', rule: 'BridgeMod.PhaseTook == true' }, { value: 'the river', rule: 'BridgeMod.PhaseWhere == "Beta"' }], otherwise: '', value: '', join: 'and' }] });
      sop.keeps.push({ item: 'BridgeMod.PhaseWords' });
      const si = Object.assign(newItem(sm, typeById('saveimport')!, 'Saves of 1.0'), {
        from: 'moddingkit', copy: true,
        rows: [
          { name: warFacts(sm, sop).phases.name, value: 'Old("BridgeMod.State_Done")' },
          { name: `${kf}1`, value: 'Old("BridgeMod.State_Done") >= 1' }, { name: `${kf}2`, value: 'Old("BridgeMod.State_Done") >= 2' },
          { name: 'BridgeMod.PhaseTook_P1', value: 'InList(Old("BridgeMod.Gained1"), "Pales")' }, { name: 'BridgeMod.PhaseTook_P2', value: 'InList(Old("BridgeMod.Gained2"), "Pales")' },
          { name: 'BridgeMod.PhaseWhere_P1', value: 'Part(Part(Old("BridgeMod.History"), ";", 1), ":", 1)' }, { name: 'BridgeMod.PhaseWhere_P2', value: 'Part(Part(Old("BridgeMod.History"), ";", 2), ":", 1)' },
          { name: 'BridgeMod.PhaseWhere', value: 'Part(Old("BridgeMod.Missing"), ";", 1)' }, { name: 'BridgeMod.PhaseTook', value: 'Old("BridgeMod.Missing") > 2' },
          { name: 'BridgeMod.OldShown', value: 'Shown("BridgeMod_News_Old") && !Shown("BridgeMod_News_Never")' },
        ],
        names: [{ old: 'WarFragment_Old_2', now: `${sop.key}_Phase2` }],
      });
      sm.items.push(si);
      const so = compile(sm, ix, null, wf);
      const serr = so.problems.filter(p => p.level === 'error').map(p => p.text);
      ok(serr.length === 0, 'older saves compile: ' + serr.join(' / '));
      const k = (so.kit?.SaveImport?.items ?? [])[0];
      ok(k && k.from === 'moddingkit' && k.set === 'BridgeMod' && k.done === `BridgeMod.Imported_${si.key.replace(/^BridgeMod_/, '')}` && k.names.WarFragment_Old_2 === `${sop.key}_Phase2`
        && so.files._Variables.items.some((v: any) => v.name === k.done && v.type === 'Boolean'), 'kit/SaveImport.json: where, the set, the yes/no (a memory item), the war board names');
      try {
        const old = `["BridgeMod.State_Done"] = 2, ["BridgeMod.Gained1"] = "Pales,Isor", ["BridgeMod.Gained2"] = "", ["BridgeMod.History"] = "Alpha:won;Beta:lost", ["BridgeMod.Count"] = "7", ["BridgeMod.PhaseTook"] = 1, ["BridgeMod.Gone"] = true`;
        const out = execFileSync('lua', ['-e', `Variable = {["BridgeMod.PhaseWhere"] = "kept"}\ndo local __old = {${old}}\nlocal __shown = {["BridgeMod_News_Old"] = true}\n${k.prelude}\n${k.script}\nend\n` +
          `for _, n in ipairs({"${warFacts(sm, sop).phases.name}", "${kf}1", "${kf}2", "BridgeMod.PhaseTook_P1", "BridgeMod.PhaseTook_P2", "BridgeMod.PhaseWhere_P1", "BridgeMod.PhaseWhere_P2", "BridgeMod.PhaseWords_P1", "BridgeMod.PhaseWords_P2", "BridgeMod.Count", "BridgeMod.PhaseTook", "BridgeMod.PhaseWhere", "BridgeMod.OldShown", "${k.done}"}) do io.write(tostring(Variable[n]), "|") end`]).toString();
        ok(out === '2|true|true|true|false|Alpha|Beta|the pass|the river|7|true|kept|true|true|',
          'in Lua: the phases and kept flags from the older count, kept copies from lists and pieces, kept lists worked out again per phase, values copied by name in their types, a row that comes out as nothing, or fails (nil > 2), leaves the item, records the save says were shown, the yes/no: ' + out);
      } catch (e: any) { ok(false, 'older saves run in Lua: ' + e.message.split('\n')[0]); }
      const bad = structuredClone(sm);
      Object.assign(bad.items.at(-1)!, { rows: [{ name: 'Other.Flag', value: 'Old("BridgeMod.X")' }, { name: 'BridgeMod.Count', value: 'Fetch("BridgeMod.X")' }, { name: 'BridgeMod.Count', value: 'InList(Old("BridgeMod.X"))' }] });
      const bt = compile(bad, ix, null, wf).problems.map(p => p.text);
      ok(bt.some(t => t.includes('Other.Flag, which isn’t a memory item of your mod')) && bt.some(t => t.includes('Fetch()')) && bt.some(t => t.includes('InList() takes 2 values, not 1')),
        'rows: a memory item of another set, an unknown call, a call with the wrong count: ' + bt.filter(t => /Row/.test(t)).join(' / '));
    }
    // Rules that can never hold, and cases the ones before cover.
    {
      ok(canHold(['A.X > 3 && A.X < 5']) && !canHold(['A.X > 3 && A.X < 4']) && !canHold(['A.S == "a" && A.S != "a"']) && !canHold(['A.S == "a" && A.S == "b"'])
        && !canHold(['Fn(1) && !Fn(1)']) && canHold(['Fn(1) && !Fn(2)']) && !canHold(['A.B && !A.B']) && canHold(['A.B == true || A.B == false']),
        'canHold: whole numbers, texts, yes/no, other tests as yes/no of their own');
      const L = 'Z.Lib == true', N = 'Z.GN == true', I = 'Z.GI == true';
      ok(JSON.stringify(neverTaken([`${L} && (${N} || ${I}) && ${N}`, `${L} && (${N} || ${I}) && ${I}`, `${L} && (${N} || ${I})`, L, '', 'Z.Other == true'])) === '[2,5]',
        'neverTaken: the case the ones before cover ("the last ferry out of" no port), and every case after one that always holds');
      const nm = structuredClone(pm);
      const n1 = Object.assign(newItem(nm, typeById('news')!, 'The Last Ferry Out of '), { newspaper: 'Newspaper_RoyalHerald', publish: 'rule', rule: 'BridgeMod.PhaseTook == true',
        assembly: { text: { written: 'BridgeMod.PhaseTook == true', parts: [{ id: 'q1', para: true, choices: [
          { id: 'q11', rule: 'BridgeMod.PhaseTook == true', text: 'Taken.' }, { id: 'q12', rule: 'BridgeMod.PhaseTook == true && BridgeMod.PhaseWhere == "Alpha"', text: 'Alpha.' }] }] } } });
      const r1 = Object.assign(newItem(nm, typeById('routine')!, 'Publishes'), { changes: 'if BridgeMod.PhaseTook == true then\nBridgeMod.PhaseWhere = "A";\nelseif BridgeMod.PhaseTook == true && BridgeMod.PhaseWhere == "B" then\nBridgeMod.PhaseWhere = "C";\nend' });
      nm.items.push(n1, r1);
      const no = compile(nm, ix, null, wf);
      const texts = no.problems.map(p => p.text);
      ok(texts.some(t => t.includes('ends with a space, as if a name in it were missing')), 'a title that ends with a space is a warning');
      ok(texts.some(t => t.startsWith('Choice 2 of part 1 of') && t.includes('never taken')), 'a choice the ones before cover is a warning');
      ok(texts.some(t => t.includes('the branch “elseif') && t.includes('never runs')), 'a branch of changes the ones before cover is a warning: ' + texts.filter(t => t.includes('never')).join(' / '));
    }
    // Checks.
    const pbad = structuredClone(pm);
    pbad.items.find(i => i.key === cx.key)!.assembly.text.parts[1].each.op = 'Nope';
    pbad.items.find(i => i.key === op.key)!.keeps.push({ item: 'BridgeMod.Nothing' }, { item: '' });
    const pe = compile(pbad, ix, null, wf).problems.map(p => p.text);
    ok(pe.some(t => t.includes('isn’t one of your war operations')) && pe.some(t => t.includes('“BridgeMod.Nothing”, which isn’t in your story memory')) && pe.some(t => t.includes('names no memory item')),
      'a group of an unknown operation, a kept item not in memory and an empty kept row are errors');
    const pnone = structuredClone(pm); pnone.items.find(i => i.key === op.key)!.keeps = [];
    ok(compile(pnone, ix, null, wf).problems.some(p => p.text.includes('keeps nothing for its phases')), 'a group over an operation that keeps nothing is a warning');
  }
  warStore.current = null;
}

// The main menu look (kit/MainMenuLook.json): a logo in place of SUZERAIN, and a title block under it.
{
  // The layout the runtime makes (MainMenuLookKit.BlockFor and LogoPlace, which MergeTest checks with the same numbers):
  // 3.1's badge, "THE ZILLE WAR" at 44 and "Wleeaf Edition" at 19 of the 160-high band, the logo moved up about 20.
  const both = menuLayout(true, true), none = menuLayout(false, false), only = menuLayout(true, false);
  ok(both.block === 61 && both.titleY === 43 && both.subY === 19 && both.logo.min === 65 && both.logo.h === MENU_LOGO.h, 'menu look: title and line beneath at the band’s bottom, the logo moved up 24: ' + JSON.stringify(both));
  ok(none.block === 0 && none.logo.min === (MENU_BAND.h - MENU_LOGO.h) / 2 && only.block === 38 && only.titleY === 20, 'menu look: with no block the logo stays centred; a title alone is lower: ' + JSON.stringify(only));
  // A PNG's header and chunks, as the check reads them: an alpha channel, a palette with a transparency chunk, none.
  const png = (w: number, h: number, colour: number, chunks: string[] = []) => {
    const b: number[] = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 73, 72, 68, 82];
    for (const v of [w, h]) b.push(v >>> 24, (v >>> 16) & 255, (v >>> 8) & 255, v & 255);
    b.push(8, colour, 0, 0, 0, 0, 0, 0, 0);
    for (const c of [...chunks, 'IDAT']) b.push(0, 0, 0, 0, ...[...c].map(x => x.charCodeAt(0)), 0, 0, 0, 0);
    return new Uint8Array(b);
  };
  ok(pngHasClear(png(10, 10, 6)) === true && pngHasClear(png(10, 10, 3, ['PLTE', 'tRNS'])) === true && pngHasClear(png(10, 10, 2)) === false && pngHasClear(new Uint8Array([1, 2])) === null,
    'menu look: a PNG has clear parts with an alpha channel or a transparency chunk');
  const pic = (name: string, w: number, h: number, colour: number) => ({ name, w, h, data: toBase64(png(w, h, colour)) });
  ok(logoProblems(pic('good', 650, 126, 6)).length === 0 && logoProblems(artImage('havas_courier_logo')).length === 0, 'menu look: a wide logo with a clear background passes');
  const small = logoProblems(pic('small', 200, 40, 6)), tall = logoProblems(pic('tall', 400, 400, 6)), solid = logoProblems(artImage('havas_bridge'));
  ok(small.length === 1 && small[0].includes('soft') && tall.length === 1 && tall[0].includes('smaller to fit') && solid.some(t => t.includes('no clear (transparent) parts')),
    'menu look: a small logo, one of another shape and one with no clear parts are reported: ' + [...small, ...tall, ...solid].join(' / '));
}
if (needIndex('Main menu look: compiled to kit/MainMenuLook.json')) {
  const m = newMod('StoryPack_Rizia');
  m.id = 'look'; m.name = 'Look';
  m.images.push(artImage('havas_courier_logo'));
  const it = Object.assign(newItem(m, typeById('menulook')!), { logo: 'havas_courier_logo', heading: ' THE HAVAS BRIDGE ', subtitle: 'A Story Kit test' });
  m.items.push(it);
  const out = compile(m, ix);
  const looks = out.kit.MainMenuLook?.items ?? [];
  ok(out.errors.length === 0 && JSON.stringify(looks) === JSON.stringify([{ name: it.key, logo: 'mod:look/havas_courier_logo', title: 'THE HAVAS BRIDGE', subtitle: 'A Story Kit test', rules: true }]),
    'menu look: written to kit/MainMenuLook.json, the logo as a mod picture: ' + JSON.stringify(looks) + out.errors.join());
  ok(!out.problems.some(p => p.text.includes('logo')), 'menu look: a good logo needs no warning');
  const bare = structuredClone(m); Object.assign(bare.items[0], { logo: '', heading: '', subtitle: '', rules: false });
  const bo = compile(bare, ix);
  ok(!bo.kit.MainMenuLook && bo.problems.some(p => p.level === 'warning' && p.text.includes('changes nothing')), 'menu look: an empty one writes nothing and says so');
  const titleOnly = structuredClone(m); Object.assign(titleOnly.items[0], { logo: '', subtitle: '', rules: false });
  ok(JSON.stringify(compile(titleOnly, ix).kit.MainMenuLook.items[0]) === JSON.stringify({ name: it.key, title: 'THE HAVAS BRIDGE', rules: false }), 'menu look: only what is set is written');
  const long = structuredClone(m); long.items[0].heading = 'X'.repeat(41);
  const two = structuredClone(m); two.items.push({ ...structuredClone(m.items[0]), id: 'other', key: 'Look_Other' });
  ok(compile(long, ix).errors.some(e => e.includes('at most 40')) && compile(two, ix).problems.some(p => p.text.includes('the last in your list')),
    'menu look: a title over 40 characters is an error; two looks in one mod are reported');
  const solid = structuredClone(m); solid.images.push(artImage('havas_bridge')); solid.items[0].logo = 'havas_bridge';
  ok(compile(solid, ix).problems.some(p => p.level === 'warning' && p.text.includes('no clear (transparent) parts')), 'menu look: a logo with no clear parts is a warning');
  ok(familyOf('menulook')?.id === 'story', 'menu look: listed with the story’s types');
}

// Pictures: uploaded PNGs, a newspaper of the mod, a picture in an article and a new map place.
if (needIndex('Pictures: uploaded PNGs, a newspaper of the mod, a picture in an article and…')) {
  ok(typeof pngSize(new Uint8Array([1, 2, 3])) === 'string' && (pngSize(fromBase64(artImage('havas_bridge').data)) as any).w === 1024, 'pngSize reads the header and refuses what isn’t a PNG');
  ok(imageName('Mein Bild (2).PNG') === 'Mein_Bild_2' && imageName('...png') === 'picture', 'a picture’s name from its file name');
  const am = sampleMod();
  const added = addImage(am, 'havas bridge.png', fromBase64(artImage('havas_bridge').data));
  ok(added === 'havas_bridge_2' && am.images.length === 5, 'an upload with a name in use gets a free one');
  ok(addImage(am, 'Havas Bridge.png', fromBase64(artImage('havas_bridge').data)) === 'Havas_Bridge_3', 'names that differ only in capitals are one name (the game runs on Windows)');
  am.images.pop();
  {
    // an older project with both: each keeps its own file, and what shows it follows
    const old = sampleMod(), art = old.items.find(i => i.type === 'news' && i.picture)!;
    old.images.push({ ...old.images.find(i => i.name === art.picture)!, name: art.picture.toUpperCase(), data: 'AAAA' });
    const was = art.picture; art.picture = was.toUpperCase();
    const oo = compile(old, ix), names = Object.keys(oo.images);
    ok(names.includes(was) && names.includes(was.toUpperCase() + '_2') && !names.includes(was.toUpperCase()) && oo.images[was.toUpperCase() + '_2'] === 'AAAA', 'two pictures whose names differ only in capitals go out as two files: ' + names);
    ok(JSON.stringify([oo.files, oo.kit]).includes(`mod:${old.id}/${was.toUpperCase()}_2"`) && !JSON.stringify([oo.files, oo.kit]).includes(`mod:${old.id}/${was.toUpperCase()}"`) && !oo.errors.length, 'and the article shows its own: ' + oo.errors);
  }
  let refused = '';
  try { addImage(am, 'notes.png', new TextEncoder().encode('hello')); } catch (e: any) { refused = e.message; }
  ok(refused.includes('isn’t a PNG'), 'a file that isn’t a PNG is refused: ' + refused);
  const po = compile(sampleMod(), ix);
  ok(po.problems.length === 0, 'the sample with pictures compiles cleanly: ' + po.problems.map(p => p.text).join(' / '));
  const paper = po.files.NewsCategoryData.items.find((n: any) => n.NameInDatabase === 'BridgeMod_TheHavasCourier')?.NewsCategoryProperties;
  ok(paper?.NewspaperLogoImagePath === 'mod:bridge-mod/havas_courier_logo' && paper.ButtonSelectedImagePath === 'mod:bridge-mod/havas_courier_button_selected' && paper.IsNewspaperDisabledCondition === '',
    'a newspaper: its pictures as mod: keys');
  ok(po.files.NewsData.items.find((n: any) => n.NameInDatabase === 'BridgeMod_FirstCartsCross').NewsProperties.Newspaper === 'BridgeMod_TheHavasCourier'
    && JSON.stringify(po.kit.NewsPicture.items) === '[{"name":"BridgeMod_FirstCartsCross","image":"mod:bridge-mod/havas_bridge"}]', 'an article in it, with its picture in kit/NewsPicture.json');
  const place = po.files.MapTokenData.items.find((n: any) => n.NameInDatabase === 'BridgeMod_TheOldBridge');
  ok(place.MapTokenProperties.ImagePath === 'mod:bridge-mod/havas_bridge' && place.MapTokenProperties.IsTokenEnabled === false && place.MapTokenProperties.Type === 'Event'
    && JSON.stringify(po.kit.MapPlace.items) === '[{"name":"BridgeMod_TheOldBridge","base":"Rizia_City_Havas","east":0.04,"north":-0.03,"kind":"Event"}]', 'a map place: its record and kit/MapPlace.json');
  ok(po.files.ConversationData.items.some((c: any) => JSON.stringify(c).includes('BridgeMod_TheOldBridge')), 'a conversation can be placed at the new place');
  const onEvent = sampleMod();
  onEvent.items.push({ id: 'evst', type: 'mapstatus', key: 'BridgeMod_OnTheOldBridge', autoKey: false, title: 'Closed', place: 'BridgeMod_TheOldBridge', text: 'Closed for repairs.',
    icon: 'Icons/ui_icon_construction', color: 'Default', show: 'start', rule: '', progress: false, turns: 2, onFull: '', onAdd: '', onRemove: '' } as any);
  ok(compile(onEvent, ix).errors.some(e => e.includes('no statuses on an event place')), 'a status on an event place is refused (the game never shows it)');
  const files = modFiles(sampleMod(), po);
  ok(files['images/havas_bridge.png'] instanceof Uint8Array && (files['images/havas_bridge.png'] as Uint8Array).length === fromBase64(artImage('havas_bridge').data).length
    && JSON.parse(files['project.modkit.json'] as string).images.length === 4, 'the mod folder has images/*.png, and the project keeps the pictures');
  const without = sampleMod(); without.images = without.images.filter(i => i.name !== 'havas_bridge');
  const wo = compile(without, ix);
  ok(wo.problems.filter(p => p.level === 'error' && p.text.includes('“havas_bridge”, which isn’t uploaded')).length === 2, 'a picture that isn’t uploaded is an error where it is used');
  const squeezed = sampleMod(); squeezed.items.find(i => i.type === 'newspaper')!.logo = 'havas_bridge';
  ok(compile(squeezed, ix).problems.some(p => p.level === 'warning' && p.text.includes('the masthead is 1600×285')), 'a picture of the wrong shape is a warning');
  const far = sampleMod(); const mp = far.items.find(i => i.type === 'mapplace')!; mp.east = 0; mp.north = 0; mp.base = 'Nowhere';
  const fo = compile(far, ix).problems.map(p => p.text).join(' / ');
  ok(fo.includes('“Nowhere” isn’t a place') && fo.includes('right on top'), 'a map place needs a game place to copy: ' + fo);
  const hidden = sampleMod(); hidden.items[0].options[0].effects = hidden.items[0].options[0].effects.replace('EnableToken("BridgeMod_TheOldBridge");', '');
  ok(compile(hidden, ix).problems.some(p => p.text.includes('no change shows it')), 'a hidden place nothing shows is a warning');
  ok(parseChanges('EnableToken("BridgeMod_TheOldBridge");')?.[0]?.act === 'showplace', 'show map place reads as a change row');

  // A map paint: kit/MapPaint.json, its checks, and the preview's picture.
  const pm = sampleMod();
  pm.items.push({ ...newItem(pm, typeById('mappaint')!, 'North Painted'), layer: 'MapLayer_Zille_Brenas', regions: 'havas_bridge', when: 'BaseGame.Test == true',
    parts: [{ name: 'North', index: 1, when: '', tiles: '' }, { name: 'South', index: 2, when: 'RiziaDLC.Resources_Budget > 2', tiles: '' }], band: true, bandColour: '#f28434', bandWidth: 5, bandWhen: '' });
  const pmo = compile(pm, ix);
  const kp = pmo.kit.MapPaint?.items?.[0];
  ok(kp?.name === 'BridgeMod_NorthPainted' && kp.layer === 'MapLayer_Zille_Brenas' && kp.regions === 'mod:bridge-mod/havas_bridge' && kp.parts.length === 2 && kp.parts[1].when.includes('Budget')
    && kp.band?.width === 5 && kp.fill === 'layer' && !('heldTiles' in kp) && !('offset' in kp), 'a map paint goes to kit/MapPaint.json: ' + JSON.stringify(kp));
  // A paint moved off the layer's picture (the world map's Kreleck isles lie west of its small Zille layer).
  const pmv = structuredClone(pm); Object.assign(pmv.items.at(-1)!, { layer: 'MapLayer_World_Zille_Rizia', offsetX: -64, offsetY: 0, fill: 'average' });
  const mv = compile(pmv, ix);
  ok(JSON.stringify(mv.kit.MapPaint?.items?.[0]?.offset) === '{"x":-64,"y":0}' && mv.errors.length === 0, 'a moved paint keeps its offset: ' + JSON.stringify(mv.kit.MapPaint?.items?.[0]?.offset) + mv.errors.join('; '));
  Object.assign(pmv.items.at(-1)!, { fill: 'layer', offsetY: 5000 });
  const mvw = compile(pmv, ix).problems.map(p => p.text).join(' / ');
  ok(mvw.includes('“Moved up by” must be') && mvw.includes('A moved paint in the layer’s own colours'), 'an offset out of range, and the layer’s colours on a moved paint, are checked: ' + mvw);
  const pbad = sampleMod();
  pbad.items.push({ ...newItem(pbad, typeById('mappaint')!, 'Bad Paint'), layer: 'MapLayer_Nowhere', regions: '', fill: 'colour', colour: 'green', parts: [{ name: 'A', index: 300, when: '', tiles: '3, 4' }] });
  const pb = compile(pbad, ix).problems.map(p => p.text).join(' / ');
  ok(pb.includes('isn’t a map layer') && pb.includes('no region picture') && pb.includes('“green”') && pb.includes('1 to 255') && pb.includes('follows no war'),
    'a map paint\'s layer, picture, colour, red values and war are checked: ' + pb);
  const parts = new Uint8Array([1, 1, 2, 2]);
  const pv = paintPreview(parts, 4, 1, new Set([1]), [10, 20, 30], { r: 1, g: 2, b: 3, width: 1 });
  ok(pv[0] === 10 && pv[4] === 10 && pv[8] === 1 && pv[11] === 255 && pv[12] === 120, 'the preview paints part 1, puts the band next to it and shows part 2 faint');
}

// War maps of the mod: neighbours from the outlines, the board on the map, the kit files.
if (needIndex('War maps of the mod: neighbours from the outlines, the board on the map, the…')) {
  const sq = (x: number, y: number): [number, number][] => [[x, y], [x + 0.25, y], [x + 0.25, y + 0.5], [x, y + 0.5]];
  const tiles = [newMapTile('A', sq(0, 0)), newMapTile('B', sq(0.25, 0)), newMapTile('C', sq(0.25, 0.5)), newMapTile('D', sq(0.75, 0.5))];
  const nb = autoNeighbours(tiles, 1.5);
  ok(nb.A.join() === 'B' && nb.B.join() === 'A,C' && nb.C.join() === 'B' && nb.D.join() === '', 'war map: tiles sharing a border are neighbours; a corner or a gap is not: ' + JSON.stringify(nb));
  const wf = warFixture();
  const v = sampleMapWar(ix, wf, true);
  const vo = compile(v, ix, null, wf);
  ok(vo.errors.length === 0, 'the sample war on a mod map compiles: ' + vo.errors.join(' / '));
  const km = vo.kit.WarMap?.items?.[0], ko = vo.kit.WarOperation?.items?.[0];
  ok(km?.name === 'IronValley_TheIronGateValley' && km.image === 'mod:iron-valley/valley_map' && km.tiles.length === 12 && !km.camera, 'the map goes to kit/WarMap.json: ' + JSON.stringify(km && { ...km, tiles: km.tiles.length }));
  ok(km?.tiles.find((t: any) => t.name === 'V7')?.neighbours.join() === 'V11,V3,V6,V8', 'tile V7 has its four neighbours: ' + km?.tiles.find((t: any) => t.name === 'V7')?.neighbours);
  ok(ko?.map === km?.name && !('template' in ko) && !ko.tiles, 'the operation names the map (and no game template), and takes the map\'s tiles: ' + JSON.stringify(ko && { map: ko.map, template: ko.template, tiles: ko.tiles }));
  ok(ko?.tileSetups?.[0]?.tiles.some((t: any) => t.tile === 'V8' && t.owner === 'Enemy'), 'the enemy\'s tiles are set up on the map');
  ok(Object.keys(modFiles(v, vo)).includes('images/valley_map.png'), 'the map picture is written to the mod');
  const bw = boardWar(wf, v, ko ? MAP_PREFIX + km.name : '')!;
  ok(bw.map.tiles.length === 12 && bw.operations.some(o => o.operation === MAP_PREFIX + km.name) && bw.unitTypes.length === wf.unitTypes.length, 'the board of a mod map is the map\'s tiles, with the game\'s unit types');
  const op = v.items.find(i => i.type === 'warop')!;
  ok(boardProblems(bw, op.board).filter(p => p.level === 'error').length === 0, 'the board on the mod map has no problems: ' + boardProblems(bw, op.board).map(p => p.text).join(' / '));
  // Problems in plain words.
  const broken = structuredClone(v);
  const bm = broken.items.find(i => i.type === 'warmap')!;
  bm.tiles[1].name = bm.tiles[0].name; bm.tiles[2].shape = [[0, 0], [0.1, 0]]; bm.tiles[3].neighbours.push('Nowhere'); bm.picture = '';
  bm.tiles[4].shape = bm.tiles[4].shape.map(([x, y]: [number, number], k: number) => [x, k === 0 ? 1.0002 : y]);
  const bt = compile(broken, ix, null, wf).problems.map(p => p.text).join(' / ');
  ok(bt.includes('Two tiles are called') && bt.includes('has no outline') && bt.includes('no tile Nowhere') && bt.includes('It has no picture') && bt.includes('past the edge of the picture'), 'war map problems: ' + bt);
  const gone = structuredClone(v); gone.items = gone.items.filter(i => i.type !== 'warmap');
  ok(compile(gone, ix, null, wf).problems.some(p => p.text.includes('isn’t in your mod any more')), 'an operation on a deleted map is an error');
  // Without the war index: a board on the mod's own map needs none, so the mod compiles to the same files (the tiles
  // the player holds at the start included); only the game's unit types on it go unchecked, and the check says so.
  const saved = warStore.current; warStore.current = null;
  const vn = compile(v, ix, null, null);
  warStore.current = saved;
  const same = (a: any, b: any) => JSON.stringify(a) === JSON.stringify(b);
  ok(vn.errors.length === 0 && same(vn.files, vo.files) && same(vn.kit, vo.kit), 'a mod map\'s war compiles to the same files without the war index: '
    + vn.errors.join(' / ') + Object.keys(vo.files).filter(f => !same(vn.files[f], vo.files[f])).join(', ') + Object.keys(vo.kit).filter(f => !same(vn.kit[f], vo.kit[f])).join(', '));
  const held = vo.files._Variables.items.find((x: any) => x.name.endsWith('_TilesHeld'));
  ok(held && Number(held.value) > 0 && vn.files._Variables.items.find((x: any) => x.name === held.name)?.value === held.value, 'the tiles held at the start are counted without the war index too: ' + held?.value);
  ok(vn.warnings.some(w => w.includes('game’s unit types on the board can’t be checked')) && !vn.warnings.some(w => w.includes('so the board can’t be checked')),
    'without the war index the check says what it can’t check (the game’s units), not that the board can’t be checked: ' + vn.warnings.join(' / '));
  const nb0 = boardWar(null, v, MAP_PREFIX + km.name)!;
  ok(nb0 && nb0.map.tiles.length === 12 && nb0.unitTypes.length === 0, 'a mod map\'s board stands without the war index, with no game unit types');
  ok(boardWar(null, v, 'Operation_Pales_1') === null, 'a board on the Pales map still needs the war index');
  const pick = (typeById('objective')!.parts.flatMap(p => p.fields).find(f => f.key === 'tile') as any).source(ix, v);
  ok(pick.some((t: any) => t.value === 'V7'), 'objective tiles include the mod map\'s tiles');
}

// ===================== Story types, scene order and endings (milestone 5) =====================
if (needIndex('Story types, scene order and endings (milestone 5)')) {
  // A small made-up epilogue: an instruction at its start, a narrator line, End().
  const fpI = (x: string) => fpNode('FlowInstruction', '', '', '', x);
  const narrator = ix.entities.CharacterData.find((c: any) => c.name === 'Narrator');
  const edx: DxFile = {
    stamp: 'test', format: 1, pack: 'StoryPack_Rizia', players: [playerOf(ix, 'StoryPack_Rizia')!.id],
    conversations: [{ name: '$epilogue:StoryPack_Rizia', kind: 'epilogue', title: 'Epilogue', subtitle: '', token: '', dialogue: 'Rizia/Epilogue', root: 'EP' }],
    dialogues: [{ root: 'EP', nodes: [
      { id: 'E1', k: 'do', x: 'UnlockAchievement("X");', o: [['E2']], st: 1, f: fpI('UnlockAchievement("X");') },
      { id: 'E2', k: 'line', s: narrator.id, t: 'Years passed.', o: [['E3']], f: fpNode('FlowDialogueFragment', narrator.id, 'Years passed.', '', '') },
      { id: 'E3', k: 'do', x: 'End();', o: [[]], ex: 1, f: fpI('End();') },
    ] }],
    entities: [],
  };
  const story = sampleStory(ix);
  const so = compile(story, ix, edx);
  const r5 = (file: string, name: string) => so.files[file]?.items.find((i: any) => i.NameInDatabase === name);
  console.log('story problems', so.problems);
  ok(so.problems.length === 0, 'the sample story (every milestone 5 type) compiles with no problems: ' + so.problems.map(p => p.text).join(' / '));
  for (const f of ['BillData', 'TokenStatusEffectData', 'PagedDecisionPanelData', 'MultipleChoicePageData', 'MultipleChoiceOptionData', 'CarouselChoicePageData', 'CarouselChoiceOptionData', 'CodexEntryData', 'SummarySegmentData'])
    ok(so.files[f]?.items.length > 0 && so.files[f].items.every((r: any) => shape(f, r).length === 0 && /^0xA7E5[0-9A-F]{12}$/.test(r.Id)),
      `${f}: same fields as the game's own records: ` + so.files[f]?.items.flatMap((r: any) => shape(f, r)).join('; '));

  // Bill
  const bl = r5('BillData', 'HavasTreaty_TheHavasTreatyAct');
  ok(bl.BillProperties.SignVariables === 'HavasTreaty.Ratified = true;' && bl.BillProperties.IsVetoDisabledCondition === 'false' && bl.BillProperties.HubTitle === 'The Havas Treaty Act'
    && bl.AssignedTokenProperties.AssignedToken === 'Rizia_City_Havas' && bl.Path === 'Rizia/Bills/Havas Treaty', 'bill: sign and veto, an open veto, token, path');
  ok(so.files._GameFlow.items[0].$steps.some((s: any) => s.add.includes('HavasTreaty_TheHavasTreatyAct') && s.with === 'Turn01_EnT_CouncilBriefing'), 'bill placed in the schedule');
  ok(JSON.stringify(parseChanges('EnableBill("A");\nShowPagedDecisionsPanel("B");\nEnableCodexEntry("C");')?.map(r => r.act)) === '["bill","panel","codex"]', 'change rows: send a bill, open a choice panel, unlock a codex entry');

  // Map place status
  const st = r5('TokenStatusEffectData', 'HavasTreaty_BridgeWorks').TokenStatusEffectProperties;
  const show = r5('ConditionalInstructionData', 'HavasTreaty_BridgeWorks_Show').ConditionalInstructionProperties;
  ok(st.ImagePath === 'Icons/ui_icon_construction' && st.ImageColorString === 'OrangeMild' && st.ProgressPercentage === 0 && st.OnAddStatusEffectInstruction === 'ScheduleProgress("HavasTreaty_BridgeWorks", 2);'
    && st.OnProgressCompletedInstruction === 'HavasTreaty.BridgeOpen = true;', 'status: icon, colour, a progress bar scheduled when it is added');
  ok(show.CheckPerStoryFragment && show.ConditionalInstructions.length === 2 && show.ConditionalInstructions[0].Instruction.startsWith('AddTokenStatusImmediately("Rizia_City_Havas", "HavasTreaty_BridgeWorks");')
    && show.ConditionalInstructions[1].Condition === 'HavasTreaty.Status_BridgeWorks == true && !(HavasTreaty.Ratified == true)', 'status: added while its rule holds, taken off when it stops');

  // Choice panel
  const pp = r5('PagedDecisionPanelData', 'HavasTreaty_TermsOfTheTreaty').PagedDecisionPanelProperties;
  ok(pp.Pages.join() === 'HavasTreaty_TermsOfTheTreaty_Page1,HavasTreaty_TermsOfTheTreaty_Page2,HavasTreaty_TermsOfTheTreaty_Page3' && pp.PanelBarVariable === 'HavasTreaty.Goodwill' && pp.PanelCounterVariable === 'HavasTreaty.Concessions'
    && pp.PagedDecisionPanelOnFinish === '', 'choice panel: pages, bar, counter, no next panel');
  {
    const nx = structuredClone(story), panel = nx.items.find(i => i.type === 'choicepanel')!;
    panel.next = 'Panel_Budget';
    const out = compile(nx, ix);
    ok(out.files.PagedDecisionPanelData?.items.find((i: any) => i.NameInDatabase === panel.key)?.PagedDecisionPanelProperties.PagedDecisionPanelOnFinish === 'Panel_Budget'
      && !out.problems.some(p => p.text.includes('Panel_Budget')), 'choice panel: “then open” names the next panel (the game reads that field as a panel, not as changes)');
    panel.next = 'NoSuchPanel';
    ok(compile(nx, ix).problems.some(p => p.level === 'error' && p.text.includes('NoSuchPanel')), 'choice panel: an unknown next panel is an error');
  }
  const p1 = r5('MultipleChoicePageData', 'HavasTreaty_TermsOfTheTreaty_Page1').MultipleChoicePageProperties, p2 = r5('MultipleChoicePageData', 'HavasTreaty_TermsOfTheTreaty_Page2').MultipleChoicePageProperties;
  const p3 = r5('CarouselChoicePageData', 'HavasTreaty_TermsOfTheTreaty_Page3').CarouselChoicePageProperties;
  ok(p1.MinimumChoiceCount === 1 && p1.MaximumChoiceCount === 1 && p2.MinimumChoiceCount === 1 && p2.MaximumChoiceCount === 2 && p3.ImagePath === 'mod:havas-treaty/havas_dusk' && p3.Options.length === 2,
    'choice panel pages: pick one, tick 1 to 2, a carousel with a picture');
  ok(r5('MultipleChoiceOptionData', 'HavasTreaty_TermsOfTheTreaty_Page1_Option1').MultipleChoiceOptionProperties.PanelBarIncrement === 1 && r5('CarouselChoiceOptionData', 'HavasTreaty_TermsOfTheTreaty_Page3_Option2').CarouselChoiceOptionProperties.Description.startsWith('Faster'), 'choice panel options');

  // Codex entry
  const cx = r5('CodexEntryData', 'HavasTreaty_TheHavasTreaty').CodexEntryProperties;
  ok(cx.Category === 'CodexCategory_History' && cx.Topic === 'CodexTopic_History_ImportantEvents' && cx.IsEnabledVariable === 'HavasTreaty.Codex_TheHavasTreaty' && cx.ImagePath === 'mod:havas-treaty/treaty_seal' && cx.Keywords.join() === 'Havas Treaty',
    'codex entry: topic and its category, picture, keywords, its unlock flag');
  ok(so.files._Variables.items.some((v: any) => v.name === 'HavasTreaty.Codex_TheHavasTreaty' && v.value === 'False'), 'codex entry: locked until a change unlocks it');

  // Foreign relation
  const lv = r5('ConditionalInstructionData', 'HavasTreaty_WehlenRemembers_Level').ConditionalInstructionProperties;
  const sd = r5('ConditionalInstructionData', 'HavasTreaty_WehlenRemembers_Standing').ConditionalInstructionProperties;
  ok(lv.Priority === -1 && lv.CheckPerStoryFragment && lv.ConditionalInstructions[0].Instruction.startsWith('UpdateCountryRelationship("Rizia_Country_Wehlen", "Friendly");')
    && lv.ConditionalInstructions[0].Instruction.includes('RiziaDLC.CountryRelation_Wehlen_Friendly = true;') && lv.ConditionalInstructions[0].Instruction.includes('RiziaDLC.CountryRelation_Wehlen_Hostile = false;'), 'relation: the level while a rule holds, after the game\'s own, with the game\'s flags in step');
  ok(sd.Priority === 1 && sd.ConditionalInstructions[0].Instruction.startsWith('RiziaDLC.Diplomacy_Wehlen_NegotiatingPower += 2;') && sd.ConditionalInstructions[1].Instruction === 'RiziaDLC.Diplomacy_Wehlen_NegotiatingPower = 2;', 'relation: a one-time shift and a floor of the standing');

  // Lasting changes: a recounted number goes into the game's recount; another is applied and reversed.
  const rc = recountOf(ix, 'StoryPack_Rizia', 'RiziaDLC.Country_HouseAzaro');
  ok(rc?.calc.name === 'Calculation_Relations_Houses' && rc.bucket === 'HouseOpinions_DecreesSeven', 'lasting: House Azaro is recounted after every scene; a new cause goes in its last bucket');
  const bucket = so.files.ConditionalInstructionData.items.find((i: any) => i.NameInDatabase === 'HouseOpinions_DecreesSeven');
  ok(bucket?.$patch && JSON.stringify(bucket.ConditionalInstructionProperties.$append.ConditionalInstructions) === '[{"Condition":"HavasTreaty.Signed == true","Instruction":"RiziaDLC.Country_HouseAzaro += 2;"}]', 'lasting: one more row in the bucket');
  const ap = r5('ConditionalInstructionData', 'HavasTreaty_GoodwillHolds_Apply').ConditionalInstructionProperties.ConditionalInstructions;
  ok(ap.length === 2 && ap[0].Instruction.startsWith('HavasTreaty.Goodwill += 1;') && ap[1].Instruction.startsWith('HavasTreaty.Goodwill -= 1;'), 'lasting: a number nothing recounts is changed and changed back');
  // Held at a value: a row that sets the recounted number, after the game's own; a number nothing recounts can't be held.
  const held = structuredClone(story);
  Object.assign(held.items.find(i => i.key === 'HavasTreaty_AzaroLikesTheBridge')!, { mode: 'set', amount: -1 });
  const ho = compile(held, ix, edx);
  const hb = ho.files.ConditionalInstructionData.items.find((i: any) => i.NameInDatabase === 'HouseOpinions_DecreesSeven');
  ok(ho.errors.length === 0 && JSON.stringify(hb.ConditionalInstructionProperties.$append.ConditionalInstructions) === '[{"Condition":"HavasTreaty.Signed == true","Instruction":"RiziaDLC.Country_HouseAzaro = -1;"}]', 'lasting held at a value: a row that sets it: ' + ho.errors.join(' / '));
  Object.assign(held.items.find(i => i.key === 'HavasTreaty_GoodwillHolds')!, { mode: 'set', amount: 2 });
  ok(compile(held, ix, edx).errors.some(e => e.includes('can’t be held at a value')), 'lasting: a number nothing recounts can’t be held at a value');
  const ix5 = structuredClone(ix); ix5.format = 5; for (const e of ix5.entities.ConditionalInstructionData) { delete e.resets; delete e.every; }
  ok(compile(story, ix5, edx).problems.some(p => p.text.includes('older than this editor')), 'lasting: an index without recount facts is reported');

  // Ending: last scene, epilogue lines, summary lines.
  const last = r5('ConversationData', 'HavasTreaty_LastWord');
  const lastStep = so.files._GameFlow.items[0].$steps.find((s: any) => s.add.includes('HavasTreaty_LastWord'));
  ok(last.StoryFragmentProperties.StoryFragmentCondition === 'HavasTreaty.Signed == true' && lastStep?.with === 'Turn11_Ending_Coup_HouseFallouts', 'ending: its last scene comes in the last step, only in this ending: ' + JSON.stringify(lastStep));
  const seg = r5('SummarySegmentData', 'HavasTreaty_TheBridgeBuilder_Summary2').SummarySegmentProperties;
  const sum = so.files.SummaryData?.items[0];
  ok(seg.SegmentConditions[0].Condition === 'HavasTreaty.Signed == true && HavasTreaty.BridgeOpen == true' && sum?.NameInDatabase === 'Rizia_Summary'
    && sum.SummaryProperties.$append.Segments.join() === 'HavasTreaty_TheBridgeBuilder_Summary1,HavasTreaty_TheBridgeBuilder_Summary2', 'ending: summary lines, added to the story\'s summary');
  const ep = so.files._ConversationEdits.items.find((o: any) => o.conversation === '$epilogue:StoryPack_Rizia');
  const epLines = ep?.nodes.filter((n: any) => n.$type === 'FlowDialogueFragment' && n.Speaker === narrator.id);
  const epAnswers = ep?.nodes.filter((n: any) => n.$type === 'FlowDialogueFragment' && n.Speaker !== narrator.id);
  ok(epAnswers?.length === 2 && epAnswers.every((n: any) => n.MenuText), 'ending: each epilogue line has an answer to click (the epilogue has no Continue button): ' + JSON.stringify(epAnswers?.map((n: any) => n.MenuText)));
  ok(epLines?.every((n: any) => n.MenuText === '1964|Havas'), 'ending: an epilogue line\'s year and place go where the game keeps them (the line\'s menu text, "1958|Porte Drazon")');
  ok(ep?.op === 'insertAfter' && ep.anchor === 'E1' && epLines.length === 2
    && ep.nodes.some((n: any) => n.$type === 'FlowInstruction' && n.Expression.includes('PrologueImage("mod:havas-treaty/havas_dusk");')), 'ending: epilogue lines by the narrator, with a picture, after the epilogue\'s start');
  const g = dxGraph(edx, edx.conversations[0]);
  ok(applyEdits(g, [ep], { player: '', check: () => null })[0].applied && g.nodes[ep.entry].type === 'FlowCondition', 'ending: the epilogue edit applies');
  const inst = structuredClone(story); inst.items.find(i => i.type === 'ending')!.epilogueMode = 'instead';
  const ei = compile(inst, ix, edx).files._ConversationEdits.items.find((o: any) => o.conversation === '$epilogue:StoryPack_Rizia');
  ok(ei.op === 'redirect' && ei.to.id === 'E3', 'ending: “instead” goes from the lines to the epilogue\'s end');
  ok(compile(story, ix).problems.some(p => p.text.includes('Connect the dialogue index')), 'ending: epilogue lines need the dialogue index');
  const sq = structuredClone(story); sq.items.find(i => i.type === 'ending')!.slides[0].picture = 'treaty_seal';
  ok(compile(sq, ix, edx).problems.some(p => p.level === 'warning' && p.text.includes('treaty_seal')), 'a picture in a list row of the wrong shape is reported');

  // Scene order (the call scheduler)
  const ord = so.kit.SceneOrder?.items ?? [];
  ok(JSON.stringify(ord.map((o: any) => o.name)) === JSON.stringify(['HavasTreaty_CallFromWehlen', 'HavasTreaty_CallFromHavas', 'HavasTreaty_CallFromTheEngineers', 'HavasTreaty_WehlenCallsBack'])
    && ord[0].before[0] === 'Turn01_A_TorasPoliticalOverview' && ord[1].after[0] === 'HavasTreaty_CallFromWehlen' && ord[3].blocksWar === true && !('blocksWar' in ord[0]),
    'scene orders: written to kit/SceneOrder.json: ' + JSON.stringify(ord));
  ok(!ord.some((o: any) => 'blocksTurnEnd' in o), 'scene orders: an older order’s “can’t end the turn” is left out (every scene of a mod holds the end of the turn now)');
  {
    // An older project whose only order was "can't end the turn": no order is left, nothing is written for it.
    const m = structuredClone(story); m.conversations[0].order = { after: [], before: [], blocksWar: false, blocksTurnEnd: true };
    const mm = migrateMod(structuredClone(m));
    ok(!hasOrder(mm.conversations[0].order) && mm.conversations[0].order?.blocksTurnEnd === false, 'scene orders: an older “can’t end the turn” is read as no when the project opens: ' + JSON.stringify(mm.conversations[0].order));
    ok(!(compile(m, ix, edx).kit.SceneOrder?.items ?? []).some((o: any) => o.name === m.conversations[0].key), 'scene orders: and an order of only that writes nothing');
  }
  const selfish = structuredClone(story); selfish.conversations[0].order = { after: ['Nowhere_Scene'], before: [selfish.conversations[0].key], blocksWar: false, blocksTurnEnd: false };
  const sp = compile(selfish, ix, edx).problems.map(p => p.text).join(' / ');
  ok(sp.includes('comes before itself') && sp.includes('“Nowhere_Scene”, which is neither'), 'scene orders: problems in plain words: ' + sp);
  ok(migrateMod({ ...structuredClone(story), conversations: [{ ...structuredClone(story.conversations[0]), order: 'x' }] }).conversations[0].order === null, 'scene orders: a broken saved order is dropped');
  {
    // Several scenes, a conversation standing for all its times, its order holding for every time it comes up, and
    // an order saved by an older editor (one name as a text).
    const m = structuredClone(story);
    const [a, b, c] = m.conversations;
    a.repeats = [{ key: `${a.key}_2`, title: 'Again', subtitle: '', placement: { mode: 'with', fragment: 'Turn02_A_CouncilMeeting' }, token: a.token, condition: '' }];
    c.order = { after: [a.key, b.key], before: [], blocksWar: false, blocksTurnEnd: false };
    a.order = { after: [], before: [c.key], blocksWar: false, blocksTurnEnd: false };
    const os = (compile(m, ix, edx).kit.SceneOrder?.items ?? []) as any[];
    const oc = os.find(o => o.name === c.key), oa = os.filter(o => o.before?.includes(c.key));
    ok(JSON.stringify(oc?.after) === JSON.stringify([a.key, `${a.key}_2`, b.key]), 'scene orders: a conversation named stands for every time it comes up: ' + JSON.stringify(oc));
    ok(oa.map(o => o.name).join() === `${a.key},${a.key}_2`, 'scene orders: a conversation’s order holds for its other times: ' + JSON.stringify(oa));
    const old = migrateMod({ ...structuredClone(story), conversations: [{ ...structuredClone(story.conversations[0]), order: { after: 'X', before: '', blocksWar: true, blocksTurnEnd: false } }] }).conversations[0].order;
    ok(JSON.stringify(old) === JSON.stringify({ after: ['X'], before: [], blocksWar: true, blocksTurnEnd: false }), 'scene orders: an older order (one name) becomes a list: ' + JSON.stringify(old));
  }
  {
    // Music, sound and camera cues: rows of changes, written as the game's own scenes write them.
    const src = 'PlayMusic("R_Crisis", "R_Crisis_Loop");\nPlaySoundEffect("GavelBang");\nStopMusic();\nLookAt("Rizia_City_PorteDrazon");\nLookAtModeOff();';
    const rows = parseChanges(src);
    ok(rows?.map(r => `${r.act}:${r.v}`).join() === 'music:R_Crisis,sound:GavelBang,stopmusic:,look:Rizia_City_PorteDrazon,lookoff:' && formatChanges(rows!) === src, 'cues: parsed as rows and written back: ' + JSON.stringify(rows));
    ok(parseChanges('PlayMusic("A", "B");') === null, 'cues: music whose loop isn’t “_Loop” stays code');
    const m = structuredClone(story);
    m.conversations[0].body.unshift({ t: 'set', id: 'cue1', code: 'PlayMusic("R_Crisis", "R_Crisis_Loop");\nLookAt("Nowhere");' } as any);
    const cx = compile({ ...m }, { ...ix, audio: { music: ['R_Crisis', 'R_Crisis_Loop'], sounds: [] } }, edx);
    const g = Object.values(cx.graphs)[0] as any;
    const exprs = (cx.files.FlowInstructionData?.items ?? []).map((n: any) => n.Expression);
    const stages = (cx.files.FlowDialogueFragmentData?.items ?? []).map((n: any) => n.StageDirections ?? '');
    ok([...exprs, ...stages].some((e: string) => e.startsWith('PlayMusic("R_Crisis", "R_Crisis_Loop");')) && !!g, 'cues: compiled to the game\'s Lua, as vanilla Rizia plays music (before a line: in its stage directions)');
    ok(!cx.problems.some(p => p.text.includes('R_Crisis')) && cx.problems.some(p => p.text.includes('“Nowhere”, which is not a place')), 'cues: a known track passes, an unknown place is a warning: ' + cx.problems.map(p => p.text).join(' / '));
    const cy = compile({ ...m, conversations: [{ ...m.conversations[0], body: [{ t: 'set', id: 'cue2', code: 'PlayMusic("R_Nope", "R_Nope_Loop");' } as any, ...m.conversations[0].body] }, ...m.conversations.slice(1)] }, { ...ix, audio: { music: ['R_Crisis'], sounds: [] } }, edx);
    ok(cy.problems.some(p => p.level === 'warning' && p.text.includes('“R_Nope”')), 'cues: a track no scene of the game plays is a warning');
  }
  {
    // A conversation's music: the first step of its dialogue, as the game's own conversations play theirs.
    const aud = { ...ix, audio: { music: ['R_ByThePeople', 'R_ByThePeople_Loop', 'R_Sunrise', 'R_Sunrise_Loop', 'R_Crisis', 'R_Crisis_Loop'], sounds: [] } };
    const first = (cx: any, key: string) => {
      const g = cx.graphs[key];
      return g?.nodes[g.start];
    };
    const m = structuredClone(story);
    const [a, b, c] = m.conversations;
    a.music = 'auto'; a.type = 'Personal';
    b.music = 'R_Crisis';
    c.music = 'silence';
    const cx = compile(m, aud, edx);
    ok(first(cx, a.key)?.Expression === 'PlayMusic("R_Sunrise", "R_Sunrise_Loop");' && first(cx, a.key).IsStartNode, 'music: “usual for its kind” plays the track the game’s conversations of that kind start with most (Personal: R_Sunrise), first: ' + JSON.stringify(first(cx, a.key)));
    ok(first(cx, b.key)?.Expression === 'PlayMusic("R_Crisis", "R_Crisis_Loop");' && first(cx, c.key)?.Expression === 'StopMusic();', 'music: a picked track, and silence');
    const g = cx.graphs[a.key];
    ok(g.nodes[g.start].OutputPins[0].NextNodeIds.length === 1 && g.nodes[g.nodes[g.start].OutputPins[0].NextNodeIds[0]] && Object.values(g.nodes).filter((n: any) => n.IsStartNode).length === 1, 'music: then the conversation goes on from its first step, and it has one start');
    ok(!cx.problems.some(p => /music/i.test(p.text)), 'music: known tracks need no warning: ' + cx.problems.filter(p => /music/i.test(p.text)).map(p => p.text).join(' / '));
    const bad = structuredClone(m); bad.conversations[1].music = 'R_Nope';
    ok(compile(bad, aud, edx).problems.some(p => p.level === 'warning' && p.text.includes('“R_Nope”') && p.text.includes('Music')), 'music: a track the game’s scenes don’t play is a warning');
    // Older projects play nothing of their own: their files are as before.
    const old = migrateMod(JSON.parse(JSON.stringify(story)));
    ok(old.conversations.every(x => x.music === undefined) && conversationTrack(undefined, 'StoryPack_Rizia', 'Personal') === null, 'music: a conversation saved before the field has none, and plays nothing of its own');
    ok(JSON.stringify(compile(old, aud, edx).files) === JSON.stringify(compile(story, aud, edx).files), 'music: and compiles exactly as before');
    ok(newConversation('X').music === 'auto' && usualMusic('StoryPack_Main', 'SecurityAndOrder') === 'S_Security' && usualMusic('StoryPack_Rizia', 'Nonsense') === 'R_ByThePeople' && usualMusic('StoryPack_Galmland', 'Personal') === null,
      'music: a new conversation plays the usual music of its kind; each story has its own');
    ok(trackName('R_ByThePeople') === 'By the People' && trackName('TNL_Break1') === 'Break 1' && trackName('R_UpInTheAir') === 'Up in the Air', 'music: track names read as words: ' + trackName('R_UpInTheAir'));
  }
  {
    // Routines: once (a yes/no of its own) and once every turn (the turn it last ran), checked after scenes and steps.
    const m = newMod('StoryPack_Rizia');
    m.id = 'rt'; m.name = 'Routines';
    m.variables.push({ name: 'Rt.Blockade', type: 'Boolean', value: 'False', description: '' });
    const r1 = Object.assign(newItem(m, typeById('routine')!, 'Bites'), { when: 'turn', rule: 'Rt.Blockade == true', changes: 'RiziaDLC.Resources_Budget -= 1;' });
    const r2 = Object.assign(newItem(m, typeById('routine')!, 'Recall'), { when: 'once', rule: 'Rt.Blockade == true', changes: 'RiziaDLC.Diplomacy_Wehlen_NegotiatingPower -= 2;' });
    m.items.push(r1, r2);
    const rc = compile(m, ix);
    const cis = (rc.files.ConditionalInstructionData?.items ?? []) as any[];
    const c1 = cis.find(x => x.NameInDatabase === r1.key)?.ConditionalInstructionProperties, c2 = cis.find(x => x.NameInDatabase === r2.key)?.ConditionalInstructionProperties;
    ok(rc.errors.length === 0 && c1?.ConditionalInstructions[0].Condition.includes('< RiziaDLCSetup.CurrentTurn && (Rt.Blockade == true)') && c1.ConditionalInstructions[0].Instruction.includes('= RiziaDLCSetup.CurrentTurn;')
      && c1.CheckPerStep && c1.CheckPerStoryFragment && !c1.IsOneTime, 'routine: every turn, guarded by the turn it last ran: ' + JSON.stringify(c1) + rc.errors.join());
    ok(c2?.ConditionalInstructions[0].Condition.endsWith('== false && (Rt.Blockade == true)') && /= true;\nRiziaDLC\.Diplomacy_Wehlen_NegotiatingPower -= 2;$/.test(c2.ConditionalInstructions[0].Instruction), 'routine: once, guarded by a yes/no: ' + JSON.stringify(c2));
    // every check: no guard of its own and no memory item; adding to a value at every check is a warning
    const r3 = Object.assign(newItem(m, typeById('routine')!, 'Eased'), { when: 'step', rule: 'Rt.Blockade == true', changes: 'RiziaDLC.Budget_Modifier_EastTradeReduced = -1;' });
    const r4 = Object.assign(newItem(m, typeById('routine')!, 'Drains'), { when: 'step', rule: 'Rt.Blockade == true', changes: 'RiziaDLC.Resources_Budget -= 1;' });
    const m3 = { ...m, items: [r3, r4] };
    const r3c = compile(m3, ix);
    const c3 = ((r3c.files.ConditionalInstructionData?.items ?? []) as any[]).find(x => x.NameInDatabase === r3.key)?.ConditionalInstructionProperties;
    ok(r3c.errors.length === 0 && c3?.ConditionalInstructions[0].Condition === 'Rt.Blockade == true' && c3.ConditionalInstructions[0].Instruction === 'RiziaDLC.Budget_Modifier_EastTradeReduced = -1;'
      && c3.CheckPerStep && !c3.IsOneTime && !(r3c.files._Variables?.items ?? []).some((v: any) => /Routine/.test(JSON.stringify(v))), 'routine: every check, while its rule holds, with no guard: ' + JSON.stringify(c3) + r3c.errors.join());
    ok(r3c.problems.some(p => p.level === 'warning' && p.item === r4.id && p.text.includes('adds again')) && !r3c.problems.some(p => p.item === r3.id), 'routine: adding at every check is a warning');
    const r5 = Object.assign(newItem(m, typeById('routine')!, 'Watch'), { when: 'step', rule: 'Rt.Blockade == true && Rt.Seen == false', changes: 'Rt.Seen = true;\nRiziaDLC.Resources_Budget -= 1;' });
    m.variables.push({ name: 'Rt.Seen', type: 'Boolean', value: 'False', description: '' });
    ok(!compile({ ...m, items: [r5] }, ix).problems.some(p => p.text.includes('adds again')), 'routine: one that ends its own rule may add');
  }

  // Narrative war (wizard): a bundle of decisions, a situation, news and the enemy's relation.
  const nw = story.items.filter(i => /ZilleBorderWar|Zille/.test(i.key));
  ok(nw.filter(i => i.type === 'decision').length === 4 && nw.some(i => i.type === 'situation') && nw.filter(i => i.type === 'news').length === 2 && nw.some(i => i.type === 'relation' && i.country === 'Rizia_Country_Zille'),
    'narrative war: declare, two fronts and an end, a situation, two news, at war with Zille: ' + nw.map(i => i.type).join());
  const endD = nw.find(i => i.type === 'decision' && i.title.startsWith('The End'))!;
  ok(endD.options[0].cond.endsWith('_Score >= 3') && endD.options[0].effects.includes('EnableNews('), 'narrative war: the end decision checks the score');
  ok(planNarrativeWar(sampleMod(), ix, { name: 'W', enemy: 'X', declare: 5, fronts: [3], end: 2, win: 0 }).problems.length >= 3, 'narrative war: impossible answers are refused');
}

// Gates: a game scene and rows of a game instruction that wait on a rule of the mod ("$andRule").
if (needIndex('Gates: a game scene and rows of a game instruction that wait on a rule of…')) {
  const m = { ...newMod(), id: 'gate-test', name: 'Gate Test', pack: 'StoryPack_Rizia' };
  m.variables.push({ name: 'GateTest.Quiet', type: 'Boolean', value: 'False', description: '' });
  const g1 = Object.assign(newItem(m, typeById('scenegate')!, 'No Sordland money'), { scene: 'Turn04_Decision_SordlandOffersInvestment', rule: 'GateTest.Quiet == false' });
  const g2 = Object.assign(newItem(m, typeById('instgate')!, 'No arrests report'), { instruction: 'NarrativeSupport_Zille_Part1', mentions: 'Reports_Turn03_Zille_PostBombingArrests', rule: 'GateTest.Quiet == false' });
  m.items.push(g1, g2);
  const o = compile(m, ix);
  ok(o.errors.length === 0, 'gates compile: ' + o.errors.join(' / '));
  const dec = o.files.DecisionData?.items.find((x: any) => x.NameInDatabase === 'Turn04_Decision_SordlandOffersInvestment');
  ok(dec?.$patch && dec.$andRule?.['StoryFragmentProperties.StoryFragmentCondition'] === 'GateTest.Quiet == false' && Object.keys(dec).length === 3, 'scene gate: only an $andRule on the scene\'s rule: ' + JSON.stringify(dec));
  const ci = o.files.ConditionalInstructionData?.items.find((x: any) => x.NameInDatabase === 'NarrativeSupport_Zille_Part1');
  ok(JSON.stringify(ci?.$andRule) === JSON.stringify({ 'ConditionalInstructionProperties.ConditionalInstructions.*.Condition': { rule: 'GateTest.Quiet == false', where: { Instruction: 'Reports_Turn03_Zille_PostBombingArrests' } } }), 'instruction gate: the rows that mention the report: ' + JSON.stringify(ci));
  const bad = { ...m, items: [Object.assign({ ...g1 }, { scene: 'NoSuchScene', rule: '' }), Object.assign({ ...g2 }, { instruction: 'NoSuchCI' })] };
  const ob = compile(bad, ix);
  ok(ob.errors.some(e => e.includes('isn’t a scene')) && ob.errors.some(e => e.includes('has no rule')) && ob.errors.some(e => e.includes('isn’t a conditional instruction')), 'gates: a wrong scene, a missing rule and a wrong instruction are errors: ' + ob.errors.join(' / '));
  // With an index that lists the rows (format 8), a text no row mentions is an error.
  const ix8 = structuredClone(ix);
  const e8 = (ix8.entities.ConditionalInstructionData ?? []).find((x: any) => x.name === 'NarrativeSupport_Zille_Part1')!;
  e8.rows = [{ c: 'RiziaDLCSetup.CurrentTurn == 3', i: 'RiziaDLCSupport.Reports_Turn03_Zille_PostBombingArrests = true' }, { c: '', i: 'X = 1' }];
  const typo = { ...m, items: [Object.assign({ ...g2 }, { mentions: 'Reports_Turn03_Zille_PostBombingArest' })] };
  ok(compile(typo, ix8).errors.some(e => e.includes('No row of')), 'instruction gate: a text no row mentions is an error');
  ok(compile({ ...m, items: [g2] }, ix8).errors.length === 0, 'instruction gate: a row that mentions it is fine');
}

// Lessons: every "Try it" example compiles in a fresh Rizia mod without errors.
if (needIndex('Lessons: every "Try it" example compiles in a fresh Rizia mod without errors.')) {
  const ids = new Set<string>();
  for (const l of LESSONS) {
    ok(!ids.has(l.id), `lesson ids are unique (${l.id})`); ids.add(l.id);
    if (!l.tryIt) continue;
    const m = { ...newMod(), id: 'lesson-test', name: 'Lesson Test', pack: 'StoryPack_Rizia' };
    if (l.tryIt.make) m.conversations.push(l.tryIt.make(m));
    const b = l.tryIt.build?.(m);
    if (b) { m.conversations.push(...(b.conversations ?? [])); m.items.push(...(b.items ?? [])); }
    // Without a dialogue index (the editor has one once set up), only the epilogue may ask for it.
    const o = compile(m, ix), errs = o.errors.filter(e => !e.startsWith('Connect the dialogue index'));
    ok(errs.length === 0, `lesson “${l.title}”: its example compiles: ` + errs.join(' / ') + (o.problems.length ? ` (warnings: ${o.problems.filter(p => p.level === 'warning').map(p => p.text).join(' / ')})` : ''));
  }
  ok(['decision', 'bill', 'choicepanel', 'decree', 'news', 'newspaper', 'report', 'codex', 'mapplace', 'mapstatus', 'situation', 'resource', 'lasting', 'relation', 'ending', 'warop', 'warmap', 'objective', 'unittype', 'convedit', 'textedit', 'decreeedit']
    .every(t => TYPES.some(x => x.id === t)) && TYPES.every(t => LESSONS.some(l => l.id === t.id || (t.id === 'situation' && l.id === 'situation') || (t.id === 'newspaper' && l.id === 'pictures'))),
    'every content type has a lesson');
}

// The sidebar's families hold every content type once.
{
  const all = FAMILIES.flatMap(f => f.types);
  ok(all.length === TYPES.length && TYPES.every(t => all.filter(x => x === t.id).length === 1), 'every content type is in exactly one sidebar family');
  ok(FAMILIES.filter(f => f.conversations).length === 1, 'one family lists the conversations');
}

// The folder name follows the mod's name while it is the editor's own and nothing is named after it.
if (needIndex('The folder name follows the mod’s name while it is the editor’s own and…')) {
  const m = newMod();
  ok(folderFor('Hugo’s Secrets') === 'hugos-secrets' && folderFor('Çağrı  Gölü!') === 'cagr-golu' && folderFor('—') === '', 'folder names from mod names: ' + folderFor('Çağrı  Gölü!'));
  ok(renameMod(m, 'Hugo’s Secrets') && m.id === 'hugos-secrets' && m.name === 'Hugo’s Secrets', 'a new mod’s folder follows its name');
  ok(renameMod(m, 'Hugo’s Secret Visit') && m.id === 'hugos-secret-visit', 'and keeps following while it is the editor’s own');
  ok(renameMod(m, '') && m.id === 'my-mod', 'an emptied name gives the default folder');
  renameMod(m, 'Hugo');
  // prose that only mentions the name is no tie; a rule using a memory item of the mod's set is
  m.conversations.push({ key: 'Hugo_Visit', autoKey: true, title: 'Visit', body: [{ t: 'line', id: 'a', speaker: '', text: 'Hugo. Hugo, and Hugo_x. “Hugo.”' }], sections: [] } as any);
  ok(folderTies(m).memory.length === 0 && renameMod(m, 'Hugo Visits') && m.id === 'hugo-visits', 'prose naming the mod does not stop the folder following');
  m.conversations[0].body.push({ t: 'set', id: 'b', code: 'HugoVisits.MetHugo = true; RiziaDLC.HugoVisits.X = 1;' } as any);
  ok(JSON.stringify(folderTies(m).memory) === '["HugoVisits.MetHugo"]', 'a memory item used in a change ties the folder: ' + JSON.stringify(folderTies(m)));
  ok(!renameMod(m, 'Something Else') && m.id === 'hugo-visits' && m.name === 'Something Else', 'with a tie the name changes but the folder stays');
  const v = newMod();
  v.variables.push({ name: 'MyMod.Signed_X', type: 'Boolean', value: 'False', description: '' } as any);
  ok(!renameMod(v, 'Decree Mod') && v.id === 'my-mod', 'a declared memory item of the set ties the folder');
  const p = newMod(); p.images.push({ name: 'x', w: 1, h: 1, data: '' });
  ok(!renameMod(p, 'Pictures') && p.id === 'my-mod', 'pictures (named mod:<folder>/…) tie the folder');
  const t = newMod(); t.id = 'my-own'; ok(!folderIsAuto(t) && !renameMod(t, 'Other') && t.id === 'my-own', 'a folder name the writer typed stays');
}

// Suggestion lists open upward near the bottom of the window, and fit the room they have.
{
  const area = { top: 70, bottom: 768 };
  const down = placeList({ top: 200, bottom: 236 }, area, 300);
  ok(!down.up && down.max === 300, 'room below: the list opens downward at full height');
  const up = placeList({ top: 700, bottom: 736 }, area, 300);
  ok(up.up && up.max === 300, 'near the bottom: it opens upward');
  const tight = placeList({ top: 300, bottom: 336 }, { top: 70, bottom: 500 }, 300);
  ok(tight.up && tight.max === 218, 'little room either way: the larger side, capped to it: ' + JSON.stringify(tight));
}

// Pickers: a long list is browsed by groups and searched by plain words (lib/pick.ts).
{
  ok(nameWords('RiziaDLC.RD_RNCDecreesPassed') === 'rizia dlc rd rnc decrees passed', 'internal names split into words: ' + nameWords('RiziaDLC.RD_RNCDecreesPassed'));
  const opts: PickOption[] = [
    { value: 'G.Resources_Budget', label: 'Budget', detail: 'Budget, shown at the top of the screen', common: true, groups: { Kind: 'Authority, Budget, Energy' } },
    { value: 'G.Relations_Hugo', label: 'Relationship with Hugo Toras', detail: 'How much Hugo Toras likes and trusts you', common: true, groups: { Kind: 'Relationships', Character: 'Hugo Toras' } },
    { value: 'G.News_Turn03_X', label: 'News Turn 03 X', detail: 'Yes when the newspaper article “Budget Crisis” is on', groups: { Kind: 'Newspaper articles', Turn: 'Turn 3' } },
    { value: 'G.News_Turn10_Y', label: 'News Turn 10 Y', groups: { Kind: 'Newspaper articles', Turn: 'Turn 10' } },
    { value: 'G.Turn02_Z', label: 'Turn 02 Z', groups: { Kind: 'Choices in a turn', Turn: 'Turn 2', Character: 'Hugo Toras' } },
    { value: 'G.Other', label: 'Something', groups: { Kind: 'Other' } },
    { value: 'G.Resources_Budget', label: 'Budget again' },
  ];
  const vals = (l: PickOption[]) => l.map(o => o.value).join(',');
  ok(vals(searchOptions(opts, 'trust hugo')) === 'G.Relations_Hugo', 'words in any order, found in the description: ' + vals(searchOptions(opts, 'trust hugo')));
  ok(vals(searchOptions(opts, 'budget')) === 'G.Resources_Budget,G.News_Turn03_X', 'names first, then descriptions; each value once: ' + vals(searchOptions(opts, 'budget')));
  ok(vals(searchOptions(opts, 'relations hugo')) === 'G.Relations_Hugo', 'the internal name’s words match too');
  ok(vals(searchOptions(opts, 'newspaper turn 10')) === 'G.News_Turn10_Y', 'groups are searched as words: ' + vals(searchOptions(opts, 'newspaper turn 10')));
  ok(vals(searchOptions(opts, '', { facet: 'Character', group: 'Hugo Toras' })) === 'G.Relations_Hugo,G.Turn02_Z', 'a group holds its options');
  ok(vals(searchOptions(opts, 'z', { facet: 'Character', group: 'Hugo Toras' })) === 'G.Turn02_Z', 'typing narrows inside a group');
  ok(vals(searchOptions(opts, '')).startsWith('G.Resources_Budget,G.Relations_Hugo'), 'the common ones lead the whole list');
  const fs = facetsOf(opts);
  ok(fs.map(f => f.name).join() === 'Kind,Turn', 'facets of the list (Character has one group only): ' + fs.map(f => f.name).join());
  ok(!fs.some(f => f.name === 'Character' && f.groups.length < 2), 'a facet with one group is no way to browse, and is left out');
  ok(fs.find(f => f.name === 'Turn')!.groups.map(g => g.name).join() === 'Turn 2,Turn 3,Turn 10', 'turns in time order: ' + fs.find(f => f.name === 'Turn')!.groups.map(g => g.name).join());
  const kinds = fs.find(f => f.name === 'Kind')!.groups.map(g => g.name);
  ok(kinds[0] === 'Authority, Budget, Energy' && kinds[1] === 'Relationships' && kinds.at(-1) === 'Other', 'the kinds writers reach for first, Other last: ' + kinds.join(' | '));
  ok(fs.find(f => f.name === 'Kind')!.groups.find(g => g.name === 'Newspaper articles')!.count === 2, 'groups count their options');
  ok(groupsMatching(opts, 'news').map(g => g.name).join() === 'Newspaper articles', 'a search offers the groups it names');
  ok(vals(commonOf(opts)) === 'G.Resources_Budget,G.Relations_Hugo', 'the common ones, each once');
  // a list without groups is grouped by the first part of its descriptions, when that makes real groups
  const events: PickOption[] = Array.from({ length: 60 }, (_, i) => ({ value: 'E' + i, detail: `Turn ${1 + (i % 6)}, step ${i % 4}` }));
  const ag = autoGroups(events);
  ok(!!ag && ag[0].Group[0] === 'Turn 1' && facetsOf(events)[0].groups.length === 6, 'events grouped by turn');
  ok(autoGroups(events.map(e => ({ ...e, detail: 'Conversation' }))) === null, 'one group for all is no grouping');
  ok(autoGroups(events.slice(0, 10)) === null, 'a short list is not grouped');
  // the game's values: kind, turn, characters and places from their names; a description from the record they name
  ok(valueKind('News_Turn09_RH_X') === 'Newspaper articles' && valueKind('Budget_Modifier_DrugTax') === 'Authority, Budget, Energy' && valueKind('Turn05_SnO_X') === 'Choices in a turn' && valueKind('Foo') === 'Other', 'kinds by the first word');
  ok(valueTurn('News_Turn09_X') === 'Turn 9' && valueTurn('Turn5_A') === 'Turn 5' && valueTurn('Prologue_X') === 'Prologue' && valueTurn('Returning') === undefined, 'turns from the name');
  const people = peopleTokens([{ title: 'Hugo Toras' }, { title: 'Vina Toras' }, { title: 'Russello "Rusty" Montoro', also: ['Rusty', 'Montoro'] }, { title: 'Boy' }, { title: 'Hugo Toras (S)', also: ['Hugo', 'Toras'] }]);
  ok(people.get('Hugo') === 'Hugo Toras' && !people.has('Toras') && people.get('Rusty') === 'Russello "Rusty" Montoro' && people.get('Montoro') === 'Russello "Rusty" Montoro' && !people.has('Boy'), 'first names, nicknames and rare family names: ' + JSON.stringify([...people]));
  const ctx = { people, places: peopleTokens([{ title: 'Zille' }]), titles: new Map([['NewsData', new Map([['Turn03_RH_Zille', 'Zille Burns']])]]) };
  const news = gameValueInfo('RiziaDLCSupport.News_Turn03_RH_Zille', 'Boolean', '', ctx);
  ok(news.describe === 'Yes when the newspaper article “Zille Burns” is on' && news.groups.Kind[0] === 'Newspaper articles' && news.groups.Turn[0] === 'Turn 3' && news.groups.Place[0] === 'Zille', 'a news value: ' + JSON.stringify(news));
  const rel = gameValueInfo('RiziaDLC.Relations_Hugo', 'Integer', '', ctx);
  ok(rel.person === 'Hugo Toras' && rel.describe === 'How much Hugo Toras likes and trusts you' && rel.groups.Character[0] === 'Hugo Toras', 'a relationship: ' + JSON.stringify(rel));
  ok(gameValueInfo('RiziaDLC.Rusty_LoanAmount', 'Integer', 'Own words', ctx).describe === 'Own words', 'the game’s own description is kept');
}

// zip: a large mod with non-ASCII names is a valid zip (checked with python's zipfile).
if (needIndex('zip: a large mod with non-ASCII names is a valid zip (checked with python’s…')) await (async () => {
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

// A long text as the game prints it (previews): line breaks kept, rich text tags read, values found.
{
  const r = gameText('Lead <b>bold <i>both</i></b> {Set.A}\n\n Next <color=#a33>red</color> <wink> {Set.N:N0}<br><noparse><b></noparse>');
  const plain = r.map(x => x.k === 'text' ? x.text : `[${x.name}${x.format ? ':' + x.format : ''}]`).join('');
  ok(plain === 'Lead bold both [Set.A]\n\n Next red <wink> [Set.N:N0]\n<b>', 'a game text keeps line breaks and spaces, prints unknown tags, finds values: ' + JSON.stringify(plain));
  const both = r.find(x => x.k === 'text' && x.text === 'both');
  ok(!!both && both.look.b === true && both.look.i === true && r.find(x => x.k === 'text' && x.text === 'red')?.look.color === '#a33', 'rich text tags nest and colour the words');
  ok(gameText('a < b and c > d').map(x => x.k === 'text' ? x.text : '').join('') === 'a < b and c > d', 'a lone < is not a tag');
  ok(formatValue('1850', 'N0') === '1,850' && formatValue('-1234567', 'N0') === '-1,234,567' && formatValue('14', 'R') === 'XIV' && formatValue('x', '') === 'x', 'values in the editor’s formats');
  const read = firstReading([{ para: false, choices: [{ text: 'They took Zille' }] }, { para: false, choices: [{ text: ', at last.' }, { text: 'no' }] }, { para: true, choices: [{ text: '' }] }, { para: true, choices: [{ text: 'Then peace.' }] }]);
  ok(read === 'They took Zille, at last.\n\nThen peace.', 'a text of parts read with each part’s first choice: ' + JSON.stringify(read));
}

// ===================== Preview: a narration heading is not a response =====================
{
  // A narration event's Narrator lines carry its heading as MenuText (compile.ts); only the player's lines are choices.
  const node = (Id: string, type: string, extra: any, next: string[]) => ({ Id, type, Parent: 'd', IsStartNode: false, IsExitNode: false, OutputPins: [{ NextNodeIds: next }], Position: { x: 0, y: 0 }, ...extra });
  const g: any = { dialogueId: 'd', start: 's', nodes: {
    s: node('s', 'FlowHub', {}, ['n1']),
    n1: node('n1', 'FlowDialogueFragment', { Speaker: 'NARR', Text: 'The studio lights hummed.', MenuText: 'Geopolitico|Studio B' }, ['o1', 'o2']),
    o1: node('o1', 'FlowDialogueFragment', { Speaker: 'YOU', Text: 'Go on air.', MenuText: 'Go on air.' }, []),
    o2: node('o2', 'FlowDialogueFragment', { Speaker: 'YOU', Text: 'Wait.', MenuText: 'Wait.' }, []),
  } };
  const pv = new Preview(structuredClone(g), [], id => id, {}, () => false, id => id === 'YOU');
  const steps = pv.advance();
  ok(steps[0]?.k === 'line' && (steps[0] as any).text === 'The studio lights hummed.' && steps[1]?.k === 'choices' && (steps[1] as any).options.length === 2,
    'preview: a Narrator line with a heading is read as a line, the player’s lines after it are the choices: ' + JSON.stringify(steps.map(x => x.k)));
  const old = new Preview(structuredClone(g), [], id => id).advance();
  ok(old[0]?.k === 'choices', 'preview without the player characters known: any line with MenuText is a choice, as before');
}

// ===================== migrateMod: entries that aren't objects are dropped =====================
{
  const raw = { ...newMod(), variables: [null, 3, { name: 'M.A', type: 'Boolean', value: false }],
    conversations: [null, 'x', { key: 'M_C', title: 'C', body: [null, { t: 'line', speaker: 'S', text: 'T' }, { t: 'if', cond: 'true', then: [null, 7], else: [false] },
      { t: 'choice', options: [null, { menu: 'Go', body: [null] }] }], sections: [{ name: 'S', body: [null] }], repeats: [null] }] };
  const m = migrateMod(JSON.parse(JSON.stringify(raw)));
  const c = m.conversations[0];
  const iff: any = c.body[1], ch: any = c.body[2];
  ok(m.variables.length === 1 && m.variables[0].value === 'false' && m.conversations.length === 1 && c.body.length === 3 && iff.then.length === 0 && iff.else.length === 0
    && ch.options.length === 1 && ch.options[0].body.length === 0 && c.sections[0].body.length === 0 && c.repeats!.length === 0,
    'migrateMod drops nulls and other non-objects from memory, conversations, steps, options, sections and repeats');
  let threw = '';
  try { compile(m, normalizeIndex({ stamp: '', gameVersion: '', format: 9, variables: [], enums: [], storypacks: [], gameflow: [], flowRoots: [], entities: {}, luaFunctions: [] } as any)); } catch (e: any) { threw = e.message; }
  ok(!threw, 'a project cleaned up by migrateMod compiles without throwing: ' + threw);
}

// ===================== Stories a mod can add to: packs with content only =====================
{
  const pk = (n: string, root: string) => ({ NameInDatabase: n, DisplayName: n, RootContainer: root, VariableSets: [], EntityPathPrefix: '' });
  const fake: any = normalizeIndex({ stamp: '', gameVersion: '', format: 9, variables: [], enums: [], luaFunctions: [],
    storypacks: [pk('StoryPack_A', 'r1'), pk('StoryPack_B', 'none'), pk('StoryPack_C', 'none'), pk('StoryPack_Empty', 'none')],
    flowRoots: [{ id: 'r1', name: 'A' }], gameflow: [{ id: 'g', StoryPack: 'StoryPack_C', Turns: [{ TransitionTitle: '', Steps: [] }] }],
    entities: { NewsData: [{ id: '1', name: 'N', packs: ['StoryPack_B'] }] } } as any);
  ok(storyPacks(fake).map(p => p.NameInDatabase).join() === 'StoryPack_A,StoryPack_B,StoryPack_C', 'a story pack with no flow folder, turns or records is not offered: ' + storyPacks(fake).map(p => p.NameInDatabase).join());
  ok(storyPacks(fake, 'StoryPack_Empty').length === 4, 'the mod’s own story stays listed even when empty');
  ok(storyName(null, TNL) === 'The Neutral Lens' && storyName(null, 'StoryPack_Main') === 'Sordland' && storyName(null, 'StoryPack_Some_New') === 'Some New' && storyName(fake, 'StoryPack_A') === 'StoryPack_A',
    'story names: the index’s, else the known stories’, else the pack’s name in words');
  if (ix) ok(!storyPacks(normalizeIndex(structuredClone(ix))).some(p => p.NameInDatabase === 'StoryPack_Galmland') && storyPacks(ix).some(p => p.NameInDatabase === TNL), 'the game index: Galmland (unreleased) is left out, The Neutral Lens is offered');
}

// ===================== The Neutral Lens: narration events, its kinds, panel texts; the Story Kit a mod needs =====================
{
  ok(conversationKinds(TNL).map(k => k[0]).join() === 'Work,Personal,Broadcast,Narration' && defaultKind(TNL) === 'Work', 'The Neutral Lens offers its own kinds: Work, Personal, Broadcast and narration events');
  ok(conversationKinds('StoryPack_Rizia').some(k => k[0] === 'Administration') && !hasNarration('StoryPack_Rizia') && defaultKind('StoryPack_Rizia') === 'Administration', 'other stories keep the base game’s kinds and have no narration events');
  ok(kindLabel('StoryPack_Rizia', 'Broadcast') === 'Broadcast' && kindLabel(TNL, 'Administration') === 'Government business', 'a kind of another story is still named');
  const nc = newConversation('X_Walk', NARRATION);
  ok(isNarration(nc) && nc.title === 'New narration event' && (nc.body[0] as any).speaker === 'Narrator' && nc.heading === '', 'a new narration event is told by the Narrator and has a heading');
  ok(joinHeading(' Geopolitico ', 'Coverage Room') === 'Geopolitico|Coverage Room' && joinHeading('', '') === '' && splitHeading('A|B\r').join('/') === 'A/B' && splitHeading(undefined).join('/') === '/', 'headings join and split as the game writes them');
  const old = migrateMod(JSON.parse(JSON.stringify({ ...newMod(TNL), conversations: [{ key: 'A', title: 'A', type: 'Work', body: [] }, { key: 'B', title: 'B', type: NARRATION, heading: 'P|S', body: [] }] })));
  ok(old.conversations[0].heading === undefined && old.conversations[1].heading === 'P|S' && old.conversations[1].type === NARRATION, 'migrateMod keeps a narration event and adds no heading to a conversation');
  ok(compareVersions('0.10.0', '0.2.0') > 0 && compareVersions('0.2', '0.2.0') === 0 && compareVersions('0.2.0-rc', '0.2.1') < 0 && compareVersions('x', '0.0.1') < 0 && parseVersion('soon') === null, 'kit versions compare by their numbers');
  ok(stampKit('4.0.0.1.218|db 88|runtime 0.1.0|index 9') === '0.1.0' && stampKit('4.0.0.1.218|db 88|index 9') === '' && stampKit(undefined) === '', 'the game index stamp tells the game\'s Story Kit');
  ok(oldKit('4.0.0.1.218|db 88|runtime 0.1.0|index 9') === '0.1.0' && oldKit(`x|db 1|runtime ${KIT_VERSION}|index 9`) === '' && oldKit('x|db 1|runtime 99.0.0|index 9') === '' && oldKit('x|db 1|index 9') === '', 'an older Story Kit in the game asks for an update; the same, a newer or an unknown one doesn\'t');
  ok(RELEASES[0].version === KIT_VERSION && newSince('0.1.0').length >= 1 && newSince(KIT_VERSION).length === 0 && RELEASES.every(r => r.players.length && r.writers.length), 'Set up has notes for this Story Kit, and lists only what is newer than the game\'s');
  ok(String(parseVersion('V0.3.0')) === '0,3,0' && parseVersion('99999999999.0.0') === null && String(parseVersion('2147483647.0')) === '2147483647,0,0' && parseVersion('٣.0.0') === null, 'kit versions read as the runtime reads them');
  const unk = migrateMod(JSON.parse(JSON.stringify({ ...newMod(TNL), items: [{ id: 'i', type: 'from-a-newer-editor', key: 'K', title: 'T', mystery: { a: 1 } }] })));
  ok(unk.items[0].type === 'from-a-newer-editor' && unk.items[0].mystery.a === 1, 'an item of an unknown type is kept as it is');
}
if (needIndex('The Neutral Lens: narration events, kinds and panel texts') && ix.storypacks.some((p: any) => p.NameInDatabase === TNL)) {
  const tdx: any = process.env.MODKIT_TNL_DX ? JSON.parse(readFileSync(process.env.MODKIT_TNL_DX, 'utf8')) : null;
  const m: any = newMod(TNL); m.id = 'tnl-test'; m.name = 'TNL test';
  const n = newConversation('TnlTest_Walk', NARRATION);
  Object.assign(n, { title: 'A Walk', heading: 'Old Town|Night', token: 'NeutralLens_Location_OldTown', placement: { mode: 'with', fragment: 'Turn01_DrinksWithTuomas' } });
  n.body = [{ t: 'line', id: 'l1', speaker: 'Narrator', text: 'Lamps.' }, { t: 'line', id: 'l2', speaker: 'Narrator', text: 'Quay.', menu: 'Quay|Later' },
    { t: 'choice', id: 'c1', options: [{ id: 'o1', menu: 'Go home.', text: '', cond: '', effects: '', body: [] }, { id: 'o2', menu: 'Stay.', text: '', cond: '', effects: '', body: [] }] }];
  const w = newConversation('TnlTest_Desk', defaultKind(TNL));
  Object.assign(w, { title: 'A Desk', token: 'NeutralLens_Location_Office', placement: { mode: 'with', fragment: 'Turn01_DrinksWithTuomas' } });
  w.body = [{ t: 'line', id: 'l3', speaker: 'Narrator', text: 'Work.' }];
  m.conversations.push(n, w);
  const o = compile(m, ix, tdx);
  const nar = o.files.NarrationData?.items ?? [], conv = o.files.ConversationData?.items ?? [];
  ok(nar.length === 1 && nar[0].NameInDatabase === 'TnlTest_Walk' && nar[0].NarrationProperties.Title === 'A Walk' && !('TypeString' in nar[0].NarrationProperties) && !nar[0].ConversationProperties,
    'a narration event compiles to the game’s NarrationData, with no kind');
  ok(conv.length === 1 && conv[0].NameInDatabase === 'TnlTest_Desk' && conv[0].ConversationProperties.TypeString === 'Work', 'a Work conversation compiles with its kind (the map icon and colour)');
  const frags = o.files.FlowDialogueFragmentData.items, byText = (t: string) => frags.find((f: any) => f.Text === t);
  ok(byText('Lamps.').MenuText === 'Old Town|Night' && byText('Quay.').MenuText === 'Quay|Later' && byText('Go home.').MenuText === 'Go home.' && byText('Work.').MenuText === '',
    'narration lines get the event’s heading unless they have their own; the player’s options and conversations keep theirs');
  ok(o.manifest.requiresKit === '0.2.0' && o.requires?.because.includes('narration events'), 'a mod with a narration event needs Story Kit 0.2.0: ' + o.manifest.requiresKit);
  n.heading = '';
  n.body = n.body.slice(0, 1);
  ok(compile(m, ix, tdx).warnings.some(t => t.includes('heading')), 'a narration event without a heading is warned about');
  const plain: any = newMod(TNL); plain.id = 'plain'; plain.name = 'Plain';
  ok(compile(plain, ix).manifest.requiresKit === FIRST_KIT, 'a mod using nothing new needs the first Story Kit');
  KIT_FEATURES.push({ version: '9.0.0', what: 'test', uses: mm => mm.id === 'plain' });
  ok(compile(plain, ix).manifest.requiresKit === '9.0.0', 'the newest feature a mod uses sets the kit it needs');
  KIT_FEATURES.pop();
  // A dialogue index before format 9 ("index 8") has no panel, map or top-bar records: nothing to rewrite in it.
  if (tdx && (tdx.entities ?? []).some((e: any) => PANEL_FILES.includes(e.file))) {
    const t: any = newMod(TNL); t.id = 'tnl-texts'; t.name = 'TNL texts';
    const te = typeById('textedit')!;
    const add = (target: string, field: string, extra: any = {}) => { const it: any = newItem(t, te, field); Object.assign(it, { target, field, text: 'New', mode: 'replace', when: 'always' }, extra); t.items.push(it); return it; };
    add('AssignmentEntryData/CorrespondentAssignmentEntry_Agnolia', 'AssignmentEntryProperties.Description');
    add('CarouselChoiceOptionData/Option_Origin_ImmigrantFamily', 'CarouselChoiceOptionProperties.Title', { mode: 'append' });
    add('HUDTextStatData/NeutralLens_HUDTextStat_Ratings', 'HUDTextStatProperties.BadText');
    const ot = compile(t, ix, tdx);
    const desk = ot.files.AssignmentEntryData?.items[0], opt = ot.files.CarouselChoiceOptionData?.items[0], hud = ot.files.HUDTextStatData?.items[0];
    ok(ot.errors.length === 0 && desk?.$patch && desk.AssignmentEntryProperties.Description === 'New' && /^[0-9a-f]{8}$/.test(desk.$expect['AssignmentEntryProperties.Description']),
      'a desk’s text is rewritten by a patch that expects the game’s text: ' + ot.errors.join(' / '));
    ok(opt?.$appendText?.['CarouselChoiceOptionProperties.Title'] === ' New' && hud?.HUDTextStatProperties.BadText === 'New', 'a Prologue Choices option is added to (after a space) and a Ratings word replaced');
    ok(textFields(gameRecord(tdx, 'HUDTextStatData/NeutralLens_HUDTextStat_Ratings')?.fields).map(f => f.label).includes('Word for a low level'), 'the Ratings words are offered in plain words');
    ok(alwaysOnly('GraphPanelData/Graph_TVRatings') && !alwaysOnly('NewsData/X'), 'panel texts are changed for good only');
    add('GraphPanelData/Graph_TVRatings', 'GraphPanelProperties.Subtitle', { when: 'rule', rule: 'true' });
    add('AssignmentPanelData/CorrespondenceAssignmentPanel', 'AssignmentPanelProperties.Title', { mode: 'hide' });
    const bad = compile(t, ix, tdx);
    ok(bad.errors.some(e => e.includes('for good')) && bad.errors.some(e => e.includes('can’t be hidden')) && !bad.errors.some(e => e.includes('decision')) && !bad.files.GraphPanelData && !(bad.files._Variables?.items ?? []).length,
      'a panel text can’t wait on a rule or be hidden, and nothing is made for it: ' + bad.errors.join(' / '));
    ok(compile(t, ix, tdx).manifest.requiresKit === '0.2.0', 'rewritten panel texts need Story Kit 0.2.0 (its dialogue index lists them)');
  } else skipped.push(`The Neutral Lens panel texts (MODKIT_TNL_DX=<a format-9 dialogue-index-StoryPack_Stories_NeutralLens.json>${tdx ? `; the one given is ${String(tdx.stamp ?? '').split('|').at(-1)}, without panel records` : ''})`);
}

// New characters: a record of the mod's, a speaker like the game's people, on the compass if asked.
if (needIndex('New characters: a record of the mod’s, a speaker like the game’s people')) {
  const m = { ...newMod(), id: 'char-test', name: 'Char Test', pack: 'StoryPack_Main' };
  const lena = Object.assign(newItem(m, typeById('character')!, 'Lena Voss'), { role: 'Union Organiser', colour: '7a2e2e', portrait: 'lena' });
  m.items.push(lena);
  m.images.push({ ...artImage('havas_bridge'), name: 'lena' });
  const c = newConversation('CharTest_Docks'); c.title = 'Docks'; c.type = 'Personal'; c.token = 'Sordland_City_Lachaven';
  c.placement = { mode: 'with', fragment: 'Turn01_Start_Inauguration' };
  c.body = [{ t: 'line', id: 'l1', speaker: lena.key, text: 'The dockers sent me.' }, { t: 'set', id: 's1', code: `AddConversant("${lena.key}");` }];
  m.conversations.push(c);
  const o = compile(m, ix);
  const rec = o.files.CharacterData?.items[0];
  ok(rec?.NameInDatabase === lena.key && rec.CharacterProperties.CharacterName === 'Lena Voss' && rec.CharacterProperties.CharacterTitle === 'Union Organiser'
    && rec.CharacterProperties.ColourHexCode === '#7A2E2E' && rec.CharacterProperties.PortraitImagePath === 'mod:char-test/lena' && rec.CharacterProperties.NoCodexEntry === true
    && rec.CharacterProperties.IsPlayer === false && JSON.stringify(rec.StoryPacks) === '["StoryPack_Main"]', 'a character: its record, the portrait as a mod: key');
  const said = o.files.FlowDialogueFragmentData.items.find((n: any) => n.Text === 'The dockers sent me.');
  ok(said?.Speaker === rec?.Id, 'their line names their record’s id as its speaker');
  ok(!o.errors.some(e => e.includes('isn\'t a character')) && !o.errors.some(e => e.includes('already has something called')), 'a mod’s character is a speaker, and their name is not taken by themselves: ' + o.errors.join(' / '));
  ok(o.manifest.requiresKit === '0.3.0' && o.requires?.because.includes('new characters'), 'a mod with a new character needs Story Kit 0.3.0');
  // The call rows (lib/luafns.ts): joins and leaves (AddConversant, RemoveConversant) pick a mod character as the game's.
  const pick = kindOptions('character', { ix, mod: m } as any);
  ok(pick[0]?.value === lena.key, 'the character picker of the call rows lists the mod’s character first, by key: ' + JSON.stringify(pick[0]));
  const jl = parseChanges(`AddConversant("${lena.key}");\nRemoveConversant("${lena.key}");`);
  ok(jl?.map(r => `${r.fn}(${r.args?.join()})`).join() === `AddConversant(${lena.key}),RemoveConversant(${lena.key})`, 'joins and leaves of a mod character are call rows: ' + JSON.stringify(jl));
  ok(!o.errors.some(e => e.includes(lena.key)), 'AddConversant of a mod character is no problem: ' + o.errors.join(' / '));
  const coded = { ...m, items: [...m.items, Object.assign(newItem(m, typeById('codex')!, 'Lena Voss'), { topic: 'CodexTopic_Characters_Assembly', text: 'An organiser.', unlock: 'start' })] };
  ok(compile(coded, ix).files.CharacterData.items[0].CharacterProperties.NoCodexEntry === false, 'a codex entry with their name: their name links to it');
  const bad = structuredClone(m); bad.items[0].colour = 'red';
  ok(compile(bad, ix).errors.some(e => e.includes('isn’t a colour')), 'a colour that isn’t #rrggbb is an error');
  const comp = structuredClone(m); Object.assign(comp.items[0], { compass: true, compassX: 4, compassY: -3 });
  const co = compile(comp, ix);
  ok(co.files.CompassCharacterData?.items[0]?.CompassCharacterProperties?.Character === lena.key && co.files.CompassCharacterData.items[0].CompassCharacterProperties.GridX === 4
    && JSON.stringify(co.files.CompassCharacterGroupData?.items[0]?.CompassCharacterGroupProperties?.$append?.Characters) === `["${lena.key}_Compass"]`, 'on the compass: a compass record and a row added to the story’s group');
  ok(modCharacters(m)[0].id === rec?.Id && modCharacters(m)[0].name === lena.key && modCharacters(m)[0].mine === true, 'the editor lists the character with the id the compiler gives the record');
  const edit = structuredClone(m); edit.conversations[0].body[0] = { t: 'line', id: 'l1', speaker: 'Nobody At All', text: 'x' };
  ok(compile(edit, ix).errors.some(e => e.includes('isn\'t a character')), 'a speaker who is neither the game’s nor the mod’s is still an error');
}

// New turns and chapter cards: "$turns" before "$steps", scenes placed in a new turn's steps.
if (needIndex('New turns and chapter cards')) {
  const m = { ...newMod(), id: 'turn-test', name: 'Turn Test', pack: 'StoryPack_Rizia' };
  const t = Object.assign(newItem(m, typeById('turn')!, 'Three Weeks Later'), { kind: 'new', after: '4', subtitle: 'The Strike', steps: 2, onStart: 'RiziaDLC.Resources_Budget += 1;' });
  const card = Object.assign(newItem({ ...m, items: [t] }, typeById('turn')!, 'Card'), { kind: 'card', after: '2', keepTitle: true, subtitle: 'A new line', picture: '' });
  m.items.push(t, card);
  const mk = (key: string, fragment: string, mode: 'with' | 'before' | 'after' = 'with') => {
    const c = newConversation(key); c.title = key; c.type = 'Personal'; c.token = 'Rizia_City_PorteDrazon'; c.placement = { mode, fragment };
    c.body = [{ t: 'line', id: key + 'l', speaker: 'Hugo Toras', text: 'News.' }]; return c;
  };
  m.conversations.push(mk('TurnTest_A', `$turn:${t.key}:1`), mk('TurnTest_B', `$turn:${t.key}:2`, 'after'), mk('TurnTest_C', 'TurnTest_A'));
  const o = compile(m, ix);
  ok(o.errors.length === 0, 'a mod with a new turn compiles: ' + o.errors.join(' / '));
  const flow = o.files._GameFlow?.items;
  ok(flow?.length === 1 && Object.keys(flow[0]).indexOf('$turns') < Object.keys(flow[0]).indexOf('$steps'), 'one schedule item, its "$turns" before its "$steps"');
  const ops = flow?.[0].$turns ?? [];
  ok(JSON.stringify(ops[0]) === JSON.stringify({ newTurn: t.key, after: 4, title: 'Three Weeks Later<br>The Strike', image: '', onStart: 'RiziaDLC.Resources_Budget += 1;', steps: 2 }), 'the new turn: ' + JSON.stringify(ops[0]));
  const own = String(ix.gameflow.find((g: any) => g.StoryPack === 'StoryPack_Rizia').Turns[1].TransitionTitle).split('<br>')[0];
  ok(JSON.stringify(ops[1]) === JSON.stringify({ card: 2, title: `${own}<br>A new line` }), 'a game turn’s card keeping its title: ' + JSON.stringify(ops[1]));
  const st = flow?.[0].$steps ?? [];
  ok(JSON.stringify(st) === JSON.stringify([{ add: ['TurnTest_A'], turn: t.key, step: 1 }, { add: ['TurnTest_B'], turn: t.key, newStep: 3 }, { add: ['TurnTest_C'], with: 'TurnTest_A' }]),
    'scenes in its steps (with: that step; after step 2: a new last step), and next to a scene in it: ' + JSON.stringify(st));
  ok(o.manifest.requiresKit === '0.3.0' && o.requires?.because.includes('new turns and chapter cards'), 'a mod with a new turn needs Story Kit 0.3.0');
  const far = structuredClone(m); far.conversations[0].placement = { mode: 'with', fragment: `$turn:${t.key}:5` };
  ok(compile(far, ix).errors.some(e => e.includes('step 5') && e.includes('has 2 steps')), 'a scene in a step the turn doesn’t have is an error');
  const gone = structuredClone(m); gone.items = gone.items.filter(i => i.kind !== 'new');
  ok(compile(gone, ix).errors.some(e => e.includes('no longer has')), 'a scene in a turn that was deleted is an error');
  const late = structuredClone(m); late.items[0].after = '99';
  ok(compile(late, ix).errors.some(e => e.includes('has no turn 99')), 'a turn after a turn the story doesn’t have is an error');
  const two = structuredClone(m); two.items.push({ ...structuredClone(card), id: 'c2', key: 'TurnTest_Card2' });
  ok(compile(two, ix).errors.some(e => e.includes('Two cards')), 'two cards for one game turn are an error');
}

// A rebalance of one of the game's war operations: a kit item named after it, with only what the mod gives.
if (needIndex('A rebalance of one of the game’s war operations')) {
  const m = { ...newMod(), id: 'gamewar-test', name: 'Game War Test', pack: 'StoryPack_Rizia' };
  const gw = (title: string, more: any) => Object.assign(newItem(m, typeById('gamewar')!, title), more);
  m.items.push(gw('Longer', { operation: 'Operation_1', turnLimit: 14, reinforcementThreshold: 5, tiles: [{ tile: '14', owner: '', fort: 2, defence: '' }, { tile: '41', owner: 'Enemy', fort: null, defence: 'City' }] }));
  const o = compile(m, ix);
  ok(o.errors.length === 0, 'a rebalance compiles: ' + o.errors.join(' / '));
  const item = o.kit.WarOperation?.items.find((x: any) => x.operation === 'Operation_1');
  ok(JSON.stringify(item) === JSON.stringify({ operation: 'Operation_1', tileSetups: [{ when: '', tiles: [{ tile: '14', fort: 2 }, { tile: '41', owner: 'Enemy', defence: 'City' }] }], settings: { turnLimit: 14, reinforcementThreshold: 5 } }),
    'only what it gives: ' + JSON.stringify(item));
  ok(!o.files.OperationData && !o.files.WarFragmentData, 'no operation or phase of its own');
  ok(o.manifest.requiresKit === '0.3.0' && o.requires?.because.some(b => b.includes('rebalanced war operations')), 'it needs Story Kit 0.3.0');
  const bad = { ...m, pack: 'StoryPack_Main', items: [gw('A', { operation: 'Operation_9' }), gw('B', { operation: 'Operation_1', tiles: [{ tile: '', owner: '' }] })] };
  const be = compile(bad, ix).errors;
  ok(be.some(e => e.includes('Rizia’s')) && be.some(e => e.includes('no war operation “Operation_9”')) && be.some(e => e.includes('has no tile')), 'mistakes: ' + be.join(' / '));
}

// The starting value of a game memory item: a "$patch" of its _Variables record, with the fingerprint of the game's.
if (needIndex('The starting value of a game memory item')) {
  const m = { ...newMod(), id: 'varstart-test', name: 'Var Start Test', pack: 'StoryPack_Rizia' };
  const g = ix.variables.find((v: any) => v.name === 'RiziaDLC.Resources_Energy');
  const vs = (title: string, more: any) => Object.assign(newItem(m, typeById('varstart')!, title), more);
  m.items.push(vs('Energy', { variable: 'RiziaDLC.Resources_Energy', value: ' 23 ' }), vs('Flag', { variable: 'RiziaDLC.Resources_Military_BombUpgrade', value: 'yes' }));
  const o = compile(m, ix);
  const items = o.files._Variables?.items ?? [];
  ok(o.errors.length === 0 && JSON.stringify(items[0]) === JSON.stringify({ name: 'RiziaDLC.Resources_Energy', $patch: true, $expect: { value: fpText(g.value) }, value: '23' }) && items[1].value === 'True',
    'a patch of the game’s record by name, with the fingerprint of its value: ' + o.errors.join(' / ') + JSON.stringify(items));
  ok(o.manifest.requiresKit === undefined || o.manifest.requiresKit === '0.1.0', 'the first Story Kit merges it: ' + o.manifest.requiresKit);
  const bad = { ...m, items: [vs('A', { variable: 'RiziaDLC.Resources_Energy', value: 'lots' }), vs('B', { variable: 'BaseGame.Economy', value: '3' }), vs('C', { variable: 'Nope.Nope', value: '1' }), vs('D', { variable: 'RiziaDLC.Resources_Energy', value: '2' })] };
  const be = compile(bad, ix).errors;
  ok(be.some(e => e.includes('whole number')) && be.some(e => e.includes('another story')) && be.some(e => e.includes('no memory item “Nope.Nope”')) && be.some(e => e.includes('Keep one')), 'mistakes: ' + be.join(' / '));
}

// Changes to the game's own turns and steps: "code" operations of "$steps", with the fingerprint of the game's code.
if (needIndex('Changes to the game’s own turns and steps')) {
  const m = { ...newMod(), id: 'turncode-test', name: 'Turn Code Test', pack: 'StoryPack_Rizia' };
  const turns = ix.gameflow.find((g: any) => g.StoryPack === 'StoryPack_Rizia').Turns;
  const tn = turns.findIndex((t: any) => (t.Condition ?? '').trim()) + 1;
  const sn = turns.findIndex((t: any) => t.Steps.some((s: any) => s.OnStepStartInstruction.trim())) + 1;
  const stn = turns[sn - 1].Steps.findIndex((s: any) => s.OnStepStartInstruction.trim()) + 1;
  ok(tn > 0 && sn > 0 && stn > 0, `Rizia has a turn with a rule (${tn}) and a step with changes (turn ${sn} step ${stn})`);
  const tc = (title: string, more: any) => Object.assign(newItem(m, typeById('turncode')!, title), more);
  m.items.push(
    tc('Rule', { turn: String(tn), what: 'condition', mode: 'or', rule: 'RiziaDLC.Resources_Budget > 5' }),
    tc('Step', { turn: String(sn), what: 'stepStart', step: String(stn), mode: 'append', code: 'RiziaDLC.Resources_Budget += 1;', only: 'RiziaDLC.Resources_Budget > 1' }),
    tc('Start', { turn: '2', what: 'turnStart', mode: 'set', code: '' }));
  const o = compile(m, ix);
  ok(o.errors.length === 0, 'changes to the game’s turns compile: ' + o.errors.join(' / '));
  const st = o.files._GameFlow?.items[0].$steps ?? [];
  ok(JSON.stringify(st[0]) === JSON.stringify({ code: 'turnCondition', turn: tn, mode: 'or', expression: 'RiziaDLC.Resources_Budget > 5', expect: fpText(turns[tn - 1].Condition) }), 'a turn’s rule: ' + JSON.stringify(st[0]));
  ok(st[1].code === 'stepStart' && st[1].step === stn && st[1].mode === 'append' && st[1].only === 'RiziaDLC.Resources_Budget > 1' && st[1].expect === fpText(turns[sn - 1].Steps[stn - 1].OnStepStartInstruction), 'a step’s changes, only while a rule holds');
  ok(st[2].code === 'turnStart' && st[2].mode === 'set' && st[2].expression === '' && st[2].expect === fpText(turns[1].OnTurnStartInstruction ?? ''), 'a turn’s changes taken out');
  ok(!JSON.stringify(o.files._GameFlow).includes(turns[sn - 1].Steps[stn - 1].OnStepStartInstruction.trim().slice(0, 30)), 'none of the game’s code is copied into the mod');
  ok(o.manifest.requiresKit === '0.3.0' && o.requires?.because.some(b => b.includes('turns and steps')), 'it needs Story Kit 0.3.0');
  const bad = { ...m, items: [tc('Bad', { turn: '99', what: 'condition', mode: 'append', rule: 'x' }), tc('Bad2', { turn: '2', what: 'stepStart', step: '40', mode: 'or', code: 'x = 1;' })] };
  const be = compile(bad, ix).errors;
  ok(be.some(e => e.includes('has no turn 99')) && be.some(e => e.includes('A rule is replaced')) && be.some(e => e.includes('has no step 40')) && be.some(e => e.includes('Changes are added')), 'mistakes: ' + be.join(' / '));
}

// New panels: top-bar stats, a graph, a reminder panel, an assignment panel, a keepsake, a codex topic and a tooltip.
if (needIndex('New panels: top-bar stats, a graph, a reminder panel, an assignment panel…')) {
  const m = { ...newMod(), id: 'panel-test', name: 'Panel Test', pack: 'StoryPack_Rizia' };
  m.images.push({ ...artImage('havas_bridge'), name: 'pic' });
  const add = (type: string, title: string, fields: Record<string, any>) => { const i = Object.assign(newItem(m, typeById(type)!, title), fields); m.items.push(i); return i; };
  const amount = add('hudstat', 'Union Strength', { kind: 'amount', start: 5, min: 0, max: 10, coloured: true });
  const words = add('hudstat', 'Union Mood', { kind: 'words', start: 0, veryBad: 'Broken', bad: 'Weak', neutral: 'Steady', good: 'Rising', veryGood: 'Unstoppable', shown: 'change' });
  const meter = add('hudstat', 'Fatigue', { kind: 'meter', start: 0, min: 0, max: 20, lowerBetter: true, tiers: [{ from: 0, changes: '' }, { from: 10, changes: 'RiziaDLC.Resources_Budget -= 1;' }] });
  const g = add('graph', 'Union Strength Graph', { value: 'PanelTest.Stat_UnionStrength', subtitle: 's', axis: 'Strength', danger: 2 });
  const r = add('reminder', 'Demands', { rule: 'PanelTest.Stat_UnionStrength > 3', rows: [{ title: 'Wages', text: 'More.', rule: '' }, { title: 'Hours', text: 'Fewer.', rule: 'PanelTest.Stat_UnionStrength > 5' }] });
  const a = add('assignment', 'Send Organisers', { stat: 'RiziaDLC.Resources_Budget', statText: 'Budget', floor: 0, most: 2,
    entries: [{ title: 'Havas', description: 'd', picture: 'pic', cost: 2, refund: 1, rule: '', once: false, onSelect: 'PanelTest.Stat_UnionStrength += 1;', onDeselect: 'PanelTest.Stat_UnionStrength -= 1;' }] });
  const k = add('collection', 'The Dockers’ Pin', { picture: 'pic', group: 'Gifts', description: 'A pin.' });
  const t = add('codextopic', 'Trade Unions', { category: 'CodexCategory_Organisations' });
  const cx = add('codex', 'The Dockers’ Union', { topic: t.key, text: 'x', unlock: 'start' });
  const tt = add('tooltip', 'Havas', { description: 'A port.' });
  const c = newConversation('PanelTest_Opens'); c.title = 'Opens'; c.type = 'Personal'; c.token = 'Rizia_City_PorteDrazon'; c.placement = { mode: 'with', fragment: 'Turn01_A_TorasPoliticalOverview' };
  c.body = [{ t: 'set', id: 's', code: `AddHUDSlot("${words.key}");\nShowAssignmentPanel("${a.key}");\nEnableCollectionItem("${k.key}");` }, { t: 'line', id: 'l', speaker: 'Hugo Toras', text: 'x' }];
  m.conversations.push(c);
  const o = compile(m, ix);
  ok(o.errors.length === 0 && !o.warnings.some(w => w.includes('No change') || w.includes('no change does')), 'the panels compile, and a generic call opens them: ' + [...o.errors, ...o.warnings].join(' / '));
  ok(!o.warnings.some(w => w.includes('keep') && w.includes('save')), 'a stat shown by a change: no warning about saves (the Story Kit keeps it): ' + o.warnings.join(' / '));
  const rec = (file: string, name: string) => o.files[file]?.items.find((x: any) => x.NameInDatabase === name);
  const hs = rec('HUDStatData', amount.key)?.HUDStatProperties;
  ok(hs?.StatVariable === 'PanelTest.Stat_UnionStrength' && hs.MaxValue === 'PanelTest.Stat_UnionStrength_Max' && hs.ModifiersTotalVariable === 'PanelTest.Stat_UnionStrength_ModifiersTotal' && hs.IsStatValueColored === true,
    'an amount: its record and memory items');
  const vals = new Map(o.files._Variables.items.map((v: any) => [v.name, v.value]));
  ok(vals.get('PanelTest.Stat_UnionStrength') === '5' && vals.get('PanelTest.Stat_UnionStrength_Max') === '10' && vals.get('PanelTest.Stat_UnionStrength_Min') === '0', 'its value, highest and lowest start as written');
  ok(vals.get('PanelTest.Stat_UnionStrength_OnTopBar') === 'True' && vals.get('PanelTest.Stat_UnionMood_OnTopBar') === 'False' && !vals.has('PanelTest.Stat_Fatigue_OnTopBar')
    && o.files._Variables.items.find((v: any) => v.name === 'PanelTest.Stat_UnionMood_OnTopBar')?.type === 'Boolean',
    'whether a stat is on the top bar, for saves: yes from the start, no until a change shows it; a meter has none');
  const slots = o.files.HUDPanelData?.items.find((x: any) => x.NameInDatabase === 'Rizia_HUD')?.HUDPanelProperties?.$append?.HUDSlots;
  ok(JSON.stringify(slots) === JSON.stringify([amount.key]), 'shown from the start: a slot on Rizia’s top bar; shown by a change, or a meter: none: ' + JSON.stringify(slots));
  const ts = rec('HUDTextStatData', words.key)?.HUDTextStatProperties;
  ok(ts?.VeryBadText === 'Broken' && ts.VeryGoodText === 'Unstoppable' && ts.CalculationConditionalInstruction === `${words.key}_Level` && !!rec('ConditionalInstructionData', `${words.key}_Level`), 'words: the five words and the instruction that keeps the level in -2..2');
  const ps = rec('HUDPortraitStatData', meter.key)?.HUDPortraitStatProperties;
  ok(ps?.Tiers.length === 2 && ps.Tiers[1].StartValue === 'PanelTest.Stat_Fatigue_Tier2_From' && vals.get('PanelTest.Stat_Fatigue_Tier2_From') === '10' && ps.IsLowerValueBetter === true && ps.TierVariable === 'PanelTest.Stat_Fatigue_Tier',
    'a meter: its tiers begin at memory items holding the values written');
  const gp = rec('GraphPanelData', g.key)?.GraphPanelProperties;
  ok(gp?.MainVariable === 'PanelTest.Stat_UnionStrength' && vals.get(gp.HistoricalDataVariable) === '5,5' && vals.get(gp.DangerThresholdVariable) === '2' && gp.PanelCondition === '', 'a graph: its history starts at the number’s value, its danger line');
  const rp = rec('ReminderPanelData', r.key)?.ReminderPanelProperties;
  ok(rp?.Segments.length === 2 && rec('ReminderPanelSegmentData', rp.Segments[0]).ReminderPanelSegmentProperties.SegmentConditions[0].Condition === 'true'
    && rec('ReminderPanelSegmentData', rp.Segments[1]).ReminderPanelSegmentProperties.SegmentConditions[0].Condition === 'PanelTest.Stat_UnionStrength > 5', 'a reminder panel: its rows, an empty rule as always');
  const ap = rec('AssignmentPanelData', a.key)?.AssignmentPanelProperties, ae = rec('AssignmentEntryData', `${a.key}_Entry1`)?.AssignmentEntryProperties;
  ok(ap?.Entries[0] === `${a.key}_Entry1` && ap.StatVariable === 'RiziaDLC.Resources_Budget' && ap.MaximumSelectionCount === 2 && ae?.Cost === 2 && ae.ImagePath === 'mod:panel-test/pic' && ae.IsSelectedVariable.startsWith('PanelTest.'),
    'an assignment panel and its entry');
  const ci = rec('CollectionItemData', k.key)?.CollectionItemProperties;
  ok(ci?.AssignedStoryPack === 'StoryPackDetails_Rizia' && ci.ImagePath === 'mod:panel-test/pic' && vals.get(ci.IsUnlockedVariable) === 'False', 'a keepsake: its story and its flag');
  ok(rec('CodexTopicData', t.key)?.CodexTopicProperties.Title === 'Trade Unions' && rec('CodexEntryData', cx.key)?.CodexEntryProperties.Category === 'CodexCategory_Organisations' && rec('CodexEntryData', cx.key).CodexEntryProperties.Topic === t.key,
    'a codex topic, and an entry under it in its category');
  ok(rec('TooltipData', tt.key)?.TooltipProperties.Title === 'Havas', 'a tooltip');
  ok(o.manifest.requiresKit === '0.3.0', 'the panels need Story Kit 0.3.0');
  const acts = parseChanges(`AddHUDSlot("${words.key}");\nShowAssignmentPanel("${a.key}");\nEnableCollectionItem("${k.key}");`);
  ok(acts?.map(r => r.fn).join() === 'AddHUDSlot,ShowAssignmentPanel,EnableCollectionItem' && formatChanges(acts!).includes(`ShowAssignmentPanel("${a.key}")`), 'the calls that show a stat, open the panel and give the keepsake are change rows: ' + JSON.stringify(acts));
  const lk = { ix, mod: m } as any;
  ok(kindOptions('hudSlot', lk)[0]?.value === amount.key && !kindOptions('hudSlot', lk).some(o => o.value === meter.key) && kindOptions('assignmentPanel', lk)[0]?.value === a.key && kindOptions('collection', lk)[0]?.value === k.key,
    'the pickers of those calls list the mod’s stats (not its meter), panels and keepsakes first');
  const bad = structuredClone(m); bad.items.find(i => i.key === words.key)!.good = ''; bad.items.find(i => i.key === meter.key)!.tiers[1].from = -1;
  const be = compile(bad, ix).errors.join(' / ');
  ok(be.includes('Level 1 has no word') && be.includes('Tier 2 must begin above tier 1'), 'a missing word and tiers out of order are errors: ' + be);
}

if (skipped.length) console.log(`note: ${skipped.length} groups of tests need the game's index and were skipped (npm test -- <game folder>/StoryMods/game-index.json runs them):\n${skipped.map(x => '  skipped: ' + x).join('\n')}`);
console.log(fails ? `${fails} FAILED` : skipped.length ? 'all passed (the tests that need the game index were skipped)' : 'all passed');
process.exitCode = fails ? 1 : 0;
if (process.argv[3] && out) {
  mkdirSync(process.argv[3] + '/data', { recursive: true });
  writeFileSync(process.argv[3] + '/mod.json', JSON.stringify(out.manifest, null, 2));
  for (const [f, v] of Object.entries(out.files)) writeFileSync(`${process.argv[3]}/data/${f}.json`, JSON.stringify(v, null, 1));
  console.log('wrote', process.argv[3]);
}
