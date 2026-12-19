// node --experimental-strip-types tests/records.test.ts — the "Game record" type (types/recordedit.ts): every operator it
// writes, on a small records index (lib/records.ts), its checks, the Story Kit it needs, an older project, and (when
// tests/MergeTest is built) the runtime's merge of what it writes into the game's files.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { compile } from '../src/lib/compile.ts';
import { modFiles } from '../src/lib/exporter.ts';
import { fpText, fpValue } from '../src/lib/fingerprint.ts';
import { normalizeIndex, type GameIndex } from '../src/lib/gameindex.ts';
import { migrateMod, newMod, type Mod } from '../src/lib/model.ts';
import { checkRx, fieldLabel, fieldsOf, kindOf, pattern, referencesTo, rxEntry, rxFiles, rxRecord, valueAt, type RxFile } from '../src/lib/records.ts';
import { makeChange, RECORD_OPS, refreshChanges, staleChanges, type RecChange } from '../src/lib/types/recordedit.ts';
import { newItem, typeById } from '../src/lib/types/index.ts';
import { KIT_VERSION, compareVersions } from '../src/lib/kitversion.ts';
import { kindOptions } from '../src/lib/luafns.ts';
import { modCharacters, characterShown } from '../src/lib/ids.ts';
import { describeChanges } from '../src/lib/rules.ts';
import { itemType } from '../src/lib/recordkinds.ts';

let fails = 0, passes = 0;
function ok(cond: unknown, what: string) { if (cond) passes++; else { fails++; console.error('FAIL ' + what); } }

const PACK = 'StoryPack_Main';
const BILL = { Id: '0xB1', IsWIP: false, Notes: '', StoryPacks: [PACK], NameInDatabase: 'Turn01_Bill_Finance',
  BillProperties: { Title: 'Finance Bill', Description: 'Money.', SignVariables: 'BaseGame.Signed = true;', VetoVariables: 'BaseGame.Vetoed = true', IsVetoDisabledCondition: 'BaseGame.NoVeto == true' },
  StoryFragmentProperties: { IsDone: false, StoryFragmentCondition: '' } };
const DECISION = { Id: '0xD1', IsWIP: false, Notes: '', StoryPacks: [PACK], NameInDatabase: 'Turn02_Decision_Bridge',
  DecisionProperties: { Title: 'The bridge', Options: [
    { Text: 'Build it', Condition: '', Instruction: 'BaseGame.Bridge = true;' },
    { Text: 'Wait', Condition: 'BaseGame.Budget > 2', Instruction: 'BaseGame.Budget -= 1' }] } };
const JOURNAL = { Id: '0xJ1', IsWIP: false, Notes: '', StoryPacks: [PACK], NameInDatabase: 'Turn01_Journal_Finance',
  JournalEntryProperties: { Index: -1, TurnNo: -1, Description: 'I signed the bill.', IsEnabledVariable: 'BaseGameSupport.Journal_Finance', IsNotificationActive: false }, Path: 'Sordland/Journal' };
const PANEL = { Id: '0xA0', IsWIP: false, Notes: '', StoryPacks: [PACK], NameInDatabase: 'Panel_Desks', AssignmentPanelProperties: { Title: 'Desks', Entries: ['Desk_A', 'Desk_B'] } };
const DESK = { Id: '0xA1', IsWIP: false, Notes: '', StoryPacks: [PACK], NameInDatabase: 'Desk_A', AssignmentEntryProperties: { Cost: 2, Title: 'Agnolia', SelectInstruction: 'Set.N += 1' } };
const DESK_B = { ...structuredClone(DESK), Id: '0xA2', NameInDatabase: 'Desk_B' };
const rx: RxFile = checkRx({
  stamp: 'Suzerain 4.0|db 1|runtime 0.3.0|index 1', format: 1, pack: PACK, enums: {},
  files: [
    { file: 'BillData', fields: { 'BillProperties.Title': 'text', 'BillProperties.Description': 'text', 'BillProperties.SignVariables': 'lua', 'BillProperties.VetoVariables': 'lua', 'BillProperties.IsVetoDisabledCondition': 'rule', 'StoryFragmentProperties.IsDone': 'bool', 'StoryFragmentProperties.StoryFragmentCondition': 'rule', BillProperties: 'object', StoryFragmentProperties: 'object', StoryPacks: 'packs' }, records: [BILL] },
    { file: 'DecisionData', fields: { DecisionProperties: 'object', 'DecisionProperties.Title': 'text', 'DecisionProperties.Options': 'list', 'DecisionProperties.Options.*': 'object', 'DecisionProperties.Options.*.Text': 'text', 'DecisionProperties.Options.*.Condition': 'rule', 'DecisionProperties.Options.*.Instruction': 'lua' }, records: [DECISION] },
    { file: 'JournalEntryData', fields: { JournalEntryProperties: 'object', 'JournalEntryProperties.Index': 'int', 'JournalEntryProperties.TurnNo': 'int', 'JournalEntryProperties.Description': 'text', 'JournalEntryProperties.IsEnabledVariable': 'variable', 'JournalEntryProperties.IsNotificationActive': 'bool' }, records: [JOURNAL] },
    { file: 'AssignmentPanelData', fields: { AssignmentPanelProperties: 'object', 'AssignmentPanelProperties.Title': 'text', 'AssignmentPanelProperties.Entries': 'refs:AssignmentEntryData' }, records: [PANEL] },
    { file: 'AssignmentEntryData', fields: { AssignmentEntryProperties: 'object', 'AssignmentEntryProperties.Cost': 'int', 'AssignmentEntryProperties.Title': 'text', 'AssignmentEntryProperties.SelectInstruction': 'lua' }, records: [DESK, DESK_B] },
  ],
});
rxFiles[PACK] = rx;
const ix: GameIndex = normalizeIndex({
  stamp: 'Suzerain 4.0|db 1|runtime 0.3.0|index 10', gameVersion: '4.0', format: 10,
  flowRoots: [{ id: '0xR', name: 'Sordland' }],
  storypacks: [{ NameInDatabase: PACK, DisplayName: 'Sordland', RootContainer: '0xR', VariableSets: ['BaseGame', 'BaseGameSupport'], EntityPathPrefix: 'Sordland' }],
  variables: [{ name: 'BaseGame.Signed', type: 'Boolean', value: 'False' }, { name: 'BaseGame.Vetoed', type: 'Boolean', value: 'False' }, { name: 'BaseGame.NoVeto', type: 'Boolean', value: 'False' },
    { name: 'BaseGame.Bridge', type: 'Boolean', value: 'False' }, { name: 'BaseGame.Budget', type: 'Integer', value: '5' }, { name: 'BaseGameSupport.Journal_Finance', type: 'Boolean', value: 'False' }],
  entities: { BillData: [{ id: '0xB1', name: BILL.NameInDatabase, packs: [PACK] }], DecisionData: [{ id: '0xD1', name: DECISION.NameInDatabase, packs: [PACK] }],
    JournalEntryData: [{ id: '0xJ1', name: JOURNAL.NameInDatabase, packs: [PACK] }], AssignmentEntryData: [{ id: '0xA1', name: 'Desk_A', packs: [PACK] }, { id: '0xA2', name: 'Desk_B', packs: [PACK] }],
    AssignmentPanelData: [{ id: '0xA0', name: 'Panel_Desks', packs: [PACK] }] },
  luaFunctions: [{ name: 'EvaluateConditionalInstruction', params: [{ name: 'name', type: 'String' }], returns: 'Void' }],
} as any);

function project(): Mod {
  const m = newMod(PACK); m.id = 'rec-test'; m.name = 'Rec test'; m.idSeed = '1234';
  m.variables.push({ name: 'RecTest.FinanceAngry', type: 'Boolean', value: 'False', description: '' }, { name: 'RecTest.Journal_Angry', type: 'Boolean', value: 'False', description: '' });
  return m;
}
function record(m: Mod, title: string, more: Record<string, any>) {
  const it = newItem(m, typeById('recordedit')!, title);
  Object.assign(it, more);
  m.items.push(it);
  return it;
}
const ch = (file: string, name: string, c: RecChange) => makeChange(rxRecord(rx, file, name), c);

// ---- lib/records.ts ----
{
  ok(pattern('DecisionProperties.Options.12.Condition') === 'DecisionProperties.Options.*.Condition', 'a path as the index writes it');
  ok(kindOf(rxEntry(rx, 'DecisionData'), 'DecisionProperties.Options.1.Condition') === 'rule', 'the kind of a field inside a list element');
  ok(valueAt(DECISION, 'DecisionProperties.Options.1.Text') === 'Wait' && valueAt(DECISION, 'DecisionProperties.Options.5.Text') === undefined, 'values by path');
  const f = fieldsOf(rxEntry(rx, 'DecisionData'), DECISION).map(x => x.path);
  ok(f.includes('DecisionProperties.Options') && f.includes('DecisionProperties.Options.1.Instruction') && !f.includes('DecisionProperties'), 'fields of a record, list elements by place: ' + f.join(', '));
  ok(fieldLabel('DecisionProperties.Options.1.Condition') === 'Options 2 › Condition' && fieldLabel('BillProperties.IsVetoDisabledCondition') === 'Is veto disabled condition', 'plain field names: ' + fieldLabel('DecisionProperties.Options.1.Condition'));
  const refs = referencesTo(rx, 'AssignmentEntryData', 'Desk_A');
  ok(refs.length === 1 && refs[0].name === 'Panel_Desks', 'what names a record');
  {
    const two = structuredClone(rx); two.files[3].fields['AssignmentPanelProperties.Entries'] = 'refs:AssignmentEntryData, BillData';
    ok(referencesTo(checkRx(two), 'AssignmentEntryData', 'Desk_A').length === 1 && referencesTo(checkRx(two), 'BillData', 'Desk_A').length === 1, 'a reference field that may name records of two files');
  }
  let threw = false; try { checkRx({ pack: 'x' }); } catch { threw = true; }
  ok(threw, 'a file that is not a records index is refused');
}

// ---- Edits of game records, each operator ----
{
  const m = project();
  // Sordland: what signing a bill does, its veto rule, and a field of its own.
  record(m, 'Bill angers', { file: 'BillData', record: BILL.NameInDatabase, changes: [
    ch('BillData', BILL.NameInDatabase, { op: 'do', path: 'BillProperties.SignVariables', text: 'RecTest.FinanceAngry = true;\nRecTest.Journal_Angry = true;' }),
    ch('BillData', BILL.NameInDatabase, { op: 'do', path: 'BillProperties.VetoVariables', text: 'RecTest.FinanceAngry = false;' }),
    ch('BillData', BILL.NameInDatabase, { op: 'and', path: 'BillProperties.IsVetoDisabledCondition', rule: 'RecTest.FinanceAngry == false' }),
    ch('BillData', BILL.NameInDatabase, { op: 'or', path: 'BillProperties.IsVetoDisabledCondition', rule: 'BaseGame.Budget < 1' }),
    ch('BillData', BILL.NameInDatabase, { op: 'set', path: 'BillProperties.Title', value: 'The Finance Bill' }),
    ch('BillData', BILL.NameInDatabase, { op: 'text', path: 'BillProperties.Description', text: '\n\nUnions object.' }),
  ] });
  // Rizia-like: a decision's option effect, its rule, an option added and one taken out.
  record(m, 'Bridge', { file: 'DecisionData', record: DECISION.NameInDatabase, changes: [
    ch('DecisionData', DECISION.NameInDatabase, { op: 'set', path: 'DecisionProperties.Options.0.Instruction', value: 'BaseGame.Bridge = true;\nBaseGame.Budget -= 2;' }),
    ch('DecisionData', DECISION.NameInDatabase, { op: 'and', path: 'DecisionProperties.Options.0.Condition', rule: 'BaseGame.Bridge == false' }),
    ch('DecisionData', DECISION.NameInDatabase, { op: 'text', path: 'DecisionProperties.Options.1.Text', text: ' for now' }),
    ch('DecisionData', DECISION.NameInDatabase, { op: 'append', path: 'DecisionProperties.Options', values: [{ Text: 'Sell it', Condition: '', Instruction: 'BaseGame.Budget += 3;' }] }),
  ] });
  const t = rxRecord(rx, 'DecisionData', DECISION.NameInDatabase);
  const take = makeChange(t, { op: 'remove', path: 'DecisionProperties.Options', label: 'Options 2' }); take.fp = fpValue(DECISION.DecisionProperties.Options[1]);
  {
    const both = project();
    record(both, 'Both', { file: 'DecisionData', record: DECISION.NameInDatabase, changes: [...structuredClone(m.items.at(-1)!.changes), take] });
    ok(compile(both, ix).errors.some(e => e.includes('taken out and also changed')), 'an element taken out and changed is an error');
    m.items.at(-1)!.changes = m.items.at(-1)!.changes.filter((c: RecChange) => !c.path.includes('Options.1'));
    m.items.at(-1)!.changes.push(take);
  }
  // The Neutral Lens-like: a new desk from a game desk, on the panel; a game desk taken off.
  record(m, 'Wehlen desk', { key: 'RecTest_Desk_Wehlen', autoKey: false, mode: 'new', file: 'AssignmentEntryData', record: 'Desk_A', changes: [
    ch('AssignmentEntryData', 'Desk_A', { op: 'set', path: 'AssignmentEntryProperties.Title', value: 'Wehlen' }),
    ch('AssignmentEntryData', 'Desk_A', { op: 'set', path: 'AssignmentEntryProperties.Cost', value: 3 }),
    ch('AssignmentEntryData', 'Desk_A', { op: 'do', path: 'AssignmentEntryProperties.SelectInstruction', text: 'RecTest.FinanceAngry = true;' }),
  ] });
  record(m, 'Panel', { file: 'AssignmentPanelData', record: 'Panel_Desks', changes: [
    ch('AssignmentPanelData', 'Panel_Desks', { op: 'insert', path: 'AssignmentPanelProperties.Entries', values: ['RecTest_Desk_Wehlen'], at: 1 }),
    ch('AssignmentPanelData', 'Panel_Desks', { op: 'remove', path: 'AssignmentPanelProperties.Entries', value: 'Desk_B', label: 'Desk_B' }),
  ] });
  // A new journal entry from a game one, shown by a memory item of the mod's.
  record(m, 'Angry journal', { key: 'RecTest_Journal_Angry', autoKey: false, mode: 'new', file: 'JournalEntryData', record: JOURNAL.NameInDatabase, changes: [
    ch('JournalEntryData', JOURNAL.NameInDatabase, { op: 'set', path: 'JournalEntryProperties.Description', value: 'The unions marched against the finance bill.' }),
    ch('JournalEntryData', JOURNAL.NameInDatabase, { op: 'set', path: 'JournalEntryProperties.IsEnabledVariable', value: 'RecTest.Journal_Angry' }),
  ] });
  // Removed whole.
  record(m, 'No desk B', { file: 'AssignmentEntryData', record: 'Desk_B', remove: true });

  const out = compile(m, ix);
  ok(out.errors.length === 0, 'compiles: ' + out.errors.join(' / '));
  const bills = out.files.BillData.items;
  ok(bills.length === 6 && bills.every((b: any) => b.NameInDatabase === BILL.NameInDatabase && b.$patch === true), 'one patch per change: ' + bills.length);
  const set = bills.find((b: any) => b.BillProperties?.Title);
  ok(set && set.$expect['BillProperties.Title'] === fpText('Finance Bill') && !set.$set, 'a field of a group: a nested patch with its fingerprint');
  const sign = bills.find((b: any) => b.$appendText?.['BillProperties.SignVariables']);
  ok(sign && sign.$appendText['BillProperties.SignVariables'] === '\nRecTest.FinanceAngry = true;\nRecTest.Journal_Angry = true;' && !sign.$expect, 'also do, after changes that end with “;”: ' + JSON.stringify(sign));
  const veto = bills.find((b: any) => b.$appendText?.['BillProperties.VetoVariables']);
  ok(veto.$appendText['BillProperties.VetoVariables'] === ';\nRecTest.FinanceAngry = false;', 'also do, after changes that don’t: ' + JSON.stringify(veto.$appendText));
  const iOr = bills.findIndex((b: any) => b.$prependText), iAnd = bills.findIndex((b: any) => b.$andRule);
  ok(iOr >= 0 && iOr < iAnd && bills[iOr].$expect['BillProperties.IsVetoDisabledCondition'] === fpText('BaseGame.NoVeto == true') && bills[iOr].$appendText['BillProperties.IsVetoDisabledCondition'] === ') || (BaseGame.Budget < 1)',
    '“either” before “also only if”, with the rule’s fingerprint');
  const decs = out.files.DecisionData.items;
  const opt = decs.find((d: any) => d.$set);
  ok(opt && opt.$set['DecisionProperties.Options.0.Instruction'].includes('-= 2') && opt.$expect['DecisionProperties.Options.0.Instruction'] === fpText('BaseGame.Bridge = true;')
    && opt.$expect['DecisionProperties.Options.0'] === fpValue(DECISION.DecisionProperties.Options[0]), 'a field inside a list: $set, its fingerprint and its element’s');
  const and1 = decs.find((d: any) => d.$andRule);
  ok(and1.$andRule['DecisionProperties.Options.0.Condition'] === 'BaseGame.Bridge == false' && and1.$expect['DecisionProperties.Options.0'] === fpValue(DECISION.DecisionProperties.Options[0]), 'a rule inside a list element: its element expected');
  ok(decs.findIndex((d: any) => d.$andRule) < decs.findIndex((d: any) => d.$removeFrom), 'changes inside elements come before elements taken out');
  const app = decs.find((d: any) => d.DecisionProperties?.$append);
  ok(app && app.DecisionProperties.$append.Options[0].Text === 'Sell it' && !app.$expect, 'an element added to a list of a group: nested $append');
  const rem = decs.find((d: any) => d.$removeFrom);
  ok(rem && rem.$removeFrom['DecisionProperties.Options'].fingerprints[0] === fpValue(DECISION.DecisionProperties.Options[1]), 'an element taken out by its fingerprint');
  const desks = out.files.AssignmentEntryData.items;
  const desk = desks.find((d: any) => d.NameInDatabase === 'RecTest_Desk_Wehlen');
  ok(desk && desk.$clone === 'Desk_A' && desk.Id && desk.StoryPacks[0] === PACK && desk.AssignmentEntryProperties.Title === 'Wehlen' && desk.AssignmentEntryProperties.Cost === 3
    && desk.$appendText['AssignmentEntryProperties.SelectInstruction'] === ';\nRecTest.FinanceAngry = true;' && !JSON.stringify(desk).includes('Agnolia'), 'a new record: $clone, its own keys, its changes, nothing of the template');
  ok(desks.some((d: any) => d.NameInDatabase === 'Desk_B' && d.$remove === true), 'a record removed');
  const panel = out.files.AssignmentPanelData.items;
  ok(panel.some((p: any) => p.AssignmentPanelProperties?.$insert?.Entries?.at === 1) && panel.some((p: any) => p.$removeFrom?.['AssignmentPanelProperties.Entries']?.values?.[0] === 'Desk_B'), 'a name put into a list, one taken out');
  const j = out.files.JournalEntryData.items[0];
  ok(j.$clone === JOURNAL.NameInDatabase && j.NameInDatabase === 'RecTest_Journal_Angry' && j.JournalEntryProperties.IsEnabledVariable === 'RecTest.Journal_Angry', 'a new journal entry');
  ok(out.manifest.requiresKit === '0.3.0' && out.uses?.includes(RECORD_OPS) && compareVersions(KIT_VERSION, '0.3.0') >= 0, 'needs Story Kit 0.3.0: ' + out.manifest.requiresKit);
  ok(out.warnings.some(w => w.includes('name “Desk_B”')), 'removing a record others name is warned about: ' + out.warnings.join(' / '));

  // Only changes the first Story Kit's merge can make: no 0.3.0 needed.
  const m2 = project();
  record(m2, 'Old ops', { file: 'BillData', record: BILL.NameInDatabase, changes: [
    ch('BillData', BILL.NameInDatabase, { op: 'set', path: 'BillProperties.Title', value: 'T' }),
    ch('BillData', BILL.NameInDatabase, { op: 'do', path: 'BillProperties.SignVariables', text: 'RecTest.FinanceAngry = true;' })] });
  const o2 = compile(m2, ix);
  ok(o2.errors.length === 0 && o2.manifest.requiresKit !== '0.3.0', 'changes of fields of groups need no newer Story Kit: ' + o2.manifest.requiresKit);

  // Changes with an "if": a conditional instruction of the mod's own, run from the record.
  const m3 = project();
  record(m3, 'If', { file: 'BillData', record: BILL.NameInDatabase, changes: [ch('BillData', BILL.NameInDatabase, { op: 'do', path: 'BillProperties.SignVariables', text: 'if BaseGame.Budget > 3 then\n  RecTest.FinanceAngry = true;\nend' })] });
  const o3 = compile(m3, ix);
  const ci = o3.files.ConditionalInstructionData?.items[0];
  ok(o3.errors.length === 0 && ci && o3.files.BillData.items[0].$appendText['BillProperties.SignVariables'] === `\nEvaluateConditionalInstruction("${ci.NameInDatabase}");`, 'an “if” goes in an instruction of the mod’s own: ' + o3.errors.join(' / '));

  // Round trip: the runtime merges what the editor wrote into the game's files.
  const here = dirname(fileURLToPath(import.meta.url));
  const dll = join(here, '..', '..', 'tests', 'MergeTest', 'bin', 'Release', 'net6.0', 'MergeTest.dll');
  if (!existsSync(dll)) console.log('skip the merge round trip (build tests/MergeTest first)');
  else {
    const dir = mkdtempSync(join(tmpdir(), 'rec-test-'));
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
      const bill = read('BillData')[0].BillProperties;
      ok(bill.Title === 'The Finance Bill' && bill.SignVariables.endsWith('RecTest.Journal_Angry = true;') && bill.IsVetoDisabledCondition === '((BaseGame.NoVeto == true) || (BaseGame.Budget < 1)) && (RecTest.FinanceAngry == false)'
        && bill.Description === 'Money.\n\nUnions object.', 'merged bill: ' + JSON.stringify(bill));
      const opts = read('DecisionData')[0].DecisionProperties.Options;
      ok(opts.length === 2 && opts[0].Instruction.includes('-= 2') && opts[1].Text === 'Sell it' && opts[0].Condition === '(BaseGame.Bridge == false)', 'merged decision: ' + JSON.stringify(opts));
      const deskOut = read('AssignmentEntryData');
      const w = deskOut.find(d => d.NameInDatabase === 'RecTest_Desk_Wehlen');
      ok(w && w.AssignmentEntryProperties.Title === 'Wehlen' && w.AssignmentEntryProperties.Cost === 3 && w.AssignmentEntryProperties.SelectInstruction === 'Set.N += 1;\nRecTest.FinanceAngry = true;'
        && !deskOut.some(d => d.NameInDatabase === 'Desk_B'), 'merged desks: ' + JSON.stringify(deskOut));
      ok(JSON.stringify(read('AssignmentPanelData')[0].AssignmentPanelProperties.Entries) === '["Desk_A","RecTest_Desk_Wehlen"]', 'merged panel: ' + JSON.stringify(read('AssignmentPanelData')[0]));
      const jo = read('JournalEntryData').find(x => x.NameInDatabase === 'RecTest_Journal_Angry');
      ok(jo && jo.JournalEntryProperties.TurnNo === -1 && jo.Path === 'Sordland/Journal' && jo.JournalEntryProperties.Description.startsWith('The unions'), 'merged journal entry: ' + JSON.stringify(jo));
      ok(!/problem|NOT /i.test(log), 'merged without problems: ' + log);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  }
}

// ---- Checks: a game update since, types, rules ----
{
  const m = project();
  const it = record(m, 'Stale', { file: 'BillData', record: BILL.NameInDatabase, changes: [ch('BillData', BILL.NameInDatabase, { op: 'set', path: 'BillProperties.Title', value: 'X' })] });
  const changed = structuredClone(BILL); changed.BillProperties.Title = 'Finance Bill (updated)';
  ok(staleChanges(changed, it.changes).length === 1 && staleChanges(BILL, it.changes).length === 0, 'a change the game moved since is found');
  ok(staleChanges(changed, refreshChanges(changed, it.changes)).length === 0, '“It still fits” takes the game’s new fingerprints');
  rx.files[0].records = [changed];
  const o = compile(m, ix);
  ok(o.errors.some(e => e.includes('The game changed this record')), 'and the check says so: ' + o.errors.join(' / '));
  rx.files[0].records = [BILL];
  const bad = project();
  record(bad, 'Bad', { file: 'JournalEntryData', record: JOURNAL.NameInDatabase, changes: [
    ch('JournalEntryData', JOURNAL.NameInDatabase, { op: 'set', path: 'JournalEntryProperties.TurnNo', value: 'three' }),
    ch('JournalEntryData', JOURNAL.NameInDatabase, { op: 'and', path: 'JournalEntryProperties.Description', rule: '' })] });
  const ob = compile(bad, ix);
  ok(ob.errors.some(e => e.includes('whole number')) && ob.errors.some(e => e.includes('rule added') && e.includes('empty')), 'wrong values are errors: ' + ob.errors.join(' / '));
  const none = project();
  record(none, 'Missing', { file: 'BillData', record: 'No_Such_Bill', changes: [] });
  ok(compile(none, ix).errors.some(e => e.includes('no bill “No_Such_Bill”')), 'a record the game doesn’t have');
}

// ---- A new record counts as a mod item of its file's kind (COVERAGE 3.1) ----
{
  const CHAR = { Id: '0xC1', IsWIP: false, Notes: '', StoryPacks: [PACK], NameInDatabase: 'Lucian Galade', CharacterProperties: { IsPlayer: false, NoCodexEntry: false, CharacterName: 'Lucian Galade', ColourHexCode: '#CD0000', CharacterTitle: 'Minister', PortraitImagePath: 'Portraits/p_lucian' } };
  const DECREE = { Id: '0xE1', IsWIP: false, Notes: '', StoryPacks: [PACK], NameInDatabase: 'Decree_Curfew', DecreeProperties: { Title: 'Curfew' } };
  const KEEP = { Id: '0xK1', IsWIP: false, Notes: '', StoryPacks: [PACK], NameInDatabase: 'Collection_Pen', CollectionItemProperties: { Title: 'A pen' } };
  const STATUS = { Id: '0xS1', IsWIP: false, Notes: '', StoryPacks: [PACK], NameInDatabase: 'Status_Riots', TokenStatusEffectProperties: { Title: 'Riots' } };
  const TUT = { Id: '0xT1', IsWIP: false, Notes: '', StoryPacks: [PACK], NameInDatabase: 'Tutorial_Map', TutorialPanelProperties: { Title: 'The map' } };
  const NEWS = { Id: '0xN1', IsWIP: false, Notes: '', StoryPacks: [PACK], NameInDatabase: 'News_Strike', NewsProperties: { Title: 'Strike' } };
  rx.files.push(
    { file: 'CharacterData', fields: { CharacterProperties: 'object', 'CharacterProperties.CharacterName': 'text', 'CharacterProperties.CharacterTitle': 'text', 'CharacterProperties.PortraitImagePath': 'image', 'CharacterProperties.ColourHexCode': 'color' }, records: [CHAR] },
    { file: 'DecreeData', fields: { DecreeProperties: 'object', 'DecreeProperties.Title': 'text' }, records: [DECREE] },
    { file: 'CollectionItemData', fields: { CollectionItemProperties: 'object', 'CollectionItemProperties.Title': 'text' }, records: [KEEP] },
    { file: 'TokenStatusEffectData', fields: { TokenStatusEffectProperties: 'object', 'TokenStatusEffectProperties.Title': 'text' }, records: [STATUS] },
    { file: 'TutorialPanelData', fields: { TutorialPanelProperties: 'object', 'TutorialPanelProperties.Title': 'text' }, records: [TUT] },
    { file: 'NewsData', fields: { NewsProperties: 'object', 'NewsProperties.Title': 'text' }, records: [NEWS] },
  );
  const fn = (name: string, ...types: string[]) => ({ name, params: types.map((t, i) => ({ name: `p${i}`, type: t })), returns: 'Void' });
  const ix2: GameIndex = normalizeIndex({ ...structuredClone(ix),
    entities: { ...structuredClone(ix.entities), CharacterData: [{ id: '0xC1', name: 'Lucian Galade', packs: [PACK] }], DecreeData: [{ id: '0xE1', name: 'Decree_Curfew', packs: [PACK] }],
      CollectionItemData: [{ id: '0xK1', name: 'Collection_Pen', packs: [PACK] }], TokenStatusEffectData: [{ id: '0xS1', name: 'Status_Riots', packs: [PACK] }],
      TutorialPanelData: [{ id: '0xT1', name: 'Tutorial_Map', packs: [PACK] }], NewsData: [{ id: '0xN1', name: 'News_Strike', packs: [PACK] }],
      MapTokenData: [{ id: '0xP1', name: 'Place_Capital', packs: [PACK] }] },
    luaFunctions: [...ix.luaFunctions, fn('EnableJournalEntry', 'String'), fn('AddConversant', 'String'), fn('EnactDecree', 'String'), fn('EnableCollectionItem', 'String'),
      fn('AddTokenStatusImmediately', 'String', 'String'), fn('SetupAndShowTutorialPanel', 'String'), fn('EnableNews', 'String'), fn('EnableDecision', 'String')] } as any);
  const m = project();
  const clone = (key: string, file: string, from: string, changes: RecChange[] = []) => record(m, key, { key, autoKey: false, mode: 'new', file, record: from, changes });
  clone('RecTest_Journal', 'JournalEntryData', JOURNAL.NameInDatabase, [ch('JournalEntryData', JOURNAL.NameInDatabase, { op: 'set', path: 'JournalEntryProperties.IsEnabledVariable', value: 'RecTest.Journal_Angry' })]);
  clone('RecTest_Char', 'CharacterData', 'Lucian Galade', [ch('CharacterData', 'Lucian Galade', { op: 'set', path: 'CharacterProperties.CharacterName', value: 'Anna Vell' })]);
  clone('RecTest_Decree', 'DecreeData', 'Decree_Curfew');
  clone('RecTest_Keep', 'CollectionItemData', 'Collection_Pen');
  clone('RecTest_Status', 'TokenStatusEffectData', 'Status_Riots');
  clone('RecTest_Tut', 'TutorialPanelData', 'Tutorial_Map');
  clone('RecTest_News', 'NewsData', 'News_Strike');
  clone('RecTest_Dec', 'DecisionData', DECISION.NameInDatabase);
  ok(itemType(m.items.find(i => i.key === 'RecTest_Journal')!) === 'journal' && itemType(m.items.find(i => i.key === 'RecTest_Tut')!) === 'helppanel'
    && itemType({ type: 'recordedit', mode: 'edit', file: 'JournalEntryData' }) === 'recordedit', 'a new record counts as its file’s kind; a change of a game record does not');
  const calls = ['EnableJournalEntry("RecTest_Journal")', 'AddConversant("RecTest_Char")', 'EnactDecree("RecTest_Decree")', 'EnableCollectionItem("RecTest_Keep")',
    'AddTokenStatusImmediately("Place_Capital", "RecTest_Status")', 'SetupAndShowTutorialPanel("RecTest_Tut")', 'EnableNews("RecTest_News")', 'EnableDecision("RecTest_Dec")'];
  record(m, 'Calls', { file: 'BillData', record: BILL.NameInDatabase, changes: [ch('BillData', BILL.NameInDatabase, { op: 'do', path: 'BillProperties.SignVariables', text: calls.join('\n') })] });
  const o = compile(m, ix2);
  ok(o.errors.length === 0, 'every row accepts a new record of its kind: ' + o.errors.join(' / '));
  // A new record of another kind is still refused, by what it is.
  const bad = project();
  bad.items.push(...structuredClone(m.items.filter(i => i.key === 'RecTest_Journal')));
  record(bad, 'Wrong', { file: 'BillData', record: BILL.NameInDatabase, changes: [ch('BillData', BILL.NameInDatabase, { op: 'do', path: 'BillProperties.SignVariables', text: 'EnableDecision("RecTest_Journal")\nAddConversant("RecTest_Journal")' })] });
  const ob = compile(bad, ix2);
  ok(ob.errors.some(e => e.includes('Offer decision') && e.includes('new journal entry')) && ob.errors.some(e => e.includes('AddConversant') && e.includes('not a character')), 'a new record of another kind is refused: ' + ob.errors.join(' / '));
  // The pickers offer them, the mod's first.
  const pc = { ix: ix2, mod: m };
  ok(kindOptions('journal', pc)[0]?.value === 'RecTest_Journal' && kindOptions('character', pc)[0]?.value === 'RecTest_Char' && kindOptions('decree', pc)[0]?.value === 'RecTest_Decree'
    && kindOptions('collection', pc)[0]?.value === 'RecTest_Keep' && kindOptions('status', pc)[0]?.value === 'RecTest_Status' && kindOptions('tutorialPanel', pc)[0]?.value === 'RecTest_Tut',
    'the pickers offer new records of their kind: ' + kindOptions('tutorialPanel', pc).map(x => x.value).join(','));
  // A cloned character reads by the name the player sees, in pickers and in the conversation table's change rows.
  const shown = (kind: any, v: string) => (kind === 'character' ? characterShown(m, v) : v);
  ok(kindOptions('character', pc)[0]?.label === 'Anna Vell' && characterShown(m, 'RecTest_Char') === 'Anna Vell'
    && describeChanges('AddConversant("RecTest_Char")', () => '', v => v, shown)?.[0] === 'Anna Vell joins the conversation',
    'a cloned character shows as “Anna Vell”, not its key: ' + describeChanges('AddConversant("RecTest_Char")', () => '', v => v, shown)?.[0]);
  ok(!kindOptions('journal', pc).some(x => x.value === 'RecTest_Char') && !kindOptions('tutorialPanel', pc).some(x => x.value === 'RecTest_Journal'), 'and not records of other kinds');
  // A new character speaks like the mod's own: the name it was given, the template's title and portrait, the record's id.
  const ch2 = modCharacters(m).find(c => c.name === 'RecTest_Char');
  const made = o.files.CharacterData.items.find((x: any) => x.NameInDatabase === 'RecTest_Char');
  ok(ch2 && ch2.title === 'Anna Vell' && ch2.characterTitle === 'Minister' && ch2.portrait === 'Portraits/p_lucian' && made && made.Id === ch2.id, 'a new character from a game one is a speaker: ' + JSON.stringify(ch2));
  // And it can speak a line.
  const talk = project();
  talk.items.push(...structuredClone(m.items.filter(i => i.key === 'RecTest_Char')));
  ok(modCharacters(talk).some(c => c.name === 'RecTest_Char'), 'listed among the speakers of a project');
  ok(o.manifest.requiresKit === '0.3.0', 'needs Story Kit 0.3.0');
  // A picture field naming a picture of the mod that isn't uploaded.
  const pic = project();
  record(pic, 'Face', { key: 'RecTest_Face', autoKey: false, mode: 'new', file: 'CharacterData', record: 'Lucian Galade', changes: [ch('CharacterData', 'Lucian Galade', { op: 'set', path: 'CharacterProperties.PortraitImagePath', value: 'mod:rec-test/face' })] });
  ok(compile(pic, ix2).errors.some(e => e.includes('“face” isn’t uploaded')), 'a picture of the mod that isn’t uploaded is an error');
  pic.images = [{ name: 'face', w: 278, h: 278, data: '' } as any];
  ok(!compile(pic, ix2).errors.some(e => e.includes('isn’t uploaded')), 'an uploaded one is fine: ' + compile(pic, ix2).errors.join(' / '));
}

// ---- Places in a list after the item's own removals (COVERAGE 3.3) ----
{
  const SUM = { Id: '0xU1', IsWIP: false, Notes: '', StoryPacks: [PACK], NameInDatabase: 'Summary_A', SummaryProperties: { Lines: ['A', 'B', 'C', 'D'] } };
  rx.files.push({ file: 'SummaryData', fields: { SummaryProperties: 'object', 'SummaryProperties.Lines': 'strings' }, records: [SUM] });
  const m = project();
  const L = 'SummaryProperties.Lines';
  // Take out A and C, put X at place 4 (before D) and Y at place 2 (before B), given in that order.
  record(m, 'Lines', { file: 'SummaryData', record: 'Summary_A', changes: [
    ch('SummaryData', 'Summary_A', { op: 'remove', path: L, value: 'A', label: 'A' }),
    ch('SummaryData', 'Summary_A', { op: 'insert', path: L, values: ['X'], at: 3 }),
    ch('SummaryData', 'Summary_A', { op: 'remove', path: L, value: 'C', label: 'C' }),
    ch('SummaryData', 'Summary_A', { op: 'insert', path: L, values: ['Y'], at: 1 }),
  ] });
  ok(m.items.at(-1)!.changes[0].place === 0 && m.items.at(-1)!.changes[2].place === 2, 'a removal notes the place of what it takes out');
  // A new decision from a game one: its first option taken out, the second's words and rule changed, an option put first.
  const first = fpValue(DECISION.DecisionProperties.Options[0]);
  record(m, 'New bridge', { key: 'RecTest_Bridge2', autoKey: false, mode: 'new', file: 'DecisionData', record: DECISION.NameInDatabase, changes: [
    ch('DecisionData', DECISION.NameInDatabase, { op: 'insert', path: 'DecisionProperties.Options', values: [{ Text: 'Ask the unions', Condition: '', Instruction: '' }], at: 0 }),
    ch('DecisionData', DECISION.NameInDatabase, { op: 'remove', path: 'DecisionProperties.Options', fp: first, label: 'Options 1' }),
    ch('DecisionData', DECISION.NameInDatabase, { op: 'set', path: 'DecisionProperties.Options.1.Text', value: 'Wait a year' }),
    ch('DecisionData', DECISION.NameInDatabase, { op: 'and', path: 'DecisionProperties.Options.1.Condition', rule: 'RecTest.FinanceAngry == false' }),
  ] });
  const out = compile(m, ix);
  ok(out.errors.length === 0, 'compiles: ' + out.errors.join(' / '));
  const ins = out.files.SummaryData.items.filter((x: any) => x.SummaryProperties?.$insert).map((x: any) => x.SummaryProperties.$insert.Lines);
  ok(JSON.stringify(ins) === JSON.stringify([{ at: 0, values: ['Y'] }, { at: 2, values: ['X'] }]), 'places worked out after the removals and the earlier insertion, by their place: ' + JSON.stringify(ins));
  const nd = out.files.DecisionData.items;
  const made = nd.find((x: any) => x.$clone);
  ok(made && made.NameInDatabase === 'RecTest_Bridge2' && !made.$insert && !made.$removeFrom && !made.DecisionProperties?.$insert && made.$set['DecisionProperties.Options.1.Text'] === 'Wait a year'
    && made.$expect['DecisionProperties.Options.1'] === fpValue(DECISION.DecisionProperties.Options[1]), 'a new record: its list changes are left out of it: ' + JSON.stringify(made));
  const after = nd.filter((x: any) => x.NameInDatabase === 'RecTest_Bridge2' && x.$patch);
  ok(after.length === 2 && after[0].$removeFrom && after[1].DecisionProperties.$insert.Options.at === 0 && !after.some((x: any) => x.$expect), 'and follow as patches of it, removals first: ' + JSON.stringify(after));
  // An earlier item that takes out of a list another item reaches into by place.
  const two = project();
  record(two, 'Take first', { file: 'DecisionData', record: DECISION.NameInDatabase, changes: [ch('DecisionData', DECISION.NameInDatabase, { op: 'remove', path: 'DecisionProperties.Options', fp: first, label: 'Options 1' })] });
  record(two, 'Change second', { file: 'DecisionData', record: DECISION.NameInDatabase, changes: [ch('DecisionData', DECISION.NameInDatabase, { op: 'set', path: 'DecisionProperties.Options.1.Text', value: 'Later' })] });
  ok(compile(two, ix).warnings.some(w => w.includes('“Take first”, before this') && w.includes('Options 2 › Text')), 'a change whose place an earlier item moves is warned about: ' + compile(two, ix).warnings.join(' / '));
  // An older removal with no place noted: looked up in the records index; with no index, said.
  const old = project();
  const noPlace = { op: 'remove', path: L, value: 'A', label: 'A' } as RecChange;
  record(old, 'Old', { file: 'SummaryData', record: 'Summary_A', changes: [noPlace, ch('SummaryData', 'Summary_A', { op: 'insert', path: L, values: ['X'], at: 2 })] });
  const oo = compile(old, ix);
  ok(oo.files.SummaryData.items.find((x: any) => x.SummaryProperties?.$insert)?.SummaryProperties.$insert.Lines.at === 1 && !oo.warnings.some(w => w.includes('a place off')), 'an older removal’s place is looked up: ' + JSON.stringify(oo.files.SummaryData.items));
  old.items[0].changes[0] = { op: 'remove', path: L, value: 'Z', label: 'Z' };
  ok(compile(old, ix).warnings.some(w => w.includes('a place off')), 'one it can’t find is said');

  const here = dirname(fileURLToPath(import.meta.url));
  const dll = join(here, '..', '..', 'tests', 'MergeTest', 'bin', 'Release', 'net6.0', 'MergeTest.dll');
  if (existsSync(dll)) {
    const dir = mkdtempSync(join(tmpdir(), 'rec-test-'));
    try {
      const game = join(dir, 'game'), modDir = join(dir, 'mod'), outDir = join(dir, 'out');
      mkdirSync(game); mkdirSync(join(modDir, 'data'), { recursive: true });
      for (const e of rx.files) writeFileSync(join(game, `${e.file}.json`), JSON.stringify({ items: e.records }));
      for (const f of ['_Variables', 'ConditionalInstructionData', '_GameFlow']) if (!existsSync(join(game, `${f}.json`))) writeFileSync(join(game, `${f}.json`), JSON.stringify({ items: [] }));
      writeFileSync(join(game, '_StoryPacks.json'), JSON.stringify({ items: [{ NameInDatabase: PACK, VariableSets: [] }] }));
      for (const [name, content] of Object.entries(modFiles(m, out))) { mkdirSync(dirname(join(modDir, name)), { recursive: true }); writeFileSync(join(modDir, name), content as any); }
      const log = execFileSync('dotnet', [dll, game, modDir, outDir]).toString();
      const read = (f: string) => JSON.parse(readFileSync(join(outDir, `${f}.json`), 'utf8')).items as any[];
      ok(JSON.stringify(read('SummaryData')[0].SummaryProperties.Lines) === '["Y","B","X","D"]', 'merged: each put where the form showed it: ' + JSON.stringify(read('SummaryData')[0].SummaryProperties.Lines));
      const o = read('DecisionData').find(x => x.NameInDatabase === 'RecTest_Bridge2')?.DecisionProperties.Options;
      ok(o && o.length === 2 && o[0].Text === 'Ask the unions' && o[1].Text === 'Wait a year' && o[1].Condition === '(BaseGame.Budget > 2) && (RecTest.FinanceAngry == false)', 'merged new decision: the changes on the option the form showed: ' + JSON.stringify(o));
      ok(read('DecisionData').find(x => x.NameInDatabase === DECISION.NameInDatabase).DecisionProperties.Options.length === 2, 'the template is unchanged');
      ok(!/problem|NOT /i.test(log), 'merged without problems: ' + log);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  }
}

// ---- An older project (without the type's fields) loads ----
{
  const old: any = { ...project(), items: [{ id: 'x', type: 'recordedit', key: 'Old_Rec', title: 'Old', file: 'BillData', record: BILL.NameInDatabase, changes: [{ op: 'bogus', path: 1 }, null] }] };
  const mm = migrateMod(old);
  const it = mm.items[0];
  ok(it.mode === 'edit' && Array.isArray(it.changes) && it.changes.length === 0 && it.remove === false, 'migrated: ' + JSON.stringify(it));
}

console.log(`${passes} passed, ${fails} failed`);
process.exit(fails ? 1 : 0);
