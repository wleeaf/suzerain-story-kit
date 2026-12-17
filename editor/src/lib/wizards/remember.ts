// "Remember a choice and react to it later": the story remembers what the player picked (a yes/no memory item of the
// mod, set by the choice), and later a news article or a conversation answers it, only if it was picked. The choice is
// an answer in one of the mod's conversations, an option of one of its decisions, or an option of one of the game's
// decisions (a game decision edit that also sets the memory item). As the forms make them: the memory list, the
// option's changes (a "change memory" row added after its own), and the reaction's rule.
import type { GameIndex } from '../gameindex.ts';
import { modSet, type Mod } from '../model.ts';
import { formatChanges, parseChanges, type Change } from '../rules.ts';
import { allOf, type Option } from '../types/schema.ts';
import { turnVariable } from '../types/routine.ts';
import { newOptionChange } from '../types/decisionedit.ts';
import { addConversationOf, addEditOf, addItemOf, addMemory, anchorOf, fromTurnRule, memoryName, momentOf, pickRecord, routeOf, scriptOf, whileYes,
  type LineAnswer, type TurnPart } from './common.ts';

/** Where the choice is: "c:<conversation key>:<option id>", "d:<item id>:<option number>", "g:<game decision>:<option number>". */
export type ChoiceRef = string;
export type Source = 'conversation' | 'decision' | 'game';

/** The answers of the mod's conversations, the options of its decisions. */
export function choicesOf(mod: Mod, source: Source): Option[] {
  const out: Option[] = [];
  if (source === 'conversation') for (const c of mod.conversations) {
    const walk = (bs: any[]) => { for (const b of bs) {
      if (b.t === 'choice') for (const o of b.options) { if (o.menu.trim()) out.push({ value: `c:${c.key}:${o.id}`, label: o.menu.trim(), detail: c.title || c.key }); walk(o.body); }
      else if (b.t === 'if') { walk(b.then); walk(b.else); }
    } };
    walk(c.body); for (const s of c.sections ?? []) walk(s.body);
  }
  if (source === 'decision') for (const it of mod.items) if (it.type === 'decision')
    (it.options ?? []).forEach((o: any, i: number) => { if (o.text?.trim()) out.push({ value: `d:${it.id}:${i}`, label: o.text.trim(), detail: it.title || it.key }); });
  return out;
}

/** The option a reference names in the mod (its `effects` get the memory change), or undefined. */
function optionOf(mod: Mod, ref: ChoiceRef): { effects: string } | undefined {
  const [k, a, b] = ref.split(':');
  if (k === 'd') return mod.items.find(i => i.id === a)?.options?.[Number(b)];
  if (k !== 'c') return undefined;
  const c = mod.conversations.find(x => x.key === a);
  let hit: any;
  const walk = (bs: any[]) => { for (const x of bs) {
    if (hit) return;
    if (x.t === 'choice') for (const o of x.options) { if (o.id === b) { hit = o; return; } walk(o.body); }
    else if (x.t === 'if') { walk(x.then); walk(x.else); }
  } };
  if (c) { walk(c.body); for (const s of c.sections ?? []) walk(s.body); }
  return hit;
}

/** A "change memory" row added after what an option already changes, as the change rows add one. */
export function withRow(effects: string, name: string): string {
  const row: Change = { v: name, op: 'set', val: 'true' };
  const rows = parseChanges(effects);
  if (rows) return formatChanges([...rows, row]);
  return `${effects.trimEnd()}${effects.trim() && !effects.trimEnd().endsWith(';') ? ';' : ''}\n${formatChanges([row])}`;
}

export type Reaction = 'news' | 'conversation';
export interface RememberAnswers {
  source: Source;
  /** The choice (ChoiceRef); for a game decision, the decision's internal name and its option number. */
  choice: ChoiceRef;
  gameDecision: string;
  gameOption: string;
  /** What the story remembers, in words ("Sold the royal yacht"). */
  words: string;
  reaction: Reaction;
  /** From this turn on (1: at once). */
  turn: number;
  part: TurnPart;
  news: { newspaper: string; headline: string; text: string };
  conversation: { title: string; people: string[]; lines: LineAnswer[]; token: string };
}
export const newRememberAnswers = (): RememberAnswers => ({ source: 'conversation', choice: '', gameDecision: '', gameOption: '', words: '', reaction: 'news', turn: 0, part: 'start',
  news: { newspaper: '', headline: '', text: '' }, conversation: { title: '', people: [], lines: [], token: '' } });

/** The memory item's name the wizard will make. */
export const rememberName = (mod: Mod, words: string) => memoryName(mod, modSet(mod), words, 'Remembered');

export function makeRemember(mod: Mod, ix: GameIndex | null, a: RememberAnswers) {
  const name = rememberName(mod, a.words);
  const label = a.words.trim() || 'the player’s choice';
  addMemory(mod, name, `The player ${label.charAt(0).toLowerCase() + label.slice(1)}.`);
  if (a.source === 'game') {
    addEditOf(mod, 'decisionedit', `Remember: ${label}`, it => pickRecord(it, 'record', a.gameDecision, mod.pack),
      { options: [{ ...newOptionChange(), at: a.gameOption, alsoDo: formatChanges([{ v: name, op: 'set', val: 'true' }]) }] });
  } else {
    const o = optionOf(mod, a.choice);
    if (o) o.effects = withRow(o.effects ?? '', name);
  }
  const when = whileYes(name);
  if (a.reaction === 'news')
    return addItemOf(mod, 'news', a.news.headline, { text: a.news.text.trim(), newspaper: a.news.newspaper, picture: '', publish: 'rule',
      rule: allOf(when, fromTurnRule(turnVariable(ix, mod.pack), a.turn)) });
  const body = scriptOf(a.conversation.people, a.conversation.lines);
  return addConversationOf(mod, a.conversation.title, { condition: when, token: a.conversation.token, body,
    placement: a.turn ? anchorOf(momentOf(ix, mod.pack, a.turn, a.part)) : null });
}
export const rememberWizard = (ix: GameIndex | null, a: RememberAnswers) => (mod: Mod) => routeOf(mod, makeRemember(mod, ix, a));
