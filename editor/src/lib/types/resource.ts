// A resource line: "every turn, <stat> changes by <amount> while <rule>". The game's per-turn income and upkeep:
// a HUDPeriodicStatModifierData whose amount is a number memory item, added to the stat's Modifiers with "$patch" +
// "$append". At the end of each turn the game adds every active modifier's amount to the stat.
// The amount is fixed (a memory item of the line's own, holding it) or read from a number memory item the mod keeps up
// to date (a fact, changes): "−1 while at war, −2 on two fronts". The line shows the item's value as it is when shown.
//
// It can instead hide one of the game's own lines while a rule holds (the Wehlen trade line once the war is declared;
// the game's line replaced by one of the mod's in a war, so the two never count twice): a "$patch" of the game line
// whose rule becomes "(<its rule>) && !(<the mod's rule>)", by "$prependText" / "$appendText", so the game's rule is
// never copied and other mods' edits add up. A game line with no rule (the game index, format 9, lists each line's
// rule) gets the mod's rule alone, "!(<rule>)", guarded by the fingerprint of the empty rule.
//
// Or it can change the amount of one of the game's lines: the line reads its amount from a memory item of the game
// (HUDPeriodicStatModifierProperties.Variable, which the game's routines may recount); the change points it at the
// mod's own amount instead (a fixed number, or a number memory item the mod keeps up to date), and may give it another
// "shown as" line. A thin face over the records block (types/gamerec.ts): a "$patch" with "$expect" (the fingerprint
// of the game's value when the line was picked), so a game update that changes the line makes the runtime skip it.
import { keyBody, modSet } from '../model.ts';
import { fpText } from '../fingerprint.ts';
import { rxEntry, rxOf } from '../records.ts';
import { compileChanges, noteRecord, recOf, setChange, stale } from './gamerec.ts';
import type { RecChange } from './recordedit.ts';
import { flagName, ofStory, sources, type ContentType, type Source } from './schema.ts';

export const AMOUNT_FROM: [string, string][] = [['fixed', 'A fixed number'], ['memory', 'The value of a number memory item']];
export const LINE_KINDS: [string, string][] = [['line', 'A line of this mod'], ['hide', 'One of the game’s lines, hidden while a rule holds'], ['amount', 'One of the game’s lines, with another amount']];
const LINE = 'HUDPeriodicStatModifierData', MP = 'HUDPeriodicStatModifierProperties';
const COND = `${MP}.Condition`, VAR = `${MP}.Variable`, DESC = `${MP}.Description`;
/** The story's own resource lines. */
const gameLines: Source = (ix, mod) => ofStory(ix, 'HUDPeriodicStatModifierData', mod.pack)
  .map(e => ({ value: e.name, label: e.name.replace(/^[A-Za-z]+_([A-Za-z]+)_Modifier_/, '$1: ').replace(/([a-z0-9])([A-Z])/g, '$1 $2'), detail: e.path }));
const hides = (it: any) => it.kind === 'hide';
const amounts = (it: any) => it.kind === 'amount';
/** A line of the mod's own (neither of the game's lines). */
const own = (it: any) => !hides(it) && !amounts(it);
/** The story's resource lines from the records index (their amounts and texts), labelled as the top bar words them. */
const rxLines: Source = (_ix, mod) => (rxEntry(rxOf(mod.pack), LINE)?.records ?? []).filter(r => !r.IsWIP).map(r => {
  const n = String(r.NameInDatabase);
  return { value: n, label: String(r[MP]?.Description ?? '').replace('{0}', '±').trim() || n, detail: `${n} · amount from ${r[MP]?.Variable ?? '?'}` };
});
/** The game's amount of a line now: its memory item's starting value (the game's routines may recount it later). */
function gameAmount(ix: any, pack: string, line: string): string {
  const v = String(recOf(pack, LINE, line)?.[MP]?.Variable ?? '');
  if (!v) return '';
  const start = ix?.variables?.find((x: any) => x.name === v)?.value;
  return `${v}${start !== undefined ? `, which starts at ${start}` : ''}`;
}

/** The memory item a line's amount is read from: its own (fixed), or the one picked. */
function amountOf(it: any, ctx: { set: string; mod: any }): string {
  return it.amountFrom === 'memory' ? String(it.amountVar ?? '').trim() : flagName(ctx.set, 'Modifier', keyBody(ctx.mod, it.key));
}

export const resource: ContentType = {
  id: 'resource', label: 'resource line', plural: 'Resource lines', icon: '±', formNo: '4L', formName: 'Standing order',
  help: 'A resource line changes a resource, like Budget or Authority, at the end of every turn while its rule is true. It is listed under the resource on the game’s top bar.',
  title: { label: 'Name, for you', hint: 'Only shown in this editor.', placeholder: 'e.g. Bridge tolls', fresh: 'New resource line' },
  keyWord: 'Modifier',
  parts: [
    { title: 'Every turn', fields: [
      { key: 'kind', kind: 'select', options: LINE_KINDS, label: 'The line', hint: 'A line of your own, or one of the game’s lines that your mod hides while a rule holds (yours shows something else then).' },
      { key: 'gameLine', kind: 'pick', source: gameLines, label: 'Game line', hint: 'The game’s line to hide.', placeholder: 'Pick a line, e.g. Wehlen Trade', show: hides },
      { key: 'amountLine', kind: 'recpick', files: [LINE], source: rxLines, label: 'Game line', hint: 'The game’s line whose amount changes. Search by what the top bar says.', placeholder: 'Pick a line', show: amounts },
      { key: 'amountGame', kind: 'recshow', label: 'As the game has it', hint: 'Its amount’s memory item, its rule and what it is shown as. Not copied into your mod.', show: amounts, empty: 'Pick a line first.',
        at: it => it.amountLine ? { file: LINE, name: it.amountLine, paths: [VAR, COND, DESC], names: { Variable: 'amount from (memory item)', Condition: 'shown while', Description: 'shown as' } } : null },
      { key: 'amountNow', kind: 'preview', label: 'Its amount now', hint: 'The game reads it from this memory item each turn; the game’s routines may recount it.', show: amounts, empty: 'Pick a line (and connect the records index).',
        rows: (it, ix, mod) => { const a = it.amountLine ? gameAmount(ix, mod.pack, it.amountLine) : ''; return a ? [{ text: a }] : []; } },
      { key: 'gameRule', kind: 'preview', label: 'The game’s own rule for it', hint: 'From your game index. Your rule is added to it, never copied.', show: hides, empty: 'Pick a line (or connect a game index from a newer runtime to see its rule).',
        rows: (it, ix, mod) => { const e = ix ? ofStory(ix, 'HUDPeriodicStatModifierData', mod.pack).find(x => x.name === it.gameLine) : undefined; return e?.rule === undefined ? [] : [{ text: e.rule.trim() || 'None: the game always counts it.' }]; } },
      { key: 'hideWhile', kind: 'rule', label: 'Hidden while', hint: 'While this rule is true the game’s line is not shown and doesn’t count. Otherwise it follows its own rule.', empty: 'Pick a rule', show: hides },
      { key: 'stat', kind: 'pick', source: sources.stats, label: 'Resource', hint: 'The resource on the game’s top bar it changes.', placeholder: 'Pick a resource, e.g. Budget', show: own },
      { key: 'amountFrom', kind: 'select', options: AMOUNT_FROM, label: 'Amount', hint: 'A fixed number, or the value of a number memory item that facts or changes keep up to date. For a game line, it replaces the game’s amount, also when the game recounts it.', show: it => !hides(it) },
      { key: 'amount', kind: 'number', label: 'Changes by', hint: 'Each turn. A negative number takes away (upkeep).', placeholder: 'e.g. 1 or -2', show: it => !hides(it) && it.amountFrom !== 'memory' },
      { key: 'amountVar', kind: 'memory', varType: 'Integer', label: 'Changes by the value of', hint: 'A number memory item: each turn the resource changes by its value then (negative takes away).', show: it => !hides(it) && it.amountFrom === 'memory',
        make: (mod, it) => ({ name: `${modSet(mod)}.Amount_${keyBody(mod, it.key)}`, description: `The amount of the resource line “${it.title}”, kept up to date by the mod.` }) },
      { key: 'rule', kind: 'rule', label: 'While', hint: 'Only turns where this rule is true count. Usually: a memory item your decree or decision sets.', empty: 'Every turn', show: own },
      { key: 'reason', kind: 'text', label: 'Shown as', hint: 'The line under the resource. {amount} is replaced by the amount, e.g. “+1”.', placeholder: '{amount} per turn from bridge tolls', show: own },
      { key: 'newReason', kind: 'text', label: 'Shown as, instead of the game’s', hint: 'The line under the resource. {amount} is replaced by the amount, e.g. “+1”.', placeholder: 'Empty: keep the game’s', show: amounts },
    ] },
  ],
  defaults: () => ({ kind: 'line', gameLine: '', hideWhile: '', stat: '', amountFrom: 'fixed', amount: 1, amountVar: '', rule: '', reason: '', amountLine: '', newReason: '', expects: {} as Record<string, string> }),
  migrate: it => {
    if (it.amountFrom !== 'memory') it.amountFrom = 'fixed'; if (typeof it.amountVar !== 'string') it.amountVar = '';
    if (it.kind !== 'hide' && it.kind !== 'amount') it.kind = 'line'; if (typeof it.gameLine !== 'string') it.gameLine = ''; if (typeof it.hideWhile !== 'string') it.hideWhile = '';
    if (typeof it.amountLine !== 'string') it.amountLine = ''; if (typeof it.newReason !== 'string') it.newReason = '';
    if (!it.expects || typeof it.expects !== 'object' || Array.isArray(it.expects)) it.expects = {};
  },
  picked: (it, _key, pack) => { const e: Record<string, string> = {}; if (it.amountLine) noteRecord(e, pack, LINE, it.amountLine); it.expects = e; },
  memory: (it, mod) => hides(it) || it.amountFrom === 'memory' ? [] : [{ name: flagName(modSet(mod), 'Modifier', keyBody(mod, it.key)), type: 'Integer', value: String(Number(it.amount) || 0),
    description: `Made by the editor: the amount of the resource line “${it.title}”.` }],
  summary: (it, ix, mod) => hides(it) ? `hides ${it.gameLine || 'a game line'} while a rule holds`
    : amounts(it) ? `${it.amountLine || 'a game line'}: ${it.amountFrom === 'memory' ? `the value of ${it.amountVar || 'a memory item'}` : `${Number(it.amount) > 0 ? '+' : ''}${Number(it.amount) || 0}`} per turn`
    : `${it.amountFrom === 'memory' ? `${it.amountVar || 'a memory item'} of` : `${Number(it.amount) > 0 ? '+' : ''}${Number(it.amount) || 0}`} ${sources.stats(ix, mod).find(s => s.value === it.stat)?.label ?? 'of a resource'} per turn`,

  where: () => ({ where: 'The top bar: hover the stat to see its lines per turn', when: 'every turn while it holds' }),

  check(it, ctx) {
    if (hides(it)) {
      const name = String(it.gameLine ?? '').trim();
      if (!name) ctx.err('Pick the game’s line it hides.');
      else if (!ofStory(ctx.ix, 'HUDPeriodicStatModifierData', ctx.pack).some(e => e.name === name)) ctx.err(`“${name}” isn’t one of ${ctx.storyName}’s resource lines. Pick another.`);
      if (!String(it.hideWhile ?? '').trim()) ctx.err('It hides the line, but has no rule for when. Add the rule under “Hidden while”.');
      if (name && ctx.ix.format < 9) ctx.warn('Your game index is older than this editor, so it can’t tell the line’s own rule; a line with no rule of its own is not hidden. Run the game once with the newest runtime, then connect it again.');
      ctx.checkExpr('The “hidden while” rule', it.hideWhile, 'condition');
      return;
    }
    if (amounts(it)) {
      const name = String(it.amountLine ?? '').trim();
      if (!name) ctx.err('Pick the game’s line whose amount changes.');
      checkAmount(it, ctx);
      if (!name) return;
      if (!rxOf(ctx.pack)) { ctx.warn(`Connect the records index of ${ctx.storyName} (Set up, step 3) to check this change against your game.`); return; }
      if (!recOf(ctx.pack, LINE, name)) { ctx.err(`Your game has no resource line “${name}” in ${ctx.storyName}.`); return; }
      const moved = stale(it, ctx.pack, amountUsed(it));
      if (moved.length) ctx.err(`The game changed this line since you wrote your change (${moved.map(p => p === VAR ? 'its amount' : 'what it is shown as').join(', ')}), so the game will skip that part. Read it again; if your change still fits, click “It still fits”.`);
      return;
    }
    const stats = ofStory(ctx.ix, 'HUDStatData', ctx.pack);
    if (!it.stat) ctx.err('Pick the resource it changes.');
    else if (!stats.some(s => s.name === it.stat)) ctx.err(`“${it.stat}” isn’t a resource of ${ctx.storyName}. Pick another.`);
    checkAmount(it, ctx);
    if (!it.reason.trim()) ctx.warn('It has no “shown as” line, so the game’s top bar lists it without a reason.');
    ctx.checkExpr('The “while” rule', it.rule, 'condition');
  },

  compile(it, ctx) {
    if (hides(it)) {
      const name = String(it.gameLine ?? '').trim(), rule = String(it.hideWhile ?? '').trim();
      // A line with no rule of its own (index format 9 says so) gets the mod's alone: "() && !(…)" would not read.
      const own = ofStory(ctx.ix, 'HUDPeriodicStatModifierData', ctx.pack).find(e => e.name === name)?.rule;
      if (name && rule && own !== undefined && !own.trim()) ctx.add('HUDPeriodicStatModifierData', { NameInDatabase: name, $patch: true, $expect: { [COND]: fpText('') }, HUDPeriodicStatModifierProperties: { Condition: `!(${rule})` } });
      else if (name && rule) ctx.add('HUDPeriodicStatModifierData', { NameInDatabase: name, $patch: true, $prependText: { [COND]: '(' }, $appendText: { [COND]: `) && !(${rule})` } });
      return;
    }
    if (amounts(it)) {
      const name = String(it.amountLine ?? '').trim();
      if (!name) return;
      const ch: RecChange[] = [setChange(ctx, it, LINE, name, VAR, amountOf(it, ctx))];
      const r = String(it.newReason ?? '').trim();
      if (r) ch.push(setChange(ctx, it, LINE, name, DESC, r.includes('{amount}') ? r.replaceAll('{amount}', '{0}') : `{0} ${r}`));
      compileChanges(ctx, it.key, LINE, name, ch);
      return;
    }
    const reason = it.reason.trim() || `{amount} per turn from ${it.title}`;
    const shown = reason.includes('{amount}') ? reason.replaceAll('{amount}', '{0}') : `{0} ${reason}`;
    const stat = (ctx.ix.entities.HUDStatData ?? []).find(s => s.name === it.stat);
    // A line with no "while" rule counts every turn: the game counts a line only while its Condition holds, and an
    // empty one never does (every line of the game has one; a headless run showed an empty one left out).
    ctx.add('HUDPeriodicStatModifierData', ctx.entity(it.key, {
      HUDPeriodicStatModifierProperties: { Variable: amountOf(it, ctx), Condition: it.rule.trim() || 'true', Description: shown },
    }, `${stat?.path ?? `${ctx.prefix}/HUD Panel`}/Modifiers/${ctx.mod.name}`));
    if (stat) ctx.append('HUDStatData', stat.name, 'HUDStatProperties', 'Modifiers', [it.key]);
  },
};

/** The checks of the amount (a line of the mod's own, or a game line's new amount). */
function checkAmount(it: any, ctx: import('./schema.ts').Ctx) {
  if (it.amountFrom === 'memory') {
    const name = String(it.amountVar ?? '').trim();
    const v = name ? ctx.mod.variables.find(x => x.name === name) ?? ctx.ix.variables.find(x => x.name === name) : undefined;
    if (!name) ctx.err('Pick the number memory item its amount is read from.');
    else if (!v) ctx.err(`Its amount is read from “${name}”, which is neither in the game nor in your story memory.`);
    else if (v.type !== 'Integer') ctx.err(`Its amount is read from “${name}”, which is a ${v.type === 'Boolean' ? 'yes/no' : 'text'} item. Pick a number memory item.`);
    else ctx.checkExpr('The amount', `${name} == 0`, 'condition');   // another story's value
  } else if (it.amount === null || it.amount === '' || !Number.isInteger(Number(it.amount))) ctx.err('“Changes by” must be a whole number, like 2 or -1.');
  else if (Number(it.amount) === 0) ctx.warn(amounts(it) ? 'The line’s amount becomes 0, so it changes nothing.' : 'It changes the resource by 0, so it does nothing.');
}
/** The game line's fields an amount change replaces (whose fingerprints matter). */
function amountUsed(it: any): [string, string, string][] {
  return [VAR, ...(String(it.newReason ?? '').trim() ? [DESC] : [])].map(p => [LINE, it.amountLine, p]);
}
