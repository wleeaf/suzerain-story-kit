// The conversation table's clipboard: a step copied or cut in the inspector (or with Ctrl+C, Ctrl+X on a row), to paste
// in another place of the script, into an option or a branch, or into another conversation. It is kept as plain data,
// and each paste puts in a copy with ids of its own, so a step is never in a script twice.
import type { Block } from './model.ts';
import { copyStep } from './steps.ts';

export const clip = $state<{ b: Block | null; cut: boolean }>({ b: null, cut: false });

/** Keeps a step to paste; `cut`: it was taken out, so it is pasted once (that finishes its move). */
export function keep(b: Block, cut: boolean) { clip.b = JSON.parse(JSON.stringify(b)); clip.cut = cut; }
/** What to paste: a copy of the step kept, or null. */
export function take(): Block | null {
  if (!clip.b) return null;
  const c = copyStep(clip.b);
  if (clip.cut) clip.b = null;
  return c;
}
export function clearClip() { clip.b = null; }

/** The shortcuts' keys as this computer names them. */
export const mac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
export const ALT = mac ? '⌥' : 'Alt+';
export const CMD = mac ? '⌘' : 'Ctrl+';
