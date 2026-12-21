// The lessons for every kind of content besides conversations: one lesson per type, each building a small working
// example in Rizia and saying how to see it in the game. Listed after the conversation lessons (lessons.ts).
import type { Lesson } from './lessons.ts';
import { type Item, type Mod, modSet, newConversation, keyFor, uid } from './model.ts';
import { newItem, typeById } from './types/index.ts';

/** A new item of a type with these fields, added to nothing yet. */
function made(mod: Mod, type: string, title: string, fields: Record<string, any>, also: Item[] = []): Item {
  const scratch = { ...mod, items: [...mod.items, ...also] };
  return Object.assign(newItem(scratch, typeById(type)!, title), fields);
}
/** A memory item of the mod, made once. */
function memory(mod: Mod, short: string, type: 'Boolean' | 'Integer', description: string): string {
  const name = `${modSet(mod)}.${short}`;
  if (!mod.variables.some(v => v.name === name)) mod.variables.push({ name, type, value: type === 'Boolean' ? 'False' : '0', description });
  return name;
}
const TURN1 = { mode: 'with' as const, fragment: 'Turn01_A_TorasPoliticalOverview' };
const HAVAS = 'Rizia_City_Havas', CAPITAL = 'Rizia_City_PorteDrazon';
/** The steps every lesson ends with, to see the example in the game. */
const PLAY = (what: string): string[] => [
  'Click **Your mod** in the left sidebar and fix anything red under **Problems**.',
  'Click **Download** in the top bar. Delete your mod’s old folder in `StoryMods`, if there is one, and extract the zip there (as in **Put it in the StoryMods folder**).',
  'Start the game and begin a **new campaign** of Rizia.',
  what,
];

export const MORE_LESSONS: Lesson[] = [
  {
    id: 'character',
    title: 'Add a new character',
    minutes: 4,
    summary: 'A new person with a name, a role, a colour and a portrait, who can speak in your conversations.',
    body: [
      { p: 'A **character** is a person of the story: the game shows their name in their colour above their lines, the role under it, and their portrait beside them and among the people present. Once you make one, they are in every speaker list of your mod, next to the game’s people, and in every change that names a character (“joins the conversation”, say).' },
      { steps: [
        'In the left menu, under **Make something**, open **Story** and click **Character**. Name her “Lena Voss”.',
        'Write her role, “Union Organiser”, and pick a colour.',
        'Upload a portrait: a square picture, 278×278 pixels like the game’s, head and shoulders on a plain background.',
        'Open a conversation and pick **Lena Voss** as the speaker of a line. She is at the top of the list.',
      ] },
      { tip: 'Write a codex entry with her name as its title, and her name links to it as the game’s own people do.' },
      { h: 'Test it in the game' },
      { steps: PLAY('Open the conversation: her portrait is beside her line, with her name and role.') },
    ],
    tryIt: {
      label: 'Add this character and a conversation with her',
      build: mod => {
        const lena = made(mod, 'character', 'Lena Voss', { role: 'Union Organiser', colour: '#7A2E2E' });
        const c = newConversation(keyFor(mod, 'A Word from the Docks'));
        c.title = 'A Word from the Docks'; c.subtitle = 'Palas Rezna'; c.type = 'Personal'; c.token = CAPITAL; c.placement = TURN1;
        c.body = [{ t: 'line', id: uid(), speaker: lena.key, text: 'The dockers of Porte Drazon sent me, Your Majesty. They ask only to be heard.' }];
        return { items: [lena], conversations: [c] };
      },
    },
  },
  {
    id: 'turn',
    title: 'Add a new turn with its chapter card',
    minutes: 5,
    summary: 'A turn of your own after one of the game’s, opened by its own chapter card.',
    body: [
      { p: 'Between the game’s turns, a **chapter card** fills the screen: a title, a second line and a picture. A **new turn** of your mod comes after one of the game’s turns, once all its scenes are done, and opens with a card of its own. Your scenes are placed in it under their **When and where**.' },
      { p: 'It doesn’t change the game’s turn numbers: everything the game does in its later turns still comes when it should, and a save made during your turn is a save of the game turn before it.' },
      { steps: [
        'In the left menu, under **Make something**, open **Story** and click **Turn**. Title it “Three Weeks Later”.',
        'Under **The game’s turn**, pick **Turn 1**. Write a second line, “The Strike”, and upload a picture (1920×1080) if you like.',
        'Open a conversation’s **When and where**, choose **at the same time as**, and pick **Three Weeks Later** from the list.',
      ] },
      { tip: 'To change the card of one of the game’s turns instead, choose **A new card for one of the game’s turns** under **What it is**.' },
      { h: 'Test it in the game' },
      { steps: PLAY('Play turn 1 to its end: your card comes up, then your scene.') },
    ],
    tryIt: {
      label: 'Add this turn and a scene in it',
      build: mod => {
        const t = made(mod, 'turn', 'Three Weeks Later', { kind: 'new', after: '1', subtitle: 'The Strike', steps: 1 });
        const c = newConversation(keyFor(mod, 'The Strike Begins'));
        c.title = 'The Strike Begins'; c.subtitle = 'Palas Rezna'; c.type = 'Personal'; c.token = CAPITAL;
        c.placement = { mode: 'with', fragment: `$turn:${t.key}:1` };
        c.body = [{ t: 'line', id: uid(), speaker: 'Hugo Toras', text: 'The docks have stopped, Your Majesty. Not a ship has left Porte Drazon in three days.' }];
        return { items: [t], conversations: [c] };
      },
    },
  },
  {
    id: 'hudstat',
    title: 'Add a stat to the top bar',
    minutes: 4,
    summary: 'An amount, a word for a level, or a meter by the portrait, on the game’s top bar.',
    body: [
      { p: 'The **top bar** shows the story’s resources, like Budget and Authority. A **top-bar stat** of your mod adds one: an amount with a lowest and a highest value, a word for a level (five words, from -2 to 2, like The Neutral Lens’s Ratings), or a meter by the player’s portrait with tiers (like Stress). Its value is a memory item: change it in any change, test it in any rule.' },
      { steps: [
        'In the left menu, under **Make something**, open **Government** and click **Top-bar stat**. Name it “Union Strength”.',
        'Choose **An amount**, a starting value of 5, a lowest of 0 and a highest of 10, and an icon.',
        'In a change, raise it: its memory item is listed with your story memory.',
      ] },
      { tip: 'Choose **Once a change shows it** to keep it off the top bar until the story needs it: the change **Show a top-bar stat** shows it, **Hide a top-bar stat** takes it away.' },
      { h: 'Test it in the game' },
      { steps: PLAY('Look at the top bar: your stat is at its end.') },
    ],
    tryIt: { label: 'Add this stat', build: mod => ({ items: [made(mod, 'hudstat', 'Union Strength', { kind: 'amount', start: 5, min: 0, max: 10 })] }) },
  },
  {
    id: 'graph',
    title: 'Draw a graph',
    minutes: 3,
    summary: 'A number followed over the turns, with a danger line.',
    body: [
      { p: 'A **graph** follows a number memory item over the turns, like Sordland’s Economic Stability: the game adds a point every turn, and a red **danger line** can mark the level to stay above. Its button is on the right of the screen, always or while a rule holds.' },
      { steps: [
        'In the left menu, under **Make something**, open **Government** and click **Graph** and title it “Union Strength”.',
        'Under **The number**, make a new memory item (or pick one, such as a top-bar stat’s).',
        'Write the text and the side label, and a danger line if you want one.',
      ] },
      { h: 'Test it in the game' },
      { steps: PLAY('Click its button on the right of the screen.') },
    ],
    tryIt: {
      label: 'Add this graph',
      build: mod => {
        const v = memory(mod, 'UnionStrength', 'Integer', 'How strong the dockers’ union is.');
        return { items: [made(mod, 'graph', 'Union Strength', { value: v, subtitle: 'How strong the dockers’ union is, turn by turn.', axis: 'Strength', danger: 2 })] };
      },
    },
  },
  {
    id: 'reminder',
    title: 'Pin a reminder panel',
    minutes: 4,
    summary: 'A page that sums up where something stands, row by row.',
    body: [
      { p: 'A **reminder panel** is pinned to the side of the screen while its rule holds, like Sordland’s “Current Proposal”. Each of its rows has a heading and a text and shows while its own rule holds, so the page follows the player’s choices: the terms of a treaty, the demands of a strike.' },
      { steps: [
        'In the left menu, under **Make something**, open **Government** and click **Reminder panel**. Title it “The Dockers’ Demands”.',
        'Give it a rule for when it is there, such as a yes/no memory item your conversation sets.',
        'Add rows: “Wages”, “Hours”, each with its text and, if it depends on a choice, its rule.',
      ] },
      { h: 'Test it in the game' },
      { steps: PLAY('Once its rule holds, click its button on the side of the screen.') },
    ],
    tryIt: {
      label: 'Add this panel',
      build: mod => {
        const open = memory(mod, 'DemandsOpen', 'Boolean', 'The dockers’ demands are on the table.');
        return { items: [made(mod, 'reminder', 'The Dockers’ Demands', { subtitle: 'Terms on the table', header: 'Memorandum of the Porte Drazon Dockworkers', rule: `${open} == true`,
          rows: [{ title: 'Wages', text: 'A rise of a tenth, paid from the first of the month.', rule: '' }, { title: 'Hours', text: 'No shift longer than ten hours.', rule: '' }] })] };
      },
    },
  },
  {
    id: 'assignment',
    title: 'Make an assignment panel',
    minutes: 5,
    summary: 'Send people or money to a few places, each choice paid from a budget.',
    body: [
      { p: 'An **assignment panel** is a list of entries the player chooses a few of, like The Neutral Lens’s Send Correspondents. Each entry costs some of a number memory item (a budget), gives part back when dropped, and runs changes when chosen or dropped. A change opens it with **Open assignment panel**.' },
      { steps: [
        'In the left menu, under **Make something**, open **Story** and click **Assignment panel**. Title it “Send Organisers”.',
        'Pick what it is paid from (a budget, or a memory item of your own), and how many entries the player may choose.',
        'Add entries: a name, a text, a picture, what each costs and gives back, and the changes when chosen and dropped.',
        'In a conversation’s change, add the action **Open assignment panel** and pick it.',
      ] },
      { h: 'Test it in the game' },
      { steps: PLAY('Play the conversation that opens it, choose entries and finish.') },
    ],
  },
  {
    id: 'collection',
    title: 'Give the player a keepsake',
    minutes: 3,
    summary: 'An object for the collection panel, with its picture and the date it was found.',
    body: [
      { p: 'A **keepsake** is an object the player collects, like Sordland’s FC Anrica trophy. It has a picture, a group it is listed under and a text, and the collection panel shows the date it was given. A change gives it with **Give a keepsake**.' },
      { steps: [
        'In the left menu, under **Make something**, open **Story** and click **Keepsake** and name it.',
        'Upload its picture (about square, on a clear background), and write its group and text.',
        'In a change, add the action **Give a keepsake** and pick it.',
      ] },
      { h: 'Test it in the game' },
      { steps: PLAY('After the change runs, open the collection panel.') },
    ],
  },
  {
    id: 'codextopic',
    title: 'Add a codex topic',
    minutes: 2,
    summary: 'A heading of the codex your entries can be listed under.',
    body: [
      { p: 'The codex lists its entries under **topics**, in four categories: characters, history, places and organisations. A **codex topic** of your mod adds a heading; pick it as the topic of your codex entries.' },
      { steps: ['In the left menu, under **Make something**, open **Story** and click **Codex topic**, title it and pick its category.', 'In a codex entry, pick it under **Topic**.'] },
      { h: 'Test it in the game' },
      { steps: PLAY('Open the codex: the topic is listed under its category once one of its entries is unlocked.') },
    ],
    tryIt: {
      label: 'Add this topic and an entry under it',
      build: mod => {
        const t = made(mod, 'codextopic', 'Trade Unions', { category: 'CodexCategory_Organisations' });
        return { items: [t, made(mod, 'codex', 'The Dockers’ Union', { topic: t.key, text: 'The union of the dockworkers of Porte Drazon.', unlock: 'start' }, [t])] };
      },
    },
  },
  {
    id: 'tooltip',
    title: 'Explain a word with a tooltip',
    minutes: 2,
    summary: 'A short note on a word of the prologue and epilogue texts.',
    body: [
      { p: 'In the prologue’s and the epilogue’s texts, the game explains some words when the player points at them, like the names of places. A **tooltip** of your mod adds one: the word, exactly as written, and its note.' },
      { steps: ['In the left menu, under **Make something**, open **Story** and click **Tooltip**.', 'Write the word as it appears in the text, and its note.'] },
    ],
    tryIt: { label: 'Add this tooltip', build: mod => ({ items: [made(mod, 'tooltip', 'Havas', { description: 'A port city on the north coast of Rizia.' })] }) },
  },
  {
    id: 'helppanel',
    title: 'Explain something in a help panel',
    minutes: 4,
    summary: 'A panel over the game with pages the player turns, like Rizia’s war tutorial.',
    body: [
      { p: 'A **help panel** opens over the game and explains something new in your story. It has a title and pages, each with a heading, a picture and a text, and the player turns through them. It opens when a change of yours says so.' },
      { steps: [
        'Under **Set up**, step 3, pick the files in `StoryMods` after starting the game once with Story Kit 0.3.0, so the editor has the `records-….json` files.',
        'In the left menu, under **Make something**, open **Story** and click **Help panel**. Title it “How the harvest works”.',
        'Fill in the first page: a heading, a picture (2048×1024 pixels, like the game’s) and a text.',
        'Click **+ Add a page** for each further page.',
        'Open a conversation, and add the change **Open tutorial panel** with your panel to an option or a step.',
      ] },
      { tip: 'Give every page a picture. A page without one shows an empty frame.' },
      { h: 'Test it in the game' },
      { steps: PLAY('Make the choice that opens it: the panel comes up at its first page.') },
    ],
  },
  {
    id: 'decision',
    title: 'Offer a decision',
    minutes: 5,
    summary: 'A card on the map with a few options, each with its own rule and changes.',
    body: [
      { p: 'A **decision** is a card that waits on a place of the map. The player opens it, reads a short text and picks **one option**. Each option can have a rule (it only shows while the rule is true) and changes (what happens when it is picked).' },
      { h: 'Make one' },
      { steps: [
        'In the left menu, under **Make something**, open **Story** and click **Decision** and give it a title, such as “Repair the Old Road”.',
        'Write the text the player reads under **Text of the decision**.',
        'Add two options: “Pay for the repairs” and “Leave it for now”.',
        'On the first option, add the rule **Budget is at least 2**, and the change **Budget subtract 2**.',
        'Under **When and where**, pick a moment such as “Toras Political Overview” (turn 1), and the place **Havas**.',
      ] },
      { scene: [{ note: 'Decision · Havas' }, { who: 'Repair the Old Road', text: 'The road to Havas is full of holes. The merchants ask the Crown to repair it.' }, { choices: ['Pay for the repairs  (costs 2 Budget)', 'Leave it for now'] }] },
      { h: 'Test it in the game' },
      { steps: PLAY('In turn 1, a decision icon appears on Havas. Click it, then the decision, and pick an option. The Budget at the top of the game screen changes.') },
      { tip: 'A decision can also stay unplaced and be offered by a change elsewhere: **Offer decision** (it joins the current step) or **Start decision at once** (it opens right away).' },
    ],
    tryIt: {
      label: 'Add this decision to my mod',
      build: mod => ({ items: [made(mod, 'decision', 'Repair the Old Road', {
        description: 'The road to Havas is full of holes. The merchants ask the Crown to repair it.', hubDescription: 'The merchants of Havas wait for an answer.',
        options: [{ text: 'Pay for the repairs', cond: 'RiziaDLC.Resources_Budget >= 2', effects: 'RiziaDLC.Resources_Budget -= 2;\nRiziaDLC.Resources_Authority += 1;' }, { text: 'Leave it for now', cond: '', effects: '' }],
        placement: TURN1, token: HAVAS,
      })] }),
    },
  },
  {
    id: 'news',
    title: 'Publish a news article',
    minutes: 4,
    summary: 'An article in one of the story’s newspapers, published by a change or by a rule.',
    body: [
      { p: 'A **news article** appears in a newspaper in the turn it is published. The player reads it in the news panel (the **News** button on the right of the map).' },
      { p: 'An article is published in one of two ways:' },
      { terms: [
        ['By a change', 'Some change in your mod publishes it, for example a decision option with the change **Publish news article**.'],
        ['By a rule', 'It is published by itself, at the start of the first step in which its rule is true.'],
      ] },
      { h: 'Make one' },
      { steps: [
        'In the left menu, under **Make something**, open **Press** and click **News article**. Type the headline “Road to Havas Repaired”.',
        'Write the article. A blank line starts a new paragraph.',
        'Pick a newspaper, such as the **Royal Herald**.',
        'Leave **Published** on **By a change elsewhere**. Then open a decision, and on an option add the change **Publish news article** and pick your article.',
      ] },
      { h: 'On a turn, after a decree' },
      { p: 'An article that appears by itself, for example on turn 3 if the player signed a certain decree:' },
      { steps: [
        'Set **Published** to “By itself, when a rule becomes true”.',
        'Under **Publish when**, click **+ Add a test**, pick **Turn number** and set it to **is at least** 3.',
        'Click **+ Add a test** again and type the decree’s name, then pick **Decree signed: …** and leave it on **yes**. The editor adds a memory item and a small game decree edit that remember the signing; you find both on **Contents**.',
      ] },
      { h: 'Test it in the game' },
      { steps: PLAY('Pick the option that publishes the article, then open the **News** panel: your article is in the Royal Herald.') },
    ],
    tryIt: {
      label: 'Add a decision and its article',
      build: mod => {
        const news = made(mod, 'news', 'Road to Havas Repaired', { text: 'Workers finished the road to Havas this week.\n\nMerchants say the trip now takes half a day less.', newspaper: 'Newspaper_RoyalHerald', publish: 'change' });
        const d = made(mod, 'decision', 'The Havas Road', {
          description: 'The road to Havas needs repairs.', options: [{ text: 'Repair it', cond: '', effects: `RiziaDLC.Resources_Budget -= 1;\nEnableNews("${news.key}");` }, { text: 'Not now', cond: '', effects: '' }],
          placement: TURN1, token: HAVAS,
        }, [news]);
        return { items: [d, news] };
      },
    },
  },
  {
    id: 'pictures',
    title: 'Your own pictures and a newspaper',
    minutes: 5,
    summary: 'Upload pictures, see the size the game shows them at, and make a newspaper of your own.',
    body: [
      { p: 'Many things can show a **picture** of yours: a news article, a map place, a codex entry, an epilogue line, a newspaper’s masthead, a unit, a war map. Every picture field has an **Upload a PNG…** button. The picture is kept in your mod and travels with it.' },
      { p: 'Under each picture field the editor says the size the game shows it at, for example “Shown at 1600×285”. A picture of another shape is stretched or squeezed, so the editor warns you when the shape is far off.' },
      { warn: 'Use only pictures you made or may share. Never copy the game’s own pictures into a mod.' },
      { h: 'Make a newspaper' },
      { steps: [
        'In the left menu, under **Make something**, open **Press** and click **Newspaper** and name it, such as “The Havas Courier”.',
        'Upload a **masthead**: black letters on a clear background, about 1600×285 pixels.',
        'Upload a **button**, about 220×74 pixels, and if you like a second one for when its page is open.',
        'Make a news article and pick your newspaper as its newspaper.',
      ] },
      { h: 'Test it in the game' },
      { steps: PLAY('Once one of its articles is published, open the **News** panel: your newspaper has its own button and page.') },
    ],
  },
  {
    id: 'report',
    title: 'Send a report or a letter',
    minutes: 3,
    summary: 'A short text pinned to a place of the map, listed with the turn’s reports.',
    body: [
      { p: 'A **report** tells the player what happened somewhere. It is pinned to a place on the map and listed with the turn’s reports. A **letter** is the same, written to the player, on lined paper.' },
      { steps: [
        'In the left menu, under **Make something**, open **Story** and click **Report**. Title it “The Bridge Is Busy”.',
        'Write the text, pick **Report** or **Letter**, and a place such as **Havas**.',
        'Under **Shown**, pick “By a rule” and write a rule, or leave “By a change” and show it from an option with **Show report**.',
      ] },
      { h: 'Test it in the game' },
      { steps: PLAY('When it is shown, a report icon appears on its place. Click it to read it.') },
    ],
    tryIt: {
      label: 'Add this report to my mod',
      build: mod => ({ items: [made(mod, 'report', 'Merchants of Havas', {
        text: 'The merchants of Havas thank the Crown for its attention. They hope to see the King at the spring fair.', kind: 'Letter', token: HAVAS, show: 'rule', rule: 'RiziaDLC.Resources_Budget >= 0',
      })] }),
    },
  },
  {
    id: 'decree',
    title: 'Add a royal decree',
    minutes: 6,
    summary: 'A card on the decree panel with a cost, rules, the councillors’ reactions and its effect.',
    body: [
      { p: 'A **decree** waits on the decree panel until the player enacts it. It shows a cost text and how each councillor feels about it. Enacting it runs its changes.' },
      { steps: [
        'In the left menu, under **Make something**, open **Government** and click **Decree**. Title it “Fund the Havas Fair”.',
        'Pick a **category** (the tab it is listed under) and write its description.',
        'Write the **cost text**, one line each, such as “-1 Budget”. This is only shown: put the real cost under **When enacted**, for example **Budget subtract 1**.',
        'Under **How each councillor reacts**, pick who likes it and who doesn’t. A reaction can depend on a rule.',
        'Choose when it is available: from the start, from a turn, or once a change makes it available.',
      ] },
      { h: 'Test it in the game' },
      { steps: PLAY('Open the decree panel (the scroll button on the right) and find your decree in its category. Enact it and watch the numbers change.') },
    ],
    tryIt: {
      label: 'Add this decree to my mod',
      build: mod => ({ items: [made(mod, 'decree', 'Fund the Havas Fair', {
        description: 'The Crown pays for the spring fair in Havas, to win the merchants’ goodwill.', category: 'Economy', cost: '-1 Budget\n+1 Authority',
        onEnact: 'RiziaDLC.Resources_Budget -= 1;\nRiziaDLC.Resources_Authority += 1;',
        reactions: [{ councillor: 'DecreeApproval_HugoToras', approval: 1, rule: '', otherwise: 0 }],
      })] }),
    },
  },
  {
    id: 'situation',
    title: 'Show a situation or a policy',
    minutes: 3,
    summary: 'A card in the overview panel, shown while a yes/no memory item is yes.',
    body: [
      { p: 'The **overview** panel lists what is going on in the country. A **situation** (with a severity) or a **policy** (a standing decision) is a card there. It shows while a yes/no memory item is yes, and your changes set that item.' },
      { steps: [
        'In the left menu, under **Make something**, open **Government** and click **Situation or policy**. Title it “Havas Fair Season”.',
        'Pick a category and a severity, and write a few sentences.',
        'Under **Shown while**, click **Make a new one**: the editor makes a memory item for it.',
        'In a decision or conversation, add the change: that memory item **set to yes**.',
      ] },
      { h: 'Test it in the game' },
      { steps: PLAY('After the change runs, open the overview panel: your card is in its category.') },
    ],
    tryIt: {
      label: 'Add a situation and a decision that starts it',
      build: mod => {
        const flag = memory(mod, 'FairSeason', 'Boolean', 'The Havas fair season is on.');
        const s = made(mod, 'situation', 'Havas Fair Season', { kind: 'situation', description: 'Traders from all over Rizia fill the streets of Havas.', category: 'Economy', severity: 'Low', shownWhile: flag });
        const d = made(mod, 'decision', 'Open the Fair', { description: 'Havas asks the King to open its fair.', options: [{ text: 'Open it', cond: '', effects: `${flag} = true;` }, { text: 'Not this year', cond: '', effects: '' }], placement: TURN1, token: HAVAS }, [s]);
        return { items: [s, d] };
      },
    },
  },
  {
    id: 'resource',
    title: 'Change a resource every turn',
    minutes: 3,
    summary: 'A line under Budget, Authority or Energy that adds or takes some every turn.',
    body: [
      { p: 'A **resource line** changes a resource at the end of every turn while its rule is true. Pointing at the resource on the game’s top bar lists the lines, with your reason.' },
      { steps: [
        'In the left menu, under **Make something**, open **Government** and click **Resource line**.',
        'Pick the resource, such as **Budget**, and the amount per turn, such as 1 or -1.',
        'Write the reason shown in the list, for example “{amount} per turn from the Havas fair”.',
        'Add a rule, so it only counts while something is true.',
      ] },
      { h: 'Test it in the game' },
      { steps: PLAY('Point at the resource on the game’s top bar: your line is listed. End the turn and watch the number change.') },
    ],
    tryIt: {
      label: 'Add this resource line',
      build: mod => ({ items: [made(mod, 'resource', 'Havas fair income', { stat: 'Rizia_HUDStat_Budget', amount: 1, rule: '', reason: '{amount} per turn from the Havas fair' })] }),
    },
  },
  {
    id: 'cabinet',
    title: 'Add someone to the government panel',
    minutes: 4,
    summary: 'A new person who can hold a post in the government, from the start or later.',
    body: [
      { p: 'A **cabinet member** is a person of the **government panel**, which shows who holds which post. They have a name, a picture and maybe a party, and can hold any post, one of the game’s or one of yours.' },
      { steps: [
        'Under **Set up**, step 3, pick the files in `StoryMods` after starting the game once with Story Kit 0.3.0, so the editor has the `records-….json` files.',
        'In the left menu, under **Make something**, open **Government** and click **Cabinet member**. Name her “Lena Voss”.',
        'Upload a picture, or pick one under **Or a picture of the game’s**.',
        'To give her a post at once, pick it under **Holds from the start**.',
        'Or leave that empty, and add the change **Put someone in a position** to an option of a conversation, naming her and the post.',
      ] },
      { warn: 'The game fills some posts itself as the story goes on, and may put someone else in hers. The editor says so under **Problems** when you pick such a post.' },
      { p: 'To let her speak in conversations too, make her a **character** as well, as in **Add a new character**.' },
      { h: 'Test it in the game' },
      { steps: PLAY('Open the government panel (the button on the right of the map) and find her under her post.') },
    ],
  },
  {
    id: 'govpost',
    title: 'Add a post to the government',
    minutes: 3,
    summary: 'A new post on a page of the government panel, held by someone or vacant.',
    body: [
      { p: 'A **government post** is a new place on a page of the government panel: a minister, a councillor, a seat. One of the game’s people can hold it, or one of your cabinet members, or nobody yet.' },
      { steps: [
        'Under **Set up**, step 3, pick the files in `StoryMods` after starting the game once with Story Kit 0.3.0, so the editor has the `records-….json` files.',
        'In the left menu, under **Make something**, open **Government** and click **Government post**. Name it “Minister of Bridges”.',
        'Pick the **page** it is listed on, and its **place** on that page.',
        'Under **Held from the start by**, pick who holds it, or leave it vacant.',
        'If it is vacant, choose whether the page shows it while nobody holds it (**Hidden while vacant**).',
      ] },
      { p: 'The change **Put someone in a position** gives the post to someone later in the story.' },
      { h: 'Test it in the game' },
      { steps: PLAY('Open the government panel (the button on the right of the map) and turn to the page: your post is there.') },
    ],
  },
  {
    id: 'lasting',
    title: 'Make a lasting change',
    minutes: 4,
    summary: 'Keep a number higher or lower for as long as a rule holds, even one the game counts again and again.',
    body: [
      { p: 'Some numbers are **worked out again** by the game after every scene, from all their causes. In Rizia, the opinions of the three royal houses are like this. If you just add 2 to House Azaro, the game’s next count wipes it out.' },
      { p: 'A **lasting change** becomes one of the causes. It counts every time the game works the number out, as long as its rule is true. For a number the game never recounts, it is added when the rule becomes true and taken back when the rule stops being true.' },
      { steps: [
        'In the left menu, under **Make something**, open **Government** and click **Lasting change**.',
        'Pick the number, such as **Country House Azaro**, and the amount, such as 2.',
        'Add the rule: while it is true, the change counts.',
      ] },
      { p: 'The preview says which kind of number you picked: “one more cause in the game’s own count”, or “changed when the rule becomes true”.' },
      { h: 'Test it in the game' },
      { steps: PLAY('Make the rule true (for example with a decision), then open the houses’ opinions: the house likes you 2 more, and still does after the next scenes.') },
      { tip: 'For a resource that should change **every turn**, use a resource line instead.' },
    ],
    tryIt: {
      label: 'Add this lasting change',
      build: mod => {
        const flag = memory(mod, 'AzaroFavour', 'Boolean', 'The King favoured House Azaro.');
        const l = made(mod, 'lasting', 'House Azaro remembers the favour', { value: 'RiziaDLC.Country_HouseAzaro', amount: 2, rule: `${flag} == true` });
        const d = made(mod, 'decision', 'A Favour for Azaro', { description: 'House Azaro asks for a seat at the fair.', options: [{ text: 'Grant it', cond: '', effects: `${flag} = true;` }, { text: 'Refuse', cond: '', effects: '' }], placement: TURN1, token: CAPITAL }, [l]);
        return { items: [l, d] };
      },
    },
  },
  {
    id: 'facts',
    title: 'Keep facts up to date',
    minutes: 3,
    summary: 'Name a state of your story once, such as “the war is on”, and let the game keep it true or false for you.',
    body: [
      { p: 'Rules often test the same thing in many places: the bridge is built **and** not yet tolled, the war was declared **and** is not yet won. A **fact** names such a state once. It is a yes/no memory item that the game sets from its rule when a turn begins and after every scene and every step, so your rules can simply test the fact.' },
      { steps: [
        'In the left menu, under **Make something**, open **Advanced** and click **Set of facts**.',
        'Click **+ Add a fact**, pick or make a yes/no memory item, and write its rule.',
        'Leave **It is** on “yes while the rule holds, no otherwise”.',
      ] },
      { p: 'Facts are checked in the order listed, so a fact can read the ones above it. A fact can instead be **held at yes** (or **no**) while its rule holds and left alone otherwise: use that for a value something else sets too, such as one of the game’s.' },
      { p: 'A fact can also keep a **text** or a **number**:' },
      { terms: [
        ['A list of names', 'Each row is a name with a rule. The text lists the names whose rule holds, as people write them: “Isor, Nanta and Zille”. A line can then say “We hold {Set.Held}.”'],
        ['The first that holds', 'Each row is a value with a rule; the fact takes the first whose rule holds, else the value under **otherwise**. Good for a word that sums things up, like “strong” or “weak”.'],
        ['A copy', 'The fact keeps the value of a sum, like our losses since the last council, while its rule holds.'],
      ] },
      { h: 'Test it in the game' },
      { steps: PLAY('Make the rule true (for example with a decision). After the next scene, a conversation or decision that tests the fact behaves as if it were true.') },
    ],
    tryIt: {
      label: 'Add these facts',
      build: mod => {
        const built = memory(mod, 'BridgeBuilt', 'Boolean', 'The bridge was funded.');
        const tolled = memory(mod, 'BridgeTolled', 'Boolean', 'The bridge is tolled.');
        const busy = memory(mod, 'BridgeBusy', 'Boolean', 'The bridge is built and free to cross.');
        const f = made(mod, 'facts', 'The state of the bridge', { facts: [{ flag: busy, mode: 'mirror', rule: `${built} == true && ${tolled} == false` }] });
        return { items: [f] };
      },
    },
  },
  {
    id: 'routine',
    title: 'Make changes by themselves',
    minutes: 3,
    summary: 'Changes the game makes with no scene to carry them: once when a rule comes true, or every turn while it holds.',
    body: [
      { p: 'Most changes happen in a scene: an option, a decision, the end of a conversation. Some belong to no scene: the step a war is declared, a neighbour recalls its ambassador; every turn a blockade lasts, the enemy grows weaker. A **routine** makes such changes by itself.' },
      { steps: [
        'In the left menu, under **Make something**, open **Advanced** and click **Routine**.',
        'Pick when it runs: **once, the first time the rule holds**, or **once every turn, while the rule holds**.',
        'Write the rule, then add the changes.',
      ] },
      { p: 'A routine is checked when a turn begins and after every scene and step. One that runs every turn runs as the turn begins, before its first scene, so the turn’s scenes already see what it changed.' },
      { h: 'Test it in the game' },
      { steps: PLAY('Make the rule true. After the next scene (or, for every turn, at the start of each turn) the changes have happened: look at the resource or the memory item they change.') },
    ],
    tryIt: {
      label: 'Add this routine',
      build: mod => {
        const toll = memory(mod, 'BridgeTolled', 'Boolean', 'The bridge is tolled.');
        const r = made(mod, 'routine', 'The bridge toll pays each turn', { when: 'turn', rule: `${toll} == true`, changes: 'RiziaDLC.Resources_Budget += 1;' });
        return { items: [r] };
      },
    },
  },
  {
    id: 'mapplace',
    title: 'Add a place to the map',
    minutes: 5,
    summary: 'A new marker on the national map, with its own picture and description.',
    body: [
      { p: 'A **map place** is a marker on the map. It looks like one of the game’s places (it starts as a copy), stands where you move it, and has its own name, picture and description. Your decisions, reports and conversations can be put on it.' },
      { steps: [
        'In the left menu, under **Make something**, open **Map** and click **Map place**. Name it “The Old Bridge”.',
        'Under **Copy of**, pick a game place near where it should stand, such as **Havas**.',
        'Move it with **East** and **North** (small numbers such as 0.04).',
        'Pick its **kind**. The kind names its button: an Event place has **Open Event Information**.',
        'Upload a picture and write a description.',
        'Leave it shown from the start, or hide it and show it later with the change **Show map place**.',
      ] },
      { h: 'Test it in the game' },
      { steps: PLAY('Find your marker near its place. Click it, then the information button, to see its picture and text.') },
    ],
    tryIt: {
      label: 'Add this map place',
      build: mod => ({ items: [made(mod, 'mapplace', 'The Old Bridge', {
        base: HAVAS, east: 0.04, north: -0.03, kind: 'Event', subtitle: 'Havas', description: 'Three stone arches over the river.\n\nCarts and barges meet here every market day.', shown: true,
      })] }),
    },
  },
  {
    id: 'mappaint',
    title: 'Paint part of a region',
    minutes: 6,
    summary: 'Colour part of a province while a rule holds, or while your army holds it, with a front band.',
    body: [
      { p: 'A **map paint** colours part of a region of the national map: the ground an army holds, a city state carved out of a province. It is drawn over one of the game’s **map layers**, in its shape. You make a **region picture** the shape of that layer: each part of the region painted in its own red value (red 1, red 2, ...), the rest black. In the game each part is painted while its rule holds.' },
      { steps: [
        'In the left menu, under **Make something**, open **Map** and click **Map paint**. Name it “The occupied north”.',
        'Under **Over the map layer**, pick the layer that shows the region the way you want the painted parts to look, such as **Zille Brenas** (Zille as part of Brenas).',
        'Upload your region picture. Leave **Painted in** at the layer’s own colours.',
        'Add a part for each red value of the picture, with its rule. A part of a war can name **war tiles**: pick the war under **Follows the war** and the part is painted while the player holds one of its tiles.',
        'Answer yes to **Has a front band** and give it a colour and a width: it runs along the edge of what is painted, on the side not painted.',
        'Under **Preview**, tick parts on and off to see the paint and its band.',
      ] },
      { p: 'The game’s layer art is read in the game itself, so your mod carries only the region picture.' },
      { h: 'Test it in the game' },
      { steps: PLAY('Make a part’s rule true (or take its war tiles), then look at the region on the national map: the part is painted, with the band along its edge.') },
    ],
  },
  {
    id: 'mapstatus',
    title: 'Put a status on a place',
    minutes: 4,
    summary: 'A small badge on a map place, with an icon, a colour and maybe a progress bar.',
    body: [
      { p: 'A **status** is a badge on a place of the map: a building site, a strike, a closed port. Pointing at it shows its title and text. It can have a **progress bar** that fills over a few turns, with changes when it is full.' },
      { steps: [
        'In the left menu, under **Make something**, open **Map** and click **Map place status**. Title it “Bridge Under Construction”.',
        'Pick the place (such as **Havas**), an icon (such as **construction**) and a colour.',
        'Choose when it is shown: from the start, or while a rule holds.',
        'Under **Progress bar**, answer yes, pick 2 turns, and add a change for when it is full.',
      ] },
      { h: 'Test it in the game' },
      { steps: PLAY('Look at Havas on the map: the badge is on it. Click the place to see the status with its bar.') },
    ],
    tryIt: {
      label: 'Add this status',
      build: mod => {
        const done = memory(mod, 'BridgeDone', 'Boolean', 'The bridge at Havas is finished.');
        return { items: [made(mod, 'mapstatus', 'Bridge Under Construction', { place: HAVAS, text: 'Engineers are building a new bridge over the river.', icon: 'Icons/ui_icon_construction', color: 'OrangeMild', show: 'start', progress: true, turns: 2, onFull: `${done} = true;` })] };
      },
    },
  },
  {
    id: 'bill',
    title: 'Send a bill to sign',
    minutes: 4,
    summary: 'A law that reaches the player’s desk, to sign or veto.',
    body: [
      { p: 'A **bill** waits on a place of the map like a decision. The player reads it and **signs** or **vetoes** it, and each answer has its own changes. A rule can lock the veto, so the player must sign.' },
      { steps: [
        'In the left menu, under **Make something**, open **Government** and click **Bill**. Title it “The Havas Bridge Act”.',
        'Write the text of the bill.',
        'Add the changes for **When signed** and **When vetoed**.',
        'Under **When and where**, pick a moment and a place. Or leave it unplaced and send it with the change **Send bill**.',
      ] },
      { h: 'Test it in the game' },
      { steps: PLAY('In its step, open the bill from its place, then sign or veto it.') },
    ],
    tryIt: {
      label: 'Add this bill',
      build: mod => ({ items: [made(mod, 'bill', 'The Havas Bridge Act', {
        description: 'The Assembly asks the Crown to fund a bridge over the river at Havas.', hubDescription: 'The Assembly awaits your signature.',
        onSign: 'RiziaDLC.Resources_Budget -= 1;\nRiziaDLC.Resources_Authority += 1;', onVeto: 'RiziaDLC.Resources_Authority -= 1;', placement: TURN1, token: HAVAS,
      })] }),
    },
  },
  {
    id: 'choicepanel',
    title: 'Ask questions on a choice panel',
    minutes: 6,
    summary: 'A form of several pages: tick options, pick one, or turn through pictures, with a bar that adds them up.',
    body: [
      { p: 'A **choice panel** is a form the player fills in: a treaty, a budget, a list of promises. It has pages. On each page the player ticks options, picks one, or turns through options one at a time (a carousel, with a picture).' },
      { p: 'A **bar** and a **counter** can show how the choices add up while the player chooses. Each option moves them by a number you choose.' },
      { steps: [
        'In the left menu, under **Make something**, open **Story** and click **Choice panel**. Title it “Terms of the Treaty”.',
        'Add pages, choose each page’s kind, and add options to each.',
        'Give options their changes (they happen when the player finishes) and bar or counter moves.',
        'Name the bar and click **Make a new one** to give it a memory item.',
        'A panel opens from a change: on a decision option, add **Open choice panel** and pick it.',
      ] },
      { h: 'Test it in the game' },
      { steps: PLAY('Pick the option that opens the panel. Go through its pages and press **Finish**.') },
    ],
    tryIt: {
      label: 'Add a panel and a decision that opens it',
      build: mod => {
        const bar = memory(mod, 'FairGoodwill', 'Integer', 'Goodwill of the merchants of Havas.');
        const p = made(mod, 'choicepanel', 'Plans for the Fair', {
          description: 'Choose what the Crown offers the fair.',
          pages: [
            { kind: 'one', title: 'Who pays', subtitle: 'Who pays for the fair?', min: 0, max: null, picture: '', options: [
              { title: 'The Crown', description: '', cond: '', effects: 'RiziaDLC.Resources_Budget -= 1;', bar: 2, counter: 0 },
              { title: 'The merchants', description: '', cond: '', effects: '', bar: -1, counter: 0 }] },
            { kind: 'many', title: 'Extras', subtitle: 'Add anything else?', min: 0, max: null, picture: '', options: [
              { title: 'Fireworks', description: '', cond: '', effects: '', bar: 1, counter: 0 },
              { title: 'A royal visit', description: '', cond: '', effects: 'RiziaDLC.Resources_Authority += 1;', bar: 2, counter: 0 }] },
          ],
          barText: 'Goodwill of the merchants', barVar: bar, barMin: -5, barMax: 5,
        });
        const d = made(mod, 'decision', 'The Havas Fair', { description: 'The merchants of Havas want to plan the fair with the Crown.', options: [{ text: 'Make the plans', cond: '', effects: `ShowPagedDecisionsPanel("${p.key}");` }, { text: 'Not now', cond: '', effects: '' }], placement: TURN1, token: HAVAS }, [p]);
        return { items: [p, d] };
      },
    },
  },
  {
    id: 'codex',
    title: 'Write a codex entry',
    minutes: 4,
    summary: 'A page of the game’s encyclopedia, unlocked when you choose.',
    body: [
      { p: 'The **codex** is the game’s encyclopedia. A new entry has a title, a topic (which decides its category), a picture and its text. Words you list as **keywords** become links to it in other texts.' },
      { steps: [
        'In the left menu, under **Make something**, open **Story** and click **Codex entry**. Title it “The Havas Fair”.',
        'Pick a topic, such as **Important Events**.',
        'Upload a picture and write the text.',
        'Choose when it is unlocked: from the start, by a change (**Unlock codex entry**), or by a rule.',
      ] },
      { h: 'Test it in the game' },
      { steps: PLAY('Once it is unlocked, open the codex (the book button on the right) and find it under its topic.') },
    ],
    tryIt: {
      label: 'Add this codex entry',
      build: mod => ({ items: [made(mod, 'codex', 'The Havas Fair', {
        topic: 'CodexTopic_History_ImportantEvents', text: 'Every spring, traders from all over Rizia meet in Havas for a week of trade and music.\n\nThe fair is older than the kingdom itself.', keywords: 'Havas Fair', unlock: 'start',
      })] }),
    },
  },
  {
    id: 'relation',
    title: 'Change how a country feels about you',
    minutes: 4,
    summary: 'Set a foreign country’s relation while a rule holds, or move its standing.',
    body: [
      { p: 'Foreign countries are **allied**, **friendly**, **neutral**, **unfriendly** or **hostile**, or **at war**. The game works this out after every scene from each country’s **standing**, a number that your choices raise and lower.' },
      { p: 'A **foreign relation** can:' },
      { terms: [
        ['Set the relation', 'While a rule is true, the country is (for example) friendly, whatever the game would say.'],
        ['Shift the standing', 'Once, when a rule becomes true, the standing goes up or down.'],
        ['Hold the standing', 'Never below a floor, or above a ceiling, while a rule is true.'],
      ] },
      { steps: [
        'In the left menu, under **Make something**, open **Government** and click **Foreign relation**. Pick a country, such as **Wehlen**.',
        'Add a row: **Friendly** while a rule of yours is true.',
        'Or shift the standing by 2, the first time a rule is true.',
      ] },
      { h: 'Test it in the game' },
      { steps: PLAY('Make the rule true, then open the diplomacy view of the map: the country shows its new relation.') },
    ],
    tryIt: {
      label: 'Add this relation and a decision for it',
      build: mod => {
        const flag = memory(mod, 'WelcomedWehlen', 'Boolean', 'The King welcomed Wehlen’s traders at the fair.');
        const r = made(mod, 'relation', 'Wehlen remembers the fair', { country: 'Rizia_Country_Wehlen', levels: [{ rule: `${flag} == true`, level: 'Friendly' }], shift: 1, shiftRule: `${flag} == true` });
        const d = made(mod, 'decision', 'Traders from Wehlen', { description: 'Traders from Wehlen ask to come to the Havas fair.', options: [{ text: 'Welcome them', cond: '', effects: `${flag} = true;` }, { text: 'Keep the fair Rizian', cond: '', effects: '' }], placement: TURN1, token: HAVAS }, [r]);
        return { items: [r, d] };
      },
    },
  },
  {
    id: 'ending',
    title: 'Write an ending',
    minutes: 6,
    summary: 'A last scene, epilogue lines with pictures, and lines on the summary page, for players whose story went your way.',
    body: [
      { p: 'When the story ends, the narrator reads the **epilogue**, and then the **summary** page sums up the reign. An **ending** adds to both, and can add a **last scene**, but only for players for whom its rule is true.' },
      { terms: [
        ['Last scene', 'One of your conversations. It comes up with the game’s own closing scenes, in the story’s last step.'],
        ['Epilogue lines', 'Lines the narrator reads, each over a picture of yours if you like, before the game’s epilogue, or instead of it.'],
        ['Summary lines', 'Lines on the summary page, each with an extra rule if you like.'],
      ] },
      { steps: [
        'In the left menu, under **Make something**, open **Story** and click **Ending**. Write its rule, such as “your memory item **Bridge built** is yes”.',
        'Optional: pick one of your conversations as its last scene. Leave that conversation’s **When and where** empty.',
        'Add epilogue lines. Upload a picture for the first one (1920×1080, the size of the screen). A year and a place, such as “1960” and “Havas”, show above the text, as in the game’s own epilogue.',
        'Give each line an answer the player clicks to go on, such as “You smiled at the thought.” The epilogue has no **Continue** button, so without one the editor uses “Continue.”',
        'Add a summary line or two.',
      ] },
      { warn: 'Epilogue lines need the **dialogue index** of the story (Set up, step 3), because they are added to the game’s own epilogue.' },
      { h: 'Test it in the game' },
      { steps: PLAY('Play to the end of the story with the rule true. Your lines come in the epilogue, and on the summary page that follows.') },
    ],
    tryIt: {
      label: 'Add this ending',
      build: mod => {
        const flag = memory(mod, 'FairForever', 'Boolean', 'The Havas fair became a royal fair.');
        return { items: [made(mod, 'ending', 'The Fair King', {
          rule: `${flag} == true`, scene: '', epilogueMode: 'before',
          slides: [{ picture: '', text: 'Long after your reign, Havas still held its spring fair in your name.', answer: 'You would have liked that.' }],
          summary: [{ text: 'You made the Havas fair a royal fair, held every spring.', rule: '' }],
        })] };
      },
    },
  },
  {
    id: 'rowsedit',
    title: 'Lines among the game’s own on the summary page',
    minutes: 3,
    summary: 'Put a line of yours into one of the summary’s segments, or a title among the ruler’s titles.',
    body: [
      { p: 'The summary page after the epilogue is made of **segments**. Each segment shows **the first of its lines whose rule holds**; the ruler’s title on the compass page works the same way. **Summary and title rows** put lines of yours among the game’s, so your line takes the place of the game’s while its rule holds.' },
      { steps: [
        'In the left menu, under **Make something**, open **Game edits** and click **Summary or title rows**.',
        'Pick a segment, or the ruler’s title. The form lists its rows as your game has them, and where yours go.',
        'Choose **Before all of the game’s rows**, or after a number of them (a title after the game’s first three, say).',
        'Write each row and its rule. Every row needs a rule: one without is always shown, and the game’s rows after it never are.',
      ] },
      { tip: 'For a line of its own on the summary page, not in place of the game’s, use an **ending**’s summary lines.' },
      { h: 'Test it in the game' },
      { steps: PLAY('Play to the end with the rule true: the segment shows your line.') },
    ],
    tryIt: {
      label: 'Add a summary row',
      build: mod => {
        const flag = memory(mod, 'FairForever', 'Boolean', 'The Havas fair became a royal fair.');
        return { items: [made(mod, 'rowsedit', 'The fair in the summary', {
          target: 'SummarySegmentData/Rizia_SummarySegment_8', at: 'first', after: 0,
          rows: [{ text: 'Every spring, 40,000 people came to the royal fair at Havas.', rule: `${flag} == true` }],
        })] };
      },
    },
  },
  {
    id: 'storyflags',
    title: 'Turn the game’s panels on or off',
    minutes: 3,
    summary: 'Which panels your story has: newspapers, the journal, the codex, the overview and more.',
    body: [
      { p: 'Each story of the game has its own set of panels. The Neutral Lens, for example, has most of them off. **Story panels** turns one on or off for the story your mod is in: the newspapers, the journal, the codex, the overview, the government panel, relations with other countries and country details.' },
      { steps: [
        'Under **Set up**, step 3, pick the files in `StoryMods` after starting the game once with Story Kit 0.3.0, so the editor has the `records-….json` files.',
        'In the left menu, under **Make something**, open **Story** and click **Story panels**. **As the game has them** lists what is on and off now.',
        'Pick **On** or **Off** for the panels you want to change, and leave the others at **As the game has it**.',
        'Give a panel you turn on something to show, such as a newspaper with an article for **Newspapers**.',
      ] },
      { tip: 'A mod has one of these. Put all your changes to the panels in it.' },
      { h: 'Test it in the game' },
      { steps: PLAY('Look at the panel buttons on the right of the map: the ones you turned on are there, and the ones you turned off are gone.') },
    ],
  },
  {
    id: 'credits',
    title: 'Put your names in the credits',
    minutes: 2,
    summary: 'Lines of your own in the story’s credits, styled as the game’s.',
    body: [
      { p: 'The credits roll after the ending, and under **Credits** in the main menu. **Credits lines** add yours, before the game’s credits or after them. Each line is a **heading**, a **name**, or a **role** under a name.' },
      { steps: [
        'In the left menu, under **Make something**, open **Story** and click **Credits lines**.',
        'Write a heading (the mod’s name), then a line with your names.',
        'Choose whether they open the roll or close it.',
      ] },
      { h: 'Test it in the game' },
      { steps: ['Download your mod and extract it into `StoryMods` (as in **Put it in the StoryMods folder**).', 'Start the game and open **Credits** in the main menu, then pick the story: your lines are there.'] },
    ],
    tryIt: {
      label: 'Add credits lines',
      build: mod => ({ items: [made(mod, 'credits', 'The makers', {
        at: 'start', rows: [{ text: 'The Havas Fair (a story mod)', kind: 'primary-group-title' }, { text: 'Your name here', kind: 'primary-name' }],
      })] }),
    },
  },
  {
    id: 'menulook',
    title: 'Give the main menu your mod’s look',
    minutes: 3,
    summary: 'Your logo in place of SUZERAIN, and your mod’s title under it, in the game’s gold.',
    body: [
      { p: 'The **main menu look** puts your mod on the game’s main menu: a picture of yours in place of the SUZERAIN logo, and a title under it in the game’s own letters and gold, between two fine gold rules, with a line beneath. The menu keeps the rest as it is.' },
      { steps: [
        'In the left menu, under **Make something**, open **Story** and click **Main menu look**.',
        'Write a title, in capitals, and a line beneath if you like. The preview shows the band as the game draws it.',
        'For a logo, upload a PNG with a transparent background, about 650×126 pixels: the size of the game’s own. Leave it empty to keep SUZERAIN.',
      ] },
      { p: 'The menu has one logo. When players have several mods with a look, it shows the look of the last mod in their load order.' },
      { h: 'Test it in the game' },
      { steps: ['Download your mod and extract it into `StoryMods` (as in **Put it in the StoryMods folder**).', 'Start the game: your title is under the logo on the main menu.'] },
    ],
    tryIt: {
      label: 'Add a main menu look',
      build: mod => ({ items: [made(mod, 'menulook', 'The menu', { heading: 'THE HAVAS FAIR', subtitle: 'A story mod', rules: true })] }),
    },
  },
  {
    id: 'saveimport',
    title: 'Keep the saves of an older version',
    minutes: 6,
    summary: 'When a new version names its story another way, carry the players’ saves over instead of starting them again.',
    body: [
      { p: 'A save keeps your mod’s **memory items** by their names. Rename one, or keep a fact another way, and a save of the older version loads with that item at its starting value: a war declared two turns ago reads as never declared. **Older saves** say what such a save becomes. The game reads the older values once, as the save loads.' },
      { terms: [
        ['Read from', 'Where the older version kept its values: in the save (a mod made with this kit), or in the file SuzerainModdingKit kept next to each save (a mod made with that kit).'],
        ['Copy', 'Every memory item takes the older value of the same name, when there is one.'],
        ['Rows', 'One memory item each, set from the older values: Old("Set.OldName") reads one; InList and Part read lists kept as text, like "Zille,Nanta" or "Harbor:won;Wall:lost".'],
        ['War board names', 'If a war is under way, the save keeps its board under the older names of its phases and unit types; give the names they have now and the next phase starts from it.'],
      ] },
      { steps: [
        'In the left menu, under **Make something**, open **Advanced** and click **Older saves**.',
        'Pick where the older version kept its values, and leave **Copy** on.',
        'For each item you renamed, add a row: the new name, and Old("Set.OldName") as its value.',
        'Copies a war operation keeps of its lists of names are worked out again for each phase played; set its other copies (Item_P1, Item_P2) and its kept flags with rows.',
      ] },
      { h: 'Test it in the game' },
      { steps: ['Load a save of the older version with the new one installed.', 'The game’s log says “carried over”, with how many values it read; your yes/no “Imported_…” turns yes, so the save is never carried over twice.'] },
    ],
    tryIt: {
      label: 'Add older saves',
      build: mod => ({ items: [made(mod, 'saveimport', 'Saves of version 1', { from: 'save', copy: true, rows: [], names: [] })] }),
    },
  },
  {
    id: 'order',
    title: 'Put scenes in order within a step',
    minutes: 5,
    summary: 'Make a scene wait for another, and keep the war table waiting for it.',
    body: [
      { p: 'A **step** can open several scenes at once, and the player picks the order. Sometimes the order matters: a phone call must come before the meeting it prepares. Under **When and where**, open **In its step…**:' },
      { terms: [
        ['Opens only after', 'It stays hidden until that scene is done.'],
        ['Comes before', 'That scene stays hidden until this one is done.'],
        ['The war table waits', 'During a war, the war map can’t be opened until this is done.'],
      ] },
      { p: 'You never need to hold back the end of the turn yourself: the player can end a turn only once every scene of your mod on the map is done, as with the game’s own main scenes.' },
      { h: 'A call scheduler' },
      { p: 'Calls can be queued across steps: a first call before the game’s meeting in step 3, a second call after the first, a third before the council in step 4. The example adds two calls in a set order.' },
      { steps: [
        'Place two conversations at the same time as the same game scene.',
        'On the second, open **In its step…** and pick the first under **Opens only after**.',
      ] },
      { h: 'Test it in the game' },
      { steps: PLAY('In that step only the first call is on the map. When it is done, the second appears.') },
    ],
    tryIt: {
      label: 'Add two calls in order',
      build: mod => {
        const mk = (title: string, text: string) => {
          const c = newConversation(keyFor(mod, title));
          c.title = title; c.subtitle = 'A telephone call'; c.type = 'Diplomacy'; c.token = CAPITAL; c.placement = { ...TURN1 };
          c.body = [{ t: 'line', id: uid(), speaker: 'Hugo Toras', text }];
          return c;
        };
        const a = mk('A Call from Havas', '“The mayor of Havas is on the line, Romus. He wants the fair to open early.”');
        const b = mk('A Second Call', '“Now the merchants are calling. They heard about the mayor’s call.”');
        a.order = { after: [], before: [], blocksWar: false };
        b.order = { after: [a.key], before: [], blocksWar: false };
        return { conversations: [a, b] };
      },
    },
  },
  {
    id: 'convedit',
    title: 'Change the game’s own conversations',
    minutes: 7,
    summary: 'Add lines, options and scenes to a game conversation, or show, hide and replace its lines, only while your rule holds if you like.',
    body: [
      { p: 'A **game conversation edit** changes one of the game’s conversations without copying it. You see the conversation as a numbered script, in parts: each part plays straight through, and a long branch has a part of its own (a row like **→ Part 4** says where the conversation goes on; click it to go there). Click a line, and the common edits are right under it; **More…** lists the rest.' },
      { terms: [
        ['Add lines after', 'New lines play right after the line. After an “Only if” step, pick where: where it holds, or where it doesn’t.'],
        ['Add lines before', 'New lines play just before the line, the “Only if” step or the step, then the game goes on with it.'],
        ['Add an option', 'A new answer in one of the game’s menus. Click one of its answers (the rows that say **You**): every menu that offers that answer gets yours too, on whichever path the player came. Or click the line just before a menu, and add more lines whose menus get it.'],
        ['Add a scene', 'A whole new scene, with its own lines and choices, after the line.'],
        ['Only if / take it out', 'The line plays only while a rule is true, or is skipped (while a rule is true, if you give one).'],
        ['Change the words', 'The line says something else. You write it in the line itself; the game’s words are crossed out under yours.'],
      ] },
      { steps: [
        'Connect the dialogue index first (Set up, step 3).',
        'In the left menu, under **Make something**, open **Game edits** and click **Game conversation edit** and pick a conversation by its title. Remember a line but not its conversation? Type a few of its words under **Or find a line**.',
        'Click a line of the script, then what to do with it. New words show in the line itself; the lines you add are written right under it, marked **+**, the same way as in your own conversations. Each edit is numbered (**E1**, **E2**…) at the right of its line, and listed under the script.',
      ] },
      { tip: 'Each edit remembers the line it is attached to. If a game update changes that line, the game skips your edit and the load report says so, instead of breaking the scene.' },
      { h: 'Only in your story' },
      { p: 'In the **More options** tab, under **These edits apply only while**, give one rule for all the edits of the change, such as “the war was declared”. While it doesn’t hold, the conversation plays exactly as the game wrote it. A war mod keeps a peace game untouched this way.' },
      { p: 'Your added lines can **continue at** a line of the game, or at one of several (the game takes the first whose rule holds). A menu you add can also offer one of the game’s own options beside yours: select the choice and click **+ An option of the game’s**. To check the whole result, switch the script to **After your edits**, or play it under **Try it**.' },
      { h: 'Test it in the game' },
      { steps: PLAY('Play to that conversation: your lines and options are in it.') },
    ],
  },
  {
    id: 'textedit',
    title: 'Rewrite the game’s texts',
    minutes: 3,
    summary: 'Change or add to the title or text of the game’s news, reports, decisions and more.',
    body: [
      { p: 'A **game text edit** rewrites one text of the game: a news article, a report, a decision, a situation, a codex entry. You can replace it or add to its end, always or only while a rule holds.' },
      { steps: [
        'In the left menu, under **Make something**, open **Game edits** and click **Game text edit**.',
        'Pick the record and the text (title or description). The preview shows the game’s text.',
        'Write your text, and choose replace or add.',
      ] },
      { h: 'Kept as it read the day it ran' },
      { p: 'A newspaper keeps the day it was printed. Under **When**, choose **From the day the game shows it**: your text is written once, the day the game first shows the article (or report, codex entry, situation), and stays as it read then, even when the story moves on. Give the text versions or make it of parts, and they are put together that day. **Only if, that day** keeps the game’s own text for good when its rule doesn’t hold that day.' },
      { h: 'Test it in the game' },
      { steps: PLAY('Find that text in the game: it reads as you wrote it.') },
    ],
  },
  {
    id: 'decreeedit',
    title: 'Change the game’s own decrees',
    minutes: 4,
    summary: 'A decree’s name, text, cost, category, availability, effect and the councillors’ reactions.',
    body: [
      { p: 'A **game decree edit** changes a decree of the game. Every field left empty keeps the game’s. You can also add a reason it is blocked, add changes when it is enacted, or change how a councillor reacts.' },
      { steps: [
        'In the left menu, under **Make something**, open **Game edits** and click **Game decree edit** and pick a decree.',
        'Change what you like. The preview shows the decree as it will look.',
      ] },
      { h: 'Wording that changes with the story' },
      { p: 'Its name, description, cost line and added paragraph can have **versions**, each shown while its rule holds (“−6 Budget, at high energy prices”). Leave the field’s own text empty and the game’s text is shown while no version holds, so a peace game reads as the game wrote it. An added paragraph with versions is added only while one holds.' },
      { h: 'Test it in the game' },
      { steps: PLAY('Open the decree panel and find the decree.') },
    ],
  },
  {
    id: 'decisionedit',
    title: 'Change the game’s own decisions',
    minutes: 4,
    summary: 'A decision’s words, its options (change, take out, add) and what happens when it opens.',
    body: [
      { p: 'A **game decision edit** changes a decision of the game, in any story. Every field left empty keeps the game’s. You can reword it, change one of its options (its text, the rule that shows it, what it does), take an option out, add new options, and add changes for when it opens or after any option.' },
      { steps: [
        'Under **Set up**, step 3, pick the files in `StoryMods` after starting the game once with Story Kit 0.3.0, so the editor has the `records-….json` files.',
        'In the left menu, under **Make something**, open **Game edits** and click **Game decision edit** and pick a decision. **As the game has it** shows its words and what it does when it opens.',
        'Under **The game’s options**, click **+ Change an option**, pick the option by its text, then write what changes, or choose **Take it out of the decision**.',
        'Under **New options**, add an option of your own with its rule and changes.',
      ] },
      { p: 'Your mod holds only your changes, each with a fingerprint of the game’s text or option it changes. If a game update changes that option, the game skips your change and the load report says so.' },
      { h: 'Test it in the game' },
      { steps: PLAY('Play to the decision’s turn and open it on the map: your options are there.') },
    ],
  },
  {
    id: 'billedit',
    title: 'Change the game’s own bills',
    minutes: 3,
    summary: 'A bill’s words, what signing and vetoing it do, and when the veto is locked.',
    body: [
      { p: 'A **game bill edit** changes a bill of the game (Sordland and Rizia have them). Reword it; add changes when it is signed or vetoed, or replace the game’s; lock the veto while a rule of yours holds, or always allow it.' },
      { steps: [
        'In the left menu, under **Make something**, open **Game edits** and click **Game bill edit** and pick a bill.',
        'Under **Sign or veto**, write **Also when signed** or **Also when vetoed**, or a rule under **Also no veto while**.',
      ] },
      { p: 'Only a bill’s words? A **game text edit** can reword them too: pick the bill under **Text of the game**.' },
      { h: 'Test it in the game' },
      { steps: PLAY('Play to the bill’s turn, sign or veto it, and check what changed.') },
    ],
  },
  {
    id: 'choicepaneledit',
    title: 'Change the options of the game’s choice panels',
    minutes: 4,
    summary: 'The Term Budget, the constitutions, the negotiations, the Prologue Choices: change, take off or add options.',
    body: [
      { p: 'A **game choice panel edit** changes the options of one page of a choice panel of the game. Change an option’s text, rule, changes or how it moves the panel’s bar and counter; take an option off the page; or add new options. A new option is made from one of the page’s own, so it looks like the others.' },
      { steps: [
        'In the left menu, under **Make something**, open **Game edits** and click **Game choice panel edit**.',
        'Pick the **choice panel**, then the **page**.',
        'Under **The game’s options**, click **+ Change an option**; under **New options**, **+ Add an option**.',
      ] },
      { p: 'Some pages are on more than one panel (Rizia’s negotiations share pages); the form says so, as your change shows on each of them.' },
      { h: 'Test it in the game' },
      { steps: PLAY('Open the panel where the game opens it: your options are on the page.') },
    ],
  },
  {
    id: 'characteredit',
    title: 'Change the game’s own characters',
    minutes: 3,
    summary: 'A character’s name, role, colour or portrait, wherever the game shows them.',
    body: [
      { p: 'A **game character edit** changes one of the game’s own people, in any story: the name above their lines, the role under it, their colour or their portrait. Every field left empty keeps the game’s. Their lines stay theirs, and the change shows wherever they appear.' },
      { steps: [
        'Under **Set up**, step 3, pick the files in `StoryMods` after starting the game once with Story Kit 0.3.0, so the editor has the `records-….json` files.',
        'In the left menu, under **Make something**, open **Game edits** and click **Game character edit**.',
        'Pick a character, such as **Hugo Toras**. **As the game has them** shows their name, role, colour and portrait.',
        'Under **What changes**, write a new role, such as “Regent of Rizia”.',
        'For a new face, upload a square picture, 278×278 pixels, or pick someone else’s under **Or another of the game’s portraits**.',
      ] },
      { tip: 'The change holds from the start of the game to its end. To give someone a new role partway through the story, use the change **Change a character’s title** in a conversation instead.' },
      { p: 'Your mod holds only your changes. If a game update changes the same field, the game skips your change and the load report says so.' },
      { h: 'Test it in the game' },
      { steps: PLAY('Open a conversation with that character: their new role is under their name.') },
    ],
  },
  {
    id: 'mapplaceedit',
    title: 'Change the game’s own map places',
    minutes: 4,
    summary: 'A place’s name, subtitle, picture and description, and the statuses it shows while a rule holds.',
    body: [
      { p: 'A **game map place edit** changes one of the game’s own places on the map, in any story. Every field left empty keeps the game’s. You can give it a new name, subtitle, picture or description, add a paragraph to its description, and show **statuses** on it while your rules hold.' },
      { steps: [
        'Under **Set up**, step 3, pick the files in `StoryMods` after starting the game once with Story Kit 0.3.0, so the editor has the `records-….json` files.',
        'In the left menu, under **Make something**, open **Game edits** and click **Game map place edit**.',
        'Pick a place, such as **Havas**. **As the game has it** shows its words and its groups of statuses.',
        'Under **Its information**, write what changes, such as a new subtitle.',
        'Under **Statuses while a rule holds**, click **+ Add a status**, pick one of yours or one of the game’s, and give it a rule.',
      ] },
      { p: 'The game checks each rule itself, so a status comes and goes with the story. Some places already show statuses of the game this way, such as Sordland’s cities during the polio pandemic. To stop one, pick its group under **Take off the game’s statuses**.' },
      { tip: 'A status of your own is made first, as in **Put a status on a place**.' },
      { p: 'Your mod holds only your changes. If a game update changes the same field, the game skips your change and the load report says so.' },
      { h: 'Test it in the game' },
      { steps: PLAY('Find the place on the map and click it, then the information button: your words are there. Its status shows while its rule holds.') },
    ],
  },
  {
    id: 'routineedit',
    title: 'Change the game’s own routines',
    minutes: 5,
    summary: 'The changes the game makes by itself: change a row, take one out, or add your own.',
    body: [
      { p: 'A **routine** of the game is a list of rows, each with a rule and the changes it makes while the rule holds, with no scene to carry them. Rizia’s economy is recounted this way. A **game routine edit** changes one of these routines, in any story, and leaves the rows you don’t touch as they are.' },
      { steps: [
        'Under **Set up**, step 3, pick the files in `StoryMods` after starting the game once with Story Kit 0.3.0, so the editor has the `records-….json` files.',
        'In the left menu, under **Make something**, open **Game edits** and click **Game routine edit** and pick a routine by its internal name.',
        'Read **When the game runs it** and **Its rows, as the game has them** to find the row you want.',
        'Under **Change or take out a row**, click **+ Change a row** and pick it by its rule. Write what changes, or choose **Take it out of the routine**.',
        'Under **New rows**, click **+ Add a row** for changes of your own, with the rule they need.',
      ] },
      { tip: 'To keep a row but stop it in your story, give it a rule under **Also only runs if**. The game’s own changes then stay as they are the rest of the time.' },
      { p: 'Your mod holds only your changes. If a game update changes a row you changed, the game skips your change and the load report says so. For a routine of your own, see **Make changes by themselves**.' },
      { h: 'Test it in the game' },
      { steps: PLAY('Make the row’s rule true. The next time the game runs the routine, look at the resource or the memory item it changes.') },
    ],
  },
  {
    id: 'journal',
    title: 'Write in the player’s journal',
    minutes: 3,
    summary: 'A journal entry, in the player’s words, written by a change or once a rule holds.',
    body: [
      { p: 'A **journal entry** is a line in the journal’s Decisions page, under a turn: “I signed the finance bill, and the unions marched.” The game’s own entries record the player’s choices this way.' },
      { steps: [
        'In the left menu, under **Make something**, open **Story** and click **Journal entry**, write its text and say which turn the journal lists it under (usually the turn it is written in).',
        'Add it from a change elsewhere (an option, a line, a bill): **Add journal entry**, then pick it. Or give it a rule under **Written once this holds**.',
      ] },
      { p: 'The editor makes the memory item that shows it. Pick one of yours under **Shown while** to write it simply by setting that item to yes.' },
      { h: 'Test it in the game' },
      { steps: PLAY('Make the change that writes it, then open the journal (the book on the right of the map).') },
    ],
  },
  {
    id: 'recordedit',
    title: 'Change, remove or add any record of the game',
    minutes: 5,
    summary: 'Any kind of record: a bill’s effect, a decision’s option, a journal entry, a desk of the Send Correspondents panel.',
    body: [
      { p: 'A **game record** reaches every record the game keeps, of every kind and in every story: bills, decisions, journal entries, map statuses, characters, the desks of The Neutral Lens’s Send Correspondents panel, and dozens more. It is the plain, complete tool under the friendlier forms: it shows a record’s fields as the game has them, and you change what you need.' },
      { steps: [
        'Under **Set up**, step 3, pick the files in `StoryMods` again after starting the game once with Story Kit 0.3.0: it then has the `records-….json` files.',
        'In the left menu, under **Make something**, open **Game edits** and click **Game record**.',
        'Pick the **kind of record**, then the **record** (search by its title or internal name).',
        'Next to a field, click **Change** to give it a new value; next to a rule, **Also only if** or **Either**; next to changes, **Also do**; next to a list, **Add**, or **Take it out** on one of its entries.',
      ] },
      { h: 'Remove a record, or make a new one' },
      { p: 'Tick **Remove this record from the game** to take it out; the form says which records of the game still name it. To add a record of any kind, choose **Make a new record from one of the game’s**, pick the record to start from, and change what differs: its internal name is the new record’s name. A new journal entry, for example, is made from one of the game’s, with your own text and the memory item that shows it.' },
      { p: 'Your mod holds only your changes, each with a fingerprint of what it changes. If a game update changes that field, the game skips your change and the load report says so.' },
      { h: 'Test it in the game' },
      { steps: PLAY('Play to where the record comes up and check it reads and works as you changed it.') },
    ],
  },
  {
    id: 'turncode',
    title: 'Change what one of the game’s turns does by itself',
    minutes: 3,
    summary: 'The changes a game turn or one of its steps makes when it begins, or the rule a turn needs.',
    body: [
      { p: 'The game runs some changes by itself when a turn begins, or when one of its steps begins, and some turns need a rule: when it fails as play reaches the turn, the story ends there and the epilogue plays (Rizia ends this way when its last turn’s rule fails). A **change to a game turn** adds to those changes, replaces them, or changes the rule.' },
      { steps: [
        'In the left menu, under **Make something**, open **Game edits** and click **Change to a game turn**.',
        'Pick **the game’s turn**, then **what to change**: the changes when the turn begins, the changes when one of its steps begins (pick the step), or the rule the turn needs. **The game has** shows what is there now.',
        'Pick **how**: add your changes to the game’s, or replace them; for a rule, replace it, or add one that must hold too (**also only if**) or is enough by itself (**or if**).',
        'Write your changes or rule. Under **Only while**, a rule keeps your change to the games your story is about; otherwise the game’s own code runs.',
      ] },
      { p: 'Your mod holds only your code, with a fingerprint of the game’s. If a game update changes the game’s code, the game leaves yours out and the load report says so.' },
      { h: 'Test it in the game' },
      { steps: PLAY('Play into that turn and check the changes happened (the top bar, a memory item in the playtest).') },
    ],
  },
  {
    id: 'varstart',
    title: 'Start one of the game’s memory items at another value',
    minutes: 2,
    summary: 'A bigger budget at the start, a flag already set: where a new game begins.',
    body: [
      { p: 'Every memory item of the game starts a new game at a value of its own: Rizia’s energy at 11, most yes/no items at no. A **game memory start** changes that value.' },
      { steps: [
        'In the left menu, under **Make something**, open **Game edits** and click **Game memory start**.',
        'Pick the **memory item** (search by its name). **The game starts it at** shows its value now.',
        'Under **Start it at**, write the new value: yes or no, a whole number, or a text.',
      ] },
      { p: 'Only a new game starts at the new value; a game loaded from a save keeps the values it was saved with. To change a value in the middle of a story, use changes in a scene or a routine instead. If a game update changes the game’s starting value, the game keeps its own and the load report says so.' },
      { h: 'Test it in the game' },
      { steps: PLAY('Start a new game and look at the value (the top bar, or a memory item in the playtest).') },
    ],
  },
  {
    id: 'scenegate',
    title: 'Keep a game scene from coming up',
    minutes: 3,
    summary: 'One of the game’s conversations, decisions or bills comes up only while a rule of yours holds.',
    body: [
      { p: 'A **game scene gate** adds a rule of yours to one of the game’s own scenes. The game’s rule stays: the scene comes up only when both hold. While yours doesn’t, the game passes the scene by, as it does any scene whose rule fails, and the rest of the turn goes on.' },
      { p: 'Use it when your story makes a scene of the game wrong: talks with a country your story has gone to war with, an offer your story has already turned down. Make the rule hold in every game your story doesn’t touch, so those games stay as the game wrote them.' },
      { steps: [
        'In the left menu, under **Make something**, open **Advanced** and click **Game scene gate**.',
        'Pick the scene. The list says when the game’s schedule brings it up.',
        'Under **Only while**, add your rule, such as “Sordland’s money was turned away is no”.',
      ] },
      { h: 'Test it in the game' },
      { steps: PLAY('Play to the scene’s turn, once with your rule holding and once with it not: the scene comes up only the first time.') },
    ],
    tryIt: {
      label: 'Add this gate',
      build: mod => {
        const flag = memory(mod, 'TurnedSordlandAway', 'Boolean', 'The King turned Sordland’s bankers away; their offer of investment no longer comes up.');
        return { items: [made(mod, 'scenegate', 'No Sordland money once turned away', { scene: 'Turn04_Decision_SordlandOffersInvestment', rule: `${flag} == false` })] };
      },
    },
  },
  {
    id: 'instgate',
    title: 'Hold back the game’s own changes',
    minutes: 4,
    summary: 'Rows of one of the game’s conditional instructions, such as a report published on a set turn, run only while a rule of yours holds.',
    body: [
      { p: 'The game changes some things by itself, with no scene to carry them: a **conditional instruction** checks its rows every step or scene, and each row whose rule holds makes its changes (publishes a report, gives the King a trait, moves a number). A **game instruction gate** adds a rule of yours to some of those rows.' },
      { steps: [
        'In the left menu, under **Make something**, open **Advanced** and click **Game instruction gate**.',
        'Pick the instruction. **Rows it gates** lists its rows as your copy of the game has them.',
        'Under **Only the rows that mention**, write a name from the row you want, such as the report it publishes. The marked rows are the ones your rule holds back. Leave it empty for every row.',
        'Under **Only while**, add your rule.',
      ] },
      { p: 'The rows keep their own rules, and a row held back is not run later: if its own rule only holds on one step, it is gone for that game.' },
      { h: 'Test it in the game' },
      { steps: PLAY('Play past the row’s turn and step: the report stays out of the reports list while your rule doesn’t hold.') },
    ],
    tryIt: {
      label: 'Add this gate',
      build: mod => {
        const flag = memory(mod, 'QuietZille', 'Boolean', 'Zille is quiet in this story: the game’s report on the arrests after the bombing is not published.');
        return { items: [made(mod, 'instgate', 'No arrests report in a quiet Zille', { instruction: 'NarrativeSupport_Zille_Part1', mentions: 'Reports_Turn03_Zille_PostBombingArrests', rule: `${flag} == false` })] };
      },
    },
  },
  {
    id: 'warwizard',
    title: 'Write a war on the war map',
    minutes: 5,
    summary: 'A whole war from a few answers: phases, a decision to declare it, reports and news.',
    body: [
      { p: 'Wars are fought on the **war table**: a board of tiles and units. Rizia has its own; in Sordland and The Neutral Lens the kit (0.6.2 or newer) lays out Rizia’s. The **war wizard** writes a whole war from a few answers.' },
      { steps: [
        'Connect the war index (Set up).',
        'In the left menu, under **Make something › Step by step**, click **New war on a map**.',
        'Name the operation and the enemy, pick the turns of its phases, and say what winning means.',
        'Click **Write the war**. It writes the operation, a decision that declares the war, the reports for winning and losing, and news of the outcome.',
      ] },
      { h: 'Test it in the game' },
      { steps: PLAY('Declare the war with the decision. In the phase’s turn, open the war map from the war’s place, and fight.') },
    ],
  },
  {
    id: 'warop',
    title: 'Set up a war operation',
    minutes: 8,
    summary: 'The board, the phases, events during the battle, objectives and what winning means.',
    body: [
      { p: 'A **war operation** is one battle on the war table. Its **phases** come up in the story like decisions; each opens the war map with the **board** you set up.' },
      { terms: [
        ['Board', 'Which tiles are in play, who holds them, forts, supply lines and the enemy’s units. Start from one of the game’s operations and change it, or from your own war map.'],
        ['Events', 'Something that happens on a war turn or when a tile changes hands: a scene over the map, changes, or units that **land**. A landing puts units of a side on free tiles near the first tile you list that the side still holds (a port, say), at a turn or once a rule holds.'],
        ['Objectives', 'Tiles the player is asked to take.'],
        ['Result', 'A rule that says whether the operation was won, and the reports for winning and losing.'],
      ] },
      { steps: [
        'Open an operation (or write one with the wizard).',
        'Click tiles on the board to change who holds them, add forts and units.',
        'Add an event on war turn 2: “Our scouts see the enemy’s reserves.”',
        'Check the result rule.',
      ] },
      { h: 'Test it in the game' },
      { steps: PLAY('Open the phase from the war’s place on the map: the war table shows your board.') },
    ],
  },
  {
    id: 'gamewar',
    title: 'Rebalance one of the game’s wars',
    minutes: 3,
    summary: 'More war turns, fewer enemy reinforcements, a stronger fort, in Rizia’s own operations.',
    body: [
      { p: 'A **game war rebalance** changes one of Rizia’s own war operations without rebuilding it. What you leave as the game’s stays the game’s: its phases, units, events and the story around them.' },
      { steps: [
        'In the left menu, under **Make something**, open **War** and click **Game war rebalance**.',
        'Pick **the game’s operation**: Operation 1, Operation 2 or the tutorial.',
        'Set a **war setting**: 14 war turns per phase, say, or enemy reinforcements only below 5 units.',
        'Under **Tiles**, add a tile and give it a fort of 2, or have the enemy hold it.',
      ] },
      { p: 'The settings hold only while that operation is on the table. A tile the game itself strengthens by rule (its stronger border forts) still follows the game’s rule. Only one mod can rebalance an operation: the first one loaded keeps it.' },
      { h: 'Test it in the game' },
      { steps: PLAY('Open the operation’s phase: the war map shows your forts, and the turn counter your number of turns.') },
    ],
  },
  {
    id: 'phasetext',
    title: 'Tell a war phase by phase',
    minutes: 7,
    summary: 'A codex history or a paper that tells every phase of a war in its own sentence, and how each went against the last.',
    body: [
      { p: 'A war of several phases leaves a different story each time: the first phase took the harbor, the second was thrown back, the third took the hills. A text can tell it all if the operation **keeps** what each phase did, and a part of the text is **told for each phase**.' },
      { terms: [
        ['What each phase keeps', 'In the war operation, a list of memory items (facts about the phase: “took its aim”, “the city it took”). When a phase ends, after your facts are checked, each is copied as the phase left it: Item_P1 for the first phase, Item_P2 for the second. Any rule can name a copy (“Took_P1 is yes”).'],
        ['Told for each phase', 'In a text made of parts, **+ Add parts told for each phase…** adds a group of parts told once for every phase played, in order. In its parts, a kept item reads as that phase left it, and the operation’s “phases played” is the phase’s number: {Set.War_Op_PhasesPlayed:R} writes “Phase II”.'],
        ['Only the first or the last', 'A group can tell only the first or the last phase it has something to say about: “the city fell in the second phase”.'],
      ] },
      { steps: [
        'Make a fact for the phase just fought, such as “took its aim” (yes while the aim’s city is yours), and one that names the city it took.',
        'Open the war operation, and under **What each phase keeps** add both.',
        'Write a codex entry “The Iron Gate War”. Make its text of parts: a first part that opens the history, then **+ Add parts told for each phase…** and pick the operation.',
        'In the group, write a part with two choices: “Phase {…PhasesPlayed:R} took {the city}.” while it took its aim, else “Phase {…PhasesPlayed:R} was thrown back.”',
        'Add a last part outside the group for how the war ended.',
      ] },
      { p: 'A paper on one phase can use the copies too: the third phase’s article can say “after the setback of the second phase” with a rule on the second phase’s copy, since it is written once, when the third phase ends.' },
      { h: 'Test it in the game' },
      { steps: PLAY('Fight two phases of the war, then open the codex: the history tells each phase in its own sentence.') },
    ],
  },
  {
    id: 'warsettle',
    title: 'Let a war phase be settled without the map',
    minutes: 6,
    summary: 'The generals fight the phase: strengths are weighed, an outcome is picked, the front moves and both sides lose men.',
    body: [
      { p: 'Sometimes the player hands a battle to the generals. A war operation can **settle a phase without the war map** while a rule holds: when the player opens the phase, the kit weighs both sides, picks an **outcome**, moves the front, books the losses and ends the phase as the map would.' },
      { terms: [
        ['Forces', 'Our unit types and what each is worth: the reserve and the units on the board are counted, each times its weight.'],
        ['Multiplier and enemy', 'Our strength is multiplied by the multiplier (the plan, the weather, morale) and set against the enemy’s strength. Both can be sums of your mod’s values.'],
        ['Ratio', 'Ours divided by theirs. With luck, it moves up or down by up to that share, the same way every time for the same phase and turn.'],
        ['Outcomes', 'Tried in order: the first whose ratio is reached and whose rule holds is the one. Each says how the ground moves (every aim taken, the nearest, half the road, none, or falling back), which share of our units and of the enemy’s is lost, and its own changes.'],
      ] },
      { steps: [
        'Open a war operation and find **Settled without the war map**.',
        'Write the rule, for example the yes/no a decision sets when the player hands over command.',
        'Add our forces: infantry 1, tanks 1.5.',
        'Write the enemy’s strength, add the aims (the tiles to take), and add outcomes from the best down: won at 1.0, held at 0.6, and falling back at 0.',
      ] },
      { p: 'The ratio and the outcome are kept as the operation’s war facts, so a report or the next conversation can tell the player how it went.' },
      { h: 'Test it in the game' },
      { steps: PLAY('Make the rule hold, then open the phase from the war’s place: no map opens, the phase ends, and the report and the reserves show what happened.') },
    ],
  },
  {
    id: 'objective',
    title: 'Give the player a war objective',
    minutes: 3,
    summary: 'A tile to take, listed on the war map, with changes when it starts and when it is done.',
    body: [
      { p: 'A **war objective** asks the player to take one tile. It is listed on the war map while it runs, and done when the tile is taken.' },
      { steps: [
        'In the left menu, under **Make something**, open **War** and click **War objective**, and write its title and text.',
        'Pick the tile.',
        'Start it from an operation (under its **Objectives**) or from a change with **Start war objective**.',
      ] },
      { h: 'Test it in the game' },
      { steps: PLAY('In the war, the objective is listed on the map. Take the tile and it is marked done.') },
    ],
  },
  {
    id: 'unittype',
    title: 'Make a new kind of unit',
    minutes: 5,
    summary: 'A unit that starts as a copy of a game unit, with its own name, strength and pictures.',
    body: [
      { p: 'A **unit type** is a new kind of unit for the war map. It starts as a copy of one of the game’s units (its model and sounds) and you change its name, side, strength, abilities, costs and pictures.' },
      { steps: [
        'In the left menu, under **Make something**, open **War** and click **Unit type**. Name it “Royal Guard”.',
        'Pick the unit it copies, such as **Infantry**.',
        'Change its attack, defence and organization.',
        'Upload its picture (512×512) and its small icon (128×128).',
        'Place it on a board, as an enemy unit or a city, or let the player deploy it.',
      ] },
      { h: 'Test it in the game' },
      { steps: PLAY('Open a war that uses it. Click the unit to see its card.') },
    ],
  },
  {
    id: 'warmap',
    title: 'Draw your own war map',
    minutes: 8,
    summary: 'A picture of yours with tiles drawn on it, to fight on instead of the Pales map.',
    body: [
      { p: 'A **war map** is a picture you upload, with **tiles** you draw on it. The game shows your picture on its war table and makes a tile for every tile you draw.' },
      { steps: [
        'In the left menu, under **Make something**, open **War** and click **War map** and upload its picture.',
        'Draw tiles: click to place the corners of a tile, close it, and name it.',
        'Mark sea tiles, and let the editor find each tile’s neighbours.',
        'In an operation, under its board, choose **Starts from** your map.',
      ] },
      { h: 'Test it in the game' },
      { steps: PLAY('Open the operation: the war table shows your picture and tiles.') },
    ],
  },
  {
    id: 'narrativewar',
    title: 'Write a war told in decisions',
    minutes: 5,
    summary: 'A war without a war map: news from the front, orders in decisions, and a score that decides how it ends.',
    body: [
      { p: 'Not every war needs a board. Some are told: news comes from the front, the player gives orders in decisions, and a **war score** decides how it ends. The wizard writes it from a few answers, in any story.' },
      { steps: [
        'In the left menu, under **Make something › Step by step**, click **New war in decisions**.',
        'Name the war and the enemy, the turn it can be declared, the turns of its fronts, the turn it ends, and the score to win.',
        'Click **Write the war**. It writes a decision to declare it, one decision per front (attack +2, hold +1, fall back +0), a card in the overview while it lasts, the decision that ends it, news of victory and of peace, and the enemy country’s relation (at war) when it is on the map.',
      ] },
      { h: 'Test it in the game' },
      { steps: PLAY('Declare the war in its turn. Give orders at each front, then see how it ends.') },
    ],
  },
];

export type { Item };
