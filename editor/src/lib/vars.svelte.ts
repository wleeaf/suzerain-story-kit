// Everything a rule or change can refer to: the mod's memory and the game's values, with friendly labels.
import { app } from './state.svelte.ts';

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

export const vars = {
  get all(): VarInfo[] {
    const mine = app.mod.variables.map(v => ({ ...v, mine: true }));
    const game = storyVariables().map(v => ({ name: v.name, type: v.type, value: v.value, description: v.description, mine: false }));
    return [...mine, ...game];
  },
  find(name: string): VarInfo | undefined {
    return app.mod.variables.find(v => v.name === name) ? { ...app.mod.variables.find(v => v.name === name)!, mine: true }
      : app.index?.variables.find(v => v.name === name) && { ...app.index!.variables.find(v => v.name === name)!, mine: false };
  },
};

/** "RiziaDLC.Resources_Budget" -> "Resources Budget"; "HugoVisits.TrustedHugo" -> "Trusted Hugo". */
export function friendly(name: string): string {
  const short = name.includes('.') ? name.slice(name.indexOf('.') + 1) : name;
  return short.replace(/_/g, ' ').replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/\s+/g, ' ').trim();
}
