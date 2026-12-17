// A codex entry (the game's CodexEntryData): a page of the in-game encyclopedia, under a topic (CodexTopicData) of a
// category (CodexCategoryData). It is listed while its yes/no memory item is true: from the start, once a change
// unlocks it ("Unlock codex entry", EnableCodexEntry), or once a rule becomes true.
import { keyBody, modSet } from '../model.ts';
import { flagName, ofStory, type ContentType, type Source, madeOfParts } from './schema.ts';

export const UNLOCK: [string, string][] = [['start', 'From the start of the story'], ['change', 'When a change unlocks it (“Unlock codex entry”)'], ['rule', 'By itself, when a rule becomes true']];
/** "CodexTopic_Characters_Council" -> "CodexCategory_Characters". */
export const categoryOf = (topic: string) => topic.replace(/^CodexTopic_([A-Za-z]+)_.*$/, 'CodexCategory_$1');
export const topics: Source = (ix, mod) => [
  ...mod.items.filter(i => i.type === 'codextopic').map(i => ({ value: i.key, label: i.title || i.key, detail: `Your topic · ${String(i.category ?? '').replace('CodexCategory_', '')}` })),
  ...ofStory(ix, 'CodexTopicData', mod.pack).map(t => ({ value: t.name, label: t.title ?? t.name, detail: categoryOf(t.name).replace('CodexCategory_', '') }))];
/** The category of a topic: a topic of the mod's says it (types/codextopic.ts); the game's has it in its name. */
const categoryIn = (mod: { items: any[] }, topic: string) => mod.items.find(i => i.type === 'codextopic' && i.key === topic)?.category ?? categoryOf(topic);
/** Codex pictures are about square (portraits, flags, buildings). */
const CODEX_FIT = { w: 1, h: 1, what: 'the codex picture (about square)' };

export const codex: ContentType = {
  id: 'codex', label: 'codex entry', plural: 'Codex entries', icon: 'X', formNo: '4X', formName: 'Encyclopedia entry',
  help: 'The codex is the game’s encyclopedia of people, places, groups and history. A new entry has a title, a topic, a picture and a text. Words listed as keywords become links to it in other texts. It shows in the codex from the start, or once a change or a rule unlocks it.',
  title: { label: 'Title of the entry', hint: 'Shown in the codex list and at the top of the page.', placeholder: 'e.g. The Havas Bridge', fresh: 'New codex entry' },
  keyWord: 'Codex',
  parts: [
    { title: 'The page', fields: [
      { key: 'topic', kind: 'pick', source: topics, label: 'Topic', hint: 'Where it is listed: the topic decides the category (characters, places, groups, history).', placeholder: 'Pick a topic, e.g. Landmarks' },
      { key: 'picture', kind: 'image', fit: CODEX_FIT, label: 'Picture', hint: 'Shown at the top of the page. About square.' },
      { key: 'text', kind: 'longtext', rows: 8, label: 'Text', hint: 'The entry itself. A blank line starts a new paragraph.', placeholder: 'What the codex says' },
      { key: 'keywords', kind: 'text', label: 'Keywords', hint: 'Words that link to this entry from other texts, separated by commas.', placeholder: 'e.g. Havas Bridge, the bridge' },
    ] },
    { title: 'When it is in the codex', fields: [
      { key: 'unlock', kind: 'select', options: UNLOCK, label: 'Unlocked', hint: 'Until then it isn’t listed.' },
      { key: 'rule', kind: 'rule', label: 'Unlock when', hint: 'Checked at the start of every step; once true, the entry stays.', empty: 'Pick a rule', show: it => it.unlock === 'rule' },
    ] },
  ],
  defaults: () => ({ topic: '', picture: '', text: '', keywords: '', unlock: 'change', rule: '' }),
  memory: (it, mod) => [{ name: flagName(modSet(mod), 'Codex', keyBody(mod, it.key)), type: 'Boolean', value: it.unlock === 'start' ? 'True' : 'False', description: `Made by the editor: the codex entry “${it.title}” is unlocked.` }],
  summary: (it, ix, mod) => `${topics(ix, mod).find(t => t.value === it.topic)?.label ?? 'no topic'} · ${it.unlock === 'start' ? 'from the start' : it.unlock === 'rule' ? 'unlocked by a rule' : 'unlocked by a change'}`,

  check(it, ctx) {
    if (!it.topic) ctx.err('Pick the topic it is listed under.');
    else if (!topics(ctx.ix, ctx.mod).some(t => t.value === it.topic)) ctx.err(`“${it.topic}” isn’t a codex topic of ${ctx.storyName}. Pick another.`);
    else if (!(ctx.ix.entities.CodexCategoryData ?? []).some(c => c.name === categoryIn(ctx.mod, it.topic))) ctx.err(`The topic “${it.topic}” belongs to no codex category the game knows.`);
    if (!it.text.trim() && !madeOfParts(it, 'text')) ctx.warn('The entry has no text.');
    if (!UNLOCK.some(([v]) => v === it.unlock)) ctx.err('Pick when it is unlocked.');
    if (it.unlock === 'rule') {
      if (!it.rule.trim()) ctx.err('It is unlocked by a rule, but has none. Add it under “When it is in the codex”.');
      ctx.checkExpr('The “unlock when” rule', it.rule, 'condition');
    } else if (it.unlock === 'change' && !ctx.opened.has(it.key)) ctx.warn('No change in your mod unlocks it, so it never shows. Use “Unlock codex entry” in a change, or unlock it from the start.');
  },

  compile(it, ctx) {
    const flag = flagName(ctx.set, 'Codex', keyBody(ctx.mod, it.key));
    ctx.add('CodexEntryData', ctx.entity(it.key, {
      TagsProperties: { Tags: '' },
      CodexEntryProperties: {
        Title: it.title, Topic: it.topic, Category: categoryIn(ctx.mod, it.topic),
        Keywords: String(it.keywords).split(',').map(k => k.trim()).filter(Boolean),
        ImagePath: ctx.image(it.picture, 'The picture'), Description: it.text, IsEnabledVariable: flag, IsNotificationActive: false,
      },
    }, `${ctx.prefix}/Codex Entries/${ctx.mod.name}`));
    if (it.unlock === 'rule' && it.rule.trim()) ctx.autoRun(`${it.key}_Unlock`, it.rule.trim(), `EnableCodexEntry("${it.key}");\n${flag} = true;`, flag);
  },
};
