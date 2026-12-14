// Rows among the game's own: lines put into one of the story's summary segments, or titles into its compass title.
// The summary page shows, for each segment, the first line whose rule holds (SummaryPanel.GetSummaryText); the
// compass page shows the first title whose rule holds. So a mod's line put first in a segment takes the place of the
// game's line while its rule holds (3.1's Zille War told the war in the Zille segment that way), and a title put
// among the game's takes its place in that order. The rows go in with the runtime's "$insert" (at a position of the
// game's list, skipping rows already there), so the game's rows are never copied and other mods' rows add up.
// New lines of their own on the summary page are an ending's summary lines.
import { ofStory, readable, type ContentType, type Source } from './schema.ts';

export const ROW_TARGETS: Record<string, { group: string; list: string; what: string }> = {
  SummarySegmentData: { group: 'SummarySegmentProperties', list: 'SegmentConditions', what: 'summary segment' },
  CompassTitleData: { group: 'CompassTitleProperties', list: 'TitleConditions', what: 'compass title' },
};
const fileOf = (ref: string) => ref.slice(0, ref.indexOf('/'));
const nameOf = (ref: string) => ref.slice(ref.indexOf('/') + 1);
const targets: Source = (ix, mod) => Object.keys(ROW_TARGETS).flatMap(file => ofStory(ix, file, mod.pack).map(e => {
  const first = e.lines?.[0]?.t?.replace(/\s+/g, ' ').trim();
  return { value: `${file}/${e.name}`, label: file === 'CompassTitleData' ? 'The ruler’s title (compass page)' : readable(e.name).replace(/^\w+ Summary Segment/, 'Summary segment'),
    detail: `${e.lines ? `${e.lines.length} row${e.lines.length === 1 ? '' : 's'}` : ROW_TARGETS[file].what}${first ? ` · “${first.slice(0, 60)}${first.length > 60 ? '…' : ''}”` : ''}` };
}));
export const newRow = () => ({ text: '', rule: '' });

export const rowsedit: ContentType = {
  id: 'rowsedit', label: 'summary or title rows', plural: 'Summary and title rows', icon: '≡', formNo: '5S', formName: 'Insertion in the closing record',
  help: 'Put lines of your own into one of the story’s summary segments, or titles into the ruler’s title on the compass page. The game shows the first row whose rule holds, so a row put first takes the place of the game’s rows while its rule holds; the game’s rows are kept for every other game.',
  title: { label: 'Name of this change', hint: 'For you and the load report only.', placeholder: 'e.g. The war in the Zille segment', fresh: 'Summary rows' },
  keyWord: 'Rows',
  parts: [
    { title: 'Where they go', fields: [
      { key: 'target', kind: 'pick', source: targets, label: 'Segment or title', hint: 'One of the story’s summary segments, or the ruler’s title.', placeholder: 'Pick a summary segment or the title' },
      { key: 'gameRows', kind: 'preview', label: 'Its rows in the game', hint: 'In the game’s order; the first whose rule holds is shown. From your game index, not copied into your mod.',
        empty: 'Pick a segment or title. (Its rows are listed once the game index is from a runtime with index format 9: start the game once more.)',
        rows: (it, ix, mod) => {
          const file = fileOf(String(it.target ?? ''));
          const e = ROW_TARGETS[file] && ix ? ofStory(ix, file, mod.pack).find(x => x.name === nameOf(it.target)) : undefined;
          const at = it.at === 'after' ? Math.max(0, Number(it.after) || 0) : 0;
          const lines = (e?.lines ?? []).map(l => ({ text: `${l.t.replace(/\s+/g, ' ').trim()}   [${l.c.trim() || 'always'}]` }));
          if (!e?.lines) return [];
          lines.splice(Math.min(at, lines.length), 0, { text: `▸ your ${it.rows?.length ?? 0} row${it.rows?.length === 1 ? '' : 's'} here`, on: true } as any);
          return lines;
        } },
      { key: 'at', kind: 'select', options: [['first', 'Before all of the game’s rows'], ['after', 'After some of the game’s rows']], label: 'Put them', hint: 'Before all: your row is shown whenever its rule holds. After some: the game’s rows before it come first.' },
      { key: 'after', kind: 'number', min: 0, label: 'After how many of the game’s rows', hint: 'e.g. 3: after the game’s first three titles.', show: it => it.at === 'after' },
    ] },
    { title: 'Your rows', fields: [
      { key: 'rows', kind: 'list', label: 'Rows', hint: 'In order: the first whose rule holds is shown. A text can show memory values ({Set.Name}).', addLabel: '+ Add a row', itemLabel: 'Row', make: newRow,
        fields: [
          { key: 'text', kind: 'longtext', rows: 2, label: 'Text', hint: 'The line (or the title, such as “the Restorer”).', placeholder: 'e.g. 12,000 carts crossed the Havas bridge every year.' },
          { key: 'rule', kind: 'rule', label: 'Shown if', hint: 'While this rule holds the row is shown in place of the ones after it.', empty: 'Pick a rule' },
        ] },
    ] },
  ],
  defaults: () => ({ target: '', at: 'first', after: 0, rows: [newRow()] }),
  summary: it => `${it.rows?.length ?? 0} row${it.rows?.length === 1 ? '' : 's'} ${it.at === 'after' ? `after ${Number(it.after) || 0} of` : 'before'} ${it.target ? nameOf(it.target) : 'nothing picked'}`,

  check(it, ctx) {
    const file = fileOf(String(it.target ?? ''));
    if (!it.target) { ctx.err('Pick the summary segment or the title your rows go into.'); return; }
    if (!ROW_TARGETS[file]) { ctx.err(`“${it.target}” isn’t a summary segment or a compass title.`); return; }
    const e = ofStory(ctx.ix, file, ctx.pack).find(x => x.name === nameOf(it.target));
    if (!e) ctx.err(`${ctx.storyName} has no ${ROW_TARGETS[file].what} “${nameOf(it.target)}”. Pick another.`);
    else if (it.at === 'after' && e.lines && Number(it.after) > e.lines.length) ctx.warn(`The game has only ${e.lines.length} rows there, so your rows go last.`);
    if (it.at === 'after' && (!Number.isInteger(Number(it.after)) || Number(it.after) < 0)) ctx.err('“After how many” must be a whole number, 0 or more.');
    if (!it.rows?.length) ctx.warn('It has no rows, so it changes nothing.');
    (it.rows ?? []).forEach((r: any, i: number) => {
      if (!String(r.text ?? '').trim()) ctx.err(`Row ${i + 1} has no text.`);
      if (!String(r.rule ?? '').trim()) ctx.warn(`Row ${i + 1} has no rule, so it is always shown and the game’s rows after it never are.`);
      ctx.checkExpr(`The rule of row ${i + 1}`, r.rule, 'condition');
    });
  },

  compile(it, ctx) {
    const file = fileOf(String(it.target ?? ''));
    const t = ROW_TARGETS[file];
    if (!t || !it.rows?.length) return;
    const rows = it.rows.filter((r: any) => String(r.text ?? '').trim()).map((r: any) => ({ Text: r.text, Condition: String(r.rule ?? '').trim() || 'true' }));
    if (!rows.length) return;
    ctx.add(file, { NameInDatabase: nameOf(it.target), $patch: true, [t.group]: { $insert: { [t.list]: { at: it.at === 'after' ? Math.max(0, Number(it.after) || 0) : 0, values: rows } } } });
  },
};
