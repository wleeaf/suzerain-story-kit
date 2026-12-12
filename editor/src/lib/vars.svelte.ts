// Everything a rule or change can refer to: the mod's memory and the game's values, with friendly labels.
import { app } from './state.svelte.ts';

export interface VarInfo { name: string; type: string; value: string; description: string; mine: boolean }

export const vars = {
  get all(): VarInfo[] {
    const mine = app.mod.variables.map(v => ({ ...v, mine: true }));
    const game = (app.index?.variables ?? []).map(v => ({ name: v.name, type: v.type, value: v.value, description: v.description, mine: false }));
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
