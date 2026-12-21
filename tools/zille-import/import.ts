// The Zille War importer: reads the 3.1 mod's sources (ZilleWar/*.cs and assets/UserData/ZilleWar) and writes a kit
// project (project.modkit.json, the file the editor opens) and a report of what was converted and what was not.
//
//   node --experimental-strip-types tools/zille-import/import.ts <zille-war repo> <out dir>
//        [--index <game-index.json>] [--dialogue <dialogue-index-StoryPack_Rizia.json>] [--war <war-index.json>]
//        [--db31 <db31.json>]
//
// The game index, dialogue index and war index are the player's own (written by the runtime and tools/war-index.py);
// db31.json is a compact of the 3.1 game's dialogue database (lab, private) used only to find 3.1 entry ids on 4.0.
// Nothing of the game's text or files ends up in the output: game conversations are edited by node id and fingerprint.
// The same inputs give the same project, byte for byte (ids are derived, never random).
//
// Slice 1: the Turn 4 road to war (the decision after Konstantium and the balcony speech), the AN replies they read, the
// Zille war map, and Phase I of Operation Northern Crown with its result reports.
// Slice 2: the declaration of war from the podium at the AN (an option added to the AN's menus, with its ~120 lines),
// the homecoming that evening, the war's state as facts (F2) with Wehlen at war while it lasts, and the city capture
// and loss events (F11): decisions over the war map with their news and reports.
// Slice 3: the War Council (F8), held each war turn, with the state it talks about kept as facts; Phases II and III on
// the same board, carried over from the phase before; Wehzek landings between phases (gap 4); an after-action report at
// the end of every phase and the operation's verdict at its end.
// Slice 4: the supply war: the telephone calls of the war turns (Beatrice, Alvarez, the consulate, Smolak, Hegel, Saltana)
// with each council, settled each turn by a routine and ordered as 3.1's scheduler did (F13); what the calls read about
// the last phase as facts; the per-turn costs as routines (the strait, Beatrice's patience, the Wraclawitz file); and the
// foreign attitudes (F15): Valgsland hostile in the war, Lespia's grievance. 3.1 scene music (PlaySceneMusic) plays as
// "Play music" changes.
// Slice 4b: the General Staff's dispatch after each phase (F10), a text made of parts written once when the phase ends,
// its sentences read from AfterAction.cs for every combination they branch on (dispatch.ts).
// Slice 5: the royal decrees (F17: the wartime, post-war, every-game and action point decrees, with what signing them does),
// what they keep in force (F19: HUD lines and Overview cards as facts, recount rows as lasting changes, step functions as
// routines; the war's own HUD lines and cards), the edits of the game's decrees (F18), and Alvarez's call after the war.
// Slice 6: news, reports, codex and the game's texts in a war game (F22-F25), and auto-resolve (F9).
// Slice 7: the treaty (F20: its three panels of terms, the talks, the map changes and the papers on the signing), the
// public's verdict at the war's end and the victory parade or homecoming (F21), and the national map (F26: the part of
// Zille Rizia holds painted with a front band, the Kreleck isles, the badges, Zille city's token). See late.ts.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { load31 } from './zille31.ts';
import { structure } from './structure.ts';
import { luaCondition, luaScript } from './lua.ts';
import type { Sel } from './zille31.ts';
import { phaseOneBoard, TIERS, UNITS } from './board.ts';
import { findScenes } from './scenes.ts';
import { measure, summary, type Db31 } from './refs.ts';
import { dispatchParts, SEQUENCE } from './dispatch.ts';
import { portPress } from './press.ts';
import { portDecrees, DECREE_FILES } from './decrees.ts';
import { portScenes } from './books.ts';
import { checkRx, rxFiles } from '../../editor/src/lib/records.ts';
import { portLate } from './late.ts';
import { portVanilla, type VanillaStats } from './vanilla.ts';
import { portGates } from './gates.ts';
import { votesFromExpressions, votesFromSource, makeVariables, type Votes } from './vars.ts';
import { EnumVal, TypeRef } from './interp.ts';
import { type Block, type Conversation, type Mod, type Section, eachBlock, newMod, newOption, modSet, keyBody } from '../../editor/src/lib/model.ts';
import { newItem, typeById } from '../../editor/src/lib/types/index.ts';
import { unitVars } from '../../editor/src/lib/types/unittype.ts';
import { newEdit } from '../../editor/src/lib/types/convedit.ts';
import { newEvent, newPhase, warFacts, phaseKey, keptFlagBase } from '../../editor/src/lib/types/warop.ts';
import { openedKeys } from '../../editor/src/lib/compile.ts';
import { MAP_PREFIX, type MapTile } from '../../editor/src/lib/types/warmap.ts';
import { compile } from '../../editor/src/lib/compile.ts';
import { checkWar } from '../../editor/src/lib/warindex.ts';
import { pngSize, toBase64 } from '../../editor/src/lib/images.ts';
import { fpText } from '../../editor/src/lib/fingerprint.ts';
import type { GameIndex } from '../../editor/src/lib/gameindex.ts';

const HERE = dirname(fileURLToPath(import.meta.url));
const STORYMODS = `${process.env.HOME}/.local/share/Steam/steamapps/common/Suzerain/StoryMods`;

// ---------------------------------------------------------------- arguments
const argv = process.argv.slice(2);
const opt = (k: string, d: string) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : d; };
const pos = argv.filter((a, i) => !a.startsWith('--') && !argv[i - 1]?.startsWith('--'));
if (pos.length < 2) { console.error('usage: import.ts <zille-war repo> <out dir> [--index f] [--dialogue f] [--war f] [--db31 f]'); process.exit(2); }
const REPO = resolve(pos[0]), OUT = resolve(pos[1]);
const IX = opt('--index', `${STORYMODS}/game-index.json`);
const DX = opt('--dialogue', `${STORYMODS}/dialogue-index-StoryPack_Rizia.json`);
const WAR = opt('--war', `${process.env.HOME}/Desktop/Projects/suzerain/lab/war-index-4.0.json`);
const DB31 = opt('--db31', `${process.env.HOME}/Desktop/Projects/suzerain/lab/zille-port/db31.json`);
const json = (p: string) => JSON.parse(readFileSync(p, 'utf8'));
const ix: GameIndex = json(IX), dx = json(DX), war = checkWar(json(WAR));
// The records index, beside the dialogue index (what the game's decisions hold, for the edits of their options).
const rx = checkRx(json(opt('--records', DX.replace('dialogue-index-', 'records-'))));
rxFiles[rx.pack] = rx;
/** The game's dialogue nodes by id (from the player's dialogue index: ids and fingerprints, never copied out). */
const dxNodes = new Map<string, any>();
for (const d of dx.dialogues) for (const n of d.nodes) dxNodes.set(n.id, n);
const db31: Db31 | null = existsSync(DB31) ? json(DB31) : null;
mkdirSync(OUT, { recursive: true });

// ---------------------------------------------------------------- what the report collects
interface Note { what: string; where?: string; why: string }
const report = {
  inputs: { repo: REPO, commit: git(REPO, 'rev-parse', 'HEAD'), version: '', gameIndex: String((ix as any).stamp ?? ''), dialogueIndex: String(dx.stamp ?? ''), warIndex: String((war as any).stamp ?? ''), db31: !!db31 },
  coverage: {} as Record<string, any>,
  converted: [] as { what: string; from: string; to: string; route: 'automatic' | 'hand-mapped' }[],
  notConverted: [] as Note[],
  handMapped: [] as Note[],
  problems: [] as string[],
  compile: { errors: [] as string[], warnings: [] as string[] },
  refs: null as any,
};
function git(dir: string, ...a: string[]) { try { return execFileSync('git', ['-C', dir, ...a], { encoding: 'utf8' }).trim(); } catch { return ''; } }

// ---------------------------------------------------------------- the 3.1 mod, run in the interpreter
const z = load31(join(REPO, 'ZilleWar'));
const csproj = readFileSync(join(REPO, 'ZilleWar/ZilleWar.csproj'), 'utf8');
report.inputs.version = csproj.match(/<Version>([^<]+)</)?.[1] ?? '';
const scenes = findScenes(z.interp, z.decls);
const K = (cls: string, name: string) => z.interp.member(new TypeRef(cls), name);
const S = (cls: string, m: string, ...a: any[]) => z.interp.runStatic(cls, m, a);

// ---------------------------------------------------------------- the mod
const mod: Mod = newMod('StoryPack_Rizia');
Object.assign(mod, {
  // The kit port is released as The Zille War 2.x (2.0.0 the first; the 3.1 mod it is made from was 1.5.0, the report names
  // its version). 2.0.1: a won war returns Zille to Rizia in the game's own state and on its maps (LateState, late.ts).
  id: 'zille-war', name: 'The Zille War', version: '2.0.1', idSeed: '5A11',
  description: 'King Romus can go to war for Zille: the road to war after Konstantium, the balcony speech, and Operation Northern Crown on a war map of its own. Ported from the Zille War 3.1 mod.',
});

// Pictures: the war map (map.py composes the 3.1 map sheet and traces the tile masks).
const MAPDIR = join(OUT, 'map');
if (!existsSync(join(MAPDIR, 'zille-map.json')) || !existsSync(join(MAPDIR, 'zille-map.png'))) {
  execFileSync('python3', [join(HERE, 'map.py'), REPO, MAPDIR], { stdio: 'inherit' });
}
const mapJson = json(join(MAPDIR, 'zille-map.json'));
const png = new Uint8Array(readFileSync(join(MAPDIR, 'zille-map.png')));
const size = pngSize(png);
if (typeof size === 'string') throw new Error(`zille-map.png ${size}`);
mod.images.push({ name: 'zille_map', w: size.w, h: size.h, data: toBase64(png) });

// ---------------------------------------------------------------- cities (unit types) and the variable renames
// The 3.1 code named each city's "captured" flag ZilleWar.War_Objective_Captured_<Town>; a city of the kit has the flag
// its unit type makes. Every rule that read the old name reads the new one.
const rename = new Map<string, string>();
const board = phaseOneBoard(z);
report.problems.push(...board.problems.map(p => `Phase I board: ${p}`));
// Phase I's aim, on the map the war opens with (read before anything else changes the interpreter's variables).
const owners = S('ZilleCampaign', 'CurrentOwners');
const info = S('ZilleCampaign', 'Info', S('ZilleCampaign', 'CycleObjective'));
const aim: string = S('ZilleCampaign', 'AimName', info, owners);
const aimTowns: string[] = [...z.interp.member(info, 'Towns')];
const cityItems = new Map<string, any>();
for (const c of board.cities) {
  const town = c.town;
  const it = Object.assign(newItem(mod, typeById('unittype')!, town), {
    class: 'City', base: c.side === 'Enemy' ? UNITS.EnemyCityTemplate : UNITS.PlayerCityTemplate, side: 'RizianArmy',
    description: c.side === 'Enemy' ? `${town}, a city of the Zille region held by Wehlen.` : `${town}, a Rizian town on the Zille front.`,
  });
  it.key = `ZilleWar_City_${town.replace(/[^A-Za-z]/g, '')}`; it.autoKey = false;
  mod.items.push(it);
  cityItems.set(town, it);
  rename.set(S('ZilleOperation', 'CapturedVar', town), unitVars(mod, it).captured.name);
  report.converted.push({ what: `city ${town}`, from: 'ZilleData towns, UnitTypes.City (ZilleOperation.cs:290-300)', to: `unit type ${it.key}`, route: 'automatic' });
}

// ---------------------------------------------------------------- the war map
const map = Object.assign(newItem(mod, typeById('warmap')!, 'The Zille region'), { picture: 'zille_map', camera: 'all' });
map.key = 'ZilleWar_Map_Zille'; map.autoKey = false;
const defence = new Map(board.tiles.map(t => [t.name, t.defence]));
map.tiles = mapJson.tiles.map((t: any): MapTile => ({
  name: t.name, type: t.type, ground: t.ground, shore: !!t.shore, fort: 0, defence: defence.get(t.name) ?? t.defence ?? 'None',
  shape: t.shape, centre: t.centre ?? null, neighbours: t.neighbours,
}));
mod.items.push(map);
report.converted.push({ what: `war map (${map.tiles.length} tiles)`, from: 'assets/UserData/ZilleWar/map (sheet panels, tile masks, zille_tiles.json)', to: `war map ${map.key}`, route: 'automatic' });

// ---------------------------------------------------------------- conversations
const tokenName = (smk: string) => {
  const norm = (s: string) => s.replace(/_/g, '').toLowerCase();
  return (ix.entities.MapTokenData ?? []).find(t => norm(t.name) === norm(smk))?.name ?? smk;
};
const talk = (conv: string) => z.talks.find(t => t.conv === conv);
const sceneOf = (conv: string) => scenes.find(s => s.conv === conv);
const varTexts: string[] = [];
/** A link into the game's own dialogue (3.1 articy id, or 3.1 entry id found on 4.0) as a line of the 4.0 game. */
let refs: ReturnType<typeof measure> | null = null;
const gameLink = (s: Sel): { id: string; expect: string } | null => {
  const id = s.sel === 'articy' ? s.id : s.sel === 'entry' ? refs?.entries.find(e => e.conv === s.conv && e.entry === s.id)?.node : undefined;
  const n = id ? dxNodes.get(id) : undefined;
  return n ? { id: n.id, expect: n.f } : null;
};

interface Slice { conv: string; key: string; placement: Conversation['placement']; condition: string; onEnd?: string; source: string }
const SLICE: Slice[] = [
  { conv: 'ZilleWar/Early/RoadToWar', key: 'ZilleWar_RoadToWar', placement: { mode: 'after', fragment: 'Turn04_FPnT_ANSouthMerkopa' },
    condition: `!${K('AnDeclaration', 'VarDeclared')}`, source: 'DeclarationSpeech.OnStep (DeclarationSpeech.cs:126-160): Turn 4, after the AN, before the winery, when war was not declared at the AN' },
  { conv: 'ZilleWar/Early/BalconyDeclaration', key: 'ZilleWar_BalconyDeclaration', placement: { mode: 'after', fragment: 'ZilleWar_RoadToWar' },
    condition: `${K('DeclarationSpeech', 'VarRoad')} == "war"`, onEnd: `EnableToken("${K('ZilleOperation', 'TokenName')}");`,
    source: 'DeclarationSpeech.OnStep (DeclarationSpeech.cs:156-163): offered once the King chose war after Konstantium' },
  { conv: 'ZilleWar/Early/HomeFromKonstantium', key: 'ZilleWar_HomeFromKonstantium', placement: { mode: 'with', fragment: 'ZilleWar_RoadToWar' },
    condition: `${K('AnDeclaration', 'VarDeclared')} == true && ${K('AnDeclaration', 'VarDeclaredHow')} != "speech" && ${K('WarState', 'VarActive')} == true`,
    source: 'AnHomecoming.OnStep (AnHomecoming.cs:45-75): Turn 4, the evening of a declaration at the AN, before the winery; never after the balcony speech. Placed in the step after the AN (with the road to war, which a declaration at the AN skips)' },
];
for (const s of SLICE) {
  const t = talk(s.conv), sc = sceneOf(s.conv);
  if (!t || !sc) { report.problems.push(`${s.conv}: not found in the 3.1 source`); continue; }
  const start = t.nodes.find(n => n.hooks.some(h => h.at.sel === 'start' && h.at.conv === s.conv)) ?? t.nodes[0];
  const r = structure(t.nodes, start.name, rename, gameLink);
  const c: Conversation = {
    key: s.key, autoKey: false, title: sc.title, subtitle: sc.subtitle, type: sc.type, token: tokenName(sc.token),
    placement: s.placement, condition: s.condition, onBegin: '', onEnd: s.onEnd ?? '', body: r.body, sections: r.sections,
  };
  mod.conversations.push(c);
  for (const p of r.problems) report.notConverted.push({ what: `${s.conv}: a line or link`, why: p });
  report.converted.push({ what: `conversation “${sc.title}” (${t.nodes.length} nodes; ${r.sections.length} shared sections, ${r.actions} action options)`, from: `${s.conv} (${t.file}:${t.line})`, to: `conversation ${s.key}`, route: 'automatic' });
  report.handMapped.push({ what: `when “${sc.title}” is offered`, where: `${sc.file}:${sc.line}`, why: `${s.source}. The 3.1 mod added the scene from C# each step; the port places it ${s.placement!.mode} ${s.placement!.fragment}, shown when ${s.condition}${s.onEnd ? `; on its end ${s.onEnd}` : ''}` });
}

// ---------------------------------------------------------------- the AN: the King's reply, read by the road to war
if (db31) {
  refs = measure(z, db31, dx, ix as any);
  report.refs = summary(refs);
  const an = 'Rizia/Turn 4/FPnT_ANSouthMerkopa';
  const ops = z.vanilla.filter(v => v.op === 'AppendScript' && v.args[0] === an && v.file === 'AnDiagnostics.cs');
  const conv40 = dx.conversations.find((c: any) => c.dialogue === an) ?? dx.conversations.find((c: any) => c.name === 'Turn04_FPnT_ANSouthMerkopa');
  const nodes = dxNodes;
  if (conv40 && ops.length) {
    const ed = Object.assign(newItem(mod, typeById('convedit')!, 'The King’s reply at the AN'), { conversation: conv40.name });
    ed.key = 'ZilleWar_Edit_ANReply'; ed.autoKey = false;
    for (const o of ops) {
      const ref = refs.entries.find(e => e.conv === an && e.entry === o.args[1]);
      const n = ref?.node ? nodes.get(ref.node) : undefined;
      if (!ref || !n || (ref.match !== 'articy' && ref.match !== 'text')) { report.notConverted.push({ what: `AN entry ${o.args[1]}`, where: `${o.file}:${o.line}`, why: `the 3.1 entry was not found on 4.0 (${ref?.match ?? 'no reference'})` }); continue; }
      const code = luaScript(o.args[2], rename);
      code.problems.forEach(p => report.notConverted.push({ what: `AN entry ${o.args[1]} script`, where: `${o.file}:${o.line}`, why: p }));
      const e = newEdit('changes', n.id, n.f, n.r ? 'option' : 'line');
      e.code = code.code;
      ed.edits.push(e);
      varTexts.push(code.code);
    }
    mod.items.push(ed);
    report.converted.push({ what: `${ed.edits.length} changes on the AN conversation (the King’s reply)`, from: 'AnDiagnostics.Register (AnDiagnostics.cs:48), Vanilla.AppendScript by 3.1 entry id', to: `game conversation edit ${ed.key}`, route: 'automatic' });
  }
} else report.notConverted.push({ what: 'the AN reply flags (AnDiagnostics)', why: 'db31.json was not given, so 3.1 entry ids cannot be found on 4.0' });

// ---------------------------------------------------------------- the AN: the declaration of war from the podium
// The 3.1 branch hangs one option ("Answer Wehlen with war.") off three of the King's accusations, each followed by the same
// menu; it becomes one option added to the menus after those three lines. Its ~120 lines are structured from the node
// after the option, with shared sections where they rejoin, and it goes back into the game's AN at two lines.
{
  const AN = 'Rizia/Turn 4/FPnT_ANSouthMerkopa';
  const t = z.talks.find(x => x.conv === AN && x.file === 'AnDeclaration.cs');
  const esc = t?.nodes.find(n => n.name.endsWith('.Escalate'));
  const conv40 = dx.conversations.find((c: any) => c.dialogue === AN) ?? dx.conversations.find((c: any) => c.name === 'Turn04_FPnT_ANSouthMerkopa');
  const gates = (esc?.hooks ?? []).filter(h => h.mode === 'ConditionGated').map(h => gameLink(h.at));
  if (!t || !esc || !conv40 || !gates.length || gates.some(g => !g)) report.problems.push(`${AN}: the declaration branch or its anchors were not found (${gates.filter(g => !g).length} anchors missing)`);
  else {
    const first = esc.next.find(x => x.sel === 'name') as { sel: 'name'; name: string } | undefined;
    const r = structure(t.nodes, first!.name, rename, gameLink);
    const ed = Object.assign(newItem(mod, typeById('convedit')!, 'The declaration of war at the AN'), { conversation: conv40.name });
    ed.key = 'ZilleWar_Edit_ANDeclaration'; ed.autoKey = false;
    const [a0, ...more] = gates as { id: string; expect: string }[];
    const e = newEdit('menuoption', a0.id, a0.expect, 'line');
    e.also = more;
    const cond = luaCondition(esc.cond, rename), fx = luaScript(esc.script, rename);
    [...cond.problems, ...fx.problems].forEach(p => report.notConverted.push({ what: `${esc.name}`, where: `${esc.file}:${esc.line}`, why: p }));
    e.option = { ...newOption(), menu: esc.menu, text: esc.text, cond: cond.code, effects: fx.code, action: esc.speaker === 'Player_Romus_Italic', body: r.body };
    e.sections = r.sections;
    e.then = 'end';
    ed.edits.push(e);
    mod.items.push(ed);
    for (const p of r.problems) report.notConverted.push({ what: `${AN}: a line or link of the declaration branch`, why: p });
    report.converted.push({ what: `the declaration of war at the AN (${t.nodes.length} nodes; ${r.sections.length} shared sections, ${r.actions} action options)`,
      from: `AnDeclaration.Register (AnDeclaration.cs:78), a ConversationInjection gated on ${gates.length} lines`, to: `game conversation edit ${ed.key}: an option added to the menus after ${gates.length} lines`, route: 'automatic' });
  }
}

// ---------------------------------------------------------------- reports
// After every phase the General Staff's dispatch: a won and a lost report per phase, their text made of parts (slice 4b,
// below, once the council's facts exist). The operation's own verdict is shown at its end.
const reportItem = (title: string, text: string) => {
  const it = Object.assign(newItem(mod, typeById('report')!, title), { title, text, kind: 'Default', token: K('ZilleOperation', 'TokenName'), show: 'change' });
  mod.items.push(it);
  return it;
};
const opTitle: string = K('ZilleCampaign', 'OperationTitle');
const phaseTitle = (p: number): string => S('ZilleCampaign', 'PhaseTitle', p);
const phase1 = phaseTitle(1);
const lastObjective = K('WarCouncil', 'VarLastObjective');
/** The aim a phase fought, kept when it ends: its report's versions read this, not the council's last aim, which the
 *  next council changes while the report can still be read. */
const phaseObjective = (p: number) => `ZilleWar.Council_Phase${p}Objective`;
const phaseReports: { won: any; lost: any }[] = [];
for (let p = 1; p <= 3; p++) {
  const pair = { won: null as any, lost: null as any };
  for (const outcome of ['won', 'lost'] as const) {
    const title = p === 1 && outcome === 'lost' ? `${phase1}: After-Action Report (Zille Holds)` : `${phaseTitle(p)}: After-Action Report`;
    const it = reportItem(title, '');
    it.key = `ZilleWar_Report_Phase${p}_${outcome === 'won' ? 'Won' : 'Lost'}`; it.autoKey = false;
    pair[outcome] = it;
  }
  phaseReports.push(pair);
}
// The operation's verdict (ZilleReports.Register), its texts read from the 3.1 code.
const verdict: { title: string; text: string }[] = [];
{
  const keep = { ...z.interp.intercepts };
  z.interp.intercepts['ZilleReports.Find'] = () => null;
  z.interp.intercepts['ZilleReports.Add'] = () => null;
  z.interp.intercepts['ZilleReports.Clone'] = a => { verdict.push({ title: a[3], text: a[4] }); return null; };
  S('ZilleReports', 'Register', 'Operation_1_Result_Won', 'Operation_1_Result_Lost');
  for (const k of ['ZilleReports.Find', 'ZilleReports.Add', 'ZilleReports.Clone']) if (!(k in keep)) delete z.interp.intercepts[k]; else z.interp.intercepts[k] = keep[k];
}
const winReport = reportItem(verdict[0]?.title ?? `${opTitle} Successful`, verdict[0]?.text ?? '');
winReport.key = 'ZilleWar_Report_Operation_Won'; winReport.autoKey = false;
const loseReport = reportItem(verdict[1]?.title ?? `${opTitle} Ends Short of Its Objectives`, verdict[1]?.text ?? '');
loseReport.key = 'ZilleWar_Report_Operation_Lost'; loseReport.autoKey = false;
report.converted.push({ what: 'the operation’s verdict, won and lost', from: 'ZilleReports.Register (ZilleReports.cs:15-30)', to: `reports ${winReport.key}, ${loseReport.key}`, route: 'automatic' });
report.handMapped.push({ what: 'the verdict’s text', where: 'ZilleReports.SetDescription, ZilleCampaign.cs:514-519', why: '3.1 replaced the verdict’s text with the last phase’s dispatch; the port keeps the verdict’s own text, and the last phase’s dispatch comes as its own report' });

// ---------------------------------------------------------------- the operation, Phases I to III
// Each phase comes up in the step after its War Council, when the council gave the order this turn (3.1: phase = turn - 3,
// opened once the council had met). Phases II and III resume the board as the phase before left it (the game keeps it in
// the save); the Wehzek landings between phases are events of the operation.
const op = newItem(mod, typeById('warop')!, opTitle);
op.key = 'ZilleWar_Op_NorthernCrown'; op.autoKey = false;
const declared = K('AnDeclaration', 'VarDeclared');
const active = K('WarState', 'VarActive');
const CUR = 'RiziaDLCSetup.CurrentTurn';
const ordered = `${K('WarCouncil', 'VarOrderTurn')} == ${CUR}`;
const COUNCIL_KEYS = ['ZilleWar_Council', 'ZilleWar_Council_2', 'ZilleWar_Council_3'];
const aimOf = (o: string): string => z.interp.member(S('ZilleCampaign', 'Info', new EnumVal('Objective', o)), 'Target');
const townsOf = (o: string): string[] => [...z.interp.member(S('ZilleCampaign', 'Info', new EnumVal('Objective', o)), 'Towns')];
const captured = (town: string) => unitVars(mod, cityItems.get(town)).captured.name;
const taken = (o: string) => townsOf(o).map(t => `${captured(t)} == true`).join(' && ');
/** The aim fought in the phase just played (the council keeps it when it gives the order) was taken. */
const lastWon = SEQUENCE.map(o => `(${lastObjective} == "${o}" && ${taken(o)})`).join(' || ');
op.phases = [1, 2, 3].map(p => ({
  ...newPhase(), title: phaseTitle(p), subtitle: `Objective: ${p === 1 ? aim : aimOf(SEQUENCE[p - 1])}`,
  placement: { mode: 'after', fragment: COUNCIL_KEYS[p - 1] }, token: K('ZilleOperation', 'TokenName'),
  condition: `${p === 1 ? `${declared} == true` : `${active} == true`} && ${ordered}`,
  onEnd: `${phaseObjective(p)} = ${lastObjective};\nif ${lastWon} then\nEnableReport("${phaseReports[p - 1].won.key}");\nelse\nEnableReport("${phaseReports[p - 1].lost.key}");\nend`,
}));
const b = op.board;
b.template = MAP_PREFIX + map.key;
b.tiles = null;
b.supplyLines = board.supplyLines;
b.setup = {};
for (const t of board.tiles) {
  if (t.type !== 'Land') { if (t.flags.length) b.setup[t.name] = { flags: [...t.flags] }; continue; }
  b.setup[t.name] = { owner: t.owner, ...(t.fort ? { fort: t.fort } : {}), ...(t.flags.length ? { flags: [...t.flags] } : {}) };
}
b.layouts = board.layouts.map((l, i, all) => ({ when: i === all.length - 1 ? '' : rewrite(l.when), units: l.units.map(u => ({ ...u })) }));
b.cities = board.cities.map(c => ({ tile: c.tile, unit: cityItems.get(c.town).key, side: c.side }));
const allTaken = SEQUENCE.map(taken).join(' && ');
op.resultRule = allTaken;
op.winReport = winReport.key; op.loseReport = loseReport.key;
op.endsEarly = rewrite(`(${board.cities.filter(c => c.side === 'Enemy').map(c => `${S('ZilleOperation', 'CapturedVar', c.town)} == true`).join(' && ')}) || RiziaDLC.Army_Unit_GrandTotal_Deployed + RiziaDLC.Army_Unit_GrandTotal_Total <= 0`);
op.resultVar = S('ZilleCampaign', 'ResultVar', 0);
op.enemyDead = K('ZilleCampaign', 'VarEnemyDeadTotal');
op.playerDead = K('ZilleCampaign', 'VarPlayerDeadTotal');
mod.items.push(op);
const facts3 = warFacts(mod, op);
report.converted.push({ what: `${phase1}: ${b.layouts.length} garrison layouts by the strength meter (${TIERS.map(t => t.tier).join(', ')}), ${Object.keys(b.setup).length} tile setups, ${b.supplyLines.length} supply lines, ${b.cities.length} cities`, from: 'ZilleOperation.BuildNext / BuildWarOperation (ZilleOperation.cs:56-330), Plan, Garrison, run in the interpreter', to: `war operation ${op.key}`, route: 'automatic' });
report.converted.push({ what: 'Phases II and III, on the board the phase before left', from: 'ZilleOperation.BuildNext with a snapshot to resume (ZilleOperation.cs:79-90), PhaseResume (PhaseResume.cs)', to: `phases 2 and 3 of ${op.key}`, route: 'automatic' });
report.handMapped.push({ what: 'when each phase is offered', where: 'WarCouncil.cs:519-570, ZilleOperation.cs:79', why: `the 3.1 mod built the phase when its turn came (phase = turn - 3) once the War Council had given the order; the port places phase N in the step after the N-th council and shows it when ${ordered}` });
report.handMapped.push({ what: 'the operation’s result', where: 'ZilleCampaign.cs:466-503', why: `won when all four cities are taken (${allTaken}); it ends early when they are, or when the army is gone` });
report.handMapped.push({ what: 'the report at the end of each phase', where: 'ZilleCampaign.cs:514-519', why: `a change when the phase ends: the won report if the aim the council chose was taken (${lastWon}), else the lost one` });
for (const n of [
  { what: 'the War Council’s orders on the board (approach, navy, bombardment)', where: 'WarCouncil.cs, ZilleOperation.cs:200-245', why: 'every phase opens on the one board (Phases II and III resume it as it was left); the forts, barrages, breaches, drop zones and landing waters 3.1 rebuilt per phase from the orders are not on it. The orders do decide the Wehzek landings' },
  { what: 'holding the line at the first council', where: 'WarCouncil.cs:1304', why: 'the phases are fixed in order; when the King holds at the first council, Phase I is skipped and the next council offers Phase II on a board with no phase to resume from (not tested)' },
  { what: 'the liberation’s surrender of the last garrisons', where: 'ZilleCampaign.cs:473-497', why: 'the Rizian towns still occupied stay occupied after a liberation' },
]) report.notConverted.push(n);

// ---------------------------------------------------------------- the war's state (F2)
// 3.1 recomputed its derived flags at every step in C# (WarFlags.Sync) and kept Wehlen at war with a Harmony patch
// (WarState). Here they are facts, kept up to date by the game after every scene and step, and a foreign relation.
const declaredHow = K('AnDeclaration', 'VarDeclaredHow');
{
  const pales = K('WarFlags', 'PalesWar');
  const capturedZille = captured('Zille');
  const facts = Object.assign(newItem(mod, typeById('facts')!, 'The state of the Zille war'), {
    facts: [
      { flag: K('ZilleCampaign', 'VarLiberated'), mode: 'mirror', rule: `${facts3.over.name} == true && ${facts3.won.name} == true` },
      { flag: K('ZilleCampaign', 'VarDefeated'), mode: 'mirror', rule: `${facts3.over.name} == true && ${facts3.won.name} == false` },
      { flag: active, mode: 'mirror', rule: `${declared} == true && ${K('ZilleCampaign', 'VarLiberated')} == false && ${K('ZilleCampaign', 'VarDefeated')} == false && ${K('WarFlow', 'VarCeasefire')} == false` },
      { flag: K('WarFlags', 'Over'), mode: 'mirror', rule: `${declared} == true && ${active} == false` },
      { flag: K('WarFlags', 'ZilleCityHeld'), mode: 'mirror', rule: `${declared} == true && ${capturedZille} == true` },
      { flag: K('WarFlags', 'TwoWars'), mode: 'mirror', rule: `${active} == true && ${pales} == true` },
      { flag: 'RiziaDLC.Situation_Diplomacy_AN_ThreatMitigationProtocol', mode: 'no', rule: `${declared} == true` },
    ],
  });
  facts.key = 'ZilleWar_Facts_War'; facts.autoKey = false;
  mod.items.push(facts);
  const rel = Object.assign(newItem(mod, typeById('relation')!, 'Wehlen at war while it lasts'), { country: 'Rizia_Country_Wehlen', levels: [{ rule: `${active} == true`, level: 'AtWar' }] });
  rel.key = 'ZilleWar_Relation_WehlenAtWar'; rel.autoKey = false;
  mod.items.push(rel);
  report.converted.push({ what: `the war's state: ${facts.facts.length} facts (liberated, defeated, at war, over, Zille held, two wars, the AN protocol cleared)`, from: 'WarFlags.Sync (WarFlags.cs:55-86), run every step', to: `facts ${facts.key}`, route: 'automatic' });
  report.converted.push({ what: 'Wehlen at war while the war lasts', from: 'WarState.Apply and the Relations_Wehlen patch (WarState.cs:28-110)', to: `foreign relation ${rel.key}`, route: 'automatic' });
  report.handMapped.push({ what: 'the occupied Rizian towns (Mave Nortus, Dapalle, Balle, Jales)', where: 'WarFlags.cs:66-72', why: '3.1 read them off the war map every step; a fact can’t see who holds a tile, so the town’s loss and liberation events set and clear its flag' });
  report.handMapped.push({ what: 'the liberated and defeated flags', where: 'ZilleCampaign.cs:498-503', why: `3.1 set them when the last phase was booked; here they are facts of the operation’s own result (${facts3.over.name}, ${facts3.won.name})` });
}

// ---------------------------------------------------------------- city capture and loss events (F11)
// The 3.1 events are built in C# (CityEvents.All); the interpreter runs them, and each option's consequences are recorded
// through stand-ins for its helpers. An event whose text depends on an earlier capture (Again) is run both ways: the
// second text becomes a version of the description, shown once one of the city's capture choices was made before.
{
  const it = z.interp;
  type Act = [string, ...any[]];
  let rec: Act[] = [];
  let again = false;
  const keep = { ...it.intercepts };
  it.intercepts['CityEvents.Again'] = () => again;
  it.intercepts['CityEvents.Add'] = a => { rec.push(['add', a[0], a[1]]); return null; };
  it.intercepts['CityEvents.Weaken'] = () => { rec.push(['weaken']); return null; };
  it.intercepts['CityEvents.News'] = a => { rec.push(['news', a[0], a[1], a[2], a.slice(3)]); return null; };
  it.intercepts['CityEvents.Dispatch'] = a => { rec.push(['report', a[0], a[1], a[2], a.slice(3)]); return null; };
  it.intercepts['Variables.Set'] = a => { rec.push(['set', a[0], a[1]]); return null; };
  it.intercepts['Variables.GetBool'] = () => false;   // WorldSystems.ZilleToken: Zille not yet returned
  const run = (g: boolean) => { again = g; return [...it.runStatic('CityEvents', 'All')]; };
  const first = run(false), second = run(true);
  const PAPERS: Record<string, string> = { RH: 'Newspaper_RoyalHerald', G: 'SharedNewspaper_Geopolitico', V: 'Newspaper_VoiceOfRizia' };
  const strength = K('ZilleCampaign', 'VarStrength');
  const rizianTowns: string[] = [...K('WarFlags', 'RizianTowns')];
  const made = new Map<string, any>();
  const decisions = new Map<string, any>();
  let news = 0, reports = 0;
  for (const [i, ev] of first.entries()) {
    const f = (o: any, k: string) => it.member(o, k);
    const name: string = f(ev, 'Name'), title: string = f(ev, 'Title'), text: string = f(ev, 'Text');
    const town = name.replace(/^ZW_Decision_War_/, '').replace(/_(Captured|Lost)$/, '');
    const city = rizianTowns.find(t => t.replace(/ /g, '') === town) ?? town;
    const lost = name.endsWith('_Lost');
    const options = [...f(ev, 'Options')].map((o: any) => {
      rec = [];
      it.apply(f(o, 'OnChosen'), []);
      const code: string[] = [];
      for (const r of rec) {
        if (r[0] === 'set') code.push(`${r[1]} = ${r[2] === true ? 'true' : r[2] === false ? 'false' : JSON.stringify(r[2])};`);
        else if (r[0] === 'add') code.push(`${r[1]} ${r[2] < 0 ? '-=' : '+='} ${Math.abs(r[2])};`);
        else if (r[0] === 'weaken') code.push(`if ${strength} > 3 then ${strength} -= 1; end`);
        else if (r[0] === 'news') {
          const key = `ZilleWar_News_City_${r[1]}_${r[2]}`;
          if (!made.has(key)) {
            const n = Object.assign(newItem(mod, typeById('news')!, r[3]), { title: r[3], text: r[4].join('\n\n'), newspaper: PAPERS[r[2]] ?? '', publish: 'change' });
            n.key = key; n.autoKey = false; made.set(key, n); mod.items.push(n); news++;
          }
          code.push(`EnableNews("${key}");`);
        } else if (r[0] === 'report') {
          const key = `ZilleWar_Report_City_${r[1]}`;
          if (!made.has(key)) {
            const token = typeof r[2] === 'string' ? r[2] : tokenName(r[2]?.name ?? '');
            const n = Object.assign(newItem(mod, typeById('report')!, r[3]), { title: r[3], text: r[4].join('\n\n'), kind: 'Default', token, show: 'change' });
            n.key = key; n.autoKey = false; made.set(key, n); mod.items.push(n); reports++;
          }
          code.push(`EnableReport("${key}");`);
        }
      }
      // A Rizian town's occupation (3.1 read it off the map): set by its loss, cleared by its liberation.
      if (rizianTowns.includes(city)) code.push(`${S('WarFlags', 'Occupied', city)} = ${lost};`);
      return { text: String(f(o, 'Text')), cond: '', effects: code.join('\n'), sets: rec.filter(r => r[0] === 'set').map(r => r[1] as string) };
    });
    const d = Object.assign(newItem(mod, typeById('decision')!, title), {
      description: text, hubTitle: title, hubDescription: text, token: K('ZilleOperation', 'TokenName'), placement: null,
      options: options.map(o => ({ text: o.text, cond: o.cond, effects: o.effects })),
    });
    d.key = name; d.autoKey = false;
    const other: string = f(second[i], 'Text');
    if (other !== text) {
      // "Again": the city was taken before, which shows as one of its capture choices having been made.
      const rule = [...new Set(options.flatMap(o => o.sets))].map(v => `${v} == true`).join(' || ');
      if (rule) d.variants = { description: [{ id: '', rule, text: other }], hubDescription: [{ id: '', rule, text: other }] };
      else report.problems.push(`${name}: a second text without a flag to tell a return from a first capture`);
    }
    decisions.set(name, d);
    mod.items.push(d);
  }
  Object.assign(it.intercepts, keep);
  for (const k of ['CityEvents.Again', 'CityEvents.Add', 'CityEvents.Weaken', 'CityEvents.News', 'CityEvents.Dispatch', 'Variables.Set', 'Variables.GetBool']) if (!(k in keep)) delete it.intercepts[k];
  // The events on the war map: a capture and a loss event on every city tile of the board, once per operation (as 3.1).
  let events = 0;
  for (const c of board.cities) {
    for (const [to, n] of [['Player', S('CityEvents', 'CapturedName', c.town)], ['Enemy', S('CityEvents', 'LostName', c.town)]] as [string, string][]) {
      if (!decisions.has(n)) continue;
      op.events.push({ ...newEvent(), on: 'capture', tile: c.tile, to, fragment: n, once: true });
      events++;
    }
  }
  report.converted.push({ what: `${decisions.size} city events (${[...decisions.values()].filter(d => d.variants).length} with a second text for a return), ${news} news articles and ${reports} reports they publish`, from: 'CityEvents.All (CityEvents.cs:106-401), run in the interpreter with each option’s consequences recorded', to: 'decisions ZW_Decision_War_*, news ZilleWar_News_City_*, reports ZilleWar_Report_City_*', route: 'automatic' });
  report.converted.push({ what: `${events} war map events (a capture and a loss on each city tile of Phase I)`, from: 'ZilleOperation.CityChangeEvents (ZilleOperation.cs:360-386)', to: `events of ${op.key}`, route: 'automatic' });
  report.handMapped.push({ what: 'the garrison weakened by an event choice', where: 'CityEvents.Weaken (CityEvents.cs:63-69)', why: `a C# if; it is an “if … then” change: if ${strength} > 3 then ${strength} -= 1` });
  report.handMapped.push({ what: 'each city story told once per playthrough', where: 'CityEvents.News and Dispatch (CityEvents.cs:80-97)', why: 'WorldSystems.Once; a kit news article or report is published once whatever asks for it again' });
}

const starts = new Map<string, string>([[K('ZilleCampaign', 'VarStrength'), String(K('ZilleCampaign', 'DefaultStrength'))]]);
// ---------------------------------------------------------------- the War Council (F8)
// 3.1 offered the council each war turn from C# and, as it opened, computed about 45 values from the campaign (WarCouncil.
// Prepare): lists of cities, the last phase's result, losses, the plan's form. The council's 2,230 lines branch on those
// values (its texts come in every combination, written out by 3.1). Here the council is one conversation that comes up
// three times (turns 4, 5 and 6), and the values are facts kept up to date by the game: lists of names, the first value
// whose rule holds, copies of sums. What a value needs from the phase just fought (the map, the losses, the aim) is
// kept when the council gives the order.
// ---------------------------------------------------------------- F9: the General Staff fights a phase (settled without the map)
// 3.1 (AutoResolve.cs) fought a phase off the map when the King gave the Staff full authority at the council: our weighted
// divisions times the plan's fit and the standing, against the garrison the map would have set, decided one of seven
// results, which moved the front, took each unit type's share of losses and ended the phase as the map does. The kit's
// "settled without the war map" does the same from the operation's own fields; what 3.1 computed in C# (the plan's fit,
// the enemy's size) is a facts item the game keeps up to date.
function portStaff(V: Record<string, string>) {
  // AutoResolve.Land, the weighted divisions: a table of (unit, weight) pairs, read off the source.
  const arSrc = readFileSync(join(REPO, 'ZilleWar', 'AutoResolve.cs'), 'utf8');
  const landSrc = /Land\s*=\s*\{([^}]*)\}/.exec(arSrc)?.[1] ?? '';
  const land = [...landSrc.matchAll(/\("(\w+)",\s*([\d.]+)f\)/g)].map(m => ({ unit: m[1], weight: Number(m[2]) }));
  if (!land.length) report.problems.push('AutoResolve.Land not found: the General Staff counts no units');
  const unitOf = new Map((war.unitTypes as any[]).filter(u => u.totalVariable).map(u => [u.totalVariable as string, u.name as string]));
  const typeOf = (u: string) => unitOf.get(`RiziaDLC.Army_Unit_${u}_Total`);
  const ships = 'RiziaDLC.Army_Unit_Ship_Total', subs = 'RiziaDLC.Army_Unit_Submarine_Total';
  const coastal = `${V.objective} != "Wall"`;
  const strengthVar = K('ZilleCampaign', 'VarStrength');
  const tier = [{ t: 'Strong', r: `${strengthVar} >= 8` }, { t: 'Default', r: `${strengthVar} >= 6` }, { t: 'Strained', r: `${strengthVar} >= 4` }];
  const byTier = (vals: number[]) => ({ rows: tier.map((x, i) => ({ value: String(vals[i]), rule: x.r })), otherwise: String(vals[3]) });
  const sf = (name: string) => `ZilleWar.Staff_${name}`;
  const F = (flag: string, mode: string, o: any) => ({ flag, mode, rule: o.rule ?? '', rows: o.rows ?? [], otherwise: o.otherwise ?? '', value: o.value ?? '', join: 'and' });
  const form = V.form, navy = V.navy, bombard = K('WarCouncil', 'VarBombard'), recalled = K('WarCouncil', 'VarFleetRecalled');
  const unitsOf = (u: string) => `RiziaDLC.Army_Unit_${u}_Total`;
  const zilleTotal = (z.interp.statics.get('ZilleData.Tiles')!.v as Rec[]).filter(r => r.props.Type === 'Land' && r.props.Region === 'zille').length;
  const landTotal = board.tiles.filter(t => t.type === 'Land').length;
  const rows = [
    // The plan's fit (x100): its form for this aim, the fleet on the coast, Wehlen's warships against ours.
    F(sf('FitBase'), 'first', { rows: [
      { value: '110', rule: `${form} == "Feint"` },
      ...[6, 5, 4, 3, 2].map(n => ({ value: String(100 + 5 * n), rule: `${form} == "Armor" && ${unitsOf('Tank')} >= ${n}` })),
      { value: '115', rule: `${form} == "Landing" && ${coastal}` },
      { value: '100', rule: `${form} == "Landing"` },
      { value: '95', rule: `${form} == "Airborne" && ${V.objective} == "Harbor" && ${bombard} == false` },
      ...[3, 2, 1].map(n => ({ value: String(105 + 5 * n), rule: `${form} == "Airborne" && ${unitsOf('Paratrooper')} >= ${n}` })),
      { value: '105', rule: `${form} == "Airborne"` },
      ...[3, 2, 1].map(n => ({ value: String(115 + 5 * n), rule: `${form} == "Mountain" && ${V.objective} == "Wall" && ${unitsOf('Mountaineer')} >= ${n}` })),
      { value: '115', rule: `${form} == "Mountain" && ${V.objective} == "Wall"` },
      { value: '105', rule: `${form} == "Mountain"` },
      { value: '95', rule: `${V.adapt} == "units"` },
    ], otherwise: '100' }),
    F(sf('TierShips'), 'first', byTier([3, 3, 2, 1])),
    F(sf('ShipsMod'), 'first', { rows: [
      { value: '1', rule: `${recalled} == false && RiziaDLC.Diplomacy_Pales_Military_BlockDrillship == true` },
      { value: '-1', rule: `${recalled} == true` }], otherwise: '0' }),
    F(sf('EnemyShips'), 'copy', { value: `${sf('TierShips')} - ZilleWar.Lever_RoyalNavy - ZilleWar.Lever_Lespia + ${sf('ShipsMod')}` }),
    F(sf('CoastShip'), 'first', { rows: [{ value: '1', rule: `${navy} == "Coast"` }], otherwise: '0' }),
    // Wehlen's warships the fleet faces, less ours (ships, half the submarines), doubled to stay whole.
    F(sf('ShipGap2'), 'copy', { value: `2 * ${sf('EnemyShips')} - 2 * ${sf('CoastShip')} - 2 * ${ships} - ${subs}` }),
    F(sf('FitSea'), 'first', { rows: [
      { value: '-15', rule: `${coastal} && ${sf('ShipGap2')} >= 6 && ${navy} != "Coast"` },
      ...[[5, -13], [4, -10], [3, -8], [2, -5], [1, -3]].map(([g, v]) => ({ value: String(v), rule: `${coastal} && ${sf('ShipGap2')} >= ${g} && ${navy} != "Coast"` })),
      { value: '-5', rule: `${coastal} && ${sf('ShipGap2')} >= 6` },
      ...[[5, -3], [4, 0], [3, 2], [2, 5], [1, 7]].map(([g, v]) => ({ value: String(v), rule: `${coastal} && ${sf('ShipGap2')} >= ${g}` })),
      { value: '10', rule: `${coastal} && ${navy} == "Coast"` },
    ], otherwise: '0' }),
    F(sf('Fit'), 'copy', { value: `${sf('FitBase')} + ${sf('FitSea')}` }),
    // The standing (x100): power projection.
    F(sf('Standing'), 'first', { rows: [
      { value: '115', rule: 'RiziaDLC.Situation_Diplomacy_PowerProjection_Overwhelming == true' },
      { value: '105', rule: 'RiziaDLC.Situation_Diplomacy_PowerProjection_Strong == true' },
      { value: '90', rule: 'RiziaDLC.Situation_Diplomacy_PowerProjection_Weak == true' }], otherwise: '100' }),
    // Wehlen: the garrison the map would set (Garrison.Build): 20 units x the tier's size x the share of Zille it holds,
    // the feint's time, what crosses the strait, its replacements from Phase II, less the barrage's toll.
    F(sf('Size20'), 'first', byTier([24, 21, 17, 13])),
    F(sf('Extra'), 'copy', { value: `${sf('Feint')} + ${sf('Strait')} + ${sf('Refill')} - ${sf('Barrage')}` }),
    F(sf('Tanks'), 'first', { rows: tier.map((x, i) => ({ value: String([6, 5, 4, 3][i] - 0), rule: `${x.r} && ${form} != "Direct"` })).concat(
      tier.map((x, i) => ({ value: String(Math.max(3, [6, 5, 4, 3][i] - 1)), rule: x.r }))), otherwise: '3' }),
    F(sf('Militia'), 'first', byTier([20, 33, 50, 65])),
  ];
  // The parts of the garrison's size, before the facts that add them up.
  rows.splice(rows.findIndex(r => r.flag === sf('Extra')), 0,
    F(sf('Feint'), 'first', { rows: [{ value: '1', rule: `${form} == "Feint"` }], otherwise: '0' }),
    F(sf('Strait'), 'first', { rows: [
      { value: '0', rule: `${navy} == "Strait"` },
      { value: '1', rule: `ZilleWar.Lespia_StraitClosed == false && ${V.subsOut} == true` },
      { value: '2', rule: 'ZilleWar.Lespia_StraitClosed == false' },
      { value: '1', rule: `ZilleWar.Lespia_StraitThin == true && ${V.subsOut} == false` }], otherwise: '0' }),
    F(sf('Refill'), 'first', { rows: [
      { value: '2', rule: `${facts3.phases.name} >= 1 && ${strengthVar} >= 8` },
      { value: '1', rule: `${facts3.phases.name} >= 1 && ${strengthVar} >= 6` }], otherwise: '0' }),
    F(sf('Barrage'), 'first', { rows: [{ value: '2', rule: `${bombard} == true` }], otherwise: '0' }));
  const vars = rows.map(r => r.flag);
  for (const v of vars) ownVars.set(v, 'Integer');
  const staffFacts = Object.assign(newItem(mod, typeById('facts')!, 'What the General Staff weighs'), { facts: rows });
  staffFacts.key = 'ZilleWar_Facts_Staff'; staffFacts.autoKey = false;
  mod.items.push(staffFacts);

  // The towns each aim takes, and their tiles.
  const tileOf = new Map(board.cities.map(c => [c.town, c.tile]));
  const two = `${V.objective} == "Ports" && ${captured('Nanta')} == false && ${captured('Isor')} == false`;
  // The fleet fought if it had a standing order or carried a landing to a coastal aim (AutoResolve.ApplyLosses): a ship when
  // Wehlen's warships match ours, one more for a landing into unsilenced batteries, one more when routed.
  const lose1 = `${ships} -= 1;\nRiziaDLC.Army_Unit_Ship_Dead += 1;\nRiziaDLC.Army_Unit_GrandTotal_Total -= 1;`;
  const landing = `${coastal} && ${form} == "Landing"`;
  const fought = `${ships} > 0 && (${navy} != "Home" || (${landing}))`;
  const facing = `${sf('EnemyShips')} - ${sf('CoastShip')}`;
  const fleet = (routed = false) => [
    `if ${fought} && ${facing} > 0 && ${facing} >= ${ships} then\n${lose1}\nend`,
    `if ${ships} > 0 && ${landing} && ${navy} != "Coast" && ${bombard} == false then\n${lose1}\nend`,
    ...(routed ? [`if ${fought} then\n${lose1}\nend`] : []),
  ].join('\n');
  const O = (name: string, atLeast: number, when: string, ground: string, rings: number, lossShare: number, enemyShare: number, extra: Partial<any> = {}) =>
    ({ name, atLeast, when, ground, rings, loseCity: false, lossShare, atLeastOne: name !== 'decisive', enemyShare, instruction: fleet(), ...extra });
  Object.assign(op, {
    settleWhen: `${K('WarCouncil', 'VarDelegated')} == true`,
    settleForces: land.map(l => ({ unit: typeOf(l.unit), weight: l.weight, when: l.unit === 'Marine' ? `${coastal} && ${ships} >= 1` : '' })).filter(f => f.unit),
    settleBoost: `${sf('Fit')} * ${sf('Standing')} / 10000`,
    settleEnemy: `(${sf('Size20')} * (${landTotal} - ${facts3.tilesHeld.name}) / ${zilleTotal} + ${sf('Extra')} - ${sf('Tanks')}) * (200 - ${sf('Militia')}) / 200 + ${sf('Tanks')} * 1.5`,
    settleLuck: 0,
    settleTargets: SEQUENCE.flatMap(o => townsOf(o).map(t => ({ tile: tileOf.get(t) ?? '', when: `${V.objective} == "${o}"` }))).filter(t => t.tile),
    settleOutcomes: [
      O('decisive', 1.55, two, 'all', 2, 5, 50), O('decisive', 1.4, `!(${two})`, 'all', 2, 5, 50),
      O('won', 1.15, two, 'all', 1, 4, 40), O('won', 1.0, `!(${two})`, 'all', 1, 4, 40),
      O('partial', 0.8, two, 'nearest', 1, 3, 25), O('advance', 0.8, `!(${two})`, 'halfway', 1, 3, 25),
      O('held', 0.55, '', 'none', 1, 3, 15), O('repulsed', 0.4, '', 'fallback', 1, 2, 10),
      O('routed', 0, '', 'fallback', 2, 2, 5, { loseCity: true, instruction: fleet(true) }),
    ],
  });
  report.converted.push({ what: `phases fought by the General Staff under the King’s full authority: settled without the war map while ${op.settleWhen}; ${op.settleForces.length} kinds of units counted with 3.1’s weights, the plan’s fit and the standing as ${rows.length} facts, the garrison the map would set as the enemy’s strength, ${op.settleOutcomes.length} outcomes (3.1’s seven results, two of them split by the two-city aim)`,
    from: 'AutoResolve.Assess, Move, ApplyLosses (AutoResolve.cs:122-489)', to: `${op.key} (settled without the war map), facts ${staffFacts.key}`, route: 'hand-mapped' });
  report.handMapped.push({ what: 'the General Staff’s phase, as the kit settles it', where: 'AutoResolve.cs:122-489',
    why: `the strengths and results are 3.1’s; the garrison’s size is not rounded and not kept at its tanks plus two, Wehlen’s warships are not kept at zero or more, the share of Zille it holds counts every land tile of the board the player doesn’t hold (${landTotal} land tiles, ${zilleTotal} of them Zille’s), and the game has no paratroopers or marines on its war table (3.1 counted them; they are always none). Units on ground that is lost are lost with it; 3.1 sent the deployed units back to the reserve first. Scenes of city events are not opened in a settled phase` });
}

const ownVars = new Map<string, 'Boolean' | 'Integer' | 'String'>();
const own = (name: string, type: 'Boolean' | 'Integer' | 'String') => { ownVars.set(`ZilleWar.Council_${name}`, type); return `ZilleWar.Council_${name}`; };
for (let p = 1; p <= 3; p++) ownVars.set(phaseObjective(p), 'String');
{
  const W = (n: string): string => K('WarCouncil', n);
  const ZILLE: string[] = [...K('AfterAction', 'ZilleCities')];
  const RIZIAN: string[] = [...K('WarCouncil', 'RizianCities')];
  const id = (c: string) => c.replace(/ /g, '');
  const occ = (t: string): string => S('WarFlags', 'Occupied', t);
  const V = {
    turn: W('VarTurn'), phase: W('VarPhase'), kind: W('VarKind'), objective: W('VarObjective'), coastal: W('VarCoastal'), waited: W('VarWaited'),
    fought: W('VarFought'), nextAim: W('VarNextAim'), portsLeft: W('VarPortsLeft'), lastObjective: W('VarLastObjective'), lastWon: W('VarLastWon'),
    lastPhase: W('VarLastPhase'), lossTier: W('VarLossTier'), lastAim: W('VarLastAim'), lastResult: W('VarLastResult'), lastPart: W('VarLastPart'),
    extraList: W('VarExtraList'), lostZList: W('VarLostZList'), gainedAny: W('VarGainedAny'), lostAny: W('VarLostAny'), lastGround: W('VarLastGround'),
    nextRetake: W('VarNextRetake'), landedAt: W('VarLandedAt'), heldList: W('VarHeldList'), leftList: W('VarLeftList'), occupied: W('VarOccupied'),
    hq: W('VarHq'), zilleBack: W('VarZilleBack'), wallBroken: W('VarWallBroken'), moridia: W('VarMoridia'), ourDead: W('VarOurDead'), theirDead: W('VarTheirDead'),
    setback: W('VarSetback'), setbackWhy: W('VarSetbackWhy'), extraTaken: W('VarExtraTaken'), form: W('VarForm'), adapt: W('VarAdapt'), lastAdapt: W('VarLastAdapt'),
    matter: W('VarMatter'), meetings: W('VarMeetings'), heldTurn: W('VarHeldTurn'), orderTurn: W('VarOrderTurn'), approach: W('VarApproach'),
    opAdapt: W('VarOpAdapt'), opForm: W('VarOpForm'), navy: W('VarNavy'), subsOut: W('VarSubsOut'), councilHeld: K('WarFlow', 'VarCouncilHeld'),
  };
  const lostVar = (t: string) => `ZilleWar.Council_Lost_${id(t)}`;
  const lostNowVar = (c: string) => `ZilleWar.Council_LostNow_${id(c)}`;
  const backVar = (c: string) => `ZilleWar.Council_Retaken_${id(c)}`;
  // Kept when the council gives the order (the phase's start), read at the next council.
  const startHeld = (c: string) => own(`StartHeld_${id(c)}`, 'Boolean');
  const startLost = (t: string) => own(`StartLost_${id(t)}`, 'Boolean');
  const gained = (c: string) => own(`Gained_${id(c)}`, 'Boolean');
  const lostEver = (c: string) => own(`LostEver_${id(c)}`, 'Boolean');
  ownVars.set(V.opAdapt, 'String'); ownVars.set(V.opForm, 'String');
  const startTiles = own('StartTiles', 'Integer'), startOurDead = own('StartOurDead', 'Integer'), startTheirDead = own('StartTheirDead', 'Integer');
  const inAim = (c: string, aim: string) => [`${aim} == "${c}"`, ...(['Isor', 'Nanta'].includes(c) ? [`${aim} == "${aimOf('Ports')}"`] : [])].join(' || ');
  const any = (xs: string[]) => xs.length ? xs.map(x => `(${x})`).join(' || ') : 'false';
  // Each phase's result as 3.1 kept it for the game's own conversations (ZilleCampaign.ResultVar(k), PartialVar(k), set
  // when the phase ended): won when its aim was taken; partial when not, but a city of the aim was won in the phase.
  for (let p = 1; p <= 3; p++) {
    const wonV: string = S('ZilleCampaign', 'ResultVar', p), partV: string = S('ZilleCampaign', 'PartialVar', p);
    ownVars.set(wonV, 'Boolean'); ownVars.set(partV, 'Boolean');
    const part = SEQUENCE.map(o => `(${lastObjective} == "${o}" && (${any(townsOf(o).map(t => `${captured(t)} == true && ${startHeld(t)} == false`))}))`).join(' || ');
    op.phases[p - 1].onEnd += `\nif ${lastWon} then\n${wonV} = true;\n${partV} = false;\nelse\n${wonV} = false;\nif ${part} then\n${partV} = true;\nelse\n${partV} = false;\nend\nend`;
  }
  report.handMapped.push({ what: 'each phase’s result for the game’s own conversations', where: 'ZilleCampaign.OnPhaseResult (ZilleCampaign.cs:458, 515)', why: 'set by the phase’s ending changes: won when the aim the council chose was taken, partial when a city of the aim was won in the phase but not all' });
  const fact = (flag: string, mode: string, o: Partial<{ rule: string; rows: { value: string; rule: string }[]; otherwise: string; value: string; join: string }>) =>
    ({ flag, mode, rule: o.rule ?? '', rows: o.rows ?? [], otherwise: o.otherwise ?? '', value: o.value ?? '', join: o.join ?? 'and' });
  const tiles = facts3.tilesHeld.name;
  const unitsOf = (u: string) => `RiziaDLC.Army_Unit_${u}_Total`;
  const left = (o: string) => `!(${taken(o)})`;
  const meet = (n: number) => `((${V.meetings} >= ${V.fought} && ${V.meetings} % 3 == ${n}) || (${V.fought} > ${V.meetings} && ${V.fought} % 3 == ${n}))`;
  // The old wall and Fort Moridia, read off the map: changes when their tiles change hands.
  const tilesSpec = z.interp.statics.get('ZilleData.Tiles')!.v as any[];
  const byName = new Map(tilesSpec.map((r: any) => [r.props.Name, r.props]));
  const wallTiles = tilesSpec.map((r: any) => r.props).filter((x: any) => x.Region === 'zille' && x.Type === 'Land' &&
    [...x.Neighbors].some((n: string) => byName.get(n)?.Region === 'rizia' && byName.get(n)?.Type === 'Land')).map((x: any) => x.Name as string);
  const startOwner = new Map(board.tiles.map(t => [t.name, t.owner]));
  const wallVar = (n: string) => own(`WallTile_${n}`, 'Boolean');
  for (const n of wallTiles) for (const to of ['Player', 'Enemy']) op.events.push({ ...newEvent(), on: 'capture', tile: n, to, fragment: '', once: false, instruction: `${wallVar(n)} = ${to === 'Player'};` });
  const moridia: string = S('ZilleCampaign', 'TownTile', 'Fort Moridia');
  if (moridia) for (const to of ['Player', 'Enemy']) op.events.push({ ...newEvent(), on: 'capture', tile: moridia, to, fragment: '', once: false, instruction: `${V.moridia} = ${to === 'Player'};` });
  starts.set(V.moridia, startOwner.get(moridia) === 'Player' || !moridia ? 'True' : 'False');
  for (const n of wallTiles) starts.set(wallVar(n), startOwner.get(n) === 'Player' ? 'True' : 'False');
  report.handMapped.push({ what: 'the old wall broken, Fort Moridia ours', where: 'WarCouncil.Prepare (WarCouncil.cs:451-456)', why: `3.1 read them off the map; here a change when each of the ${wallTiles.length} wall tiles (Zille ground touching Rizian ground) or Fort Moridia's tile (${moridia}) changes hands keeps a yes/no, and a fact joins the wall's` });

  const rows: any[] = [
    fact(V.turn, 'copy', { value: CUR }),
    fact(V.phase, 'first', { rows: [{ value: '1', rule: `${CUR} <= 4` }, { value: '2', rule: `${CUR} == 5` }], otherwise: '3' }),
    fact(V.fought, 'copy', { value: facts3.phases.name }),
    fact(V.kind, 'first', { rows: [{ value: '1', rule: `${V.councilHeld} == false && ${V.fought} == 0` }], otherwise: '2' }),
    fact(V.objective, 'first', { rows: [{ value: 'Harbor', rule: left('Harbor') }, { value: 'Wall', rule: left('Wall') }], otherwise: 'Ports' }),
    fact(V.coastal, 'mirror', { rule: `${V.objective} != "Wall"` }),
    fact(V.waited, 'mirror', { rule: `${V.heldTurn} > 0 && ${V.heldTurn} == ${CUR} - 1` }),
    ...RIZIAN.map(t => fact(lostVar(t), 'mirror', { rule: `${occ(t)} == true` })),
    fact(V.nextAim, 'first', { rows: [{ value: aimOf('Harbor'), rule: `${V.objective} == "Harbor"` }, { value: aimOf('Wall'), rule: `${V.objective} == "Wall"` },
      { value: 'Nanta', rule: `${captured('Isor')} == true` }, { value: 'Isor', rule: `${captured('Nanta')} == true` }], otherwise: aimOf('Ports') }),
    fact(V.portsLeft, 'list', { rows: townsOf('Ports').map(t => ({ value: t, rule: `${captured(t)} == false` })) }),
    // The last phase: the cities won and lost since it began, the aim it had.
    ...ZILLE.map(c => fact(gained(c), 'mirror', { rule: `${V.fought} > 0 && ${captured(c)} == true && ${startHeld(c)} == false` })),
    ...RIZIAN.map(t => fact(gained(t), 'mirror', { rule: `${V.fought} > 0 && ${startLost(t)} == true && ${occ(t)} == false` })),
    ...ZILLE.map(c => fact(lostNowVar(c), 'mirror', { rule: `${V.fought} > 0 && ${startHeld(c)} == true && ${captured(c)} == false` })),
    ...RIZIAN.map(t => fact(lostNowVar(t), 'mirror', { rule: `${V.fought} > 0 && ${startLost(t)} == false && ${occ(t)} == true` })),
    ...RIZIAN.map(t => fact(backVar(t), 'mirror', { rule: `${gained(t)} == true` })),
    ...ZILLE.map(c => fact(lostEver(c), 'yes', { rule: `${lostNowVar(c)} == true` })),
    fact(V.lastWon, 'mirror', { rule: `${V.fought} > 0 && (${lastWon})` }),
    fact(V.lastPhase, 'copy', { value: V.fought }),
    fact(V.ourDead, 'copy', { value: `${op.playerDead} - ${startOurDead}`, rule: `${V.fought} > 0` }),
    fact(V.theirDead, 'copy', { value: `${op.enemyDead} - ${startTheirDead}`, rule: `${V.fought} > 0` }),
    fact(V.lossTier, 'first', { rows: [{ value: '2', rule: `${V.ourDead} >= 6 || (${V.ourDead} >= 3 && ${V.ourDead} > ${V.theirDead})` }, { value: '1', rule: `${V.ourDead} >= 3 || ${V.ourDead} > ${V.theirDead}` }], otherwise: '0' }),
    fact(V.gainedAny, 'mirror', { rule: any([...ZILLE, ...RIZIAN].map(c => `${gained(c)} == true`)) }),
    fact(V.lostAny, 'mirror', { rule: any([...ZILLE, ...RIZIAN].map(c => `${lostNowVar(c)} == true`)) }),
    fact(V.lastResult, 'first', { rows: [{ value: '', rule: `${V.fought} == 0` }, { value: 'won', rule: `${V.lastWon} == true` },
      { value: 'partial', rule: any(ZILLE.map(c => `${gained(c)} == true && (${inAim(c, V.lastAim)})`)) }, { value: 'other', rule: `${V.gainedAny} == true` }], otherwise: 'missed' }),
    fact(V.lastPart, 'list', { rows: ZILLE.map(c => ({ value: c, rule: `${gained(c)} == true && (${inAim(c, V.lastAim)})` })) }),
    fact(V.extraList, 'list', { rows: ZILLE.map(c => ({ value: c, rule: `${gained(c)} == true && !(${inAim(c, V.lastAim)})` })) }),
    fact(V.lostZList, 'list', { rows: ZILLE.map(c => ({ value: c, rule: `${lostNowVar(c)} == true` })) }),
    fact(V.lastGround, 'first', { rows: [{ value: 'none', rule: `${V.fought} == 0` }, { value: 'lost', rule: `${tiles} < ${startTiles}` }, { value: 'none', rule: `${tiles} == ${startTiles}` }], otherwise: 'gained' }),
    fact(V.nextRetake, 'mirror', { rule: `${V.fought} > 0 && (${any(SEQUENCE.flatMap(o => townsOf(o).map(t => `${V.objective} == "${o}" && ${lostEver(t)} == true && ${captured(t)} == false`)))})` }),
    fact(V.landedAt, 'copy', { value: K('PhaseResume', 'VarLandedAt') }),
    // The line as it stands.
    fact(V.heldList, 'list', { rows: ZILLE.map(c => ({ value: c, rule: `${captured(c)} == true` })) }),
    fact(V.leftList, 'list', { rows: ZILLE.map(c => ({ value: c, rule: `${captured(c)} == false` })) }),
    fact(V.occupied, 'list', { rows: RIZIAN.map(t => ({ value: t, rule: `${lostVar(t)} == true` })) }),
    fact(V.hq, 'first', { rows: ['Zille', 'Auremina', 'Nanta', 'Isor'].map(c => ({ value: c, rule: `${captured(c)} == false` })), otherwise: '' }),
    fact(V.wallBroken, 'mirror', { rule: any(wallTiles.map(n => `${wallVar(n)} == true`)) }),
    fact(V.zilleBack, 'mirror', { rule: `${V.fought} > 0 && ${lostEver('Zille')} == true && ${captured('Zille')} == false` }),
    fact(V.setback, 'mirror', { rule: `${V.kind} != 1 && (${any(RIZIAN.map(t => `${lostVar(t)} == true`))} || ${V.lostZList} != "" || ${V.lossTier} == 2)` }),
    fact(V.setbackWhy, 'first', { rows: [{ value: 'town', rule: any(RIZIAN.map(t => `${lostVar(t)} == true`)) }, { value: 'city', rule: `${V.lostZList} != ""` }], otherwise: 'men' }),
    fact(V.extraTaken, 'mirror', { rule: `(${V.lastWon} == true || ${V.lastPart} != "") && ${V.extraList} != ""` }),
    // The war plan in the form it takes for the next aim (WarCouncil.Form).
    fact(V.form, 'first', { rows: [
      { value: 'Direct', rule: `${V.approach} == "Armor" && ${V.objective} == "Wall"` },
      { value: 'Direct', rule: `(${V.approach} == "Armor" && ${unitsOf('Tank')} < 2) || (${V.approach} == "Airborne" && ${unitsOf('Paratrooper')} < 1) || (${V.approach} == "Mountain" && ${unitsOf('Mountaineer')} < 1)` },
      { value: 'Feint', rule: `${V.approach} == "Landing" && (${unitsOf('Marine')} < 1 || ${unitsOf('Ship')} < 1) && ${V.objective} == "Wall"` },
      { value: 'Direct', rule: `${V.approach} == "Landing" && (${unitsOf('Marine')} < 1 || ${unitsOf('Ship')} < 1)` },
      { value: 'Feint', rule: `${V.approach} == "Landing" && ${V.objective} == "Wall"` },
      ...['Feint', 'Landing', 'Armor', 'Airborne', 'Mountain'].map(a => ({ value: a, rule: `${V.approach} == "${a}"` })),
    ], otherwise: 'Direct' }),
    fact(V.adapt, 'first', { rows: [
      { value: 'hills', rule: `${V.approach} == "Armor" && ${V.objective} == "Wall"` },
      { value: 'units', rule: `(${V.approach} == "Armor" && ${unitsOf('Tank')} < 2) || (${V.approach} == "Airborne" && ${unitsOf('Paratrooper')} < 1) || (${V.approach} == "Mountain" && ${unitsOf('Mountaineer')} < 1) || (${V.approach} == "Landing" && (${unitsOf('Marine')} < 1 || ${unitsOf('Ship')} < 1))` },
      { value: 'inland', rule: `${V.approach} == "Landing" && ${V.objective} == "Wall"` },
    ], otherwise: '' }),
    fact(V.lastAdapt, 'copy', { value: V.opAdapt, rule: `${V.fought} > 0` }),
    // The phase just fought was fought by the General Staff (3.1: the phase's Staff flag): the operation's war fact.
    fact(W('VarLastStaff'), 'mirror', { rule: `${V.fought} > 0 && ${facts3.settled.name} == true` }),
    // One matter per progress meeting, in rotation (or rest, after a month on hold).
    fact(V.matter, 'first', { rows: [{ value: 'Rest', rule: `${V.waited} == true` }, { value: 'Morale', rule: meet(1) }, { value: 'Supply', rule: meet(2) }], otherwise: 'Reinforce' }),
  ];
  // Each fact's item has the type its kind needs (some are never compared in 3.1, so their use doesn't say).
  for (const f of rows) {
    const t = f.mode === 'list' ? 'String' : f.mode === 'first' ? (f.rows.every((r: any) => /^\d+$/.test(r.value)) && /^\d*$/.test(f.otherwise) ? 'Integer' : 'String')
      : f.mode === 'copy' ? ([V.landedAt, V.lastAdapt].includes(f.flag) ? 'String' : 'Integer') : 'Boolean';
    ownVars.set(f.flag, t);
  }
  const councilFacts = Object.assign(newItem(mod, typeById('facts')!, 'What the War Council talks about'), { facts: rows });
  councilFacts.key = 'ZilleWar_Facts_Council'; councilFacts.autoKey = false;
  mod.items.push(councilFacts);
  portStaff(V);

  // F21: each phase moves public opinion by what it did (VictoryParade.OnPhaseResult): +1 when it took its aim or won a
  // city (a Rizian town taken back included), -1 when it lost one; both, and it stays. Booked once per phase, when the
  // council's facts describe it (its "last phase" has caught up with the phases played).
  {
    const booked = own('OpinionPhase', 'Integer');
    const r = Object.assign(newItem(mod, typeById('routine')!, 'Each phase moves public opinion'), {
      when: 'step', rule: `${V.lastPhase} > ${booked} && ${V.fought} > 0`,
      changes: [`${booked} = ${V.lastPhase};`, `if ${V.lastWon} == true || ${V.gainedAny} == true then`, 'RiziaDLC.Country_PublicOpinion += 1;', 'end',
        `if ${V.lostAny} == true then`, 'RiziaDLC.Country_PublicOpinion -= 1;', 'end'].join('\n'),
    });
    r.key = 'ZilleWar_Routine_PhaseOpinion'; r.autoKey = false;
    mod.items.push(r);
    report.converted.push({ what: 'the phase-by-phase public opinion: +1 for a phase that took its aim or won a city, -1 for one that lost a city, once per phase', from: 'VictoryParade.OnPhaseResult (VictoryParade.cs:83), ZilleCampaign.cs:516', to: `routine ${r.key}`, route: 'hand-mapped' });
    report.handMapped.push({ what: 'when a phase’s opinion is booked', where: 'ZilleCampaign.cs:516', why: '3.1 booked it in the C# that ended the phase; the port books it at the first step after the phase, once the War Council’s facts on the last phase (cities won and lost since the order) are current' });
  }

  // The conversation, structured from the 3.1 nodes.
  const conv = W('Conv');
  const t = talk(conv);
  if (!t) report.problems.push(`${conv}: not found in the 3.1 source`);
  else {
    const start = t.nodes.find(n => n.hooks.some(h => h.at.sel === 'start' && h.at.conv === conv)) ?? t.nodes[0];
    const r = structure(t.nodes, start.name, rename, gameLink);
    r.problems = r.problems.filter(p => !p.includes('compares with nil'));
    const token = tokenName('RiziaCityPorteDrazon'), subtitle = 'Council Chambers, Palas Rezna';
    const shown = `${active} == true && !(${allTaken})`;
    // Standing naval orders lapse when the ships for them are gone (WarCouncil.LapseStandingOrders).
    const ships = K('SupplyWar', 'Ships'), subs = K('SupplyWar', 'Subs');
    const onBegin = [
      `if (${V.navy} == "Strait" && ${ships} < 1) || (${V.navy} == "Coast" && ${ships} < 2) then`, `${V.navy} = "Home";`, 'end',
      `if ${V.subsOut} == true && (${subs} < 1 || ${K('SupplyWar', 'VarSubsGrounded')} == true) then`, `${V.subsOut} = false;`, 'end',
    ].join('\n');
    // When the order is given, the phase starts from here: keep what the next council compares with.
    const onEnd = [
      `if ${V.orderTurn} == ${V.turn} then`,
      `${V.lastObjective} = ${V.objective};`, `${V.lastAim} = ${V.nextAim};`,
      ...ZILLE.map(c => `${startHeld(c)} = ${captured(c)};`), ...RIZIAN.map(t2 => `${startLost(t2)} = ${occ(t2)};`),
      `${startTiles} = ${tiles};`, `${startOurDead} = ${op.playerDead};`, `${startTheirDead} = ${op.enemyDead};`,
      `${V.opForm} = ${V.form};`, `${V.opAdapt} = ${V.adapt};`,
      'end',
    ].join('\n');
    const c: Conversation = {
      key: COUNCIL_KEYS[0], autoKey: false, title: 'Briefing on the Liberation of Zille', subtitle, type: 'SecurityAndOrder', token,
      placement: { mode: 'after', fragment: 'ZilleWar_BalconyDeclaration' }, condition: `${declared} == true && ${shown}`, onBegin, onEnd,
      body: r.body, sections: r.sections,
      repeats: [
        { key: COUNCIL_KEYS[1], title: `${phaseTitle(2)} Briefing`, subtitle, placement: { mode: 'with', fragment: 'Turn05_FPnT_WehlenNegotiations' }, token, condition: shown },
        { key: COUNCIL_KEYS[2], title: `${phaseTitle(3)} Briefing`, subtitle, placement: { mode: 'with', fragment: 'Turn06_Decision_MalenyevistWorkersStrike' }, token, condition: shown },
      ],
    };
    mod.conversations.push(c);
    for (const p of r.problems) report.notConverted.push({ what: `${conv}: a line or link`, why: p });
    if (r.cues) report.converted.push({ what: `the council’s music (${r.cues} cues)`, from: `${conv}: the 3.1 sequence PlaySceneMusic(Security); WaitForMessage(Continue);`, to: 'a “Play music” change (S_Security, as the game’s own scenes play it) before the line; the wait for Continue is what every 4.0 line does', route: 'automatic' });
    report.converted.push({ what: `the War Council (${t.nodes.length} nodes; ${r.sections.length} shared sections, ${r.actions} action options), coming up 3 times`, from: `${conv} (${t.file}:${t.line})`, to: `conversation ${c.key} with times ${COUNCIL_KEYS.slice(1).join(', ')}`, route: 'automatic' });
    report.converted.push({ what: `what the council talks about: ${rows.length} facts (${rows.filter(f => f.mode === 'list').length} lists of names, ${rows.filter(f => f.mode === 'first').length} first-that-holds, ${rows.filter(f => f.mode === 'copy').length} copies, ${rows.filter(f => ['mirror', 'yes', 'no'].includes(f.mode)).length} yes/no)`, from: 'WarCouncil.Prepare (WarCouncil.cs:382-478), run at each council', to: `facts ${councilFacts.key}`, route: 'hand-mapped' });
    report.handMapped.push({ what: 'when the council comes up', where: 'WarCouncil.OfferCouncil (WarCouncil.cs:310-337)', why: `3.1 offered it each war turn from C#; the port places it after the balcony speech (turn 4), with the Wehlen negotiations (turn 5) and with the workers' strike (turn 6), shown when ${shown}` });
    report.handMapped.push({ what: 'the last phase as the council reads it', where: 'WarCouncil.Prepare, LastPhaseFacts (WarCouncil.cs:382-512)', why: `3.1 read the phase's record (cities won and lost, the aim, the map it started from); the port keeps the aim, the cities, the land tiles held and the losses when the council gives the order (its ending changes) and compares at the next council. The ground counts net tiles, so a phase that won and lost as many reads as "none"` });
    report.handMapped.push({ what: 'the standing naval orders lapsing', where: 'WarCouncil.LapseStandingOrders (WarCouncil.cs:366-380)', why: 'changes when the council begins' });
  }

  // Wehzek landings between phases (PhaseResume.Reinforce): the strait's leak (none while our fleet hunts there, one
  // while the Lespian patrols are thin, two while nobody watches; one fewer while our submarines are out) and the
  // replacements the garrison's tier allows (two while strong, the first a tank; one at the default tier).
  const strength = K('ZilleCampaign', 'VarStrength');
  const lespia = K('SupplyWar', 'VarLespiaStrait'), thin = K('SupplyWar', 'VarStraitThin');
  const strong = `${strength} >= 8 || ${strength} <= 0`, dflt = `${strength} >= 6 || ${strength} <= 0`;
  const strait1 = `${V.navy} != "Strait" && (${lespia} == false || (${thin} == true && ${V.subsOut} == false))`;
  const strait2 = `${V.navy} != "Strait" && ${lespia} == false && ${V.subsOut} == false`;
  const landed: string = K('PhaseResume', 'VarLanded'), landedAt: string = K('PhaseResume', 'VarLandedAt');
  const ports = ['Nanta', 'Isor', 'Zille'];
  const units = [{ unit: UNITS.Tank, when: strong }, { unit: UNITS.Infantry, when: dflt }, { unit: UNITS.Infantry, when: strait1 }, { unit: UNITS.Infantry, when: strait2 }];
  const instruction = [
    `${landed} = 0;`, ...units.map(u => `if ${u.when} then\n${landed} += 1;\nend`),
    ...ports.map((p, i) => `${i ? 'elseif' : 'if'} ${captured(p)} == false then\n${landedAt} = "${p}";`), `else\n${landedAt} = "";\nend`,
    `if ${landed} == 0 then\n${landedAt} = "";\nend`,
  ].join('\n');
  for (const phase of [2, 3]) op.events.push({ ...newEvent(), on: 'land', phase, turn: 1, side: 'Enemy', when: '', units: units.map(u => ({ ...u })),
    near: ports.map(p => ({ tile: S('ZilleCampaign', 'TownTile', p) })), quiet: true, instruction });
  report.converted.push({ what: 'Wehzek landings before Phases II and III', from: 'PhaseResume.Reinforce (PhaseResume.cs:155-215), SupplyWar.StraitReinforcements (SupplyWarRoom.cs:30-40)', to: `two “units land” events of ${op.key} (phase 2 and 3, war turn 1), units by the strait orders and the garrison's tier, near the first port Wehlen holds (${ports.join(', ')})`, route: 'hand-mapped' });

  // ---------------------------------------------------------------- slice 4: the supply war (F13, F15)
  // 3.1 offered the war's telephone calls once per war turn from C# (SupplyWar.Offer), before the War Council, in an order
  // its scheduler kept (Scheduler.cs), and worked out what they read (PrepareCallState, PrepareBeatrice) and what the
  // world held against the King (Grudges, ForeignGrudges, NewTurn) every step. Here: facts for what the calls read, a
  // routine that settles each turn's calls when the turn begins, conversations that come up with the councils, scene
  // orders for the scheduler, routines for the per-turn costs, and foreign relations for Valgsland and Lespia.
  {
    const SW = (n: string): string => K('SupplyWar', n);
    const lever = (l: string): string => S('SupplyWar', 'Count', new EnumVal('Lever', l));
    const own4 = (name: string, type: 'Boolean' | 'Integer' | 'String') => { ownVars.set(name, type); return name; };
    const declTurn = K('AnDeclaration', 'VarDeclaredTurn');
    const w1 = `${CUR} > ${declTurn}`;
    const strengthV = K('ZilleCampaign', 'VarStrength');
    const ZC: string[] = [...K('AfterAction', 'ZilleCities')];
    const RT: string[] = [...K('WarCouncil', 'RizianCities')];
    const idc = (c: string) => c.replace(/ /g, '');
    const gainedV = (c: string) => `ZilleWar.Council_Gained_${idc(c)}`, lostNowV = (c: string) => `ZilleWar.Council_LostNow_${idc(c)}`;
    const inAimOf = (c: string) => [`${V.lastAim} == "${c}"`, ...(['Isor', 'Nanta'].includes(c) ? [`${V.lastAim} == "${aimOf('Ports')}"`] : [])].join(' || ');
    const F = (flag: string, mode: string, o: Partial<{ rule: string; rows: { value: string; rule: string }[]; otherwise: string; value: string }>) =>
      ({ flag, mode, rule: o.rule ?? '', rows: o.rows ?? [], otherwise: o.otherwise ?? '', value: o.value ?? '', join: 'and' });

    // What the calls read about the last phase (PrepareCallState), from the council's facts: the calls play before the
    // council gives this turn's order, so those still describe the phase last fought.
    const callFacts = Object.assign(newItem(mod, typeById('facts')!, 'What the calls read'), { facts: [
      F(own4(SW('VarCallFought'), 'Integer'), 'copy', { value: V.fought }),
      F(own4(SW('VarCallLastAim'), 'String'), 'copy', { value: V.lastObjective, rule: `${V.fought} > 0` }),
      F(own4(SW('VarCallHeld'), 'Boolean'), 'mirror', { rule: `${V.waited} == true` }),
      F(own4(SW('VarCallExtra'), 'Boolean'), 'mirror', { rule: `${V.lastWon} == true && ${V.lostAny} == false && ${V.extraList} != ""` }),
      F(own4(SW('VarCallKind'), 'String'), 'first', { rows: [
        { value: '', rule: `${V.fought} == 0` }, { value: 'won', rule: `${V.lastWon} == true && ${V.lostAny} == false` }, { value: 'wonLoss', rule: `${V.lastWon} == true` },
        { value: 'mixed', rule: `${V.gainedAny} == true && ${V.lostAny} == true` }, { value: 'partial', rule: `${V.gainedAny} == true && ${V.lastPart} != ""` },
        { value: 'other', rule: `${V.gainedAny} == true` }, { value: 'lost', rule: `${V.lostAny} == true` },
      ], otherwise: 'missed' }),
      F(own4(SW('VarCallGain'), 'String'), 'first', { rows: [
        { value: '', rule: `${V.fought} == 0` },
        ...ZC.map(c => ({ value: c, rule: `${gainedV(c)} == true && (${inAimOf(c)})` })),
        ...ZC.map(c => ({ value: c, rule: `${gainedV(c)} == true` })), ...RT.map(t => ({ value: t, rule: `${gainedV(t)} == true` })),
      ], otherwise: '' }),
      F(own4(SW('VarCallLoss'), 'String'), 'first', { rows: [
        { value: '', rule: `${V.fought} == 0` }, ...ZC.map(c => ({ value: c, rule: `${lostNowV(c)} == true` })), ...RT.map(t => ({ value: t, rule: `${lostNowV(t)} == true` })),
      ], otherwise: '' }),
      // Grudges: Smolak's refusal kept (SupplyWar.Grudges).
      F(own4(SW('VarSmolakRefused'), 'Boolean'), 'yes', { rule: `${SW('VarSmolakAnswer')} == "refused"` }),
    ] });
    callFacts.key = 'ZilleWar_Facts_Calls'; callFacts.autoKey = false;
    mod.items.push(callFacts);
    report.converted.push({ what: `what the calls read about the last phase: ${callFacts.facts.length - 1} facts (phases fought, its aim, held, its kind, the city won and lost, more than its aim)`, from: 'SupplyWar.PrepareCallState (SupplyWar.cs:622-655), Front.Kind (WorldSystems.cs:214)', to: `facts ${callFacts.key}`, route: 'hand-mapped' });

    // Lespia's grievance (ForeignGrudges): broken faith at the Meftiem not made good, or every offer refused after a warning.
    const mitzPromise = SW('MitzPromise'), voteNat = SW('VoteNationalization'), late = SW('MitzPromiseLate');
    const brokeFaith = `(${SW('MitzScrewed')} == true || ${K('EarlyT5', 'VarLespiaBetrayed')} == true || (${mitzPromise} == true && ${voteNat} == true))`;
    const betrayed = `(${brokeFaith} && ${late} == false)`;
    const spurned = `(${SW('VarAlvWarned')} == true && ${lever('Lespia')} == 0 && ${SW('VarLespiaMitz')} == false && ${late} == false && !(${mitzPromise} == true && !${brokeFaith}))`;
    const grievance = own4(SW('VarLespiaGrievance'), 'Boolean');
    const strait = SW('VarLespiaStrait'), thin = own4(SW('VarStraitThin'), 'Boolean');
    const grudges = Object.assign(newItem(mod, typeById('facts')!, 'What Lespia holds against the King'), { facts: [
      F(grievance, 'mirror', { rule: `${declared} == true && (${betrayed} || ${spurned}) && ${own4('ZilleWar.Decree_SettleLespia', 'Boolean')} == false` }),
      F(own4(SW('VarLespiaAllianceVote'), 'Boolean'), 'no', { rule: `${declared} == true && ${betrayed}` }),
      // Once Alvarez has said it, his captains in the strait stop looking closely, every turn the grievance lasts.
      F(thin, 'yes', { rule: `${declared} == true && ${betrayed} && ${active} == true && ${strait} == true && ${SW('VarAlvGrievanceSaid')} == true` }),
    ] });
    grudges.key = 'ZilleWar_Facts_LespiaGrievance'; grudges.autoKey = false;
    mod.items.push(grudges);

    // When a turn's calls are offered (SupplyWar.Offer): at war, nothing fought yet this turn, something left to fight for.
    const offerRule = `${declared} == true && ${K('ZilleCampaign', 'VarLiberated')} == false && ${K('ZilleCampaign', 'VarDefeated')} == false && ${K('WarFlow', 'VarCeasefire')} == false && !(${allTaken})`;
    const routine = (key: string, title: string, when: 'once' | 'turn', rule: string, changes: string[]) => {
      const it = Object.assign(newItem(mod, typeById('routine')!, title), { when, rule, changes: changes.join('\n') });
      it.key = key; it.autoKey = false;
      mod.items.push(it);
      return it;
    };
    const dec = (v: string, floor = 3) => `if ${v} > ${floor} then\n${v} -= 1;\nend`;
    const npR = SW('NpRumburg'), patience = SW('VarRumburgPatience'), patienceSet = SW('VarPatienceSet');
    const high = SW('HighExport'), avg = SW('AverageExport'), failed = SW('ExportFailed');
    const routines = [
      // OnWarDeclared: an embargo already in force at the declaration bites at once.
      routine('ZilleWar_Routine_EmbargoAtDeclaration', 'An embargo in force bites at the declaration', 'once',
        `${declared} == true && ${failed} == false && (${high} == true || ${avg} == true)`, [dec(strengthV), `${SW('VarEmbargoCounted')} = true;`]),
      // PrepareBeatrice: Queen Beatrice's patience, seeded once, then worn down.
      routine('ZilleWar_Routine_RumburgPatience', 'Queen Beatrice’s patience', 'once', offerRule, [
        `${patience} = 3;`, `if ${npR} >= 2 then\n${patience} += 1;\nend`, `if ${npR} <= -1 then\n${patience} -= 1;\nend`,
        `if ${high} == true then\n${patience} += 1;\nend`, `if ${K('AnDeclaration', 'VarRumburgCable')} == "grateful" then\n${patience} += 1;\nend`, `${patienceSet} = true;`]),
      routine('ZilleWar_Routine_RumburgPriority', 'Zille or Pales: Beatrice’s help tapers', 'once',
        `${offerRule} && ${patienceSet} == true && ${SW('VarRumburgPriority')} != ""`, [
          `if ${SW('VarRumburgPriority')} == "pales" && ${patience} > 0 then\n${patience} = 0;\nend`, `if ${SW('VarRumburgPriority')} == "both" then\n${patience} -= 1;\nend`, `${SW('VarPriorityApplied')} = true;`]),
      routine('ZilleWar_Routine_RumburgWarned', 'Beatrice warned', 'once', `${offerRule} && ${patienceSet} == true && ${SW('VarRumburgWarned')} == true`, [`${patience} -= 1;`, `${SW('VarWarnedApplied')} = true;`]),
      routine('ZilleWar_Routine_RumburgTwoWars', 'Two wars wear Rumburg out', 'turn', `${offerRule} && ${w1} && ${SW('PalesWar')} == true`, [`${patience} -= 1;`]),
      // Grudges: the gas price refused at the Turn 6 ceremony thins the patrols once.
      routine('ZilleWar_Routine_GasGrudge', 'Alvarez’s admirals get bored', 'once', `${declared} == true && ${SW('VarAlvarezGasPriceT6')} == "refused" && ${strait} == true`, [`${SW('VarGrudgeApplied')} = true;`, `${thin} = true;`]),
      // NewTurn: the strait closed weakens the garrison every turn it stays closed, unless the patrols are thin.
      routine('ZilleWar_Routine_StraitBites', 'The closed strait starves the garrison', 'turn', `${active} == true && ${strait} == true && ${CUR} > ${SW('VarLespiaDealTurn')}`, [
        `if ${thin} == false then\n${dec(strengthV)}\n${SW('VarStraitTurns')} += 1;\nend`, `${thin} = false;`]),
      // NewTurn: Wraclawitz publishes its file a turn after the Bluds first strike for Rizia.
      routine('ZilleWar_Routine_Dossier', 'Wraclawitz publishes its file on Rumburg', 'once',
        `${active} == true && ${lever('BffRaids')} + ${lever('BffFighters')} > 0 && ${CUR} > ${SW('VarBffFirstTurn')}`, [`${SW('VarDossier')} = true;`, `${patience} -= 1;`]),
      routine('ZilleWar_Routine_ValgslandPortsReopen', 'Valgsland’s ports reopen when the war ends', 'once', `${declared} == true && ${active} == false && ${SW('VarValgslandPorts')} == true`, [`${SW('VarValgslandPorts')} = false;`, `${SW('ModValgsland')} = 0;`]),
      routine('ZilleWar_Routine_RumburgCeasefire', 'Beatrice gets the peace she asked for', 'once', `${SW('VarRumburgWantsCeasefire')} == true && ${K('WarFlow', 'VarCeasefire')} == true`, [`${npR} += 1;`, `${SW('VarRumburgCeaseThanked')} = true;`]),
    ];
    starts.set(strengthV, starts.get(strengthV) ?? String(K('ZilleCampaign', 'DefaultStrength')));
    for (const v of [patienceSet, SW('VarEmbargoCounted'), SW('VarPriorityApplied'), SW('VarWarnedApplied'), SW('VarGrudgeApplied'), SW('VarDossier'), SW('VarValgslandPorts'), SW('VarRumburgCeaseThanked')]) ownVars.set(v, 'Boolean');
    for (const v of [patience, SW('VarStraitTurns'), SW('ModValgsland'), SW('VarLespiaDealTurn'), SW('VarBffFirstTurn')]) ownVars.set(v, 'Integer');
    report.converted.push({ what: `${routines.length} routines: the embargo at the declaration, Beatrice’s patience (seeded, the priority, the warning, two wars), the gas grudge, the strait’s cost each turn, the Wraclawitz file, Valgsland’s ports, the ceasefire thanks`, from: 'SupplyWar.OnWarDeclared, PrepareBeatrice, Grudges, NewTurn (SupplyWar.cs:350-550)', to: routines.map(r => r.key).join(', '), route: 'hand-mapped' });

    // Each turn's calls, settled when the turn begins (Offer): Beatrice, Alvarez, and at most two other voices, most urgent first.
    const offer = (who: string) => own4(`ZilleWar.Calls_Offer_${who}`, 'Boolean');
    const voices = own4('ZilleWar.Calls_Voices', 'Integer');
    const withdrawn = SW('VarLespiaWithdrawn'), ramiro = SW('VarRamiro'), confronted = SW('VarRamiroConfronted');
    const voted = `(${voteNat} == true || ${SW('VoteRenegotiation')} == true || ${SW('VoteStatusQuo')} == true)`;
    const bound = `((${SW('VarLespiaMitz')} == true || (${mitzPromise} == true && !${voted})) && ${SW('MitzScrewed')} == false)`;
    const mitzOpen = `(!${bound} && ${late} == false && ${SW('ValgslandMitz')} == false && ${CUR} <= 8)`;
    const surchargeDue = `(${withdrawn} == false && ${K('SupplyWar', 'VarSurchargeLifted')} == false && ((${K('SupplyWar', 'VarLespiaLease')} == true && ${K('WorldModifiers', 'CaleqabizRent')} == 0) || ${K('WorldModifiers', 'LespiaEscort')} == -4) && !${betrayed} && ${SW('BlockDrillship')} == false)`;
    const alvarezReady = `${withdrawn} == false && ((${ramiro} == "confront" && ${confronted} == false) || (${betrayed} && ${SW('VarAlvGrievanceSaid')} == false) || ${surchargeDue}`
      + ` || (${lever('Lespia')} == 0 && (${w1} || ${K('AnDeclaration', 'VarLespianNote')} == "kept"))`
      + ` || (${lever('Lespia')} > 0 && (${mitzOpen} || (${SW('PalesWar')} == true && ${SW('LespianPalesSupport')} > 0 && ${SW('VarAlvarezPalesDone')} == "") || (${SW('VarPhotoPayoff')} == "expelled" && ${SW('VarAlvarezPhotoSaid')} == false) || ${SW('VarAlvarezGiftDone')} == false)))`;
    const smolakCalls = SW('VarSmolakCalls');
    const voicesInOrder: [string, string][] = [
      ['Consulate', `${w1} && ${K('WarFlags', 'ZilleCityHeld')} == true && ${SW('VarRamiroFound')} == false`],
      ['Smolak', `(${smolakCalls} == 0 && ${V.fought} >= 1) || (${smolakCalls} == 1 && ${SW('VarSmolakAnswer')} == "refused" && ${strengthV} <= 4 && ${CUR} > ${SW('VarSmolakTurn')})`],
      ['HegelCall', `${CUR} != 5 && ${SW('VarValgslandStage')} == 1 && ${CUR} > ${SW('VarValgslandStageTurn')} && (${SW('VarValgslandCable')} == "defied" || ${SW('VarValgslandCable')} == "stalled" || ${lever('BffRaids')} > 0 || ${SW('VarLespiaCaleqabiz')} == true || ${lever('Submarines')} >= 2 || ${SW('VarBludsIncident')} == "kept" || (${K('ReactionsForeign', 'VarGuaranteeBroken')} == false && ${K('ReactionsForeign', 'VarBreach')} != ""))`],
      ['HegelCable', `${w1} && ${CUR} != 5 && ${SW('VarValgslandStage')} == 0`],
      ['Saltana', `${w1} && ${CUR} != 5 && ${SW('VarSaltanaCalled')} == false`],
    ];
    const offers = routine('ZilleWar_Routine_Calls', 'This turn’s calls', 'turn', offerRule, [
      ...['Beatrice', 'Alvarez', ...voicesInOrder.map(v => v[0])].map(w => `${offer(w)} = false;`), `${voices} = 0;`,
      `if ${SW('VarRumburgSaidNo')} == false then\n${offer('Beatrice')} = true;\nend`,
      `if ${alvarezReady} then\n${offer('Alvarez')} = true;\nend`,
      ...voicesInOrder.map(([w, ready]) => `if ${voices} < 2 && (${ready}) then\n${offer(w)} = true;\n${voices} += 1;\nend`),
    ]);
    report.converted.push({ what: 'which calls come up each war turn: Beatrice unless Rumburg said no, Alvarez when he has something to say, and at most two of the consulate, Smolak, Hegel and Saltana, most urgent first', from: 'SupplyWar.Offer and its Ready rules (SupplyWar.cs:554-822)', to: `routine ${offers.key} (once every turn, as the turn begins), read by the calls’ rules`, route: 'hand-mapped' });

    // The calls: conversations that come up with each council, in the scheduler's order.
    const CALL_TURNS: Conversation['placement'][] = [{ mode: 'with', fragment: COUNCIL_KEYS[0] }, { mode: 'with', fragment: 'Turn05_FPnT_WehlenNegotiations' }, { mode: 'with', fragment: 'Turn06_Decision_MalenyevistWorkersStrike' }];
    const GAME_SCENES = ['Turn05_FPnT_WehlenNegotiations', 'Turn06_Decision_MalenyevistWorkersStrike'];
    const nodesOf = (conv: string) => z.talks.filter(t => t.conv === conv).flatMap(t => t.nodes);
    interface CallSpec { conv: string; key: string; scenes: { title: string; who: string; extra?: string }[]; after: string[] }
    const CALLS: CallSpec[] = [
      { conv: 'ZilleWar/Calls/Consulate', key: 'ZilleWar_Call_Consulate', scenes: [{ title: 'The Consulate Files', who: 'Consulate' }], after: [] },
      { conv: 'ZilleWar/Calls/Beatrice', key: 'ZilleWar_Call_Beatrice', scenes: [{ title: 'A Call from Thornbourgh', who: 'Beatrice' }], after: ['ZilleWar_Call_Consulate', ...GAME_SCENES] },
      { conv: 'ZilleWar/Calls/Alvarez', key: 'ZilleWar_Call_Alvarez', scenes: [{ title: 'Call With Prime Minister Alvarez', who: 'Alvarez',
        // LateAlvarez: a confrontation over Ramiro chosen at the consulate earlier in the step brings his call the same step.
        extra: `(${ramiro} == "confront" && ${confronted} == false && ${withdrawn} == false)` }], after: ['ZilleWar_Call_Consulate', ...GAME_SCENES] },
      { conv: 'ZilleWar/Calls/Saltana', key: 'ZilleWar_Call_Saltana', scenes: [{ title: 'Call With Prime Minister Saltana', who: 'Saltana' }], after: ['ZilleWar_Call_Consulate', ...GAME_SCENES] },
      { conv: 'ZilleWar/Calls/Hegel', key: 'ZilleWar_Call_Hegel', scenes: [{ title: 'A Cable from Valgsland', who: 'HegelCable' }, { title: 'Call from Chancellor Hegel', who: 'HegelCall' }],
        after: ['ZilleWar_Call_Consulate', 'ZilleWar_Call_Beatrice', 'ZilleWar_Call_Alvarez', 'ZilleWar_Call_Saltana', ...GAME_SCENES] },
      { conv: 'ZilleWar/Calls/Smolak', key: 'ZilleWar_Call_Smolak', scenes: [{ title: 'A Call from Wraclawitz', who: 'Smolak' }],
        after: ['ZilleWar_Call_Consulate', 'ZilleWar_Call_Beatrice', 'ZilleWar_Call_Alvarez', 'ZilleWar_Call_Saltana', 'ZilleWar_Call_Hegel', ...GAME_SCENES] },
    ];
    let callLines = 0;
    for (const cs of CALLS) {
      const ns = nodesOf(cs.conv), sc = scenes.find(s => s.conv === cs.conv && s.title === cs.scenes[0].title);
      if (!ns.length || !sc) { report.problems.push(`${cs.conv}: not found in the 3.1 source`); continue; }
      const start = ns.find(n => n.hooks.some(h => h.at.sel === 'start' && h.at.conv === cs.conv)) ?? ns[0];
      const r = structure(ns, start.name, rename, gameLink);
      r.problems = r.problems.filter(p => !p.includes('compares with nil') && !p.includes(`reads ${strengthV} with the default`));
      const token = tokenName(sc.token), subtitle = sc.subtitle;
      const times = cs.scenes.flatMap((s, si) => CALL_TURNS.map((placement, ti) => ({
        key: `${cs.key}${cs.scenes.length > 1 ? `_${s.who.replace(/^Hegel/, '')}` : ''}${ti ? `_${ti + 1}` : ''}`, title: s.title, subtitle, placement, token,
        condition: `${active} == true && (${offer(s.who)} == true${s.extra ? ` || ${s.extra}` : ''})`, si,
      })));
      const [first, ...more] = times;
      const c: Conversation = {
        key: first.key, autoKey: false, title: first.title, subtitle, type: sc.type || 'ForeignPolicyAndTrade', token,
        placement: first.placement, condition: first.condition, onBegin: '', onEnd: '', body: r.body, sections: r.sections,
        order: { after: cs.after, before: [], blocksWar: false, blocksTurnEnd: false },
        repeats: more.map(t => ({ key: t.key, title: t.title, subtitle: t.subtitle, placement: t.placement, token: t.token, condition: t.condition })),
      };
      mod.conversations.push(c);
      callLines += count([c], 'line');
      for (const p of r.problems) report.notConverted.push({ what: `${cs.conv}: a line or link`, why: p });
      report.converted.push({ what: `the call “${cs.scenes.map(s => s.title).join('” / “')}” (${ns.length} nodes; ${r.sections.length} shared sections, ${r.actions} action options, ${r.cues} music cues), coming up with each council`, from: `${cs.conv} (${sc.file}:${sc.line})`, to: `conversation ${c.key} with times ${(c.repeats ?? []).map(x => x.key).join(', ')}`, route: 'automatic' });
    }
    // The fixed call key names used in the orders above are the conversations' first keys.
    const firstKey = new Map(CALLS.map(cs => [cs.key, mod.conversations.find(c => c.key.startsWith(cs.key))?.key ?? cs.key]));
    for (const c of mod.conversations) if (c.order) c.order.after = c.order.after.map(a => firstKey.get(a) ?? a);
    // The council briefs on all of it: it waits for the calls (and, as 3.1, for the step's own scenes).
    const council = mod.conversations.find(c => c.key === COUNCIL_KEYS[0]);
    if (council) council.order = { after: [...CALLS.map(cs => firstKey.get(cs.key)!), ...GAME_SCENES], before: [], blocksWar: false, blocksTurnEnd: false };
    report.handMapped.push({ what: 'when the calls come up, and in what order', where: 'SupplyWar.Offer (SupplyWar.cs:554-612), Scheduler.Tiers (Scheduler.cs:21-28)', why: `3.1 added each call as a scene from C# and held it back by tier; the port places every call with each of the three councils (turn 4 after the balcony, turn 5 with the Wehlen negotiations, turn 6 with the workers' strike), shown when the turn's routine offered it, with scene orders for the tiers: the consulate first, then Beatrice, Alvarez and Saltana after the step's own scenes, then Hegel, then Smolak (whose ceasefire can end the war), then the council` });
    report.notConverted.push({ what: 'the war room call (ZilleWar/Calls/WarRoom)', where: 'SupplyWarRoom.cs', why: '3.1 kept it only for old saves; the naval orders are part of the War Council, ported in slice 3' });
    // Slice 5: Alvarez's call after the war, once, dropping a strait surcharge whose reason went away (SupplyWar.LateAlvarez).
    // It comes with the first step of any turn up to the last (turn 10), once the war is over and the lift is due.
    {
      const conv = 'ZilleWar/Calls/AlvarezRent', ns = nodesOf(conv);
      const offered = own4(SW('VarLiftCallOffered'), 'Boolean');
      const start = ns.find(n => n.hooks.some(h => h.at.sel === 'start' && h.at.conv === conv)) ?? ns[0];
      const FIRST = ['Turn05_FPnT_WehlenNegotiations', 'Turn06_Decision_MalenyevistWorkersStrike', 'Turn07_Decision_OP1_MilitiaJoinsWar', 'Turn08_Decision_VendonesamLoses', 'Turn9_FPnT_Mediation', 'Turn10_RelationshipAnnouncement'];
      if (!start) report.problems.push(`${conv}: not found in the 3.1 source`);
      else {
        const r = structure(ns, start.name, rename, gameLink);
        r.problems = r.problems.filter(p => !p.includes('compares with nil'));
        const condition = `${K('WarFlags', 'Over')} == true && ${offered} == false && ${CUR} <= ${K('SupplyWar', 'LastTurn')} && ${declared} == true && ${surchargeDue}`;
        const token = tokenName('RiziaCityMonqiz'), subtitle = 'Palas Toras, Monqiz';
        const c: Conversation = {
          key: 'ZilleWar_Call_AlvarezRent', autoKey: false, title: 'Call With Prime Minister Alvarez', subtitle, type: 'ForeignPolicyAndTrade', token,
          placement: { mode: 'with', fragment: FIRST[0] }, condition, onBegin: `${offered} = true;`, onEnd: '', body: r.body, sections: r.sections,
          order: { after: [...GAME_SCENES], before: [], blocksWar: false, blocksTurnEnd: false },
          repeats: FIRST.slice(1).map((fragment, i) => ({ key: `ZilleWar_Call_AlvarezRent_${i + 2}`, title: 'Call With Prime Minister Alvarez', subtitle, placement: { mode: 'with' as const, fragment }, token, condition })),
        };
        mod.conversations.push(c);
        callLines += count([c], 'line');
        for (const p of r.problems) report.notConverted.push({ what: `${conv}: a line or link`, why: p });
        report.converted.push({ what: `Alvarez’s call after the war that drops the strait surcharge (${ns.length} nodes; ${r.sections.length} shared sections, ${r.actions} action options)`, from: `${conv} (SupplyAlvarez.cs:776), SupplyWar.LateAlvarez (SupplyWar.cs:742-788)`, to: `conversation ${c.key} with times ${(c.repeats ?? []).map(x => x.key).join(', ')}`, route: 'automatic' });
        report.handMapped.push({ what: 'when Alvarez’s post-war call comes up', where: 'SupplyWar.LateAlvarez (SupplyWar.cs:762-788)', why: '3.1 added the call from C# on any step after the war while the lift was due; the port places it with the first scene of each turn 5-10 (Wehlen negotiations, the workers’ strike, the militia, the Vendonesam results, the mediation, the relationship announcement), once' });
      }
    }
    report.notConverted.push({ what: 'the lever news and reports, the supply lines of the resource panel (Rumburg’s credit, the Lespian gas, Valgsland’s ports), the ceasefire terms kept for the papers', where: 'SupplyWar.ReportNewLevers, SupplyModifiers, GasContract, CeasefireTerms, SupplyNews', why: 'news and the resource panel come with slices 5 and 6; the levers themselves are counted by the calls and read by the council and the landings' });

    // Foreign attitudes (F15): Valgsland turns against a King at war; Lespia's grievance costs standing once.
    const commie = 'RiziaDLC.Trait_CommieKing';
    const valg = Object.assign(newItem(mod, typeById('relation')!, 'Valgsland turns against the war'), {
      country: 'Rizia_Country_Valgsland', shift: -4, shiftRule: `${declared} == true && ${commie} == false`,
      ceiling: -1, ceilingRule: `${declared} == true && ${commie} == false && RiziaDLC.Policy_Diplomacy_Caleqabiz_ValgslandCSP == false && !(${K('ZilleTreaty', 'VarPeace')} == true && ${active} == false)`,
    });
    valg.key = 'ZilleWar_Relation_Valgsland'; valg.autoKey = false;
    const lesp = Object.assign(newItem(mod, typeById('relation')!, 'Lespia’s grievance'), { country: 'Rizia_Country_Lespia', shift: -2, shiftRule: `${grievance} == true` });
    lesp.key = 'ZilleWar_Relation_Lespia'; lesp.autoKey = false;
    mod.items.push(valg, lesp);
    report.converted.push({ what: 'Valgsland at war in all but name: its standing drops by four at the declaration and stays at Unfriendly or below until the CSP base or a peace treaty (a Malenyevist King is spared)', from: 'SupplyWar.ForeignGrudges (SupplyGrudges.cs:85-111)', to: `foreign relation ${valg.key}`, route: 'automatic' });
    report.converted.push({ what: 'Lespia’s grievance: broken faith at the Meftiem or every offer refused; it costs two standing once, cancels Lespia’s vote against sanctions and, once Alvarez has said it, thins the strait patrols every turn', from: 'SupplyWar.ForeignGrudges (SupplyGrudges.cs:113-133)', to: `facts ${grudges.key}, foreign relation ${lesp.key}`, route: 'automatic' });
  }

  // ---------------------------------------------------------------- slice 4b: the dispatch that changes with play (F10)
  // 3.1 wrote the General Staff's dispatch at a phase's end from the map, the losses, the orders and the earlier phases
  // (AfterAction.FullReport). Here each phase's report is a text made of parts, written once when the phase ends: the
  // sentences are read from the 3.1 methods for every combination they branch on (dispatch.ts), and the values they
  // show are facts. The phase as fought (tiles taken and lost, both sides' losses) are the operation's war facts.
  {
    const fx = warFacts(mod, op);
    const W2 = (n: string): string => K('WarCouncil', n);
    const id2 = (c: string) => c.replace(/ /g, '');
    const lespiaLever: string = S('SupplyWar', 'Count', new EnumVal('Lever', 'Lespia'));
    const out = dispatchParts(z, {
      zille: ZILLE, rizian: RIZIAN,
      captured, gained, lostNow: lostNowVar, lostEver, startHeld, occ,
      aimOf, townsOf,
      lastAim: V.lastAim, lastObjective: V.lastObjective, lastResult: V.lastResult, lastPart: V.lastPart, extraList: V.extraList, lostZList: V.lostZList,
      leftList: V.leftList, occupied: V.occupied, lostAny: V.lostAny, objective: V.objective, phases: facts3.phases.name, nextAim: V.nextAim, phaseObjective,
      tilesTaken: fx.tilesTaken.name, tilesLost: fx.tilesLost.name, phaseOur: fx.phaseOurLosses.name, phaseEnemy: fx.phaseEnemyLosses.name,
      strength: K('ZilleCampaign', 'VarStrength'), landed: K('PhaseResume', 'VarLanded'), landedAt: K('PhaseResume', 'VarLandedAt'),
      approach: V.approach, form: V.opForm, adapt: V.opAdapt, navy: V.navy, subsOut: V.subsOut,
      bombard: W2('VarBombard'), recalled: W2('VarFleetRecalled'), delegated: W2('VarDelegated'),
      straitClosed: `${K('WorldSystems', 'LespiaStraitVar')} == true || ${K('WorldModifiers', 'StraitClosed')} == true || (${lespiaLever} > 0 && ${K('WorldSystems', 'LespiaWithdrawnVar')} == false)`,
      allTaken, eventFlag: (n: string) => S('CityEvents', 'Flag', n),
    });
    void id2;
    report.problems.push(...out.stats.problems);
    for (const [n, t] of out.vars) ownVars.set(n, t);
    const dfacts = Object.assign(newItem(mod, typeById('facts')!, 'What the General Staff’s dispatch tells'), { facts: out.facts });
    dfacts.key = 'ZilleWar_Facts_Dispatch'; dfacts.autoKey = false;
    mod.items.push(dfacts);
    // Each phase's reports (won and lost) are written once, when the phase has ended (its number of phases played).
    for (let p = 1; p <= 3; p++) {
      for (const r of [phaseReports[p - 1].won, phaseReports[p - 1].lost]) {
        r.text = '';
        delete r.variants;
        r.assembly = { text: { written: `${facts3.phases.name} == ${p}`, parts: structuredClone(out.parts.get(p)!) } };
      }
      const ph = op.phases[p - 1];
      ph.onEnd = `${out.onEnd.get(p)}\n${ph.onEnd}`;
    }
    // The event notes are told once: marked when the next phase is ordered (after the dispatch that told them).
    const council = mod.conversations.find(c => c.key === COUNCIL_KEYS[0])!;
    const head = `if ${V.orderTurn} == ${V.turn} then\n`;
    if (!council.onEnd.startsWith(head)) throw new Error('the council’s ending changes are not as expected');
    council.onEnd = head + out.toldOnOrder + '\n' + council.onEnd.slice(head.length);
    const n = [1, 2, 3].map(p => out.parts.get(p)!.reduce((a, x) => a + x.choices.length, 0));
    report.converted.push({ what: `the General Staff’s dispatch as it changes with the phase played: Phases I–III, ${n.join(', ')} sentence choices in ${[1, 2, 3].map(p => out.parts.get(p)!.length).join(', ')} parts, read from ${out.stats.runs} runs of the 3.1 sentence methods; ${out.facts.length} facts for the values they show`,
      from: 'AfterAction.FullReport and its sentence methods (AfterAction.cs:198-1061)', to: `reports ${phaseReports.map(r => r.won.key).join(', ')} (and the lost ones) made of parts, written once when the phase ends; facts ${dfacts.key}; the operation’s phase war facts (${fx.tilesTaken.name}, ${fx.tilesLost.name}, ${fx.phaseOurLosses.name}, ${fx.phaseEnemyLosses.name})`, route: 'automatic' });
    report.handMapped.push({ what: 'what the dispatch reads', where: 'AfterAction.Compute, Classify (AfterAction.cs:33-114)', why: `3.1 diffed the map at the phase’s start and end; the port reads the council’s facts on the last phase (cities won and lost against the map the council ordered the phase on), the operation’s phase war facts, and keeps each phase’s losses when it ends (${[1, 2, 3].map(p => out.onEnd.get(p)).join(' ')}); the event notes are marked told when the next phase is ordered` });
  }
}

// ---------------------------------------------------------------- slice 5: decrees and lasting modifiers (F17-F19)
// The royal decrees of the war, after it and of every game, with what they keep in force (HUD lines, Overview cards,
// recount rows, the treaty leverage), the war's HUD lines and Overview cards (WorldModifiers), and the edits of the
// game's own decrees (F18). See decrees.ts.
const slice5 = { z, mod, ix, dx, report, rewrite, ownVars, turn: CUR, gameEntry: (conv: string, entry: number) => {
  const ref = refs?.entries.find(e => e.conv === conv && e.entry === entry);
  const n = ref?.node ? dxNodes.get(ref.node) : undefined;
  return ref && n && (ref.match === 'articy' || ref.match === 'text') ? n : null;
} };
/** Progress on stderr: each stage's time and the memory in use (the import runs near Node's heap limit). */
const T0 = Date.now();
const stage = (what: string) => console.error(`[import] ${what}: ${((Date.now() - T0) / 1000).toFixed(0)} s, heap ${(process.memoryUsage().heapUsed / 2 ** 20).toFixed(0)} MB`);
stage('read');
const s5 = portDecrees(slice5);
stage('decrees');
// Slice 6: news, reports, codex and the game's texts in a war game.
if (!process.env.NO_PRESS) portPress(slice5, s5);
// Slice 7: the treaty, the victory scenes, the war's end and the national map.
stage('press');
portLate(slice5, s5, { op, captured, rename, gameLink, tokenName, scenes, cur: CUR, declared, active, mapDir: MAPDIR, here: HERE, repo: REPO });
// Slice 10: the scenes 3.1 added from C# (its bookkeeping and texts run inside the press slice).
portScenes(slice5, s5, { op, captured, rename, gameLink, tokenName, scenes, cur: CUR, declared, active, mapDir: MAPDIR, here: HERE, repo: REPO });
// Slice 8: the war's lines inside the game's own conversations (F16, F27), every edit only while the war is declared.
let vanillaStats: VanillaStats | null = null;
if (refs && db31) {
  const AN = 'Rizia/Turn 4/FPnT_ANSouthMerkopa';
  vanillaStats = portVanilla({ z, mod, ix, dx, war, refs, db31, report, rename, only: `${declared} == true`,
    skipTalk: (file, conv) => conv === AN && file === 'AnDeclaration.cs', skipOp: v => v.file === 'AnDiagnostics.cs' || (v.op === 'Require' && DECREE_FILES.test(v.file)) });
} else report.notConverted.push({ what: 'the war’s lines in the game’s conversations (slice 8)', why: 'db31.json was not given, so 3.1 entry ids cannot be found on 4.0' });
// Stage 9: 3.1's gates on the game's scenes and instructions, as game scene and instruction gates.
const gateStats = portGates({ z, mod, ix, report, declared, rewrite: s => { let o = s; for (const [a, c] of rename) o = o.split(a).join(c); return o; } });
console.error(`gates: ${gateStats.scenes} scene gates and ${gateStats.instructions} instruction gates from ${gateStats.ops} of 3.1's gates`);
stage('gates');

// ---------------------------------------------------------------- memory items
function rewrite(s: string) { let o = s; for (const [a, c] of rename) o = o.split(a).join(c); return o; }
const votes: Votes = new Map();
votesFromSource(z, votes);
const allText: string[] = [];
const walkText = (v: unknown) => { if (typeof v === 'string') allText.push(v); else if (Array.isArray(v)) v.forEach(walkText); else if (v && typeof v === 'object') Object.values(v).forEach(walkText); };
walkText(mod.conversations); walkText(mod.items.filter(i => i.type !== 'warmap')); allText.push(...varTexts);
votesFromExpressions(allText, votes);
const madeByKit = new Set(mod.items.flatMap(it => typeById(it.type)?.memory?.(it, mod) ?? []).map(v => v.name));
const ours = new Set<string>();
for (const s of allText) for (const m of s.matchAll(/\bZilleWar\.[A-Za-z_][A-Za-z0-9_]*/g)) if (!madeByKit.has(m[0])) ours.add(m[0]);
ours.add(K('ZilleCampaign', 'VarStrength'));
const registered = new Set(z.variables);
const { vars, untyped } = makeVariables([...ours], votes, starts, n => registered.has(n) ? 'Zille War (3.1): registered by the mod.' : 'Zille War (3.1).');
for (const v of vars) {
  const t = ownVars.get(v.name);
  if (t && v.type !== t) { v.type = t; v.value = starts.get(v.name) ?? (t === 'Boolean' ? 'False' : t === 'Integer' ? '0' : ''); }
}
mod.variables = vars;
// "Never set" (3.1 compared with nil): a memory item of the kit always has a value, its starting one.
{
  const types = new Map(vars.map(v => [v.name, v]));
  let n = 0;
  const fix = (x: any): any => {
    if (typeof x === 'string') return x.replace(/([A-Za-z_]\w*\.[A-Za-z_]\w*) (==|!=) nil\b/g, (m, name, op) => {
      const v = types.get(name); if (!v) return m; n++;
      return `${name} ${op} ${v.type === 'String' ? JSON.stringify(v.value) : v.type === 'Integer' ? v.value : v.value === 'True' ? 'true' : 'false'}`;
    });
    if (Array.isArray(x)) return x.map(fix);
    if (x && typeof x === 'object') { for (const k of Object.keys(x)) x[k] = fix(x[k]); return x; }
    return x;
  };
  fix(mod.conversations);
  fix(mod.items.filter(i => i.type === 'convedit'));
  if (n) report.handMapped.push({ what: `${n} comparisons with nil`, where: 'WarCouncil.cs:621 (ChoosePlan) and others', why: '3.1 asked whether a value was never set; a memory item of the kit starts at its starting value, so they compare with that' });
}
for (const n of untyped.filter(n => !ownVars.has(n))) report.notConverted.push({ what: `the type of ${n}`, why: 'never compared, set or read with a type in 3.1; kept as yes/no' });
{
  // 3.1 read these in Lua without registering them (nil until set, and not kept in its saves): here they are memory items
  // with a starting value, so a save keeps them.
  const unreg = [...ours].filter(n => !registered.has(n) && !ownVars.has(n));
  if (unreg.length) report.handMapped.push({ what: `${unreg.length} memory items the 3.1 mod used without registering them: ${unreg.join(', ')}`, where: 'LateT8.cs (the AN session’s vote) and others', why: '3.1’s Lua treated them as nil until set (and its saves didn’t keep them); here they start at 0, no or nothing, which is what its rules assumed' });
}
report.converted.push({ what: `${vars.length} memory items (of ${registered.size} the 3.1 mod registered)`, from: 'Variables.Register, types from use', to: 'memory items', route: 'automatic' });

// ---------------------------------------------------------------- pictures of the mod's own codex entries
{
  // 3.1 showed the game's codex pictures on its entries (copied from the game's assets); the port draws its own, as
  // square pieces of its war map (codex.py), so nothing of the game's is shipped.
  const pics: [string, string][] = [['History_ImportantEvents_ZilleWar', 'zillewar'], ['Locations_Regions_StraitOfKreleck', 'kreleck'],
    ['Organisations_Political_BludishFreedomFront_Rizia', 'bff'], ['Locations_Cities_Auremina', 'auremina'], ['Locations_Cities_Isor', 'isor']];
  if (pics.some(([, n]) => !existsSync(join(MAPDIR, `codex_${n}.png`)))) execFileSync('python3', ['-I', join(HERE, 'codex.py'), MAPDIR], { stdio: 'inherit' });
  const done: string[] = [];
  for (const [entry, n] of pics) {
    const it = mod.items.find(i => i.type === 'codex' && i.key === `ZilleWar_Codex_${entry}`);
    if (!it) continue;
    const bytes = new Uint8Array(readFileSync(join(MAPDIR, `codex_${n}.png`)));
    const sz = pngSize(bytes);
    if (typeof sz === 'string') throw new Error(`codex_${n}.png ${sz}`);
    mod.images.push({ name: `codex_${n}`, w: sz.w, h: sz.h, data: toBase64(bytes) });
    it.picture = `codex_${n}`;
    done.push(String(it.title));
  }
  report.handMapped.push({ what: `the pictures of the mod’s own codex entries (${done.join(', ')})`, where: 'CodexEntries (3.1 used the game’s codex pictures)', why: 'the game’s pictures are not shipped; each entry shows a square piece of the mod’s own war map, toned like the codex’s paper (tools/zille-import/codex.py)' });
}
// ---------------------------------------------------------------- what a 3.1 save becomes
{
  // 3.1 kept its values out of the game's save (SuzerainModdingKit: moddingkit/<save>.json). Most keep their names; the
  // war's state was kept another way (ZilleCampaign: the phases fought, each phase's aim and cities as lists in text;
  // WorldSystems.Once: one list of the stories printed; WarFlags: the Rizian towns as occupied, not held).
  const op = mod.items.find(i => i.type === 'warop');
  const rows: { name: string; value: string }[] = [];
  const names: { old: string; now: string }[] = [];
  const done = 'Old("ZilleWar.State_PhaseDone")';
  if (op) {
    const n = (op.phases ?? []).length, kf = keptFlagBase(mod, op), kept = new Set(((op.keeps ?? []) as { item: string }[]).map(k => k.item));
    rows.push({ name: warFacts(mod, op).phases.name, value: done });
    const cities = mod.items.filter(i => i.type === 'unittype').map(i => ({ key: i.key.replace(/^ZilleWar_City_/, ''), name: String(i.title) }));
    for (let k = 1; k <= n; k++) {
      rows.push({ name: `${kf}${k}`, value: `${done} >= ${k}` });
      const P = (item: string) => `${item}_P${k}`;
      if (kept.has('ZilleWar.Council_LastWon')) rows.push({ name: P('ZilleWar.Council_LastWon'), value: `Old("ZilleWar.War_Zille_Operation${k}_Won")` });
      if (kept.has('ZilleWar.Council_LastAim')) rows.push({ name: P('ZilleWar.Council_LastAim'), value: `Old("ZilleWar.War_Zille_Operation${k}_Aim")` });
      if (kept.has('ZilleWar.Council_LastObjective')) rows.push({ name: P('ZilleWar.Council_LastObjective'), value: `Part(Part(Old("ZilleWar.State_History"), ";", ${k}), ":", 1)` });
      for (const c of cities) {
        if (kept.has(`ZilleWar.Council_Gained_${c.key}`)) rows.push({ name: P(`ZilleWar.Council_Gained_${c.key}`), value: `${done} >= ${k} && InList(Old("ZilleWar.War_Zille_Operation${k}_Gained"), ${JSON.stringify(c.name)})` });
        if (kept.has(`ZilleWar.Council_LostNow_${c.key}`)) rows.push({ name: P(`ZilleWar.Council_LostNow_${c.key}`), value: `${done} >= ${k} && InList(Old("ZilleWar.War_Zille_Operation${k}_Lost"), ${JSON.stringify(c.name)})` });
      }
      names.push({ old: `WarFragment_Zille_${k}`, now: phaseKey(op, k - 1) });
    }
    const zille = new Set(['Zille', 'Auremina', 'Isor', 'Nanta']);
    for (const c of cities) {
      const v = `ZilleWar.Unit_City_${c.key}_Captured`;
      if (!mod.variables.some(x => x.name === v) && !op) continue;
      // a Rizian town is held from the first phase on (the board marks it), unless Wehlen took it
      rows.push({ name: v, value: zille.has(c.key) ? `Old("ZilleWar.War_Objective_Captured_${c.key}")` : `${done} >= 1 && Old("ZilleWar.${c.key}_Occupied") != true` });
      names.push({ old: `City_${c.name}`, now: `ZilleWar_City_${c.key}` });
    }
  }
  // The stories printed once: 3.1's list, the port's yes/no per story (named the same where the story's key has no turn).
  const printed = mod.variables.map(v => v.name).filter(nm => nm.startsWith('ZilleWar.World_Done_'));
  for (const nm of printed) rows.push({ name: nm, value: `InList(Old("ZilleWar.World_Done"), ${JSON.stringify(nm.slice('ZilleWar.World_Done_'.length))})` });
  // What 3.1 had already published is not published again. 3.1 named a story ZilleWar_News_<key> and a report
  // ZilleWar.Report_<key>, and the save's entity updates say which were shown (Shown); the port names them the same,
  // with a number or _v<n> after the key when 3.1 could print more than one text under it. A routine is guarded by a
  // yes/no that keeps it from publishing twice: a "once" routine by its Done_ item, a block of changes by the item it
  // tests for no and then sets ("if F == false then F = true; ... end"), a routine of every check by the item its rule
  // tests for no and its changes set. Each guard turns yes when 3.1 had shown anything it publishes.
  const older = (k: string): string[] => {
    const m = /^ZilleWar_(News|Report)_(.+)$/.exec(k);
    if (!m) return [];
    const bodies = [...new Set([m[2], m[2].replace(/_v?\d+$/, '')])];
    return bodies.map(b => m[1] === 'News' ? `ZilleWar_News_${b}` : `ZilleWar.Report_${b}`);
  };
  const published = (text: string) => [...new Set([...text.matchAll(/\bEnable(?:News|Report)\(\s*"([^"]+)"\s*\)/g)].flatMap(m => older(m[1])))];
  const guards = new Map<string, Set<string>>();
  const guard = (flag: string, olds: string[]) => { if (olds.length) { const g = guards.get(flag) ?? new Set(); olds.forEach(o => g.add(o)); guards.set(flag, g); } };
  for (const r of mod.items.filter(i => i.type === 'routine')) {
    const changes = String(r.changes ?? '');
    if (r.when === 'once') guard(`${modSet(mod)}.Done_${keyBody(mod, r.key)}`, published(changes));
    if (r.when === 'step') for (const m of String(r.rule ?? '').matchAll(/([A-Za-z_]\w*\.[A-Za-z_]\w*) == false/g))
      if (new RegExp(`^\\s*${m[1].replace('.', '\\.')}\\s*=\\s*true`, 'm').test(changes)) guard(m[1], published(changes));
    // blocks: "if F == false then" + "F = true;" ... the matching "end"
    const lines = changes.split('\n');
    lines.forEach((ln, a) => {
      const m = /^if ([A-Za-z_]\w*\.[A-Za-z_]\w*) == false then$/.exec(ln.trim());
      if (!m || lines[a + 1]?.trim() !== `${m[1]} = true;`) return;
      let depth = 0, b = a;
      for (; b < lines.length; b++) {
        const t = lines[b].trim();
        if (/^if .* then$/.test(t)) depth++;
        if (t === 'end') { depth--; if (depth === 0) break; }
      }
      guard(m[1], published(lines.slice(a, b + 1).join('\n')));
    });
  }
  for (const [flag, olds] of guards) {
    const shown = [...olds].map(o => `Shown(${JSON.stringify(o)})`);
    const had = rows.find(r => r.name === flag);   // a story printed once: 3.1's list, or what it shows
    if (had) had.value = [had.value, ...shown].join(' || ');
    else rows.push({ name: flag, value: [`Old(${JSON.stringify(flag)}) == true`, ...shown].join(' || ') });
  }
  const routinesRun = guards.size;
  const it = Object.assign(newItem(mod, typeById('saveimport')!, 'Saves of the Zille War 3.1'), { from: 'moddingkit', copy: true, rows, names });
  mod.items.push(it);
  report.converted.push({ what: 'saves of 3.1 (its values in SuzerainModdingKit’s moddingkit/<save>.json)', from: 'SuzerainModdingKit (Variables), ZilleCampaign (State_*, War_Zille_Operation<k>_*), WorldSystems.Once (World_Done), WarFlags (<town>_Occupied), ZilleOperation.FragmentName, UnitTypes (City_<town>)',
    to: `older saves “${it.title}”: the values of the same name copied, ${rows.length} rows (the phases played and kept, each phase’s aim, objective, result and cities, the cities held, ${printed.length} stories printed, ${routinesRun} guards of stories 3.1 had printed), ${names.length} names of the war board`, route: 'automatic' });
}
// News and reports that 3.1 made but never printed (built in code that never runs, as Phase III's embassy reports after
// `if (x.Final) return;`): an item no change publishes or shows is left out.
{
  const opened = openedKeys(mod);
  const dead = mod.items.filter(i => (i.type === 'news' && i.publish === 'change' || i.type === 'report' && i.show === 'change') && !opened.has(i.key));
  if (dead.length) {
    mod.items = mod.items.filter(i => !dead.includes(i));
    report.notConverted.push({ what: `${dead.length} ${dead.length === 1 ? 'story' : 'stories'} 3.1 wrote but never printed: ${dead.map(i => `“${i.title}”`).join(', ')}`, where: 'NewsWire.OperationReports (NewsWire.cs:1754) and others', why: 'the code that prints them never runs (Phase III is always the operation’s last, and the war-end coverage speaks instead); the port leaves them out' });
  }
}
// ---------------------------------------------------------------- stable ids, compile check, output
stableIds(mod);
stage('late and vanilla');
const out = compile(mod, ix, dx, war);
stage('compiled');
report.compile.errors = out.errors;
report.compile.warnings = out.problems.filter(p => p.level !== 'error').map(p => p.text);
report.coverage = {
  source: { files: Object.keys(z.files).length, conversations: z.talks.length, nodes: z.talks.reduce((a, t) => a + t.nodes.length, 0), variables: z.variables.length, vanillaOps: z.vanilla.length, skipped: z.skips.length },
  slice: {
    conversations: mod.conversations.length, lines: count(mod.conversations, 'line'), options: count(mod.conversations, 'option'),
    actionOptions: count(mod.conversations, 'action'), items: Object.fromEntries([...new Set(mod.items.map(i => i.type))].map(t => [t, mod.items.filter(i => i.type === t).length])),
    variables: mod.variables.length, dataFiles: Object.keys(out.files).length, kitFiles: Object.keys(out.kit ?? {}).length,
  },
  vanilla: vanillaStats,
  skippedBySource: [...groupBy(z.skips.map(s => s.what.replace(/\(.*$/, '').trim()))].sort((a, b) => b[1] - a[1]),
};
writeFileSync(join(OUT, 'project.modkit.json'), JSON.stringify(mod, null, 1));
writeFileSync(join(OUT, 'report.json'), JSON.stringify(report, null, 1));
writeFileSync(join(OUT, 'report.md'), markdown());
console.log(`wrote ${join(OUT, 'project.modkit.json')}: ${mod.conversations.length} conversations, ${mod.items.length} items, ${mod.variables.length} memory items; ` +
  `${out.errors.length} compile errors, ${report.compile.warnings.length} warnings, ${report.notConverted.length} not converted, ${report.problems.length} problems`);
for (const e of out.errors) console.log('ERROR', e);
process.exitCode = out.errors.length ? 1 : 0;

// ---------------------------------------------------------------- helpers
function count(convs: Conversation[], what: 'line' | 'option' | 'action'): number {
  let n = 0;
  const w = (bs: Block[]) => { for (const b of bs) {
    if (b.t === 'line' && what === 'line') n++;
    if (b.t === 'if') { w(b.then); w(b.else); }
    if (b.t === 'choice') for (const o of b.options) { if (what === 'option' || (what === 'action' && o.action)) n++; w(o.body); }
  } };
  convs.forEach(c => { w(c.body); (c.sections ?? []).forEach(x => w(x.body)); });
  return n;
}
function groupBy(xs: string[]) { const m = new Map<string, number>(); for (const x of xs) m.set(x, (m.get(x) ?? 0) + 1); return m; }

/** Ids from where a thing is (its conversation or item and its place in it), so a new import gives the same game ids. */
function stableIds(m: Mod) {
  const used = new Set<string>();
  const h = (p: string) => fpText(p) + fpText(p + '\u0001').slice(0, 4);
  const mk = (path: string) => { let id = 'z' + h(path), n = 1; while (used.has(id)) id = 'z' + h(path + '#' + n++); used.add(id); return id; };
  const blocks = (bs: Block[], path: string) => bs.forEach((b, i) => {
    const p = `${path}/${i}${b.t}`;
    b.id = mk(p);
    if (b.t === 'if') { blocks(b.then, p + '/then'); blocks(b.else, p + '/else'); }
    if (b.t === 'choice') b.options.forEach((o, j) => { o.id = mk(`${p}/o${j}`); blocks(o.body, `${p}/o${j}`); });
  });
  // Sections are named after the 3.1 node they start at (unique in their conversation): their ids follow the name,
  // and every "Continue at" is pointed at the new id.
  const sections = (secs: Section[], lists: Block[][], path: string) => {
    const ids = new Map<string, string>();
    for (const sec of secs) { const id = mk(`${path}/sec/${sec.name}`); ids.set(sec.id, id); sec.id = id; }
    eachBlock([...lists, ...secs.map(x => x.body)], b => { if (b.t === 'goto' && ids.has(b.to)) b.to = ids.get(b.to)!; });
    for (const sec of secs) blocks(sec.body, `${path}/sec/${sec.name}`);
  };
  for (const c of m.conversations) { blocks(c.body, c.key); sections(c.sections ?? [], [c.body], c.key); }
  for (const it of m.items) {
    it.id = mk(`item/${it.key}`);
    for (const [k, list] of Object.entries((it.variants ?? {}) as Record<string, { id: string }[]>)) list.forEach((v, j) => { v.id = mk(`${it.key}/var/${k}/${j}`); });
    for (const [k, a] of Object.entries((it.assembly ?? {}) as Record<string, { parts: { id: string; choices: { id: string }[] }[] }>))
      a.parts.forEach((p, i) => { p.id = mk(`${it.key}/part/${k}/${i}`); p.choices.forEach((c, j) => { c.id = mk(`${it.key}/part/${k}/${i}/${j}`); }); });
    if (it.type === 'convedit') it.edits.forEach((e: any, i: number) => {
      e.id = mk(`${it.key}/${i}`); e.option.id = mk(`${it.key}/${i}/opt`); blocks(e.body, `${it.key}/${i}`); blocks(e.option.body, `${it.key}/${i}/opt`);
      sections(e.sections ?? [], [e.body, e.option.body], `${it.key}/${i}`);
    });
  }
}

function markdown(): string {
  const r = report;
  const L: string[] = [];
  L.push(`# Zille War import report`, '', `Source: ${r.inputs.repo} at ${r.inputs.commit.slice(0, 10)} (version ${r.inputs.version}). Game index ${r.inputs.gameIndex}, dialogue index ${r.inputs.dialogueIndex}, war index ${r.inputs.warIndex}.`, '');
  L.push('## Coverage', '', '```', JSON.stringify(r.coverage, null, 1), '```', '');
  if (r.refs) L.push('## References to the game (3.1 to 4.0)', '', '```', JSON.stringify(r.refs, null, 1), '```', '');
  L.push('## Converted', '', ...r.converted.map(c => `- **${c.what}**: ${c.from} → ${c.to} (${c.route})`), '');
  L.push('## Mapped by hand', '', ...r.handMapped.map(n => `- **${n.what}** (${n.where ?? ''}): ${n.why}`), '');
  L.push('## Not converted', '', ...r.notConverted.map(n => `- **${n.what}**${n.where ? ` (${n.where})` : ''}: ${n.why}`), '');
  L.push('## Problems', '', ...(r.problems.length ? r.problems.map(p => `- ${p}`) : ['None.']), '');
  L.push('## Compile check', '', `${r.compile.errors.length} errors, ${r.compile.warnings.length} warnings.`, '', ...r.compile.errors.map(e => `- ERROR ${e}`), ...r.compile.warnings.map(w => `- ${w}`), '');
  return L.join('\n');
}
