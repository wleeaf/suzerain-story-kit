// A graph panel of the mod (the game's GraphPanelData, like Sordland's Economic Stability and The Neutral Lens's TV
// Ratings): a number memory item drawn over time, one point a turn, with an optional danger line. Its button is on the
// right of the screen while its rule holds (PanelCondition).
import { keyBody, modSet } from '../model.ts';
import { flagName, type ContentType } from './schema.ts';
import { hudstat } from './hudstat.ts';

export const GRAPH_SHOWN: [string, string][] = [['always', 'Always'], ['rule', 'While a rule holds']];

/** The memory items a graph makes: its history (the game adds a value a turn) and its danger line. */
export function graphVars(it: any, mod: any) {
  const body = keyBody(mod, it.key), set = modSet(mod);
  return { history: flagName(set, 'Graph', `${body}_History`), danger: flagName(set, 'Graph', `${body}_Danger`) };
}

export const graph: ContentType = {
  id: 'graph', label: 'graph', plural: 'Graphs', icon: '⌇', formNo: '4P', formName: 'Chart of record',
  help: 'A graph follows a number memory item over the turns, like Sordland’s Economic Stability. The game adds a point at every turn. A red danger line can mark the level the player should stay above. Its button is on the right of the screen, always or while a rule holds.',
  title: { label: 'Title', hint: 'At the top of the graph panel.', placeholder: 'e.g. Union Strength', fresh: 'New graph' },
  keyWord: 'Graph',
  parts: [
    { title: 'What it draws', fields: [
      { key: 'value', kind: 'memory', varType: 'Integer', label: 'The number', hint: 'The memory item it follows: one point a turn.',
        make: (mod, it) => ({ name: `${modSet(mod)}.${keyBody(mod, it.key)}`, description: `The number the graph “${it.title}” follows.` }) },
      { key: 'subtitle', kind: 'longtext', rows: 2, label: 'Text', hint: 'Under the title: what the graph shows.', placeholder: 'e.g. How strong the dockers’ union is, turn by turn.' },
      { key: 'axis', kind: 'text', label: 'Side label', hint: 'The name of the upright axis.', placeholder: 'e.g. Strength' },
      { key: 'danger', kind: 'number', blank: true, label: 'Danger line', hint: 'A red line at this level. Empty: none.' },
      { key: 'everyTurn', kind: 'yesno', label: 'A point every turn', hint: 'Also when the number didn’t change (otherwise only turns where it changed add a point).' },
    ] },
    { title: 'Its button', fields: [
      { key: 'shown', kind: 'select', options: GRAPH_SHOWN, label: 'Shown', hint: 'Its button on the right of the screen.' },
      { key: 'rule', kind: 'rule', label: 'While', hint: 'The button is there while this rule holds.', empty: 'Pick a rule', show: it => it.shown === 'rule' },
    ] },
  ],
  defaults: () => ({ value: '', subtitle: '', axis: '', danger: null, everyTurn: true, shown: 'always', rule: '' }),
  memory: (it, mod) => {
    const v = graphVars(it, mod);
    // The history starts with the number's starting value (the game's own graphs start with a few values).
    // (the number is a story memory item, or one a top-bar stat of the mod makes)
    const made = mod.items.filter(i => i.type === 'hudstat').flatMap(i => hudstat.memory!(i, mod));
    const start = [...mod.variables, ...made].find(x => x.name === it.value)?.value ?? '0';
    const out: { name: string; type: 'String' | 'Integer'; value: string; description: string }[] = [{ name: v.history, type: 'String', value: `${start},${start}`, description: `Made by the editor: the values the graph “${it.title}” has drawn (the game keeps it).` }];
    if (it.danger !== null && it.danger !== '' && Number.isFinite(Number(it.danger))) out.push({ name: v.danger, type: 'Integer', value: String(Math.round(Number(it.danger))), description: `Made by the editor: the danger line of the graph “${it.title}”.` });
    return out;
  },
  summary: it => `${it.value || 'no number'}${it.shown === 'rule' ? ' · while a rule holds' : ''}`,
  check(it, ctx) {
    const name = String(it.value ?? '').trim();
    if (!name) ctx.err('Pick the number memory item it draws.');
    else if (ctx.memType(name) === undefined) ctx.err(`It draws “${name}”, which is neither in the game nor in your story memory.`);
    else if (ctx.memType(name) !== 'Integer') ctx.err(`It draws “${name}”, which isn’t a number memory item.`);
    if (it.shown === 'rule') { if (!it.rule.trim()) ctx.err('It is shown while a rule holds, but has none.'); ctx.checkExpr('The rule of its button', it.rule, 'condition'); }
  },
  compile(it, ctx) {
    ctx.use('panels');
    const v = graphVars(it, ctx.mod);
    const danger = it.danger !== null && it.danger !== '' && Number.isFinite(Number(it.danger));
    ctx.add('GraphPanelData', ctx.entity(it.key, { GraphPanelProperties: {
      Title: it.title, Subtitle: it.subtitle, YAxisTitle: it.axis, MainVariable: String(it.value).trim(),
      PanelCondition: it.shown === 'rule' ? it.rule.trim() : '', RecordUnchangedValues: !!it.everyTurn,
      HistoricalDataVariable: v.history, DangerThresholdVariable: danger ? v.danger : '' } }, `${ctx.prefix}/Graph Panel/${ctx.mod.name}`));
  },
};
