// A game choice panel edit: changes to the options of a page of one of the game's own choice panels
// (PagedDecisionPanelData: Sordland's Term Budget and constitutions, Rizia's negotiations and Strategic Focus, every
// story's Prologue Choices). A page (MultipleChoicePageData, or CarouselChoicePageData for a carousel) lists its
// options by name; each option is a record of its own (MultipleChoiceOptionData, CarouselChoiceOptionData).
//   Change an option: "$patch" + "$expect" on the option's record (its title, description, rule, changes, bar and
//     counter moves), through the records block (types/recordedit.ts, via types/gamerec.ts).
//   Take one out: "$removeFrom" the page's list, by the option's name (the option's record stays, unused).
//   Add one: a new option record, a "$clone" of one of the page's own options (so it is shaped as the game's are), with
//     the new texts, rule and changes over it, and its name "$append"ed to the page's list: one row of the form, the two
//     records written together.
// A game update that changes what an edit changed makes the runtime skip that change and say so.
import { referencesTo, rxEntry, rxOf, rxRecord, valueAt } from '../records.ts';
import type { RecChange } from './recordedit.ts';
import { compileChanges, doChange, joinChanges, noteRecord, plainPath, recOf, recordsOf, ruleChange, setChange, stale } from './gamerec.ts';
import type { ContentType, Option } from './schema.ts';
import type { Item } from '../model.ts';

const PANEL = 'PagedDecisionPanelData';
const PAGE_FILES = ['MultipleChoicePageData', 'CarouselChoicePageData'];
const optFileOf = (pageFile: string) => pageFile === 'CarouselChoicePageData' ? 'CarouselChoiceOptionData' : 'MultipleChoiceOptionData';
const group = (file: string) => file.replace(/Data$/, 'Properties');

export interface PanelOptionChange { option: string; action: 'change' | 'remove'; title: string; description: string; newRule: string; alsoIf: string; orIf: string; newEffects: string; alsoDo: string; bar: number | null; counter: number | null }
export const newPanelOptionChange = (): PanelOptionChange => ({ option: '', action: 'change', title: '', description: '', newRule: '', alsoIf: '', orIf: '', newEffects: '', alsoDo: '', bar: null, counter: null });
export const newPanelAdded = () => ({ title: '', description: '', cond: '', effects: '', bar: 0, counter: 0 });
const changing = (o: any) => o.action !== 'remove';

/** The page's own file (a carousel or a multiple-choice page), from the records index. */
export function pageFileOf(pack: string, page: string): string {
  const rx = rxOf(pack);
  return PAGE_FILES.find(f => rxRecord(rx, f, page)) ?? '';
}
/** The page's options, by name. */
const pageOptions = (pack: string, pageFile: string, page: string): string[] =>
  (valueAt(recOf(pack, pageFile, page), `${group(pageFile)}.Options`) as string[] | undefined) ?? [];

const pagesOf = (pack: string, panel: string): Option[] =>
  ((valueAt(recOf(pack, PANEL, panel), `${group(PANEL)}.Pages`) as string[] | undefined) ?? []).map((p, i) => {
    const f = pageFileOf(pack, p), rec = recOf(pack, f, p);
    const title = String(valueAt(rec, `${group(f)}.Title`) ?? '').trim();
    return { value: p, label: `${i + 1}. ${title || p}`, detail: `${f === 'CarouselChoicePageData' ? 'Carousel page' : 'Page'} · ${p}` };
  });

/** Notes the fingerprints of the page and every option on it, and what compiling needs without the records index. */
function notePage(it: Item, pack: string) {
  const e: Record<string, string> = {};
  it.pageFile = it.page ? pageFileOf(pack, it.page) : '';
  if (it.page && it.pageFile) {
    noteRecord(e, pack, it.pageFile, it.page);
    const of = optFileOf(it.pageFile);
    const opts = pageOptions(pack, it.pageFile, it.page);
    for (const o of opts) noteRecord(e, pack, of, o);
    it.template = opts.find(o => recOf(pack, of, o)) ?? '';
  }
  it.expects = e;
}

const optWords = (f: string) => ({ Title: 'text', Description: 'description', Condition: 'rule', Instruction: 'changes', PanelBarIncrement: 'bar move', PanelCounterIncrement: 'counter move' } as Record<string, string>)[f] ?? f;

export const choicepaneledit: ContentType = {
  id: 'choicepaneledit', label: 'game choice panel edit', plural: 'Game choice panel edits', icon: 'Ꝗ', formNo: '5Q', formName: 'Amendment to a questionnaire',
  help: 'Change the options of a page of one of the game’s choice panels: the Term Budget, the constitutions and the Strategic Focus, the negotiations, the Prologue Choices. Change an option’s text, rule, changes or how it moves the bar; take an option out; or add new ones. (To reword a page or panel title, use a game text edit.) Your mod holds only your changes; if a game update changes what you changed, the game skips that change and the load report says so.',
  title: { label: 'Name of this change', hint: 'For you and the load report only.', placeholder: 'e.g. A fifth budget for the army', fresh: 'Changes to a game choice panel' },
  keyWord: 'PanelEdit',
  parts: [
    { title: 'The page', fields: [
      { key: 'panel', kind: 'recpick', files: [PANEL], source: recordsOf(PANEL), label: 'Choice panel of the game', hint: 'Search by title or internal name.', placeholder: 'Pick a choice panel' },
      { key: 'page', kind: 'recpick', files: PAGE_FILES, source: (_ix, mod, it) => pagesOf(mod.pack, it?.panel ?? ''), label: 'Page', hint: 'The page whose options you change, in the panel’s order.', placeholder: 'Pick a page', show: it => !!it.panel },
      { key: 'original', kind: 'recshow', label: 'As the game has it', hint: 'From your game. It is not copied into your mod.',
        at: it => it.page && it.pageFile ? { file: it.pageFile, name: it.page, paths: [`${group(it.pageFile)}.Title`, `${group(it.pageFile)}.Subtitle`, `${group(it.pageFile)}.MinimumChoiceCount`, `${group(it.pageFile)}.MaximumChoiceCount`] } : null },
    ] },
    { title: 'The game’s options', fields: [
      { key: 'options', kind: 'list', label: 'Change or take out an option', hint: 'One row per option of the page you change. The others stay as the game has them.', addLabel: '+ Change an option', itemLabel: 'Option', make: newPanelOptionChange,
        fields: [
          { key: 'option', kind: 'pick', label: 'Option of the page', hint: 'By its text, in the page’s order.', placeholder: 'Pick an option',
            source: (_ix, mod, _row, parent) => {
              const pf = parent?.pageFile ?? '', of = optFileOf(pf);
              return pageOptions(mod.pack, pf, parent?.page ?? '').map((o, i) => ({ value: o, label: `${i + 1}. ${String(valueAt(recOf(mod.pack, of, o), `${group(of)}.Title`) ?? '').trim() || o}`, detail: o }));
            } },
          { key: 'game', kind: 'recshow', label: 'As the game has it', hint: 'Its text, rule, changes and how it moves the bar and counter.', empty: 'Pick the option first.',
            at: (row, parent) => {
              if (!row.option || !parent?.pageFile) return null;
              const of = optFileOf(parent.pageFile), g = group(of);
              return { file: of, name: row.option, paths: ['Title', 'Description', 'Condition', 'Instruction', 'PanelBarIncrement', 'PanelCounterIncrement'].map(f => `${g}.${f}`) };
            } },
          { key: 'action', kind: 'select', options: [['change', 'Change it'], ['remove', 'Take it off the page']], label: 'What to do', hint: 'A taken-off option is no longer offered.' },
          { key: 'title', kind: 'text', label: 'New text', hint: 'What the player ticks or sees.', placeholder: 'Empty: keep the game’s', show: changing },
          { key: 'description', kind: 'longtext', rows: 2, label: 'New description', hint: 'Carousel pages only: shown under the option.', placeholder: 'Empty: keep the game’s', show: changing },
          { key: 'newRule', kind: 'rule', label: 'Only shown if, instead of the game’s rule', hint: 'Replaces the game’s rule of this option.', empty: 'Keep the game’s rule', show: changing },
          { key: 'alsoIf', kind: 'rule', label: 'Also only shown if', hint: 'Added to its rule: shown only while both hold.', empty: 'No extra rule', show: changing },
          { key: 'orIf', kind: 'rule', label: 'Also shown if', hint: 'Shown while its own rule holds or this one does. (An option with no rule is always shown.)', empty: 'No other rule', show: changing },
          { key: 'newEffects', kind: 'changes', label: 'When chosen, instead of the game’s changes', hint: 'Replaces what the option does when the panel is finished with it chosen.', empty: 'Keep the game’s changes', show: changing },
          { key: 'alsoDo', kind: 'changes', label: 'Also when chosen', hint: 'Runs after the option’s own changes. It may hold an “if”.', empty: 'Nothing more', show: changing },
          { key: 'bar', kind: 'number', blank: true, min: -100, max: 100, label: 'Moves the bar by', hint: 'Plus or minus, shown at once while the player chooses. Empty: keep the game’s.', placeholder: 'Keep', show: changing },
          { key: 'counter', kind: 'number', blank: true, min: -100, max: 100, label: 'Moves the counter by', hint: 'Plus or minus. Empty: keep the game’s.', placeholder: 'Keep', show: changing },
        ] },
      { key: 'added', kind: 'list', label: 'New options', hint: 'Added after the page’s options, shaped like the page’s first option.', addLabel: '+ Add an option', itemLabel: 'New option', make: newPanelAdded,
        fields: [
          { key: 'title', kind: 'text', label: 'Text of the option', hint: 'What the player ticks or sees.', placeholder: 'e.g. A larger army budget' },
          { key: 'description', kind: 'longtext', rows: 2, label: 'Description', hint: 'Carousel pages only: shown under the option.', placeholder: 'Optional' },
          { key: 'cond', kind: 'rule', label: 'Only shown if', hint: 'Hidden while this rule is false.', empty: 'Always shown' },
          { key: 'effects', kind: 'changes', label: 'When chosen', hint: 'What changes once the player finishes the panel with this option chosen.', empty: 'Nothing changes' },
          { key: 'bar', kind: 'number', min: -100, max: 100, label: 'Moves the bar by', hint: 'Plus or minus; 0 leaves the bar alone.' },
          { key: 'counter', kind: 'number', min: -100, max: 100, label: 'Moves the counter by', hint: 'Plus or minus; 0 leaves the counter alone.' },
        ] },
    ] },
  ],
  defaults: () => ({ panel: '', page: '', pageFile: '', template: '', expects: {} as Record<string, string>, options: [] as PanelOptionChange[], added: [] as ReturnType<typeof newPanelAdded>[] }),
  migrate: it => { if (!it.expects || typeof it.expects !== 'object' || Array.isArray(it.expects)) it.expects = {}; },
  picked: (it, key, pack) => {
    // Another panel: its page is picked again (unless the page is on it too).
    if (key === 'panel' && it.page && !pagesOf(pack, it.panel).some(p => p.value === it.page)) { it.page = ''; it.options = []; }
    notePage(it, pack);
  },
  summary: it => !it.page ? 'no page picked' : [it.page,
    it.options.filter((o: PanelOptionChange) => o.action === 'remove').length ? `${it.options.filter((o: PanelOptionChange) => o.action === 'remove').length} taken off` : '',
    it.options.filter((o: PanelOptionChange) => o.action !== 'remove').length ? `${it.options.filter((o: PanelOptionChange) => o.action !== 'remove').length} changed` : '',
    it.added.length ? `${it.added.length} added` : ''].filter(Boolean).join(' · '),

  check(it, ctx) {
    if (!it.panel) { ctx.err('Pick the choice panel of the game to change.'); return; }
    if (!it.page) { ctx.err('Pick the page whose options you change.'); return; }
    const rows = it.options as PanelOptionChange[];
    const seen = new Set<string>();
    rows.forEach((o, i) => {
      const n = `Option row ${String.fromCharCode(65 + (i % 26))}`;
      if (!o.option) { ctx.err(`${n} doesn’t say which of the page’s options it changes. Pick one.`); return; }
      if (seen.has(o.option)) ctx.err(`${n} changes “${o.option}” again. Put the changes in one row.`);
      seen.add(o.option);
      if (o.action === 'remove') return;
      if (![o.title, o.description, o.newRule, o.alsoIf, o.orIf, o.newEffects, o.alsoDo].some(x => String(x ?? '').trim()) && o.bar == null && o.counter == null)
        ctx.warn(`${n} changes nothing yet. Write a new text, a rule, changes or a move, or remove the row.`);
      for (const [k, kind, what] of [['newRule', 'condition', 'new rule'], ['alsoIf', 'condition', '“also only shown if” rule'], ['orIf', 'condition', '“also shown if” rule'], ['newEffects', 'instruction', 'new changes'], ['alsoDo', 'instruction', '“also when chosen” changes']] as const)
        ctx.checkExpr(`The ${what} of “${o.option}”`, String(o[k] ?? ''), kind);
      for (const k of ['bar', 'counter'] as const) if (o[k] != null && !Number.isInteger(Number(o[k]))) ctx.err(`The ${k} move of “${o.option}” must be a whole number.`);
    });
    (it.added as any[]).forEach((o, i) => {
      const n = o.title?.trim() ? `“${o.title.trim()}”` : `New option ${String.fromCharCode(65 + (i % 26))}`;
      if (!o.title?.trim()) ctx.err(`New option ${String.fromCharCode(65 + (i % 26))} has no text.`);
      ctx.checkExpr(`The rule of new option ${n}`, o.cond, 'condition');
      ctx.checkExpr(`The changes of new option ${n}`, o.effects, 'instruction');
      for (const k of ['bar', 'counter'] as const) if (!Number.isInteger(Number(o[k] ?? 0))) ctx.err(`The ${k} move of new option ${n} must be a whole number.`);
    });
    const rx = rxOf(ctx.pack);
    if (!rx) { ctx.warn(`Connect the records index of ${ctx.storyName} (Set up, step 3) to check this change against your game.`); return; }
    if (!recOf(ctx.pack, PANEL, it.panel)) { ctx.err(`Your game has no choice panel “${it.panel}” in ${ctx.storyName}.`); return; }
    const pf = pageFileOf(ctx.pack, it.page);
    if (!pf) { ctx.err(`Your game has no page “${it.page}” in ${ctx.storyName}.`); return; }
    if (!pagesOf(ctx.pack, it.panel).some(p => p.value === it.page)) ctx.err(`The page “${it.page}” isn’t on the panel “${it.panel}” any more. Pick the page again.`);
    const g = group(pf), of = optFileOf(pf), opts = pageOptions(ctx.pack, pf, it.page);
    for (const o of rows) if (o.option && !opts.includes(o.option)) ctx.err(`The page has no option “${o.option}” (any more). Pick again.`);
    // Shared pages and options: a change shows everywhere they are used.
    // (a panel names its pages in a plain list of names)
    const panels = (rxEntry(rx, PANEL)?.records ?? []).filter(r => r.NameInDatabase !== it.panel && ((valueAt(r, `${group(PANEL)}.Pages`) as string[] | undefined) ?? []).includes(it.page)).map(r => ({ name: String(r.NameInDatabase) }));
    if (panels.length && (rows.some(o => o.action === 'remove') || (it.added as any[]).length))
      ctx.warn(`The page is also on ${panels.map(p => `“${p.name}”`).join(', ')}: options taken off or added show there too.`);
    for (const o of rows.filter(r => r.action !== 'remove' && r.option)) {
      const pages = referencesTo(rx, of, o.option).filter(r => r.name !== it.page);
      if (pages.length) ctx.warn(`“${o.option}” is also on ${pages.map(p => `“${p.name}”`).join(', ')}: your changes to it show there too.`);
    }
    if (pf === 'MultipleChoicePageData') {
      const left = opts.length - rows.filter(o => o.action === 'remove' && opts.includes(o.option)).length + (it.added as any[]).length;
      const min = Number(valueAt(recOf(ctx.pack, pf, it.page), `${g}.MinimumChoiceCount`) ?? 0);
      if (left < Math.max(1, min)) ctx.err(`The page would have ${left} option${left === 1 ? '' : 's'}, but the player must tick at least ${Math.max(1, min)}. Keep more, or add some.`);
      if ((it.added as any[]).some(o => String(o.description ?? '').trim()) || rows.some(o => o.action !== 'remove' && String(o.description ?? '').trim()))
        ctx.warn('Only carousel pages show an option’s description; this page shows only the text.');
    } else if (opts.length - rows.filter(o => o.action === 'remove').length + (it.added as any[]).length < 1) ctx.err('Every option of the page is taken off, and none is added. Keep one, or add one.');
    if ((it.added as any[]).length && !it.template && !opts.length) ctx.err('The page has no option to copy for the new ones.');
    const moved = stale(it, ctx.pack, usedPaths(it));
    if (moved.length) ctx.err(`The game changed this page since you wrote your change (${moved.map(p => p.includes('Options') ? 'its options' : plainPath(p)).join(', ')}), so the game will skip that part. Read it again; if your change still fits, click “It still fits”.`);
  },

  compile(it, ctx) {
    if (!it.panel || !it.page) return;
    const pf = it.pageFile || pageFileOf(ctx.pack, it.page);
    if (!pf) { ctx.err('Connect the records index (Set up, step 3) so the editor knows the page.'); return; }
    const of = optFileOf(pf), og = group(of);
    (it.options as PanelOptionChange[]).forEach((o, i) => {
      if (!o.option || o.action === 'remove') return;
      const ch: RecChange[] = [];
      const set = (f: string, v: unknown) => ch.push(setChange(ctx, it, of, o.option, `${og}.${f}`, v));
      if (o.title.trim()) set('Title', o.title.trim());
      if (o.description.trim() && of === 'CarouselChoiceOptionData') set('Description', o.description);
      const instead = String(o.newRule ?? '').trim(), also = String(o.alsoIf ?? '').trim(), either = String(o.orIf ?? '').trim();
      if (instead) set('Condition', `${also ? '(' : ''}${either ? `(${instead}) || (${either})` : instead}${also ? `) && (${also})` : ''}`);
      else {
        if (either) ch.push(ruleChange(ctx, it, of, o.option, `${og}.Condition`, either, 'or'));
        if (also) ch.push(ruleChange(ctx, it, of, o.option, `${og}.Condition`, also, 'and'));
      }
      const effects = String(o.newEffects ?? '').trim(), more = String(o.alsoDo ?? '').trim();
      if (effects) set('Instruction', more ? joinChanges(effects, more) : effects);
      else if (more) ch.push(doChange(ctx, it, of, o.option, `${og}.Instruction`, more));
      if (o.bar != null && String(o.bar) !== '') set('PanelBarIncrement', Number(o.bar) || 0);
      if (o.counter != null && String(o.counter) !== '') set('PanelCounterIncrement', Number(o.counter) || 0);
      compileChanges(ctx, `${it.key}_Option${i + 1}`, of, o.option, ch);
    });
    // New options: each a copy of one of the page's options, with its own fields; then added to the page's list.
    const names: string[] = [];
    (it.added as any[]).filter(o => o.title?.trim()).forEach((o, i) => {
      const tmpl = it.template || pageOptions(ctx.pack, pf, it.page)[0];
      if (!tmpl) { ctx.err('The editor can’t tell which option to copy. Connect the records index (Set up, step 3) and pick the page again.'); return; }
      const key = `${it.key}_New${i + 1}`;
      ctx.claim(key);
      const ch: RecChange[] = [
        { op: 'set', path: `${og}.Title`, value: o.title.trim() },
        { op: 'set', path: `${og}.Condition`, value: String(o.cond ?? '').trim() },
        { op: 'set', path: `${og}.Instruction`, value: String(o.effects ?? '').trim() },
        { op: 'set', path: `${og}.PanelBarIncrement`, value: Number(o.bar) || 0 },
        { op: 'set', path: `${og}.PanelCounterIncrement`, value: Number(o.counter) || 0 },
      ];
      if (of === 'CarouselChoiceOptionData') ch.push({ op: 'set', path: `${og}.Description`, value: String(o.description ?? '') });
      compileChanges(ctx, key, of, tmpl, ch, 'new');
      names.push(key);
    });
    const page: RecChange[] = [];
    for (const o of it.options as PanelOptionChange[]) if (o.option && o.action === 'remove') page.push({ op: 'remove', path: `${group(pf)}.Options`, value: o.option, label: o.option });
    if (names.length) page.push({ op: 'append', path: `${group(pf)}.Options`, values: names });
    compileChanges(ctx, it.key, pf, it.page, page);
  },
};

/** What an edit changes (whose fingerprints matter): the page's list when options are taken off, each changed field. */
function usedPaths(it: any): [string, string, string][] {
  const out: [string, string, string][] = [];
  if (!it.pageFile) return out;
  const of = optFileOf(it.pageFile), og = group(of);
  for (const o of (it.options ?? []) as PanelOptionChange[]) {
    if (!o.option || o.action === 'remove') continue;
    if (o.title?.trim()) out.push([of, o.option, `${og}.Title`]);
    if (o.description?.trim()) out.push([of, o.option, `${og}.Description`]);
    if (o.newRule?.trim() || o.orIf?.trim()) out.push([of, o.option, `${og}.Condition`]);
    if (o.newEffects?.trim()) out.push([of, o.option, `${og}.Instruction`]);
    if (o.bar != null) out.push([of, o.option, `${og}.PanelBarIncrement`]);
    if (o.counter != null) out.push([of, o.option, `${og}.PanelCounterIncrement`]);
  }
  return out;
}
