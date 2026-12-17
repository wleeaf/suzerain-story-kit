// A conversation's music (Conversation.music): what plays while it runs. The game's own conversations start their
// dialogue with an instruction that plays a track, PlayMusic("R_Crisis", "R_Crisis_Loop") (112 of Rizia's 113, all of
// Sordland's but one). The game stops a conversation's music when it ends; one that plays none has the map's music
// going on under it (seen in a headless playtest, 2026-12-15). The editor compiles the field into
// the same instruction, as the first step of the conversation's dialogue.

/** Values of Conversation.music besides a track name. */
export const MUSIC_USUAL = 'auto', MUSIC_KEEP = 'keep', MUSIC_SILENCE = 'silence';

/** The track the game's own conversations of each kind start with most often, per story: counted from the 4.0
 *  dialogue indexes (the first PlayMusic of each conversation, by its TypeString). Where a place mattered more than
 *  the kind it would show here, but it doesn't: most of the game's conversations are in the capital, with every
 *  track. The empty kind is the story's fallback. */
const USUAL: Record<string, Record<string, string>> = {
  StoryPack_Rizia: {
    Administration: 'R_ByThePeople', Personal: 'R_Sunrise', SecurityAndOrder: 'R_GridlockLight', ForeignPolicyAndTrade: 'R_Negotiations',
    EconomyAndTax: 'R_UpInTheAir', PublicServicesAndWelfare: 'R_UpInTheAir', InfrastructureAndTransportation: 'R_UpInTheAir', '': 'R_ByThePeople',
  },
  StoryPack_Main: {
    Administration: 'S_Master', Personal: 'S_Mountains', SecurityAndOrder: 'S_Security', ForeignPolicyAndTrade: 'S_Diplomacy',
    EconomyAndTax: 'S_Reflection', PublicServicesAndWelfare: 'S_Past', InfrastructureAndTransportation: 'S_Choices', '': 'S_Master',
  },
  StoryPack_Stories_NeutralLens: { Work: 'TNL_Break1', Personal: 'TNL_Calm3', Broadcast: 'TNL_Mystery1', Narration: 'TNL_Break3', '': 'TNL_Break1' },
};

/** The usual track of a story's conversations of a kind; null for a story with none known. */
export function usualMusic(pack: string, type: string): string | null {
  const t = USUAL[pack];
  return t ? (t[type] ?? t['']) : null;
}

/** A track's name for people: "R_ByThePeople" → "By the People"; a mod's own ("mod:my-mod/theme") → "theme". */
export function trackName(track: string): string {
  if (track.startsWith('mod:')) return track.slice(track.lastIndexOf('/') + 1);
  const words = track.replace(/^(R|S|TNL)_/, '').replace(/_Loop$/, '').replace(/([a-z])([A-Z0-9])/g, '$1 $2').split(' ');
  const small = new Set(['the', 'of', 'in', 'into', 'and', 'a', 'to', 'on', 'for', 'by']);
  return words.map((w, i) => i > 0 && small.has(w.toLowerCase()) ? w.toLowerCase() : w).join(' ');
}

/** The track a conversation plays: a name, 'stop' for silence, or null when it plays nothing of its own (the map's
 *  music goes on, as in every conversation of an older project: one saved before the field existed has none). */
export function conversationTrack(music: string | undefined, pack: string, type: string): string | 'stop' | null {
  const m = (music ?? '').trim();
  if (!m || m === MUSIC_KEEP) return null;
  if (m === MUSIC_SILENCE) return 'stop';
  if (m === MUSIC_USUAL) return usualMusic(pack, type);
  return m;
}

/** The instruction that starts a conversation's music, as the game's own conversations write it; null for none. */
export function musicInstruction(music: string | undefined, pack: string, type: string): string | null {
  const t = conversationTrack(music, pack, type);
  if (t === null) return null;
  return t === 'stop' ? 'StopMusic();' : `PlayMusic(${JSON.stringify(t)}, ${JSON.stringify(t + '_Loop')});`;
}
