// "Add a new conversation" and "A new character who talks to the player": a conversation with the people in it, its
// first lines and the player's answers, placed on a turn and a map place; for the second, the character too.
import type { GameIndex } from '../gameindex.ts';
import { newLine, type Conversation, type Mod } from '../model.ts';
import { addConversationOf, addItemOf, anchorOf, momentOf, pictureOf, routeOf, scriptOf, type AnswerChoice, type LineAnswer, type PictureAnswer, type TurnPart } from './common.ts';

export interface ConversationAnswers {
  title: string;
  subtitle: string;
  /** The characters in it besides the player (their names in the game). */
  people: string[];
  /** 0: not placed yet. */
  turn: number;
  part: TurnPart;
  token: string;
  lines: LineAnswer[];
  answers: AnswerChoice[];
}
export const newConversationAnswers = (): ConversationAnswers => ({ title: '', subtitle: '', people: [], turn: 0, part: 'start', token: '', lines: [], answers: [] });

/** The conversation, as the editor's form would hold it once filled in. */
export function makeConversation(mod: Mod, ix: GameIndex | null, a: ConversationAnswers): Conversation {
  const body = scriptOf(a.people, a.lines, a.answers);
  return addConversationOf(mod, a.title, {
    subtitle: a.subtitle.trim(), placement: a.turn ? anchorOf(momentOf(ix, mod.pack, a.turn, a.part)) : null, token: a.token,
    body: body.length ? body : [newLine(a.people[0] ?? '')],
  });
}
export const conversationWizard = (ix: GameIndex | null, a: ConversationAnswers) => (mod: Mod) => routeOf(mod, makeConversation(mod, ix, a));

export interface CharacterAnswers extends Omit<ConversationAnswers, 'people'> {
  name: string;
  role: string;
  colour: string;
  portrait: PictureAnswer;
}
/** The character speaks the lines and replies marked with this, until it has its internal name. */
export const THEM = '\u0000them';
export const newCharacterAnswers = (): CharacterAnswers => ({ ...newConversationAnswers(), name: '', role: '', colour: '#7A2E2E', portrait: { name: '' } });

/** The character, and the conversation in which they talk to the player. */
export function makeCharacter(mod: Mod, ix: GameIndex | null, a: CharacterAnswers): { character: ReturnType<typeof addItemOf>; conversation: Conversation } {
  const portrait = pictureOf(mod, a.portrait);
  const ch = addItemOf(mod, 'character', a.name, { role: a.role.trim(), colour: a.colour.trim(), portrait });
  const them = (s: string) => (s === THEM ? ch.key : s);
  const conversation = makeConversation(mod, ix, {
    ...a, title: a.title.trim() || `A word with ${a.name.trim()}`, people: [ch.key],
    lines: a.lines.map(l => ({ ...l, speaker: them(l.speaker) })),
    answers: a.answers.map(x => ({ ...x, replySpeaker: them(x.replySpeaker) })),
  });
  return { character: ch, conversation };
}
export const characterWizard = (ix: GameIndex | null, a: CharacterAnswers) => (mod: Mod) => routeOf(mod, makeCharacter(mod, ix, a).conversation);
