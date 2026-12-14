// The lessons. Text uses **bold** and `code`; scenes are small mock-ups of how something looks in the game.
import { type Conversation, type Item, type Mod, type Block, keyFor, newConversation, uid, modSet } from './model.ts';
import { MORE_LESSONS } from './lessons-more.ts';

export type SceneLine = { who: string; text: string } | { choices: string[]; picked?: number } | { note: string };
export type LBlock =
  | { p: string }
  | { h: string }
  | { steps: string[] }
  | { tip: string }
  | { warn: string }
  | { scene: SceneLine[] }
  | { terms: [string, string][] };

export interface Lesson {
  id: string;
  title: string;
  minutes: number;
  summary: string;
  body: LBlock[];
  /** Adds a finished example of the lesson to the mod: a conversation (`make`), or conversations and items (`build`,
   *  which may also add memory items to the mod). The first thing made is opened. */
  tryIt?: { label: string; make?: (mod: Mod) => Conversation; build?: (mod: Mod) => { conversations?: Conversation[]; items?: Item[] } };
}

// --- helpers for examples (Rizia: Hugo Toras, Porte Drazon, turn 1) ---
const line = (speaker: string, text: string): Block => ({ t: 'line', id: uid(), speaker, text });
const HUGO = 'Hugo Toras', NARRATOR = 'Narrator';
function conv(mod: Mod, title: string, body: Block[]): Conversation {
  const c = newConversation(keyFor(mod, title));
  let n = 2;
  while (mod.conversations.some(o => o.key === c.key)) c.key = keyFor(mod, title) + n++;
  c.title = title;
  c.subtitle = 'Palas Rezna';
  c.type = 'Personal';
  c.token = 'Rizia_City_PorteDrazon';
  c.placement = { mode: 'with', fragment: 'Turn01_A_TorasPoliticalOverview' };
  c.body = body;
  return c;
}
function memory(mod: Mod, short: string, type: 'Boolean' | 'Integer', description: string): string {
  const name = `${modSet(mod)}.${short}`;
  if (!mod.variables.some(v => v.name === name))
    mod.variables.push({ name, type, value: type === 'Boolean' ? 'False' : '0', description });
  return name;
}

export const LESSONS: Lesson[] = [
  {
    id: 'basics',
    title: 'How story mods work',
    minutes: 3,
    summary: 'What a mod is, where it lives, and the few words you need.',
    body: [
      { p: 'Suzerain tells its story through **conversations**, **decisions**, **news** and more. A story mod adds new pieces to that story, and can change the game’s own. With this kit you can add conversations, decisions, bills, decrees, news, reports, codex entries, places on the map, wars and endings. The first lessons teach conversations; then there is one lesson for each kind of content.' },
      { p: 'Your mod is just a **folder**. You make it here, download it, and put it in the game’s `StoryMods` folder. Every time the game starts, the Story Kit runtime reads that folder and adds your pieces to the story, as if they had always been there.' },
      { tip: '**Nothing in the game itself is changed.** To remove a mod, delete its folder from `StoryMods`. The game is back to normal the next time it starts.' },
      { h: 'Words you will see' },
      { terms: [
        ['Conversation', 'A scene where characters talk and the player picks answers. Players open it from the map.'],
        ['Line', 'One thing a character says.'],
        ['Choice', 'A moment where the player picks what to say or do.'],
        ['Memory', 'Things your story remembers, like “the player trusted Hugo” (yes or no) or “favours owed” (a number).'],
        ['Rule', 'A test like “only if Budget is at least 3”. Rules decide what the player can see.'],
        ['Turn and step', 'The game moves forward in turns. Each turn has a few steps, and each step opens a few things on the map.'],
        ['Map place', 'Where a conversation’s icon sits on the map, such as a city or a building.'],
      ] },
      { p: 'The next lesson writes your first conversation. It takes about five minutes.' },
    ],
  },
  {
    id: 'first',
    title: 'Write your first conversation',
    minutes: 5,
    summary: 'Create a conversation, choose who speaks, and play it right here.',
    body: [
      { p: 'A conversation is a list of **lines**. Each line has a **speaker** and the words they say. Lines play from top to bottom.' },
      { scene: [
        { who: 'Narrator', text: 'Hugo was waiting in the library, a glass of brandy in his hand.' },
        { who: 'Hugo Toras', text: '“Romus. Sit with me a moment.”' },
      ] },
      { h: 'Do it yourself' },
      { steps: [
        'Open **Write** in the top bar and click **New conversation**.',
        'Type a **title**. Players see it when they open the conversation.',
        'In the first line, click the **speaker** box and type “Hugo”. Pick **Hugo Toras** from the list.',
        'Type what he says in the big box next to it.',
        'Click **Add a line** to add more. Use **Narrator** for descriptions of what happens.',
        'Click **Play** in the right panel to read it back, the way the game will show it.',
      ] },
      { tip: 'Put spoken words in quotation marks, “like this”, and leave descriptions without them. That’s how the game writes its own lines.' },
      { p: 'Your work saves automatically in this browser as you type.' },
    ],
    tryIt: {
      label: 'Add this example to my mod',
      make: mod => conv(mod, 'A Quiet Word', [
        line(NARRATOR, 'Hugo was waiting in the library, a glass of brandy in his hand.'),
        line(HUGO, '“Romus. Sit with me a moment.”'),
        line(HUGO, '“The coronation went well. Now the real work begins.”'),
      ]),
    },
  },
  {
    id: 'choices',
    title: 'Let the player answer',
    minutes: 5,
    summary: 'Add a choice, write the options, and give each one its own reply.',
    body: [
      { p: 'A **choice** stops the conversation and shows the player a few options. The text of each option is what the player clicks.' },
      { scene: [
        { who: 'Hugo Toras', text: '“Do you trust me, Romus?”' },
        { choices: ['“With my life, Uncle.”', '“I trust no one.”'] },
      ] },
      { h: 'Do it yourself' },
      { steps: [
        'Below a line, click **Add a choice**. It starts with two options.',
        'Write the text of each option.',
        'Under an option, click **Add a line** to write what happens if the player picks it. For example, Hugo’s reply.',
        'Lines you add **below the whole choice** play after any option, so the conversation can come back together.',
      ] },
      { scene: [
        { who: 'Hugo Toras', text: '“Do you trust me, Romus?”' },
        { choices: ['“With my life, Uncle.”', '“I trust no one.”'], picked: 0 },
        { who: 'You', text: '“With my life, Uncle.”' },
        { who: 'Hugo Toras', text: '“Then we will get along.”' },
      ] },
      { tip: 'When the player picks an option, their character says it out loud. To have them say something different from the option text, open **More options** and fill in “Your character says”.' },
    ],
    tryIt: {
      label: 'Add this example to my mod',
      make: mod => conv(mod, 'A Question of Trust', [
        line(HUGO, '“Do you trust me, Romus?”'),
        { t: 'choice', id: uid(), options: [
          { id: uid(), menu: '“With my life, Uncle.”', text: '', cond: '', effects: '', body: [line(HUGO, '“Then we will get along.”')] },
          { id: uid(), menu: '“I trust no one.”', text: '', cond: '', effects: '', body: [line(HUGO, '“A wise answer. Your father would have said the same.”')] },
        ] },
        line(NARRATOR, 'He poured himself another glass.'),
      ]),
    },
  },
  {
    id: 'memory',
    title: 'Make the story remember',
    minutes: 5,
    summary: 'Create memory items and change them when the player chooses.',
    body: [
      { p: 'Choices matter when the story remembers them. **Memory** is a list of things your mod keeps track of. Each item is either:' },
      { terms: [
        ['Yes or no', 'For things that happened or not. “Trusted Hugo”, “Met the bishop”.'],
        ['A number', 'For things that add up. “Favours owed”, “Times you lied”.'],
      ] },
      { p: 'Memory is saved with the player’s game, so it lasts until the end of the campaign.' },
      { h: 'Do it yourself' },
      { steps: [
        'In **Write**, open **Story memory** at the bottom of the list on the left and click **+ Add a yes/no item** (or **+ Add a number**).',
        'Give it a short name without spaces, like `TrustedHugo`.',
        'Go back to your conversation. On an option, open **More options**.',
        'Under **When picked, change memory**, click **Add a change**, pick `TrustedHugo` and set it to **yes**.',
      ] },
      { tip: 'Start values: yes/no items start as **no**, numbers start at **0**, unless you change it on the Memory page.' },
    ],
    tryIt: {
      label: 'Add this example to my mod',
      make: mod => {
        const m = memory(mod, 'TrustedHugo', 'Boolean', 'The king told Hugo he trusts him.');
        return conv(mod, 'Trust and Brandy', [
          line(HUGO, '“Do you trust me, Romus?”'),
          { t: 'choice', id: uid(), options: [
            { id: uid(), menu: '“With my life, Uncle.”', text: '', cond: '', effects: `${m} = true;`, body: [line(HUGO, '“I will remember that.”')] },
            { id: uid(), menu: '“I trust no one.”', text: '', cond: '', effects: '', body: [line(HUGO, '“Neither do I.”')] },
          ] },
        ]);
      },
    },
  },
  {
    id: 'rules',
    title: 'React to what happened before',
    minutes: 6,
    summary: 'Use rules to show different lines, or hide options, based on memory.',
    body: [
      { p: 'A **rule** is a test, like “TrustedHugo is yes”. There are two places to use rules.' },
      { h: '1. Different lines for different players' },
      { p: 'Add an **Only if** step. The lines inside **Only if** play when the rule is true. The lines under **Otherwise** play when it isn’t.' },
      { scene: [
        { note: 'Only if TrustedHugo is yes' },
        { who: 'Hugo Toras', text: '“You trusted me once. Trust me again.”' },
        { note: 'Otherwise' },
        { who: 'Hugo Toras', text: '“I know you don’t trust me. Hear me out anyway.”' },
      ] },
      { h: '2. Options only some players see' },
      { p: 'On any option, open **More options** and add a rule under **Show this option only if**. Players who don’t pass the rule never see that option.' },
      { h: 'Testing a rule' },
      { p: 'In the **Play** panel, click **Starting values** to choose what memory holds before you play. Set `TrustedHugo` to yes, play, then set it to no and play again.' },
      { tip: 'You can combine tests: “Budget is at least 3 **and** TrustedHugo is yes”. Use **Add a test** inside a rule.' },
    ],
    tryIt: {
      label: 'Add this example to my mod',
      make: mod => {
        const m = memory(mod, 'TrustedHugo', 'Boolean', 'The king told Hugo he trusts him.');
        return conv(mod, 'Hugo Returns', [
          { t: 'if', id: uid(), cond: `${m} == true`,
            then: [line(HUGO, '“You trusted me once, Romus. Trust me again.”')],
            else: [line(HUGO, '“I know you don’t trust me. Hear me out anyway.”')] },
          line(HUGO, '“The council meets tomorrow. Be ready.”'),
        ]);
      },
    },
  },
  {
    id: 'world',
    title: 'Use the game’s own numbers',
    minutes: 6,
    summary: 'Read and change Authority, Budget and more, like the game’s own events do.',
    body: [
      { p: 'Your mod can read and change the game’s own state, not just your memory items. In Rizia, the three numbers at the top of the screen are:' },
      { terms: [
        ['`RiziaDLC.Resources_Authority`', 'Authority, the crown icon.'],
        ['`RiziaDLC.Resources_Budget`', 'Budget, the ticket icon.'],
        ['`RiziaDLC.Resources_Energy`', 'Energy, the lightning icon.'],
      ] },
      { p: 'Pick them the same way you pick memory items: start typing “Budget” in a rule or change, and the list shows matching game values with their descriptions.' },
      { h: 'A choice that costs something' },
      { steps: [
        'Add an option such as “Pay for the festival”.',
        'Under **Show this option only if**, add the test: `Resources_Budget` **is at least** 2.',
        'Under **When picked, change memory**, add: `Resources_Budget` **subtract** 2.',
      ] },
      { scene: [
        { who: 'Hugo Toras', text: '“The people expect a festival.”' },
        { choices: ['“Then they shall have one.”  (costs 2 Budget)', '“The treasury comes first.”'] },
      ] },
      { warn: 'Change the game’s numbers with care. A big change can break the balance of the story. Look at how much the game’s own choices give and take: usually 1 to 3.' },
      { tip: 'The game has about 17,000 values. Most are yes/no flags that record what happened in its story, such as which decisions you made. Search for words like “Accepted”, “Decision” or a character’s name.' },
    ],
    tryIt: {
      label: 'Add this example to my mod',
      make: mod => conv(mod, 'A Festival for Porte Drazon', [
        line(HUGO, '“The people expect a festival, Romus. It would cost us.”'),
        { t: 'choice', id: uid(), options: [
          { id: uid(), menu: '“Then they shall have one.”', text: '', cond: 'RiziaDLC.Resources_Budget >= 2', effects: 'RiziaDLC.Resources_Budget -= 2;\nRiziaDLC.Resources_Authority += 1;', body: [line(HUGO, '“They will cheer your name.”')] },
          { id: uid(), menu: '“The treasury comes first.”', text: '', cond: '', effects: '', body: [line(HUGO, '“Prudent. Not popular, but prudent.”')] },
        ] },
      ]),
    },
  },
  {
    id: 'placing',
    title: 'Decide when and where it happens',
    minutes: 5,
    summary: 'Put your conversation in a turn and on the map, so players find it.',
    body: [
      { p: 'A conversation only comes up in the game if you tell the game **when** and **where**.' },
      { h: 'When: turns and steps' },
      { p: 'The game moves forward in **turns**. Each turn has a few **steps**. In each step, a few things open up on the map: conversations, decisions, news. The player does them, then the game moves to the next step.' },
      { p: 'In **When and where**, pick one of the game’s own events, then choose:' },
      { terms: [
        ['At the same time as', 'Your conversation opens in the same step as that event. This is the easiest choice.'],
        ['Right before / right after', 'The game adds a new step just for your conversation, before or after that event’s step.'],
      ] },
      { h: 'Where: the map' },
      { p: 'Pick a **map place**, such as a city. Your conversation’s icon appears there. Players click it to start the conversation.' },
      { h: 'Only for some players' },
      { p: 'Under **Only available if**, add a rule. If it isn’t true when the step comes, your conversation doesn’t appear at all.' },
      { h: 'More than once' },
      { p: 'A council that meets every turn says the same kind of thing each time. Under **It comes up again**, add another time: it gets its own title, moment, map place and rule, and opens the same lines. Rules inside the lines can tell the times apart.' },
      { warn: 'To see a new conversation, start a **new campaign**, or load a save from **before** the turn where you placed it. A save from after that point has already passed it.' },
    ],
  },
  {
    id: 'menus',
    title: 'Question menus',
    minutes: 4,
    summary: 'Let the player ask several questions in any order, then leave.',
    body: [
      { p: 'Suzerain often lets you ask a character several things. After each answer you come back to the same menu, until you choose to leave.' },
      { scene: [
        { who: 'Hugo Toras', text: '“Ask what you want.”' },
        { choices: ['“How is the army?”', '“And the church?”', '“That is all.”'] },
      ] },
      { steps: [
        'Add a choice and tick **Come back to this menu after each answer**.',
        'On each question, tick **Only once**, so it disappears after it has been asked.',
        'On the way out (“That is all.”), tick **Leaves the menu**. Every question menu needs one, or the player is stuck.',
      ] },
    ],
    tryIt: {
      label: 'Add this example to my mod',
      make: mod => conv(mod, 'Questions for Hugo', [
        line(HUGO, '“Ask what you want.”'),
        { t: 'choice', id: uid(), repeat: true, options: [
          { id: uid(), menu: '“How is the army?”', text: '', cond: '', effects: '', once: true, body: [line(HUGO, '“Loyal. For now.”')] },
          { id: uid(), menu: '“And the church?”', text: '', cond: '', effects: '', once: true, body: [line(HUGO, '“Restless, as always.”')] },
          { id: uid(), menu: '“That is all.”', text: '', cond: '', effects: '', leave: true, body: [] },
        ] },
        line(HUGO, '“Good night, Romus.”'),
      ]),
    },
  },
  {
    id: 'testing',
    title: 'Play it in the game',
    minutes: 5,
    summary: 'Download your mod, put it in the right folder, and check that it loaded.',
    body: [
      { p: 'The **Test in game** page walks you through it. In short:' },
      { steps: [
        'Fix anything listed under **Problems** in the editor (red items first).',
        'Download your mod as a zip.',
        'Unzip it into `Suzerain/StoryMods`, so you get `StoryMods/your-mod/mod.json`.',
        'Start the game and begin a **new campaign** of the story you wrote for.',
        'Play to the turn where you placed your conversation and look for its icon on the map.',
      ] },
      { p: 'Each time the game starts, it writes `StoryMods/load-report.json`. The **Test in game** page can read that file and tell you in plain words whether your mod loaded and what went wrong.' },
    ],
  },
  {
    id: 'limits',
    title: 'What you can make today',
    minutes: 2,
    summary: 'What the kit supports, and what it can’t do.',
    body: [
      { h: 'You can' },
      { steps: [
        'Write conversations with any character and the Narrator, with choices, question menus, memory and rules.',
        'Add decisions, bills, choice panels, decrees, news articles, newspapers, reports and letters.',
        'Add codex entries, situations and policies, resource lines and lasting changes.',
        'Add places to the map and statuses on them, and change how foreign countries feel about you.',
        'Put your scenes anywhere in the turns, and in order within a step.',
        'Change the game’s own conversations, texts and decrees, without copying them.',
        'Write wars: on the war table (with your own units and maps) or told in decisions.',
        'Add endings: a last scene, epilogue lines with pictures, and summary lines.',
        'Use your own pictures.',
      ] },
      { h: 'Not yet' },
      { steps: [
        'New characters with portraits and voices.',
        'Whole new stories with their own map.',
        'New kinds of panels or buttons the game doesn’t have.',
      ] },
      { p: 'Mods you make today keep working as the kit grows.' },
      { tip: 'For experienced modders: every rule and change can also be written as code, using the game’s own notation and its functions. Click **Write as code** in a rule or change.' },
    ],
  },
];

// The lessons for every other kind of content come after the conversation lessons, before testing and limits.
{
  const at = LESSONS.findIndex(l => l.id === 'testing');
  LESSONS.splice(at, 0, ...MORE_LESSONS);
}

export const lessonById = (id: string) => LESSONS.find(l => l.id === id);

/** A tiny formatter for lesson text: escapes HTML, then **bold** and `code`. */
export function md(s: string): string {
  const esc = s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  return esc.replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/`(.+?)`/g, '<code>$1</code>');
}
