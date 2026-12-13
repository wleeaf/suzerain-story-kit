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
// Stage 1 imports the first slice: the Turn 4 road to war (the decision after Konstantium and the balcony speech), the
// AN replies they read, the Zille war map, and Phase I of Operation Northern Crown with its result reports.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { load31 } from './zille31.ts';
import { structure } from './structure.ts';
import { luaScript } from './lua.ts';
import { phaseOneBoard, TIERS, UNITS } from './board.ts';
import { findScenes } from './scenes.ts';
import { measure, summary, type Db31 } from './refs.ts';
import { phaseOneDispatches } from './reports.ts';
import { votesFromExpressions, votesFromSource, makeVariables, type Votes } from './vars.ts';
import { TypeRef } from './interp.ts';
import { type Block, type Conversation, type Mod, type Section, eachBlock, newMod } from '../../editor/src/lib/model.ts';
import { newItem, typeById } from '../../editor/src/lib/types/index.ts';
import { unitVars } from '../../editor/src/lib/types/unittype.ts';
import { newEdit } from '../../editor/src/lib/types/convedit.ts';
import { newPhase } from '../../editor/src/lib/types/warop.ts';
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
  id: 'zille-war', name: 'The Zille War', version: `${report.inputs.version || '1.5.0'}-kit`, idSeed: '5A11',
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

interface Slice { conv: string; key: string; placement: Conversation['placement']; condition: string; onEnd?: string; source: string }
const SLICE: Slice[] = [
  { conv: 'ZilleWar/Early/RoadToWar', key: 'ZilleWar_RoadToWar', placement: { mode: 'after', fragment: 'Turn04_FPnT_ANSouthMerkopa' },
    condition: `!${K('AnDeclaration', 'VarDeclared')}`, source: 'DeclarationSpeech.OnStep (DeclarationSpeech.cs:126-160): Turn 4, after the AN, before the winery, when war was not declared at the AN' },
  { conv: 'ZilleWar/Early/BalconyDeclaration', key: 'ZilleWar_BalconyDeclaration', placement: { mode: 'after', fragment: 'ZilleWar_RoadToWar' },
    condition: `${K('DeclarationSpeech', 'VarRoad')} == "war"`, onEnd: `EnableToken("${K('ZilleOperation', 'TokenName')}");`,
    source: 'DeclarationSpeech.OnStep (DeclarationSpeech.cs:156-163): offered once the King chose war after Konstantium' },
];
for (const s of SLICE) {
  const t = talk(s.conv), sc = sceneOf(s.conv);
  if (!t || !sc) { report.problems.push(`${s.conv}: not found in the 3.1 source`); continue; }
  const start = t.nodes.find(n => n.hooks.some(h => h.at.sel === 'start' && h.at.conv === s.conv)) ?? t.nodes[0];
  const r = structure(t.nodes, start.name, rename);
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
let refs: ReturnType<typeof measure> | null = null;
if (db31) {
  refs = measure(z, db31, dx, ix as any);
  report.refs = summary(refs);
  const an = 'Rizia/Turn 4/FPnT_ANSouthMerkopa';
  const ops = z.vanilla.filter(v => v.op === 'AppendScript' && v.args[0] === an && v.file === 'AnDiagnostics.cs');
  const conv40 = dx.conversations.find((c: any) => c.dialogue === an) ?? dx.conversations.find((c: any) => c.name === 'Turn04_FPnT_ANSouthMerkopa');
  const nodes = new Map<string, any>();
  for (const d of dx.dialogues) for (const n of d.nodes) nodes.set(n.id, n);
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

// ---------------------------------------------------------------- reports
const mainLine = board.supplyLines.find(l => l.at(-1) === board.target) ?? board.supplyLines[0] ?? [];
const disp = phaseOneDispatches(z, mainLine);
report.problems.push(...disp.problems);
const reportItem = (title: string, text: string) => {
  const it = Object.assign(newItem(mod, typeById('report')!, title), { text, kind: 'Default', token: K('ZilleOperation', 'TokenName'), show: 'change' });
  mod.items.push(it);
  return it;
};
const opTitle: string = K('ZilleCampaign', 'OperationTitle');
const phase1: string = S('ZilleCampaign', 'PhaseTitle', 1);
const won = disp.dispatches.find(d => d.outcome === 'won'), lost = disp.dispatches.find(d => d.outcome === 'lost');
const winReport = reportItem(`${phase1}: After-Action Report`, won?.text ?? '');
winReport.key = 'ZilleWar_Report_Phase1_Won'; winReport.autoKey = false;
const loseReport = reportItem(`${phase1}: After-Action Report `.trim() + ' (Zille Holds)', lost?.text ?? '');
loseReport.key = 'ZilleWar_Report_Phase1_Lost'; loseReport.autoKey = false;
for (const d of disp.dispatches) report.converted.push({ what: `after-action dispatch, ${d.outcome}`, from: 'AfterAction.FullReport (AfterAction.cs:198-259), run on a set outcome', to: `report ${d.outcome === 'won' ? winReport.key : loseReport.key} (${d.assumed})`, route: 'automatic' });
report.notConverted.push({ what: 'the dispatch as it changes with the phase played', where: 'AfterAction.cs', why: 'the 3.1 dispatch is written at the phase’s end from the map, the losses, the War Council’s orders and earlier phases (about 150 sentence templates); a kit report holds one text, so two outcomes are kept (gap F10)' });

// ---------------------------------------------------------------- the operation, Phase I
const op = newItem(mod, typeById('warop')!, opTitle);
op.key = 'ZilleWar_Op_NorthernCrown'; op.autoKey = false;
const declared = K('AnDeclaration', 'VarDeclared');
op.phases = [{ ...newPhase(), title: phase1, subtitle: `Objective: ${aim}`, placement: { mode: 'after', fragment: 'ZilleWar_BalconyDeclaration' }, token: K('ZilleOperation', 'TokenName'), condition: declared }];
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
const captured = (town: string) => unitVars(mod, cityItems.get(town)).captured.name;
op.resultRule = aimTowns.map(t => `${captured(t)} == true`).join(' && ');
op.winReport = winReport.key; op.loseReport = loseReport.key;
op.endsEarly = rewrite(`(${board.cities.filter(c => c.side === 'Enemy').map(c => `${S('ZilleOperation', 'CapturedVar', c.town)} == true`).join(' && ')}) || RiziaDLC.Army_Unit_GrandTotal_Deployed + RiziaDLC.Army_Unit_GrandTotal_Total <= 0`);
op.resultVar = S('ZilleCampaign', 'ResultVar', 0);
op.enemyDead = K('ZilleCampaign', 'VarEnemyDeadTotal');
op.playerDead = K('ZilleCampaign', 'VarPlayerDeadTotal');
mod.items.push(op);
report.converted.push({ what: `${phase1}: ${b.layouts.length} garrison layouts by the strength meter (${TIERS.map(t => t.tier).join(', ')}), ${Object.keys(b.setup).length} tile setups, ${b.supplyLines.length} supply lines, ${b.cities.length} cities`, from: 'ZilleOperation.BuildNext / BuildWarOperation (ZilleOperation.cs:56-330), Plan, Garrison, run in the interpreter', to: `war operation ${op.key}`, route: 'automatic' });
report.handMapped.push({ what: `when ${phase1} is offered`, where: 'WarCouncil.cs:540-560, ZilleOperation.cs:79', why: `the 3.1 mod built the phase when its turn came (phase = turn - 3) and the War Council had met; the port places it after the balcony speech, shown when ${declared}` });
for (const n of [
  { what: 'the War Council’s orders on the board (approach, navy, bombardment)', where: 'WarCouncil.cs, ZilleOperation.cs:200-245', why: 'the slice has no War Council yet; the board is the one for no orders (a direct assault), as 3.1 built it before the first council' },
  { what: 'city capture and loss events', where: 'CityEvents.cs, ZilleOperation.cs:361-387', why: 'a later slice (F11)' },
  { what: 'Phases II and III and the strength meter’s levers', where: 'ZilleCampaign.cs, SupplyWar.cs', why: 'later slices; Phase I reads the meter only to pick its garrison' },
]) report.notConverted.push(n);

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
const starts = new Map<string, string>([[K('ZilleCampaign', 'VarStrength'), String(K('ZilleCampaign', 'DefaultStrength'))]]);
ours.add(K('ZilleCampaign', 'VarStrength'));
const registered = new Set(z.variables);
const { vars, untyped } = makeVariables([...ours], votes, starts, n => registered.has(n) ? 'Zille War (3.1): registered by the mod.' : 'Zille War (3.1).');
mod.variables = vars;
for (const n of untyped) report.notConverted.push({ what: `the type of ${n}`, why: 'never compared, set or read with a type in 3.1; kept as yes/no' });
for (const n of ours) if (!registered.has(n)) report.problems.push(`${n} is used but the 3.1 mod never registered it`);
report.converted.push({ what: `${vars.length} memory items (of ${registered.size} the 3.1 mod registered)`, from: 'Variables.Register, types from use', to: 'memory items', route: 'automatic' });

// ---------------------------------------------------------------- stable ids, compile check, output
stableIds(mod);
const out = compile(mod, ix, dx, war);
report.compile.errors = out.errors;
report.compile.warnings = out.problems.filter(p => p.level !== 'error').map(p => p.text);
report.coverage = {
  source: { files: Object.keys(z.files).length, conversations: z.talks.length, nodes: z.talks.reduce((a, t) => a + t.nodes.length, 0), variables: z.variables.length, vanillaOps: z.vanilla.length, skipped: z.skips.length },
  slice: {
    conversations: mod.conversations.length, lines: count(mod.conversations, 'line'), options: count(mod.conversations, 'option'),
    actionOptions: count(mod.conversations, 'action'), items: Object.fromEntries([...new Set(mod.items.map(i => i.type))].map(t => [t, mod.items.filter(i => i.type === t).length])),
    variables: mod.variables.length, dataFiles: Object.keys(out.files).length, kitFiles: Object.keys(out.kit ?? {}).length,
  },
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
