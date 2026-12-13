// A situation or a policy: a card in the overview panel, shown while a yes/no memory item is true (the game's
// SituationData or PolicyData). It has no effect of its own; the memory item and the changes that set it do.
import { keyBody, modSet } from '../model.ts';
import { OVERVIEW_CATEGORIES, SEVERITIES, type ContentType } from './schema.ts';

export const situation: ContentType = {
  id: 'situation', label: 'situation or policy', plural: 'Situations and policies', icon: 'S', formNo: '4S', formName: 'Situation or policy',
  help: 'A card in the overview panel. It shows while a yes/no memory item is true; your changes set that item to show or hide it.',
  title: { label: 'Title', hint: 'Shown on the card.', placeholder: 'e.g. Havas Bridge Under Construction', fresh: 'New situation' },
  keyWord: 'Situation',
  parts: [
    { title: 'The card', fields: [
      { key: 'kind', kind: 'select', options: [['situation', 'A situation: something going on'], ['policy', 'A policy: a standing decision of the government']], label: 'Kind', hint: 'Situations have a severity; policies don’t.' },
      { key: 'description', kind: 'longtext', rows: 4, label: 'Description', hint: 'What it means for the country, in a few sentences.', placeholder: 'What is going on' },
      { key: 'category', kind: 'select', options: OVERVIEW_CATEGORIES, label: 'Overview category', hint: 'The tab of the overview panel it is listed under.' },
      { key: 'severity', kind: 'select', options: SEVERITIES, label: 'Severity', hint: 'How serious the situation is.', show: it => it.kind !== 'policy' },
    ] },
    { title: 'When it shows', fields: [
      { key: 'shownWhile', kind: 'memory', varType: 'Boolean', label: 'Shown while', hint: 'The card shows while this yes/no memory item is yes. Set it in a change to show the card.',
        make: (mod, it) => ({ name: `${modSet(mod)}.${it.kind === 'policy' ? 'Policy' : 'Situation'}_${keyBody(mod, it.key)}`, description: `Shows the ${it.kind === 'policy' ? 'policy' : 'situation'} “${it.title}”.` }) },
    ] },
  ],
  defaults: () => ({ kind: 'situation', description: '', category: 'Economy', severity: 'Medium', shownWhile: '' }),
  summary: it => `${it.kind === 'policy' ? 'Policy' : `Situation · ${it.severity}`} · ${it.category}`,

  check(it, ctx) {
    if (!it.description.trim()) ctx.warn('It has no description.');
    if (!OVERVIEW_CATEGORIES.some(([v]) => v === it.category)) ctx.err(`“${it.category}” isn’t an overview category the game knows. Pick one from the list.`);
    if (it.kind !== 'policy' && !SEVERITIES.some(([v]) => v === it.severity)) ctx.err(`“${it.severity}” isn’t a severity the game knows. Pick one from the list.`);
    const name = it.shownWhile.trim();
    if (!name) { ctx.err('Choose the memory item that shows it, under “When it shows”.'); return; }
    const v = ctx.mod.variables.find(x => x.name === name) ?? ctx.ix.variables.find(x => x.name === name);
    if (!v) ctx.err(`It is shown while “${name}”, which is neither in the game nor in your story memory.`);
    else if (v.type !== 'Boolean') ctx.err(`It is shown while “${name}”, which is a ${v.type === 'Integer' ? 'number' : 'text'}. Pick a yes/no memory item.`);
    else ctx.checkExpr('The “shown while” memory item', `${name} == true`, 'condition');   // another story's value
  },

  compile(it, ctx) {
    const policy = it.kind === 'policy';
    const props: any = { Title: it.title, Description: it.description, IsEnabledVariable: it.shownWhile.trim(), IsNotificationActive: false };
    if (!policy) props.SituationSeverityString = it.severity;
    ctx.add(policy ? 'PolicyData' : 'SituationData', ctx.entity(it.key, {
      TagsProperties: { Tags: '' },
      [policy ? 'PolicyProperties' : 'SituationProperties']: props,
      OverviewCategoryProperties: { OverviewCategoryString: it.category },
    }, `${ctx.prefix}/${policy ? 'Policies' : 'Situations'}/${ctx.mod.name}`));
  },
};
