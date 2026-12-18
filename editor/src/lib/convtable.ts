// The conversation editor's line table and inspector (components/conv): where a step is in the script, its number, the
// speaker its new lines start with, the speakers to pick from, and short summaries of rules and changes for the rows.
import type { Block, ChoiceOption, Mod, Section } from './model.ts';
import type { GameIndex } from './gameindex.ts';
import { storyName } from './gameindex.ts';
import { modCharacters, characterShown } from './ids.ts';
import { describeChanges, describeCondition, ACTIONS, CUES } from './rules.ts';
import { friendly } from './vars.svelte.ts';
import { app } from './state.svelte.ts';
import type { ParamKind } from './luafns.ts';

/** What is selected in the table: a step (`id`), or one of its answers (`opt`); `focus` counts the times the inspector
 *  should take the cursor (a step just added). */
export interface Sel { id: string; opt: string; focus: number }

export const LETTER = (k: number) => String.fromCharCode(65 + (k % 26));
export const KIND_NAMES: Record<Block['t'], string> = { line: 'Line', choice: 'Choice', if: 'Only if', set: 'Change memory', end: 'End', goto: 'Continue at' };

/** Where a step is: the list that holds it (live, so it can be changed), its place, its number in the script ("4",
 *  "4A.2", "5b.1", "S1.3"), the speaker of the line above it (new lines start with it), and its answer when an answer
 *  of a choice is meant. */
export interface Found {
  list: Block[]; i: number; b: Block; num: string; inherit: string;
  option?: ChoiceOption; optionIndex?: number;
}

/** The speaker of the last line above position i of a list, else the one inherited from outside it. */
export function speakerBefore(list: Block[], i: number, inherit: string): string {
  for (let j = i - 1; j >= 0; j--) { const b = list[j]; if (b.t === 'line' && b.speaker) return b.speaker; }
  return inherit;
}

/** Finds a step (and, with `opt`, one of its answers) in a conversation's script and its sections. */
export function locate(body: Block[], sections: Section[], id: string, opt = ''): Found | null {
  if (!id) return null;
  const walk = (list: Block[], prefix: string, inherit: string): Found | null => {
    for (let i = 0; i < list.length; i++) {
      const b = list[i], num = `${prefix}${i + 1}`;
      if (b.id === id) {
        const found: Found = { list, i, b, num, inherit: speakerBefore(list, i, inherit) };
        if (opt && b.t === 'choice') {
          const k = b.options.findIndex(o => o.id === opt);
          if (k >= 0) { found.option = b.options[k]; found.optionIndex = k; }
        }
        return found;
      }
      const here = speakerBefore(list, i, inherit);
      if (b.t === 'choice') for (let k = 0; k < b.options.length; k++) {
        const f = walk(b.options[k].body, `${num}${LETTER(k)}.`, here); if (f) return f;
      }
      if (b.t === 'if') {
        const f = walk(b.then, `${num}a.`, here) ?? walk(b.else, `${num}b.`, here); if (f) return f;
      }
    }
    return null;
  };
  const top = walk(body, '', '');
  if (top) return top;
  for (let s = 0; s < sections.length; s++) { const f = walk(sections[s].body, `S${s + 1}.`, ''); if (f) return f; }
  return null;
}

/** Whether a list holds the step (at any depth). */
export function holds(list: Block[], id: string): boolean {
  for (const b of list) {
    if (b.id === id) return true;
    if (b.t === 'choice' && b.options.some(o => o.id === id || holds(o.body, id))) return true;
    if (b.t === 'if' && (holds(b.then, id) || holds(b.else, id))) return true;
  }
  return false;
}

/** The steps in the order the table shows them, for moving through it with the arrow keys. */
export function flat(list: Block[]): { id: string; opt: string }[] {
  const out: { id: string; opt: string }[] = [];
  const walk = (bs: Block[]) => { for (const b of bs) {
    out.push({ id: b.id, opt: '' });
    if (b.t === 'choice') for (const o of b.options) { out.push({ id: b.id, opt: o.id }); walk(o.body); }
    if (b.t === 'if') { walk(b.then); walk(b.else); }
  } };
  walk(list);
  return out;
}

/** A value of a function's argument as the game shows it: a character by their shown name (the mod's characters, new
 *  or cloned from a game record, by the name the player reads, not their internal key). */
export function callLabel(kind: ParamKind, v: string): string {
  return kind === 'character' && v ? characterShown(app.mod, v) : v;
}
/** A rule in a few words. */
export const ruleText = (src: string) => (src.trim() ? describeCondition(src, friendly, callLabel) : '');
/** Changes in a few words: "Budget +5 · Trusted Hugo → yes". */
export function changeText(src: string): string {
  if (!src.trim()) return '';
  const r = describeChanges(src, c => c.act
    ? `${ACTIONS.find(a => a.id === c.act)?.label ?? CUES.find(a => a.id === c.act)?.label ?? c.act}${c.v ? ` “${c.v}”` : ''}`
    : `${friendly(c.v)} ${c.op === 'set' ? '→ ' : c.op === 'add' ? '+' : '−'}${c.val.replace(/^"|"$/g, '').replace(/^true$/, 'yes').replace(/^false$/, 'no')}`, friendly, callLabel);
  return r ? r.join(' · ') : src.trim().replace(/\s*\n\s*/g, ' ');
}

export interface SpeakerOption { value: string; label: string; detail?: string; common?: boolean; groups?: Record<string, string[]> }
/** The characters who can speak: the player character first, then the mod's own and this story's, then the rest. */
export function speakerOptions(ix: GameIndex | null | undefined, mod: Mod): SpeakerOption[] {
  if (!ix) return [];
  const pack = mod.pack;
  const rank = (c: any) => (c.mine ? -1 : c.packs?.includes(pack) ? 0 : c.name === 'Narrator' ? 1 : 2);
  const all = [...(ix.entities.CharacterData ?? []), ...modCharacters(mod)];
  const story = 'This story';
  const storyOf = (c: any) => rank(c) === 2 ? (c.packs ?? []).map((p: string) => storyName(ix, p)) : [story];
  const me = all.filter((c: any) => c.player && c.packs?.includes(pack) && !/italic/i.test(c.name))
    .map((c: any) => ({ value: c.name, label: 'You (the player character)', detail: 'The person the player plays', common: true, groups: { Story: [story] } }));
  return [...me, ...[...all].filter((c: any) => !c.player)
    .sort((a: any, b: any) => rank(a) - rank(b) || a.name.localeCompare(b.name))
    .map((c: any) => ({ value: c.name, label: c.title && c.title !== c.name ? c.title : c.name, common: rank(c) === 1 || rank(c) === -1, groups: { Story: storyOf(c) },
      detail: [c.mine ? 'Your character' : '', c.characterTitle && c.characterTitle !== '-' ? c.characterTitle : '', rank(c) === 2 ? `from ${storyOf(c).join(', ')}` : ''].filter(Boolean).join(' · ') }))];
}
/** A speaker's name as the table shows it: the character's title where it has one. */
export function speakerLabel(options: SpeakerOption[], name: string): string {
  if (!name) return '';
  const o = options.find(x => x.value === name);
  return o && o.label !== 'You (the player character)' ? o.label : o ? 'You' : name;
}
