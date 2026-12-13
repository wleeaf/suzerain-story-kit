// A choice panel (the game's PagedDecisionPanelData): a panel of pages the player goes through, ticking options on each
// (MultipleChoicePageData with MultipleChoiceOptionData) or turning a carousel of pictures (CarouselChoicePageData with
// CarouselChoiceOptionData). Each option has a rule and changes, and can move a bar and a counter shown on the panel.
// It opens from a change ("Open choice panel", ShowPagedDecisionsPanel).
import { keyBody, modSet } from '../model.ts';
import type { ContentType, Ctx } from './schema.ts';

export const PAGE_KINDS: [string, string][] = [['many', 'Tick any number of options'], ['one', 'Pick exactly one option'], ['carousel', 'Turn through options, one shown at a time']];
export const newPanelOption = () => ({ title: '', description: '', cond: '', effects: '', bar: 0, counter: 0 });
export const newPage = () => ({ kind: 'one', title: '', subtitle: '', min: 0, max: null as number | null, picture: '', options: [newPanelOption(), newPanelOption()] });

const optionFields = [
  { key: 'title', kind: 'text', label: 'Text of the option', hint: 'What the player ticks or sees.', placeholder: 'e.g. Build it of stone' },
  { key: 'description', kind: 'longtext', rows: 2, label: 'Description', hint: 'Shown under the option on a carousel page (other pages show only the text).', placeholder: 'Optional' },
  { key: 'cond', kind: 'rule', label: 'Only shown if', hint: 'Hidden while this rule is false.', empty: 'Always shown' },
  { key: 'effects', kind: 'changes', label: 'When chosen', hint: 'What changes once the player finishes the panel with this option chosen.', empty: 'Nothing changes' },
  { key: 'bar', kind: 'number', min: -100, max: 100, label: 'Moves the bar by', hint: 'Plus or minus; shown at once while the player chooses. 0 leaves the bar alone.' },
  { key: 'counter', kind: 'number', min: -100, max: 100, label: 'Moves the counter by', hint: 'Plus or minus. 0 leaves the counter alone.' },
] as const;

export const choicepanel: ContentType = {
  id: 'choicepanel', label: 'choice panel', plural: 'Choice panels', icon: 'P', formNo: '4Q', formName: 'Questionnaire',
  help: 'A choice panel is a form the player fills in: a peace treaty, a budget, a list of promises. It has one or more pages; on each page the player ticks options or picks one. A bar and a counter can show how the choices add up. A change opens it (“Open choice panel”), for example from a conversation or a decision.',
  title: { label: 'Title of the panel', hint: 'Shown at the top of every page.', placeholder: 'e.g. Terms of the Havas Treaty', fresh: 'New choice panel' },
  keyWord: 'Panel',
  parts: [
    { title: 'The panel', fields: [
      { key: 'description', kind: 'longtext', rows: 3, label: 'Description', hint: 'Under the title: what the player is deciding.', placeholder: 'e.g. Choose what Rizia offers in the treaty.' },
    ] },
    { title: 'Pages', fields: [
      { key: 'pages', kind: 'list', label: 'Pages', hint: 'The player goes through them in order.', addLabel: '+ Add a page', itemLabel: 'Page', make: newPage, min: 1,
        fields: [
          { key: 'kind', kind: 'select', options: PAGE_KINDS, label: 'Kind of page', hint: '“Pick exactly one” shows round buttons; “tick any number” shows boxes.' },
          { key: 'title', kind: 'text', label: 'Title of the page', hint: 'Shown above its options.', placeholder: 'e.g. Borders' },
          { key: 'subtitle', kind: 'text', label: 'Question', hint: 'One line under the title (not on carousel pages).', placeholder: 'e.g. Where should the new border run?' },
          { key: 'min', kind: 'number', min: 0, max: 20, label: 'At least', hint: 'How many options the player must tick before going on.', show: (p: any) => p.kind === 'many' },
          { key: 'max', kind: 'number', min: 1, max: 20, blank: true, label: 'At most', hint: 'Leave it empty for no limit.', show: (p: any) => p.kind === 'many' },
          { key: 'picture', kind: 'image', fit: { w: 1280, h: 720, what: 'the carousel picture' }, label: 'Picture', hint: 'Shown across the panel above the options of a carousel page. A wide picture leaves room for the options.', show: (p: any) => p.kind === 'carousel' },
          { key: 'options', kind: 'list', label: 'Options', hint: 'An option with a rule only shows while its rule is true.', addLabel: '+ Add an option', itemLabel: 'Option', make: newPanelOption, min: 1, fields: optionFields as any },
        ] },
    ] },
    { title: 'Bar and counter', fields: [
      { key: 'barText', kind: 'text', label: 'Name of the bar', hint: 'A bar under the title shows how the choices add up. Leave it empty for no bar.', placeholder: 'e.g. Goodwill of Pales' },
      { key: 'barVar', kind: 'memory', varType: 'Integer', label: 'The bar shows', hint: 'A number memory item. The options move it while the player chooses.',
        make: (mod, it) => ({ name: `${modSet(mod)}.${keyBody(mod, it.key)}_Bar`, description: `The bar of the choice panel “${it.title}”.` }) },
      { key: 'barMin', kind: 'number', min: -100, max: 100, label: 'Bar from', hint: 'The value at the left end of the bar.' },
      { key: 'barMax', kind: 'number', min: -100, max: 100, label: 'Bar to', hint: 'The value at the right end.' },
      { key: 'counterText', kind: 'text', label: 'Name of the counter', hint: 'A number shown beside the title, e.g. points left. Leave it empty for no counter.', placeholder: 'e.g. Concessions' },
      { key: 'counterVar', kind: 'memory', varType: 'Integer', label: 'The counter shows', hint: 'A number memory item.',
        make: (mod, it) => ({ name: `${modSet(mod)}.${keyBody(mod, it.key)}_Counter`, description: `The counter of the choice panel “${it.title}”.` }) },
    ] },
    { title: 'When the player finishes', fields: [
      { key: 'next', kind: 'pick', source: (ix, mod) => [
          ...mod.items.filter(i => i.type === 'choicepanel').map(i => ({ value: i.key, label: i.title || i.key, detail: 'Your choice panel' })),
          ...(ix?.entities.PagedDecisionPanelData ?? []).map(e => ({ value: e.name, label: e.name, detail: 'A panel of the game' })),
        ], label: 'Then open', hint: 'Another choice panel, right after this one closes. Leave it empty for none. (The game runs only the options’ own changes when a panel closes; to change more, put it on the options.)', placeholder: 'Optional' },
      { key: 'then', kind: 'pick', source: (_ix, mod) => mod.conversations.map(c => ({ value: c.key, label: c.title || c.key, detail: 'Your conversation' })), label: 'Then play', hint: 'One of your conversations, right after the panel closes. Leave it empty to go back to the map.', placeholder: 'Optional' },
      { key: 'mustChange', kind: 'yesno', label: 'Must choose something', hint: 'Yes: the player can’t finish without changing at least one choice.' },
    ] },
  ],
  defaults: () => ({ description: '', pages: [newPage()], barText: '', barVar: '', barMin: -10, barMax: 10, counterText: '', counterVar: '', next: '', then: '', mustChange: false }),
  summary: it => `${it.pages.length} page${it.pages.length === 1 ? '' : 's'} · ${it.pages.reduce((n: number, p: any) => n + p.options.length, 0)} options`,

  check(it, ctx) {
    if (it.pages.length === 0) ctx.err('It has no pages. Add at least one.');
    it.pages.forEach((p: any, i: number) => {
      const page = `Page ${String.fromCharCode(65 + (i % 26))}`;
      if (!PAGE_KINDS.some(([v]) => v === p.kind)) ctx.err(`${page} is of a kind the game doesn’t know. Pick one from the list.`);
      if (!p.title.trim()) ctx.warn(`${page} has no title.`);
      if (p.options.length === 0) ctx.err(`${page} has no options. Add at least one.`);
      if (p.kind === 'many' && p.max != null && Number(p.max) < Number(p.min)) ctx.err(`${page} asks for at least ${p.min} options but allows at most ${p.max}.`);
      if (p.kind === 'many' && Number(p.min) > p.options.length) ctx.err(`${page} asks for at least ${p.min} options but has only ${p.options.length}.`);
      if (p.kind !== 'many' && p.options.length && p.options.every((o: any) => o.cond.trim())) ctx.warn(`Every option of ${page} has a rule. When none is true, the player can’t go on.`);
      p.options.forEach((o: any, j: number) => {
        const opt = `${page}, option ${String.fromCharCode(65 + (j % 26))}`;
        if (!o.title.trim()) ctx.err(`${opt} has no text.`);
        ctx.checkExpr(`The rule of ${opt}`, o.cond, 'condition');
        ctx.checkExpr(`The change of ${opt}`, o.effects, 'instruction');
        if (Number(o.bar) && !it.barText.trim()) ctx.warn(`${opt} moves the bar, but the panel has no bar. Name the bar under “Bar and counter”.`);
        if (Number(o.counter) && !it.counterText.trim()) ctx.warn(`${opt} moves the counter, but the panel has no counter. Name it under “Bar and counter”.`);
      });
    });
    const numberItem = (name: string, what: string) => {
      const v = ctx.mod.variables.find(x => x.name === name) ?? ctx.ix.variables.find(x => x.name === name);
      if (!v) ctx.err(`The ${what} shows “${name}”, which is neither in the game nor in your story memory.`);
      else if (v.type !== 'Integer' && v.type !== 'Float') ctx.err(`The ${what} shows “${name}”, which isn’t a number.`);
    };
    if (it.barText.trim()) {
      if (!it.barVar) ctx.err('The bar needs a number memory item to show. Pick one under “Bar and counter”, or click “Make a new one”.');
      else numberItem(it.barVar, 'bar');
      if (Number(it.barMax) <= Number(it.barMin)) ctx.err('The bar’s right end must be more than its left end.');
    }
    if (it.counterText.trim()) {
      if (!it.counterVar) ctx.err('The counter needs a number memory item to show. Pick one under “Bar and counter”, or click “Make a new one”.');
      else numberItem(it.counterVar, 'counter');
    }
    if (it.next === it.key) ctx.err('It opens itself again when it closes. Pick another panel under “Then open”.');
    else if (it.next && !ctx.mod.items.some(i => i.type === 'choicepanel' && i.key === it.next) && !(ctx.ix.entities.PagedDecisionPanelData ?? []).some(e => e.name === it.next))
      ctx.err(`It opens “${it.next}” afterwards, which is neither a panel of the game nor one of yours. Pick again.`);
    if (it.then && !ctx.mod.conversations.some(c => c.key === it.then)) ctx.err(`It plays “${it.then}” afterwards, which isn’t one of your conversations. Pick again.`);
    if (!ctx.opened.has(it.key)) ctx.warn('No change in your mod opens it, so it never appears. Use “Open choice panel” in a change (in a conversation or a decision option).');
  },

  compile(it, ctx) {
    const pageKeys = it.pages.map((p: any, i: number) => compilePage(ctx, it, p, `${it.key}_Page${i + 1}`));
    ctx.add('PagedDecisionPanelData', ctx.entity(it.key, {
      PagedDecisionPanelProperties: {
        Pages: pageKeys, Title: it.title, Description: it.description,
        PanelBarMax: Number(it.barMax) || 0, PanelBarMin: Number(it.barMin) || 0, PanelBarText: it.barText.trim() ? it.barText : '',
        PanelBarVariable: it.barText.trim() ? it.barVar : '', PanelCounterText: it.counterText.trim() ? it.counterText : '',
        ConversationOnFinish: it.then || '', PanelCounterVariable: it.counterText.trim() ? it.counterVar : '',
        PreventFinishOnNoChange: !!it.mustChange, PagedDecisionPanelOnFinish: it.next || '',
      },
    }, `${ctx.prefix}/Paged Decisions Panel/${ctx.mod.name}`));
  },
};

function compilePage(ctx: Ctx, it: any, p: any, key: string): string {
  ctx.claim(key);
  const path = `${ctx.prefix}/Paged Decisions Panel/${ctx.mod.name}/${it.key}`;
  const carousel = p.kind === 'carousel';
  const optKeys = p.options.map((o: any, j: number) => {
    const ok = `${key}_Option${j + 1}`;
    ctx.claim(ok);
    const common = { Title: o.title, Condition: o.cond.trim(), Instruction: o.effects.trim(), PanelBarIncrement: Number(o.bar) || 0, PanelCounterIncrement: Number(o.counter) || 0 };
    ctx.add(carousel ? 'CarouselChoiceOptionData' : 'MultipleChoiceOptionData', ctx.entity(ok, carousel
      ? { CarouselChoiceOptionProperties: { Title: o.title, Condition: common.Condition, Description: o.description, Instruction: common.Instruction, PanelBarIncrement: common.PanelBarIncrement, PanelCounterIncrement: common.PanelCounterIncrement } }
      : { MultipleChoiceOptionProperties: common }, path));
    return ok;
  });
  if (carousel)
    ctx.add('CarouselChoicePageData', ctx.entity(key, { CarouselChoicePageProperties: { Title: p.title, Options: optKeys, ImagePath: ctx.image(p.picture, `The picture of page “${p.title}”`) } }, path));
  else {
    const one = p.kind === 'one';
    const max = one ? 1 : p.max == null || p.max === '' ? -1 : Number(p.max);
    ctx.add('MultipleChoicePageData', ctx.entity(key, {
      MultipleChoicePageProperties: { Title: p.title, Options: optKeys, Subtitle: p.subtitle, MaximumChoiceCount: max, MinimumChoiceCount: one ? 1 : Number(p.min) || 0 },
    }, path));
  }
  return key;
}
