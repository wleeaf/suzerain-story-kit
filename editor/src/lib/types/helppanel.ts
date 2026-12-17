// A help panel (the game's tutorial panels, TutorialPanelData and its TutorialPageData pages): a title and pages, each
// with a heading, a picture and a text, which the player turns through. A change opens it ("Open tutorial panel",
// SetupAndShowTutorialPanel). Rizia's war tutorial is one. A thin face over the records block's "$clone"
// (types/recordedit.ts through types/gamerec.ts): each record is a copy of one of the game's, so it is shaped as the
// game's are after any update; the game's panels are Rizia's, and the database holds them for every story.
import type { RecChange } from './recordedit.ts';
import { compileChanges } from './gamerec.ts';
import { templateOf } from './cabinet.ts';
import type { ContentType } from './schema.ts';

const PANEL = 'TutorialPanelData', PAGE = 'TutorialPageData';
/** The game's tutorial pictures are 2048×1024. */
export const HELP_FIT = { w: 2048, h: 1024, what: 'a help page' };
export const newHelpPage = () => ({ heading: '', picture: '', text: '' });

export const helppanel: ContentType = {
  id: 'helppanel', label: 'help panel', plural: 'Help panels', icon: '?', formNo: '4H', formName: 'Instructions to the reader',
  help: 'A help panel opens over the game with pages the player turns through, each a heading, a picture and a text, like the war tutorial of Rizia. A change opens it (“Open tutorial panel”): put that in a choice, a routine or a scene of yours.',
  title: { label: 'Title', hint: 'Across the top of the panel.', placeholder: 'e.g. How the harvest works', fresh: 'New help panel' },
  keyWord: 'Help',
  parts: [
    { title: 'Its pages', fields: [
      { key: 'pages', kind: 'list', label: 'Pages', hint: 'In order; the player turns them with the arrows.', addLabel: '+ Add a page', itemLabel: 'Page', make: newHelpPage,
        fields: [
          { key: 'heading', kind: 'text', label: 'Heading', hint: 'Above the page’s text.', placeholder: 'e.g. Sowing' },
          { key: 'picture', kind: 'image', fit: HELP_FIT, label: 'Picture', hint: 'Across the page, 2:1 like the game’s.', empty: 'None' },
          { key: 'text', kind: 'longtext', rows: 4, label: 'Text', hint: 'A blank line starts a new paragraph.', placeholder: 'e.g. Each spring, the provinces sow what the treasury can pay for.' },
        ] },
    ] },
  ],
  defaults: () => ({ pages: [newHelpPage()] }),
  migrate: it => { it.pages ??= []; },
  summary: (it, _ix, mod) => {
    const n = it.pages?.length ?? 0;
    const used = JSON.stringify(mod).includes(`SetupAndShowTutorialPanel(\\"${it.key}\\")`);
    return `${n} page${n === 1 ? '' : 's'}${used ? '' : ' · nothing opens it yet'}`;
  },

  where: () => ({ where: 'Over the map, as a tutorial panel', when: 'when a change of your mod opens it (“Open tutorial panel”)' }),

  check(it, ctx) {
    if (!it.title.trim()) ctx.err('It has no title.');
    if (!it.pages?.length) ctx.err('It has no pages. Add one.');
    (it.pages ?? []).forEach((p: any, i: number) => {
      if (!String(p.heading ?? '').trim() && !String(p.text ?? '').trim()) ctx.err(`Page ${i + 1} has neither a heading nor a text.`);
      if (!p.picture) ctx.warn(`Page ${i + 1} has no picture: the page shows an empty frame.`);
    });
    if (!templateOf(ctx.pack, PANEL) || !templateOf(ctx.pack, PAGE)) ctx.err('The editor has no tutorial panel of the game to copy. Connect the records index (Set up, step 3).');
    if (!ctx.opened.has(it.key))
      ctx.warn('Nothing opens it. Add the change “Open tutorial panel” with it to a choice, a routine or a scene of yours.');
  },

  compile(it, ctx) {
    const panel = templateOf(ctx.pack, PANEL), page = templateOf(ctx.pack, PAGE);
    if (!panel || !page || !it.pages?.length) return;
    const keys: string[] = [];
    it.pages.forEach((p: any, i: number) => {
      const k = `${it.key}_Page${i + 1}`;
      keys.push(k);
      const ch: RecChange[] = [
        { op: 'set', path: 'TutorialPageProperties.Title', value: String(p.heading ?? '').trim() },
        { op: 'set', path: 'TutorialPageProperties.ImagePath', value: p.picture ? ctx.image(p.picture, `The picture of page ${i + 1}`) : '' },
        { op: 'set', path: 'TutorialPageProperties.Description', value: String(p.text ?? '') },
      ];
      compileChanges(ctx, k, PAGE, page, ch, 'new');
    });
    compileChanges(ctx, it.key, PANEL, panel, [
      { op: 'set', path: 'TutorialPanelProperties.Title', value: it.title.trim() },
      { op: 'set', path: 'TutorialPanelProperties.Pages', value: keys },
    ], 'new');
  },
};

