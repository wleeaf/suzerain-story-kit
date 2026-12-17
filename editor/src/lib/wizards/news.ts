// "Publish a news article": a newspaper of the story, the headline and the article, a picture, and when it comes out:
// on a turn, once the story remembers something, both, or when one of the mod's own changes publishes it. A news item
// (types/news.ts) as its form makes it.
import type { GameIndex } from '../gameindex.ts';
import type { Mod } from '../model.ts';
import { allOf } from '../types/schema.ts';
import { turnVariable } from '../types/routine.ts';
import { addItemOf, fromTurnRule, pictureOf, routeOf, type PictureAnswer } from './common.ts';

/** When the article comes out. */
export type NewsWhen = 'turn' | 'remembered' | 'change';
export interface NewsAnswers {
  newspaper: string;
  headline: string;
  text: string;
  picture: PictureAnswer;
  when: NewsWhen;
  /** On or after this turn (when 'turn'; 1 is the first turn: published at once). */
  turn: number;
  /** What the story remembers, as a rule ("X == true", components/wizard/parts/Remembers): published once it holds
   *  ('remembered'; from `turn` on). */
  remembered: string;
}
export const newNewsAnswers = (): NewsAnswers => ({ newspaper: '', headline: '', text: '', picture: { name: '' }, when: 'turn', turn: 1, remembered: '' });

/** The rule that publishes it, or '' when a change of the mod publishes it. */
export function newsRule(ix: GameIndex | null, pack: string, a: Pick<NewsAnswers, 'when' | 'turn' | 'remembered'>): string {
  if (a.when === 'change') return '';
  const turn = fromTurnRule(turnVariable(ix, pack), a.turn);
  if (a.when === 'remembered') return allOf(a.remembered, turn);
  return turn || `${turnVariable(ix, pack) ?? 'Turn'} >= 1`;
}

export function makeNews(mod: Mod, ix: GameIndex | null, a: NewsAnswers) {
  const rule = newsRule(ix, mod.pack, a);
  return addItemOf(mod, 'news', a.headline, { text: a.text.trim(), newspaper: a.newspaper, picture: pictureOf(mod, a.picture), publish: rule ? 'rule' : 'change', rule });
}
export const newsWizard = (ix: GameIndex | null, a: NewsAnswers) => (mod: Mod) => routeOf(mod, makeNews(mod, ix, a));
