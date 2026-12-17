// "Change how a decree, decision or bill works": its wording, what happens when the player picks an option, signs,
// vetoes or enacts it, or a new option on a decision. A game decree, decision or bill edit (types/decreeedit.ts,
// decisionedit.ts, billedit.ts), picked and filled in as their forms do; rules, reactions and the rest stay in the
// editor.
import type { GameIndex } from '../gameindex.ts';
import type { Mod } from '../model.ts';
import type { DxFile } from '../dialogue.ts';
import { valueAt } from '../records.ts';
import { gameRecord, ofStory, recordTitle, sources, type Option } from '../types/schema.ts';
import { placesOf, recOf, recordsOf } from '../types/gamerec.ts';
import { newAddedOption, newOptionChange } from '../types/decisionedit.ts';
import { addEditOf, changesOf, pickGameRecord, pickRecord, routeOf, type StatRow } from './common.ts';

export type RuleKind = 'decree' | 'decision' | 'bill';
/** What the wizard changes: the words; what an option (decision), signing, vetoing or enacting does; a new option. */
export type RuleChange = 'words' | 'option' | 'sign' | 'veto' | 'enact' | 'add';

export const RULE_KINDS: { id: RuleKind; label: string; hint: string; type: string; file: string }[] = [
  { id: 'decree', label: 'A decree', hint: 'On the decree panel: its card, its cost and what enacting it does.', type: 'decreeedit', file: 'DecreeData' },
  { id: 'decision', label: 'A decision', hint: 'A card on the map with a few options.', type: 'decisionedit', file: 'DecisionData' },
  { id: 'bill', label: 'A bill', hint: 'A law the player signs or vetoes.', type: 'billedit', file: 'BillData' },
];

/** The game's things of a kind in the story: decrees from the dialogue index, decisions and bills from the records
 *  index (as their forms' pickers list them). */
export function rulesOf(ix: GameIndex | null, mod: Mod, kind: RuleKind): Option[] {
  if (kind === 'decree') return sources.gameRecords(['DecreeData'])(ix, mod);
  return recordsOf(kind === 'decision' ? 'DecisionData' : 'BillData')(ix, mod);
}
/** Whether the story has any of a kind at all (from the game index): The Neutral Lens has no bills. */
export const storyHas = (ix: GameIndex | null, pack: string, kind: RuleKind) =>
  !ix || ofStory(ix, RULE_KINDS.find(k => k.id === kind)!.file, pack).length > 0;

/** The changes offered for a kind. */
export function changesFor(kind: RuleKind): { id: RuleChange; label: string; hint: string }[] {
  const words = { id: 'words' as const, label: 'Its wording', hint: 'A new title, or a paragraph added to what it says.' };
  if (kind === 'decree') return [words, { id: 'enact', label: 'What enacting it does', hint: 'More changes when the player enacts it, after the game’s own.' }];
  if (kind === 'bill') return [words, { id: 'sign', label: 'What signing it does', hint: 'More changes when the player signs it, after the game’s own.' },
    { id: 'veto', label: 'What vetoing it does', hint: 'More changes when the player vetoes it, after the game’s own.' }];
  return [words, { id: 'option', label: 'What one of its options does', hint: 'More changes when the player picks it, after the game’s own.' },
    { id: 'add', label: 'A new option', hint: 'Added after the game’s options, with its own changes.' }];
}

/** The options of one of the game's decisions, by their place ("0", "1", …). */
export const decisionOptions = (pack: string, name: string): Option[] =>
  placesOf(valueAt(recOf(pack, 'DecisionData', name), 'DecisionProperties.Options'), o => o.Text);

/** The game's words of the thing picked: its title, what it says, and (a decree) its cost. */
export function gameWords(dx: DxFile | null, pack: string, kind: RuleKind, name: string): { title: string; description: string; cost?: string } {
  if (kind === 'decree') {
    const f = gameRecord(dx, name)?.fields ?? {};
    return { title: String(f['DecreeProperties.Title'] ?? ''), description: String(f['DecreeProperties.Description'] ?? ''), cost: String(f['DecreeProperties.CostText'] ?? '') };
  }
  const P = kind === 'decision' ? 'DecisionProperties' : 'BillProperties';
  const r = recOf(pack, kind === 'decision' ? 'DecisionData' : 'BillData', name);
  return { title: String(valueAt(r, `${P}.Title`) ?? ''), description: String(valueAt(r, `${P}.Description`) ?? '') };
}

export interface GameRuleAnswers {
  kind: RuleKind;
  /** The decree ("DecreeData/Name"), the decision or the bill (its name). */
  record: string;
  change: RuleChange;
  newTitle: string;
  appendDescription: string;
  /** The option of a decision whose changes grow (its place). */
  option: string;
  /** A new option's text. */
  optionText: string;
  stats: StatRow[];
}
export const newGameRuleAnswers = (): GameRuleAnswers => ({ kind: 'decree', record: '', change: 'words', newTitle: '', appendDescription: '', option: '', optionText: '', stats: [] });

/** The name of the change, for the editor's list. */
export function gameRuleTitle(dx: DxFile | null, pack: string, a: GameRuleAnswers): string {
  const t = a.kind === 'decree' ? (gameRecord(dx, a.record) ? recordTitle(gameRecord(dx, a.record)!) : a.record.split('/')[1] ?? '') : gameWords(dx, pack, a.kind, a.record).title || a.record;
  return `Changes to “${t}”`;
}

export function makeGameRule(mod: Mod, dx: DxFile | null, a: GameRuleAnswers) {
  const k = RULE_KINDS.find(x => x.id === a.kind)!;
  const fields: Record<string, any> = {};
  const changes = changesOf(a.stats);
  if (a.change === 'words') { fields.newTitle = a.newTitle.trim(); fields.appendDescription = a.appendDescription.trim(); }
  else if (a.change === 'enact') fields.onEnact = changes;
  else if (a.change === 'sign') fields.onSign = changes;
  else if (a.change === 'veto') fields.onVeto = changes;
  else if (a.change === 'option') fields.options = [{ ...newOptionChange(), at: a.option, alsoDo: changes }];
  else if (a.change === 'add') fields.added = [{ ...newAddedOption(), text: a.optionText.trim(), effects: changes }];
  const pick = a.kind === 'decree' ? (it: any) => pickGameRecord(it, 'decree', a.record, dx) : (it: any) => pickRecord(it, 'record', a.record, mod.pack);
  return addEditOf(mod, k.type, gameRuleTitle(dx, mod.pack, a), pick, fields);
}
export const gameRuleWizard = (dx: DxFile | null, a: GameRuleAnswers) => (mod: Mod) => routeOf(mod, makeGameRule(mod, dx, a));
