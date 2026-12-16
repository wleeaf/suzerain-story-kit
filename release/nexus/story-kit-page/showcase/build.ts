// The showcase story mod of the Nexus page: "The Silent Bell", a short Rizia story beat on turn 1 that uses the kit's
// main kinds of content, so the page's gallery can show each one in the game next to its form in the editor:
//   - a change to one of the game's own conversations (Hugo's political overview): two lines rewritten and a new
//     answer added to one of its menus, which leads to a new choice that costs Budget;
//   - a new place on the map (the bell foundry) with a new conversation on it;
//   - a news article with its own picture, a report, a codex entry with a picture, and a decree.
// It is the same project the website writes (project.modkit.json opens in the editor), compiled with the editor's own
// compiler, as "Download" does:
//   node --experimental-strip-types build.ts <game-index.json> <dialogue-index-StoryPack_Rizia.json> <out dir>
// writes <out dir>/the-silent-bell (the mod folder, ready for StoryMods) and project.modkit.json here.
import { readFileSync, writeFileSync, mkdirSync, rmSync } from 'node:fs';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { compile } from '../../../../editor/src/lib/compile.ts';
import { modFiles } from '../../../../editor/src/lib/exporter.ts';
import { zip } from '../../../../editor/src/lib/zip.ts';
import { pngSize, toBase64 } from '../../../../editor/src/lib/images.ts';
import { newEdit, type ConvEdit } from '../../../../editor/src/lib/types/convedit.ts';
import type { Mod, ModImage, Block } from '../../../../editor/src/lib/model.ts';

const here = dirname(fileURLToPath(import.meta.url));
const [ixPath, dxPath, outDir] = process.argv.slice(2);
if (!ixPath || !dxPath || !outDir) { console.error('usage: build.ts <game-index.json> <dialogue-index-StoryPack_Rizia.json> <out dir>'); process.exit(2); }
const ix = JSON.parse(readFileSync(ixPath, 'utf8'));
const dx = JSON.parse(readFileSync(dxPath, 'utf8'));

function picture(name: string): ModImage {
  const b = new Uint8Array(readFileSync(`${here}/art/${name}.png`));
  const size = pngSize(b);
  if (typeof size === 'string') throw new Error(`${name}.png: ${size}`);
  return { name, w: size.w, h: size.h, data: toBase64(b) };
}

// The game's lines the edits attach to, found by id; the fingerprint is checked so a game update that changed them
// is noticed here (and by the runtime, which then leaves the edit out).
const node = (id: string, expect: string) => {
  for (const d of dx.dialogues) for (const n of d.nodes) if (n.id === id) {
    if (n.f !== expect) throw new Error(`${id} changed in the game (fingerprint ${n.f}, expected ${expect})`);
    return n;
  }
  throw new Error(`${id} isn't in the dialogue index`);
};
const CONV = 'Turn01_A_TorasPoliticalOverview';
const seatedWithVina = node('0x010000520000DF43', '5e81ca73');   // "Vina walked over to the table ... I turned to my uncle."
const seatedAlone = node('0x010000520000DF5B', 'b96ffd32');      // "I made my way over to the chair. ... I turned to my uncle."
const portraits = node('0x01000057000057BE', 'fd99093f');        // "As I listened to him, my eyes drifted towards the back wall."

const S = 'TheSilentBell';
const line = (id: string, speaker: string, text: string): Block => ({ t: 'line', id, speaker, text });
// Fixed ids (newEdit draws random ones), so the same build gives the same project file and zip.
const edit = (op: ConvEdit['op'], n: { id: string; f: string; r?: 1 }, more: Partial<ConvEdit> & { id: string }): ConvEdit => {
  const e = newEdit(op, n.id, n.f, n.r ? 'option' : 'line');
  e.option.id = `${more.id}-option`;
  return { ...e, ...more };
};

const silence = 'Through the tall windows I could see the cathedral tower. Its great bell had cracked on the last stroke of my father’s funeral, and Porte Drazon had not heard it since.';
const edits: ConvEdit[] = [
  edit('text', seatedWithVina, { id: 'e-text-vina',
    text: `Vina walked over to the table as I made my way to the red velvet chair. ${silence} Once we were all seated, I turned to my uncle.` }),
  edit('text', seatedAlone, { id: 'e-text-alone',
    text: `I made my way over to the chair. ${silence} Once we were both seated, I turned to my uncle.` }),
  // The menu with "How have you been?" follows one line with Vina in the room and another without her: the new answer
  // joins both menus ("Add an option to the menu after this", the second line under "also").
  edit('menuoption', seatedAlone, { id: 'e-new-answer', then: 'goto', target: portraits.id, targetExpect: portraits.f,
    also: [{ id: seatedWithVina.id, expect: seatedWithVina.f }], option: {
    id: 'bell', menu: '"Why is the cathedral bell still silent?"', text: '', cond: '', effects: '', once: true, body: [
      line('b1', 'Hugo Toras', '"The bell? It cracked the day we buried Valero, Romus. The old women in the market call it an omen."'),
      line('b2', 'Hugo Toras', '"Master Orsolya Benn of the Drazon foundry has offered to cast a new one. She only asks the Crown to pay for the bronze."'),
      { t: 'choice', id: 'b3', options: [
        { id: 'pay', menu: '"Pay for the bronze. Rizia should hear its bell again."', text: '', cond: '',
          effects: `RiziaDLC.Resources_Budget -= 1;\n${S}.NewBell = true;\nEnableToken("${S}_TheBellFoundry");\nEnableCodexEntry("${S}_TheGreatBell");\nEnableNews("${S}_ANewVoiceForTheCathedral");`,
          body: [line('b4', 'Hugo Toras', '"A generous start to your reign. I’ll send word to the foundry tonight."')] },
        { id: 'wait', menu: '"Let it stay silent for now. The treasury comes first."', text: '', cond: '', effects: '',
          body: [line('b5', 'Hugo Toras', '"As you wish. Silence has a dignity of its own."')] },
      ] },
    ] } }),
];

const mod: Mod = {
  format: 1, id: 'the-silent-bell', name: 'The Silent Bell', version: '1.0.1', pack: 'StoryPack_Rizia', idSeed: '5B11',
  description: 'A Story Kit showcase: the cathedral bell of Porte Drazon is cracked, and King Romus can pay for a new one. A fan-made example, not part of the game.',
  images: ['bell_foundry', 'new_bell'].map(picture),
  variables: [
    { name: `${S}.NewBell`, type: 'Boolean', value: 'False', description: 'The Crown paid for a new cathedral bell.' },
    { name: `${S}.Inscription`, type: 'String', value: '', description: 'Whose name the new bell carries.' },
  ],
  conversations: [{
    key: `${S}_TheBellfounder`, autoKey: false, title: 'The Bellfounder', subtitle: 'The Drazon Bell Foundry', type: 'Personal',
    token: `${S}_TheBellFoundry`, placement: { mode: 'after', fragment: CONV }, condition: `${S}.NewBell == true`,
    onBegin: '', onEnd: `EnableReport("${S}_TheMouldIsReady");`, music: 'auto', sections: [],
    body: [
      line('f1', 'Narrator', 'The foundry yard smelled of wet clay and charcoal. A new frame of oak stood over the casting pit, waiting for its bell.'),
      line('f2', 'Narrator', 'Master Orsolya Benn wiped her hands on her apron before she bowed. "Your Majesty. The bronze arrived this morning. We pour at dawn."'),
      line('f3', 'Narrator', '"Every bell in Porte Drazon carries a name around its rim," she said. "Whose name shall this one carry?"'),
      { t: 'choice', id: 'f4', options: [
        { id: 'mine', menu: '"Mine. Let the city remember who rang it again."', text: '', cond: '', effects: `${S}.Inscription = "Romus";\nRiziaDLC.Resources_Authority += 1;`,
          body: [line('f5', 'Narrator', 'She nodded and chalked the letters on the mould herself: ROMUS REX.')] },
        { id: 'valero', menu: '"My father’s. It fell silent for him."', text: '', cond: '', effects: `${S}.Inscription = "Valero";`,
          body: [line('f6', 'Narrator', 'For a moment she said nothing. Then she chalked the letters on the mould: IN MEMORY OF VALERO.')] },
      ] },
      line('f7', 'Narrator', 'When I left the yard, the furnace was already roaring.'),
    ],
  }],
  items: [
    {
      id: 'place', type: 'mapplace', key: `${S}_TheBellFoundry`, autoKey: false, title: 'The Drazon Bell Foundry',
      base: 'Rizia_City_PorteDrazon', east: 0.045, north: -0.035, kind: 'Event', subtitle: 'Porte Drazon', picture: 'bell_foundry',
      description: 'The oldest foundry in Porte Drazon. Its masters have cast the city’s bells for two hundred years.\n\nThis winter it casts a new one for the cathedral.', shown: false,
    },
    {
      id: 'news', type: 'news', key: `${S}_ANewVoiceForTheCathedral`, autoKey: false, title: 'A New Voice for the Cathedral',
      text: 'The great bell of Porte Drazon, silent since the funeral of King Valero, is to be recast. The palace confirmed yesterday that the Crown will pay for the bronze.\n\nMaster Orsolya Benn of the Drazon foundry expects the new bell to be raised into the cathedral tower before the spring feast. "It will be heard from the river to the palace," she told the Herald.',
      newspaper: 'Newspaper_RoyalHerald', picture: 'new_bell', publish: 'change', rule: '',
    },
    {
      id: 'report', type: 'report', key: `${S}_TheMouldIsReady`, autoKey: false, title: 'The Mould Is Ready',
      text: 'The Drazon foundry reports that the mould for the new cathedral bell has been dried and sealed, and the bronze is melting.\n\nMaster Benn asks that the bell be blessed before it is raised.',
      kind: 'Default', token: `${S}_TheBellFoundry`, show: 'change', rule: '',
    },
    {
      id: 'codex', type: 'codex', key: `${S}_TheGreatBell`, autoKey: false, title: 'The Great Bell of Porte Drazon',
      topic: 'CodexTopic_Locations_Landmarks', picture: 'bell_foundry',
      text: 'The great bell of the cathedral of Porte Drazon rang for every coronation, wedding and funeral of the royal house for a century.\n\nIt cracked on the last stroke of King Valero’s funeral. King Romus paid for a new one in the first month of his reign.',
      keywords: 'great bell, cathedral bell', unlock: 'change', rule: '',
    },
    {
      id: 'decree', type: 'decree', key: `${S}_RingTheBells`, autoKey: false, title: 'Ring the Bells for the New Reign',
      description: 'Every church in Rizia rings its bells at noon on the first day of the new reign, led by the new great bell of Porte Drazon.',
      category: 'Religion', panel: '', cost: '-1 Budget\n+1 Authority',
      unlock: 'start', availableIf: `${S}.NewBell == true`, fromTurn: null, fromStep: null, blocked: [],
      onEnact: 'RiziaDLC.Resources_Budget -= 1;\nRiziaDLC.Resources_Authority += 1;',
      reactions: [{ councillor: 'DecreeApproval_HugoToras', approval: 1, rule: '', otherwise: 0 }],
    },
    { id: 'edit', type: 'convedit', key: `${S}_HugosOverview`, autoKey: false, title: 'Hugo mentions the bell', conversation: CONV, edits },
  ],
};

// Credits for what the mod borrows, written next to mod.json (the runtime reads only mod.json, data, kit and images).
const CREDITS = `The Silent Bell ${mod.version}: a Suzerain Story Kit showcase mod. Fan-made, not part of the game.

News picture (images/new_bell.png): "Casting the Suffrage 'Liberty Bell' at Troy", Bain News Service, 1910s.
Library of Congress, Prints and Photographs Division, George Grantham Bain Collection, https://lccn.loc.gov/2014698748
(no known restrictions on publication; public domain). Copy used:
https://commons.wikimedia.org/wiki/File:Casting_the_Suffrage_%22Liberty_Bell%22_at_Troy_LCCN2014698748.jpg
Cropped, the foundry's name painted out of its sign, toned to newsprint.

The foundry picture (images/bell_foundry.png) and all text: made for this mod; MIT licence, as the Story Kit.
`.replace(/\n/g, '\r\n');

const out = compile(mod, ix, dx, null);
for (const p of out.problems) console.log(p.level.toUpperCase(), p.text);
writeFileSync(`${here}/project.modkit.json`, JSON.stringify(mod, null, 1));
const target = `${outDir}/${mod.id}`;
rmSync(target, { recursive: true, force: true });
const files: Record<string, string | Uint8Array> = { ...modFiles(mod, out), 'CREDITS.txt': CREDITS };
for (const [path, content] of Object.entries(files)) {
  mkdirSync(dirname(`${target}/${path}`), { recursive: true });
  writeFileSync(`${target}/${path}`, content);
}
// The zip the editor's Download gives (the Nexus page's optional file).
const z: any = zip(Object.fromEntries(Object.entries(files).map(([k, v]) => [`${mod.id}/${k}`, v])));
writeFileSync(`${here}/${mod.id}-${mod.version}.zip`, z instanceof Uint8Array ? z : new Uint8Array(await z.arrayBuffer()));
console.log(`wrote ${target} (${Object.keys(out.files).length} data files, ${Object.keys(out.kit).length} kit files, ${out.errors.length} errors)`);
process.exitCode = out.errors.length ? 1 : 0;
