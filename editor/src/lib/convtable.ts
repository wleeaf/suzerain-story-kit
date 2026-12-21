// The conversation editor's line table and inspector (components/conv): where a step is in the script, its number, the
// speaker its new lines start with, the speakers to pick from, and short summaries of rules and changes for the rows.
import type { Mod } from './model.ts';
export * from './steps.ts';
import type { GameIndex } from './gameindex.ts';
import { storyName } from './gameindex.ts';
import { modCharacters, characterShown } from './ids.ts';
import { describeChanges, describeCondition, ACTIONS, CUES } from './rules.ts';
import { friendly } from './vars.svelte.ts';
import { app } from './state.svelte.ts';
import type { ParamKind } from './luafns.ts';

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
  return r ? r.join(' · ') : plainChanges(src);
}
/** Code the change editor can't read, still in plain words where it can: "Call Asked 1 → no · Call Count +1 ·
 *  PlayMusic("R_Sunrise")". */
function plainChanges(src: string): string {
  const parts = src.split(/;|\n/).map(s => s.trim()).filter(Boolean).map(s => {
    const m = s.match(/^([A-Za-z_][\w.]*)\s*(\+=|-=|=)\s*([\s\S]+)$/);
    if (!m) return s;
    const v = m[3].trim().replace(/^"(.*)"$/, '“$1”').replace(/^true$/, 'yes').replace(/^false$/, 'no');
    return `${friendly(m[1])} ${m[2] === '=' ? '→ ' : m[2] === '+=' ? '+' : '−'}${v}`;
  });
  return parts.join(' · ');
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
