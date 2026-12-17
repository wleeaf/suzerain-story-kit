// A game routine edit: changes to one of the game's own routines (ConditionalInstructionData, any story: the rows of
// changes the game makes by itself when a rule holds, Rizia's economy recounts among them). Change a row (its rule,
// its changes), take a row out, or add rows. A thin face over the records block (types/recordedit.ts, through
// types/gamerec.ts), as the decision edit is: a row's field is a "$set" through the list with the row's own
// fingerprint expected (so it never lands on another row), a row taken out a "$removeFrom" by its fingerprint, new
// rows an "$append". A game update that changes a row an edit changed makes the runtime skip that change and say so.
import { rxFiles, rxOf, rxRecord, valueAt } from '../records.ts';
import type { RecChange } from './recordedit.ts';
import { compileChanges, doChange, ek, joinChanges, noteRecord, placesOf, plainPath, recOf, ruleChange, setChange, stale } from './gamerec.ts';
import type { ContentType } from './schema.ts';

const FILE = 'ConditionalInstructionData', P = 'ConditionalInstructionProperties', L = `${P}.ConditionalInstructions`;
const row = (i: number | string, f: string) => `${L}.${i}.${f}`;

export interface RowChange { at: string; action: 'change' | 'remove'; newRule: string; alsoIf: string; orIf: string; newEffects: string; alsoDo: string }
export const newRowChange = (): RowChange => ({ at: '', action: 'change', newRule: '', alsoIf: '', orIf: '', newEffects: '', alsoDo: '' });
export const newAddedRow = () => ({ cond: '', effects: '' });

const changing = (o: any) => o.action !== 'remove';
/** The rows of a game routine. */
export const gameRows = (pack: string, record: string) => (valueAt(recOf(pack, FILE, record), L) as any[] | undefined) ?? [];
/** A row in a few words, for the row picker: its rule (or its first change when it has none). */
const rowWords = (r: any) => String(r?.Condition ?? '').trim() ? `while ${String(r.Condition).trim()}` : `always: ${String(r?.Instruction ?? '').replace(/^\s*\/\/.*$/gm, '').trim()}`;

/** When the game checks a routine, in words, from its record. */
export function schedule(rec: Record<string, any> | undefined): string {
  const p = rec?.[P];
  if (!p) return '';
  const parts: string[] = [];
  if (p.CheckOnTurnNo >= 0 && p.CheckOnStepNo >= 0) parts.push(`on turn ${p.CheckOnTurnNo}, step ${p.CheckOnStepNo}`);
  else if (p.CheckOnTurnNo >= 0) parts.push(`on turn ${p.CheckOnTurnNo}`);
  if (p.CheckPerTurn) parts.push('when each turn begins');
  if (p.CheckPerStep) parts.push('at each step');
  if (p.CheckPerStoryFragment) parts.push('after each scene');
  const when = parts.length ? `Checked ${parts.join(', ')}` : 'Run only when something calls it (EvaluateConditionalInstruction)';
  return `${when}${p.IsOneTime ? ', once' : ''}. Every row whose rule holds then runs.`;
}

export const routineedit: ContentType = {
  id: 'routineedit', label: 'game routine edit', plural: 'Game routine edits', icon: '↺', formNo: '5U', formName: 'Amendment to a routine',
  help: 'Change one of the game’s own routines, in any story: the rows of changes the game makes by itself when their rule holds (Rizia’s economy recounts, the war’s fallout, achievements). Change a row’s rule or its changes, take a row out, or add rows. Your mod holds only your changes; if a game update changes a row you changed, the game skips that change and the load report says so.',
  title: { label: 'Name of this change', hint: 'For you and the load report only.', placeholder: 'e.g. The strike costs less budget', fresh: 'Changes to a game routine' },
  keyWord: 'RoutineEdit',
  parts: [
    { title: 'The routine', fields: [
      { key: 'record', kind: 'recpick', files: [FILE], label: 'Routine of the game', hint: 'Search by its internal name.', placeholder: 'Pick a routine' },
      { key: 'when', kind: 'preview', label: 'When the game runs it', hint: 'From your game. The edit doesn’t change it.', empty: 'Pick a routine first.',
        rows: (it, _ix, mod) => { const s = schedule(recOf(mod.pack, FILE, it.record ?? '')); return s ? [{ text: s }] : []; } },
      { key: 'original', kind: 'recshow', label: 'Its rows, as the game has them', hint: 'From your game. It is not copied into your mod.',
        at: (it, _p) => { const n = it.record ? rowsAnywhere(it.record).length : 0; return it.record ? { file: FILE, name: it.record, paths: Array.from({ length: n }, (_, i) => [row(i, 'Condition'), row(i, 'Instruction')]).flat(), word: 'row', names: ROW_NAMES } : null; } },
    ] },
    { title: 'The game’s rows', fields: [
      { key: 'rows', kind: 'list', label: 'Change or take out a row', hint: 'One entry per row of the game you change. The others stay as the game has them.', addLabel: '+ Change a row', itemLabel: 'Row', make: newRowChange,
        fields: [
          { key: 'at', kind: 'pick', source: (_ix, mod, _r, parent) => placesOf(gameRows(mod.pack, parent?.record ?? ''), rowWords), label: 'Row of the game', hint: 'By its rule, in the game’s order.', placeholder: 'Pick a row' },
          { key: 'game', kind: 'recshow', label: 'As the game has it', hint: 'Its rule and its changes.', empty: 'Pick the row first.',
            at: (r, parent) => parent?.record && r.at !== '' ? { file: FILE, name: parent.record, paths: [row(r.at, 'Condition'), row(r.at, 'Instruction')], word: 'row', names: ROW_NAMES } : null },
          { key: 'action', kind: 'select', options: [['change', 'Change it'], ['remove', 'Take it out of the routine']], label: 'What to do', hint: 'A row taken out never runs.' },
          { key: 'newRule', kind: 'rule', label: 'Runs while, instead of the game’s rule', hint: 'Replaces the row’s rule.', empty: 'Keep the game’s rule', show: changing },
          { key: 'alsoIf', kind: 'rule', label: 'Also only runs if', hint: 'Added to its rule: it runs only while both hold.', empty: 'No extra rule', show: changing },
          { key: 'orIf', kind: 'rule', label: 'Also runs if', hint: 'It runs while its own rule holds or this one does. (A row with no rule always runs.)', empty: 'No other rule', show: changing },
          { key: 'newEffects', kind: 'changes', label: 'Changes, instead of the game’s', hint: 'Replaces what the row does.', empty: 'Keep the game’s changes', show: changing },
          { key: 'alsoDo', kind: 'changes', label: 'Also does', hint: 'Runs after the row’s own changes. It may hold an “if”.', empty: 'Nothing more', show: changing },
        ] },
      { key: 'added', kind: 'list', label: 'New rows', hint: 'Added after the game’s rows, checked whenever the game checks the routine. A row runs while its rule holds.', addLabel: '+ Add a row', itemLabel: 'New row', make: newAddedRow,
        fields: [
          { key: 'cond', kind: 'rule', label: 'Runs while', hint: 'Each time the game checks the routine, the row runs if this holds.', empty: 'Always' },
          { key: 'effects', kind: 'changes', label: 'Changes', hint: 'What it changes each time it runs.', empty: 'Nothing changes' },
        ] },
    ] },
  ],
  defaults: () => ({ record: '', expects: {} as Record<string, string>, rows: [] as RowChange[], added: [] as ReturnType<typeof newAddedRow>[] }),
  migrate: it => {
    if (!it.expects || typeof it.expects !== 'object' || Array.isArray(it.expects)) it.expects = {};
    if (!Array.isArray(it.rows)) it.rows = [];
    if (!Array.isArray(it.added)) it.added = [];
  },
  picked: (it, _key, pack) => { const e: Record<string, string> = {}; if (it.record) noteRecord(e, pack, FILE, it.record); it.expects = e; },
  summary: it => {
    if (!it.record) return 'no routine picked';
    const out = (it.rows as RowChange[]).filter(o => o.action === 'remove').length, ch = (it.rows as RowChange[]).length - out;
    return [it.record, out ? `${out} taken out` : '', ch ? `${ch} changed` : '', it.added.length ? `${it.added.length} added` : ''].filter(Boolean).join(' · ');
  },

  where: it => ({ where: it.record ? `Wherever the game’s routine ${it.record} has its effect` : 'No routine picked', when: it.record ? 'when the game checks or calls it' : '' }),

  check(it, ctx) {
    if (!it.record) { ctx.err('Pick the routine of the game to change.'); return; }
    const rows = it.rows as RowChange[];
    const seen = new Map<string, number>();
    const letter = (i: number) => String.fromCharCode(65 + (i % 26));
    rows.forEach((o, i) => {
      const n = `Row change ${letter(i)}`;
      if (o.at === '' || o.at == null) { ctx.err(`${n} doesn’t say which of the game’s rows it changes. Pick one.`); return; }
      if (seen.has(o.at)) ctx.err(`${n} changes row ${Number(o.at) + 1} again (change ${letter(seen.get(o.at)!)} does too). Put the changes in one.`);
      seen.set(o.at, i);
      if (o.action === 'remove') return;
      if (![o.newRule, o.alsoIf, o.orIf, o.newEffects, o.alsoDo].some(x => String(x ?? '').trim())) ctx.warn(`${n} changes nothing yet. Write a rule or changes, or remove it.`);
      const w = `row ${Number(o.at) + 1}`;
      ctx.checkExpr(`The new rule of ${w}`, o.newRule, 'condition');
      ctx.checkExpr(`The “also only runs if” rule of ${w}`, o.alsoIf, 'condition');
      ctx.checkExpr(`The “also runs if” rule of ${w}`, o.orIf, 'condition');
      ctx.checkExpr(`The new changes of ${w}`, o.newEffects, 'instruction');
      ctx.checkExpr(`The “also does” changes of ${w}`, o.alsoDo, 'instruction');
    });
    (it.added as any[]).forEach((o, i) => {
      if (!String(o.effects ?? '').trim()) ctx.err(`New row ${letter(i)} has no changes.`);
      ctx.checkExpr(`The rule of new row ${letter(i)}`, o.cond, 'condition');
      ctx.checkExpr(`The changes of new row ${letter(i)}`, o.effects, 'instruction');
    });
    if (!rows.length && !(it.added as any[]).length) ctx.warn('It changes nothing yet. Change a row of the game, or add one.');
    if (!rxOf(ctx.pack)) { ctx.warn(`Connect the records index of ${ctx.storyName} (Set up, step 3) to check this change against your game.`); return; }
    const rec = recOf(ctx.pack, FILE, it.record);
    if (!rec) { ctx.err(`Your game has no routine “${it.record}” in ${ctx.storyName}.`); return; }
    const game = gameRows(ctx.pack, it.record);
    for (const o of rows) {
      if (o.at === '' || o.at == null) continue;
      const i = Number(o.at);
      if (!Number.isInteger(i) || i < 0 || i >= game.length) { ctx.err(`The routine has no row ${i + 1} (it has ${game.length}). Pick again.`); continue; }
      if (o.action !== 'remove' && String(o.orIf ?? '').trim() && !String(game[i]?.Condition ?? '').trim() && !String(o.newRule ?? '').trim())
        ctx.warn(`Row ${i + 1} has no rule of its own (it always runs), so “also runs if” changes nothing.`);
    }
    if (!(it.added as any[]).length && game.length && rows.filter(o => o.action === 'remove' && o.at !== '').length >= game.length)
      ctx.warn('Every row of the routine is taken out, so it does nothing any more.');
    if (!schedule(rec).startsWith('Checked') && (it.added as any[]).length)
      ctx.warn('The game doesn’t check this routine by itself: it runs only when one of the game’s changes calls it. Your new rows run then too.');
    const moved = stale(it, ctx.pack, usedPaths(it));
    if (moved.length) ctx.err(`The game changed this routine since you wrote your change (${moved.map(p => plainPath(p, 'row', ROW_NAMES)).join(', ')}), so the game will skip that part. Read it again; if your change still fits, click “It still fits”.`);
  },

  compile(it, ctx) {
    if (!it.record) return;
    const name = it.record as string;
    const ch: RecChange[] = [];
    const set = (path: string, v: unknown) => ch.push(setChange(ctx, it, FILE, name, path, v));
    for (const o of it.rows as RowChange[]) {
      if (o.at === '' || o.at == null) continue;
      if (o.action === 'remove') {
        const fp = it.expects?.[ek(FILE, name, `${L}.${o.at}`)];
        if (!fp) { ctx.err(`The editor can’t tell which row ${Number(o.at) + 1} is. Connect the records index (Set up, step 3) and pick the routine again.`); continue; }
        ch.push({ op: 'remove', path: L, fp, label: `row ${Number(o.at) + 1}`, place: Number(o.at) });
        continue;
      }
      const instead = String(o.newRule ?? '').trim(), also = String(o.alsoIf ?? '').trim(), either = String(o.orIf ?? '').trim();
      if (instead) set(row(o.at, 'Condition'), `${also ? '(' : ''}${either ? `(${instead}) || (${either})` : instead}${also ? `) && (${also})` : ''}`);
      else {
        if (either) ch.push(ruleChange(ctx, it, FILE, name, row(o.at, 'Condition'), either, 'or'));
        if (also) ch.push(ruleChange(ctx, it, FILE, name, row(o.at, 'Condition'), also, 'and'));
      }
      const effects = String(o.newEffects ?? '').trim(), more = String(o.alsoDo ?? '').trim();
      if (effects) set(row(o.at, 'Instruction'), more ? joinChanges(effects, more) : effects);
      else if (more) ch.push(doChange(ctx, it, FILE, name, row(o.at, 'Instruction'), more));
    }
    const added = (it.added as any[]).filter(o => String(o.effects ?? '').trim()).map(o => ({ Condition: String(o.cond ?? '').trim(), Instruction: String(o.effects).trim() }));
    if (added.length) ch.push({ op: 'append', path: L, values: added });
    compileChanges(ctx, it.key, FILE, name, ch);
  },
};

/** The rows of a routine in whichever story's records index has it (the "as the game has it" box gets no story). */
const rowsAnywhere = (record: string) => (Object.values(rxFiles).map(rx => valueAt(rxRecord(rx, FILE, record), L)).find(Array.isArray) as any[] | undefined) ?? [];

/** A row's fields in plain words ("row 3’s rule"). */
const ROW_NAMES = { Condition: 'rule', Instruction: 'changes' };

/** The routine's fields an edit changes (whose fingerprints matter). */
function usedPaths(it: any): [string, string, string][] {
  const out: string[] = [];
  for (const o of (it.rows ?? []) as RowChange[]) {
    if (o.at === '' || o.at == null) continue;
    out.push(`${L}.${o.at}`);
    if (o.action === 'remove') continue;
    if (o.newRule?.trim() || o.orIf?.trim()) out.push(row(o.at, 'Condition'));
    if (o.newEffects?.trim()) out.push(row(o.at, 'Instruction'));
  }
  return out.map(p => [FILE, it.record, p]);
}
