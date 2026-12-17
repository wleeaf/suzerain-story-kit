// "A new turn with its chapter card": a turn of the mod after one of the game's turns, opened by its card (a title, a
// second line, a picture), with a conversation in it; or a new card for one of the game's own turns. A turn item
// (types/turn.ts) and a conversation placed in its first step, as their forms make them.
import type { GameIndex } from '../gameindex.ts';
import { newLine, type Mod } from '../model.ts';
import { turnAnchor } from '../types/turn.ts';
import { addConversationOf, addItemOf, pictureOf, routeOf, scriptOf, type LineAnswer, type PictureAnswer } from './common.ts';

export interface TurnAnswers {
  kind: 'new' | 'card';
  /** The game's turn it comes after (a new turn), or whose card it is. */
  after: number;
  title: string;
  subtitle: string;
  picture: PictureAnswer;
  /** A card of the game's turn that keeps its title (only the second line and picture change). */
  keepTitle: boolean;
  /** A conversation in the new turn: its title ('' for none), who is in it, its first lines and map place. */
  scene: { title: string; people: string[]; lines: LineAnswer[]; token: string };
}
export const newTurnAnswers = (): TurnAnswers => ({ kind: 'new', after: 0, title: '', subtitle: '', picture: { name: '' }, keepTitle: false,
  scene: { title: '', people: [], lines: [], token: '' } });

export function makeTurn(mod: Mod, _ix: GameIndex | null, a: TurnAnswers) {
  const title = a.kind === 'card' && a.keepTitle && !a.title.trim() ? `Card of turn ${a.after}` : a.title;
  const t = addItemOf(mod, 'turn', title, { kind: a.kind, after: a.after ? String(a.after) : '', steps: 1, keepTitle: a.kind === 'card' && a.keepTitle,
    subtitle: a.subtitle.trim(), picture: pictureOf(mod, a.picture) });
  if (a.kind === 'new' && a.scene.title.trim())
    addConversationOf(mod, a.scene.title, { placement: { mode: 'with', fragment: turnAnchor(t.key, 1) }, token: a.scene.token,
      body: scriptOf(a.scene.people, a.scene.lines).concat(a.scene.lines.some(l => l.text.trim()) ? [] : [newLine(a.scene.people[0] ?? '')]) });
  return t;
}
export const turnWizard = (ix: GameIndex | null, a: TurnAnswers) => (mod: Mod) => routeOf(mod, makeTurn(mod, ix, a));
