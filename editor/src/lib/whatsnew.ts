// What each Story Kit release brings, shown on the Set up page when the game's kit is older (no trip to GitHub).
// Add an entry for every release, newest first, in plain words for players and writers. CHANGELOG.md has the full list.

import { compareVersions, KIT_VERSION } from './kitversion.ts';
import { CODE_GUIDE } from './code.ts';

/** `links`: further reading, shown under the writers' list. */
export interface Release { version: string; players: string[]; writers: string[]; links?: { text: string; href: string }[] }

export const RELEASES: Release[] = [
  {
    version: '0.7.0',
    players: [
      'Mods can move the lines and answers of the game’s own conversations. Mods that do need this Story Kit.',
      'A mod that changes how a conversation begins no longer risks starting it at the wrong line.',
    ],
    writers: [
      'Drag the game’s own lines and answers to a new place in their conversation, or use “Move it…”. What you added to a line goes with it, and “Back to where the game has it” undoes the move.',
      'Drag your own lines, choices, tests and options too, and drop them into an empty “Otherwise”.',
      'A new step goes right under the row you selected.',
    ],
  },
  {
    version: '0.6.3',
    players: [
      'A bug-fix release. A mod’s C# code can no longer close the game when it fails, and what a mod keeps in one campaign never leaks into another.',
      'Wars in The Neutral Lens are kept in saves, and what a mod does when a city falls happens once, also after loading.',
      'Older mods (SMK, BepInEx) load more reliably.',
    ],
    writers: [
      'Decision options can be reworded: a game text edit lists them beside the decision’s own text.',
      '“Try it” follows the game’s own rules for menus, exits and loops, so what you play there is what players get.',
      'Renaming something follows into new turns, war maps and translations.',
      'Edits of one line work together: jumps, added lines and lines taken out no longer cancel each other.',
    ],
  },
  {
    version: '0.6.2',
    players: [
      'Wars on the war map now play in Sordland and The Neutral Lens too: the kit lays out Rizia’s war table (the Pales map and its army) for them.',
    ],
    writers: [
      '“New war on a map” works in every story.',
      'Game conversations read in the game’s order: a menu’s choices together with their replies, then the conversation going on. Click a line you played in “Try it” to find it in the list.',
      'Step-by-step wizards open as a page, like the rest of the editor.',
    ],
  },
  {
    version: '0.6.1',
    players: [
      'War maps keep their cities after Load Last Checkpoint: a mod’s cities no longer turn into bare shadows, and the map keeps following the cities you take.',
      'A mod’s own soldiers get the mountain and fort bonuses the game gives its own.',
    ],
    writers: [
      'Translators can collect the game’s menus, buttons and labels by playing: put an empty file named .interface-texts into StoryMods, and the kit lists every interface text your translation doesn’t cover yet in interface-texts.txt.',
      'War playtests are repeatable (seeded dice) and can script a war turn by turn: deployment, moves, air strikes, air support and checkpoints.',
    ],
  },
  {
    version: '0.6.0',
    players: [
      'Mods made for MelonLoader, BepInEx and the Suzerain Modding Kit run as they are: put the mod’s files into StoryMods and start the game. Don’t install MelonLoader or BepInEx; the kit stands in for them.',
      'Tested with the original downloads of Suzerain Unbound, More Decree Slots, Skip Splash, Early MFI Loan, Better Call Beatrice, Investigate Everyone and Reason About Reforms, next to The Zille War.',
      'Mods made for Suzerain 3.1 with the Suzerain Modding Kit play on 4.0, and what they keep is saved in your save.',
      'If one of these mods goes wrong, the kit logs it under the mod’s name and the game goes on.',
      'Mods made for 0.5.0 and older load as before.',
    ],
    writers: [
      'Mods made for MelonLoader, BepInEx or the Suzerain Modding Kit no longer need porting to run; port one into this editor when you want to change it (the porting guide shows how).',
    ],
    links: [{ text: 'Other loaders’ mods in the Story Kit', href: 'https://github.com/wleeaf/suzerain-story-kit/blob/main/docs/other-mods.md' }],
  },
  {
    version: '0.5.0',
    players: [
      'Translations into any language: a translation mod can put the game into a language it doesn’t have, such as Italian or Arabic, with its story, records and menus. Install it and the game shows it.',
      'Arabic and other right-to-left languages are laid out from the right, with their letters joined.',
      'A text the game has rewritten since a translation was made shows in English rather than as a translation of the old words.',
      'Translations and portrait packs made by overwriting the game’s files can be turned into story mods that survive game updates.',
      'Mods made for 0.4.0 and older load as before.',
    ],
    writers: [
      'A story mod can translate the game’s menus by their English words, and bring its own font for a script the game lacks.',
    ],
  },
  {
    version: '0.4.0',
    players: [
      'Story mods can carry code: the kit compiles it when the game starts, so mods can do what their rules alone can’t, like a loan that grows every turn or a key that opens a panel.',
      'A mod with code can ask you for settings (a number, an on or off switch). They are kept per player in StoryMods/.settings, and a mod update never overwrites them.',
      'A mod’s code is fenced: if it goes wrong, the kit switches that mod’s code off for the session and the game and other mods go on. Code that doesn’t compile is listed in the main menu’s load report.',
      'Mods made for 0.3.0 and 0.1.0 load as before.',
    ],
    writers: [
      'A Code page for your mod’s C#: add files from a template, edit them with indentation that keeps up, and see missing braces before you start the game. The download carries the code; opening a mod’s folder again reads it back.',
      'The Story Kit API at a glance on the Code page: the story’s events, variables, the game’s script, saved data, settings and keys.',
    ],
    links: [{ text: 'The guide to code in a story mod', href: CODE_GUIDE }],
  },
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
