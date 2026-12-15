// A war map of the mod: a picture with tiles drawn on it (kit/WarMap.json). The game has one war table, the Pales
// map; the runtime lays this picture over it in place of the Pales art and makes a game tile for each tile drawn here,
// when a phase of an operation on this map opens. An operation picks the map under “The board” (Starts from).
import type { Item, Mod } from '../model.ts';
import { type ContentType } from './schema.ts';
import { WAR_PACK, compareTiles, DEFENCES, noWarIndex, type KitOp, type WarIndex, type WarTile } from '../warindex.ts';

export const MAP_PREFIX = 'map:';
export interface MapTile {
  name: string; type: 'Land' | 'Sea'; ground: 'Default' | 'Mountain'; shore: boolean; fort: number; defence: string;
  /** The outline, [x, y] in fractions of the picture (y down). */
  shape: [number, number][];
  /** Where the token stands; null: the deepest point inside. */
  centre: [number, number] | null;
  neighbours: string[];
}
export const newMapTile = (name: string, shape: [number, number][] = []): MapTile =>
  ({ name, type: 'Land', ground: 'Default', shore: false, fort: 0, defence: 'None', shape, centre: null, neighbours: [] });

/** The picture's width over its height (1.5 when no picture is uploaded yet). */
export function mapAspect(mod: Mod, it: Item): number {
  const img = mod.images.find(i => i.name === it.picture);
  return img && img.h ? img.w / img.h : 1.5;
}

const area = (s: [number, number][]) => s.reduce((a, p, i) => { const q = s[(i + 1) % s.length]; return a + p[0] * q[1] - q[0] * p[1]; }, 0) / 2;
function segDist(p: [number, number], a: [number, number], b: [number, number]): number {
  const dx = b[0] - a[0], dy = b[1] - a[1], l = dx * dx + dy * dy;
  const t = l ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l)) : 0;
  return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy);
}
/** Whether two outlines share a border: points of each lie on the other's edges, over a length (not just a corner). */
export function touching(a: [number, number][], b: [number, number][], aspect: number, eps = 0.004): boolean {
  const sc = (s: [number, number][]) => s.map(([x, y]) => [x * aspect, y] as [number, number]);
  const A = sc(a), B = sc(b);
  const near = (p: [number, number], s: [number, number][]) => s.some((q, i) => segDist(p, q, s[(i + 1) % s.length]) < eps);
  // Sample inside each edge (not its ends): a border shared over some length puts samples on the other outline;
  // tiles that only meet at a corner put none there.
  let hits = 0;
  for (const [s, o] of [[A, B], [B, A]] as const)
    for (let i = 0; i < s.length; i++) {
      const p = s[i], q = s[(i + 1) % s.length];
      for (let k = 1; k < 8; k++) if (near([p[0] + (q[0] - p[0]) * k / 8, p[1] + (q[1] - p[1]) * k / 8], o)) hits++;
    }
  return hits >= 2;
}
/** Neighbours worked out from the outlines: tiles that share a border. */
export function autoNeighbours(tiles: MapTile[], aspect: number): Record<string, string[]> {
  const out: Record<string, string[]> = Object.fromEntries(tiles.map(t => [t.name, []]));
  for (let i = 0; i < tiles.length; i++) for (let j = i + 1; j < tiles.length; j++)
    if (tiles[i].shape.length >= 3 && tiles[j].shape.length >= 3 && touching(tiles[i].shape, tiles[j].shape, aspect)) {
      out[tiles[i].name].push(tiles[j].name); out[tiles[j].name].push(tiles[i].name);
    }
  for (const k of Object.keys(out)) out[k].sort(compareTiles);
  return out;
}

/** A mod map as the board sees it: a war index whose map is the mod's tiles (in the picture's height units, y up)
 *  and whose operations include the map itself as a template ("map:<key>"). Unit types come from `w`. */
export function boardWar(w: WarIndex | null, mod: Mod, template: string): WarIndex | null {
  if (!template?.startsWith(MAP_PREFIX)) return w;
  const it = mod.items.find(i => i.type === 'warmap' && i.key === template.slice(MAP_PREFIX.length));
  if (!it) return w;
  // The map is the mod's own, so the board needs no war index: without one it has the map and no game unit types
  // (knowsGame says which), and compiles the same.
  w ??= noWarIndex();
  const A = mapAspect(mod, it);
  const tiles: WarTile[] = (it.tiles as MapTile[]).filter(t => t.shape.length >= 3).map(t => {
    const xs = t.shape.map(p => p[0] * A), ys = t.shape.map(p => -p[1]);
    const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
    const c: [number, number] = t.centre ? [t.centre[0] * A, -t.centre[1]] : [(x0 + x1) / 2, (y0 + y1) / 2];
    return { name: t.name, type: t.type, ground: t.ground, shore: t.shore, defence: t.defence, neighbours: [...t.neighbours],
      centre: c, size: [x1 - x0, y1 - y0], shape: t.shape.map(([x, y]) => [x * A, -y] as [number, number]) };
  });
  const op: KitOp = {
    operation: template, tiles: tiles.map(t => t.name), supplyLines: [],
    tileSetups: [{ when: '', tiles: (it.tiles as MapTile[]).map(t => ({ tile: t.name, type: t.type, ground: t.ground, owner: t.type === 'Sea' ? 'EmptySea' : 'Player',
      fort: t.fort, defence: t.defence, flags: t.shore ? ['shore'] : [] })) }],
    enemyUnits: [], playerCities: [], enemyCities: [],
  };
  return { ...w, map: { name: `mod:${it.key}`, pack: WAR_PACK, bounds: [0, -1, A, 0], tiles }, operations: [...w.operations, op] };
}
/** The mod's war maps as board templates. */
export const modMaps = (mod: Mod) => mod.items.filter(i => i.type === 'warmap').map(i => ({ value: MAP_PREFIX + i.key, label: i.title || i.key, tiles: (i.tiles ?? []).length }));

export const warmap: ContentType = {
  id: 'warmap', label: 'war map', plural: 'War maps', icon: 'Ш', formNo: '7M', formName: 'Map survey',
  help: 'A war map is a picture of your own with tiles drawn on it. A war operation can be fought on it instead of the Pales map: pick it under the operation’s board, “Starts from”. The game shows your picture on its war table and makes a tile for every tile you draw.',
  title: { label: 'Map name', hint: 'For you, e.g. “The Iron Gate valley”.', placeholder: 'e.g. The Iron Gate valley', fresh: 'New war map' },
  keyWord: 'Map',
  parts: [
    { title: 'The picture', fields: [
      { key: 'picture', kind: 'image', label: 'Map picture', empty: 'Pick or upload the map', hint: 'The whole map, drawn from above. Up to 4096 pixels wide; a wide picture (about 3 by 2) suits the war table.' },
    ] },
    { title: 'The tiles', fields: [
      { key: 'tiles', kind: 'warmap', label: 'Tiles', hint: 'Draw each tile on the picture, then set its ground and neighbours.' },
    ] },
    { title: 'The camera', advanced: true, fields: [
      { key: 'camera', kind: 'select', options: [['all', 'Over the whole picture'], ['inner', 'Over the middle (a tenth kept clear at each side)']], label: 'Camera stays', hint: 'How far the player can move the camera.' },
    ] },
  ],
  defaults: () => ({ picture: '', tiles: [] as MapTile[], camera: 'inner' }),
  migrate: it => {
    if (!Array.isArray(it.tiles)) it.tiles = [];
    it.tiles = it.tiles.filter((t: any) => t && typeof t.name === 'string').map((t: any) => ({ ...newMapTile(t.name), ...t,
      shape: Array.isArray(t.shape) ? t.shape.filter((p: any) => Array.isArray(p) && p.length === 2).map((p: any) => [Number(p[0]) || 0, Number(p[1]) || 0]) : [],
      neighbours: Array.isArray(t.neighbours) ? t.neighbours.filter((n: any) => typeof n === 'string') : [] }));
  },
  summary: (it, _ix, mod) => {
    const n = (it.tiles ?? []).length, used = mod.items.filter(i => i.type === 'warop' && i.board?.template === MAP_PREFIX + it.key).length;
    return `${n} tile${n === 1 ? '' : 's'}${used ? ` · used by ${used} operation${used === 1 ? '' : 's'}` : ''}`;
  },
  check(it, ctx) {
    if (ctx.pack !== WAR_PACK) ctx.err(`War maps are laid on the war table of the Rizia story. This mod is for ${ctx.storyName}.`);
    if (!it.picture) ctx.err('It has no picture. Upload the map under “The picture”.');
    const tiles = it.tiles as MapTile[];
    if (!tiles.length) ctx.err('It has no tiles. Draw them on the picture under “The tiles”.');
    const names = new Set<string>();
    for (const t of tiles) {
      if (!/^[A-Za-z0-9_]+$/.test(t.name)) ctx.err(`Tile “${t.name}”: a tile’s name may only use letters, digits and _.`);
      if (names.has(t.name)) ctx.err(`Two tiles are called “${t.name}”. Rename one.`);
      names.add(t.name);
      if (t.shape.length < 3) ctx.err(`Tile ${t.name} has no outline. Draw it on the picture.`);
      else if (Math.abs(area(t.shape)) < 1e-6) ctx.err(`Tile ${t.name}’s outline has no area. Draw it again.`);
      else if (t.shape.some(([x, y]) => !(x >= 0 && x <= 1 && y >= 0 && y <= 1))) ctx.err(`Tile ${t.name}’s outline goes past the edge of the picture, so the game leaves the tile out. Move its points onto the picture.`);
      if (!DEFENCES.some(([v]) => v === t.defence)) ctx.err(`Tile ${t.name}: “${t.defence}” isn’t a kind of defence.`);
      for (const n of t.neighbours) if (!tiles.some(x => x.name === n)) ctx.err(`Tile ${t.name} lists ${n} as a neighbour, but the map has no tile ${n}.`);
      if (!t.neighbours.length && tiles.length > 1) ctx.warn(`Tile ${t.name} has no neighbours, so no unit can move onto or off it. Use “Work out neighbours” or set them by hand.`);
    }
    if (tiles.length && !tiles.some(t => t.type === 'Land')) ctx.err('Every tile is sea. A war needs land.');
    if (!ctx.mod.items.some(i => i.type === 'warop' && i.board?.template === MAP_PREFIX + it.key)) ctx.warn('No war operation is fought on it. Pick it under an operation’s board, “Starts from”.');
  },
  compile(it, ctx) {
    const r = (v: number) => Math.round(v * 1e5) / 1e5;
    ctx.kit('WarMap', {
      name: it.key, image: ctx.image(it.picture, 'The map picture'),
      ...(it.camera === 'all' ? {} : { camera: [0.1, 0.1, 0.9, 0.9] }),
      tiles: (it.tiles as MapTile[]).map(t => ({
        name: t.name, type: t.type, ground: t.ground, shore: t.shore, fort: t.fort, defence: t.defence,
        shape: t.shape.map(([x, y]) => [r(x), r(y)]), ...(t.centre ? { centre: [r(t.centre[0]), r(t.centre[1])] } : {}), neighbours: [...t.neighbours],
      })),
    });
  },
};
