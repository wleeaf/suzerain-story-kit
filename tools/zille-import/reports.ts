// The General Staff's after-action dispatch (AfterAction.FullReport), written by the 3.1 mod's own code for the phase as
// it ended: the interpreter runs it on a set outcome. The kit's reports hold one fixed text, so the port keeps the
// dispatch for two outcomes of Phase I (Zille taken along the main supply line; nothing taken) as the operation's win
// and lose reports. The dispatch that changes with the losses, the plan and the earlier phases is a gap of the kit
// (docs/zille-port.md, F10).
import { CsMap, EnumVal, TypeRef, Unsup } from './interp.ts';
import type { Zille31 } from './zille31.ts';

export interface Dispatch { outcome: 'won' | 'lost'; text: string; assumed: string }

export function phaseOneDispatches(z: Zille31, mainLine: string[]): { dispatches: Dispatch[]; problems: string[] } {
  const it = z.interp;
  const state = new Map<string, any>();
  const get = (d: any) => (a: any[]) => state.has(a[0]) ? state.get(a[0]) : d;
  Object.assign(it.intercepts, {
    'Variables.GetBool': get(false), 'Variables.GetInt': get(0), 'Variables.GetString': get(''), 'Variables.GetFloat': get(0),
    'Variables.Set': (a: any[]) => { state.set(a[0], a[1]); return null; },
  });
  const str = (cls: string, m: string, args: any[]) => it.runStatic(cls, m, args) as string;
  const problems: string[] = [];
  const dispatches: Dispatch[] = [];
  const before: CsMap = it.runStatic('ZilleCampaign', 'CurrentOwners', []);
  const info = it.runStatic('ZilleCampaign', 'Info', [new EnumVal('Objective', 'Harbor')]);
  const cls = it.classes.get('AfterAction')!;
  for (const outcome of ['won', 'lost'] as const) {
    state.clear();
    const after = new CsMap();
    for (const [k, v] of before) after.set(k, v);
    const taken = outcome === 'won' ? mainLine.filter(t => before.get(t) === false) : [];
    for (const t of taken) after.set(t, true);
    const enc = (m: CsMap) => `P:${[...m].filter(([, p]) => p).map(([k]) => k).join(',')}|E:${[...m].filter(([, p]) => !p).map(([k]) => k).join(',')}`;
    state.set(prop(z, 'ZilleCampaign', 'VarOwnersAtStart'), enc(before));
    state.set(prop(z, 'ZilleCampaign', 'VarOwners'), enc(after));
    state.set(prop(z, 'ZilleCampaign', 'VarCurrentOp'), '1:Harbor:1');
    state.set(str('ZilleCampaign', 'EnemyDeadVar', [1]), 9);
    state.set(str('ZilleCampaign', 'PlayerDeadVar', [1]), 4);
    if (outcome === 'won') state.set(str('ZilleOperation', 'CapturedVar', ['Zille']), true);
    try {
      const a = it.runStatic('AfterAction', 'Compute', [1, before, after]);
      const text = it.callMethod(cls, cls.members.get('FullReport')!, a, [info, outcome === 'won'], {}, false) as string;
      dispatches.push({ outcome, text, assumed: `Phase I against Zille, the direct assault (no War Council orders), ${taken.length ? `tiles ${taken.join(', ')} taken` : 'no ground taken'}, 4 Rizian and 9 Wehzek units lost` });
    } catch (e) {
      if (!(e instanceof Unsup)) throw e;
      problems.push(`the ${outcome} dispatch could not be written: ${e.what} (${e.trail.join(' < ')})`);
    }
  }
  return { dispatches, problems };
}

const prop = (z: Zille31, cls: string, name: string): string => z.interp.member(new TypeRef(cls), name);
