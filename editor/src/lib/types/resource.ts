// A resource line: "every turn, <stat> changes by <amount> while <rule>". The game's per-turn income and upkeep:
// a HUDPeriodicStatModifierData whose amount is a number memory item, added to the stat's Modifiers with "$patch" +
// "$append". At the end of each turn the game adds every active modifier's amount to the stat.
import { keyBody, modSet } from '../model.ts';
import { flagName, ofStory, sources, type ContentType } from './schema.ts';

export const resource: ContentType = {
  id: 'resource', label: 'resource line', plural: 'Resource lines', icon: '±', formNo: '4L', formName: 'Standing order',
  help: 'A resource line changes a resource, like Budget or Authority, at the end of every turn while its rule is true. It is listed under the resource on the top bar.',
  title: { label: 'Name, for you', hint: 'Only shown in this editor.', placeholder: 'e.g. Bridge tolls', fresh: 'New resource line' },
  keyWord: 'Modifier',
  parts: [
    { title: 'Every turn', fields: [
      { key: 'stat', kind: 'pick', source: sources.stats, label: 'Resource', hint: 'The resource on the top bar it changes.', placeholder: 'Pick a resource, e.g. Budget' },
      { key: 'amount', kind: 'number', label: 'Changes by', hint: 'Each turn. A negative number takes away (upkeep).', placeholder: 'e.g. 1 or -2' },
      { key: 'rule', kind: 'rule', label: 'While', hint: 'Only turns where this rule is true count. Usually: a memory item your decree or decision sets.', empty: 'Every turn' },
      { key: 'reason', kind: 'text', label: 'Shown as', hint: 'The line under the resource. {amount} is replaced by the amount, e.g. “+1”.', placeholder: '{amount} per turn from bridge tolls' },
    ] },
  ],
  defaults: () => ({ stat: '', amount: 1, rule: '', reason: '' }),
  memory: (it, mod) => [{ name: flagName(modSet(mod), 'Modifier', keyBody(mod, it.key)), type: 'Integer', value: String(Number(it.amount) || 0),
    description: `Made by the editor: the amount of the resource line “${it.title}”.` }],
  summary: (it, ix, mod) => `${Number(it.amount) > 0 ? '+' : ''}${Number(it.amount) || 0} ${sources.stats(ix, mod).find(s => s.value === it.stat)?.label ?? 'of a resource'} per turn`,

  check(it, ctx) {
    const stats = ofStory(ctx.ix, 'HUDStatData', ctx.pack);
    if (!it.stat) ctx.err('Pick the resource it changes.');
    else if (!stats.some(s => s.name === it.stat)) ctx.err(`“${it.stat}” isn’t a resource of ${ctx.storyName}. Pick another.`);
    if (it.amount === null || it.amount === '' || !Number.isInteger(Number(it.amount))) ctx.err('“Changes by” must be a whole number, like 2 or -1.');
    else if (Number(it.amount) === 0) ctx.warn('It changes the resource by 0, so it does nothing.');
    if (!it.reason.trim()) ctx.warn('It has no “shown as” line, so the top bar lists it without a reason.');
    ctx.checkExpr('The “while” rule', it.rule, 'condition');
  },

  compile(it, ctx) {
    const reason = it.reason.trim() || `{amount} per turn from ${it.title}`;
    const shown = reason.includes('{amount}') ? reason.replaceAll('{amount}', '{0}') : `{0} ${reason}`;
    const stat = (ctx.ix.entities.HUDStatData ?? []).find(s => s.name === it.stat);
    ctx.add('HUDPeriodicStatModifierData', ctx.entity(it.key, {
      HUDPeriodicStatModifierProperties: { Variable: flagName(ctx.set, 'Modifier', keyBody(ctx.mod, it.key)), Condition: it.rule.trim(), Description: shown },
    }, `${stat?.path ?? `${ctx.prefix}/HUD Panel`}/Modifiers/${ctx.mod.name}`));
    if (stat) ctx.append('HUDStatData', stat.name, 'HUDStatProperties', 'Modifiers', [it.key]);
  },
};
