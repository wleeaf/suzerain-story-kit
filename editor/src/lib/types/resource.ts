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
import { keyBody, modSet } from '../model.ts';
import { fpText } from '../fingerprint.ts';
import { flagName, ofStory, sources, type ContentType, type Source } from './schema.ts';

export const AMOUNT_FROM: [string, string][] = [['fixed', 'A fixed number'], ['memory', 'The value of a number memory item']];
export const LINE_KINDS: [string, string][] = [['line', 'A line of this mod'], ['hide', 'One of the game’s lines, hidden while a rule holds']];
const COND = 'HUDPeriodicStatModifierProperties.Condition';
/** The story's own resource lines. */
const gameLines: Source = (ix, mod) => ofStory(ix, 'HUDPeriodicStatModifierData', mod.pack)
  .map(e => ({ value: e.name, label: e.name.replace(/^[A-Za-z]+_([A-Za-z]+)_Modifier_/, '$1: ').replace(/([a-z0-9])([A-Z])/g, '$1 $2'), detail: e.path }));
const hides = (it: any) => it.kind === 'hide';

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
      { key: 'gameRule', kind: 'preview', label: 'The game’s own rule for it', hint: 'From your game index. Your rule is added to it, never copied.', show: hides, empty: 'Pick a line (or connect a game index from a newer runtime to see its rule).',
        rows: (it, ix, mod) => { const e = ix ? ofStory(ix, 'HUDPeriodicStatModifierData', mod.pack).find(x => x.name === it.gameLine) : undefined; return e?.rule === undefined ? [] : [{ text: e.rule.trim() || 'None: the game always counts it.' }]; } },
      { key: 'hideWhile', kind: 'rule', label: 'Hidden while', hint: 'While this rule is true the game’s line is not shown and doesn’t count. Otherwise it follows its own rule.', empty: 'Pick a rule', show: hides },
      { key: 'stat', kind: 'pick', source: sources.stats, label: 'Resource', hint: 'The resource on the game’s top bar it changes.', placeholder: 'Pick a resource, e.g. Budget', show: it => !hides(it) },
      { key: 'amountFrom', kind: 'select', options: AMOUNT_FROM, label: 'Amount', hint: 'A fixed number, or the value of a number memory item that facts or changes keep up to date.', show: it => !hides(it) },
      { key: 'amount', kind: 'number', label: 'Changes by', hint: 'Each turn. A negative number takes away (upkeep).', placeholder: 'e.g. 1 or -2', show: it => !hides(it) && it.amountFrom !== 'memory' },
      { key: 'amountVar', kind: 'memory', varType: 'Integer', label: 'Changes by the value of', hint: 'A number memory item: each turn the resource changes by its value then (negative takes away).', show: it => !hides(it) && it.amountFrom === 'memory',
        make: (mod, it) => ({ name: `${modSet(mod)}.Amount_${keyBody(mod, it.key)}`, description: `The amount of the resource line “${it.title}”, kept up to date by the mod.` }) },
      { key: 'rule', kind: 'rule', label: 'While', hint: 'Only turns where this rule is true count. Usually: a memory item your decree or decision sets.', empty: 'Every turn', show: it => !hides(it) },
      { key: 'reason', kind: 'text', label: 'Shown as', hint: 'The line under the resource. {amount} is replaced by the amount, e.g. “+1”.', placeholder: '{amount} per turn from bridge tolls', show: it => !hides(it) },
    ] },
  ],
  defaults: () => ({ kind: 'line', gameLine: '', hideWhile: '', stat: '', amountFrom: 'fixed', amount: 1, amountVar: '', rule: '', reason: '' }),
  migrate: it => {
    if (it.amountFrom !== 'memory') it.amountFrom = 'fixed'; if (typeof it.amountVar !== 'string') it.amountVar = '';
    if (it.kind !== 'hide') it.kind = 'line'; if (typeof it.gameLine !== 'string') it.gameLine = ''; if (typeof it.hideWhile !== 'string') it.hideWhile = '';
  },
  memory: (it, mod) => hides(it) || it.amountFrom === 'memory' ? [] : [{ name: flagName(modSet(mod), 'Modifier', keyBody(mod, it.key)), type: 'Integer', value: String(Number(it.amount) || 0),
    description: `Made by the editor: the amount of the resource line “${it.title}”.` }],
  summary: (it, ix, mod) => hides(it) ? `hides ${it.gameLine || 'a game line'} while a rule holds`
    : `${it.amountFrom === 'memory' ? `${it.amountVar || 'a memory item'} of` : `${Number(it.amount) > 0 ? '+' : ''}${Number(it.amount) || 0}`} ${sources.stats(ix, mod).find(s => s.value === it.stat)?.label ?? 'of a resource'} per turn`,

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
    const stats = ofStory(ctx.ix, 'HUDStatData', ctx.pack);
    if (!it.stat) ctx.err('Pick the resource it changes.');
    else if (!stats.some(s => s.name === it.stat)) ctx.err(`“${it.stat}” isn’t a resource of ${ctx.storyName}. Pick another.`);
    if (it.amountFrom === 'memory') {
      const name = String(it.amountVar ?? '').trim();
      const v = name ? ctx.mod.variables.find(x => x.name === name) ?? ctx.ix.variables.find(x => x.name === name) : undefined;
      if (!name) ctx.err('Pick the number memory item its amount is read from.');
      else if (!v) ctx.err(`Its amount is read from “${name}”, which is neither in the game nor in your story memory.`);
      else if (v.type !== 'Integer') ctx.err(`Its amount is read from “${name}”, which is a ${v.type === 'Boolean' ? 'yes/no' : 'text'} item. Pick a number memory item.`);
      else ctx.checkExpr('The amount', `${name} == 0`, 'condition');   // another story's value
    } else if (it.amount === null || it.amount === '' || !Number.isInteger(Number(it.amount))) ctx.err('“Changes by” must be a whole number, like 2 or -1.');
    else if (Number(it.amount) === 0) ctx.warn('It changes the resource by 0, so it does nothing.');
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
    const reason = it.reason.trim() || `{amount} per turn from ${it.title}`;
    const shown = reason.includes('{amount}') ? reason.replaceAll('{amount}', '{0}') : `{0} ${reason}`;
    const stat = (ctx.ix.entities.HUDStatData ?? []).find(s => s.name === it.stat);
    ctx.add('HUDPeriodicStatModifierData', ctx.entity(it.key, {
      HUDPeriodicStatModifierProperties: { Variable: amountOf(it, ctx), Condition: it.rule.trim(), Description: shown },
    }, `${stat?.path ?? `${ctx.prefix}/HUD Panel`}/Modifiers/${ctx.mod.name}`));
    if (stat) ctx.append('HUDStatData', stat.name, 'HUDStatProperties', 'Modifiers', [it.key]);
  },
};
