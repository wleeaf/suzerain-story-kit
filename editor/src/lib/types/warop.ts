// A war operation on the game's Pales war map (Rizia only): its phases in the story, the board (tiles, owners, forts,
// units, supply lines) and the events during the fight, how it is won, and its reports. Compiles to the game's
// OperationData, one WarFragmentData per phase and a result ConditionalInstructionData, plus a kit item
// (kit/WarOperation.json) that the runtime builds the board from.
import { keyBody, modMigrators, modSet, uid, type Item, type Mod } from '../model.ts';
import { flagName, ofStory, sources, type ContentType, type Ctx, type Source } from './schema.ts';
import { MAP_PREFIX, boardWar, type MapTile } from './warmap.ts';
import { ACTIONS, WAR_PACK, boardCities, boardLayouts, boardProblems, boardTiles, boardToKit, compareTiles, effectiveTile, getWar, knowsGame, newBoard, tileOf, unitLabel, type Board, type WarIndex } from '../warindex.ts';
import { withModUnits } from './unittype.ts';
import { LOOP_SUFFIX, audioKey, audioOptions } from '../audio.ts';

/** A war's map music: the mod's own tracks (for the loop, a track's loop part when it has one), then the game's war
 *  tracks as the war index has them ("Music/R_Traitor.ogg"). */
const warMusic = (part: 'intro' | 'loop'): Source => (_ix, mod) => {
  const names = new Set((mod.audio ?? []).map(a => a.name));
  const game = getWar()?.settings ?? {};
  const theirs = [game.musicIntro, game.musicLoop].filter((x): x is string => typeof x === 'string' && !!x);
  return [
    ...audioOptions(mod, 'music', n => audioKey(mod, part === 'loop' && names.has(n + LOOP_SUFFIX) ? n + LOOP_SUFFIX : n)),
    ...theirs.map(t => ({ value: t, label: t.replace(/^Music\//, '').replace(/\.ogg$/, ''), detail: 'The game’s war music' })),
  ];
};

export const SIDES: [string, string][] = [['Player', 'the player'], ['Enemy', 'the enemy']];
export const EVENT_KINDS: [string, string][] = [['turn', 'At a turn of a phase'], ['capture', 'When a tile changes hands'],
  ['battle', 'When a battle starts on a tile'], ['unitAction', 'When a unit acts on a tile'], ['land', 'Units land (at a turn, or once a rule holds)']];
const ACTION_LABELS: Record<string, string> = {
  Move: 'moves', Fortify: 'fortifies', Swap: 'swaps places', SupportLandBattleAttackerFromSea: 'supports an attack from the sea',
  SupportLandBattleDefenderFromSea: 'supports a defence from the sea', SupportAttacker: 'supports an attack', SupportDefender: 'supports a defence',
  Overrun: 'overruns', StartBattle: 'starts a battle', Retreat: 'retreats',
};

/** The memory items every war operation keeps (war facts), by what they mean. */
export function warFacts(mod: { id: string }, it: { key: string; title: string }) {
  const set = modSet(mod), body = keyBody(mod, it.key), t = it.title || 'the operation';
  const f = (k: string) => flagName(set, 'War', `${body}_${k}`);
  return {
    won: { name: f('Won'), type: 'Boolean' as const, label: `${t}: won`, description: `Made by the editor: “${t}” was won (set when it ends).` },
    over: { name: f('Over'), type: 'Boolean' as const, label: `${t}: over`, description: `Made by the editor: “${t}” has ended, won or lost.` },
    phases: { name: f('PhasesPlayed'), type: 'Integer' as const, label: `${t}: phases played`, description: `Made by the editor: how many phases of “${t}” have been played.` },
    cities: { name: f('CitiesTaken'), type: 'Integer' as const, label: `${t}: cities held after the last phase`, description: `Made by the editor: the game’s count of the war map’s cities Rizia held (its own border cities included) when the last phase of “${t}” ended.` },
    enemyLosses: { name: f('EnemyLosses'), type: 'Integer' as const, label: `${t}: enemy losses`, description: `Made by the editor: enemy units lost in “${t}” (the game counts them).` },
    playerLosses: { name: f('PlayerLosses'), type: 'Integer' as const, label: `${t}: our losses`, description: `Made by the editor: our units lost in “${t}” (the game counts them).` },
    tilesHeld: { name: f('TilesHeld'), type: 'Integer' as const, label: `${t}: land tiles we hold`, description: `Made by the editor: how many land tiles of “${t}” the player holds, kept up to date while it is fought (and as the last phase left them).` },
    tilesTaken: { name: f('PhaseTilesTaken'), type: 'Integer' as const, label: `${t}: land tiles we took this phase`, description: `Made by the editor: how many land tiles the player holds that it did not hold when this phase of “${t}” began, kept up to date while it is fought (and as the last phase ended).` },
    tilesLost: { name: f('PhaseTilesLost'), type: 'Integer' as const, label: `${t}: land tiles we lost this phase`, description: `Made by the editor: how many land tiles the player held when this phase of “${t}” began and holds no more, kept up to date while it is fought (and as the last phase ended).` },
    phaseOurLosses: { name: f('PhaseOurLosses'), type: 'Integer' as const, label: `${t}: our losses this phase`, description: `Made by the editor: our units lost since this phase of “${t}” began (as the last phase ended, once it has).` },
    phaseEnemyLosses: { name: f('PhaseEnemyLosses'), type: 'Integer' as const, label: `${t}: enemy losses this phase`, description: `Made by the editor: enemy units lost since this phase of “${t}” began (as the last phase ended, once it has).` },
    settled: { name: f('PhaseSettled'), type: 'Boolean' as const, label: `${t}: the last phase was settled without the map`, description: `Made by the editor: yes when the last phase of “${t}” was settled without the war map, no when it was fought on it.` },
    settleRatio: { name: f('SettleRatio'), type: 'Integer' as const, label: `${t}: strength ratio of the last settled phase (×100)`, description: `Made by the editor: our strength against the enemy's (×100, so 120 is 1.2) when the last phase of “${t}” was settled without the map.` },
    settleOutcome: { name: f('SettleOutcome'), type: 'String' as const, label: `${t}: outcome of the last settled phase`, description: `Made by the editor: the name of the outcome of the last phase of “${t}” settled without the map.` },
    heldTiles: { name: f('HeldTiles'), type: 'String' as const, label: `${t}: the land tiles we hold`, description: `Made by the editor: the land tiles of “${t}” the player holds, as a list (“3,17,42”), kept up to date while it is fought or settled and kept as the last phase left them. A map paint can follow it.` },
    phaseStart: { name: f('PhaseStart'), type: 'String' as const, label: `${t}: where this phase began`, description: `Made by the editor: kept by the game for the phase facts (the tiles held and the losses when the phase of “${t}” began).` },
  };
}
/** The yes/no memory item that says a landing of an operation has happened (one per "land" event, by its number
 *  among them), so it lands once even when a save is loaded. */
export const landedFlag = (mod: { id: string }, it: { key: string }, n: number) => flagName(modSet(mod), 'War', `${keyBody(mod, it.key)}_Landed${n}`);
/** The land tiles the player holds when the operation opens (the starting value of its "tiles we hold"). */
function heldAtStart(it: Item, mod: Mod, war?: WarIndex | null): number {
  const b = it.board as Board | undefined;
  const w = b ? boardWar(war ?? getWar(), mod, b.template) : null;
  if (!w || !b) return 0;
  return boardTiles(w, b).filter(n => { const t = effectiveTile(w, b, n); return t.type === 'Land' && t.owner === 'Player'; }).length;
}
/** The memory item that keeps a memory item as phase n of an operation left it. */
export const keptName = (item: string, n: number) => `${item}_P${n}`;
/** The start of the yes/no memory items that say phase n of an operation was played and its items kept (+ n). */
export const keptFlagBase = (mod: { id: string }, it: { key: string }) => flagName(modSet(mod), 'War', `${keyBody(mod, it.key)}_Kept`);
/** What an operation keeps for each phase (lib/textvariants.ts reads it for the parts told for each phase): its number
 *  of phases, the items kept, its "phases played" war fact and the start of its kept flags; null when it isn't one. */
export function phaseRecord(mod: Mod, op: string): { phases: number; kept: string[]; played: string; keptFlag: string } | null {
  const it = mod.items.find(i => i.type === 'warop' && i.key === op);
  if (!it) return null;
  const kept = [...new Set(((it.keeps ?? []) as { item: string }[]).map(k => String(k?.item ?? '').trim()).filter(Boolean))];
  return { phases: (it.phases ?? []).length, kept, played: warFacts(mod, it).phases.name, keptFlag: keptFlagBase(mod, it) };
}
/** Whether a text of the mod is told for each phase of this operation (it then needs the kept flags). */
const toldOverPhases = (mod: Mod, op: string) => mod.items.some(i => Object.values((i.assembly ?? {}) as Record<string, any>)
  .some(a => (a?.parts ?? []).some((p: any) => p?.each?.op === op)));
/** The type of a memory item of the mod (its story memory, or a war fact of an operation), for the kept copies. */
function memTypeOf(mod: Mod, name: string): 'Boolean' | 'Integer' | 'String' | 'Float' | null {
  const v = mod.variables.find(x => x.name === name);
  if (v) return v.type as any;
  for (const i of mod.items) if (i.type === 'warop') { const f = Object.values(warFacts(mod, i)).find(x => x.name === name); if (f) return f.type; }
  return null;
}
export const newKeep = () => ({ item: '' });
const landEvents = (it: Item) => ((it.events ?? []) as any[]).filter(e => e.on === 'land');
/** The game's own war values the facts read. */
export const CAPTURED_CITIES = 'RiziaDLC.War_CapturedCityCount';

export const phaseKey = (it: { key: string }, i: number) => `${it.key}_Phase${i + 1}`;
export const objectiveKey = (it: { key: string }, i: number) => `${it.key}_Objective${i + 1}`;
export const newPhase = () => ({ title: '', subtitle: '', placement: null, token: '', condition: '', onEnd: '' });
export const newEvent = () => ({ on: 'turn', phase: 1, turn: 1, tile: '', to: 'Player', tileSide: 'Enemy', attacker: 'Player', side: 'Player', action: 'Move', fragment: '', instruction: '', once: true, when: '',
  units: [] as { unit: string; when: string }[], near: [] as { tile: string }[], quiet: true });
export const newLandUnit = () => ({ unit: '', when: '' });
export const newNearTile = () => ({ tile: '' });
export const newObjective = () => ({ objective: '', start: true });
export const GROUNDS: [string, string][] = [['all', 'takes every aim, the road to it and the ground around'], ['nearest', 'takes the nearest aim, the road to it and the ground around'],
  ['halfway', 'gets half way to the nearest aim'], ['none', 'nothing changes hands'], ['fallback', 'the front facing the aim falls back']];
export const newForce = () => ({ unit: '', weight: 1, when: '' });
export const newTarget = () => ({ tile: '', when: '' });
export const newOutcome = () => ({ name: '', atLeast: 1, when: '', ground: 'none', rings: 1, loseCity: false, lossShare: 3, atLeastOne: true, enemyShare: 15, instruction: '' });

const ROMAN = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X'];
export const roman = (n: number) => ROMAN[n - 1] ?? String(n);

/** The board in kit form; on a mod war map, the map's name goes in "map" (the runtime uses the map as the template). */
function kitBoard(w: Parameters<typeof boardToKit>[0], b: Board) {
  const k = boardToKit(w, b);
  if (!b.template.startsWith(MAP_PREFIX)) return k;
  const { template: _t, ...rest } = k;
  return { map: b.template.slice(MAP_PREFIX.length), ...rest };
}
export const tiles: Source = (_ix, mod) => {
  const w = getWar();
  const own = (mod?.items ?? []).filter(i => i.type === 'warmap').flatMap(m => ((m.tiles ?? []) as MapTile[]).map(t => ({ value: t.name, label: `Tile ${t.name}`,
    detail: `${m.title || m.key} · ${t.type === 'Sea' ? 'Sea' : t.ground === 'Mountain' ? 'Mountains' : 'Land'}` })));
  if (!w) return own;
  return [...own, ...w.map.tiles.map(t => t.name).sort(compareTiles).map(n => { const t = tileOf(w, n); return { value: n, label: `Tile ${n}`, detail: t ? `${t.type === 'Sea' ? 'Sea' : t.ground === 'Mountain' ? 'Mountains' : 'Land'}${t.defence && t.defence !== 'None' ? ' · ' + t.defence.replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase() : ''}` : '' }; })];
};
/** Unit types that can land: the game's land and naval units and the mod's own (not cities or aircraft). */
const landUnits: Source = (_ix, mod) => {
  const w = withModUnits(getWar(), mod);
  return (w?.unitTypes ?? []).filter(u => u.class === 'LandUnit' || u.class === 'NavalUnit')
    .map(u => ({ value: u.name, label: unitLabel(w, u.name), detail: `${u.class === 'NavalUnit' ? 'Naval unit' : 'Land unit'}${(u as any).mine ? ' · yours' : ''}` }));
};
/** The player's army: unit types the game (or the mod) counts in a memory item, which a settled phase reads and books. */
const armyUnitsOf = (mod: Mod, war?: WarIndex | null) => {
  const w = withModUnits(war ?? getWar(), mod);
  return (w?.unitTypes ?? []).filter(u => (u as any).totalVariable && u.class !== 'City')
    .map(u => ({ value: u.name, label: unitLabel(w, u.name), detail: `${u.class === 'NavalUnit' ? 'Naval unit' : u.class === 'AirUnit' ? 'Air unit' : 'Land unit'} · counted in ${(u as any).totalVariable}` }));
};
const armyUnits: Source = (_ix, mod) => armyUnitsOf(mod);
/** Scenes a war event can open: the mod's decisions and conversations, and the game's war decisions. */
const scenes: Source = (ix, mod) => [
  ...mod.items.filter(i => i.type === 'decision').map(i => ({ value: i.key, label: i.title || i.key, detail: 'Your decision' })),
  ...mod.conversations.map(c => ({ value: c.key, label: c.title || c.key, detail: 'Your conversation' })),
  ...mod.conversations.flatMap(c => c.repeats ?? []).map(r => ({ value: r.key, label: r.title || r.key, detail: 'Your conversation (another time)' })),
  ...ofStory(ix, 'DecisionData', mod.pack).filter(d => /^OP\d|War/i.test(d.name)).map(d => ({ value: d.name, label: d.title ?? d.name, detail: 'Game decision' })),
];
/** The mod's war objectives (lib/types/objective.ts). */
const objectiveItems: Source = (_ix, mod) => mod.items.filter(i => i.type === 'objective')
  .map(i => ({ value: i.key, label: i.title || i.key, detail: i.tile ? `Your objective · tile ${i.tile}` : 'Your objective' }));
const reports: Source = (ix, mod) => [
  ...mod.items.filter(i => i.type === 'report').map(i => ({ value: i.key, label: i.title || i.key, detail: 'Your report' })),
  ...ofStory(ix, 'ReportData', mod.pack).map(r => ({ value: r.name, label: r.title ?? r.name, detail: 'Game report' })),
];

const num = (key: string, label: string, hint: string, max = 999) => ({ key, kind: 'number' as const, label, hint, min: 0, max, blank: true, placeholder: 'The game’s' });

export const warop: ContentType = {
  id: 'warop', label: 'war operation', plural: 'War operations', icon: 'W', formNo: '7W', formName: 'Operation order',
  help: 'A war operation is fought on the war table of the Rizia story (the game’s Pales map, or a war map of your mod), so it belongs to Rizia only. It has phases that come up in the story like decisions do; each phase opens the war map with the board you set up here.',
  title: { label: 'Name of the operation', hint: 'Shown on the war map and in the reports, e.g. “Operation: Iron Gate”.', placeholder: 'e.g. Operation: Iron Gate', fresh: 'New operation' },
  keyWord: 'Operation',
  parts: [
    { title: 'Phases', fields: [
      { key: 'phases', kind: 'list', label: 'Phases', hint: 'Each phase opens the war map once, for a few war turns. They are played in this order; the board carries over between them.', addLabel: '+ Add a phase', itemLabel: 'Phase', make: newPhase, min: 1,
        fields: [
          { key: 'title', kind: 'text', label: 'Title', hint: 'Shown on the map place, e.g. “Iron Gate – Phase I”.', placeholder: 'e.g. Operation: Iron Gate – Phase I' },
          { key: 'subtitle', kind: 'text', label: 'Subtitle', hint: 'One line under the title.', placeholder: 'e.g. The march on Arces' },
          { key: 'placement', kind: 'placement', label: 'When and where', hint: 'When this phase comes up, and the place on the map it opens from.', word: 'phase',
            openedBy: 'Or leave it unplaced and open it from a change elsewhere.' },
          { key: 'onEnd', kind: 'changes', label: 'When it ends', hint: 'Changes made when the player ends this phase (publish its report, say).', empty: 'Nothing else changes' },
        ] },
    ] },
    { title: 'What each phase keeps', fields: [
      { key: 'keeps', kind: 'list', label: 'Kept for each phase', hint: 'Memory items copied as each phase left them, when it ends (after your facts are checked): Item_P1 for the first phase, Item_P2 for the second, and so on. A text can then tell every phase later, in a part “told for each phase” (a history), or name an earlier phase’s copy in any rule.', addLabel: '+ Keep a memory item', itemLabel: 'Kept', make: newKeep,
        fields: [
          { key: 'item', kind: 'memory', varType: () => undefined, label: 'Memory item', hint: 'A yes/no, number or text of your story memory (a fact about the phase, say “won” or “cities taken”).',
            make: mod => ({ name: `${modSet(mod)}.PhaseNote`, description: 'A fact about the phase just fought, kept for each phase.' }) },
        ] },
    ] },
    { title: 'The board', fields: [
      { key: 'board', kind: 'warboard', label: 'The board', hint: 'The map it is fought on (the Pales map or a war map of your mod), which tiles take part, who holds them, the forts, the enemy’s units and the supply lines.' },
    ] },
    { title: 'Events during the war', fields: [
      { key: 'events', kind: 'list', label: 'Events', hint: 'Things that happen on the war map: a scene at a turn, when a tile changes hands or a battle starts, or a change when a unit acts.', addLabel: '+ Add an event', itemLabel: 'Event', make: newEvent,
        fields: [
          { key: 'on', kind: 'select', options: EVENT_KINDS, label: 'It happens', hint: 'What sets it off.' },
          { key: 'phase', kind: 'number', min: 1, max: 20, label: 'In phase', hint: 'The phase number (1 is the first).', show: e => e.on === 'turn' || e.on === 'land' },
          { key: 'turn', kind: 'number', min: 1, max: 50, label: 'At war turn', hint: 'The turn of that phase (1 is the first; turn 1 is when the phase opens).', show: e => e.on === 'turn' || e.on === 'land' },
          { key: 'tile', kind: 'pick', source: tiles, label: 'On tile', hint: 'A tile that takes part in the operation.', placeholder: 'Pick a tile, e.g. 12', show: e => e.on !== 'turn' && e.on !== 'land' },
          { key: 'to', kind: 'select', options: SIDES, label: 'Taken by', hint: 'Who takes the tile.', show: e => e.on === 'capture' },
          { key: 'attacker', kind: 'select', options: SIDES, label: 'Attacked by', hint: 'Who attacks.', show: e => e.on === 'battle' },
          { key: 'tileSide', kind: 'select', options: SIDES, label: 'Held by', hint: 'Who holds the tile when the battle starts.', show: e => e.on === 'battle' },
          { key: 'side', kind: 'select', options: SIDES, label: 'A unit of', hint: 'Whose unit acts.', show: e => e.on === 'unitAction' },
          { key: 'side', kind: 'select', options: SIDES, label: 'Units of', hint: 'Whose units land. They land on free tiles that side holds.', show: e => e.on === 'land' },
          { key: 'units', kind: 'list', label: 'Units', hint: 'The units that land, one row each. A row with a rule lands only while it holds (a tank only while the enemy is strong, say).', addLabel: '+ Add a unit', itemLabel: 'Unit', make: newLandUnit, show: e => e.on === 'land',
            fields: [
              { key: 'unit', kind: 'pick', source: landUnits, label: 'Unit', hint: 'A land unit lands on land, a ship at sea.', placeholder: 'Pick a unit type' },
              { key: 'when', kind: 'rule', label: 'Only if', hint: 'Checked when they land.', empty: 'Always' },
            ] },
          { key: 'near', kind: 'list', label: 'Near', hint: 'Where they land, in order: next to the first of these tiles that their side still holds (a port, say). Each unit takes the nearest free tile.', addLabel: '+ Add a tile', itemLabel: 'Tile', make: newNearTile, show: e => e.on === 'land',
            fields: [
              { key: 'tile', kind: 'pick', source: tiles, label: 'Tile', hint: 'A tile that takes part in the operation.', placeholder: 'Pick a tile, e.g. 2' },
            ] },
          { key: 'quiet', kind: 'yesno', label: 'Out of reach', hint: 'Yes: only on tiles with no tile of the other side next to them, as troops come ashore behind the lines.', show: e => e.on === 'land' },
          { key: 'action', kind: 'select', options: ACTIONS.map(a => [a, ACTION_LABELS[a] ?? a] as [string, string]), label: 'Does', hint: 'What the unit does there.', show: e => e.on === 'unitAction' },
          { key: 'fragment', kind: 'pick', source: scenes, label: 'Opens', hint: 'A decision or conversation shown over the war map (its own rule must hold too).', placeholder: 'Pick a decision or conversation', show: e => e.on !== 'unitAction' && e.on !== 'land' },
          { key: 'instruction', kind: 'changes', label: 'Changes', hint: 'What changes when it happens (a tile changing hands may open a scene, make changes, or both).', empty: 'Nothing changes', show: e => e.on === 'unitAction' || e.on === 'capture' || e.on === 'land' },
          { key: 'once', kind: 'yesno', label: 'Only once', hint: 'Yes: it happens the first time only.', show: e => e.on !== 'land' },
          { key: 'when', kind: 'rule', label: 'Only if', hint: 'Checked when the phase opens.', empty: 'Always', show: e => e.on !== 'land' },
          { key: 'when', kind: 'rule', label: 'Once this holds', hint: 'Checked at the start of every war turn from that turn on: they land, once, the first time it holds.', empty: 'At that turn', show: e => e.on === 'land' },
        ] },
    ] },
    { title: 'Settled without the war map', fields: [
      { key: 'settleWhen', kind: 'rule', label: 'Settled without the map while', hint: 'While this holds, a phase the player opens is settled at once: no war map, the outcome is worked out from the strength of both sides, and the phase ends as it would on the map (its ending changes, war facts and reports follow). Empty: every phase is fought on the map.', empty: 'Never: always on the map' },
      { key: 'settleForces', kind: 'list', label: 'Our strength: units counted', hint: 'Each kind of the player’s units counted, with its weight (a tank 1.5, militia 0.5). Units in reserve and on the board both count. These are also the units that take losses.', addLabel: '+ Add a kind of unit', itemLabel: 'Units', make: newForce, show: it => !!String(it.settleWhen ?? '').trim(),
        fields: [
          { key: 'unit', kind: 'pick', source: armyUnits, label: 'Unit', hint: 'A unit type of the player’s army.', placeholder: 'Pick a unit type' },
          { key: 'weight', kind: 'number', min: 0, max: 100, step: 0.05, label: 'Weight', hint: 'How much one unit counts (1 is a plain infantry unit).' },
          { key: 'when', kind: 'rule', label: 'Only if', hint: 'Counted only while this holds (marines only when the aim is a port, say).', empty: 'Always' },
        ] },
      { key: 'settleBoost', kind: 'text', label: 'Our strength is multiplied by', hint: 'A number or a sum of memory items in the game’s syntax (the plan’s fit, the standing), e.g. Set.Fit * Set.Standing / 10000. Empty: 1.', placeholder: 'e.g. Set.Fit / 100', show: it => !!String(it.settleWhen ?? '').trim() },
      { key: 'settleEnemy', kind: 'text', label: 'The enemy’s strength', hint: 'A number or a sum of memory items in the game’s syntax, counted like ours (one infantry unit is 1).', placeholder: 'e.g. Set.Garrison * 105 / 100', show: it => !!String(it.settleWhen ?? '').trim() },
      { key: 'settleLuck', kind: 'number', min: 0, max: 90, label: 'Chance (%)', hint: 'The strength ratio is moved by a random amount within this many percent, the same each time the same phase is settled in the same turn. 0: no chance, the strengths alone decide.', show: it => !!String(it.settleWhen ?? '').trim() },
      { key: 'settleTargets', kind: 'list', label: 'Aims', hint: 'The tiles a settled phase aims at, each while its rule holds (the aim the council chose, say). Those the enemy still holds count.', addLabel: '+ Add an aim', itemLabel: 'Aim', make: newTarget, show: it => !!String(it.settleWhen ?? '').trim(),
        fields: [
          { key: 'tile', kind: 'pick', source: tiles, label: 'Tile', hint: 'A tile that takes part in the operation, usually a city.', placeholder: 'Pick a tile' },
          { key: 'when', kind: 'rule', label: 'While', hint: 'The tile is an aim only while this holds.', empty: 'Always' },
        ] },
      { key: 'settleOutcomes', kind: 'list', label: 'Outcomes', hint: 'Best first. The phase gets the first outcome whose ratio (our strength ÷ the enemy’s) is reached and whose rule holds; the last should take any ratio.', addLabel: '+ Add an outcome', itemLabel: 'Outcome', make: newOutcome, show: it => !!String(it.settleWhen ?? '').trim(),
        fields: [
          { key: 'name', kind: 'text', label: 'Name', hint: 'A short word kept in the war fact “outcome of the last settled phase”, for texts to read (won, held, routed).', placeholder: 'e.g. won' },
          { key: 'atLeast', kind: 'number', min: 0, max: 20, step: 0.05, label: 'Ratio at least', hint: 'Our strength divided by the enemy’s, e.g. 1 for even, 1.4 for clearly stronger.' },
          { key: 'when', kind: 'rule', label: 'Only if', hint: 'This outcome is possible only while the rule holds (two cities left, say).', empty: 'Always' },
          { key: 'ground', kind: 'select', options: GROUNDS, label: 'Ground', hint: 'What changes hands. Cities change hands only as aims (or the city lost in a fall back).' },
          { key: 'rings', kind: 'number', min: 0, max: 9, label: 'Rings of ground', hint: 'For an advance: rings of tiles taken around the road. For a fall back: how many tiles deep the front falls back.' },
          { key: 'loseCity', kind: 'yesno', label: 'Loses a city', hint: 'For a fall back: the nearest city the player holds on the front is lost too.' },
          { key: 'lossShare', kind: 'number', min: 0, max: 99, label: 'Our losses: one in', hint: 'Each kind of unit counted loses one in this many (4: a quarter). 0: none. Units on ground that is lost are lost too.' },
          { key: 'atLeastOne', kind: 'yesno', label: 'At least one unit lost', hint: 'Yes: when the share comes to nothing, one unit of the biggest kind is lost anyway.' },
          { key: 'enemyShare', kind: 'number', min: 0, max: 100, label: 'Enemy losses (% of its strength)', hint: 'The enemy loses this share of its strength, in units.' },
          { key: 'instruction', kind: 'changes', label: 'Changes', hint: 'Anything else this outcome changes (a ship lost, a note for the report).', empty: 'Nothing else' },
        ] },
    ] },
    { title: 'How it ends', fields: [
      { key: 'resultRule', kind: 'rule', label: 'Won if', hint: 'Checked when the operation ends. If it is true, the operation is won.', empty: 'Pick what winning means' },
      { key: 'winReport', kind: 'pick', source: reports, label: 'Report when won', hint: 'Shown when the operation ends and is won.', placeholder: 'Pick a report' },
      { key: 'loseReport', kind: 'pick', source: reports, label: 'Report when lost', hint: 'Shown when it ends and is lost.', placeholder: 'Pick a report' },
      { key: 'startRule', kind: 'rule', label: 'Can start only if', hint: 'Checked when the first phase comes up. While it is false, the operation waits (the game asks for enough units this way).', empty: 'Always' },
      { key: 'endsEarly', kind: 'rule', label: 'Ends early if', hint: 'Checked when each phase comes up. If it is true, the operation ends there.', empty: 'Never' },
    ] },
    { title: 'Objectives', fields: [
      { key: 'objectives', kind: 'list', label: 'Objectives', hint: 'War objectives (made under War objectives) this operation starts when a phase opens. Their tiles must take part in the operation.', addLabel: '+ Add an objective', itemLabel: 'Objective', make: newObjective,
        fields: [
          { key: 'objective', kind: 'pick', source: objectiveItems, label: 'Objective', hint: 'One of your war objectives.', placeholder: 'Pick an objective' },
          { key: 'start', kind: 'yesno', label: 'Shown from the start', hint: 'Yes: started when each phase opens. No: it waits for a change to start it (“Start war objective”).' },
        ] },
    ] },
    { title: 'Result memory', advanced: true, fields: [
      { key: 'resultVar', kind: 'memory', varType: 'Boolean', label: 'Also set', hint: 'Set to yes when it is won, no when lost. Empty: only the built-in war fact “won”.',
        make: (mod, it) => ({ name: `${modSet(mod)}.${keyBody(mod, it.key)}_Won`, description: `Yes when “${it.title}” was won.` }) },
      { key: 'enemyDead', kind: 'memory', varType: 'Integer', label: 'Count enemy losses in', hint: 'Empty: the built-in war fact “enemy losses”.',
        make: (mod, it) => ({ name: `${modSet(mod)}.${keyBody(mod, it.key)}_EnemyDead`, description: `Enemy units lost in “${it.title}”.` }) },
      { key: 'playerDead', kind: 'memory', varType: 'Integer', label: 'Count our losses in', hint: 'Empty: the built-in war fact “our losses”.',
        make: (mod, it) => ({ name: `${modSet(mod)}.${keyBody(mod, it.key)}_PlayerDead`, description: `Our units lost in “${it.title}”.` }) },
    ] },
    { title: 'War settings', advanced: true, fields: [
      num('turnLimit', 'War turns per phase', 'Empty: the game’s (10).', 50),
      num('reinforcementThreshold', 'Enemy reinforcements below', 'The enemy gets reinforcements when it has fewer units than this.'),
      num('reinforcementCount', 'Reinforcements each time', 'How many units arrive.'),
      num('paratrooperChance', 'Enemy paratrooper chance (%)', 'Chance each turn.', 100),
      num('airStrikeDamage', 'Our air strike damage', 'Damage of one air strike.'),
      num('airSupportValue', 'Our air support', 'Value of air support in a battle.'),
      num('enemyAirStrikeChance', 'Enemy air strike chance (%)', 'At the start.', 100),
      num('enemyAirStrikeChanceIncrease', 'Enemy air strike chance rises by (%)', 'Each turn.', 100),
      { key: 'musicIntro', kind: 'pick', source: warMusic('intro'), label: 'Music when the map opens', hint: 'Your own music (Music and sounds) or a game track, e.g. Music/R_Traitor.ogg. Empty: the game’s.', placeholder: 'The game’s' },
      { key: 'musicLoop', kind: 'pick', source: warMusic('loop'), label: 'Music during the war', hint: 'Loops after the first. Your own music or a game track. Empty: the game’s.', placeholder: 'The game’s' },
    ] },
  ],
  defaults: () => ({
    phases: [newPhase()], board: newBoard(), events: [], resultRule: '', winReport: '', loseReport: '', startRule: '', endsEarly: '',
    objectives: [], resultVar: '', enemyDead: '', playerDead: '', keeps: [],
    turnLimit: null, reinforcementThreshold: null, reinforcementCount: null, paratrooperChance: null, airStrikeDamage: null, airSupportValue: null,
    enemyAirStrikeChance: null, enemyAirStrikeChanceIncrease: null, musicIntro: '', musicLoop: '',
    settleWhen: '', settleForces: [], settleBoost: '', settleEnemy: '', settleLuck: 0, settleTargets: [], settleOutcomes: [],
  }),
  migrate: it => {
    const b = it.board;
    if (!b || typeof b !== 'object' || Array.isArray(b)) { it.board = newBoard(); return; }
    const fresh = newBoard() as any;
    for (const k of Object.keys(fresh)) if (b[k] === undefined) b[k] = fresh[k];
    if (typeof b.setup !== 'object' || !b.setup) b.setup = {};
    if (!Array.isArray(b.variants)) b.variants = [];
    for (const p of it.phases ?? []) if (typeof p.onEnd !== 'string') p.onEnd = '';
    if (typeof it.settleWhen !== 'string') it.settleWhen = '';
    for (const k of ['settleForces', 'settleTargets', 'settleOutcomes']) if (!Array.isArray(it[k])) it[k] = [];
    for (const k of ['settleBoost', 'settleEnemy']) if (typeof it[k] !== 'string') it[k] = '';
    if (typeof it.settleLuck !== 'number') it.settleLuck = 0;
    if (!Array.isArray(it.keeps)) it.keeps = [];
    for (const e of it.events ?? []) {
      if (!Array.isArray(e.units)) e.units = [];
      if (!Array.isArray(e.near)) e.near = [];
      if (typeof e.quiet !== 'boolean') e.quiet = true;
      if (typeof e.instruction !== 'string') e.instruction = '';
    }
  },
  memory: (it, mod, war) => [
    ...Object.values(warFacts(mod, it)).map(f => ({ name: f.name, type: f.type, value: f.type === 'Boolean' ? 'False' : f.type === 'String' ? '' : f.name === warFacts(mod, it).tilesHeld.name ? String(heldAtStart(it, mod, war)) : '0', description: f.description })),
    ...landEvents(it).map((_, i) => ({ name: landedFlag(mod, it, i + 1), type: 'Boolean' as const, value: 'False', description: `Made by the editor: the ${i === 0 ? 'first' : `number ${i + 1}`} landing of “${it.title}” has happened.` })),
    ...keptMemory(it, mod),
  ],
  opens: it => [it.winReport, it.loseReport, ...(it.events ?? []).map((e: any) => e.fragment)].filter((x: any) => typeof x === 'string' && x),
  summary: it => `${it.phases.length} phase${it.phases.length === 1 ? '' : 's'}${it.phases.some((p: any) => p.placement?.fragment) ? '' : ' · not placed'}`,

  check(it, ctx) {
    if (ctx.pack !== WAR_PACK) ctx.err(`War operations are fought on the war table of the Rizia story. This mod is for ${ctx.storyName}; pick Rizia on the Overview page, or remove the operation.`);
    if (!it.phases.length) ctx.err('It has no phases, so it never comes up. Add at least one under “Phases”.');
    const places = new Set(sources.places(ctx.ix, ctx.mod).map(p => p.value));
    it.phases.forEach((p: any, i: number) => {
      const name = `Phase ${i + 1}`;
      ctx.claim(phaseKey(it, i));
      if (!p.title.trim()) ctx.err(`${name} has no title. Give it one; the player sees it on the map.`);
      if (!p.token) ctx.err(`${name} has no place on the map, so it can’t be opened. Choose one under its “On the map at”.`);
      else if (!places.has(p.token)) ctx.err(`${name} is on “${p.token}”, which isn’t a place on ${ctx.storyName}’s map. Pick another.`);
      ctx.checkExpr(`The “only available if” rule of ${name.toLowerCase()}`, p.condition, 'condition');
      if (!p.placement?.fragment && !ctx.opened.has(phaseKey(it, i)))
        ctx.warn(`${name} isn’t placed in the story, and no change opens it, so it never comes up. Choose when it happens.`);
    });
    if (!it.resultRule.trim()) ctx.warn('It has no rule for winning, so it always counts as lost. Say what winning means under “How it ends”.');
    ctx.checkExpr('The “won if” rule', it.resultRule, 'condition');
    ctx.checkExpr('The “can start only if” rule', it.startRule, 'condition');
    ctx.checkExpr('The “ends early if” rule', it.endsEarly, 'condition');
    const reportKeys = new Set(reports(ctx.ix, ctx.mod).map(r => r.value));
    for (const [k, word] of [['winReport', 'won'], ['loseReport', 'lost']] as const) {
      if (!it[k]) ctx.err(`Pick the report shown when it is ${word} (under “How it ends”).`);
      else if (!reportKeys.has(it[k])) ctx.err(`The report shown when it is ${word}, “${it[k]}”, is neither in your mod nor in ${ctx.storyName}.`);
    }

    const onMap = String(it.board?.template ?? '').startsWith(MAP_PREFIX);
    if (onMap && !ctx.mod.items.some(i => i.type === 'warmap' && MAP_PREFIX + i.key === it.board.template))
      ctx.err(`The board is on the war map “${it.board.template.slice(MAP_PREFIX.length)}”, which isn’t in your mod any more. Pick another under “The board”.`);
    // On a war map of the mod the board needs no war index; the game's unit types on it are then not checked.
    const bw = boardWar(ctx.war, ctx.mod, it.board?.template);
    const w = bw && !knowsGame(bw) ? withModUnits(bw, ctx.mod) : bw;
    if (!w) ctx.warn('The war index isn’t connected, so the board can’t be checked. Connect it on the Set up page (war-index.json, next to the game index).');
    else if (!knowsGame(w) && [...boardLayouts(w, it.board).flatMap(g => g.units), ...boardCities(w, it.board)].some(u => !w.unitTypes.some(t => t.name === u.unit)))
      ctx.warn('The war index isn’t connected, so the game’s unit types on the board can’t be checked. The rest of the board is checked, and it is written out the same. Connect it on the Set up page (war-index.json, next to the game index).');
    const inOp = w ? new Set(boardTiles(w, it.board)) : null;
    if (w) for (const p of boardProblems(w, it.board)) (p.level === 'error' ? ctx.err : ctx.warn)(p.text);
    const sceneKeys = new Set([...ctx.mod.items.filter(i => i.type === 'decision').map(i => i.key), ...ctx.mod.conversations.flatMap(c => [c.key, ...(c.repeats ?? []).map((r: any) => r.key)])]);
    const gameNames = new Set([...(ctx.ix.entities.DecisionData ?? []), ...(ctx.ix.entities.ConversationData ?? [])].map(e => e.name));
    it.events.forEach((e: any, i: number) => {
      const name = `Event ${i + 1}`;
      if (!EVENT_KINDS.some(([v]) => v === e.on)) { ctx.err(`${name} is of a kind this editor doesn’t know.`); return; }
      if (e.on === 'turn' || e.on === 'land') {
        if (!(e.phase >= 1)) ctx.err(`${name} has no phase.`);
        else if (e.phase > it.phases.length) ctx.err(`${name} happens in phase ${e.phase}, but the operation has ${it.phases.length} phase${it.phases.length === 1 ? '' : 's'}.`);
        if (!(e.turn >= 1)) ctx.err(`${name} has no war turn.`);
        else if (e.turn > (it.turnLimit || 10)) ctx.warn(`${name} happens at war turn ${e.turn}, but a phase lasts ${it.turnLimit || 10} turns.`);
      }
      if (e.on === 'land') {
        const units = (e.units ?? []) as { unit: string; when: string }[];
        if (!units.length) ctx.err(`${name} lands no units. Add the units that land.`);
        const known = w && knowsGame(w) ? new Map(withModUnits(w, ctx.mod)!.unitTypes.map(u => [u.name, u])) : null;
        units.forEach((u, j) => {
          if (!u.unit) ctx.err(`Unit ${j + 1} of ${name.toLowerCase()} has no unit type. Pick one.`);
          else if (known && !known.has(u.unit)) ctx.err(`Unit ${j + 1} of ${name.toLowerCase()} is “${u.unit}”, which is neither a unit type of the game nor one of yours.`);
          else if (known && !['LandUnit', 'NavalUnit'].includes(known.get(u.unit)!.class)) ctx.err(`Unit ${j + 1} of ${name.toLowerCase()} is a ${known.get(u.unit)!.class === 'City' ? 'city' : 'plane'}, which can’t land. Pick a land unit or a ship.`);
          ctx.checkExpr(`The rule of unit ${j + 1} of ${name.toLowerCase()}`, u.when, 'condition');
        });
        const near = ((e.near ?? []) as { tile: string }[]).map(x => x.tile).filter(Boolean);
        if (!near.length) ctx.err(`${name} says nowhere to land. Add a tile under “Near”.`);
        for (const t of near) if (inOp && !inOp.has(t)) ctx.err(`${name} lands near tile ${t}, which doesn’t take part in the operation.`);
        ctx.checkExpr(`The rule of ${name.toLowerCase()}`, e.when, 'condition');
        ctx.checkExpr(`The change of ${name.toLowerCase()}`, e.instruction, 'instruction');
        return;
      }
      if (e.on === 'turn') { /* checked above */ }
      else if (!e.tile) ctx.err(`${name} has no tile. Pick the tile it happens on.`);
      else if (inOp && !inOp.has(e.tile)) ctx.err(`${name} happens on tile ${e.tile}, which doesn’t take part in the operation.`);
      else if (w && e.on === 'capture') {
        // A side taking a tile it holds at the start is a retaking: fine when the operation also has the other side
        // taking that tile (a pair of "lost" and "taken back" events), a likely mistake otherwise.
        const owner = effectiveTile(w, it.board, e.tile, -1).owner;
        const lost = it.events.some((x: any) => x !== e && x.on === 'capture' && x.tile === e.tile && x.to && x.to !== e.to);
        if (owner === e.to && !lost) {
          const who = e.to === 'Player' ? 'the player' : 'the enemy';
          ctx.warn(`${name} happens when ${who} takes tile ${e.tile}, which ${who} already holds when the operation starts, so it can only happen after the tile has been lost. If you meant the first capture, pick a tile the other side holds.`);
        }
      }
      if (e.on === 'unitAction') {
        if (!e.instruction.trim()) ctx.err(`${name} changes nothing. Add the change it makes.`);
        ctx.checkExpr(`The change of ${name.toLowerCase()}`, e.instruction, 'instruction');
      } else if (e.on === 'capture' && !e.fragment && e.instruction?.trim()) ctx.checkExpr(`The change of ${name.toLowerCase()}`, e.instruction, 'instruction');
      else if (!e.fragment) ctx.err(`${name} opens nothing. Pick the decision or conversation it opens${e.on === 'capture' ? ', or add the changes it makes' : ''}.`);
      else {
        if (e.on === 'capture' && e.instruction?.trim()) ctx.checkExpr(`The change of ${name.toLowerCase()}`, e.instruction, 'instruction');
        if (!sceneKeys.has(e.fragment) && !gameNames.has(e.fragment)) ctx.err(`${name} opens “${e.fragment}”, which is neither in your mod nor in the game.`);
      }
      ctx.checkExpr(`The “only if” rule of ${name.toLowerCase()}`, e.when, 'condition');
    });
    checkSettle(it, ctx, inOp);
    const kept = new Set<string>();
    ((it.keeps ?? []) as { item: string }[]).forEach((k, i) => {
      const x = String(k?.item ?? '').trim(), n = `Kept item ${i + 1}`;
      if (!x) { ctx.err(`${n} names no memory item. Pick one under “What each phase keeps”, or remove the row.`); return; }
      if (kept.has(x)) ctx.warn(`${x} is kept twice for each phase.`);
      kept.add(x);
      if (!memTypeOf(ctx.mod, x)) ctx.err(ctx.ix.variables.some(v => v.name === x)
        ? `${n} is ${x}, a memory item of the game. Keep a fact of yours that copies it (Facts, “a copy of”), so each phase keeps its own.`
        : `${n} is “${x}”, which isn’t in your story memory.`);
      if (x === warFacts(ctx.mod, it).phases.name) ctx.warn(`${n} is the operation’s “phases played”, which each phase keeps anyway (it is the phase’s number).`);
    });
    it.objectives.forEach((o: any, i: number) => {
      const name = `Objective ${i + 1}`;
      const def = ctx.mod.items.find(x => x.key === o.objective);
      if (!o.objective) ctx.err(`${name} names no objective. Pick one of your war objectives.`);
      else if (!def || def.type !== 'objective') ctx.err(`${name} is “${o.objective}”, which isn’t one of your war objectives.`);
      else if (!def.tile) return;
      else if (inOp && !inOp.has(def.tile)) ctx.err(`${name}, “${def.title}”, asks for tile ${def.tile}, which doesn’t take part in the operation.`);
      else if (w) {
        const s = effectiveTile(w, it.board, def.tile, -1);
        if (s?.owner === 'Player') ctx.warn(`${name}, “${def.title}”, asks for tile ${def.tile}, which the player already holds when the operation starts, so it can’t be taken and the objective never completes. Pick an enemy tile.`);
      }
    });
  },

  compile(it, ctx) {
    const f = warFacts(ctx.mod, it);
    const result = it.resultVar || f.won.name;
    const cities = ctx.ix.variables.some(v => v.name === CAPTURED_CITIES);
    const phases = it.phases.map((_: any, i: number) => phaseKey(it, i));
    ctx.add('OperationData', ctx.entity(it.key, {
      OperationProperties: {
        Phases: phases, WinReport: it.winReport, IsFinished: false, IsTutorial: false, LoseReport: it.loseReport, OperationName: it.title,
        ResultVariable: result, TotalEnemyDeadVariable: it.enemyDead || f.enemyLosses.name, OperationStartCondition: it.startRule.trim(),
        TotalPlayerDeadVariable: it.playerDead || f.playerLosses.name, IsOperationFinishedEarly: it.endsEarly.trim(), ResultConditionalInstruction: `${it.key}_Result`,
      },
    }, `${ctx.prefix}/Operations/${ctx.mod.name}`));
    it.phases.forEach((p: any, i: number) => {
      const end = [`${f.phases.name} = ${i + 1};`, ...(cities ? [`${f.cities.name} = ${CAPTURED_CITIES};`] : []), ...(String(p.onEnd ?? '').trim() ? [String(p.onEnd).trim()] : [])].join('\n');
      ctx.add('WarFragmentData', ctx.entity(phases[i], {
        TagsProperties: { Tags: '' },
        WarFragmentProperties: { Operation: it.key, HubWarFragmentTitle: p.title.trim() || `${it.title} – Phase ${roman(i + 1)}`, HubWarFragmentSubtitle: p.subtitle },
        AssignedTokenProperties: { AssignedToken: p.token },
        StoryFragmentProperties: { IsDone: false, StoryFragmentCondition: p.condition.trim(), OnStoryFragmentEndInstruction: end, OnStoryFragmentBeginInstruction: '' },
      }, `${ctx.prefix}/War Fragments/${ctx.mod.name}`));
      if (p.placement?.fragment) ctx.place(phases[i], p.placement);
    });
    // Run by the game when the operation ends (like its own "War Op Results Triggered from Code"); every line whose
    // rule holds runs, in order.
    const both = (v: string) => result === f.won.name ? `${f.won.name} = ${v};` : `${f.won.name} = ${v};\n${result} = ${v};`;
    ctx.add('ConditionalInstructionData', ctx.entity(`${it.key}_Result`, {
      ConditionalInstructionProperties: {
        IsDone: false, Priority: 0, IsOneTime: false, CheckPerStep: false, CheckPerTurn: false, CheckOnStepNo: -1, CheckOnTurnNo: -1, CheckPerStoryFragment: false,
        ConditionalInstructions: [
          { Condition: '', Instruction: both('false') },
          ...(it.resultRule.trim() ? [{ Condition: it.resultRule.trim(), Instruction: both('true') }] : []),
          { Condition: '', Instruction: `${f.over.name} = true;` },
        ],
      },
    }, `${ctx.prefix}/Conditional Instructions/${ctx.mod.name}`));

    // What each phase keeps: once the phase has ended (its "phases played" is its number) and the mod's facts are
    // checked, its kept items are copied, and its kept flag says so. Checked after every other instruction of the mod
    // except the texts written once, which can then read them.
    const rec = phaseRecord(ctx.mod, it.key);
    if (rec && (rec.kept.length || toldOverPhases(ctx.mod, it.key))) {
      ctx.add('ConditionalInstructionData', ctx.entity(`${it.key}_Keep`, {
        ConditionalInstructionProperties: {
          IsDone: false, Priority: 0, IsOneTime: false, CheckPerStep: true, CheckPerTurn: false, CheckOnStepNo: -1, CheckOnTurnNo: -1, CheckPerStoryFragment: true,
          ConditionalInstructions: it.phases.map((_: any, i: number) => ({
            Condition: `${f.phases.name} == ${i + 1} && ${rec.keptFlag}${i + 1} == false`,
            // in Lua, so a text, number or yes/no is copied as it is (no ";": Lua needs none)
            Instruction: [...rec.kept.map(x => `Variable["${keptName(x, i + 1)}"] = Variable["${x}"]`), `Variable["${rec.keptFlag}${i + 1}"] = true`].join('\n'),
          })),
        },
      }, `${ctx.prefix}/Conditional Instructions/${ctx.mod.name}`), 'kept');
    }

    const settings: Record<string, any> = {};
    for (const k of ['turnLimit', 'reinforcementThreshold', 'reinforcementCount', 'paratrooperChance', 'airStrikeDamage', 'airSupportValue', 'enemyAirStrikeChance', 'enemyAirStrikeChanceIncrease'])
      if (typeof it[k] === 'number' && isFinite(it[k])) settings[k] = Math.round(it[k]);
    if (it.musicIntro.trim()) settings.musicIntro = it.musicIntro.trim();
    if (it.musicLoop.trim()) settings.musicLoop = it.musicLoop.trim();
    ctx.kit('WarOperation', {
      operation: it.key, tilesHeld: f.tilesHeld.name, tilesTaken: f.tilesTaken.name, tilesLost: f.tilesLost.name, phaseOurLosses: f.phaseOurLosses.name,
      phaseEnemyLosses: f.phaseEnemyLosses.name, phaseStart: f.phaseStart.name, heldTiles: f.heldTiles.name, ...kitBoard(boardWar(ctx.war, ctx.mod, it.board?.template), it.board as Board),
      events: it.events.map((e: any) => {
        const base = { on: e.on, ...(e.when.trim() ? { when: e.when.trim() } : {}), once: !!e.once };
        switch (e.on) {
          case 'turn': return { ...base, phase: e.phase, turn: e.turn, fragment: e.fragment };
          case 'capture': return { ...base, tile: e.tile, to: e.to, ...(e.fragment ? { fragment: e.fragment } : {}), ...(e.instruction?.trim() ? { instruction: e.instruction.trim() } : {}) };
          case 'land': {
            const n = landEvents(it).indexOf(e) + 1;
            return { on: 'land', phase: e.phase, turn: e.turn, ...(e.when.trim() ? { when: e.when.trim() } : {}), side: e.side || 'Enemy',
              units: (e.units ?? []).filter((u: any) => u.unit).map((u: any) => ({ unit: u.unit, ...(u.when?.trim() ? { when: u.when.trim() } : {}) })),
              near: (e.near ?? []).map((x: any) => x.tile).filter(Boolean), quiet: e.quiet !== false, flag: landedFlag(ctx.mod, it, n),
              ...(e.instruction?.trim() ? { instruction: e.instruction.trim() } : {}) };
          }
          case 'battle': return { ...base, tile: e.tile, tileSide: e.tileSide, attacker: e.attacker, fragment: e.fragment };
          default: return { ...base, tile: e.tile, side: e.side, action: e.action, instruction: e.instruction.trim() };
        }
      }),
      ...(it.objectives.length ? { objectives: it.objectives.filter((o: any) => o.objective).map((o: any) => ({ name: o.objective, startWithOperation: !!o.start })) } : {}),
      ...(Object.keys(settings).length ? { settings } : {}),
      ...(String(it.settleWhen ?? '').trim() ? { settle: {
        when: it.settleWhen.trim(), boost: String(it.settleBoost ?? '').trim(), enemy: String(it.settleEnemy ?? '').trim(), luck: Math.round(it.settleLuck || 0),
        ratio: f.settleRatio.name, outcome: f.settleOutcome.name, settled: f.settled.name,
        forces: (it.settleForces ?? []).filter((x: any) => x.unit).map((x: any) => ({ unit: x.unit, weight: Number(x.weight) || 0, ...(x.when?.trim() ? { when: x.when.trim() } : {}) })),
        targets: (it.settleTargets ?? []).filter((x: any) => x.tile).map((x: any) => ({ tile: x.tile, ...(x.when?.trim() ? { when: x.when.trim() } : {}) })),
        outcomes: (it.settleOutcomes ?? []).map((o: any) => ({ name: String(o.name ?? '').trim(), atLeast: Number(o.atLeast) || 0, ...(o.when?.trim() ? { when: o.when.trim() } : {}),
          ground: o.ground, rings: Math.round(o.rings ?? 1), loseCity: !!o.loseCity, lossShare: Math.round(o.lossShare ?? 0), atLeastOne: o.atLeastOne !== false,
          enemyShare: Math.round(o.enemyShare ?? 0), ...(o.instruction?.trim() ? { instruction: o.instruction.trim() } : {}) })),
      } } : {}),
    });
  },
};

/** The memory items an operation keeps for each phase: a yes/no per phase (played and kept), and a copy of each kept
 *  item per phase, of its type, starting empty. */
function keptMemory(it: Item, mod: Mod) {
  const rec = phaseRecord(mod, it.key);
  if (!rec || (!rec.kept.length && !toldOverPhases(mod, it.key))) return [];
  const n = rec.phases, t = it.title || it.key;
  const out: { name: string; type: any; value: string; description: string }[] = [];
  for (let k = 1; k <= n; k++) out.push({ name: `${rec.keptFlag}${k}`, type: 'Boolean', value: 'False', description: `Made by the editor: phase ${k} of “${t}” was played, and what it keeps is kept.` });
  for (const x of rec.kept) {
    const type = memTypeOf(mod, x) ?? 'String';
    for (let k = 1; k <= n; k++) out.push({ name: keptName(x, k), type, value: type === 'Boolean' ? 'False' : type === 'String' ? '' : '0', description: `Made by the editor: ${x} as phase ${k} of “${t}” left it.` });
  }
  return out;
}

/** The checks of “settled without the war map”. */
function checkSettle(it: Item, ctx: Ctx, inOp: Set<string> | null) {
  if (!String(it.settleWhen ?? '').trim()) {
    if ((it.settleOutcomes ?? []).length || (it.settleForces ?? []).length) ctx.warn('It has outcomes or forces for settling a phase without the map, but no rule for when that happens, so every phase is fought on the map. Say when under “Settled without the war map”.');
    return;
  }
  const f = warFacts(ctx.mod, it);
  ctx.checkExpr('The “settled without the map while” rule', it.settleWhen, 'condition');
  const forces = (it.settleForces ?? []) as { unit: string; weight: number; when: string }[];
  if (!forces.length) ctx.err('A settled phase counts none of our units, so our strength is always 0. Add the kinds of units counted under “Our strength”.');
  const army = new Map(armyUnitsOf(ctx.mod, ctx.war).map(u => [u.value, u]));
  const seen = new Set<string>();
  forces.forEach((x, i) => {
    if (!x.unit) ctx.err(`Units ${i + 1} of our strength have no unit type. Pick one.`);
    else if ((ctx.war ?? getWar()) && !army.has(x.unit)) ctx.err(`Units ${i + 1} of our strength are “${x.unit}”, which isn’t a unit type of the player’s army the game counts.`);
    else if (seen.has(x.unit) && !x.when?.trim()) ctx.warn(`“${x.unit}” is counted twice in our strength.`);
    seen.add(x.unit);
    if (!(Number(x.weight) > 0)) ctx.warn(`Units ${i + 1} of our strength weigh nothing, so they don’t count.`);
    ctx.checkExpr(`The rule of units ${i + 1} of our strength`, x.when ?? '', 'condition');
  });
  if (String(it.settleBoost ?? '').trim()) ctx.checkExpr('What our strength is multiplied by', `${f.settleRatio.name} = ${it.settleBoost}`, 'instruction');
  if (!String(it.settleEnemy ?? '').trim()) ctx.err('A settled phase needs the enemy’s strength. Write it under “The enemy’s strength”.');
  else ctx.checkExpr('The enemy’s strength', `${f.settleRatio.name} = ${it.settleEnemy}`, 'instruction');
  const targets = (it.settleTargets ?? []) as { tile: string; when: string }[];
  if (!targets.length) ctx.warn('A settled phase has no aims, so no outcome moves the front. Add the tiles it aims at under “Aims”.');
  targets.forEach((x, i) => {
    if (!x.tile) ctx.err(`Aim ${i + 1} has no tile. Pick one.`);
    else if (inOp && !inOp.has(x.tile)) ctx.err(`Aim ${i + 1} is tile ${x.tile}, which doesn’t take part in the operation.`);
    ctx.checkExpr(`The rule of aim ${i + 1}`, x.when ?? '', 'condition');
  });
  const outs = (it.settleOutcomes ?? []) as any[];
  if (!outs.length) ctx.err('A settled phase has no outcomes. Add them under “Outcomes”, best first.');
  outs.forEach((o, i) => {
    const n = `Outcome ${i + 1}${o.name ? ` (“${o.name}”)` : ''}`;
    if (!GROUNDS.some(([g]) => g === o.ground)) ctx.err(`${n} changes the ground in a way this editor doesn’t know. Pick one under “Ground”.`);
    if (i > 0 && Number(o.atLeast) > Number(outs[i - 1].atLeast) && !o.when?.trim() && !outs[i - 1].when?.trim())
      ctx.warn(`${n} needs a higher ratio than the outcome before it, so it is never reached. Put the outcomes best first.`);
    if (o.ground !== 'fallback' && o.loseCity) ctx.warn(`${n} loses a city, but only a fall back does that.`);
    ctx.checkExpr(`The rule of ${n.toLowerCase()}`, o.when ?? '', 'condition');
    ctx.checkExpr(`The changes of ${n.toLowerCase()}`, o.instruction ?? '', 'instruction');
  });
  const lastOut = outs.at(-1);
  if (lastOut && (Number(lastOut.atLeast) > 0 || lastOut.when?.trim())) ctx.warn('The last outcome needs a ratio or a rule, so a phase can end with none: it then takes the worst outcome whose rule holds. Make the last outcome take any ratio (0).');
}

// Objectives were written inside the operation before they were their own items: each becomes a war objective item
// (with the internal name the runtime knew it by), and the operation's row names it.
modMigrators.push(m => {
  for (const it of m.items ?? []) {
    if (it?.type !== 'warop' || !Array.isArray(it.objectives)) continue;
    it.objectives = it.objectives.map((o: any, i: number) => {
      if (!o || typeof o !== 'object') return newObjective();
      const inline = !o.objective && (typeof o.tile === 'string' || typeof o.title === 'string');
      if (!inline) return { objective: typeof o.objective === 'string' ? o.objective : '', start: o.start !== false };
      const key = objectiveKey(it, i);
      if (!m.items.some((x: any) => x?.key === key))
        m.items.push({ id: uid(), type: 'objective', key, autoKey: false, title: String(o.title ?? ''), description: String(o.description ?? ''),
          tile: String(o.tile ?? ''), onStart: '', onComplete: String(o.onComplete ?? '') });
      return { objective: key, start: o.start !== false };
    });
  }
});

/** The war facts of every operation in a mod, for the pickers (name → friendly label). */
export function modWarFacts(mod: Mod): { name: string; type: string; label: string; description: string }[] {
  return mod.items.filter((i: Item) => i.type === 'warop').flatMap(i => Object.values(warFacts(mod, i)));
}
export type { Ctx };
