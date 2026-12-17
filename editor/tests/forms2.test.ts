// node --experimental-strip-types tests/forms2.test.ts — the friendly forms over the records block, second set (layer
// 2, backlog ranks 5–13): a game routine edit, a game character edit, a game resource line's amount, a game map place
// edit, a decree's counsel, a cabinet member, a summary segment, a help panel and a story's panels. What each writes,
// its checks, the Story Kit it needs, older projects, and (when tests/MergeTest is built) the runtime's merge of what
// they write into the game's files.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { compile } from '../src/lib/compile.ts';
import { modFiles } from '../src/lib/exporter.ts';
import { fpText, fpValue } from '../src/lib/fingerprint.ts';
import { normalizeIndex, type GameIndex } from '../src/lib/gameindex.ts';
import { migrateMod, newConversation, newMod, type Item, type Mod } from '../src/lib/model.ts';
import { checkRx, rxFiles, type RxFile } from '../src/lib/records.ts';
import { RECORD_OPS } from '../src/lib/types/recordedit.ts';
import { ek } from '../src/lib/types/gamerec.ts';
import { newItem, typeById, TYPES, FAMILIES } from '../src/lib/types/index.ts';
import { schedule } from '../src/lib/types/routineedit.ts';

let fails = 0, passes = 0;
function ok(cond: unknown, what: string) { if (cond) passes++; else { fails++; console.error('FAIL ' + what); } }

const PACK = 'StoryPack_Rizia';
const CIP = 'ConditionalInstructionProperties';
const ROUTINE = { Id: '0xC1', IsWIP: false, Notes: '', StoryPacks: [PACK], NameInDatabase: 'Budget_InternalSecurityCosts',
  [CIP]: { IsDone: false, Priority: 0, IsOneTime: false, CheckPerStep: false, CheckPerTurn: true, CheckOnStepNo: -1, CheckOnTurnNo: -1, CheckPerStoryFragment: false,
    ConditionalInstructions: [
      { Condition: 'RiziaDLC.Police == true', Instruction: 'RiziaDLC.Budget_Modifier_Security = -2;' },
      { Condition: 'RiziaDLC.Police == false', Instruction: 'RiziaDLC.Budget_Modifier_Security = 0' },
      { Condition: '', Instruction: 'RiziaDLC.Recounted = true;' }] }, Path: 'Rizia/Conditional Instructions/Economy' };
const CALLED = { ...structuredClone(ROUTINE), Id: '0xC2', NameInDatabase: 'Called_Only', [CIP]: { ...structuredClone(ROUTINE[CIP]), CheckPerTurn: false } };
const HUGO = { Id: '0xH1', IsWIP: false, Notes: '', StoryPacks: [PACK], NameInDatabase: 'Hugo Ravero',
  CharacterProperties: { IsPlayer: false, NoCodexEntry: false, CharacterName: 'Hugo Ravero', ColourHexCode: '#A0A0A0', CharacterTitle: 'Grand Vizier', PortraitImagePath: 'Portraits/p_hugo' }, Path: 'Rizia/Characters' };
const ALMA = { ...structuredClone(HUGO), Id: '0xH2', NameInDatabase: 'Alma Saltana', CharacterProperties: { ...HUGO.CharacterProperties, CharacterName: 'Alma Saltana', PortraitImagePath: 'Portraits/p_alma' } };
const MP = 'HUDPeriodicStatModifierProperties';
const LINE = { Id: '0xL1', IsWIP: false, Notes: '', StoryPacks: [PACK], NameInDatabase: 'Rizia_Budget_Modifier_Security',
  [MP]: { Variable: 'RiziaDLC.Budget_Modifier_Security', Condition: 'RiziaDLC.Police == true', Description: '{0} per turn from internal security' }, Path: 'Rizia/HUD Panel/Modifiers/Budget' };
const PLACE = { Id: '0xT1', Tags: { Tags: '' }, IsWIP: false, Notes: '', StoryPacks: [PACK], NameInDatabase: 'Rizia_City_PorteDrazon',
  MapTokenProperties: { Type: 'City', Title: 'Porte Drazon', Subtitle: 'Capital', ImagePath: 'Codex Entries/c_porte', SoundEffect: '', IsTokenEnabled: true },
  DescriptionProperties: { Description: 'The capital.' },
  StatusEffectsProperties: { StatusEffects: [], HasNewStatusEffect: false, ConditionalStatusEffectGroups: ['Cities_Strike', 'Cities_Plague'] }, Path: 'Rizia/Tokens' };
const GROUP = (n: string, s: string) => ({ Id: '0xG' + n, IsWIP: false, Notes: '', StoryPacks: [PACK], NameInDatabase: n,
  ConditionalTokenStatusEffectGroupProperties: { StatusEffectConditions: [{ Condition: 'RiziaDLC.Police == true', StatusEffect: s }] }, Path: 'Rizia/Tokens/Conditional' });
const STATUS = { Id: '0xS1', IsWIP: false, Notes: '', StoryPacks: [PACK], NameInDatabase: 'City_Riots', TagsProperties: { Tags: '' },
  TokenStatusEffectProperties: { Title: 'Riots', Subtitle: 'In the streets', ImagePath: 'Icons/ui_icon_protest', EndingTurn: -1, StartingTurn: -1, CodexEntryTitle: '', ImageColorString: 'RedNegative', ProgressPercentage: 0, IsNotificationActive: false, OnAddStatusEffectInstruction: '', OnProgressCompletedInstruction: '', OnRemoveStatusEffectInstruction: '' }, Path: 'Rizia/Tokens/Statuses' };
const DETAILS = { Id: '0xD1', IsWIP: false, Notes: '', StoryPacks: [], NameInDatabase: 'StoryPackDetails_Rizia',
  FeatureFlagProperties: { NewsPanel: false, CodexPanel: true, JournalPanel: true, OverviewPanel: true, ConnectionsPanel: true, CountryRelations: false, CountryDetailsPanel: true }, Path: 'Story Packs' };
const PERSON = (n: string, who: string) => ({ Id: '0xP' + n, IsWIP: false, Notes: '', StoryPacks: [PACK], NameInDatabase: n,
  ConnectionProperties: { Name: who, Title: '', ImagePath: 'Codex Entries/c_' + who.toLowerCase(), AffiliationName: '', AffiliationImagePath: '' }, Path: 'Rizia/Connections/Council/People' });
const POSTREC = (n: string, title: string, who: string) => ({ Id: '0xQ' + n, IsWIP: false, Notes: '', StoryPacks: [PACK], NameInDatabase: n,
  ConnectionPositionProperties: { Name: title, AssignedConnection: who, IsNotificationActive: false, HideOnEmptyConnection: false }, Path: 'Rizia/Connections/Council' });
const COUNCIL = { Id: '0xA1', IsWIP: false, Notes: '', StoryPacks: [PACK], NameInDatabase: 'Page_Council',
  AdvisorsPageProperties: { Name: 'The Royal Council', ImagePath: 'Connections/icon_cabinet', Positions: ['Position_GrandVizier', 'Position_Treasury'] }, Path: 'Rizia/Connections/Council' };
const SUMMARY = { Id: '0xU1', IsWIP: false, Notes: '', StoryPacks: [PACK], NameInDatabase: 'Rizia_Summary', SummaryProperties: { SummaryTitle: 'Summary', Segments: ['Rizia_SummarySegment_1', 'Rizia_SummarySegment_2'] }, Path: 'Rizia/Summary' };
const SEG = (n: string, t: string) => ({ Id: '0xE' + n, IsWIP: false, Notes: '', StoryPacks: [PACK], NameInDatabase: n,
  SummarySegmentProperties: { SegmentConditions: [{ Text: t, Condition: 'RiziaDLC.Police == true' }], DefaultSegmentText: '' }, Path: 'Rizia/Summary' });
const TPANEL = { Id: '0xW1', IsWIP: false, Notes: '', StoryPacks: [PACK], NameInDatabase: 'War_Tutorial_Panel', TutorialPanelProperties: { Pages: ['War_Tutorial_Page_Objective'], Title: 'War Tutorial' }, Path: 'Rizia/Tutorial Panel' };
const TPAGE = { Id: '0xW2', IsWIP: false, Notes: '', StoryPacks: [PACK], NameInDatabase: 'War_Tutorial_Page_Objective', TutorialPageProperties: { Title: 'Objective', ImagePath: 'Tutorial/tutorial_war_objective', Description: 'Win.' }, Path: 'Rizia/Tutorial Panel' };

const rx: RxFile = checkRx({
  stamp: 'Suzerain 4.0|db 1|runtime 0.3.0|index 1', format: 1, pack: PACK, enums: {},
  files: [
    { file: 'ConditionalInstructionData', fields: { [CIP]: 'object', [`${CIP}.IsDone`]: 'bool', [`${CIP}.CheckPerTurn`]: 'bool', [`${CIP}.ConditionalInstructions`]: 'list', [`${CIP}.ConditionalInstructions.*`]: 'object', [`${CIP}.ConditionalInstructions.*.Condition`]: 'rule', [`${CIP}.ConditionalInstructions.*.Instruction`]: 'lua' }, records: [ROUTINE, CALLED] },
    { file: 'CharacterData', fields: { CharacterProperties: 'object', 'CharacterProperties.IsPlayer': 'bool', 'CharacterProperties.CharacterName': 'text', 'CharacterProperties.ColourHexCode': 'color', 'CharacterProperties.CharacterTitle': 'text', 'CharacterProperties.PortraitImagePath': 'image' }, records: [HUGO, ALMA] },
    { file: 'HUDPeriodicStatModifierData', fields: { [MP]: 'object', [`${MP}.Variable`]: 'variable', [`${MP}.Condition`]: 'rule', [`${MP}.Description`]: 'text' }, records: [LINE] },
    { file: 'MapTokenData', fields: { MapTokenProperties: 'object', 'MapTokenProperties.Title': 'text', 'MapTokenProperties.Subtitle': 'text', 'MapTokenProperties.ImagePath': 'image', DescriptionProperties: 'object', 'DescriptionProperties.Description': 'text', StatusEffectsProperties: 'object', 'StatusEffectsProperties.ConditionalStatusEffectGroups': 'refs:ConditionalTokenStatusEffectGroupData' }, records: [PLACE] },
    { file: 'ConditionalTokenStatusEffectGroupData', fields: { ConditionalTokenStatusEffectGroupProperties: 'object', 'ConditionalTokenStatusEffectGroupProperties.StatusEffectConditions': 'list' }, records: [GROUP('Cities_Strike', 'City_Riots'), GROUP('Cities_Plague', 'City_Riots')] },
    { file: 'TokenStatusEffectData', fields: { TokenStatusEffectProperties: 'object' }, records: [STATUS] },
    { file: 'StoryPackDetails', fields: { FeatureFlagProperties: 'object', ...Object.fromEntries(Object.keys(DETAILS.FeatureFlagProperties).map(k => [`FeatureFlagProperties.${k}`, 'bool'])) }, records: [DETAILS] },
    { file: 'ConnectionData', fields: { ConnectionProperties: 'object', 'ConnectionProperties.Name': 'text', 'ConnectionProperties.Title': 'text', 'ConnectionProperties.ImagePath': 'image', 'ConnectionProperties.AffiliationName': 'text', 'ConnectionProperties.AffiliationImagePath': 'image' }, records: [PERSON('Council_GrandVizier_Hugo', 'Hugo'), PERSON('Council_Treasury_Vina', 'Vina')] },
    { file: 'ConnectionPositionData', fields: { ConnectionPositionProperties: 'object', 'ConnectionPositionProperties.Name': 'text', 'ConnectionPositionProperties.AssignedConnection': 'ref:ConnectionData', 'ConnectionPositionProperties.IsNotificationActive': 'bool', 'ConnectionPositionProperties.HideOnEmptyConnection': 'bool' },
      records: [POSTREC('Position_GrandVizier', 'Grand Vizier', 'Council_GrandVizier_Hugo'), POSTREC('Position_Treasury', 'Treasury', 'Council_Treasury_Vina')] },
    { file: 'AdvisorsPageData', fields: { AdvisorsPageProperties: 'object', 'AdvisorsPageProperties.Name': 'text', 'AdvisorsPageProperties.Positions': 'refs:ConnectionPositionData' }, records: [COUNCIL] },
    { file: 'SummaryData', fields: { SummaryProperties: 'object', 'SummaryProperties.Segments': 'refs:SummarySegmentData' }, records: [SUMMARY] },
    { file: 'SummarySegmentData', fields: { SummarySegmentProperties: 'object', 'SummarySegmentProperties.SegmentConditions': 'list', 'SummarySegmentProperties.DefaultSegmentText': 'text' }, records: [SEG('Rizia_SummarySegment_1', 'The revolution.'), SEG('Rizia_SummarySegment_2', 'The economy.')] },
    { file: 'TutorialPanelData', fields: { TutorialPanelProperties: 'object', 'TutorialPanelProperties.Title': 'text', 'TutorialPanelProperties.Pages': 'refs:TutorialPageData' }, records: [TPANEL] },
    { file: 'TutorialPageData', fields: { TutorialPageProperties: 'object', 'TutorialPageProperties.Title': 'text', 'TutorialPageProperties.ImagePath': 'image', 'TutorialPageProperties.Description': 'text' }, records: [TPAGE] },
  ],
});
rxFiles[PACK] = rx;
const VARS = ['RiziaDLC.Police', 'RiziaDLC.Recounted', 'RiziaDLC.Strike'];
const ix: GameIndex = normalizeIndex({
  stamp: 'Suzerain 4.0|db 1|runtime 0.3.0|index 10', gameVersion: '4.0', format: 10,
  flowRoots: [{ id: '0xR', name: 'Rizia' }],
  storypacks: [{ NameInDatabase: PACK, DisplayName: 'Rizia', RootContainer: '0xR', VariableSets: ['RiziaDLC', 'RiziaDLCSetup'], EntityPathPrefix: 'Rizia' }],
  variables: [...VARS.map(name => ({ name, type: 'Boolean', value: 'False' })), { name: 'RiziaDLC.Budget_Modifier_Security', type: 'Integer', value: '-1' },
    { name: 'RiziaDLC.Resources_Budget', type: 'Integer', value: '10' }, { name: 'RiziaDLCSetup.CurrentTurn', type: 'Integer', value: '1' }],
  entities: {
    ConditionalInstructionData: [{ id: '0xC1', name: ROUTINE.NameInDatabase, packs: [PACK] }, { id: '0xC2', name: CALLED.NameInDatabase, packs: [PACK] }],
    CharacterData: [{ id: '0xH1', name: 'Hugo Ravero', packs: [PACK], title: 'Hugo Ravero' }, { id: '0xH2', name: 'Alma Saltana', packs: [PACK] }],
    HUDPeriodicStatModifierData: [{ id: '0xL1', name: LINE.NameInDatabase, packs: [PACK], path: 'Rizia/HUD Panel/Modifiers/Budget', rule: LINE[MP].Condition }],
    HUDStatData: [{ id: '0xHS', name: 'Rizia_HUDStat_Budget', packs: [PACK], title: 'Budget', path: 'Rizia/HUD Panel' }],
    MapTokenData: [{ id: '0xT1', name: PLACE.NameInDatabase, packs: [PACK], title: 'Porte Drazon', kind: 'City' }],
    TokenStatusEffectData: [{ id: '0xS1', name: 'City_Riots', packs: [PACK] }],
    ConversationData: [{ id: '0xV1', name: 'Floating_Hugo_RoyalDecreeCounsel', packs: [PACK], title: 'Meeting with Hugo' }],
    ReusableDecreesPanelData: [{ id: '0xDP', name: 'Rizia_DecreesPanel', packs: [PACK], path: 'Rizia/Decrees' }],
    ConnectionData: [{ id: '0xPC', name: 'Council_GrandVizier_Hugo', packs: [PACK], title: 'Hugo' }, { id: '0xPV', name: 'Council_Treasury_Vina', packs: [PACK], title: 'Vina' }],
    ConnectionPositionData: [{ id: '0xQG', name: 'Position_GrandVizier', packs: [PACK] }, { id: '0xQT', name: 'Position_Treasury', packs: [PACK] }],
    AdvisorsPageData: [{ id: '0xA1', name: 'Page_Council', packs: [PACK], title: 'The Royal Council' }],
    SummaryData: [{ id: '0xU1', name: 'Rizia_Summary', packs: [PACK] }],
    SummarySegmentData: [{ id: '0xE1', name: 'Rizia_SummarySegment_1', packs: [PACK], lines: [{ t: 'The revolution.', c: 'RiziaDLC.Police == true' }] }, { id: '0xE2', name: 'Rizia_SummarySegment_2', packs: [PACK], lines: [{ t: 'The economy.', c: 'RiziaDLC.Police == true' }] }],
    TutorialPanelData: [{ id: '0xW1', name: 'War_Tutorial_Panel', packs: [PACK], title: 'War Tutorial' }],
  },
  luaFunctions: [{ name: 'EvaluateConditionalInstruction', params: [{ name: 'name', type: 'String' }], returns: 'Void' },
    { name: 'AssignConnection', params: [{ name: 'page', type: 'String' }, { name: 'position', type: 'String' }, { name: 'connection', type: 'String' }], returns: 'Void' },
    { name: 'SetupAndShowTutorialPanel', params: [{ name: 'name', type: 'String' }], returns: 'Void' }],
} as any);

function project(): Mod {
  const m = newMod(PACK); m.id = 'forms2-test'; m.name = 'Forms two'; m.idSeed = '4322';
  m.variables.push({ name: 'FormsTwo.Angry', type: 'Boolean', value: 'False', description: '' }, { name: 'FormsTwo.Cost', type: 'Integer', value: '-3', description: '' });
  m.images = [{ name: 'hugo_old', w: 278, h: 278, data: '' }, { name: 'porte_ruins', w: 512, h: 512, data: '' }] as any;
  return m;
}
function add(m: Mod, type: string, title: string, more: Record<string, any>, pick?: string[]): Item {
  const ty = typeById(type)!;
  const it = newItem(m, ty, title);
  Object.assign(it, more);
  for (const k of pick ?? []) ty.picked?.(it, k, m.pack);
  m.items.push(it);
  return it;
}
const errs = (o: any) => o.errors.join(' / ');
const warns = (o: any) => o.warnings.join(' / ');
const patches = (o: any, file: string) => (o.files[file]?.items ?? []) as any[];
const L = `${CIP}.ConditionalInstructions`;

// ---- The types are registered, in one family each ----
for (const id of ['routineedit', 'characteredit', 'mapplaceedit', 'storyflags', 'cabinet', 'govpost', 'helppanel']) {
  ok(TYPES.some(t => t.id === id), `${id} is a type`);
  ok(FAMILIES.filter(f => f.types.includes(id)).length === 1, `${id} is in one family`);
}

// ---- Routine edit ----
{
  const m = project();
  const it = add(m, 'routineedit', 'Security', { record: ROUTINE.NameInDatabase,
    rows: [
      { at: '0', action: 'change', newRule: '', alsoIf: 'FormsTwo.Angry == false', orIf: '', newEffects: 'RiziaDLC.Budget_Modifier_Security = -1', alsoDo: '' },
      { at: '1', action: 'change', newRule: '', alsoIf: '', orIf: 'RiziaDLC.Strike == true', newEffects: '', alsoDo: 'FormsTwo.Angry = true' },
      { at: '2', action: 'remove', newRule: '', alsoIf: '', orIf: '', newEffects: '', alsoDo: '' }],
    added: [{ cond: 'FormsTwo.Angry == true', effects: 'RiziaDLC.Budget_Modifier_Security = -4' }] }, ['record']);
  ok(it.expects[ek('ConditionalInstructionData', ROUTINE.NameInDatabase, `${L}.2`)] === fpValue(ROUTINE[CIP].ConditionalInstructions[2]), 'picking notes each row’s fingerprint');
  const out = compile(m, ix);
  ok(out.errors.length === 0, 'a routine edit compiles: ' + errs(out));
  const p = patches(out, 'ConditionalInstructionData');
  ok(p.every(x => x.$patch === true && x.NameInDatabase === ROUTINE.NameInDatabase), 'every record written is a patch of the game’s routine: ' + JSON.stringify(p));
  const r0 = p.find(x => x.$set?.[`${L}.0.Instruction`]);
  ok(r0 && r0.$set[`${L}.0.Instruction`] === 'RiziaDLC.Budget_Modifier_Security = -1' && r0.$expect[`${L}.0`] === fpValue(ROUTINE[CIP].ConditionalInstructions[0])
    && r0.$expect[`${L}.0.Instruction`] === fpText(ROUTINE[CIP].ConditionalInstructions[0].Instruction), 'a row’s changes replaced through the list, the row’s fingerprint expected: ' + JSON.stringify(r0));
  ok(p.some(x => x.$andRule?.[`${L}.0.Condition`] === 'FormsTwo.Angry == false'), 'also only runs if');
  const or1 = p.find(x => x.$appendText?.[`${L}.1.Condition`]);
  ok(or1 && or1.$prependText[`${L}.1.Condition`] === '(' && or1.$appendText[`${L}.1.Condition`] === ') || (RiziaDLC.Strike == true)', 'also runs if');
  ok(p.some(x => x.$appendText?.[`${L}.1.Instruction`] === ';\nFormsTwo.Angry = true'), 'also does, after the game’s (which doesn’t end with “;”)');
  const rem = p.find(x => x.$removeFrom);
  ok(rem && JSON.stringify(rem.$removeFrom) === JSON.stringify({ [L]: { fingerprints: [fpValue(ROUTINE[CIP].ConditionalInstructions[2])] } }), 'row 3 taken out by its fingerprint');
  const app = p.find(x => x[CIP]?.$append);
  ok(app && JSON.stringify(app[CIP].$append.ConditionalInstructions) === JSON.stringify([{ Condition: 'FormsTwo.Angry == true', Instruction: 'RiziaDLC.Budget_Modifier_Security = -4' }]), 'a new row appended: ' + JSON.stringify(app));
  ok(p.indexOf(r0) < p.indexOf(rem) && p.indexOf(rem) < p.indexOf(app), 'fields first, then the removal, then the addition');
  ok(out.manifest.requiresKit === '0.3.0' && out.uses?.includes(RECORD_OPS), 'needs Story Kit 0.3.0 (fields inside the rows list): ' + out.manifest.requiresKit);
  // Changes with an "if" in a new row are converted to Lua (the editor's luaPass reaches appended rows).
  const mi = project();
  add(mi, 'routineedit', 'If', { record: ROUTINE.NameInDatabase, added: [{ cond: '', effects: 'if FormsTwo.Angry == true then\n  RiziaDLC.Budget_Modifier_Security = -5\nend' }] }, ['record']);
  const oi = compile(mi, ix);
  const ai = patches(oi, 'ConditionalInstructionData').find(x => x[CIP]?.$append);
  ok(oi.errors.length === 0 && /if\b/.test(ai?.[CIP].$append.ConditionalInstructions[0].Instruction ?? '') && !ai[CIP].$append.ConditionalInstructions[0].Instruction.includes('then\n  RiziaDLC'), 'an “if” in a new row is written as the game’s Lua: ' + errs(oi) + JSON.stringify(ai));
  // Only new rows of a group field: no newer kit.
  const ma = project();
  add(ma, 'routineedit', 'Add', { record: ROUTINE.NameInDatabase, added: [{ cond: '', effects: 'FormsTwo.Angry = true' }] }, ['record']);
  ok(compile(ma, ix).manifest.requiresKit !== '0.3.0', 'only new rows need no newer Story Kit');
  // Checks
  const bad = project();
  add(bad, 'routineedit', 'Bad', { record: ROUTINE.NameInDatabase,
    rows: [{ at: '2', action: 'change', orIf: 'RiziaDLC.Strike == true' }, { at: '2', action: 'remove' }, { at: '', action: 'change' }, { at: '7', action: 'change', alsoDo: 'FormsTwo.Angry = true' }].map(o => ({ newRule: '', alsoIf: '', orIf: '', newEffects: '', alsoDo: '', ...o })),
    added: [{ cond: 'x ==', effects: '' }] }, ['record']);
  const ob = compile(bad, ix);
  ok(ob.errors.some(e => e.includes('changes row 3 again')), 'two changes of one row: ' + errs(ob));
  ok(ob.errors.some(e => e.includes('doesn’t say which')), 'a change with no row');
  ok(ob.errors.some(e => e.includes('has no row 8')), 'a row the routine hasn’t');
  ok(ob.errors.some(e => e.includes('New row A has no changes')), 'a new row with no changes');
  ok(ob.warnings.some(w => w.includes('always runs') && w.includes('changes nothing')), 'either on a row with no rule: ' + warns(ob));
  const called = project();
  add(called, 'routineedit', 'Called', { record: CALLED.NameInDatabase, added: [{ cond: '', effects: 'FormsTwo.Angry = true' }] }, ['record']);
  ok(compile(called, ix).warnings.some(w => w.includes('doesn’t check this routine by itself')), 'a routine only called by the game’s changes is noted');
  ok(schedule(ROUTINE).startsWith('Checked when each turn begins') && schedule(CALLED).startsWith('Run only when'), 'its schedule in words: ' + schedule(ROUTINE));
  const none = project(); add(none, 'routineedit', 'None', {});
  ok(compile(none, ix).errors.some(e => e.includes('Pick the routine')), 'no routine picked');
  const gone = project(); add(gone, 'routineedit', 'Gone', { record: 'NoSuch' });
  ok(compile(gone, ix).errors.some(e => e.includes('no routine “NoSuch”')), 'a routine the game hasn’t');
  // A game update since: found, and "It still fits" notes the new fingerprints.
  const st = project();
  const sit = add(st, 'routineedit', 'Stale', { record: ROUTINE.NameInDatabase, rows: [{ at: '1', action: 'change', newRule: '', alsoIf: '', orIf: '', newEffects: 'FormsTwo.Angry = true', alsoDo: '' }] }, ['record']);
  const before = ROUTINE[CIP].ConditionalInstructions[1].Instruction;
  ROUTINE[CIP].ConditionalInstructions[1].Instruction = 'RiziaDLC.Budget_Modifier_Security = 1';
  ok(compile(st, ix).errors.some(e => e.includes('The game changed this routine') && e.includes('row 2')), 'a game update since is found: ' + errs(compile(st, ix)));
  typeById('routineedit')!.picked!(sit, '', PACK);
  ok(compile(st, ix).errors.length === 0, '“It still fits” notes the game’s new fingerprints');
  ROUTINE[CIP].ConditionalInstructions[1].Instruction = before;
  // An older project
  const old = project();
  old.items.push({ id: 'x1', type: 'routineedit', key: 'Old_Edit', title: 'Old', record: ROUTINE.NameInDatabase } as any);
  const oi2 = migrateMod(JSON.parse(JSON.stringify(old))).items[0] as any;
  ok(Array.isArray(oi2.rows) && Array.isArray(oi2.added) && oi2.expects && typeof oi2.expects === 'object', 'an older routine edit gets the newer fields');
}

// ---- Character edit ----
{
  const m = project();
  add(m, 'characteredit', 'Hugo', { record: 'Hugo Ravero', newRole: 'Former Grand Vizier', newColour: '7a2e2e', portrait: 'hugo_old', newName: 'Old Hugo' }, ['record']);
  const out = compile(m, ix);
  ok(out.errors.length === 0, 'a character edit compiles: ' + errs(out));
  const c = patches(out, 'CharacterData');
  const role = c.find(p => p.CharacterProperties?.CharacterTitle);
  ok(role && role.$patch && role.CharacterProperties.CharacterTitle === 'Former Grand Vizier' && role.$expect['CharacterProperties.CharacterTitle'] === fpText('Grand Vizier'), 'the role with its fingerprint: ' + JSON.stringify(role));
  ok(c.some(p => p.CharacterProperties?.ColourHexCode === '#7A2E2E'), 'the colour, written as the game writes it');
  ok(c.some(p => p.CharacterProperties?.PortraitImagePath === 'mod:forms2-test/hugo_old' && p.$expect['CharacterProperties.PortraitImagePath'] === fpText('Portraits/p_hugo')), 'the portrait, one of the mod’s pictures');
  ok(c.some(p => p.CharacterProperties?.CharacterName === 'Old Hugo'), 'the name shown');
  ok(out.manifest.requiresKit !== '0.3.0', 'a character edit needs no newer Story Kit: ' + out.manifest.requiresKit);
  const g = project();
  add(g, 'characteredit', 'Alma face', { record: 'Hugo Ravero', gamePortrait: 'Portraits/p_alma' }, ['record']);
  ok(patches(compile(g, ix), 'CharacterData').some(p => p.CharacterProperties?.PortraitImagePath === 'Portraits/p_alma'), 'another of the game’s portraits');
  const bad = project();
  add(bad, 'characteredit', 'Bad', { record: 'Hugo Ravero', newColour: 'red', portrait: 'nope' }, ['record']);
  add(bad, 'characteredit', 'Nothing', { record: 'Alma Saltana' }, ['record']);
  const ob = compile(bad, ix);
  ok(ob.errors.some(e => e.includes('isn’t a colour')) && ob.errors.some(e => e.includes('“nope”')), 'a bad colour and a picture not uploaded: ' + errs(ob));
  ok(ob.warnings.some(w => w.includes('changes nothing')), 'an edit changing nothing is noted');
  const st = project();
  const sit = add(st, 'characteredit', 'Stale', { record: 'Hugo Ravero', newRole: 'X' }, ['record']);
  HUGO.CharacterProperties.CharacterTitle = 'Vizier';
  ok(compile(st, ix).errors.some(e => e.includes('changed this character') && e.includes('role')), 'a game update since is found');
  typeById('characteredit')!.picked!(sit, '', PACK);
  ok(compile(st, ix).errors.length === 0, '“It still fits”');
  HUGO.CharacterProperties.CharacterTitle = 'Grand Vizier';
}

// ---- A game resource line's amount ----
{
  const m = project();
  const it = add(m, 'resource', 'Security costs less', { kind: 'amount', amountLine: LINE.NameInDatabase, amountFrom: 'fixed', amount: -1, newReason: '{amount} per turn from a lean police' }, ['amountLine']);
  const out = compile(m, ix);
  ok(out.errors.length === 0, 'a game line’s amount compiles: ' + errs(out));
  const l = patches(out, 'HUDPeriodicStatModifierData');
  const v = l.find(p => p[MP]?.Variable);
  const own = `Forms2Test.Modifier_${it.key.replace(/^Forms2Test_/, '')}`;
  ok(v && v.$patch && v.NameInDatabase === LINE.NameInDatabase && v[MP].Variable === own && v.$expect[`${MP}.Variable`] === fpText(LINE[MP].Variable), 'the line reads the mod’s own amount: ' + JSON.stringify(l));
  ok(l.some(p => p[MP]?.Description === '{0} per turn from a lean police'), 'with its new “shown as”');
  ok((out.files._Variables?.items ?? []).some((x: any) => x.name === own && x.value === '-1' && x.type === 'Integer'), 'the amount is a memory item of the mod’s: ' + JSON.stringify(out.files._Variables?.items));
  ok(!patches(out, 'HUDStatData').length, 'the line isn’t added to its resource again');
  const mm = project();
  add(mm, 'resource', 'From memory', { kind: 'amount', amountLine: LINE.NameInDatabase, amountFrom: 'memory', amountVar: 'FormsTwo.Cost' }, ['amountLine']);
  const om = compile(mm, ix);
  ok(om.errors.length === 0 && patches(om, 'HUDPeriodicStatModifierData').some(p => p[MP]?.Variable === 'FormsTwo.Cost') && !(om.files._Variables?.items ?? []).some((x: any) => x.name.includes('Modifier_')), 'or the value of a number memory item: ' + errs(om));
  const bad = project();
  add(bad, 'resource', 'No line', { kind: 'amount', amount: 2 });
  add(bad, 'resource', 'Gone', { kind: 'amount', amountLine: 'NoSuchLine', amount: 'x' });
  const ob = compile(bad, ix);
  ok(ob.errors.some(e => e.includes('Pick the game’s line whose amount')) && ob.errors.some(e => e.includes('whole number')) && ob.errors.some(e => e.includes('no resource line “NoSuchLine”')), 'its checks: ' + errs(ob));
  // The other kinds are as before, and an older line gets the new fields.
  const old = project();
  old.items.push({ id: 'r1', type: 'resource', key: 'Old_Line', title: 'Old', stat: 'Rizia_HUDStat_Budget', amount: 2, rule: '', reason: 'x' } as any);
  const oi = migrateMod(JSON.parse(JSON.stringify(old))).items[0] as any;
  ok(oi.kind === 'line' && oi.amountLine === '' && oi.newReason === '' && typeof oi.expects === 'object', 'an older resource line migrates');
  ok(patches(compile(old, ix), 'HUDStatData').length === 1, 'a line of the mod’s own is still added to its resource');
}

// ---- Map place edit ----
{
  const m = project();
  add(m, 'mapstatus', 'Martial law', { place: PLACE.NameInDatabase, text: 'Soldiers in the streets.', icon: 'Icons/ui_icon_police', color: 'RedNegative', show: 'rule', rule: 'FormsTwo.Angry == true' });
  const st = m.items[0];
  add(m, 'mapplaceedit', 'Porte', { record: PLACE.NameInDatabase, newSubtitle: 'Capital, in ruins', picture: 'porte_ruins', appendDescription: 'Half of it burned in the riots.',
    statuses: [{ status: 'City_Riots', rule: 'RiziaDLC.Strike == true' }, { status: st.key, rule: 'FormsTwo.Angry == true' }], dropGroups: [{ group: 'Cities_Plague' }] }, ['record']);
  const out = compile(m, ix);
  ok(out.errors.length === 0, 'a map place edit compiles: ' + errs(out));
  const t = patches(out, 'MapTokenData').filter(p => p.NameInDatabase === PLACE.NameInDatabase);
  ok(t.some(p => p.MapTokenProperties?.Subtitle === 'Capital, in ruins' && p.$expect['MapTokenProperties.Subtitle'] === fpText('Capital')), 'the subtitle with its fingerprint');
  ok(t.some(p => p.MapTokenProperties?.ImagePath === 'mod:forms2-test/porte_ruins'), 'the picture');
  ok(t.some(p => p.$appendText?.['DescriptionProperties.Description'] === '\n\nHalf of it burned in the riots.'), 'a paragraph added');
  const g = patches(out, 'ConditionalTokenStatusEffectGroupData')[0];
  const conds = g?.ConditionalTokenStatusEffectGroupProperties.StatusEffectConditions;
  ok(g && conds.length === 2 && conds[0].StatusEffect === 'City_Riots' && conds[0].Condition === 'RiziaDLC.Strike == true' && conds[1].StatusEffect === st.key, 'a status group of the mod’s: ' + JSON.stringify(g));
  ok(t.some(p => JSON.stringify(p.StatusEffectsProperties?.$append?.ConditionalStatusEffectGroups) === JSON.stringify([g.NameInDatabase])), 'added to the place: ' + JSON.stringify(t));
  ok(t.some(p => JSON.stringify(p.$removeFrom) === JSON.stringify({ 'StatusEffectsProperties.ConditionalStatusEffectGroups': { values: ['Cities_Plague'] } })), 'a group of the game’s taken off');
  ok(out.manifest.requiresKit === '0.3.0', 'taking a group off needs Story Kit 0.3.0');
  const w = project();
  add(w, 'mapplaceedit', 'Words', { record: PLACE.NameInDatabase, newTitle: 'Drazon' }, ['record']);
  ok(compile(w, ix).manifest.requiresKit !== '0.3.0', 'words alone need no newer kit');
  const bad = project();
  add(bad, 'mapplaceedit', 'Bad', { record: PLACE.NameInDatabase, statuses: [{ status: '', rule: '' }, { status: 'NoStatus', rule: 'true' }], dropGroups: [{ group: 'Cities_Other' }] }, ['record']);
  const ob = compile(bad, ix);
  ok(ob.errors.some(e => e.includes('doesn’t say which status')) && ob.errors.some(e => e.includes('has no rule')) && ob.errors.some(e => e.includes('“NoStatus”')) && ob.errors.some(e => e.includes('no group “Cities_Other”')), 'its checks: ' + errs(ob));
}

// ---- Decree counsel ----
{
  const m = project();
  add(m, 'decree', 'Police reform', { description: 'x', onEnact: 'RiziaDLC.Police = false', counselIf: 'RiziaDLCSetup.CurrentTurn < 10', counselConversation: 'Floating_Hugo_RoyalDecreeCounsel', counselText: 'The Grand Vizier wants a word.' });
  const out = compile(m, ix);
  const d = patches(out, 'DecreeData')[0]?.DecreeProperties;
  ok(out.errors.length === 0 && d.DecreeCounselCondition === 'RiziaDLCSetup.CurrentTurn < 10' && d.DecreeCounselConversation === 'Floating_Hugo_RoyalDecreeCounsel' && d.DecreeCounselConfirmationText === 'The Grand Vizier wants a word.', 'a decree with counsel: ' + errs(out) + JSON.stringify(d));
  ok(out.manifest.requiresKit !== '0.3.0', 'counsel needs no newer Story Kit');
  const bad = project();
  add(bad, 'decree', 'No conversation', { description: 'x', onEnact: 'x = 1', counselIf: 'true' });
  add(bad, 'decree', 'Unknown', { description: 'x', onEnact: 'x = 1', counselIf: 'true', counselConversation: 'NoSuchTalk', counselText: 'x' });
  const ob = compile(bad, ix);
  ok(ob.errors.some(e => e.includes('names no conversation')) && ob.errors.some(e => e.includes('“NoSuchTalk”')), 'its checks: ' + errs(ob));
  // A counsel conversation of the mod's that never enacts the decree is noted; one that does isn't.
  const own = project();
  const cv = { ...newConversation('Forms2Test_Counsel'), autoKey: false, title: 'Counsel', token: PLACE.NameInDatabase };
  own.conversations.push(cv);
  const dk = add(own, 'decree', 'Reform', { description: 'x', onEnact: 'RiziaDLC.Police = false', counselIf: 'true', counselConversation: cv.key, counselText: 'A word first.' });
  ok(compile(own, ix).warnings.some(w => w.includes('never enacts the decree')), 'a counsel conversation that never enacts the decree: ' + warns(compile(own, ix)));
  cv.onEnd = `EnactDecree("${dk.key}")`;
  const oo = compile(own, ix);
  ok(!oo.warnings.some(w => w.includes('never enacts')) && !oo.warnings.some(w => w.includes('isn’t placed')), 'one that enacts it, opened by the decree (no “never placed”): ' + warns(oo));
  const old = project();
  old.items.push({ id: 'd1', type: 'decree', key: 'Old_Decree', title: 'Old', description: 'x', category: 'Economy', panel: '', cost: '', unlock: 'start', availableIf: '', fromTurn: null, fromStep: null, blocked: [], onEnact: 'x', reactions: [] } as any);
  const mig = migrateMod(JSON.parse(JSON.stringify(old)));
  const od = patches(compile(mig, ix), 'DecreeData')[0]?.DecreeProperties;
  ok((mig.items[0] as any).counselIf === '' && od.DecreeCounselCondition === '' && od.DecreeCounselConversation === '', 'an older decree asks for no counsel, as before');
}

// ---- Story panels ----
{
  const m = project();
  const it = add(m, 'storyflags', 'Panels', { NewsPanel: 'on', ConnectionsPanel: 'off' });
  const out = compile(m, ix);
  ok(out.errors.length === 0, 'story panels compile: ' + errs(out));
  const p = patches(out, 'StoryPackDetails');
  ok(p.length === 2 && p.every(x => x.NameInDatabase === 'StoryPackDetails_Rizia' && x.$patch && !('CodexPanel' in x.FeatureFlagProperties))
    && p[0].FeatureFlagProperties.NewsPanel === true && p[0].$expect['FeatureFlagProperties.NewsPanel'] === fpValue(false)
    && p[1].FeatureFlagProperties.ConnectionsPanel === false && p[1].$expect['FeatureFlagProperties.ConnectionsPanel'] === fpValue(true),
    'a patch of the story’s details per switch changed, the game’s value expected (another update’s change to one skips only that one): ' + JSON.stringify(p));
  ok(out.manifest.requiresKit !== '0.3.0', 'switches are fields of a group: any Story Kit: ' + out.manifest.requiresKit);
  ok(out.warnings.some(w => w.includes('Newspapers is turned on') && w.includes('no newspaper')), 'the news panel on with no newspaper is noted: ' + warns(out));
  add(m, 'newspaper', 'Gazette', { logo: 'hugo_old', button: 'hugo_old' });
  ok(!compile(m, ix).warnings.some(w => w.includes('no newspaper')), 'a newspaper of the mod quiets it');
  it.CodexPanel = 'on';
  ok(compile(m, ix).warnings.some(w => w.includes('Codex is already on')), 'a switch already as asked is noted');
  const none = project(); add(none, 'storyflags', 'Nothing', {});
  ok(compile(none, ix).warnings.some(w => w.includes('changes nothing')) && !patches(compile(none, ix), 'StoryPackDetails').length, 'nothing switched: nothing written, noted');
  const two = project(); add(two, 'storyflags', 'A', { NewsPanel: 'on' }); add(two, 'storyflags', 'B', { JournalPanel: 'off' });
  ok(compile(two, ix).errors.some(e => e.includes('more than one')), 'two of them in a mod is an error');
  const old: any = { id: 'x', type: 'storyflags', key: 'K', title: 'Old', NewsPanel: true };
  typeById('storyflags')!.migrate!(old, project());
  ok(old.NewsPanel === 'keep' && old.JournalPanel === 'keep', 'migrate: unknown values become “as the game has it”');
}

// ---- Cabinet member and government post ----
{
  const m = project();
  const who = add(m, 'cabinet', 'Lena Voss', { role: 'Bridges', picture: 'hugo_old', party: 'Builders' });
  const post = add(m, 'govpost', 'Minister of Bridges', { page: 'Page_Council', place: '1', holder: who.key, hideVacant: true });
  const out = compile(m, ix);
  ok(out.errors.length === 0, 'a cabinet member and a post compile: ' + errs(out));
  const person = patches(out, 'ConnectionData')[0];
  ok(person?.NameInDatabase === who.key && person.$clone === 'Council_GrandVizier_Hugo' && person.ConnectionProperties.Name === 'Lena Voss' && person.ConnectionProperties.Title === 'Bridges'
    && person.ConnectionProperties.ImagePath === 'mod:forms2-test/hugo_old' && person.ConnectionProperties.AffiliationName === 'Builders', 'the person, a copy of one of the game’s: ' + JSON.stringify(person));
  const pp = patches(out, 'ConnectionPositionData')[0];
  ok(pp?.NameInDatabase === post.key && pp.$clone === 'Position_GrandVizier' && pp.ConnectionPositionProperties.AssignedConnection === who.key && pp.ConnectionPositionProperties.HideOnEmptyConnection === true, 'the post, a copy of the page’s first post, held by the person: ' + JSON.stringify(pp));
  const pg = patches(out, 'AdvisorsPageData')[0];
  ok(pg?.NameInDatabase === 'Page_Council' && JSON.stringify(pg.AdvisorsPageProperties.$insert) === JSON.stringify({ Positions: { at: 1, values: [post.key] } }), 'put on the page at its place: ' + JSON.stringify(pg));
  ok(!out.warnings.some(w => w.includes('never shows')), 'a person who holds a post of the mod isn’t “never shown”: ' + warns(out));
  // the mod's people and posts are offered by "Put someone in a position" (and accepted by its checks)
  const { kindOptions } = await import('../src/lib/luafns.ts');
  ok(kindOptions('connection', { ix, mod: m }).some(o => o.value === who.key) && kindOptions('position', { ix, mod: m }).some(o => o.value === post.key), 'pickers include the mod’s people and posts');
  const c = add(m, 'routine', 'Swap', { rules: [{ cond: 'true', effects: `AssignConnection("Page_Council", "${post.key}", "Council_Treasury_Vina")` }] });
  ok(!compile(m, ix).errors.some(e => e.includes(post.key)), 'a change naming the mod’s post is accepted: ' + errs(compile(m, ix)));
  m.items.splice(m.items.indexOf(c), 1);
  // last on the page: appended
  post.place = '';
  ok(JSON.stringify(patches(compile(m, ix), 'AdvisorsPageData')[0].AdvisorsPageProperties.$append) === JSON.stringify({ Positions: [post.key] }), 'no place: appended last');
  // holds one of the game's posts from the start
  const m2 = project();
  const v = add(m2, 'cabinet', 'Ana', { gamePicture: 'Codex Entries/c_vina', startPost: 'Position_Treasury' });
  const o2 = compile(m2, ix);
  const hold = patches(o2, 'ConnectionPositionData').find(x => x.$patch);
  ok(o2.errors.length === 0 && hold?.NameInDatabase === 'Position_Treasury' && hold.ConnectionPositionProperties.AssignedConnection === v.key && hold.$expect['ConnectionPositionProperties.AssignedConnection'] === fpValue('Council_Treasury_Vina'),
    'holds a game post from the start: a patch with the game’s holder expected: ' + errs(o2) + JSON.stringify(hold));
  ok(patches(o2, 'ConnectionData')[0].ConnectionProperties.ImagePath === 'Codex Entries/c_vina', 'a picture of the game’s');
  // checks
  const m3 = project();
  add(m3, 'cabinet', 'Nobody', {});
  add(m3, 'govpost', 'Nowhere', { page: 'Page_Nope', holder: 'Someone' });
  const o3 = compile(m3, ix);
  ok(o3.warnings.some(w => w.includes('no picture')) && o3.warnings.some(w => w.includes('never shows them')), 'a person with no picture and no post is noted: ' + warns(o3));
  ok(o3.errors.some(e => e.includes('no page “Page_Nope”')) && o3.errors.some(e => e.includes('“Someone” is neither')), 'an unknown page and holder are errors: ' + errs(o3));
}

// ---- A summary segment of its own ----
{
  const m = project();
  const it = add(m, 'rowsedit', 'Bridges', { target: '$new', segAt: '1', rows: [{ text: 'The bridge stands.', rule: 'FormsTwo.Angry == false' }], otherwise: 'No bridge.' });
  const out = compile(m, ix);
  ok(out.errors.length === 0, 'a new segment compiles: ' + errs(out));
  const seg = patches(out, 'SummarySegmentData')[0];
  ok(seg?.NameInDatabase === it.key && seg.SummarySegmentProperties.DefaultSegmentText === 'No bridge.' && seg.SummarySegmentProperties.SegmentConditions[0].Condition === 'FormsTwo.Angry == false', 'the segment: ' + JSON.stringify(seg));
  const sum = patches(out, 'SummaryData')[0];
  ok(sum?.$patch && JSON.stringify(sum.SummaryProperties.$insert) === JSON.stringify({ Segments: { at: 1, values: [it.key] } }), 'put among the summary’s segments at its place: ' + JSON.stringify(sum));
  it.segAt = '';
  ok(JSON.stringify(patches(compile(m, ix), 'SummaryData')[0]) === JSON.stringify({ NameInDatabase: 'Rizia_Summary', $patch: true, $append: { 'SummaryProperties.Segments': [it.key] } })
    || JSON.stringify(patches(compile(m, ix), 'SummaryData')[0]).includes('"$append"'), 'no place: last: ' + JSON.stringify(patches(compile(m, ix), 'SummaryData')[0]));
  it.segAt = '7';
  ok(compile(m, ix).errors.some(e => e.includes('has 2 segments')), 'a place past the end is an error');
  const old: any = { id: 'x', type: 'rowsedit', key: 'K', title: 'Old', target: 'SummarySegmentData/Rizia_SummarySegment_1', at: 'first', after: 0, rows: [] };
  typeById('rowsedit')!.migrate!(old, project());
  ok(old.segAt === '' && old.otherwise === '', 'migrate: older rows edits get the new fields empty');
}

// ---- Help panel ----
{
  const m = project();
  const it = add(m, 'helppanel', 'How bridges work', { pages: [{ heading: 'Building', picture: 'porte_ruins', text: 'Build.' }, { heading: 'Crossing', picture: '', text: 'Cross.' }] });
  let out = compile(m, ix);
  ok(out.errors.length === 0, 'a help panel compiles: ' + errs(out));
  const pages = patches(out, 'TutorialPageData'), panel = patches(out, 'TutorialPanelData')[0];
  ok(pages.length === 2 && pages[0].$clone === 'War_Tutorial_Page_Objective' && pages[0].TutorialPageProperties.ImagePath === 'mod:forms2-test/porte_ruins' && pages[1].TutorialPageProperties.Title === 'Crossing', 'its pages, copies of the game’s: ' + JSON.stringify(pages));
  ok(panel?.NameInDatabase === it.key && panel.$clone === 'War_Tutorial_Panel' && JSON.stringify(panel.TutorialPanelProperties.Pages) === JSON.stringify(pages.map(p => p.NameInDatabase)) && panel.TutorialPanelProperties.Title === 'How bridges work', 'the panel lists them: ' + JSON.stringify(panel));
  ok(out.warnings.some(w => w.includes('Nothing opens it')) && out.warnings.some(w => w.includes('Page 2 has no picture')), 'nothing opening it, and a page with no picture, are noted: ' + warns(out));
  add(m, 'routine', 'Open', { rules: [{ cond: 'true', effects: `SetupAndShowTutorialPanel("${it.key}")` }] });
  out = compile(m, ix);
  ok(!out.warnings.some(w => w.includes('Nothing opens it')) && !out.errors.some(e => e.includes(it.key)), 'opened by a change (which accepts the mod’s panel): ' + errs(out) + warns(out));
  const { kindOptions } = await import('../src/lib/luafns.ts');
  ok(kindOptions('tutorialPanel', { ix, mod: m })[0]?.value === it.key, 'the picker offers it first');
  it.pages = [{ heading: '', picture: '', text: '' }];
  ok(compile(m, ix).errors.some(e => e.includes('neither a heading nor a text')), 'an empty page is an error');
}

// ---- Round trip: the runtime merges what the forms wrote into the game's files ----
{
  const m = project();
  add(m, 'routineedit', 'Security', { record: ROUTINE.NameInDatabase,
    rows: [{ at: '1', action: 'change', newRule: '', alsoIf: 'FormsTwo.Angry == false', orIf: '', newEffects: '', alsoDo: 'FormsTwo.Angry = true' }, { at: '2', action: 'remove', newRule: '', alsoIf: '', orIf: '', newEffects: '', alsoDo: '' }],
    added: [{ cond: 'FormsTwo.Angry == true', effects: 'RiziaDLC.Budget_Modifier_Security = -4' }] }, ['record']);
  add(m, 'characteredit', 'Hugo', { record: 'Hugo Ravero', newRole: 'Former Grand Vizier', gamePortrait: 'Portraits/p_alma' }, ['record']);
  const ln = add(m, 'resource', 'Lean police', { kind: 'amount', amountLine: LINE.NameInDatabase, amountFrom: 'fixed', amount: -1 }, ['amountLine']);
  add(m, 'mapplaceedit', 'Porte', { record: PLACE.NameInDatabase, newTitle: 'Drazon', statuses: [{ status: 'City_Riots', rule: 'RiziaDLC.Strike == true' }], dropGroups: [{ group: 'Cities_Plague' }] }, ['record']);
  add(m, 'storyflags', 'Panels', { NewsPanel: 'on', CodexPanel: 'off' });
  const who = add(m, 'cabinet', 'Lena Voss', { gamePicture: 'Codex Entries/c_vina' });
  const post = add(m, 'govpost', 'Minister of Bridges', { page: 'Page_Council', place: '0', holder: who.key });
  const seg = add(m, 'rowsedit', 'Bridges', { target: '$new', segAt: '1', rows: [{ text: 'The bridge stands.', rule: 'true' }], otherwise: '' });
  const help = add(m, 'helppanel', 'Help', { pages: [{ heading: 'One', picture: '', text: 'First.' }] });
  const out = compile(m, ix);
  ok(out.errors.length === 0, 'the round-trip mod compiles: ' + errs(out));
  const here = dirname(fileURLToPath(import.meta.url));
  const dll = join(here, '..', '..', 'tests', 'MergeTest', 'bin', 'Release', 'net6.0', 'MergeTest.dll');
  if (!existsSync(dll)) console.log('skip the merge round trip (build tests/MergeTest first)');
  else {
    const dir = mkdtempSync(join(tmpdir(), 'forms2-test-'));
    try {
      const game = join(dir, 'game'), modDir = join(dir, 'mod'), outDir = join(dir, 'out');
      mkdirSync(game); mkdirSync(join(modDir, 'data'), { recursive: true });
      for (const e of rx.files) writeFileSync(join(game, `${e.file}.json`), JSON.stringify({ items: e.records }));
      writeFileSync(join(game, '_Variables.json'), JSON.stringify({ items: [] }));
      writeFileSync(join(game, '_StoryPacks.json'), JSON.stringify({ items: [{ NameInDatabase: PACK, VariableSets: [] }] }));
      writeFileSync(join(game, '_GameFlow.json'), JSON.stringify({ items: [] }));
      for (const [name, content] of Object.entries(modFiles(m, out))) {
        mkdirSync(dirname(join(modDir, name)), { recursive: true });
        writeFileSync(join(modDir, name), content as any);
      }
      const log = execFileSync('dotnet', [dll, game, modDir, outDir]).toString();
      const read = (f: string) => JSON.parse(readFileSync(join(outDir, `${f}.json`), 'utf8')).items as any[];
      const r = read('ConditionalInstructionData').find(x => x.NameInDatabase === ROUTINE.NameInDatabase)[CIP].ConditionalInstructions;
      ok(r.length === 3 && r[1].Condition === '(RiziaDLC.Police == false) && (FormsTwo.Angry == false)' && r[1].Instruction === 'RiziaDLC.Budget_Modifier_Security = 0;\nFormsTwo.Angry = true'
        && r[2].Instruction === 'RiziaDLC.Budget_Modifier_Security = -4' && !r.some((x: any) => x.Instruction === 'RiziaDLC.Recounted = true;'), 'merged routine: ' + JSON.stringify(r));
      const h = read('CharacterData').find(x => x.NameInDatabase === 'Hugo Ravero').CharacterProperties;
      ok(h.CharacterTitle === 'Former Grand Vizier' && h.PortraitImagePath === 'Portraits/p_alma' && h.CharacterName === 'Hugo Ravero', 'merged character: ' + JSON.stringify(h));
      const l = read('HUDPeriodicStatModifierData')[0][MP];
      ok(l.Variable === `Forms2Test.Modifier_${ln.key.replace(/^Forms2Test_/, '')}` && l.Description === LINE[MP].Description, 'merged line: ' + JSON.stringify(l));
      const t = read('MapTokenData')[0];
      ok(t.MapTokenProperties.Title === 'Drazon' && JSON.stringify(t.StatusEffectsProperties.ConditionalStatusEffectGroups) === JSON.stringify(['Cities_Strike', patches(out, 'ConditionalTokenStatusEffectGroupData')[0].NameInDatabase]), 'merged place: ' + JSON.stringify(t));
      ok(read('ConditionalTokenStatusEffectGroupData').length === 3, 'the mod’s status group is added');
      const f = read('StoryPackDetails')[0].FeatureFlagProperties;
      ok(f.NewsPanel === true && f.CodexPanel === false && f.JournalPanel === true, 'merged story panels: ' + JSON.stringify(f));
      const pe = read('ConnectionData').find(x => x.NameInDatabase === who.key), po = read('ConnectionPositionData').find(x => x.NameInDatabase === post.key);
      ok(pe?.ConnectionProperties.Name === 'Lena Voss' && pe.ConnectionProperties.ImagePath === 'Codex Entries/c_vina' && pe.Path === PERSON('x', 'x').Path, 'merged person (a full copy): ' + JSON.stringify(pe));
      ok(po?.ConnectionPositionProperties.AssignedConnection === who.key && po.ConnectionPositionProperties.Name === 'Minister of Bridges', 'merged post: ' + JSON.stringify(po));
      ok(JSON.stringify(read('AdvisorsPageData')[0].AdvisorsPageProperties.Positions) === JSON.stringify([post.key, 'Position_GrandVizier', 'Position_Treasury']), 'merged page: ' + JSON.stringify(read('AdvisorsPageData')[0]));
      ok(JSON.stringify(read('SummaryData')[0].SummaryProperties.Segments) === JSON.stringify(['Rizia_SummarySegment_1', seg.key, 'Rizia_SummarySegment_2']) && read('SummarySegmentData').some(x => x.NameInDatabase === seg.key), 'merged summary: ' + JSON.stringify(read('SummaryData')[0]));
      const tp = read('TutorialPanelData').find(x => x.NameInDatabase === help.key), tg = read('TutorialPageData').find(x => x.NameInDatabase === `${help.key}_Page1`);
      ok(tp?.TutorialPanelProperties.Title === 'Help' && tp.TutorialPanelProperties.Pages.length === 1 && tg?.TutorialPageProperties.Description === 'First.', 'merged help panel: ' + JSON.stringify(tp) + JSON.stringify(tg));
      ok(!/problem|NOT /i.test(log), 'merged without problems: ' + log);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  }
}

console.log(`forms2: ${passes} passed, ${fails} failed`);
if (fails) process.exit(1);
