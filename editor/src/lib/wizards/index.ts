// The wizards: short guided dialogs that ask plain questions, then make or change the right items with the editor's own
// forms (lib/wizards/common.ts) and open the result in the editor. The start screen lists them, and so does the search.
import type { GameIndex } from '../gameindex.ts';
import { ofStory } from '../types/schema.ts';
import { storyName } from '../gameindex.ts';
import { statsOf } from './common.ts';

export interface WizardDef {
  id: string;
  /** What the writer wants to do, as they would say it. */
  what: string;
  /** One line under it. */
  how: string;
  /** 'start': one of the start screen's tasks; 'more': a bigger job that makes several things at once. */
  group: 'start' | 'more';
  icon: string;
  /** Why the story can't have it (The Neutral Lens has no newspapers), or null. Without a game index nothing is
   *  ruled out: the wizard says what it needs. */
  missing?: (ix: GameIndex | null, pack: string) => string | null;
}

const none = (ix: GameIndex | null, pack: string, file: string, what: string) =>
  ix && !ofStory(ix, file, pack).length ? `${storyName(ix, pack)} has no ${what}.` : null;

export const WIZARDS: WizardDef[] = [
  { id: 'rewrite', group: 'start', what: 'Rewrite something in the game', how: 'The words of a news article, report, decision, codex entry or any other text the game already has',
    icon: 'M3 13l.5-2.5L10.5 3.5l2 2-7 7z M9 5l2 2' },
  { id: 'conversation', group: 'start', what: 'Add a new conversation', how: 'People talk, the player answers. Pick who, when and where',
    icon: 'M2.5 3.5h11v7h-6l-3 2.5v-2.5h-2z' },
  { id: 'news', group: 'start', what: 'Publish a news article', how: 'In one of the story’s newspapers, on a turn or after something happened',
    icon: 'M2.5 3.5h9v9h-9z M11.5 5.5h2v6a1 1 0 0 1-2 0 M4.5 6h5 M4.5 8.5h5 M4.5 11h3',
    missing: (ix, pack) => none(ix, pack, 'NewsCategoryData', 'newspapers') },
  { id: 'gameconv', group: 'start', what: 'Change a game conversation', how: 'Replace a line, add lines after it, or show it only sometimes',
    icon: 'M2.5 3.5h11v7h-6l-3 2.5v-2.5h-2z M5.5 6h5 M5.5 8h3' },
  { id: 'gamerule', group: 'start', what: 'Change how a decree, decision or bill works', how: 'Its wording, and what happens when the player picks it',
    icon: 'M4 2.5h8v11H4z M6 5.5h4 M6 8h4 M6 10.5h2' },
  { id: 'character', group: 'more', what: 'A new character who talks to the player', how: 'Their name, look and portrait, and a conversation with them on a turn you pick',
    icon: 'M8 7.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z M3.5 13.5c.6-2.6 2.3-4 4.5-4s3.9 1.4 4.5 4' },
  { id: 'decision', group: 'more', what: 'A new decision whose choices change the numbers', how: 'A card on the map; each choice raises or lowers what you pick',
    icon: 'M2.5 4h11v9.5h-11z M2.5 7h11 M5.5 2.5v3 M10.5 2.5v3' },
  { id: 'turn', group: 'more', what: 'A new turn with its chapter card', how: 'A title across the screen after one of the game’s turns, and a scene in it',
    icon: 'M2.5 3.5h11v9h-11z M5 6.5h6 M6 9h4' },
  { id: 'menuoption', group: 'more', what: 'Add an option to a game menu or panel', how: 'A new answer in a conversation, a new option on a decision or a choice panel',
    icon: 'M3 4h10 M3 8h10 M3 12h6 M12 10.5v3 M10.5 12h3' },
  { id: 'economy', group: 'more', what: 'Change the economy or the starting numbers', how: 'Start with more or less, or add an income or a cost every turn',
    icon: 'M3 13V8 M6.5 13V5 M10 13V9 M13.5 13V3', missing: (ix, pack) => ix && !statsOf(ix, pack).length && !ix.variables.length ? `${storyName(ix, pack)} keeps no numbers to change.` : null },
  { id: 'remember', group: 'more', what: 'Remember a choice and react to it later', how: 'The story remembers what the player picked; later a news article or a conversation answers it',
    icon: 'M8 2.5v6l3 2 M8 13.5a5.5 5.5 0 1 0 0-11 5.5 5.5 0 0 0 0 11z' },
];

export const wizardById = (id: string) => WIZARDS.find(w => w.id === id);
