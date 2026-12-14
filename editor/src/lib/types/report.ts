// A report or letter (the game's ReportData): shown in the turn's reports at a place on the map. Shown by a change
// elsewhere (EnableReport) or, like a news article, by a rule (a one-time ConditionalInstructionData).
import { keyBody, modSet } from '../model.ts';
import { REPORT_KINDS, flagName, sources, type ContentType, madeOfParts } from './schema.ts';

export const SHOW: [string, string][] = [['change', 'By a change elsewhere (“Show report”)'], ['rule', 'By itself, when a rule becomes true']];

export const report: ContentType = {
  id: 'report', label: 'report', plural: 'Reports', icon: 'R', formNo: '4P', formName: 'Report or letter',
  help: 'A report tells the player what happened somewhere: it is listed with the turn’s reports and pinned to a place on the map. A letter is the same, written to the player.',
  title: { label: 'Title of the report', hint: 'Shown at the top of the report.', placeholder: 'e.g. Bridge Works Begin in Havas', fresh: 'New report' },
  keyWord: 'Report',
  parts: [
    { title: 'The report', fields: [
      { key: 'text', kind: 'longtext', rows: 6, label: 'Text', hint: 'The report itself. A blank line starts a new paragraph.', placeholder: 'What happened' },
      { key: 'kind', kind: 'select', options: REPORT_KINDS, label: 'Kind', hint: 'A letter is shown as a letter to the player.' },
      { key: 'token', kind: 'pick', source: sources.places, label: 'Place on the map', hint: 'Where it is pinned on the map.', placeholder: 'Pick a place, e.g. Havas' },
    ] },
    { title: 'When it is shown', fields: [
      { key: 'show', kind: 'select', options: SHOW, label: 'Shown', hint: 'It is listed with the reports of the turn it is shown in.' },
      { key: 'rule', kind: 'rule', label: 'Show when', hint: 'Checked at the start of every step; shown once, the first time it is true.', empty: 'Pick a rule', show: it => it.show === 'rule' },
    ] },
  ],
  defaults: () => ({ text: '', kind: 'Default', token: '', show: 'change', rule: '' }),
  memory: (it, mod) => [{ name: flagName(modSet(mod), 'Report', keyBody(mod, it.key)), type: 'Boolean', value: 'False', description: `Made by the editor: the report “${it.title}” is shown.` }],
  summary: it => `${it.kind === 'Letter' ? 'Letter' : 'Report'} · ${it.show === 'rule' ? 'shown by a rule' : 'shown by a change'}`,

  check(it, ctx) {
    if (!it.text.trim() && !madeOfParts(it, 'text')) ctx.warn('The report has no text.');
    if (!REPORT_KINDS.some(([v]) => v === it.kind)) ctx.err(`“${it.kind}” isn’t a kind of report the game knows. Pick one from the list.`);
    if (!it.token) ctx.warn('It has no place on the map. Pick one under “The report”.');
    else if (!sources.places(ctx.ix, ctx.mod).some(p => p.value === it.token)) ctx.err(`“${it.token}” isn’t a place on ${ctx.storyName}’s map. Pick another.`);
    if (it.show === 'rule') {
      if (!it.rule.trim()) ctx.err('It is shown by a rule, but has none. Add the rule under “When it is shown”.');
      ctx.checkExpr('The “show when” rule', it.rule, 'condition');
    } else if (!ctx.opened.has(it.key)) ctx.warn('No change in your mod shows it, so it never appears. Use “Show report” in a change, or show it by a rule.');
  },

  compile(it, ctx) {
    const flag = flagName(ctx.set, 'Report', keyBody(ctx.mod, it.key));
    ctx.add('ReportData', ctx.entity(it.key, {
      TagsProperties: { Tags: '' },
      ReportProperties: {
        Title: it.title, IsDone: false, TurnNo: -1, TypeString: it.kind, Description: it.text,
        IsEnabledVariable: flag, IsNotificationActive: false,
      },
      AssignedTokenProperties: { AssignedToken: it.token },
    }, `${ctx.prefix}/Reports/${ctx.mod.name}`));
    if (it.show === 'rule' && it.rule.trim()) ctx.autoRun(`${it.key}_Show`, it.rule.trim(), `EnableReport("${it.key}");`, flag);
  },
};
