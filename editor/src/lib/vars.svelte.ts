// Everything a rule or change can refer to: the mod's memory and the game's values, with friendly labels.
import { app, dxFor, warNow } from './state.svelte.ts';
import { recordTitle } from './types/schema.ts';
import { CAPTURED_CITIES, modWarFacts } from './types/warop.ts';
import { typeById } from './types/index.ts';

export interface VarInfo { name: string; type: string; value: string; description: string; mine: boolean }

type GameVar = NonNullable<typeof app.index>['variables'][number];

/** Which value sets belong to which story: a set like "RiziaDLCText" belongs to the story owning "RiziaDLC". */
function setOwner(set: string): string | null {
  let best: string | null = null, len = 0;
  for (const p of app.index?.storypacks ?? [])
    for (const root of p.VariableSets ?? [])
      if (set.startsWith(root) && root.length > len) { best = p.NameInDatabase; len = root.length; }
  return best;
}
const ORDER = ['', 'Isolated', 'Setup', 'UI', 'Text', 'Support'];
let cache: { key: unknown; pack: string; list: GameVar[] } | null = null;

/**
 * The game values a mod for the current story can use: that story's own, then shared ones (owned by no story).
 * The story's main set comes first, its helper ("Support") sets last.
 */
export function storyVariables(): GameVar[] {
  const ix = app.index, pack = app.mod.pack;
  if (!ix) return [];
  if (cache && cache.key === ix && cache.pack === pack) return cache.list;
  const roots = ix.storypacks.find(p => p.NameInDatabase === pack)?.VariableSets ?? [];
  const main = roots[0] ?? '';
  const rank = (v: GameVar) => {
    const set = v.name.split('.')[0];
    const owner = setOwner(set);
    if (owner === null) return 50;
    if (owner !== pack) return -1;
    const i = ORDER.indexOf(main && set.startsWith(main) ? set.slice(main.length) : '?');
    return i < 0 ? 40 : i * 10;
  };
  const list = ix.variables.map(v => [rank(v), v] as const).filter(([r]) => r >= 0)
    .sort((a, b) => a[0] - b[0]).map(([, v]) => v);
  cache = { key: ix, pack, list };
  return list;
}

/** The story that owns a value, if it is not the mod's own story (for warnings). */
export function otherStory(name: string): string | null {
  const owner = setOwner(name.split('.')[0]);
  if (!owner || owner === app.mod.pack) return null;
  return app.index?.storypacks.find(p => p.NameInDatabase === owner)?.DisplayName ?? owner;
}

/**
 * Built-in war facts: the memory items each war operation of the mod keeps (won, over, phases played, cities taken,
 * losses) and the game's own war values (cities captured, each city taken), with friendly names for the pickers.
 */
export interface WarFact { name: string; type: string; label: string; description: string; game: boolean }
let factCache: { key: string; ix: unknown; list: WarFact[]; byName: Map<string, WarFact> } | null = null;
function factsNow() {
  const w = warNow();
  const ops = app.mod.items.filter(i => i.type === 'warop');
  const key = [app.mod.id, app.mod.pack, w?.stamp ?? '', w?.unitTypes.length ?? 0, ...ops.map(o => o.key + '\0' + o.title)].join('|');
  if (factCache && factCache.key === key && factCache.ix === app.index) return factCache;
  const list: WarFact[] = modWarFacts(app.mod).map(f => ({ ...f, game: false }));
  if (app.mod.pack === 'StoryPack_Rizia' && app.index) {
    const known = new Set(app.index.variables.map(v => v.name));
    if (known.has(CAPTURED_CITIES))
      list.push({ name: CAPTURED_CITIES, type: 'Integer', label: 'War: cities held', description: 'The game’s count of the war map’s cities that Rizia holds, its own border cities included (2 before any war). Compare it with its value when your war began.', game: true });
    for (const u of w?.unitTypes ?? [])
      if (u.class === 'City' && u.capturedVariable && known.has(u.capturedVariable))
        list.push({ name: u.capturedVariable, type: 'Boolean', label: `War: ${u.title || u.name.replace(/^City_/, '')} taken`, description: 'Yes once the player’s army has taken this city on the war map.', game: true });
  }
  factCache = { key, ix: app.index, list, byName: new Map(list.map(f => [f.name, f])) };
  return factCache;
}
export const warFacts = (): WarFact[] => factsNow().list;

/** The memory items the mod's own items make (a city's "taken" flag, a report's "shown" flag, ...): rules can read them. */
let madeCache: { key: string; list: VarInfo[]; byName: Map<string, VarInfo> } | null = null;
function madeNow() {
  const items = app.mod.items;
  const key = app.mod.id + '|' + items.map(i => `${i.type}\0${i.key}\0${i.title}\0${i.class ?? ''}\0${i.count ?? ''}`).join('|');
  if (madeCache && madeCache.key === key) return madeCache;
  const list: VarInfo[] = items.flatMap(it => typeById(it.type)?.memory?.(it, app.mod) ?? []).map(v => ({ name: v.name, type: v.type, value: v.value, description: v.description, mine: true }));
  madeCache = { key, list, byName: new Map(list.map(v => [v.name, v])) };
  return madeCache;
}

export const vars = {
  get all(): VarInfo[] {
    const mine = app.mod.variables.map(v => ({ ...v, mine: true }));
    const facts = warFacts().filter(f => !f.game).map(f => ({ name: f.name, type: f.type, value: f.type === 'Boolean' ? 'False' : f.type === 'String' ? '' : '0', description: f.description, mine: true }));
    const game = storyVariables().map(v => ({ name: v.name, type: v.type, value: v.value, description: v.description, mine: false }));
    const made = madeNow().list.filter(v => !mine.some(m => m.name === v.name));
    return [...mine, ...facts, ...made, ...game];
  },
  find(name: string): VarInfo | undefined {
    if (app.mod.variables.some(v => v.name === name)) return { ...app.mod.variables.find(v => v.name === name)!, mine: true };
    const f = factsNow().byName.get(name);
    if (f?.game) return app.index?.variables.find(v => v.name === name) && { ...app.index!.variables.find(v => v.name === name)!, mine: false };
    if (f) return { name: f.name, type: f.type, value: f.type === 'Boolean' ? 'False' : f.type === 'String' ? '' : '0', description: f.description, mine: true };
    const made = madeNow().byName.get(name);
    if (made) return made;
    return app.index?.variables.find(v => v.name === name) && { ...app.index!.variables.find(v => v.name === name)!, mine: false };
  },
};

/** "RiziaDLC.Resources_Budget" -> "Resources Budget"; "HugoVisits.TrustedHugo" -> "Trusted Hugo"; a war fact by its meaning. */
export function friendly(name: string): string {
  if (name.includes('War')) { const f = factsNow().byName.get(name); if (f) return f.label; }
  // The story's turn, and the memory items that remember a signed decree (lib/signed.ts), by what they mean.
  if (/^[A-Za-z_]\w*Setup\.CurrentTurn$/.test(name)) return 'Turn number';
  const signed = /^[A-Za-z_]\w*\.Signed_(\w+)$/.exec(name);
  if (signed && app.mod.variables.some(v => v.name === name)) {
    const e = dxFor(app.mod.pack)?.entities.find(x => x.file === 'DecreeData' && x.name === signed[1]);
    if (e) return `Decree signed: ${recordTitle(e)}`;
  }
  const short = name.includes('.') ? name.slice(name.indexOf('.') + 1) : name;
  return short.replace(/_/g, ' ').replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/\s+/g, ' ').trim();
}
