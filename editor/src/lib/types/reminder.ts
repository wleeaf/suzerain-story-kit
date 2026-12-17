// A reminder panel of the mod (the game's ReminderPanelData, like Sordland's "Current Proposal" of the constitutional
// reform): a pinned page that sums up where something stands, while its rule holds. Each row (a ReminderPanelSegmentData)
// has a heading and a text, shown while its own rule holds, so the page follows the player's choices.
import { type ContentType } from './schema.ts';

export const reminder: ContentType = {
  id: 'reminder', label: 'reminder panel', plural: 'Reminder panels', icon: '☰', formNo: '4R', formName: 'Standing memorandum',
  help: 'A reminder panel is a page pinned to the side of the screen that sums up where something stands, like Sordland’s “Current Proposal” during the constitutional reform: a treaty’s terms, a strike’s demands. It is there while its rule holds; each row shows while its own rule holds, so the page follows the player’s choices.',
  title: { label: 'Title', hint: 'At the top of the panel and on its button.', placeholder: 'e.g. The Dockers’ Demands', fresh: 'New reminder panel' },
  keyWord: 'Reminder',
  parts: [
    { title: 'The page', fields: [
      { key: 'subtitle', kind: 'text', label: 'Second line', hint: 'Under the title.', placeholder: 'e.g. Terms on the table' },
      { key: 'header', kind: 'text', label: 'Heading', hint: 'A line over the rows, like the name of a document.', placeholder: 'e.g. Memorandum of the Porte Drazon Dockworkers' },
      { key: 'footer', kind: 'image', label: 'Picture at the foot', hint: 'A signature or a seal, dark on a clear background. Optional.', empty: 'None' },
      { key: 'rule', kind: 'rule', label: 'There while', hint: 'Its button is on the side of the screen while this rule holds.', empty: 'Pick a rule' },
    ] },
    { title: 'Its rows', fields: [
      { key: 'rows', kind: 'list', label: 'Rows', hint: 'Each row is a heading and a text, shown while its rule holds.', addLabel: 'Add a row', itemLabel: 'Row', min: 1,
        make: () => ({ title: '', text: '', rule: '' }), fields: [
          { key: 'title', kind: 'text', label: 'Heading', hint: '', placeholder: 'e.g. Wages' },
          { key: 'text', kind: 'longtext', rows: 3, label: 'Text', hint: '', placeholder: 'e.g. A rise of a tenth, paid from the first of the month.' },
          { key: 'rule', kind: 'rule', label: 'Shown while', hint: 'Empty: always.', empty: 'Always' },
        ] },
    ] },
  ],
  defaults: () => ({ subtitle: '', header: '', footer: '', rule: '', rows: [{ title: '', text: '', rule: '' }] }),
  summary: it => `${(it.rows ?? []).length} row${(it.rows ?? []).length === 1 ? '' : 's'}`,
  check(it, ctx) {
    if (!it.rule.trim()) ctx.err('It has no rule for when it is there. Add one under “The page”.');
    ctx.checkExpr('The rule of the panel', it.rule, 'condition');
    if (!(it.rows ?? []).length) ctx.err('It has no rows.');
    (it.rows ?? []).forEach((r: any, i: number) => {
      if (!r.text.trim() && !r.title.trim()) ctx.warn(`Row ${i + 1} is empty.`);
      ctx.checkExpr(`The rule of row ${i + 1}`, r.rule, 'condition');
    });
  },
  compile(it, ctx) {
    ctx.use('panels');
    const path = `${ctx.prefix}/Reminder Panel/${ctx.mod.name}`;
    const rows = (it.rows ?? []).map((r: any, i: number) => {
      const name = `${it.key}_Row${i + 1}`;
      ctx.claim(name);
      ctx.add('ReminderPanelSegmentData', ctx.entity(name, { ReminderPanelSegmentProperties: {
        Title: r.title, SegmentConditions: [{ Text: r.text, Condition: r.rule.trim() || 'true' }], IsNotificationActive: false } }, path));
      return name;
    });
    ctx.add('ReminderPanelData', ctx.entity(it.key, { ReminderPanelProperties: {
      Title: it.title, Segments: rows, Subtitle: it.subtitle, HeaderText: it.header, PanelCondition: it.rule.trim(),
      FooterImagePath: it.footer ? ctx.image(it.footer, 'The picture at the foot') : '' } }, path));
  },
};
