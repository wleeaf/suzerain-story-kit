// A story's panels: which of the game's panels the mod's story has (StoryPackDetails' FeatureFlagProperties: the news
// panel, the codex, the journal, the overview, the government panel, relations with other countries, country
// details). The Neutral Lens ships with most of them off; a mod can turn one on (and give it something to show: a
// newspaper and its articles for the news panel) or turn one off. A thin face over the records block
// (types/gamerec.ts): each switch changed is a "$patch" of the story's details with "$expect" (the fingerprint of the
// game's value), so a game update that changes it makes the runtime skip that change and say so.
import { rxEntry, rxOf } from '../records.ts';
import type { RecChange } from './recordedit.ts';
import { compileChanges, recOf, setChange } from './gamerec.ts';
import type { ContentType, Ctx } from './schema.ts';

const FILE = 'StoryPackDetails', P = 'FeatureFlagProperties';
/** The switches, in the order the game's HUD shows the panels, with what they are called in plain words. */
export const FLAGS: [flag: string, label: string, hint: string][] = [
  ['NewsPanel', 'Newspapers', 'The news panel, with the story’s newspapers and their articles.'],
  ['JournalPanel', 'Journal', 'The player’s journal of decisions.'],
  ['CodexPanel', 'Codex', 'The encyclopaedia of people, places and terms.'],
  ['OverviewPanel', 'Overview', 'The state of the nation: situations and policies by category.'],
  ['ConnectionsPanel', 'Government panel', 'The people and posts of the government.'],
  ['CountryRelations', 'Relations with other countries', 'Each country’s relation shown on the world map.'],
  ['CountryDetailsPanel', 'Country details', 'The panel about the country: its people, religions and economy.'],
];
const SWITCH: [string, string][] = [['keep', 'As the game has it'], ['on', 'On'], ['off', 'Off']];
/** The story's details record ("StoryPack_Stories_NeutralLens" → "StoryPackDetails_Stories_NeutralLens"). */
export const detailsOf = (pack: string) => `StoryPackDetails_${pack.replace(/^StoryPack_/, '')}`;
/** What each switch needs to show anything: a record file of the story, or of the mod. */
const NEEDS: Record<string, { files: string[]; types: string[]; what: string }> = {
  NewsPanel: { files: ['NewsCategoryData'], types: ['newspaper'], what: 'no newspaper: add one (Press › Newspapers) with articles' },
  ConnectionsPanel: { files: ['ConnectionsPanelData'], types: [], what: 'no government panel of its own' },
  CountryDetailsPanel: { files: ['CountryDetailsPanelData'], types: [], what: 'no country details of its own' },
  OverviewPanel: { files: ['PolicyData', 'SituationData'], types: ['situation'], what: 'no situations or policies to show' },
};

export const storyflags: ContentType = {
  id: 'storyflags', label: 'story panels', plural: 'Story panels', icon: '⚑', formNo: '5F', formName: 'Amendment to the story’s particulars',
  help: 'Which of the game’s panels your story has: newspapers, the journal, the codex, the overview, the government panel, relations with other countries and country details. The Neutral Lens has most of them off; turn one on (and give it something to show) or turn one off. One per mod.',
  title: { label: 'Name of this change', hint: 'For you and the load report only.', placeholder: 'e.g. Newspapers in The Neutral Lens', fresh: 'The story’s panels' },
  keyWord: 'StoryPanels',
  parts: [
    { title: 'The story’s panels', fields: [
      { key: 'now', kind: 'preview', label: 'As the game has them', hint: 'From your game’s records index.', empty: 'Connect the records index (Set up, step 3) to see them.',
        rows: (_it, _ix, mod) => { const f = recOf(mod.pack, FILE, detailsOf(mod.pack))?.[P]; return f ? FLAGS.map(([k, l]) => ({ text: `${l}: ${f[k] ? 'on' : 'off'}`, on: !!f[k] })) : []; } },
      ...FLAGS.map(([k, label, hint]) => ({ key: k, kind: 'select' as const, options: SWITCH, label, hint })),
    ] },
  ],
  defaults: () => Object.fromEntries(FLAGS.map(([k]) => [k, 'keep'])),
  migrate: it => { for (const [k] of FLAGS) if (!SWITCH.some(([v]) => v === it[k])) it[k] = 'keep'; },
  summary: it => FLAGS.filter(([k]) => it[k] !== 'keep').map(([k, l]) => `${l} ${it[k]}`).join(' · ') || 'nothing changed',

  where: () => ({ where: 'The panel buttons on the right of the map', when: 'from the start of a new game' }),

  check(it, ctx) {
    const changed = FLAGS.filter(([k]) => it[k] === 'on' || it[k] === 'off');
    if (!changed.length) ctx.warn('It changes nothing yet. Turn a panel on or off.');
    if (ctx.mod.items.filter(i => i.type === 'storyflags').length > 1 && ctx.mod.items.find(i => i.type === 'storyflags') !== it)
      ctx.err('Your mod has more than one “story panels”. Keep one.');
    const rx = rxOf(ctx.pack);
    if (!rx) { if (changed.length) ctx.warn(`Connect the records index of ${ctx.storyName} (Set up, step 3) to check this change against your game.`); return; }
    const now = recOf(ctx.pack, FILE, detailsOf(ctx.pack))?.[P];
    if (!now) { ctx.err(`Your game has no details of ${ctx.storyName} (${detailsOf(ctx.pack)}).`); return; }
    for (const [k, l] of changed) {
      if ((it[k] === 'on') === !!now[k]) ctx.warn(`${l} is already ${it[k]} in ${ctx.storyName}.`);
      const need = NEEDS[k];
      if (it[k] === 'on' && need && !has(ctx, need.files, need.types)) ctx.warn(`${l} is turned on, but ${ctx.storyName} has ${need.what}, so it shows nothing.`);
    }
  },

  compile(it, ctx) {
    const name = detailsOf(ctx.pack);
    const ch: RecChange[] = [];
    for (const [k] of FLAGS) if (it[k] === 'on' || it[k] === 'off') ch.push(setChange(ctx, it, FILE, name, `${P}.${k}`, it[k] === 'on'));
    compileChanges(ctx, it.key, FILE, name, ch);
  },
};

/** Whether the story has records of the files (not WIP), or the mod has items of the types. */
function has(ctx: Ctx, files: string[], types: string[]): boolean {
  const rx = rxOf(ctx.pack);
  return files.some(f => (rxEntry(rx, f)?.records ?? []).some(r => !r.IsWIP && (!r.StoryPacks?.length || r.StoryPacks.includes(ctx.pack))))
    || ctx.mod.items.some(i => types.includes(i.type));
}
