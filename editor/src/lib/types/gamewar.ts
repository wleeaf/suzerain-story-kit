// A rebalance of one of the game's own war operations (Rizia's Operation_1, Operation_2, Operation_Tutorial): a kit
// item (kit/WarOperation.json) named after the game's operation, which the runtime builds over the game's own board
// (WarOpSpec.OverGame, Story Kit 0.3.0). Only what the mod gives changes: the war settings while the operation is on
// the table, and tiles set up otherwise (owner, fort, defence). The game's phases, units, events, rules and story stay
// as they are; a tile the game changes by rule (its stronger forts, say) still follows the game's rule.
import { DEFENCES, WAR_PACK, compareTiles, getWar, tileOf, type WarIndex } from '../warindex.ts';
import type { ContentType, Source } from './schema.ts';

/** Compiled.uses: a game war operation rebalanced (Story Kit 0.3.0). */
export const GAME_WAR_USE = 'game-war';
/** The game's war operations, when no war index is connected. */
export const GAME_OPS = ['Operation_1', 'Operation_2', 'Operation_Tutorial'];
const OP_LABELS: Record<string, string> = { Operation_1: 'Operation 1 (the first war against Pales)', Operation_2: 'Operation 2 (the second war against Pales)', Operation_Tutorial: 'The war tutorial' };
export const WAR_SETTINGS: [string, string, string, number][] = [
  ['turnLimit', 'War turns per phase', 'Empty: the game’s.', 50],
  ['reinforcementThreshold', 'Enemy reinforcements below', 'The enemy gets reinforcements when it has fewer units than this.', 999],
  ['reinforcementCount', 'Reinforcements each time', 'How many units arrive.', 99],
  ['paratrooperChance', 'Enemy paratrooper chance (%)', 'Chance each turn.', 100],
  ['airStrikeDamage', 'Our air strike damage', 'Damage of one air strike.', 99],
  ['airSupportValue', 'Our air support', 'Value of air support in a battle.', 99],
  ['enemyAirStrikeChance', 'Enemy air strike chance (%)', 'At the start.', 100],
  ['enemyAirStrikeChanceIncrease', 'Enemy air strike chance rises by (%)', 'Each turn.', 100],
];
const OWNER_OPTS: [string, string][] = [['', 'The game’s'], ['Player', 'Rizia'], ['Enemy', 'The enemy']];
const DEFENCE_OPTS: [string, string][] = [['', 'The game’s'], ...DEFENCES];

const gameOps = (w: WarIndex | null) => w?.operations.length ? w.operations.map(o => o.operation) : GAME_OPS;
const ops: Source = () => gameOps(getWar()).map(o => ({ value: o, label: OP_LABELS[o] ?? o, detail: o }));
const tiles: Source = () => {
  const w = getWar();
  return (w?.map.tiles ?? []).filter(t => t.type !== 'Sea').map(t => t.name).sort(compareTiles).map(n => ({ value: n, label: `Tile ${n}`, detail: tileOf(w!, n)?.ground === 'Mountain' ? 'Mountains' : 'Land' }));
};
/** The game's setup of a tile in an operation (its unconditional group), from the war index. */
function gameTile(w: WarIndex | null, op: string, tile: string) {
  const o = w?.operations.find(x => x.operation === op);
  const g = o?.tileSetups?.find(x => !x.when) ?? o?.tileSetups?.[0];
  return g?.tiles.find(t => t.tile === tile);
}
const changed = (it: any) => WAR_SETTINGS.some(([k]) => typeof it[k] === 'number' && isFinite(it[k])) || (it.tiles ?? []).some((t: any) => t.tile);

export const gamewar: ContentType = {
  id: 'gamewar', label: 'game war rebalance', plural: 'Game war rebalances', icon: '⚖', formNo: '7R', formName: 'Revised operation order',
  help: 'Rebalance one of Rizia’s own war operations: more war turns, fewer enemy reinforcements, a stronger fort. Everything you leave as the game’s stays the game’s: its phases, units, events and story. Only one mod can rebalance an operation; the first one loaded keeps it.',
  title: { label: 'Name of the rebalance', hint: 'For you and the load report only.', placeholder: 'e.g. A longer first war', fresh: 'Game war rebalance' },
  keyWord: 'WarRebalance',
  parts: [
    { title: 'The operation', fields: [
      { key: 'operation', kind: 'pick', source: ops, label: 'The game’s operation', hint: 'One of the operations of the Rizia story.', placeholder: 'Pick an operation' },
    ] },
    { title: 'War settings while it is on the table', fields: WAR_SETTINGS.map(([key, label, hint, max]) => ({ key, kind: 'number' as const, label, hint, min: 0, max, blank: true, placeholder: 'The game’s' })) },
    { title: 'Tiles', fields: [
      { key: 'tiles', kind: 'list', label: 'Tiles set up otherwise', hint: 'Who holds a land tile when the operation opens, its fort (0 to 2) and its defence. What you leave as the game’s stays so. A tile the game strengthens by rule still follows the game’s rule.',
        addLabel: '+ Add a tile', itemLabel: 'Tile', make: () => ({ tile: '', owner: '', fort: null, defence: '' }),
        fields: [
          { key: 'tile', kind: 'pick', source: tiles, label: 'Tile', hint: 'A land tile of the operation.', placeholder: 'Pick a tile' },
          { key: 'owner', kind: 'select', options: OWNER_OPTS, label: 'Held by', hint: 'When the operation opens.' },
          { key: 'fort', kind: 'number', min: 0, max: 2, blank: true, placeholder: 'The game’s', label: 'Fort', hint: '0 to 2.' },
          { key: 'defence', kind: 'select', options: DEFENCE_OPTS, label: 'Defence', hint: 'The kind of ground it is to defend.' },
        ] },
    ] },
  ],
  defaults: () => ({ operation: '', tiles: [], ...Object.fromEntries(WAR_SETTINGS.map(([k]) => [k, null])) }),
  summary: it => `${it.operation || 'no operation picked'}${changed(it) ? '' : ' · changes nothing yet'}`,

  check(it, ctx) {
    if (ctx.pack !== WAR_PACK) ctx.err(`The game’s war operations are Rizia’s. This mod is for ${ctx.storyName}; pick Rizia on the Overview page, or remove the rebalance.`);
    if (!it.operation) { ctx.err('Pick the game’s operation.'); return; }
    if (!gameOps(ctx.war).includes(it.operation)) ctx.err(`The game has no war operation “${it.operation}”.`);
    if (ctx.mod.items.some(o => o !== it && o.type === 'gamewar' && o.operation === it.operation)) ctx.err(`Two of your rebalances change ${it.operation}. Keep one.`);
    if (!changed(it)) ctx.warn('It changes nothing yet: set a war setting or a tile.');
    const op = ctx.war?.operations.find(o => o.operation === it.operation);
    const seen = new Set<string>();
    for (const t of it.tiles ?? []) {
      if (!t.tile) { ctx.err('A tile row has no tile. Pick one, or remove the row.'); continue; }
      if (seen.has(t.tile)) ctx.err(`Tile ${t.tile} is set up twice. Keep one row.`);
      seen.add(t.tile);
      if (op && !(op.tiles ?? []).includes(t.tile)) ctx.err(`Tile ${t.tile} is not part of ${it.operation}.`);
      if (!t.owner && (t.fort === null || t.fort === undefined || t.fort === '') && !t.defence) ctx.warn(`Tile ${t.tile} keeps everything of the game’s.`);
      const g = gameTile(ctx.war, it.operation, t.tile);
      if (g && t.owner === 'Enemy' && (g.flags ?? []).includes('deployment')) ctx.warn(`Tile ${t.tile} is where Rizia deploys its units; held by the enemy, Rizia can’t deploy there.`);
    }
  },

  compile(it, ctx) {
    if (!it.operation) return;
    const settings: Record<string, number> = {};
    for (const [k] of WAR_SETTINGS) if (typeof it[k] === 'number' && isFinite(it[k])) settings[k] = Math.round(it[k]);
    const rows = (it.tiles ?? []).filter((t: any) => t.tile).map((t: any) => ({
      tile: t.tile, ...(t.owner ? { owner: t.owner } : {}), ...(typeof t.fort === 'number' && isFinite(t.fort) ? { fort: Math.round(t.fort) } : {}), ...(t.defence ? { defence: t.defence } : {}),
    }));
    ctx.kit('WarOperation', { operation: it.operation, ...(rows.length ? { tileSetups: [{ when: '', tiles: rows }] } : {}), ...(Object.keys(settings).length ? { settings } : {}) });
    ctx.use(GAME_WAR_USE);
  },
};
