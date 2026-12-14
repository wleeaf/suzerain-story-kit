// A Rizia mod that uses every story type of milestone 5: Wehlen offers a treaty over the Havas bridge. Calls come in
// a set order across three steps (scene orders, the call scheduler of F13); a choice panel sets the terms; a bill
// ratifies them; a status on Havas shows the works; a codex entry, a foreign relation and a lasting change follow
// from the treaty; an ending closes the story with a last scene, epilogue lines and summary lines; and a war told in
// decisions (the narrative war wizard) is fought with Zille. Used by core.test.ts and export-sample.ts (--story).
import type { Conversation, Mod } from '../src/lib/model.ts';
import type { GameIndex } from '../src/lib/gameindex.ts';
import { makeNarrativeWar } from '../src/lib/narrativewar.ts';
import { artImage } from './sample-mod.ts';

const S = 'HavasTreaty';
const call = (key: string, title: string, with_: string, order: Conversation['order'], lines: string[], onEnd = ''): Conversation => ({
  key, autoKey: false, title, subtitle: 'A telephone call', type: 'Diplomacy', token: 'Rizia_City_PorteDrazon',
  placement: { mode: 'with', fragment: with_ }, condition: '', onBegin: '', onEnd, order,
  body: lines.map((text, i) => ({ t: 'line' as const, id: `${key}_l${i}`, speaker: 'Hugo Toras', text })),
});

export function sampleStory(ix: GameIndex): Mod {
  const mod: Mod = {
    format: 1, id: 'havas-treaty', name: 'Havas Treaty', version: '0.1.0', description: 'Wehlen offers a treaty over the Havas bridge.', pack: 'StoryPack_Rizia', idSeed: 'A7E5',
    images: ['havas_dusk', 'treaty_seal'].map(artImage),
    variables: [
      { name: `${S}.Signed`, type: 'Boolean', value: 'False', description: 'Rizia signed the Havas treaty.' },
      { name: `${S}.Ratified`, type: 'Boolean', value: 'False', description: 'The bill ratifying the treaty was signed.' },
      { name: `${S}.Goodwill`, type: 'Integer', value: '0', description: 'Goodwill of Wehlen during the talks.' },
      { name: `${S}.Concessions`, type: 'Integer', value: '0', description: 'Concessions Rizia made in the talks.' },
      { name: `${S}.BridgeOpen`, type: 'Boolean', value: 'False', description: 'The new bridge is open.' },
    ],
    conversations: [
      // The call scheduler: four calls, in a set order, across three steps.
      call(`${S}_CallFromWehlen`, 'A Call from Wehlen', 'Turn01_A_TorasPoliticalOverview', { after: [], before: ['Turn01_A_TorasPoliticalOverview'], blocksWar: false, blocksTurnEnd: true },
        ['The ambassador of Wehlen is on the line, Your Majesty.', 'Wehlen offers to share the cost of a new bridge at Havas, in return for a treaty.'],
        `ShowPagedDecisionsPanel("${S}_TermsOfTheTreaty");`),
      call(`${S}_CallFromHavas`, 'A Call from Havas', 'Turn01_A_TorasPoliticalOverview', { after: [`${S}_CallFromWehlen`], before: [], blocksWar: false, blocksTurnEnd: false },
        ['The mayor of Havas called after the ambassador.', 'The town hopes the treaty will bring the bridge at last.']),
      call(`${S}_CallFromTheEngineers`, 'A Call from the Engineers', 'Turn01_EnT_CouncilBriefing', { after: [], before: ['Turn01_EnT_CouncilBriefing'], blocksWar: false, blocksTurnEnd: false },
        ['The engineers say the river is low this month.', 'If the treaty is ratified, they can start at once.']),
      call(`${S}_WehlenCallsBack`, 'Wehlen Calls Back', 'Turn01_Decision_RoyaltyConcertEvent', { after: ['Turn01_Decision_RoyaltyConcertEvent'], before: [], blocksWar: true, blocksTurnEnd: false },
        ['The ambassador of Wehlen called again.', 'Wehlen is pleased with the terms and will send its own engineers.']),
      {
        key: `${S}_LastWord`, autoKey: false, title: 'The Last Word', subtitle: 'Havas', type: 'Diplomacy', token: 'Rizia_City_Havas',
        placement: null, condition: '', onBegin: '', onEnd: '', order: null,
        body: [{ t: 'line', id: 'lw1', speaker: 'Hugo Toras', text: 'The bridge stands, Your Majesty. Wehlen and Rizia cross it every day.' }],
      },
    ],
    items: [
      {
        id: 'cp1', type: 'choicepanel', key: `${S}_TermsOfTheTreaty`, autoKey: false, title: 'Terms of the Havas Treaty',
        description: 'Choose what Rizia offers Wehlen for its help with the bridge.',
        pages: [
          { kind: 'one', title: 'Cost of the bridge', subtitle: 'Who pays for the new bridge?', min: 0, max: null, picture: '',
            options: [
              { title: 'Wehlen pays half', description: '', cond: '', effects: `${S}.Concessions += 1;\n${S}.Signed = true;\nEnableCodexEntry("${S}_TheHavasTreaty");`, bar: 1, counter: 1 },
              { title: 'Rizia pays it all', description: '', cond: '', effects: `RiziaDLC.Resources_Budget -= 1;\n${S}.Signed = true;\nEnableCodexEntry("${S}_TheHavasTreaty");`, bar: 2, counter: 0 },
            ] },
          { kind: 'many', title: 'Promises', subtitle: 'What else does Rizia promise?', min: 1, max: 2, picture: '',
            options: [
              { title: 'Lower tolls for Wehlen carts', description: '', cond: '', effects: '', bar: 2, counter: 1 },
              { title: 'Wehlen engineers on the works', description: '', cond: '', effects: '', bar: 1, counter: 1 },
              { title: 'A Wehlen consulate in Havas', description: '', cond: '', effects: '', bar: 1, counter: 2 },
            ] },
          { kind: 'carousel', title: 'The bridge', subtitle: '', min: 0, max: null, picture: 'havas_dusk',
            options: [
              { title: 'Three stone arches', description: 'The old design, mended and widened.', cond: '', effects: '', bar: 0, counter: 0 },
              { title: 'One steel span', description: 'Faster to build, and Wehlen sends the steel.', cond: '', effects: '', bar: 1, counter: 1 },
            ] },
        ],
        barText: 'Goodwill of Wehlen', barVar: `${S}.Goodwill`, barMin: -5, barMax: 5,
        counterText: 'Concessions', counterVar: `${S}.Concessions`,
        next: '', then: '', mustChange: false,
      },
      {
        id: 'b1', type: 'bill', key: `${S}_TheHavasTreatyAct`, autoKey: false, title: 'The Havas Treaty Act',
        description: 'The Assembly asks the Crown to ratify the treaty with Wehlen over the Havas bridge.\n\nWithout it, no work can begin.',
        hubTitle: '', hubDescription: 'The Assembly awaits your signature.',
        onSign: `${S}.Ratified = true;`, onVeto: `${S}.Signed = false;`, noVeto: '',
        placement: { mode: 'with', fragment: 'Turn01_EnT_CouncilBriefing' }, token: 'Rizia_City_Havas', condition: '', onEnd: '', order: null,
      },
      {
        id: 'st1', type: 'mapstatus', key: `${S}_BridgeWorks`, autoKey: false, title: 'Bridge Works',
        place: 'Rizia_City_Havas', text: 'Engineers from Rizia and Wehlen are building the new bridge.', icon: 'Icons/ui_icon_construction', color: 'OrangeMild',
        show: 'rule', rule: `${S}.Ratified == true`, progress: true, turns: 2, onFull: `${S}.BridgeOpen = true;`, onAdd: '', onRemove: '',
      },
      {
        id: 'cx1', type: 'codex', key: `${S}_TheHavasTreaty`, autoKey: false, title: 'The Havas Treaty',
        topic: 'CodexTopic_History_ImportantEvents', picture: 'treaty_seal',
        text: 'The Havas Treaty between Rizia and Wehlen shared the cost of a new bridge over the river at Havas.\n\nIt was the first treaty signed in the reign of King Romus.',
        keywords: 'Havas Treaty', unlock: 'change', rule: '',
      },
      {
        id: 'fr1', type: 'relation', key: `${S}_WehlenRemembers`, autoKey: false, title: 'Wehlen remembers the treaty',
        country: 'Rizia_Country_Wehlen', levels: [{ rule: `${S}.Signed == true`, level: 'Friendly' }],
        shift: 2, shiftRule: `${S}.Signed == true`, floor: 2, floorRule: `${S}.Ratified == true`, ceiling: null, ceilingRule: '',
      },
      {
        id: 'lc1', type: 'lasting', key: `${S}_AzaroLikesTheBridge`, autoKey: false, title: 'House Azaro likes the bridge',
        value: 'RiziaDLC.Country_HouseAzaro', amount: 2, rule: `${S}.Signed == true`,
      },
      {
        id: 'lc2', type: 'lasting', key: `${S}_GoodwillHolds`, autoKey: false, title: 'Goodwill holds',
        value: `${S}.Goodwill`, amount: 1, rule: `${S}.Ratified == true`,
      },
      {
        id: 'en1', type: 'ending', key: `${S}_TheBridgeBuilder`, autoKey: false, title: 'The Bridge Builder',
        rule: `${S}.Signed == true`, scene: `${S}_LastWord`, epilogueMode: 'before',
        slides: [
          { picture: 'havas_dusk', year: '1964', place: 'Havas', text: 'Years later, the lamps of the Havas bridge still burned every evening.', answer: 'You remembered the day it opened.' },
          { picture: '', year: '1964', place: 'Havas', text: 'Carts from Wehlen and Rizia crossed it side by side, and the town grew around it.', answer: '' },
        ],
        summary: [
          { text: 'You signed the Havas Treaty with Wehlen and built a bridge over the river.', rule: '' },
          { text: 'The bridge opened before the end of your first year.', rule: `${S}.BridgeOpen == true` },
        ],
      },
    ],
  };
  makeNarrativeWar(mod, ix, { name: 'The Zille Border War', enemy: 'Zille', declare: 2, fronts: [3, 4], end: 5, win: 3 });
  return mod;
}
