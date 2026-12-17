// node --experimental-strip-types tests/forms.test.ts — the friendly forms over the records block (layer 2): a game
// decision edit, a journal entry, a game bill edit (and a bill's words in the text edit), a game choice panel edit, and
// the new decision's "when it opens". What each writes, its checks, the Story Kit it needs, older projects, and (when
// tests/MergeTest is built) the runtime's merge of what they write into the game's files.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { compile } from '../src/lib/compile.ts';
import { modFiles } from '../src/lib/exporter.ts';
import { fpText, fpValue } from '../src/lib/fingerprint.ts';
import { normalizeIndex, type GameIndex } from '../src/lib/gameindex.ts';
import { migrateMod, newMod, type Item, type Mod } from '../src/lib/model.ts';
import { checkRx, rxFiles, type RxFile } from '../src/lib/records.ts';
import { RECORD_OPS } from '../src/lib/types/recordedit.ts';
import { ek, plainPath } from '../src/lib/types/gamerec.ts';
import { newItem, typeById, TYPES, FAMILIES } from '../src/lib/types/index.ts';
import { sources } from '../src/lib/types/schema.ts';
import { dxFiles, type DxFile } from '../src/lib/dialogue.ts';

let fails = 0, passes = 0;
function ok(cond: unknown, what: string) { if (cond) passes++; else { fails++; console.error('FAIL ' + what); } }

const PACK = 'StoryPack_Main';
const SF = (begin = '') => ({ IsDone: false, StoryFragmentCondition: '', OnStoryFragmentEndInstruction: '', OnStoryFragmentBeginInstruction: begin });
const DECISION = { Id: '0xD1', IsWIP: false, Notes: '', StoryPacks: [PACK], NameInDatabase: 'Turn02_Decision_Bridge', TagsProperties: { Tags: '' },
  DecisionProperties: { Title: 'The bridge', Description: 'The engineers ask.', HubTitle: 'Bridge', HubDescription: 'They wait.', Options: [
    { Text: 'Build it', Condition: '', Instruction: 'BaseGame.Bridge = true;' },
    { Text: 'Wait', Condition: 'BaseGame.Budget > 2', Instruction: 'BaseGame.Budget -= 1' },
    { Text: 'Sell the land', Condition: '', Instruction: 'BaseGame.Budget += 2;' }] },
  AssignedTokenProperties: { AssignedToken: 'Sordis' }, StoryFragmentProperties: SF('PlaySoundEffect("Paper");'), Path: 'Sordland/Decisions' };
const BILL = { Id: '0xB1', IsWIP: false, Notes: '', StoryPacks: [PACK], NameInDatabase: 'Turn01_Bill_Finance',
  BillProperties: { Title: 'Finance Bill', HubTitle: 'Finance', Description: 'Money.', HubDescription: 'Sign it.', SignVariables: 'BaseGame.Signed = true;', VetoVariables: 'BaseGame.Vetoed = true', IsVetoDisabledCondition: 'BaseGame.NoVeto == true' },
  TagsProperties: { Tags: '' }, AssignedTokenProperties: { AssignedToken: 'Sordis' }, StoryFragmentProperties: SF(), Path: 'Sordland/Bills' };
const JOURNAL = { Id: '0xJ1', IsWIP: false, Notes: '', StoryPacks: [PACK], NameInDatabase: 'Turn04_Infrastructure_TaurusReplaced', TagsProperties: { Tags: '' },
  JournalEntryProperties: { Index: -1, TurnNo: 4, Description: 'The Taurus workers were replaced.', IsEnabledVariable: 'BaseGameSupport.Journal_Taurus', IsNotificationActive: false }, Path: 'Sordland/Journal Entries' };
const PANEL = { Id: '0xP0', IsWIP: false, Notes: '', StoryPacks: [PACK], NameInDatabase: 'Panel_Budget', PagedDecisionPanelProperties: { Title: 'Term Budget', Pages: ['Page_Budget_Military', 'Page_Carousel'] }, Path: 'Sordland/Panels' };
const PANEL2 = { ...structuredClone(PANEL), Id: '0xP9', NameInDatabase: 'Panel_Other', PagedDecisionPanelProperties: { Title: 'Other', Pages: ['Page_Carousel'] } };
const PAGE = { Id: '0xG1', IsWIP: false, Notes: '', StoryPacks: [PACK], NameInDatabase: 'Page_Budget_Military',
  MultipleChoicePageProperties: { Title: 'Military', Options: ['Opt_Mil_Low', 'Opt_Mil_High'], Subtitle: 'How much?', MaximumChoiceCount: 1, MinimumChoiceCount: 1 }, Path: 'Sordland/Panels/Budget' };
const OPT = (n: string, t: string, bar: number) => ({ Id: '0xO' + n, IsWIP: false, Notes: '', StoryPacks: [PACK], NameInDatabase: n,
  MultipleChoiceOptionProperties: { Title: t, Condition: '', Instruction: `BaseGame.Military = ${bar};`, PanelBarIncrement: bar, PanelCounterIncrement: 0 }, Path: 'Sordland/Panels/Budget' });
const CPAGE = { Id: '0xG2', IsWIP: false, Notes: '', StoryPacks: [PACK], NameInDatabase: 'Page_Carousel', CarouselChoicePageProperties: { Title: 'Family', Options: ['Opt_C1'], ImagePath: 'x' }, Path: 'Sordland/Panels' };
const COPT = { Id: '0xOC1', IsWIP: false, Notes: '', StoryPacks: [PACK], NameInDatabase: 'Opt_C1',
  CarouselChoiceOptionProperties: { Title: 'Farmers', Condition: '', Description: 'A farm.', Instruction: 'BaseGame.Farm = true', PanelBarIncrement: 0, PanelCounterIncrement: 0 }, Path: 'Sordland/Panels' };
const SFF = { StoryFragmentProperties: 'object', 'StoryFragmentProperties.IsDone': 'bool', 'StoryFragmentProperties.StoryFragmentCondition': 'rule', 'StoryFragmentProperties.OnStoryFragmentEndInstruction': 'lua', 'StoryFragmentProperties.OnStoryFragmentBeginInstruction': 'lua', StoryPacks: 'packs' };
const rx: RxFile = checkRx({
  stamp: 'Suzerain 4.0|db 1|runtime 0.3.0|index 1', format: 1, pack: PACK, enums: {},
  files: [
    { file: 'DecisionData', fields: { ...SFF, DecisionProperties: 'object', 'DecisionProperties.Title': 'text', 'DecisionProperties.Description': 'text', 'DecisionProperties.HubTitle': 'text', 'DecisionProperties.HubDescription': 'text', 'DecisionProperties.Options': 'list', 'DecisionProperties.Options.*': 'object', 'DecisionProperties.Options.*.Text': 'text', 'DecisionProperties.Options.*.Condition': 'rule', 'DecisionProperties.Options.*.Instruction': 'lua' }, records: [DECISION] },
    { file: 'BillData', fields: { ...SFF, BillProperties: 'object', 'BillProperties.Title': 'text', 'BillProperties.HubTitle': 'text', 'BillProperties.Description': 'text', 'BillProperties.HubDescription': 'text', 'BillProperties.SignVariables': 'lua', 'BillProperties.VetoVariables': 'lua', 'BillProperties.IsVetoDisabledCondition': 'rule' }, records: [BILL] },
    { file: 'JournalEntryData', fields: { JournalEntryProperties: 'object', 'JournalEntryProperties.Index': 'int', 'JournalEntryProperties.TurnNo': 'int', 'JournalEntryProperties.Description': 'text', 'JournalEntryProperties.IsEnabledVariable': 'variable', 'JournalEntryProperties.IsNotificationActive': 'bool' }, records: [JOURNAL] },
    { file: 'PagedDecisionPanelData', fields: { PagedDecisionPanelProperties: 'object', 'PagedDecisionPanelProperties.Title': 'text', 'PagedDecisionPanelProperties.Pages': 'strings' }, records: [PANEL, PANEL2] },
    { file: 'MultipleChoicePageData', fields: { MultipleChoicePageProperties: 'object', 'MultipleChoicePageProperties.Title': 'text', 'MultipleChoicePageProperties.Options': 'refs:MultipleChoiceOptionData', 'MultipleChoicePageProperties.Subtitle': 'text', 'MultipleChoicePageProperties.MaximumChoiceCount': 'int', 'MultipleChoicePageProperties.MinimumChoiceCount': 'int' }, records: [PAGE] },
    { file: 'MultipleChoiceOptionData', fields: { MultipleChoiceOptionProperties: 'object', 'MultipleChoiceOptionProperties.Title': 'text', 'MultipleChoiceOptionProperties.Condition': 'rule', 'MultipleChoiceOptionProperties.Instruction': 'lua', 'MultipleChoiceOptionProperties.PanelBarIncrement': 'int', 'MultipleChoiceOptionProperties.PanelCounterIncrement': 'int' }, records: [OPT('Opt_Mil_Low', 'Low', -1), OPT('Opt_Mil_High', 'High', 2)] },
    { file: 'CarouselChoicePageData', fields: { CarouselChoicePageProperties: 'object', 'CarouselChoicePageProperties.Title': 'text', 'CarouselChoicePageProperties.Options': 'refs:CarouselChoiceOptionData', 'CarouselChoicePageProperties.ImagePath': 'image' }, records: [CPAGE] },
    { file: 'CarouselChoiceOptionData', fields: { CarouselChoiceOptionProperties: 'object', 'CarouselChoiceOptionProperties.Title': 'text', 'CarouselChoiceOptionProperties.Condition': 'rule', 'CarouselChoiceOptionProperties.Description': 'text', 'CarouselChoiceOptionProperties.Instruction': 'lua', 'CarouselChoiceOptionProperties.PanelBarIncrement': 'int', 'CarouselChoiceOptionProperties.PanelCounterIncrement': 'int' }, records: [COPT] },
  ],
});
rxFiles[PACK] = rx;
const VARS = ['BaseGame.Signed', 'BaseGame.Vetoed', 'BaseGame.NoVeto', 'BaseGame.Bridge', 'BaseGameSupport.Journal_Taurus', 'BaseGame.Farm'];
const ix: GameIndex = normalizeIndex({
  stamp: 'Suzerain 4.0|db 1|runtime 0.3.0|index 10', gameVersion: '4.0', format: 10,
  flowRoots: [{ id: '0xR', name: 'Sordland' }],
  storypacks: [{ NameInDatabase: PACK, DisplayName: 'Sordland', RootContainer: '0xR', VariableSets: ['BaseGame', 'BaseGameSupport'], EntityPathPrefix: 'Sordland' }],
  variables: [...VARS.map(name => ({ name, type: 'Boolean', value: 'False' })), { name: 'BaseGame.Budget', type: 'Integer', value: '5' }, { name: 'BaseGame.Military', type: 'Integer', value: '0' }],
  entities: { BillData: [{ id: '0xB1', name: BILL.NameInDatabase, packs: [PACK] }], DecisionData: [{ id: '0xD1', name: DECISION.NameInDatabase, packs: [PACK] }],
    JournalEntryData: [{ id: '0xJ1', name: JOURNAL.NameInDatabase, packs: [PACK] }], MapTokenData: [{ id: '0xT', name: 'Sordis', packs: [PACK], title: 'Sordis' }],
    PagedDecisionPanelData: [{ id: '0xP0', name: 'Panel_Budget', packs: [PACK] }, { id: '0xP9', name: 'Panel_Other', packs: [PACK] }] },
  luaFunctions: [{ name: 'EvaluateConditionalInstruction', params: [{ name: 'name', type: 'String' }], returns: 'Void' },
    { name: 'EnableJournalEntry', params: [{ name: 'nameInDatabase', type: 'String' }], returns: 'Void' },
    { name: 'PlaySoundEffect', params: [{ name: 'name', type: 'String' }], returns: 'Void' }],
} as any);
// A dialogue index of the story: it lists no bills (their texts come from the records index).
const dx: DxFile = { stamp: 'x|index 10', format: 10, pack: PACK, players: [], conversations: [], dialogues: [], entities: [
  { file: 'DecisionData', name: DECISION.NameInDatabase, fields: { 'DecisionProperties.Title': 'The bridge', 'DecisionProperties.Description': 'The engineers ask.' } }] };
dxFiles[PACK] = dx;

function project(): Mod {
  const m = newMod(PACK); m.id = 'forms-test'; m.name = 'Forms test'; m.idSeed = '4321';
  m.variables.push({ name: 'FormsTest.Angry', type: 'Boolean', value: 'False', description: '' }, { name: 'FormsTest.Opened', type: 'Boolean', value: 'False', description: '' });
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
const patches = (o: any, file: string) => (o.files[file]?.items ?? []) as any[];

// ---- The types are registered, in the families ----
{
  for (const id of ['decisionedit', 'journal', 'billedit', 'choicepaneledit']) {
    ok(TYPES.some(t => t.id === id), `${id} is a type`);
    ok(FAMILIES.filter(f => f.types.includes(id)).length === 1, `${id} is in one family`);
  }
}

// ---- Decision edit ----
{
  const m = project();
  const it = add(m, 'decisionedit', 'Bridge', {
    record: DECISION.NameInDatabase, newTitle: 'The new bridge', appendDescription: 'The army wants it too.', newHubDescription: 'Engineers and soldiers wait.',
    options: [
      { at: '0', action: 'change', text: 'Build it now', newRule: '', alsoIf: 'BaseGame.Bridge == false', orIf: '', newEffects: '', alsoDo: 'FormsTest.Angry = true', },
      { at: '1', action: 'change', text: '', newRule: '', alsoIf: '', orIf: 'BaseGame.Budget > 9', newEffects: 'BaseGame.Budget -= 2', alsoDo: '' },
      { at: '2', action: 'remove', text: '', newRule: '', alsoIf: '', orIf: '', newEffects: '', alsoDo: '' },
    ],
    added: [{ text: 'Ask the army', cond: 'BaseGame.Budget > 1', effects: 'BaseGame.Budget -= 1;\nFormsTest.Angry = true' }],
    alsoIf: 'FormsTest.Angry == false', onOpen: 'FormsTest.Opened = true', onEnd: 'BaseGame.Budget += 0',
  }, ['record']);
  ok(it.expects[ek('DecisionData', DECISION.NameInDatabase, 'DecisionProperties.Options.2')] === fpValue(DECISION.DecisionProperties.Options[2]), 'picking notes each option’s fingerprint');
  ok(it.expects[ek('DecisionData', DECISION.NameInDatabase, 'DecisionProperties.Title')] === fpText('The bridge'), 'and each field’s');
  const out = compile(m, ix, dx);
  ok(out.errors.length === 0, 'a decision edit compiles: ' + errs(out));
  const d = patches(out, 'DecisionData');
  ok(d.every(p => p.$patch === true && p.NameInDatabase === DECISION.NameInDatabase), 'every record written is a patch of the game’s decision');
  const title = d.find(p => p.DecisionProperties?.Title);
  ok(title?.DecisionProperties.Title === 'The new bridge' && title.$expect['DecisionProperties.Title'] === fpText('The bridge'), 'the title with its fingerprint: ' + JSON.stringify(title));
  ok(d.some(p => p.$appendText?.['DecisionProperties.Description'] === '\n\nThe army wants it too.'), 'a paragraph added to the description');
  const t0 = d.find(p => p.$set?.['DecisionProperties.Options.0.Text']);
  ok(t0 && t0.$set['DecisionProperties.Options.0.Text'] === 'Build it now' && t0.$expect['DecisionProperties.Options.0'] === fpValue(DECISION.DecisionProperties.Options[0]), 'an option’s text through the list, the option’s fingerprint expected: ' + JSON.stringify(t0));
  ok(d.some(p => p.$andRule?.['DecisionProperties.Options.0.Condition'] === 'BaseGame.Bridge == false'), 'also only shown if');
  ok(d.some(p => p.$appendText?.['DecisionProperties.Options.0.Instruction'] === '\nFormsTest.Angry = true'), 'also when chosen, after the game’s (which ends with “;”)');
  const or1 = d.find(p => p.$appendText?.['DecisionProperties.Options.1.Condition']);
  ok(or1 && or1.$prependText['DecisionProperties.Options.1.Condition'] === '(' && or1.$appendText['DecisionProperties.Options.1.Condition'] === ') || (BaseGame.Budget > 9)', 'either rule on option 2');
  ok(d.some(p => p.$set?.['DecisionProperties.Options.1.Instruction'] === 'BaseGame.Budget -= 2'), 'option 2’s changes replaced');
  const rem = d.find(p => p.$removeFrom);
  ok(rem && JSON.stringify(rem.$removeFrom) === JSON.stringify({ 'DecisionProperties.Options': { fingerprints: [fpValue(DECISION.DecisionProperties.Options[2])] } }), 'option 3 taken out by its fingerprint');
  const app = d.find(p => p.DecisionProperties?.$append);
  ok(app && app.DecisionProperties.$append.Options[0].Text === 'Ask the army', 'a new option appended: ' + JSON.stringify(app));
  ok(d.indexOf(rem) > d.indexOf(t0) && d.indexOf(app) > d.indexOf(rem), 'fields first, then the removal, then the addition');
  ok(d.some(p => p.$andRule?.['StoryFragmentProperties.StoryFragmentCondition'] === 'FormsTest.Angry == false'), 'also only comes up if');
  ok(d.some(p => p.$appendText?.['StoryFragmentProperties.OnStoryFragmentBeginInstruction'] === '\nFormsTest.Opened = true'), 'also when it opens, after the game’s');
  ok(d.some(p => p.$appendText?.['StoryFragmentProperties.OnStoryFragmentEndInstruction']), 'after any option');
  ok(out.manifest.requiresKit === '0.3.0' && out.uses?.includes(RECORD_OPS), 'needs Story Kit 0.3.0 (fields inside the options list): ' + out.manifest.requiresKit);

  // Instead of the game's "when it opens", and an option's rule replaced with "also" and "either" on the new one.
  const m2 = project();
  add(m2, 'decisionedit', 'Instead', { record: DECISION.NameInDatabase, newOnOpen: 'FormsTest.Opened = true', onOpen: 'FormsTest.Angry = false',
    options: [{ at: '1', action: 'change', text: '', newRule: 'BaseGame.Budget > 4', alsoIf: 'FormsTest.Angry == false', orIf: 'BaseGame.Bridge == true', newEffects: '', alsoDo: '' }] }, ['record']);
  const o2 = compile(m2, ix, dx);
  const p2 = patches(o2, 'DecisionData');
  ok(o2.errors.length === 0 && p2.some(p => p.StoryFragmentProperties?.OnStoryFragmentBeginInstruction === 'FormsTest.Opened = true;\nFormsTest.Angry = false'), 'new “when it opens” changes, the added ones after them: ' + JSON.stringify(p2));
  ok(p2.some(p => p.$set?.['DecisionProperties.Options.1.Condition'] === '((BaseGame.Budget > 4) || (BaseGame.Bridge == true)) && (FormsTest.Angry == false)'), 'a new rule with “either” and “also” on it');
  ok(o2.manifest.requiresKit === '0.3.0', 'a rule inside the options list needs 0.3.0');
  // Only words: no newer kit.
  const m3 = project();
  add(m3, 'decisionedit', 'Words', { record: DECISION.NameInDatabase, newDescription: 'A new text.' }, ['record']);
  const o3 = compile(m3, ix, dx);
  ok(o3.errors.length === 0 && o3.manifest.requiresKit !== '0.3.0', 'changing only its words needs no newer Story Kit: ' + o3.manifest.requiresKit);

  // Checks
  const bad = project();
  add(bad, 'decisionedit', 'Bad', { record: DECISION.NameInDatabase,
    options: [{ at: '0', action: 'remove' }, { at: '1', action: 'remove' }, { at: '2', action: 'remove' }, { at: '2', action: 'change', text: 'x' }, { at: '', action: 'change' }, { at: '0', action: 'change', orIf: 'BaseGame.Budget > 1' }].map(o => ({ text: '', newRule: '', alsoIf: '', orIf: '', newEffects: '', alsoDo: '', ...o })),
    added: [{ text: '', cond: '', effects: '' }] }, ['record']);
  const ob = compile(bad, ix, dx);
  ok(ob.errors.some(e => e.includes('changes option 3 again')), 'two rows for one option: ' + errs(ob));
  ok(ob.errors.some(e => e.includes('doesn’t say which')), 'a row with no option');
  ok(ob.errors.some(e => e.includes('New option A has no text')), 'a new option with no text');
  ok(ob.warnings.some(e => e.includes('always shown') && e.includes('changes nothing')), 'either on an option with no rule changes nothing: ' + ob.warnings.join(' / '));
  const all = project();
  add(all, 'decisionedit', 'All', { record: DECISION.NameInDatabase, options: ['0', '1', '2'].map(at => ({ at, action: 'remove', text: '', newRule: '', alsoIf: '', orIf: '', newEffects: '', alsoDo: '' })) }, ['record']);
  ok(compile(all, ix, dx).errors.some(e => e.includes('Every option of the decision is taken out')), 'every option taken out and none added is an error');
  const none = project();
  add(none, 'decisionedit', 'None', {});
  ok(compile(none, ix, dx).errors.some(e => e.includes('Pick the decision')), 'no decision picked');
  const gone = project();
  add(gone, 'decisionedit', 'Gone', { record: 'NoSuchDecision' });
  ok(compile(gone, ix, dx).errors.some(e => e.includes('has no decision “NoSuchDecision”')), 'a decision the game hasn’t');
  // A game update since
  const stale = project();
  const sit = add(stale, 'decisionedit', 'Stale', { record: DECISION.NameInDatabase, options: [{ at: '1', action: 'change', text: 'Later', newRule: '', alsoIf: '', orIf: '', newEffects: '', alsoDo: '' }] }, ['record']);
  const before = DECISION.DecisionProperties.Options[1].Text;
  DECISION.DecisionProperties.Options[1].Text = 'Wait a while';
  ok(compile(stale, ix, dx).errors.some(e => e.includes('The game changed this decision') && e.includes('option 2')), 'a game update since is found: ' + errs(compile(stale, ix, dx)));
  typeById('decisionedit')!.picked!(sit, '', PACK);
  ok(compile(stale, ix, dx).errors.length === 0, '“It still fits” notes the game’s new fingerprints');
  DECISION.DecisionProperties.Options[1].Text = before;
  // An older project (an item saved before a field existed) is filled in.
  const old = project();
  old.items.push({ id: 'x1', type: 'decisionedit', key: 'Old_Edit', title: 'Old', record: DECISION.NameInDatabase } as any);
  const mig = migrateMod(JSON.parse(JSON.stringify(old)));
  const oi = mig.items[0] as any;
  ok(Array.isArray(oi.options) && Array.isArray(oi.added) && oi.expects && typeof oi.onOpen === 'string', 'an older decision edit gets the newer fields');
}

// ---- A new decision's "when it opens" ----
{
  const m = project();
  const it = add(m, 'decision', 'Bridge', { description: 'x', options: [{ text: 'A', cond: '', effects: '' }, { text: 'B', cond: '', effects: '' }], token: 'Sordis', onOpen: 'PlaySoundEffect("Paper")' });
  void it;
  const o = compile(m, ix, dx);
  const rec = patches(o, 'DecisionData')[0];
  ok(rec?.StoryFragmentProperties.OnStoryFragmentBeginInstruction === 'PlaySoundEffect("Paper")', 'a new decision’s “when it opens”: ' + JSON.stringify(rec?.StoryFragmentProperties));
  const old = project();
  old.items.push({ id: 'x2', type: 'decision', key: 'Old_Decision', title: 'Old', description: 'x', options: [{ text: 'A', cond: '', effects: '' }], token: 'Sordis' } as any);
  const mig = migrateMod(JSON.parse(JSON.stringify(old)));
  ok((mig.items[0] as any).onOpen === '' && patches(compile(mig, ix, dx), 'DecisionData')[0].StoryFragmentProperties.OnStoryFragmentBeginInstruction === '', 'an older decision opens with nothing, as before');
}

// ---- Plain paths ----
ok(plainPath('DecisionProperties.Options.2.Condition') === 'option 3’s rule', 'a list element is an option by default');
ok(plainPath('RoutineProperties.Rows.1.Instruction', 'row') === 'row 2’s changes', 'or the word a form gives');
ok(plainPath('CharacterProperties.Subtitle', 'row', { Subtitle: 'subtitle' }) === 'subtitle' && plainPath('X.CharacterName') === 'name', 'a form can rename a field');

// ---- Journal entry ----
{
  const m = project();
  const j = add(m, 'journal', 'Unions marched', { text: 'I signed it, and the unions marched.', turn: 3 });
  const j2 = add(m, 'journal', 'Bridge built', { text: 'I built the bridge.', rule: 'BaseGame.Bridge == true', flag: 'FormsTest.Angry', turn: 5 });
  add(m, 'billedit', 'Sign', { record: BILL.NameInDatabase, onSign: `EnableJournalEntry("${j.key}")` }, ['record']);
  const out = compile(m, ix, dx);
  ok(out.errors.length === 0, 'journal entries compile: ' + errs(out));
  const js = patches(out, 'JournalEntryData');
  const a = js.find(x => x.NameInDatabase === j.key);
  ok(a && a.$clone === JOURNAL.NameInDatabase && a.JournalEntryProperties.Description === 'I signed it, and the unions marched.' && a.JournalEntryProperties.TurnNo === 3
    && a.JournalEntryProperties.IsEnabledVariable === `FormsTest.Journal_${j.key.replace(/^FormsTest_/, '')}` && a.StoryPacks[0] === PACK && !a.$patch, 'a new entry, a copy of the story’s usual one: ' + JSON.stringify(a));
  ok(m.variables.length === 2 && out.files._Variables?.items.some((v: any) => v.name === a.JournalEntryProperties.IsEnabledVariable) !== false, 'its memory item is made by the editor');
  const b = js.find(x => x.NameInDatabase === j2.key);
  ok(b && b.JournalEntryProperties.IsEnabledVariable === 'FormsTest.Angry' && b.JournalEntryProperties.TurnNo === 5, 'a picked memory item');
  const ci = patches(out, 'ConditionalInstructionData').find(x => x.NameInDatabase === `${j2.key}_Write`);
  ok(ci && ci.ConditionalInstructionProperties.ConditionalInstructions[0].Condition === 'FormsTest.Angry == false && (BaseGame.Bridge == true)'
    && ci.ConditionalInstructionProperties.ConditionalInstructions[0].Instruction.startsWith(`EnableJournalEntry("${j2.key}")`), 'a rule writes it once: ' + JSON.stringify(ci));
  ok(out.manifest.requiresKit === '0.3.0', 'a journal entry needs Story Kit 0.3.0 ($clone)');
  ok(!out.warnings.some(w => w.includes('never written')), 'added by a change: no warning');
  // Checks
  const bad = project();
  add(bad, 'journal', 'Empty', { text: '', turn: 0, flag: 'BaseGame.Budget' });
  add(bad, 'journal', 'Never', { text: 'x', turn: 1 });
  add(bad, 'journal', 'No turn', { text: 'x', rule: 'BaseGame.Budget > 1' });
  const ob = compile(bad, ix, dx);
  ok(ob.errors.some(e => e.includes('no text')) && ob.errors.some(e => e.includes('turn number')) && ob.errors.some(e => e.includes('never shows an entry with no turn')) && ob.errors.some(e => e.includes('isn’t a yes/no')), 'a journal entry’s checks: ' + errs(ob));
  ok(ob.warnings.some(w => w.includes('never written')), 'one nothing writes is noted');
  const tmpl = project();
  add(tmpl, 'journal', 'Other', { text: 'x', rule: 'true', template: 'NoSuchEntry' });
  ok(compile(tmpl, ix, dx).errors.some(e => e.includes('“NoSuchEntry” in')), 'a template the game hasn’t');
  // The "Add journal entry" row knows the mod's entries.
  const wrong = project();
  add(wrong, 'journal', 'Real', { text: 'x', rule: 'true' });
  add(wrong, 'billedit', 'Sign', { record: BILL.NameInDatabase, onSign: 'EnableJournalEntry("Nope_Entry")' }, ['record']);
  ok(compile(wrong, ix, dx).errors.some(e => e.includes('Nope_Entry')), 'a journal entry neither the game’s nor the mod’s is an error');
}

// ---- Bill edit, and a bill's words in the text edit ----
{
  const m = project();
  add(m, 'billedit', 'Finance', { record: BILL.NameInDatabase, newTitle: 'The Finance Act', onSign: 'FormsTest.Angry = true', newOnVeto: 'BaseGame.Vetoed = true;\nFormsTest.Angry = false',
    noVetoOr: 'BaseGame.Budget < 1', noVetoAnd: 'FormsTest.Angry == false', onOpen: 'FormsTest.Opened = true' }, ['record']);
  const out = compile(m, ix, dx);
  ok(out.errors.length === 0, 'a bill edit compiles: ' + errs(out));
  const b = patches(out, 'BillData');
  ok(b.some(p => p.BillProperties?.Title === 'The Finance Act' && p.$expect['BillProperties.Title'] === fpText('Finance Bill')), 'its title with the fingerprint');
  ok(b.some(p => p.$appendText?.['BillProperties.SignVariables'] === '\nFormsTest.Angry = true'), 'also when signed');
  ok(b.some(p => p.BillProperties?.VetoVariables === 'BaseGame.Vetoed = true;\nFormsTest.Angry = false' && p.$expect['BillProperties.VetoVariables']), 'when vetoed, instead');
  ok(b.some(p => p.$appendText?.['BillProperties.IsVetoDisabledCondition'] === ') || (BaseGame.Budget < 1)') && b.some(p => p.$andRule?.['BillProperties.IsVetoDisabledCondition'] === 'FormsTest.Angry == false'), 'the veto lock: either and also');
  ok(b.some(p => p.$appendText?.['StoryFragmentProperties.OnStoryFragmentBeginInstruction'] === '\nFormsTest.Opened = true'), 'when it opens');
  ok(out.manifest.requiresKit !== '0.3.0', 'a bill edit of fields of groups needs no newer Story Kit: ' + out.manifest.requiresKit);
  const v = project();
  add(v, 'billedit', 'Never locked', { record: BILL.NameInDatabase, newNoVeto: 'false' }, ['record']);
  ok(patches(compile(v, ix, dx), 'BillData').some(p => p.BillProperties?.IsVetoDisabledCondition === 'false'), 'the veto always allowed');
  const none = project();
  add(none, 'billedit', 'None', {});
  ok(compile(none, ix, dx).errors.some(e => e.includes('Pick the bill')), 'no bill picked');
  // Text edit: a bill is among the texts (from the records index), changed for good only.
  const opts = sources.gameRecords(['NewsData', 'BillData'])(ix, project());
  ok(opts.some(o => o.value === `BillData/${BILL.NameInDatabase}` && o.label === 'Finance Bill'), 'the text edit lists the game’s bills: ' + JSON.stringify(opts));
  const t = project();
  const te = add(t, 'textedit', 'Bill words', { target: `BillData/${BILL.NameInDatabase}`, field: 'BillProperties.Description', mode: 'append', text: 'Section IV: the unions are heard.' });
  te.expects = { 'BillProperties.Description': fpText('Money.') };
  const ot = compile(t, ix, dx);
  const tp = patches(ot, 'BillData')[0];
  ok(ot.errors.length === 0 && tp?.$appendText['BillProperties.Description'] === '\n\nSection IV: the unions are heard.' && tp.$expect['BillProperties.Description'] === fpText('Money.'), 'a bill’s text added to: ' + errs(ot) + JSON.stringify(tp));
  te.when = 'rule'; te.rule = 'FormsTest.Angry == true';
  ok(compile(t, ix, dx).errors.some(e => e.includes('only be changed for good')), 'a bill’s text can’t change while a rule holds');
}

// ---- Choice panel edit ----
{
  const m = project();
  const it = add(m, 'choicepaneledit', 'Army budget', { panel: 'Panel_Budget', page: 'Page_Budget_Military',
    options: [
      { option: 'Opt_Mil_High', action: 'change', title: 'High (the army asks)', description: '', newRule: '', alsoIf: 'FormsTest.Angry == false', orIf: '', newEffects: '', alsoDo: 'FormsTest.Angry = true', bar: 3, counter: null },
      { option: 'Opt_Mil_Low', action: 'remove', title: '', description: '', newRule: '', alsoIf: '', orIf: '', newEffects: '', alsoDo: '', bar: null, counter: null },
    ],
    added: [{ title: 'Very high', description: '', cond: 'BaseGame.Budget > 3', effects: 'BaseGame.Military = 4;\nFormsTest.Angry = true', bar: 4, counter: 1 }] }, ['panel', 'page']);
  ok(it.pageFile === 'MultipleChoicePageData' && it.template === 'Opt_Mil_Low', 'picking the page notes its kind and the option to copy');
  ok(it.expects[ek('MultipleChoiceOptionData', 'Opt_Mil_High', 'MultipleChoiceOptionProperties.Title')] === fpText('High'), 'and its options’ fingerprints');
  const out = compile(m, ix, dx);
  ok(out.errors.length === 0, 'a choice panel edit compiles: ' + errs(out));
  const o = patches(out, 'MultipleChoiceOptionData');
  const hi = o.filter(p => p.NameInDatabase === 'Opt_Mil_High');
  ok(hi.some(p => p.MultipleChoiceOptionProperties?.Title === 'High (the army asks)' && p.$expect['MultipleChoiceOptionProperties.Title'] === fpText('High')), 'the option’s text with its fingerprint');
  ok(hi.some(p => p.MultipleChoiceOptionProperties?.PanelBarIncrement === 3), 'its bar move');
  ok(hi.some(p => p.$andRule?.['MultipleChoiceOptionProperties.Condition'] === 'FormsTest.Angry == false') && hi.some(p => p.$appendText?.['MultipleChoiceOptionProperties.Instruction'] === '\nFormsTest.Angry = true'), 'its rule and changes added to');
  const nu = o.find(p => p.$clone);
  ok(nu && nu.$clone === 'Opt_Mil_Low' && nu.NameInDatabase === `${it.key}_New1` && nu.MultipleChoiceOptionProperties.Title === 'Very high' && nu.MultipleChoiceOptionProperties.PanelBarIncrement === 4
    && nu.MultipleChoiceOptionProperties.PanelCounterIncrement === 1 && nu.MultipleChoiceOptionProperties.Condition === 'BaseGame.Budget > 3', 'a new option, a copy of the page’s: ' + JSON.stringify(nu));
  const pg = patches(out, 'MultipleChoicePageData');
  const rm = pg.find(p => p.$removeFrom), ap = pg.find(p => p.MultipleChoicePageProperties?.$append);
  ok(rm && JSON.stringify(rm.$removeFrom) === JSON.stringify({ 'MultipleChoicePageProperties.Options': { values: ['Opt_Mil_Low'] } }), 'an option taken off the page by name');
  ok(ap && JSON.stringify(ap.MultipleChoicePageProperties.$append.Options) === JSON.stringify([nu.NameInDatabase]) && pg.indexOf(ap) > pg.indexOf(rm), 'the new option put on the page, after the removal: ' + JSON.stringify(pg));
  ok(out.manifest.requiresKit === '0.3.0', 'needs Story Kit 0.3.0 ($clone, $removeFrom)');
  // A carousel page shared by two panels: a description, and a warning.
  const c = project();
  add(c, 'choicepaneledit', 'Carousel', { panel: 'Panel_Budget', page: 'Page_Carousel', options: [],
    added: [{ title: 'Workers', description: 'A factory town.', cond: '', effects: '', bar: 0, counter: 0 }] }, ['panel', 'page']);
  const oc = compile(c, ix, dx);
  const cn = patches(oc, 'CarouselChoiceOptionData')[0];
  ok(oc.errors.length === 0 && cn.$clone === 'Opt_C1' && cn.CarouselChoiceOptionProperties.Description === 'A factory town.', 'a carousel option has its description: ' + errs(oc));
  ok(oc.warnings.some(w => w.includes('also on') && w.includes('Panel_Other')), 'a page on two panels is noted: ' + oc.warnings.join(' / '));
  // Checks
  const bad = project();
  add(bad, 'choicepaneledit', 'Bad', { panel: 'Panel_Budget', page: 'Page_Budget_Military',
    options: ['Opt_Mil_Low', 'Opt_Mil_High'].map(option => ({ option, action: 'remove', title: '', description: '', newRule: '', alsoIf: '', orIf: '', newEffects: '', alsoDo: '', bar: null, counter: null })) }, ['panel', 'page']);
  ok(compile(bad, ix, dx).errors.some(e => e.includes('must tick at least 1')), 'a page left with fewer options than the player must tick');
  const nop = project();
  add(nop, 'choicepaneledit', 'No page', { panel: 'Panel_Budget' }, ['panel']);
  ok(compile(nop, ix, dx).errors.some(e => e.includes('Pick the page')), 'no page picked');
  const other = project();
  const oi = add(other, 'choicepaneledit', 'Panel changed', { panel: 'Panel_Budget', page: 'Page_Budget_Military' }, ['panel', 'page']);
  oi.panel = 'Panel_Other'; typeById('choicepaneledit')!.picked!(oi, 'panel', PACK);
  ok(oi.page === '', 'another panel picked: its page is picked again');
}

// ---- Round trip: the runtime merges what the forms wrote into the game's files ----
{
  const m = project();
  m.variables.push({ name: 'FormsTest.Journal_Unions', type: 'Boolean', value: 'False', description: '' });
  add(m, 'decisionedit', 'Bridge', { record: DECISION.NameInDatabase, newTitle: 'The new bridge',
    options: [
      { at: '0', action: 'change', text: 'Build it now', newRule: '', alsoIf: 'BaseGame.Bridge == false', orIf: '', newEffects: '', alsoDo: 'FormsTest.Angry = true' },
      { at: '1', action: 'change', text: '', newRule: '', alsoIf: '', orIf: 'BaseGame.Budget > 9', newEffects: '', alsoDo: '' },
      { at: '2', action: 'remove', text: '', newRule: '', alsoIf: '', orIf: '', newEffects: '', alsoDo: '' }],
    added: [{ text: 'Ask the army', cond: '', effects: 'BaseGame.Budget -= 1' }], onOpen: 'FormsTest.Opened = true' }, ['record']);
  const j = add(m, 'journal', 'Unions', { text: 'The unions marched.', flag: 'FormsTest.Journal_Unions', turn: 2 });
  add(m, 'billedit', 'Finance', { record: BILL.NameInDatabase, onSign: `FormsTest.Angry = true;\nEnableJournalEntry("${j.key}")`, noVetoOr: 'BaseGame.Budget < 1' }, ['record']);
  const cp = add(m, 'choicepaneledit', 'Army', { panel: 'Panel_Budget', page: 'Page_Budget_Military',
    options: [{ option: 'Opt_Mil_Low', action: 'remove', title: '', description: '', newRule: '', alsoIf: '', orIf: '', newEffects: '', alsoDo: '', bar: null, counter: null },
      { option: 'Opt_Mil_High', action: 'change', title: 'High!', description: '', newRule: '', alsoIf: '', orIf: '', newEffects: '', alsoDo: '', bar: 5, counter: null }],
    added: [{ title: 'Very high', description: '', cond: '', effects: 'BaseGame.Military = 4', bar: 4, counter: 0 }] }, ['panel', 'page']);
  const out = compile(m, ix, dx);
  ok(out.errors.length === 0, 'the round-trip mod compiles: ' + errs(out));
  const here = dirname(fileURLToPath(import.meta.url));
  const dll = join(here, '..', '..', 'tests', 'MergeTest', 'bin', 'Release', 'net6.0', 'MergeTest.dll');
  if (!existsSync(dll)) console.log('skip the merge round trip (build tests/MergeTest first)');
  else {
    const dir = mkdtempSync(join(tmpdir(), 'forms-test-'));
    try {
      const game = join(dir, 'game'), modDir = join(dir, 'mod'), outDir = join(dir, 'out');
      mkdirSync(game); mkdirSync(join(modDir, 'data'), { recursive: true });
      for (const e of rx.files) writeFileSync(join(game, `${e.file}.json`), JSON.stringify({ items: e.records }));
      writeFileSync(join(game, '_Variables.json'), JSON.stringify({ items: [] }));
      writeFileSync(join(game, 'ConditionalInstructionData.json'), JSON.stringify({ items: [] }));
      writeFileSync(join(game, '_StoryPacks.json'), JSON.stringify({ items: [{ NameInDatabase: PACK, VariableSets: [] }] }));
      writeFileSync(join(game, '_GameFlow.json'), JSON.stringify({ items: [] }));
      for (const [name, content] of Object.entries(modFiles(m, out))) {
        mkdirSync(dirname(join(modDir, name)), { recursive: true });
        writeFileSync(join(modDir, name), content as any);
      }
      const log = execFileSync('dotnet', [dll, game, modDir, outDir]).toString();
      const read = (f: string) => JSON.parse(readFileSync(join(outDir, `${f}.json`), 'utf8')).items as any[];
      const d = read('DecisionData')[0];
      const opts = d.DecisionProperties.Options;
      ok(d.DecisionProperties.Title === 'The new bridge' && opts.length === 3 && opts[0].Text === 'Build it now' && opts[0].Condition === '(BaseGame.Bridge == false)'
        && opts[0].Instruction === 'BaseGame.Bridge = true;\nFormsTest.Angry = true' && opts[1].Condition === '(BaseGame.Budget > 2) || (BaseGame.Budget > 9)'
        && opts[2].Text === 'Ask the army' && !opts.some((o: any) => o.Text === 'Sell the land'), 'merged decision: ' + JSON.stringify(opts));
      ok(d.StoryFragmentProperties.OnStoryFragmentBeginInstruction === 'PlaySoundEffect("Paper");\nFormsTest.Opened = true', 'merged “when it opens”: ' + d.StoryFragmentProperties.OnStoryFragmentBeginInstruction);
      const b = read('BillData')[0].BillProperties;
      ok(b.SignVariables === `BaseGame.Signed = true;\nFormsTest.Angry = true;\nEnableJournalEntry("${j.key}")` && b.IsVetoDisabledCondition === '(BaseGame.NoVeto == true) || (BaseGame.Budget < 1)', 'merged bill: ' + JSON.stringify(b));
      const je = read('JournalEntryData').find(x => x.NameInDatabase === j.key);
      ok(je && je.JournalEntryProperties.Description === 'The unions marched.' && je.JournalEntryProperties.TurnNo === 2 && je.JournalEntryProperties.IsEnabledVariable === 'FormsTest.Journal_Unions'
        && je.Path === JOURNAL.Path && je.Id !== JOURNAL.Id && je.TagsProperties?.Tags === '', 'merged journal entry: ' + JSON.stringify(je));
      ok(read('JournalEntryData').length === 2, 'the game’s entry is kept');
      const page = read('MultipleChoicePageData')[0].MultipleChoicePageProperties;
      ok(JSON.stringify(page.Options) === JSON.stringify(['Opt_Mil_High', `${cp.key}_New1`]), 'merged page: ' + JSON.stringify(page.Options));
      const os = read('MultipleChoiceOptionData');
      const nu = os.find(x => x.NameInDatabase === `${cp.key}_New1`), hi = os.find(x => x.NameInDatabase === 'Opt_Mil_High');
      ok(nu && nu.MultipleChoiceOptionProperties.Title === 'Very high' && nu.MultipleChoiceOptionProperties.PanelBarIncrement === 4 && nu.Path === 'Sordland/Panels/Budget'
        && hi.MultipleChoiceOptionProperties.Title === 'High!' && hi.MultipleChoiceOptionProperties.PanelBarIncrement === 5, 'merged options: ' + JSON.stringify(os));
      ok(!/problem|NOT /i.test(log), 'merged without problems: ' + log);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  }
}

console.log(`forms: ${passes} passed, ${fails} failed`);
if (fails) process.exit(1);
