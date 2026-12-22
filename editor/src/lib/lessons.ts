// The lessons. Text uses **bold** and `code`, and {mod} / {zip} for the open mod's folder and zip names; scenes are
// small mock-ups of how something looks in the game. The first lessons (`path`) walk a newcomer through making a
// whole mod, from naming it to seeing it in the game; the others teach one thing each.
import { type Conversation, type Item, type Mod, type Block, keyFor, newConversation, uid, modSet } from './model.ts';
import { newItem, typeById } from './types/index.ts';
import { MORE_LESSONS } from './lessons-more.ts';

export type SceneLine = { who: string; text: string } | { choices: string[]; picked?: number } | { note: string };
export type LBlock =
  | { p: string }
  | { h: string }
  | { steps: string[] }
  /** A numbered list that isn't something to do (the steps a following lesson leaves out). */
  | { list: string[] }
  | { tip: string }
  | { warn: string }
  | { scene: SceneLine[] }
  | { terms: [string, string][] }
  /** What the writer should see now, after the steps above. */
  | { see: string }
  /** Steps that differ by the writer's computer; the lesson shows the ones for the system chosen in Set up. */
  | { platform: { windows: string[]; linux: string[] } };

export interface Lesson {
  id: string;
  title: string;
  minutes: number;
  summary: string;
  /** One of the lessons of “Your first mod, step by step”. */
  path?: boolean;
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

/** The example of the first lessons: Hugo offers a loan from his family. `budget` adds +5 Budget to the first answer,
 *  `news` an article it publishes. */
function loan(mod: Mod, title: string, budget: boolean, news?: Item): Conversation {
  const effects = [budget ? 'RiziaDLC.Resources_Budget += 5;' : '', news ? `EnableNews("${news.key}");` : ''].filter(Boolean).join('\n');
  const c = conv(mod, title, [
    line(NARRATOR, 'Hugo was waiting in the library, a glass of brandy in his hand.'),
    line(HUGO, '“Romus. The treasury is thin. My family could lend the Crown some money.”'),
    { t: 'choice', id: uid(), options: [
      { id: uid(), menu: '“Yes, Uncle. We need it.”', text: '', cond: '', effects, body: [line(HUGO, '“Good. I will arrange it.”')] },
      { id: uid(), menu: '“No. The Crown manages alone.”', text: '', cond: '', effects: '', body: [line(HUGO, '“As you wish. The offer stands.”')] },
    ] },
    line(NARRATOR, 'He poured himself another glass.'),
  ]);
  c.subtitle = 'Palas Rezna';
  c.type = 'EconomyAndTax';
  return c;
}
/** A news article of the mod, not added to it yet. */
function article(mod: Mod, title: string, text: string): Item {
  return Object.assign(newItem(mod, typeById('news')!, title), { text, newspaper: 'Newspaper_RoyalHerald', publish: 'change' });
}

export const LESSONS: Lesson[] = [
  {
    id: 'basics',
    path: true,
    title: 'How story mods work',
    minutes: 3,
    summary: 'What a mod is, where it lives, and the path the next lessons take.',
    body: [
      { p: 'Suzerain tells its story through **conversations**, **decisions**, **news** and more. A story mod adds new pieces to that story, and can change the game’s own.' },
      { p: 'Your mod is just a **folder**. You make it here, download it, and put it in the game’s `StoryMods` folder. Every time the game starts, the Story Kit reads that folder and adds your pieces to the story, as if they had always been there.' },
      { tip: '**Nothing in the game itself is changed.** To remove a mod, delete its folder from `StoryMods`. The game is back to normal the next time it starts.' },
      { h: 'What the next lessons do' },
      { p: 'They walk you through a whole small mod, in order: Hugo Toras offers the king a loan, the player answers, the Budget goes up and a newspaper reports it. You will:' },
      { list: [
        'Set up the kit and name your mod.',
        'Add a conversation that comes up on the map in turn 1.',
        'Make one answer change the Budget.',
        'Publish a news article when the player picks it.',
        'Check for problems and download the mod.',
        'Put it in the game’s `StoryMods` folder.',
        'Start the game, find your conversation and see the result.',
        'Change it and install it again.',
      ] },
      { tip: 'You can keep a lesson in view while you work: on any lesson, click **Follow along in your mod**. Your mod opens with the lesson’s steps in a bar at the top, one step at a time.' },
      { h: 'Words you will see' },
      { terms: [
        ['Conversation', 'A scene where characters talk and the player picks answers. Players open it from the map.'],
        ['Line', 'One thing a character says.'],
        ['Choice', 'A moment where the player picks what to say or do.'],
        ['Turn and step', 'The game moves forward in turns. Each turn has a few steps, and each step opens a few things on the map.'],
        ['Map place', 'Where a conversation’s icon sits on the map, such as a city.'],
        ['Memory', 'Things the story remembers, like Budget, or “the player trusted Hugo”.'],
        ['Rule', 'A test like “only if Budget is at least 3”. Rules decide what the player can see.'],
      ] },
    ],
  },
  {
    id: 'start',
    path: true,
    title: 'Set up and name your mod',
    minutes: 3,
    summary: 'Connect the game once, then start a mod and give it a name.',
    body: [
      { h: 'Set up, once' },
      { p: 'The editor needs the Story Kit installed in your game, and the game connected here: that is how it knows the characters, places and turns. Do the three steps on **Set up** in the left sidebar; it takes about ten minutes.' },
      { see: 'The status bar at the bottom of the window says **Game connected**, with a green dot.' },
      { h: 'Name your mod' },
      { steps: [
        'Click **Your mod** in the left sidebar.',
        'Under **Name your mod**, type a name, for example “Hugo’s Loan”.',
        'Leave **Story** on **Rizia**. The lessons happen in Rizia.',
      ] },
      { see: 'The top bar shows your mod’s name after **Story Kit**. Below **Name**, the editor shows the folder name it made from it, like `hugos-loan`: that is your mod’s folder in `StoryMods`.' },
      { p: 'Your work saves in this browser by itself as you type. You never need a save button.' },
    ],
  },
  {
    id: 'first',
    path: true,
    title: 'Add a conversation that comes up in the game',
    minutes: 8,
    summary: 'Write a conversation, say when and where it opens, who speaks, and what the player can answer.',
    body: [
      { p: 'A conversation needs three things to come up in the game: **when** it opens (a step of a turn), **where** (its icon’s place on the map), and **what happens** in it (lines and choices).' },
      { scene: [
        { who: 'Narrator', text: 'Hugo was waiting in the library, a glass of brandy in his hand.' },
        { who: 'Hugo Toras', text: '“Romus. The treasury is thin. My family could lend the Crown some money.”' },
        { choices: ['“Yes, Uncle. We need it.”', '“No. The Crown manages alone.”'] },
      ] },
      { h: 'Make it' },
      { steps: [
        'In the left menu, under **Make something**, click **Conversation**. It opens in the middle, its lines as a table; on the right, **Try it** has **Play** and the problems.',
        'At the top, click the title **New conversation** and type “A Loan from the Family” over it. Under it, in the subtitle, type “Palas Rezna”. Players see both on the map.',
      ] },
      { h: 'When and where' },
      { steps: [
        'Click the **When and where** tab. Next to **1. It opens**, click **Choose when**. Leave **at the same time as**.',
        'Click the box next to it and type `turn 1`. Pick **Political Overview with the Grand Vizier** (Turn 1, step 3). Your conversation opens in the same step, early in a new campaign.',
        'In **2. On the map at**, type “Porte” and pick **Porte Drazon**, the capital. Your conversation’s icon appears there.',
        'In **3. Kind**, pick **Economy and taxes**. It sets the icon and its colour.',
      ] },
      { h: 'Who speaks' },
      { steps: [
        'Click the **Lines** tab. **Music**, at the top, says **Usual for its kind**: the game’s usual track for this kind of scene. Leave it.',
        'The first line is ready in the script, as line 1. Click it: you write right there, in the line. Click **Who speaks?**, type “Narrator” and pick it. In **What do they say?**, type “Hugo was waiting in the library, a glass of brandy in his hand.”',
        'Press **Enter**: line 2 starts under it (or click **+ Line** under the line). Pick **Hugo Toras** as the speaker and type his words, in quotation marks: “Romus. The treasury is thin. My family could lend the Crown some money.”',
      ] },
      { h: 'The choice' },
      { steps: [
        'Click **+ Choice** under line 2. It starts with two options, **A** and **B**.',
        'Click option **A** in the script and type “Yes, Uncle. We need it.” right there. Then click option **B** and type “No. The Crown manages alone.”',
        'Click option A in the table, then **+ Line** beside **If picked, then**, right under it, and write Hugo’s reply. Do the same for option B. The replies sit under their options in the table.',
        'On the right, click **Try it**, then **▶ Play**, and read your conversation the way the game shows it. Click **Continue…** to go on, and pick an option.',
      ] },
      { see: '**Try it** plays your lines and shows your two options. Under **Problems in this conversation** it says **No problems found.**' },
      { tip: 'Lines you add **below the whole choice** play after either option, so the conversation comes back together. When the player picks an option, their character says it out loud; to say something else, open **More options** and fill in **Your character says**.' },
    ],
    tryIt: { label: 'Add this conversation to my mod', make: mod => loan(mod, 'A Loan from the Family', false) },
  },
  {
    id: 'effect',
    path: true,
    title: 'Make a choice change something',
    minutes: 4,
    summary: 'When the player picks an answer, raise the Budget, like the game’s own choices do.',
    body: [
      { p: 'Each option can **change** something when the player picks it. In Rizia, the three numbers at the top of the game screen are **Authority** (the crown), **Budget** (the ticket) and **Energy** (the lightning). Your mod can change any of them.' },
      { h: 'Make it' },
      { steps: [
        'Open your conversation: click its title under **Recent** in the left sidebar, or find it on **Contents**, just under the pages.',
        'In the table, click option A (“Yes, Uncle. We need it.”). The inspector on the right edits it.',
        'Under **When picked, change memory**, click **+ Add a change**.',
        'Click the first box, type “Budget” and pick **Budget**, “shown at the top of the screen”.',
        'Leave **goes up by**, and type `5` in the number box.',
      ] },
      { see: 'The option shows the row **Budget · goes up by · 5**, and its row in the table says **Resources Budget +5**. Play it in **Try it** and pick that option: the preview shows a line like **+++ Resources Budget: 8 → 13**.' },
      { warn: 'A big change can break the balance of the story. The game’s own choices usually give or take 1 to 3.' },
      { tip: 'To show the cost or the gain, put it in the option text, like “Yes, Uncle. We need it. (+5 Budget)”. To offer an option only to some players, add a rule under **Show this option only if**, for example **Budget is at least 2**.' },
    ],
    tryIt: { label: 'Add this conversation to my mod', make: mod => loan(mod, 'A Loan for the Treasury', true) },
  },
  {
    id: 'firstnews',
    path: true,
    title: 'Publish a news article as a result',
    minutes: 5,
    summary: 'Write an article and have the player’s answer publish it in the Royal Herald.',
    body: [
      { p: 'A **news article** is printed in one of the story’s newspapers. The player reads it in the game’s news panel. An article of your mod comes out when something publishes it, here the player’s answer.' },
      { h: 'Write the article' },
      { steps: [
        'In the left menu, under **Make something**, open **Press** and click **News article**.',
        'In **1. Headline**, type “Toras Family Lends to the Crown”.',
        'In **2. Text**, write the article. A blank line starts a new paragraph.',
        'In **3. Newspaper**, pick **Royal Herald**.',
        'Leave **5. Published** on **By a change elsewhere (“Publish news article”)**.',
      ] },
      { see: 'The right panel shows a preview of the article. Its problems say that no change publishes it yet: the next steps do that.' },
      { h: 'Publish it from the answer' },
      { steps: [
        'Open your conversation again: click it under **Recent** in the left sidebar.',
        'On option A, under **When picked, change memory**, open the list **+ Add an action…** and pick **Publish news article**.',
        'Click **Pick which one** and pick your article.',
      ] },
      { see: 'Option A has two rows now: **Budget goes up by 5**, and **Publish news article ▸** with your headline. The article’s problem is gone.' },
    ],
    tryIt: {
      label: 'Add this conversation and its article',
      build: mod => {
        const news = article(mod, 'Toras Family Lends to the Crown', 'The Toras family has lent money to the Crown.\n\nThe Grand Vizier calls it an act of loyalty. Others ask what the family wants in return.');
        return { conversations: [loan({ ...mod, items: [...mod.items, news] }, 'A Loan in the News', true, news)], items: [news] };
      },
    },
  },
  {
    id: 'check',
    path: true,
    title: 'Check for problems and download',
    minutes: 3,
    summary: 'Read the problems list, fix what is red, and download your mod as a zip.',
    body: [
      { h: 'Check' },
      { steps: [
        'In the left sidebar, click **Your mod**. The overview of your mod opens. (The status bar at the bottom of the window also counts the problems; click it to jump there.)',
        'Scroll to **Problems**. Red items (●) must be fixed: the game skips those parts. Yellow ones (▲) are worth a look but don’t block anything.',
        'Click the name in front of a problem to open that part of your mod and fix it.',
      ] },
      { see: 'The list says **No problems found.**, or shows only yellow items. **Test in game** in the left sidebar shows a red number while there are red problems.' },
      { h: 'Download' },
      { steps: [
        'Click **Download** in the top bar, or **Download {zip}** under **Download** on the overview.',
      ] },
      { see: 'Your browser saves `{zip}` in your Downloads folder.' },
      { tip: 'The zip also holds `project.modkit.json`, your project. On another computer, open it from the menu under your mod’s name in the top bar, or at the bottom of the overview.' },
    ],
  },
  {
    id: 'install',
    path: true,
    title: 'Put it in the StoryMods folder',
    minutes: 4,
    summary: 'Extract the zip into the game’s StoryMods folder, the right way for your computer.',
    body: [
      { p: 'The Story Kit made a `StoryMods` folder in the game folder when you set it up. Your mod goes inside it, as a folder of its own.' },
      { platform: {
        windows: [
          'In Steam, open your **Library**, right-click **Suzerain**, then choose **Manage** → **Browse local files**. The game folder opens. It is usually:\n`C:\\Program Files (x86)\\Steam\\steamapps\\common\\Suzerain`',
          'In your Downloads folder, right-click `{zip}` → **Extract All…** → **Browse…**.',
          'Go into the game folder, click **StoryMods**, then **Select Folder** → **Extract**.',
        ],
        linux: [
          'Open a terminal and paste this:\n`unzip -o ~/Downloads/{zip} -d ~/.local/share/Steam/steamapps/common/Suzerain/StoryMods`\nSteam from Flathub, or the game on another drive? Change the path at the end to that game folder’s `StoryMods`.',
          'Or with your file manager: open the zip and extract it into this folder:\n`~/.local/share/Steam/steamapps/common/Suzerain/StoryMods`\nPress **Ctrl+L** and paste the path, since `.local` is hidden. On a Steam Deck, do this in **Desktop Mode**.',
        ],
      } },
      { see: 'Inside `StoryMods` there is a folder `{mod}`, with `mod.json` directly in it:\n`StoryMods/{mod}/mod.json`' },
      { warn: 'Some unzip tools add a second folder:\n`StoryMods/{mod}/{mod}/mod.json`\nThen the game doesn’t find your mod. Move the inner folder up one level.' },
    ],
  },
  {
    id: 'play',
    path: true,
    title: 'Start the game and find your conversation',
    minutes: 6,
    summary: 'Start a new Rizia campaign, play to turn 1, step 3, open your conversation and see what it changed.',
    body: [
      { steps: [
        'Start Suzerain from Steam. The Story Kit reads `StoryMods` each time the game starts.',
        'On the main menu, in the top-left corner, a small label says **Suzerain Story Kit**, followed by the story mods that loaded. Your mod’s name is there.',
        'Choose **New Game**, then **Rizia**.',
        'Play through the coronation and the first steps of turn 1. When the **Political Overview with the Grand Vizier** is on the map (step 3), your conversation’s icon is on **Porte Drazon**.',
        'Click your icon and play your conversation. Pick “Yes, Uncle. We need it.”',
      ] },
      { see: 'The **Budget** at the top of the game screen goes up by 5. Open the game’s news panel: “Toras Family Lends to the Crown” is in the **Royal Herald**.' },
      { h: 'It isn’t there?' },
      { steps: [
        'Your mod’s name isn’t on the main menu label: the folder isn’t right. Check that `StoryMods/{mod}/mod.json` exists (previous lesson).',
        'The name is there but no icon: did you start a **new** campaign of **Rizia**? A save from after turn 1, step 3 has already passed it.',
        'Still nothing: open **Test in game** in the left sidebar. Step 4 reads the game’s load report and says in plain words what went wrong.',
      ] },
    ],
  },
  {
    id: 'change',
    path: true,
    title: 'Change it and install it again',
    minutes: 3,
    summary: 'Edit your mod, download it again, replace the old folder, and play the new version.',
    body: [
      { p: 'The game reads your mod only when it starts. After each change, install the new version and start the game again.' },
      { steps: [
        'In your mod, change something, for example Hugo’s reply or the Budget change.',
        'Quit the game.',
        'Delete the old `{zip}` from your Downloads folder, so the new one gets the same name (otherwise your browser adds a number, like `(1)`).',
        'Click **Download** in the top bar again.',
        'In the game folder, delete the old `StoryMods/{mod}` folder, then extract the new zip into `StoryMods` the same way as before.',
        'Start the game and begin a new campaign of Rizia, or load a save from before turn 1, step 3.',
      ] },
      { see: 'Your conversation plays with the change.' },
      { tip: 'Sharing your mod later? Raise **Version** in the overview first, for example to 0.2.0, so players can tell the versions apart.' },
      { p: 'That is the whole path. The next lessons each teach one more thing: memory of your own, rules, more ways to place a scene, and every other kind of content.' },
    ],
  },
  {
    id: 'wizards',
    title: 'Let the editor ask: tasks step by step',
    minutes: 2,
    summary: 'The start screen’s tasks ask a few questions, then make the pieces for you.',
    body: [
      { p: 'You don’t have to know which pieces a job needs. The tasks on the **Start** screen ask a few plain questions, one step at a time, then make everything for you: the character, the conversation, its place in the turns, the memory item, the news article. What they make opens in the editor, as if you had filled in the forms yourself, so you can change any of it afterwards.' },
      { h: 'Try one' },
      { steps: [
        'Click **Start** in the left sidebar.',
        'Click **Add a new conversation**, or press **2**.',
        'Answer each step and click **Next**. **Back** goes to an earlier step; nothing is made yet.',
        'On the last step, **Check and add**, read what will be added, then click the button at the bottom.',
      ] },
      { see: 'The conversation opens in the editor, with its people, lines and answers, and its place under **When and where**.' },
      { tip: 'Changed your mind? **Undo** in the top bar takes the whole task back in one go, however many pieces it made.' },
      { h: 'What they do' },
      { list: [
        '**Everyday tasks** (number keys): rewrite something in the game, add a conversation, publish a news article, change a game conversation, change how a decree, decision or bill works.',
        '**Bigger jobs** (letter keys): a new character who talks to the player, a decision whose choices change the numbers, a new turn with its chapter card, a new option in a game menu or panel, the economy and starting numbers, and remembering a choice so the story reacts to it later.',
      ] },
      { p: 'They work for every story. When a story lacks something, the task says so: The Neutral Lens has no newspapers, for example. The search in the top bar finds the tasks too: type what you want to do.' },
    ],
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
        'In the left sidebar, click **Story memory**, under **Contents**. Click **+ Add a yes/no item** (or **+ Add a number**).',
        'Give it a short name without spaces, like `TrustedHugo`.',
        'Go back to your conversation and click an option in the table.',
        'Under **When picked, change memory**, click **+ Add a change**, pick `TrustedHugo` and set it to **yes**.',
      ] },
      { tip: 'Start values: yes/no items start as **no**, numbers start at **0**, unless you change it under **Story memory**.' },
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
      { p: 'Click an option in the table, open **More options** in the inspector and add a rule under **Show this option only if**. Players who don’t pass the rule never see that option.' },
      { h: 'Testing a rule' },
      { p: 'In **Try it**, click **Starting values** to choose what memory holds before you play. Set `TrustedHugo` to yes, play, then set it to no and play again.' },
      { tip: 'You can combine tests: “Budget is at least 3 **and** TrustedHugo is yes”. Use **+ Add a test** inside a rule.' },
      { tip: 'Rules can test the game’s own values too: about 17,000 of them, mostly yes/no flags that record what happened in its story, such as the decisions you made. Type words like “Accepted”, “Decision” or a character’s name in the box to find them.' },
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
        'Click each question in the table and, under **More options**, tick **Only once**, so it disappears after it has been asked.',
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
    id: 'limits',
    title: 'What you can make today',
    minutes: 2,
    summary: 'What the kit supports, and what it can’t do.',
    body: [
      { h: 'You can' },
      { list: [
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
      { list: [
        'Voices for new characters.',
        'Whole new stories with their own map.',
        'New kinds of panels or buttons the game doesn’t have.',
      ] },
      { p: 'Mods you make today keep working as the kit grows.' },
      { tip: 'For experienced modders: every rule and change can also be written as code, using the game’s own notation and its functions. Click **Write as code** in a rule or change.' },
    ],
  },
];

// The lessons for every other kind of content come after the conversation lessons, before the limits.
{
  const at = LESSONS.findIndex(l => l.id === 'limits');
  LESSONS.splice(at, 0, ...MORE_LESSONS);
}

export const lessonById = (id: string) => LESSONS.find(l => l.id === id);

/** A tiny formatter for lesson text: escapes HTML, then **bold**, `code` and line breaks. {mod} and {zip} become the
 *  open mod's folder name and the name of its zip, when a mod is given. */
export function md(s: string, mod?: { id: string; version: string }): string {
  if (mod) s = s.replace(/\{mod\}/g, mod.id).replace(/\{zip\}/g, `${mod.id}-${mod.version}.zip`);
  const esc = s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  // A line that is only a `path` or `command` shows on a line of its own, as a block.
  const lines = esc.split('\n').map(l => (/^`[^`]+`$/.test(l.trim()) ? `<code class="line">${l.trim().slice(1, -1)}</code>` : l));
  return lines.join('\n').replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/`(.+?)`/g, '<code>$1</code>')
    .replace(/\n?(<code class="line">[^<]*<\/code>)\n?/g, '$1').replace(/\n/g, '<br />');
}

/** A lesson's steps one by one, for following it beside the editor: every numbered step with the heading it is
 *  under, and each "what you should see" after the step before it. Platform steps are those of `os`. */
export function lessonSteps(l: Lesson, os: 'windows' | 'linux' | 'mac'): { head: string; text: string; see?: string }[] {
  const out: { head: string; text: string; see?: string }[] = [];
  let head = '';
  for (const b of l.body) {
    if ('h' in b) head = b.h;
    else if ('steps' in b) out.push(...b.steps.map(text => ({ head, text })));
    else if ('platform' in b) out.push(...(os === 'windows' ? b.platform.windows : b.platform.linux).map(text => ({ head, text })));
    else if ('see' in b && out.length) out[out.length - 1].see = b.see;
  }
  return out;
}
