// The search in the top bar (Ctrl K): everything in the mod (by title and by every text it holds), the editor's
// pages, the lessons, the help topics, and "New …" for every kind of content.
import type { Mod } from './model.ts';
import { TYPES, searchText } from './types/index.ts';
import { LESSONS } from './lessons.ts';
import { hasNarration, isNarration } from './kinds.ts';
import { WIZARDS } from './wizards/index.ts';

export type Group = 'In your mod' | 'Pages' | 'Step by step' | 'New' | 'Lessons' | 'Help';
export interface Hit {
  group: Group;
  title: string;
  /** small text after the title: the kind of item, the page's purpose */
  detail: string;
  /** where it goes (a hash route), or what it does */
  href?: string;
  run?: string;
}

/** The editor's pages. */
const PAGES: [string, string, string][] = [
  ['Start', '#/', 'What do you want to do?'],
  ['Your mod: overview', '#/write', 'Name, story, problems, download'],
  ['Contents', '#/contents', 'Everything in your mod, to filter, sort and open'],
  ['Problems', '#/write/problems', 'What to fix before the game can load it all'],
  ['Story memory', '#/write/memory', 'Yes/no items, numbers and texts your mod remembers'],
  ['Music and sounds', '#/write/audio', 'Your own tracks and sound effects'],
  ['Translations', '#/write/translations', 'Your texts in other languages'],
  ['New war (wizard)', '#/write/war', 'A war operation with its map, step by step'],
  ['New war told in decisions', '#/write/narrativewar', 'A war as a chain of map decisions'],
  ['Set up', '#/setup', 'Install the kit, connect the game'],
  ['Learn', '#/learn', 'Short lessons'],
  ['Test in game', '#/test', 'Download, install, check'],
  ['Help', '#/help', 'How to, words, questions'],
];

/** The topics of the Help page (pages/Help.svelte gives each section the id help-<id>). */
export const HELP_TOPICS: [string, string][] = [
  ['get-step-by-step-help-with-a-task', 'How do I get step-by-step help with a task?'],
  ['make-something-happen-on-a-certain-turn', 'How do I make something happen on a certain turn?'],
  ['react-to-a-decree-the-player-signed', 'How do I react to a decree the player signed?'],
  ['read-or-change-authority-budget-or-energ', 'How do I read or change Authority, Budget or Energy?'],
  ['change-a-line-of-one-of-the-games-conver', 'How do I change a line of one of the game’s conversations?'],
  ['add-an-answer-to-one-of-the-games-menus', 'How do I add an answer to one of the game’s menus?'],
  ['find-a-character-place-or-game-value', 'How do I find a character, place or game value?'],
  ['use-my-own-music-or-sounds', 'How do I use my own music or sounds?'],
  ['put-my-mod-in-the-game-and-test-it', 'How do I put my mod in the game and test it?'],
  ['where-is-the-game-folder', 'Where is the game folder?'],
  ['does-it-work-on-a-mac', 'Does it work on a Mac?'],
  ['how-do-i-turn-mods-off', 'How do I turn mods off?'],
  ['where-is-my-work-saved', 'Where is my work saved?'],
  ['can-i-work-on-two-mods', 'Can I work on two mods?'],
  ['the-game-updated-and-my-lists-look-wrong', 'The game updated and my lists look wrong.'],
  ['my-conversation-doesnt-appear', 'My conversation doesn’t appear.'],
  ['can-i-break-my-saves', 'Can I break my saves?'],
  ['is-this-made-by-torpor-games', 'Is this made by Torpor Games?'],
];

const norm = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[’‘]/g, "'");

/** How well a title matches: 3 starts with the query, 2 a word starts with it, 1 contains it, 0 not at all. */
function score(title: string, q: string): number {
  const t = norm(title);
  if (t.startsWith(q)) return 3;
  if (t.includes(' ' + q) || t.includes('(' + q)) return 2;
  return t.includes(q) ? 1 : 0;
}

/** Everything that matches the query, best first within each group; an empty query lists the mod and the pages. */
export function search(mod: Mod, query: string, limit = 60): Hit[] {
  const q = norm(query.trim());
  const out: (Hit & { s: number })[] = [];
  const add = (h: Hit, text = '') => {
    if (!q) { out.push({ ...h, s: 1 }); return; }
    let s = score(h.title, q) * 2 || score(h.detail, q);
    if (!s && text && text.includes(q)) s = .5;
    if (s) out.push({ ...h, s });
  };
  mod.conversations.forEach((c, i) => add({ group: 'In your mod', title: c.title || 'Untitled', detail: isNarration(c) ? 'Narration event' : 'Conversation', href: `#/write/${i}` },
    q ? norm(JSON.stringify(c)) : ''));
  for (const it of mod.items) {
    const ty = TYPES.find(t => t.id === it.type);
    add({ group: 'In your mod', title: it.title || 'Untitled', detail: ty ? ty.label[0].toUpperCase() + ty.label.slice(1) : it.type, href: `#/write/item/${it.id}` }, q ? norm(searchText(it)) : '');
  }
  for (const [title, href, detail] of PAGES) add({ group: 'Pages', title, detail, href });
  for (const w of WIZARDS) add({ group: 'Step by step', title: w.what, detail: w.how, run: `wizard:${w.id}` });
  if (q) {
    add({ group: 'New', title: 'New conversation', detail: 'People talk, the player answers', run: 'new:conversation' });
    if (hasNarration(mod.pack)) add({ group: 'New', title: 'New narration event', detail: 'A scene told as prose', run: 'new:narration' });
    for (const ty of TYPES) add({ group: 'New', title: `New ${ty.label}`, detail: ty.plural, run: `new:${ty.id}` });
    for (const l of LESSONS) add({ group: 'Lessons', title: l.title, detail: `${l.minutes} min`, href: `#/learn/${l.id}` }, norm(l.summary));
    for (const [id, title] of HELP_TOPICS) add({ group: 'Help', title, detail: 'Help', href: `#/help/${id}` });
  }
  const order: Group[] = ['In your mod', 'Pages', 'Step by step', 'New', 'Lessons', 'Help'];
  return out
    .sort((a, b) => order.indexOf(a.group) - order.indexOf(b.group) || b.s - a.s)
    .slice(0, limit)
    .map(({ s: _s, ...h }) => h);
}
