// "Rewrite something in the game": new words for one of the game's own texts (a news article, a report, a decision, a
// codex entry …), always or only while the story remembers something. A game text edit (types/textedit.ts), picked
// and filled in as its form does.
import type { GameIndex } from '../gameindex.ts';
import type { Mod } from '../model.ts';
import { gameRecord, recordTitle, sources, type Option } from '../types/schema.ts';
import { alwaysOnly, PANEL_FILES, textFields } from '../types/textedit.ts';
import type { DxFile } from '../dialogue.ts';
import { addEditOf, pickGameRecord, routeOf, whileYes } from './common.ts';

/** The kinds of text, in plain words, and the game's files that hold them. */
export const TEXT_KINDS: { id: string; label: string; hint: string; files: string[] }[] = [
  { id: 'news', label: 'A news article', hint: 'Its headline or its text.', files: ['NewsData'] },
  { id: 'report', label: 'A report or letter', hint: 'From the reports of a turn.', files: ['ReportData'] },
  { id: 'decision', label: 'A decision', hint: 'Its title or the situation it describes.', files: ['DecisionData'] },
  { id: 'bill', label: 'A bill', hint: 'Its title or what the law says.', files: ['BillData'] },
  { id: 'codex', label: 'A codex entry', hint: 'The game’s encyclopedia.', files: ['CodexEntryData'] },
  { id: 'journal', label: 'A journal entry', hint: 'What the journal says happened.', files: ['JournalEntryData'] },
  { id: 'situation', label: 'A situation or policy', hint: 'The cards of the government overview.', files: ['SituationData', 'PolicyData'] },
  { id: 'panel', label: 'Words on a panel, the map or the top bar', hint: 'A choice panel, a place on the map, a tooltip, a top-bar label.', files: PANEL_FILES },
];

/** The game's texts of a kind in the story (as the form's picker lists them). */
export function textsOf(ix: GameIndex | null, mod: Mod, kind: string): Option[] {
  const k = TEXT_KINDS.find(x => x.id === kind);
  return k ? sources.gameRecords(k.files)(ix, mod) : [];
}

export interface RewriteAnswers {
  kind: string;
  /** "File/Name" of the game's text. */
  target: string;
  /** The part changed ("NewsProperties.Title"). */
  field: string;
  mode: 'replace' | 'append';
  text: string;
  /** '' always; else a yes/no memory item: only while the story remembers it. */
  whileYes: string;
}
export const newRewriteAnswers = (): RewriteAnswers => ({ kind: 'news', target: '', field: '', mode: 'replace', text: '', whileYes: '' });

/** The parts of a text the writer can change, in words ("Title", "Text"). */
export const partsOf = (dx: DxFile | null, target: string) => textFields(gameRecord(dx, target)?.fields);
/** The part a text starts with: its main text if it has one, else its first. */
export function firstPart(dx: DxFile | null, target: string): string {
  const p = partsOf(dx, target);
  return (p.find(o => /\.Description$/.test(o.value)) ?? p[0])?.value ?? '';
}
/** The name of the change, for the editor's list: what it changes. */
export function rewriteTitle(dx: DxFile | null, target: string): string {
  const rec = gameRecord(dx, target);
  return `New words for “${rec ? recordTitle(rec) : target.split('/')[1] ?? target}”`;
}

export function makeRewrite(mod: Mod, dx: DxFile | null, a: RewriteAnswers) {
  const rule = alwaysOnly(a.target) ? '' : whileYes(a.whileYes);
  return addEditOf(mod, 'textedit', rewriteTitle(dx, a.target), it => pickGameRecord(it, 'target', a.target, dx), {
    field: a.field, mode: a.mode, text: a.text.trim(), when: rule ? 'rule' : 'always', rule,
  });
}
export const rewriteWizard = (dx: DxFile | null, a: RewriteAnswers) => (mod: Mod) => routeOf(mod, makeRewrite(mod, dx, a));
