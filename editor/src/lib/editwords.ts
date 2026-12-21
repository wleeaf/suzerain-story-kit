// New words for a line of the game in a conversation edit ("Change the words"), and searching the words of the edits.
// A few hundred of the game's answers have the same sentence on their button and as what you then say: the player reads
// the button first, so new words for such an answer go on its button too, until the writer gives the button its own.
import { type Block, eachBlock } from './model.ts';
import { buttonText } from './script.ts';
import type { ConvEdit } from './types/convedit.ts';

/** A line of the game: what it says, and an answer's button. */
export interface GameWords { t?: string; m?: string }
const same = (a: string, b: string) => a.trim() === b.trim();

/** Whether an answer's button only repeats what is said (or the start of it). */
export const buttonRepeats = (g: GameWords | undefined) => !!g?.m?.trim() && buttonText(g.m, g.t) === undefined;

/** The words and button "Change the words" starts from: the game's, with a repeating button as one to change with them. */
export const startWords = (g: GameWords | undefined): { text: string; menu: string } => ({ text: g?.t ?? '', menu: buttonRepeats(g) ? g!.m!.trim() : '' });

/** New words written: the button follows while it still says the same (the words before, or the game's own button). */
export function writeWords(e: { text: string; menu: string }, text: string, g: GameWords | undefined) {
  if (buttonRepeats(g) && (same(e.menu, e.text) || same(e.menu, g!.m!))) e.menu = text;
  e.text = text;
}

/** How an answer or line reads with an edit's words: an empty box keeps the game's. `button` only when it says something
 *  else than the line, as in the script; `oldText` and `oldButton` are the game's where the edit changed them. */
export function readsAs(e: { text: string; menu: string }, g: GameWords | undefined): { text: string; button?: string; oldText?: string; oldButton?: string } {
  const text = e.text.trim() ? e.text : g?.t ?? '';
  const menu = e.menu.trim() ? e.menu : g?.m ?? '';
  // (a button the writer gave other words shows even when the line starts with them)
  const button = e.menu.trim() && !same(e.menu, text) ? e.menu.trim() : buttonText(menu, text), was = buttonText(g?.m, g?.t);
  return { text, button, ...(same(text, g?.t ?? '') ? {} : { oldText: g?.t ?? '' }), ...(was !== undefined && !same(menu, g?.m ?? '') ? { oldButton: was } : {}) };
}

/** Every word an edit adds: its new text, its option, the steps and sections under it. */
export function wordsIn(e: ConvEdit): string {
  const out: string[] = [e.text, e.menu, e.option.menu, e.option.text];
  eachBlock([e.body, e.option.body, ...e.sections.map(s => s.body)], (b: Block) => {
    if (b.t === 'line') out.push(b.text, b.menu ?? '');
    else if (b.t === 'choice') for (const o of b.options) out.push(o.menu, o.text);
  });
  return out.filter(Boolean).join('\n');
}
