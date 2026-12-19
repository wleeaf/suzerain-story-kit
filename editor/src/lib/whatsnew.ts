// What each Story Kit release brings, shown on the Set up page when the game's kit is older (no trip to GitHub).
// Add an entry for every release, newest first, in plain words for players and writers. CHANGELOG.md has the full list.

import { compareVersions, KIT_VERSION } from './kitversion.ts';

export interface Release { version: string; players: string[]; writers: string[] }

export const RELEASES: Release[] = [
  {
    version: '0.3.0',
    players: [
      'Story mods can play their own music and sounds, add chapters with chapter cards, new characters, keepsakes in the Collections and stats in the top bar.',
      'Mods can change the game’s own conversations, decrees, decisions, bills, wars and starting numbers.',
      'A mod’s texts show in your game language when the mod brings a translation.',
      'The Neutral Lens works as well as Kingdom of Rizia.',
      'A mod can say which Story Kit it needs. When your kit is too old for it, the main menu tells you which version to get, instead of running the mod half-working.',
      'Fixes: top-bar lines count every turn, top-bar stats are kept in saves, mod keepsakes show as cards, and the war map’s turn counter follows the operation’s turn limit.',
      'Mods made for 0.1.0, such as The Zille War 2.0.1, load as before.',
    ],
    writers: [
      'A new layout: search over everything (Ctrl K), undo and redo, and Download and Test in game always at the top.',
      'Conversations as a numbered table of lines, and every line of the game’s own conversations can be edited.',
      'Forms for decisions, bills, choice panels, journal entries, characters, map places, cabinet posts, starting values and the game’s own war operations.',
      'Step-by-step tasks for common jobs: a new conversation or character, a news article, a new turn with its chapter card, remembering a choice and reacting to it later.',
      'Music and sounds, and Translations, each on a page of their own.',
    ],
  },
];

/** The releases newer than `from`, up to this editor's Story Kit, newest first. */
export function newSince(from: string): Release[] {
  return RELEASES.filter(r => compareVersions(r.version, from) > 0 && compareVersions(r.version, KIT_VERSION) <= 0);
}
