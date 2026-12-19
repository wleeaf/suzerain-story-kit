// The war index (StoryMods/war-index.json): the Pales war map's tiles with their outlines, the unit types, the game's
// operations in the kit format, and the war settings. Written by the runtime (or tools/war-index.py) from the
// player's own game; the editor draws the board from it. Kept in this browser like the game index.

export interface WarTile {
  name: string; type: 'Land' | 'Sea'; ground: string; shore: boolean; defence: string; neighbours: string[];
  centre: [number, number]; size: [number, number];
  /** The outline in map space (y up); empty when it could not be traced (then the tile is drawn as its box). */
  shape: [number, number][];
}
export interface WarUnitType {
  name: string; title: string; class: 'LandUnit' | 'NavalUnit' | 'City' | 'AirUnit' | string; side: string;
  organization?: number; attack?: number; defence?: number; capturedVariable?: string; totalVariable?: string;
}
export interface KitTile { tile: string; type?: string; ground?: string; owner?: string; fort?: number; defence?: string; flags?: string[] }
export interface KitUnit { tile: string; unit: string; side?: string }
export interface KitOp {
  operation: string; template?: string; tiles?: string[]; supplyLines?: string[][];
  tileSetups?: { when: string; tiles: KitTile[] }[]; tileOverrides?: { when: string; tiles: KitTile[] }[];
  enemyUnits?: { when: string; units: KitUnit[] }[]; enemyUnitOverrides?: { when: string; units: KitUnit[] }[];
  playerCities?: { when: string; units: KitUnit[] }[]; enemyCities?: { when: string; units: KitUnit[] }[];
  events?: any[]; objectives?: any[]; settings?: Record<string, any>;
}
export interface WarIndex {
  format: number; stamp: string; source: string;
  map: { name: string; pack: string; bounds: [number, number, number, number]; tiles: WarTile[] };
  unitTypes: WarUnitType[];
  objectives: { name: string; title: string; description: string; tile: string; onStart: string; onComplete: string }[];
  operations: KitOp[];
  settings: Record<string, any>;
}

export const WAR_INDEX_FILE = 'war-index.json';
export const WAR_PACK = 'StoryPack_Rizia';
export const OWNERS = ['Player', 'Enemy', 'EmptySea'] as const;
export const DEFENCES: [string, string][] = [['None', 'None'], ['DefencePoint', 'Defence point'], ['FortifiedDefencePoint', 'Fortified defence point'],
  ['CitySurroundings', 'City surroundings'], ['City', 'City'], ['KeyLocation', 'Key location']];
export const FLAGS: [string, string][] = [['deployment', 'Player may deploy here'], ['border', 'Border'], ['shore', 'Shore'], ['antiAir', 'Anti-air'],
  ['coastalArtillery', 'Coastal artillery'], ['enemyAirfield', 'Enemy airfield'], ['supplyBroken', 'Cut off from supply']];
export const ACTIONS = ['Move', 'Fortify', 'Swap', 'SupportLandBattleAttackerFromSea', 'SupportLandBattleDefenderFromSea', 'SupportAttacker', 'SupportDefender', 'Overrun', 'StartBattle', 'Retreat'];

/** Checks a file is a war index and fills what an older one may lack. */
export function checkWar(v: any): WarIndex {
  if (!v || typeof v !== 'object' || !v.map || !Array.isArray(v.map.tiles) || !Array.isArray(v.unitTypes))
    throw new Error('That file isn’t the war index. Pick the file called war-index.json in the StoryMods folder.');
  if (typeof v.format === 'number' && v.format > 1) throw new Error('That war index was written by a newer runtime. Update this editor (reload the page).');
  for (const k of ['objectives', 'operations']) if (!Array.isArray(v[k])) v[k] = [];
  if (!v.settings || typeof v.settings !== 'object') v.settings = {};
  if (!Array.isArray(v.map.bounds) || v.map.bounds.length !== 4) v.map.bounds = boundsOf(v.map.tiles);
  for (const t of v.map.tiles) {
    if (!Array.isArray(t.neighbours)) t.neighbours = [];
    if (!Array.isArray(t.shape)) t.shape = [];
    if (!Array.isArray(t.centre)) t.centre = [0, 0];
    if (!Array.isArray(t.size)) t.size = [0.1, 0.1];
  }
  return v as WarIndex;
}
function boundsOf(tiles: WarTile[]): [number, number, number, number] {
  if (!tiles.length) return [0, 0, 1, 1];
  const xs = tiles.flatMap(t => [t.centre[0] - t.size[0] / 2, t.centre[0] + t.size[0] / 2]);
  const ys = tiles.flatMap(t => [t.centre[1] - t.size[1] / 2, t.centre[1] + t.size[1] / 2]);
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
}

/** What a board on a war map of the mod stands on when no war index is connected: the map comes from the mod, so only
 *  the game's unit types (and its own operations, objectives and settings) are missing. */
export const NO_WAR_INDEX = 'no war index';
export const noWarIndex = (): WarIndex => ({ format: 1, stamp: '', source: NO_WAR_INDEX, map: { name: '', pack: WAR_PACK, bounds: [0, 0, 1, 1], tiles: [] },
  unitTypes: [], objectives: [], operations: [], settings: {} });
/** Whether a war index is the player's (and so knows the game's unit types), not the stand-in above. */
export const knowsGame = (w: WarIndex | null | undefined) => !!w && w.source !== NO_WAR_INDEX;

/** The war index the editor has (non-reactive; state.svelte.ts keeps a version to react to). */
export const warStore: { current: WarIndex | null } = { current: null };
export const getWar = () => warStore.current;

export const tileOf = (w: WarIndex | null, name: string) => w?.map.tiles.find(t => t.name === name);
export const unitOf = (w: WarIndex | null, name: string) => w?.unitTypes.find(u => u.name === name);
export const templateOf = (w: WarIndex | null, name: string) => w?.operations.find(o => o.operation === name);
/** "LandUnit_Special_HouseAzaro" -> "House Azaro"; uses the game's own name when there is one. */
export function unitLabel(w: WarIndex | null, name: string): string {
  const u = unitOf(w, name);
  if (u?.title && u.title.trim()) return u.class === 'City' ? `${u.title} (city)` : u.title;
  return name.replace(/^(LandUnit|NavalUnit|AirUnit|City)_(Special_)?/, '').replace(/_/g, ' ').replace(/([a-z])([A-Z])/g, '$1 $2');
}
/** Tile order: land by number, then sea S1, S2, ... */
export function compareTiles(a: string, b: string): number {
  const k = (s: string) => { const sea = s.startsWith('S'); const n = parseInt(sea ? s.slice(1) : s, 10); return [sea ? 1 : 0, isNaN(n) ? 1e9 : n, s] as const; };
  const x = k(a), y = k(b);
  return x[0] - y[0] || x[1] - y[1] || (x[2] < y[2] ? -1 : x[2] > y[2] ? 1 : 0);
}

// ---- The board an operation is drawn on, as the writer edits it (item.board) ----

/** A tile as the operation sets it up: only what differs from the template is kept. */
export interface TileEdit { owner?: string; fort?: number; defence?: string; flags?: string[] }
export interface Board {
  /** The game operation the rest starts from. */
  template: string;
  /** Tiles taking part; null: the template's. */
  tiles: string[] | null;
  /** null: the template's. */
  supplyLines: string[][] | null;
  /** Tile changes that always apply, by tile. */
  setup: Record<string, TileEdit>;
  /** Extra tile changes while a rule holds (the first that holds is used). */
  variants: { when: string; tiles: Record<string, TileEdit> }[];
  /** Enemy layouts: the first whose rule holds is used (an empty rule always holds). null: the template's. */
  layouts: { when: string; units: KitUnit[] }[] | null;
  /** Cities on the board, with the side that holds them; null: the template's. */
  cities: KitUnit[] | null;
}
export const newBoard = (): Board => ({ template: 'Operation_1', tiles: null, supplyLines: null, setup: {}, variants: [], layouts: null, cities: null });

/** The template's base tile setup (its group without a rule, or its last group), by tile. */
export function templateTiles(t: KitOp | undefined): Map<string, KitTile> {
  const gs = t?.tileSetups ?? [];
  const base = gs.find(g => !g.when?.trim()) ?? gs.at(-1);
  return new Map((base?.tiles ?? []).map(x => [x.tile, x]));
}

/** The tile as the board shows it: map tile, then template, then the writer's changes (and a variant's). */
export function effectiveTile(w: WarIndex | null, b: Board, name: string, variant = -1): Required<KitTile> {
  const map = tileOf(w, name);
  const tpl = templateTiles(templateOf(w, b.template)).get(name);
  const type = tpl?.type ?? map?.type ?? 'Land';
  const base: Required<KitTile> = {
    tile: name, type, ground: tpl?.ground ?? map?.ground ?? 'Default', owner: tpl?.owner ?? (type === 'Sea' ? 'EmptySea' : 'Player'),
    fort: tpl?.fort ?? 0, defence: tpl?.defence ?? map?.defence ?? 'None', flags: [...(tpl?.flags ?? (map?.shore ? ['shore'] : []))],
  };
  for (const e of [b.setup[name], variant >= 0 ? b.variants[variant]?.tiles[name] : undefined]) {
    if (!e) continue;
    if (e.owner) base.owner = e.owner;
    if (e.fort != null) base.fort = e.fort;
    if (e.defence) base.defence = e.defence;
    if (e.flags) base.flags = [...e.flags];
  }
  return base;
}
export const boardTiles = (w: WarIndex | null, b: Board) => b.tiles ?? templateOf(w, b.template)?.tiles ?? [];
export const boardLines = (w: WarIndex | null, b: Board) => b.supplyLines ?? templateOf(w, b.template)?.supplyLines ?? [];
export const boardLayouts = (w: WarIndex | null, b: Board) => b.layouts ?? (templateOf(w, b.template)?.enemyUnits ?? []).map(g => ({ when: g.when, units: g.units }));
export const boardCities = (w: WarIndex | null, b: Board): KitUnit[] => b.cities ?? (() => {
  const t = templateOf(w, b.template);
  const first = (gs?: { when: string; units: KitUnit[] }[]) => (gs ?? []).find(g => !g.when?.trim()) ?? gs?.[0];
  return [...(first(t?.playerCities)?.units ?? []).map(u => ({ ...u, side: 'Player' })), ...(first(t?.enemyCities)?.units ?? []).map(u => ({ ...u, side: 'Enemy' }))];
})();

/** A full copy of a game operation's board, for the writer to change ("Copy the game's first Pales operation"). */
export function copyTemplate(w: WarIndex, name: string): Board {
  const t = templateOf(w, name);
  if (!t) throw new Error(`The war index has no operation called ${name}.`);
  const b = newBoard();
  b.template = name;
  b.tiles = [...(t.tiles ?? [])];
  b.supplyLines = (t.supplyLines ?? []).map(l => [...l]);
  b.layouts = (t.enemyUnits ?? []).map(g => ({ when: g.when ?? '', units: g.units.map(u => ({ tile: u.tile, unit: u.unit, side: u.side ?? 'Enemy' })) }));
  b.cities = boardCities(w, { ...newBoard(), template: name });
  // Rule groups of the template's tile setup become variants (their tiles that differ from the base).
  const base = templateTiles(t);
  for (const g of t.tileSetups ?? []) {
    if (!g.when?.trim()) continue;
    const tiles: Record<string, TileEdit> = {};
    for (const x of g.tiles) { const d = diff(base.get(x.tile), x); if (d) tiles[x.tile] = d; }
    b.variants.push({ when: g.when, tiles });
  }
  return b;
}
function diff(a: KitTile | undefined, b: KitTile): TileEdit | null {
  const e: TileEdit = {};
  if (b.owner && b.owner !== a?.owner) e.owner = b.owner;
  if (b.fort != null && b.fort !== a?.fort) e.fort = b.fort;
  if (b.defence && b.defence !== a?.defence) e.defence = b.defence;
  if (b.flags && (b.flags.join() !== (a?.flags ?? []).join())) e.flags = [...b.flags];
  return Object.keys(e).length ? e : null;
}

/** Problems with a board, in plain words (tiles off the map, units on the wrong ground, unknown units). */
export function boardProblems(w: WarIndex, b: Board): { level: 'error' | 'warning'; text: string }[] {
  const out: { level: 'error' | 'warning'; text: string }[] = [];
  const err = (text: string) => out.push({ level: 'error', text });
  if (!templateOf(w, b.template)) err(`The board starts from the game’s operation “${b.template}”, which your game doesn’t have. Pick another under “The board”.`);
  const onMap = new Set(w.map.tiles.map(t => t.name));
  const tiles = boardTiles(w, b);
  const inOp = new Set(tiles);
  for (const t of tiles) if (!onMap.has(t)) err(`Tile ${t} isn’t on the ${w.map.name.startsWith('mod:') ? 'war map' : 'Pales war map'}.`);
  if (!tiles.length) err('No tile of the map takes part. Click tiles on the board to add them.');
  for (const t of [...Object.keys(b.setup), ...b.variants.flatMap(v => Object.keys(v.tiles))])
    if (!inOp.has(t)) err(`Tile ${t} is set up, but doesn’t take part in the operation. Add it on the board, or clear its setup.`);
  boardLines(w, b).forEach((l, i) => {
    const off = l.filter(t => !inOp.has(t));
    if (off.length) err(`Supply line ${i + 1} runs through tile${off.length > 1 ? 's' : ''} ${off.join(', ')}, which ${off.length > 1 ? 'don’t' : 'doesn’t'} take part.`);
    if (l.length < 2) err(`Supply line ${i + 1} has only one tile. A line needs at least two.`);
    for (let k = 1; k < l.length; k++) {
      const a = tileOf(w, l[k - 1]);
      if (a && a.neighbours.length && !a.neighbours.includes(l[k])) err(`Supply line ${i + 1} jumps from tile ${l[k - 1]} to tile ${l[k]}, which don’t touch.`);
    }
  });
  const unitCheck = (u: KitUnit, where: string) => {
    const ty = unitOf(w, u.unit);
    const tile = tileOf(w, u.tile);
    const name = ty ? unitLabel(w, u.unit) : u.unit;
    // Without the war index the game's unit types are unknown: only where the unit stands can be checked.
    if (!ty && !knowsGame(w)) { if (!inOp.has(u.tile)) err(`${where}: ${name} stands on tile ${u.tile}, which doesn’t take part.`); return; }
    if (!ty) { err(`${where}: “${u.unit}” isn’t a unit type of the game.`); return; }
    if (!inOp.has(u.tile)) { err(`${where}: ${name} stands on tile ${u.tile}, which doesn’t take part.`); return; }
    const sea = effectiveTile(w, b, u.tile).type === 'Sea' || tile?.type === 'Sea';
    if (ty.class === 'NavalUnit' && !sea) err(`${where}: ${name} is a ship, but tile ${u.tile} is land.`);
    else if (ty.class !== 'NavalUnit' && sea) err(`${where}: ${name} stands on sea tile ${u.tile}.`);
    if (ty.class === 'AirUnit') err(`${where}: ${name} is an air unit; the game doesn’t place those on the board.`);
  };
  boardLayouts(w, b).forEach((g, i) => {
    const where = boardLayouts(w, b).length > 1 ? `Enemy layout ${i + 1}` : 'Enemy forces';
    for (const u of g.units) {
      if (unitOf(w, u.unit)?.class === 'City') err(`${where}: ${unitLabel(w, u.unit)} is a city. Place cities as cities, not as enemy units.`);
      else unitCheck(u, where);
    }
    const seen = new Set<string>();
    for (const u of g.units) { if (seen.has(u.tile)) err(`${where}: two units stand on tile ${u.tile}. One unit per tile.`); seen.add(u.tile); }
  });
  for (const c of boardCities(w, b)) {
    if (unitOf(w, c.unit) && unitOf(w, c.unit)!.class !== 'City') err(`Cities: ${unitLabel(w, c.unit)} isn’t a city.`);
    else unitCheck(c, 'Cities');
  }
  if (b.layouts && b.layouts.length && b.layouts.every(g => g.when.trim()))
    out.push({ level: 'warning', text: 'Every enemy layout has a rule. When none holds, the enemy has no units. The game’s own operations pick one by the deployment chosen in the briefing; leave the last one without a rule unless your story always sets one.' });
  return out;
}

/** The board in the runtime's kit format (docs/mod-format.md, "WarOperation"), lists left out when they are the template's. */
export function boardToKit(w: WarIndex | null, b: Board): Omit<KitOp, 'operation'> {
  const out: Omit<KitOp, 'operation'> = { template: b.template };
  if (b.tiles) out.tiles = [...b.tiles];
  if (b.supplyLines) out.supplyLines = b.supplyLines.map(l => [...l]);
  const edit = (name: string, e: TileEdit & { type?: string; ground?: string }): KitTile => ({ tile: name, ...e, ...(e.flags ? { flags: [...e.flags] } : {}) });
  // A tile the template doesn't set up gets its terrain from the map (the runtime would take it for player land).
  const base = templateTiles(templateOf(w, b.template));
  const setup: Record<string, TileEdit & { type?: string; ground?: string }> = { ...b.setup };
  for (const t of b.tiles ?? []) {
    if (base.has(t)) continue;
    const m = tileOf(w, t);
    if (!m) continue;
    setup[t] = { type: m.type, ground: m.ground, owner: m.type === 'Sea' ? 'EmptySea' : 'Player', defence: m.defence, flags: m.shore ? ['shore'] : [], ...b.setup[t] };
  }
  const always = Object.entries(setup).sort(([a], [c]) => compareTiles(a, c));
  if (always.length || b.variants.length) {
    // The game uses the first group whose rule holds, so variants come first, each with the "always" changes in it.
    out.tileSetups = [
      ...b.variants.map(v => {
        const merged = new Map(always.map(([k, e]) => [k, { ...e }]));
        for (const [k, e] of Object.entries(v.tiles)) merged.set(k, { ...(merged.get(k) ?? {}), ...e });
        return { when: v.when, tiles: [...merged].sort(([a], [c]) => compareTiles(a, c)).map(([k, e]) => edit(k, e)) };
      }),
      { when: '', tiles: always.map(([k, e]) => edit(k, e)) },
    ];
  }
  if (b.layouts) out.enemyUnits = b.layouts.map(g => ({ when: g.when, units: g.units.map(u => ({ tile: u.tile, unit: u.unit, side: u.side ?? 'Enemy' })) }));
  if (b.cities) {
    out.playerCities = [{ when: '', units: b.cities.filter(c => c.side !== 'Enemy').map(c => ({ tile: c.tile, unit: c.unit, side: 'Player' })) }];
    out.enemyCities = [{ when: '', units: b.cities.filter(c => c.side === 'Enemy').map(c => ({ tile: c.tile, unit: c.unit, side: 'Enemy' })) }];
  }
  return out;
}

// ---- Kept in this browser (IndexedDB, next to the game index) ----
function db(): Promise<IDBDatabase> {
  return new Promise((res, rej) => {
    const r = indexedDB.open('modkit-war', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('war');
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}
async function tx<T>(mode: IDBTransactionMode, f: (s: IDBObjectStore) => IDBRequest): Promise<T> {
  const d = await db();
  return new Promise<T>((res, rej) => {
    const t = d.transaction('war', mode);
    const req = f(t.objectStore('war'));
    t.oncomplete = () => res(req.result as T);
    t.onabort = t.onerror = () => rej(t.error ?? req.error);
  }).finally(() => d.close());
}
export const saveWar = (w: WarIndex) => tx('readwrite', s => s.put(w, 'index'));
export const loadWar = () => tx<WarIndex | undefined>('readonly', s => s.get('index')).then(w => { try { return w ? checkWar(w) : undefined; } catch { return undefined; } });
