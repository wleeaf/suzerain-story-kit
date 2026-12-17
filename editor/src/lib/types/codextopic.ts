// A codex topic of the mod (the game's CodexTopicData): a heading of the codex, under one of its four categories,
// that the mod's codex entries can be listed under.
import { type ContentType } from './schema.ts';

export const CODEX_CATEGORIES: [string, string][] = [['CodexCategory_Characters', 'Characters'], ['CodexCategory_History', 'History'], ['CodexCategory_Locations', 'Locations'], ['CodexCategory_Organisations', 'Organisations']];

export const codextopic: ContentType = {
  id: 'codextopic', label: 'codex topic', plural: 'Codex topics', icon: '§', formNo: '4Y', formName: 'Index heading',
  help: 'A codex topic is a heading of the codex, under one of its four categories (characters, history, places, organisations), like the game’s “Assembly” or “Political Parties”. Pick it as the topic of your codex entries.',
  title: { label: 'Title', hint: 'The heading in the codex.', placeholder: 'e.g. Trade Unions', fresh: 'New codex topic' },
  keyWord: 'CodexTopic',
  parts: [
    { title: 'The topic', fields: [
      { key: 'category', kind: 'select', options: CODEX_CATEGORIES, label: 'Category', hint: 'Which of the codex’s four categories it is under.' },
    ] },
  ],
  defaults: () => ({ category: 'CodexCategory_Organisations' }),
  summary: (it, _ix, mod) => {
    const n = mod.items.filter(i => i.type === 'codex' && i.topic === it.key).length;
    return `${CODEX_CATEGORIES.find(c => c[0] === it.category)?.[1] ?? it.category} · ${n} entr${n === 1 ? 'y' : 'ies'}`;
  },
  check(it, ctx) {
    if (!CODEX_CATEGORIES.some(c => c[0] === it.category)) ctx.err('Pick its category.');
    if (!ctx.mod.items.some(i => i.type === 'codex' && i.topic === it.key)) ctx.warn('None of your codex entries is under it, so the codex doesn’t list it.');
  },
  compile(it, ctx) {
    ctx.use('panels');
    ctx.add('CodexTopicData', ctx.entity(it.key, { CodexTopicProperties: { Title: it.title } }, `${ctx.prefix}/Codex Categories/${ctx.mod.name}`));
  },
};
