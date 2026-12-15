// A news article in one of the story's newspapers (the game's NewsData). It is published by a change elsewhere
// (EnableNews, which stamps the turn and sets its flag) or, like the game's own "check per step" articles, by a rule:
// a one-time ConditionalInstructionData that publishes it at the start of the first step where the rule holds.
import { keyBody, modSet } from '../model.ts';
import { flagName, readable, sources, type ContentType, madeOfParts } from './schema.ts';

export const PUBLISH: [string, string][] = [['change', 'By a change elsewhere (“Publish news article”)'], ['rule', 'By itself, when a rule becomes true']];

export const news: ContentType = {
  id: 'news', label: 'news article', plural: 'News articles', icon: 'N', formNo: '4N', formName: 'Press release',
  help: 'A news article appears in a newspaper of the story, in the turn it is published. The player reads it in the news panel.',
  title: { label: 'Headline', hint: 'The article’s headline.', placeholder: 'e.g. Havas Bridge Opens to Traffic', fresh: 'New news article' },
  keyWord: 'News',
  parts: [
    { title: 'The article', fields: [
      { key: 'text', kind: 'longtext', rows: 6, label: 'Text', hint: 'The article itself. A blank line starts a new paragraph.', placeholder: 'Write the article as the paper would print it' },
      { key: 'newspaper', kind: 'pick', source: sources.newspapers, label: 'Newspaper', hint: 'Which of the story’s newspapers prints it: one of the game’s, or one of your mod.', placeholder: 'Pick a newspaper' },
      { key: 'picture', kind: 'image', label: 'Picture', empty: 'No picture', hint: 'A picture printed above the text, as wide as the article. Upload a PNG; a wide picture (about 16 by 9) fits best.' },
    ] },
    { title: 'When it is published', fields: [
      { key: 'publish', kind: 'select', options: PUBLISH, label: 'Published', hint: 'It shows in the news of the turn it is published in, on top of its newspaper: the newest article comes first.' },
      { key: 'rule', kind: 'rule', label: 'Publish when', hint: 'Checked at the start of every step; published once, the first time it is true.', empty: 'Pick a rule', show: it => it.publish === 'rule' },
    ] },
  ],
  defaults: () => ({ text: '', newspaper: '', picture: '', publish: 'change', rule: '' }),
  memory: (it, mod) => [{ name: flagName(modSet(mod), 'News', keyBody(mod, it.key)), type: 'Boolean', value: 'False', description: `Made by the editor: the news article “${it.title}” is published.` }],
  summary: it => `${readable(it.newspaper || 'no newspaper')} · ${it.publish === 'rule' ? 'published by a rule' : 'published by a change'}`,

  check(it, ctx) {
    if (!it.text.trim() && !madeOfParts(it, 'text')) ctx.warn('The article has no text.');
    const papers = sources.newspapers(ctx.ix, ctx.mod, it);
    if (!it.newspaper) ctx.err('Pick the newspaper that prints it.');
    else if (!papers.some(p => p.value === it.newspaper)) ctx.err(`“${readable(it.newspaper)}” isn’t a newspaper of ${ctx.storyName}. Pick another.`);
    if (it.publish === 'rule') {
      if (!it.rule.trim()) ctx.err('It is published by a rule, but has none. Add the rule under “When it is published”.');
      ctx.checkExpr('The “publish when” rule', it.rule, 'condition');
    } else if (!ctx.opened.has(it.key)) ctx.warn('No change in your mod publishes it, so it never appears. Use “Publish news article” in a change, or publish it by a rule.');
  },

  compile(it, ctx) {
    const flag = flagName(ctx.set, 'News', keyBody(ctx.mod, it.key));
    ctx.add('NewsData', ctx.entity(it.key, {
      NewsProperties: {
        Index: -1, Title: it.title, IsRead: false, TurnNo: -1, Newspaper: it.newspaper, Description: it.text,
        IsEnabledVariable: flag, IsNotificationActive: false,
      },
      TagsProperties: { Tags: '' },
    }, `${ctx.prefix}/News/${ctx.mod.name}`));
    if (it.picture) { const image = ctx.image(it.picture, 'The picture'); if (image) ctx.kit('NewsPicture', { name: it.key, image }); }
    if (it.publish === 'rule' && it.rule.trim()) ctx.autoRun(`${it.key}_Publish`, it.rule.trim(), `EnableNews("${it.key}");`, flag);
  },
};
