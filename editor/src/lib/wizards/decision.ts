// "A new decision whose choices change the numbers": what is decided, two to four choices that each raise or lower
// numbers of the story, and when and where it comes up. A decision (types/decision.ts) as its form makes it.
import type { GameIndex } from '../gameindex.ts';
import type { Mod } from '../model.ts';
import { addItemOf, anchorOf, changesOf, momentOf, routeOf, type StatRow, type TurnPart } from './common.ts';

export interface DecisionChoice { text: string; rows: StatRow[] }
export interface DecisionAnswers {
  title: string;
  description: string;
  choices: DecisionChoice[];
  turn: number;
  part: TurnPart;
  token: string;
}
export const newDecisionAnswers = (): DecisionAnswers => ({ title: '', description: '', choices: [{ text: '', rows: [] }, { text: '', rows: [] }], turn: 0, part: 'start', token: '' });

export function makeDecision(mod: Mod, ix: GameIndex | null, a: DecisionAnswers) {
  return addItemOf(mod, 'decision', a.title, {
    description: a.description.trim(),
    options: a.choices.filter(c => c.text.trim()).map(c => ({ text: c.text.trim(), cond: '', effects: changesOf(c.rows) })),
    placement: a.turn ? anchorOf(momentOf(ix, mod.pack, a.turn, a.part)) : null, token: a.token,
  });
}
export const decisionWizard = (ix: GameIndex | null, a: DecisionAnswers) => (mod: Mod) => routeOf(mod, makeDecision(mod, ix, a));
