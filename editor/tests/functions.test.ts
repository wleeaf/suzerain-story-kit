// node --experimental-strip-types tests/functions.test.ts [<game-index.json>] — every game function as an action row or
// a test (src/lib/luafns.ts): the catalog, the pickers' sources, the stub warnings, the checks and the round trip.
// Without the game index, the tests that need it are skipped, with a note.
import { readFileSync } from 'node:fs';
import { FNS, KINDS, OLD_ROWS, checkCall, kindOptions, offeredFns, rowsByGroup, specOf, callLua, describeCall, type CallLookups } from '../src/lib/luafns.ts';
import { parseChanges, formatChanges, parseCondition, formatCondition, describeChanges } from '../src/lib/rules.ts';
import { gameForm, parse, run, toLua } from '../src/lib/expr.ts';
import { compile, portraitsOnLines } from '../src/lib/compile.ts';
import { newMod, newConversation, keyFor, migrateMod } from '../src/lib/model.ts';
import { modFiles } from '../src/lib/exporter.ts';
import { zip } from '../src/lib/zip.ts';
import { readZip, modFromFiles } from '../src/lib/openmod.ts';
import { normalizeIndex } from '../src/lib/gameindex.ts';
import '../src/lib/types/index.ts';

const ixPath = process.argv[2];
const ix: any = ixPath ? normalizeIndex(JSON.parse(readFileSync(ixPath, 'utf8'))) : null;
let fails = 0, passes = 0;
const ok = (c: unknown, m: string) => { if (c) passes++; else { fails++; console.log('FAIL', m); } };
const skipped: string[] = [];
const needIndex = (what: string) => { if (ix) return true; skipped.push(what); return false; };

// --- the catalog ---
const STUBS = ['AddNews', 'AddReport', 'AddJournalEntry', 'FocusToken', 'WaitForMessage', 'WaitforMessage', 'OpenAutocratEmergencyActPanel',
  'OpenDictatorConstitutionalChangesPanel', 'OpenNationalisationPanel', 'OpenPrivatisationPanel', 'OpenReformistConstitutionalChangesPanel', 'End'];
ok(STUBS.every(f => FNS[f]?.cls === 'stub' && FNS[f].instead), 'the twelve empty functions are stubs, each naming what to use instead');
ok(Object.entries(FNS).filter(([, s]) => s.cls === 'stub').length === STUBS.length, 'no other function is a stub');
for (const which of ['action', 'test'] as const) {
  const names = offeredFns(null, which).map(f => f.name);
  ok(!names.some(n => STUBS.includes(n)), `no stub is offered (${which})`);
  ok(!names.some(n => ['ui', 'platform', 'quest'].includes(FNS[n].cls)), `no screen, platform or quest function is offered (${which})`);
}
const rows = rowsByGroup('action').flatMap(([, l]) => l.map(f => f.name));
for (const f of ['AddConversant', 'RemoveConversant', 'UpdateCharacterTitle', 'AssignConnection', 'EnactDecree', 'AddTokenStatus', 'AddTokenStatusImmediately',
  'UpdateCityGdp', 'UpdateCountryPresident', 'SetCustomization', 'EnableConversation', 'ForceStartConversation', 'EnableNarration', 'ShowAssignmentPanel',
  'SetupAndShowTutorialPanel', 'Wait', 'EnableCollectionItem', 'EnableJournalEntry', 'PlayCustomMapMusic'])
  ok(rows.includes(f), `${f} has its own row (“${FNS[f]?.label}”)`);
ok(!rows.some(f => OLD_ROWS.has(f)), 'the older rows (EnableNews …) are not listed twice');
const tests = rowsByGroup('test').flatMap(([, l]) => l.map(f => f.name));
ok(['IsStatusInPlayerCountry', 'IsConnectionAssigned', 'IsStatusInToken', 'IsCollectionItemShowing'].every(f => tests.includes(f)), 'the game functions that give yes or no are tests');
ok(offeredFns(null, 'test').some(f => f.name === 'GetUnlockedCollectionItemsCount'), 'a function giving a number is a test too (through “Another game test”)');

if (needIndex('the catalog against the game index')) {
  const missing = ix.luaFunctions.filter((f: any) => !FNS[f.name]).map((f: any) => f.name);
  ok(missing.length === 0, 'every function of the game index is in the catalog: missing ' + missing.join(', '));
  const extra = Object.keys(FNS).filter(n => !ix.luaFunctions.some((f: any) => f.name === n));
  ok(extra.length === 0, 'the catalog has no function the game lacks: ' + extra.join(', '));
  const lua = (t: string) => (t === 'Single' || t === 'Int32' ? 'n' : t === 'Boolean' ? 'b' : 's');
  for (const f of ix.luaFunctions) {
    const s = FNS[f.name];
    if (!s || s.cls === 'stub') continue;
    ok(s.params.length === f.params.length, `${f.name}: ${f.params.length} values, as the game has`);
    ok(s.params.every((p, i) => KINDS[p.kind].lua === lua(f.params[i]?.type)), `${f.name}: each value has the game's Lua type`);
    ok(!!s.returns === (f.returns !== 'Void'), `${f.name}: ${f.returns === 'Void' ? 'an action' : 'a test'}`);
  }
  // a function a later game adds is offered through "Call a game function", by its Lua types
  const later = { ...ix, luaFunctions: [...ix.luaFunctions, { name: 'SetCityMood', params: [{ name: 'cityName', type: 'String' }, { name: 'mood', type: 'Single' }], returns: 'Void' }] };
  const s = specOf('SetCityMood', later);
  ok(s?.cls === 'generic' && s.params.map(p => p.kind).join() === 'text,number' && offeredFns(later, 'action').some(f => f.name === 'SetCityMood'), 'a function the catalog doesn\'t know is offered by its Lua types');
}

// --- values as Lua and back ---
ok(callLua('AssignConnection', ['Page_Council', 'Position_GrandVizier', '']) === 'AssignConnection("Page_Council", "Position_GrandVizier", "")', 'a call writes its texts in quotes (an empty one too)');
ok(callLua('ScheduleProgress', ['Progress_Highway', '2']) === 'ScheduleProgress("Progress_Highway", 2)', 'a number as a number');
ok(callLua('SetTileAntiAir', ['14', 'false']) === 'SetTileAntiAir("14", false)', 'yes or no as true or false');
ok(callLua('UpdateCharacterTitle', ['Hugo Toras', 'The "Old" Fox']) === 'UpdateCharacterTitle("Hugo Toras", "The \\"Old\\" Fox")', 'quotes in a text are escaped');

// The game's own calls (copied from the stories' data), as they are written there: each becomes a row and is written
// back the same.
const GAME_CALLS = [
  'AddConversant("Titus Gordion");', 'RemoveConversant("Lucian Galade");', 'UpdateCharacterTitle("Heron Garaci", "Former Minister");',
  'AssignConnection("Page_Council", "Position_GrandVizier", "");', 'AssignConnection("Page_HouseOfDelegates", "HODPosition_Speaker", "HOD_Speaker_ManusSazon");',
  'AssignComposition("Page_Judiciary", "JudiciaryComposition_LoyalJustice");', 'EnactDecree("Welfare_Citizenship_ElectoralReform");',
  'AddTokenStatus("Sordland_City_Sarna", "City_WidespreadProtests");', 'RemoveTokenStatusImmediately("Rizia_City_Argno", "Rizia_City_HouseSazon");',
  'AddTokenStatusImmediately("Rizia_City_Jales", "Rizia_City_HouseToras");', 'RemoveTokenStatusAllCities("City_WidespreadProtests");',
  'AddPlayerCountryStatus("Country_ATO");', 'ScheduleProgress("Progress_Construction_PalesPipeline", 2);', 'UpdateProgress("Progress_Highway", 75);',
  'DelayScheduledProgress("Progress_Restoration_PlavoArchsanctuary", 1);', 'UpdateCityGdp("Sordland_City_Lachaven", "83.5");',
  'UpdateCityPopulation("Sordland_City_Lachaven", "3.4");', 'UpdateCitySubtitle("Rizia_City_Zille", "Zille Province");',
  'UpdateCountryGDPWorldRank("Rizia_Country_Wehlen", 28);', 'UpdateCountryGovernment("Rizia_Country_Zille", "Theocratic Republic");',
  'UpdateCountryPopulation("Rizia_Country_Pales", 5.3);', 'UpdateCountryPresident("Rizia_Country_Zille", "Wiseman Lucerio Zano");',
  'UpdateCountryRelationship("Sordland_Country_Rumburg", "Unfriendly");', 'UpdatePlayerCountryGovernment("Absolute Monarchy");',
  'UpdateDemographicsValue("Rizia_LastHouseElection", "Rizian Peoples Party", "37");', 'SetCustomization("Customization_Ilias_Base", 2);',
  'EnableCollectionItem("CollectionItem_CeremonialScissors");', 'DisableCollectionItem("CollectionItem_WeddingRing");', 'EnableJournalEntry("Prologue_End");',
  'EvaluateConditionalInstruction("Rating_StressEpisode");', 'ShowAssignmentPanel("CorrespondenceAssignmentPanel");', 'ShowOneTimeDecreesPanel("Panel_PresidentialDecrees");',
  'SetupAndShowTutorialPanel("WarProduction_Tutorial_Panel");', 'Wait(1);', 'PlayCustomMapMusic("S_Map_Music_Tense");', 'DontPlayMapMusic();',
  'EnableMapSegment("Rizia_MapSegment_Pales_Half");', 'Concat("RiziaDLCText.ExiledTogether", " and Vina");', 'PrologueImage("Prologue/pe_blue");',
  'AdvanceTimeline();', 'LockTile("91");', 'AddWarTokenStatusEffect("87", "DecreasedDefence");', 'SetTileAntiAir("14", false);',
  'SpawnWarToken("LandUnit_Paratrooper", "13", "Player");', 'RemoveWarTokensOfType("LandUnit_Special_Mercenary", "Player");', 'CompleteObjective("Objective_Vina");',
  'SpawnEnemyResistanceTokenAroundCity("Arces");', 'DisableOperationEndTurn();', 'EnableConversation("Turn01_Aftermath");', 'ForceStartConversation("Turn01_Aftermath");',
  'EnableNarration("Turn01_Event_AWalkOutside");', 'ForceStartBill("Turn01_Bill_CampaignFinance");', 'ScheduleConditionalInstruction("Calculation_AwardLobby", 3, 1);',
];
{
  const all = GAME_CALLS.join('\n');
  const r = parseChanges(all);
  ok(!!r && r.length === GAME_CALLS.length && r.every(x => x.act === 'call'), 'the game\'s own calls become rows: ' + (r ? r.filter(x => x.act !== 'call').map(x => x.v).join() : 'code'));
  ok(!!r && formatChanges(r) === all, 'and are written back exactly as the game writes them');
  const one = parseChanges('UpdateCountryPopulation("Rizia_Country_Pales", 5.3);')![0];
  ok(one.fn === 'UpdateCountryPopulation' && one.args![1] === '5.3', 'a row keeps its values as typed');
  ok(parseChanges('EnableNews("G_TradeWar");\nPlayMusic("R_Crisis", "R_Crisis_Loop");')!.every(x => x.act === 'news' || x.act === 'music'), 'the older actions keep their own rows');
  ok(parseChanges('AddConversant("Titus Gordion");\nMyMod.Met = true;\nif MyMod.Met == true then\n  RemoveConversant("Titus Gordion");\nend')?.length === 3, 'call rows mix with changes and “if” rows');
  ok(parseChanges('IsStatusInPlayerCountry("Country_ATO");') === null, 'a test function as a change stays code');
  ok(parseChanges('OnPrologueFinish();') === null && parseChanges('UnlockAchievement("Game_Murder");') === null && parseChanges('End();') === null,
    'screen, platform and stub functions stay code');
  ok(parseChanges('SetTileAntiAir("14", "no");') === null && parseChanges('UpdateCountryPopulation("Rizia_Country_Pales", "5.3");') === null, 'values of the wrong type stay code');
  ok(parseChanges('ScheduleProgress("Progress_X", -2);')![0].args![1] === '-2', 'a negative number is a row');
  // descriptions
  const d = describeChanges('AddConversant("Titus Gordion");\nAssignConnection("Page_Council", "Position_GrandVizier", "");', () => '?', v => v);
  ok(d?.[0] === 'Titus Gordion joins the conversation' && d?.[1] === 'Put someone in a position: “Page_Council”, “Position_GrandVizier”, nobody', 'rows read as sentences: ' + d?.join(' / '));
  ok(describeCall('Wait', ['1']) === 'Wait: 1', 'a number in a sentence');
}

// tests
{
  const src = 'IsStatusInToken("Rizia_Country_Pales", "Progress_Construction_PalesPipeline") && !IsCollectionItemShowing("CollectionItem_WeddingRing") && GetUnlockedCollectionItemsCount("StoryPack_Main") >= 3 && RiziaDLC.Resources_Budget > 2';
  const c = parseCondition(src);
  ok(!!c && c.items.length === 4 && c.items[0].fn === 'IsStatusInToken' && c.items[1].val === 'false' && c.items[2].op === 'atleast' && !c.items[3].fn, 'game tests become test rows');
  ok(!!c && formatCondition(c) === src, 'and are written back the same');
  ok(formatCondition({ join: 'or', items: [{ v: '', fn: 'IsConnectionAssigned', args: ['Page_Council', 'Position_GrandVizier', 'Council_Security_TitusGordion'], op: 'isnot', val: 'true' }] })
    === '!IsConnectionAssigned("Page_Council", "Position_GrandVizier", "Council_Security_TitusGordion")', '“is not yes” is written with !');
  ok(parseCondition('AddConversant("x")') === null, 'an action in a rule stays code (and is a problem)');
}

// --- checks ---
{
  const call = (s: string) => parse(s)[0] as any;
  const probs = (s: string, kind: 'condition' | 'instruction' = 'instruction', look: CallLookups | null = null) => checkCall(call(s).fn, call(s).args, kind, ix, look);
  for (const f of STUBS) {
    const p = probs(`${f}(${(FNS[f].params.length ? '"x"' : '')})`);
    ok(p.length === 1 && p[0].level === 'warn' && /does nothing in Suzerain 4\.0/.test(p[0].text) && p[0].text.includes(FNS[f].instead!), `${f}() warns it does nothing and names what to use: ${p[0]?.text}`);
  }
  ok(probs('Wait("soon")').some(p => p.level === 'err' && /must be a number/.test(p.text)), 'a text where a number goes is red');
  ok(probs('SetTileAntiAir("14", 1)').some(p => p.level === 'err' && /true or false/.test(p.text)), 'a number where yes or no goes is red');
  ok(probs('AddConversant(3)').some(p => p.level === 'err' && /text in quotes/.test(p.text)), 'a number where a name goes is red');
  ok(probs('AssignConnection("Page_Council", "Position_GrandVizier")').some(p => p.level === 'err' && /needs 3 values/.test(p.text)), 'too few values is red');
  ok(probs('AddConversant("Titus Gordion")', 'condition').some(p => p.level === 'err' && /can't be a test/.test(p.text)), 'an action in a rule is red');
  ok(probs('IsStatusInPlayerCountry("Country_ATO")').some(p => p.level === 'warn'), 'a test in changes is a warning');
  ok(probs('UnlockAchievement("Game_Murder")').some(p => /must not/.test(p.text)), 'a platform function warns');
  ok(probs('AddConversant(MyMod.Who)').length === 0, 'a value worked out at run time is not checked');
}

if (needIndex('names checked against the game index')) {
  const look: CallLookups = {
    gameHas: (files, name) => files.map(f => ix.entities[f]?.find((e: any) => e.name === name)).find(Boolean),
    modItem: () => undefined, scenes: new Map([['MyMod_Talk', 'ConversationData']]), pack: 'StoryPack_Rizia', war: null,
  };
  const probs = (s: string, pack = 'StoryPack_Rizia') => { const c = parse(s)[0] as any; return checkCall(c.fn, c.args, 'instruction', ix, { ...look, pack }); };
  const packOf: Record<string, string> = {};
  for (const s of GAME_CALLS) {
    const c = parse(s)[0] as any;
    // the story each call is from: the one whose records it names
    const pack = ['StoryPack_Main', 'StoryPack_Rizia', 'StoryPack_Stories_NeutralLens'].find(p => probs(s, p).length === 0) ?? 'none';
    packOf[c.fn] = pack;
    ok(pack !== 'none', `the game's own call ${s} has no problem in its story: ${probs(s).map(p => p.text).join(' / ')}`);
  }
  ok(probs('AddConversant("Nobody At All")').some(p => p.level === 'err' && /not a character/.test(p.text)), 'a character the game lacks is red');
  ok(probs('AddConversant("Albin Clavin")').length === 1 && probs('AddConversant("Albin Clavin")')[0].level === 'warn' && /another story/.test(probs('AddConversant("Albin Clavin")')[0].text), 'another story\'s character is at most a warning');
  ok(probs('UpdateCountryRelationship("Sordland_Country_Rumburg", "Besties")').some(p => p.level === 'err' && /not a relationship/.test(p.text)), 'a relationship the game lacks is red');
  ok(probs('UpdateCountryPresident("Rizia_City_Plavo", "X")').some(p => p.level === 'warn' && /not a country/.test(p.text)), 'a city where a country goes warns');
  ok(probs('EnableConversation("Turn01_Event_AWalkOutside")', 'StoryPack_Stories_NeutralLens').some(p => p.level === 'err'), 'a narration event where a conversation goes is red');
  ok(probs('EnableConversation("MyMod_Talk")').length === 0, 'the mod\'s own conversation is a conversation');
  ok(probs('AssignConnection("Page_Council", "Position_GrandVizier", "")').length === 0, 'an empty person makes a post vacant');

  // the pickers offer the values the game's own calls use
  const mod = newMod('StoryPack_Rizia');
  mod.conversations.push({ ...newConversation('MyMod_Talk'), title: 'A talk' });
  const has = (kind: any, v: string, m = mod, before?: string[]) => kindOptions(kind, { ix, mod: m, before }).some(o => o.value === v);
  ok(has('character', 'Titus Gordion') && !has('character', 'Albin Clavin'), 'characters: the story\'s');
  ok(has('place', 'Rizia_City_Havas') && has('city', 'Rizia_City_Havas') && !has('city', 'Rizia_Country_Pales') && has('country', 'Rizia_Country_Pales'), 'places, cities and countries');
  ok(has('status', 'Rizia_City_HouseToras') && kindOptions('progress', { ix, mod })[0].value.includes('Progress'), 'statuses, progress bars first');
  const pos = kindOptions('position', { ix, mod, before: ['Page_Council'] });
  ok(pos.length > 0 && (ix.entities.ConnectionPositionData.find((e: any) => e.name === pos[0].value)?.path ?? '').startsWith('Rizia/Connections/Council'), 'a page\'s own positions come first: ' + pos[0]?.value);
  ok(kindOptions('connection', { ix, mod })[0].value === '', 'a post can be left vacant');
  ok(has('conversation', 'MyMod_Talk') && has('conversation', 'Floating_Hugo_RoyalDecreeCounsel') && !has('narration', 'MyMod_Talk'), 'conversations: the mod\'s and the game\'s');
  ok(has('decree', 'Welfare_Citizenship_ElectoralReform') && has('tutorialPanel', 'WarProduction_Tutorial_Panel') && has('collection', 'CollectionItem_MiniYacht'), 'decrees, tutorial panels, keepsakes');
  const tnl = newMod('StoryPack_Stories_NeutralLens');
  ok(has('narration', 'Turn01_Event_AWalkOutside', tnl) && has('assignmentPanel', 'CorrespondenceAssignmentPanel', tnl) && has('customization', 'Customization_Ilias_Base', tnl), 'The Neutral Lens: narration events, the desks panel, Ilias\'s portrait');
  const sord = newMod('StoryPack_Main');
  ok(has('decreePanel', 'Panel_PresidentialDecrees', sord) && has('compPage', 'Page_Judiciary', sord), 'Sordland: the decree panel, the court');
  // a prologue picture: the mod's uploaded pictures as "mod:<id>/<name>", first
  const pm = newMod('StoryPack_Main'); pm.id = 'pics'; pm.images = [{ name: 'Harbour', data: '' } as any];
  const pics = kindOptions('prologueImage', { ix, mod: pm, prologueImages: ['Prologue_01'] });
  ok(pics[1]?.value === 'mod:pics/Harbour' && pics.some(o => o.value === 'Prologue_01'), 'prologue pictures: the mod\'s uploads first, then the game\'s');
  const plook = { ...look, pack: 'StoryPack_Main', pictures: { mod: 'pics', names: new Set(['Harbour']) } };
  const pp = (v: string) => { const c = parse(`PrologueImage("${v}")`)[0] as any; return checkCall(c.fn, c.args, 'instruction', ix, plook); };
  ok(pp('mod:pics/Harbour').length === 0 && pp('Prologue_01').length === 0, 'an uploaded picture and a game picture are fine');
  ok(describeCall('PrologueImage', ['mod:pics/Harbour']) === 'Prologue picture: your “Harbour”' && describeCall('PrologueImage', ['']) === 'Prologue picture: none', 'a picture in a summary');
  ok(pp('mod:pics/Gone')[0]?.level === 'err' && pp('mod:other/Harbour')[0]?.level === 'warn', 'a picture not uploaded is an error; another mod\'s a warning');

  // compile: the problems reach the problem list, and a conversation a change opens is not "never placed"
  const m = newMod('StoryPack_Rizia');
  m.name = 'Calls'; m.id = 'calls';
  const a = { ...newConversation(keyFor(m, 'First talk')), title: 'First talk', token: 'Rizia_City_PorteDrazon', placement: { mode: 'with' as const, fragment: 'Turn01_A_TorasPoliticalOverview' } };
  m.conversations.push(a);
  const b = { ...newConversation(keyFor(m, 'Second talk')), title: 'Second talk', token: 'Rizia_City_PorteDrazon' };
  m.conversations.push(b);
  a.body = [{ t: 'line', id: 'l1', speaker: 'Hugo Toras', text: 'Ready.' }, { t: 'set', id: 's1', code: `AddConversant("Titus Gordion");\nAddNews("x");\nWait("soon");\nAddConversant("Nobody At All");` } as any];
  a.onEnd = `ForceStartConversation("${b.key}");`;
  b.body = [{ t: 'line', id: 'l2', speaker: 'Titus Gordion', text: 'Again.' }];
  const out = compile(m, ix);
  const txt = out.problems.map(p => p.text);
  ok(txt.some(t => /AddNews\(\) does nothing in Suzerain 4\.0/.test(t)) && out.warnings.some(t => /AddNews/.test(t)), 'a typed stub is a warning in the problem list');
  ok(out.errors.some(t => /Wait\(\): the seconds must be a number/.test(t)), 'a wrong type is an error in the problem list');
  ok(out.errors.some(t => /Nobody At All/.test(t)), 'a name the game lacks is an error');
  ok(!txt.some(t => /isn’t placed in the story yet/.test(t)), 'a conversation “Start conversation at once” opens is not reported as never coming up: ' + txt.join(' / '));
  const instr = out.files.FlowInstructionData?.items.map((n: any) => n.Expression).join('\n') ?? '';
  ok(instr.includes('AddConversant("Titus Gordion");'), 'the row compiles to the game\'s own Lua');
  b.body = [{ t: 'line', id: 'l2', speaker: 'Hugo Toras', text: 'Again.' }, { t: 'set', id: 's2', code: 'AddConversant("Titus Gordion");' } as any, { t: 'line', id: 'l3', speaker: 'Titus Gordion', text: 'Here.' }];
  const out2 = compile(m, ix);
  const frag = out2.files.FlowDialogueFragmentData.items.find((n: any) => n.Text === 'Here.');
  ok(frag?.StageDirections === 'AddConversant("Titus Gordion");' && !out2.files.FlowInstructionData.items.some((n: any) => n.Expression === 'AddConversant("Titus Gordion");'),
    'a “joins” step before a line compiles into that line\'s stage directions');
  ok(!out2.errors.some(t => /cuts it off/.test(t)), '“Start conversation at once” in “when it ends” is fine');
  a.body.push({ t: 'choice', id: 'c1', options: [{ id: 'o1', menu: 'Go', text: '', cond: '', effects: `ForceStartConversation("${b.key}");`, body: [] }] } as any);
  const out3 = compile(m, ix);
  ok(out3.errors.some(t => /“Go”.*cuts it off/.test(t)), '“Start conversation at once” on an option inside a conversation is an error');
  (a.body[2] as any).options[0].effects = `EnableConversation("${b.key}");`;
  ok(!compile(m, ix).errors.some(t => /cuts it off/.test(t)), '“Offer conversation” there is fine');
}

// --- who is present changes when the next line shows (the game runs the instructions after a line while it shows) ---
{
  const L = (id: string, stage?: string) => ({ t: 'line', id, speaker: 'Lucian Galade', text: id, ...(stage ? { stage } : {}) }) as any;
  const S = (id: string, code: string) => ({ t: 'set', id, code }) as any;
  const out = portraitsOnLines([L('a'), S('s', 'AddConversant("Albin Clavin");\nUpdateCharacterTitle("Albin Clavin", "Whip");'), L('b', 'PlaySoundEffect("Walking");'), S('t', 'AddConversant("X");\nMyMod.Met = true;'), L('c'), S('u', 'RemoveConversant("Albin Clavin");')]);
  ok(out.length === 5 && (out[1] as any).stage === 'AddConversant("Albin Clavin");\nUpdateCharacterTitle("Albin Clavin", "Whip");\nPlaySoundEffect("Walking");',
    'a step of portrait rows before a line runs in that line\'s stage directions, before its own');
  ok(out[2].t === 'set' && out[4].t === 'set', 'a step with other changes, or with no line after it, stays a step');
  const same = [L('a'), L('b')];
  ok(portraitsOnLines(same) === same, 'a list with nothing to move is the same list');
  const cues = portraitsOnLines([L('a'), S('m', 'PlayMusic("R_Crisis", "R_Crisis_Loop");\nLookAt("Palas Rezna");'), L('b'), S('k', 'StopMusic();\nLookAtModeOff();\nAddConversant("X");'), L('c'), S('n', 'PlayMusic("R_Crisis", "R_Crisis_Loop");\nMyMod.Met = true;'), L('d')]);
  ok(cues.length === 5 && (cues[1] as any).stage === 'PlayMusic("R_Crisis", "R_Crisis_Loop");\nLookAt("Palas Rezna");'
    && (cues[2] as any).stage === 'StopMusic();\nLookAtModeOff();\nAddConversant("X");', 'a step of music and camera cues (with portrait rows or not) before a line runs when that line shows');
  ok(cues[3].t === 'set', 'a cue in a step that also changes memory stays a step');
}

// --- the round trip through a download: rows are kept as the game's Lua in the project ---
{
  const m = newMod('StoryPack_Main');
  m.name = 'Round'; m.id = 'round';
  const c = { ...newConversation(keyFor(m, 'Talk')), title: 'Talk' };
  const code = 'AddConversant("Lucian Galade");\nUpdateCharacterTitle("Lucian Galade", "Former Chief of Staff");\nAssignConnection("Page_Cabinet", "Position_ChiefOfStaff", "");\nWait(1);';
  c.body = [{ t: 'set', id: 's1', code } as any];
  c.condition = '!IsStatusInPlayerCountry("Country_ATO")';
  m.conversations.push(c);
  const files = modFiles(m, { manifest: { id: m.id }, files: {}, kit: {}, images: {} } as any);
  const bytes = new Uint8Array(await zip(Object.fromEntries(Object.entries(files).map(([k, v]) => [`${m.id}/${k}`, v]))).arrayBuffer());
  const back = await modFromFiles(await readZip(bytes), 'zip');
  const bc = back.conversations[0];
  ok((bc.body[0] as any).code === code && bc.condition === c.condition, 'the zip keeps the calls as written');
  ok(JSON.stringify(parseChanges((bc.body[0] as any).code)) === JSON.stringify(parseChanges(code)) && parseChanges(code)!.every(r => r.act === 'call'), 'and opens them as the same rows');
  ok(parseCondition(bc.condition)!.items[0].fn === 'IsStatusInPlayerCountry', 'and the test as a test row');
  // an older project with the same calls typed as code loads unchanged
  const old = JSON.parse(JSON.stringify(m));
  ok(JSON.stringify(migrateMod(JSON.parse(JSON.stringify(old))).conversations[0].body) === JSON.stringify(old.conversations[0].body), 'an older project\'s typed code loads unchanged');
}

// every offered action, with a value of its kind, makes the same row again
{
  const mod = newMod('StoryPack_Rizia');
  let bad: string[] = [];
  for (const { name, spec } of [...offeredFns(ix, 'action'), ...offeredFns(ix, 'test')]) {
    if (OLD_ROWS.has(name)) continue;
    const args = spec.params.map(p => (KINDS[p.kind].lua === 'n' ? '2' : KINDS[p.kind].lua === 'b' ? 'false' : kindOptions(p.kind, { ix, mod })[0]?.value || 'Some_Name'));
    if (spec.returns) {
      const c = { join: 'and' as const, items: [{ v: '', fn: name, args, op: 'is' as const, val: spec.returns === 'bool' ? 'true' : '2' }] };
      const back = parseCondition(formatCondition(c));
      if (JSON.stringify(back?.items[0].args) !== JSON.stringify(args)) bad.push(name);
    } else {
      const r = [{ act: 'call' as const, fn: name, args, v: '', op: 'set' as const, val: '' }];
      const back = parseChanges(formatChanges(r));
      if (JSON.stringify(back) !== JSON.stringify(r)) bad.push(name);
    }
  }
  ok(bad.length === 0, 'every offered function makes the same row again: ' + bad.join(', '));
}

// --- written so the game reads it as the editor does ---
{
  // the game runs "X op= value" as "X = X op value", with no brackets of its own (LuaEngine.ConvertStatement)
  const same: [string, string][] = [
    ['X.C -= 2 + 3', 'X.C -= (2 + 3)'], ['X.C -= 1; X.C *= 2 + 3; // 1 + 2', 'X.C -= 1; X.C *= (2 + 3); // 1 + 2'], ['X.C /= 2 * 3;', 'X.C /= (2 * 3);'],
    ['X.C *= 7 % 2;', 'X.C *= (7 % 2);'], ['X.C -= (1) + (2);', 'X.C -= ((1) + (2));'], ['X.F = True;', 'X.F = true;'],
    ['X.F == TRUE && X.S == "True"', 'X.F == true && X.S == "True"'], ['X.F != False', 'X.F != false'], [') || (X.F == True)', ') || (X.F == true)'],
  ];
  for (const [from, to] of same) ok(gameForm(from) === to, `${from} goes out as ${to}: ${gameForm(from)}`);
  for (const t of ['X.C -= 2;', 'X.C -= (2 + 3);', 'X.C += 2 - 3;', 'X.C *= 3 / 4;', 'X.C -= X.D * 2;', 'X.C -= f(1 + 2);', 'X.C++', 'X.True == 1', 'X.F = true;', 'True, #1 “day”', 'Variable["X.F"] = True'])
    ok(gameForm(t) === t, `${t} goes out as typed: ${gameForm(t)}`);
  // what the game's own conversion makes of it comes to what the preview shows
  for (const src of ['X.C -= 2 + 3', 'X.C /= 2 * 5', 'X.C *= 7 % 4', 'X.C += 2 - 3', 'X.C *= 3 / 2', 'X.C -= X.C - 1']) {
    const play = (code: string) => { let v: any = 10; run(code, { get: () => v, set: (_n, x) => { v = x; }, call: () => undefined }); return v; };
    const [, op, rest] = /^X\.C (.)= (.*)$/.exec(gameForm(src))!;
    ok(play(src) === play(`X.C = X.C ${op} ${rest}`), `${src} gives the same in the game: ${play(src)}, ${play(`X.C = X.C ${op} ${rest}`)}`);
    const lua = toLua(`if X.F == True then ${src}; end`);
    ok(play(src) === play(/= (.*)\n/.exec(lua.slice(lua.indexOf('then')))![1].replace(/Variable\["X\.C"\]/g, 'X.C').replace(/^/, 'X.C = ')), `and inside an "if": ${lua}`);
  }
  if (needIndex('rules and changes as a mod exports them')) {
    const m = newMod('StoryPack_Rizia'); m.id = 'form-mod'; m.idSeed = 'F0F0';
    m.variables = [{ name: 'FormMod.Coins', type: 'Integer', value: '10', description: '' }, { name: 'FormMod.Flag', type: 'Boolean', value: 'False', description: '' }];
    const c = newConversation('FormMod_Talk'); c.title = 'True'; c.condition = 'FormMod.Flag == True';
    c.body = [{ t: 'set', id: 's1', code: 'FormMod.Coins -= 2 + 3' }, { t: 'line', id: 'l1', speaker: 'Narrator', text: 'True' }];
    m.conversations = [c];
    const o = compile(m, ix), out = JSON.stringify(o.files);
    ok(out.includes('"FormMod.Coins -= (2 + 3)"') && out.includes('FormMod.Flag == true') && !out.includes('== True'), 'a mod exports them in that form');
    ok(o.files.FlowDialogueFragmentData.items.some((n: any) => n.Text === 'True') && c.condition === 'FormMod.Flag == True', 'words the player reads, and what the writer typed, stay as they are');
  }
}

if (skipped.length) console.log('skipped (no game index given):', skipped.join('; '));
console.log(`functions: ${passes} passed, ${fails} failed`);
if (fails) process.exit(1);
