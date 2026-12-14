// The General Staff's after-action dispatch (AfterAction.FullReport), written by the 3.1 mod's own code for the phase as
// it ended: the interpreter runs it on a set outcome. The kit's reports hold one fixed text (with versions by rule), so
// the port keeps the dispatch for two outcomes (the aim taken along the main supply line; nothing taken) of every phase
// against every aim it can have then. The dispatch that changes with the losses, the plan and the earlier phases is a
// gap of the kit (docs/zille-port.md, F10).
import { CsMap, EnumVal, Instance, TypeRef, Unsup } from './interp.ts';
import type { Zille31 } from './zille31.ts';

export interface Dispatch { outcome: 'won' | 'lost'; text: string; assumed: string; phase: number; objective: string }

/** The aims in the order the campaign takes them (ZilleCampaign.Sequence). */
export const SEQUENCE = ['Harbor', 'Wall', 'Ports'] as const;

/**
 * Every dispatch a phase can end with: phase p fights the aim after those already taken (so phase 2 fights the wall if
 * Zille fell in phase 1, or Zille again if it held), each won (the aim's towns and its main supply line taken) or lost
 * (no ground taken).
 */
export function campaignDispatches(z: Zille31): { dispatches: Dispatch[]; problems: string[]; lines: Record<string, string[]> } {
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
  const lines: Record<string, string[]> = {};
  const cls = it.classes.get('AfterAction')!;
  const enc = (m: CsMap) => `P:${[...m].filter(([, p]) => p).map(([k]) => k).join(',')}|E:${[...m].filter(([, p]) => !p).map(([k]) => k).join(',')}`;
  const copy = (m: CsMap) => { const c = new CsMap(); for (const [k, v] of m) c.set(k, v); return c; };

  // The map before each aim, when the aims before it were taken; and the aim taken.
  const start: CsMap = it.runStatic('ZilleCampaign', 'CurrentOwners', []);
  const before: CsMap[] = [], after: CsMap[] = [], taken: string[][] = [];
  let owners = copy(start);
  for (const o of SEQUENCE) {
    state.clear();
    state.set(prop(z, 'ZilleCampaign', 'VarOwners'), enc(owners));
    const info = it.runStatic('ZilleCampaign', 'Info', [new EnumVal('Objective', o)]);
    const target: string = it.runStatic('ZilleCampaign', 'FocusTile', [info, owners]);
    const plan = it.runStatic('Plan', 'Compute', [owners, target]) as Instance;
    const sl = (plan.fields.get('SupplyLines') as string[][]).map(l => [...l]);
    const line = sl.find(l => l.at(-1) === target) ?? sl[0] ?? [];
    lines[o] = line;
    const towns = [...it.member(info, 'Towns')].map((t: string) => it.runStatic('ZilleCampaign', 'TownTile', [t]) as string);
    const won = copy(owners);
    const got = [...line, ...towns].filter(t => won.get(t) === false);
    for (const t of got) won.set(t, true);
    before.push(owners); after.push(won); taken.push(got);
    owners = won;
  }

  for (let phase = 1; phase <= 3; phase++) {
    for (let i = 0; i < Math.min(phase, SEQUENCE.length); i++) {
      const o = SEQUENCE[i];
      const info = it.runStatic('ZilleCampaign', 'Info', [new EnumVal('Objective', o)]);
      const towns: string[] = [...it.member(info, 'Towns')];
      for (const outcome of ['won', 'lost'] as const) {
        state.clear();
        const b = before[i], a = outcome === 'won' ? after[i] : copy(b);
        // The phases before: the aims before this one taken, then this one missed until now.
        const hist = [...SEQUENCE.slice(0, i).map(x => `${x}:won`), ...Array(phase - 1 - i).fill(`${o}:lost`)];
        state.set(prop(z, 'ZilleCampaign', 'VarHistory'), hist.join(';'));
        state.set(prop(z, 'ZilleCampaign', 'VarOwnersAtStart'), enc(b));
        state.set(prop(z, 'ZilleCampaign', 'VarOwners'), enc(a));
        state.set(prop(z, 'ZilleCampaign', 'VarCurrentOp'), `${phase}:${o}:${phase}`);
        state.set(prop(z, 'ZilleCampaign', 'VarOpsDone'), phase - 1);
        state.set(str('ZilleCampaign', 'EnemyDeadVar', [phase]), 9);
        state.set(str('ZilleCampaign', 'PlayerDeadVar', [phase]), 4);
        for (let j = 0; j < i; j++) for (const t of it.member(it.runStatic('ZilleCampaign', 'Info', [new EnumVal('Objective', SEQUENCE[j])]), 'Towns')) state.set(str('ZilleOperation', 'CapturedVar', [t]), true);
        if (outcome === 'won') for (const t of towns) state.set(str('ZilleOperation', 'CapturedVar', [t]), true);
        try {
          const aa = it.runStatic('AfterAction', 'Compute', [phase, b, a]);
          const text = it.callMethod(cls, cls.members.get('FullReport')!, aa, [info, outcome === 'won'], {}, false) as string;
          dispatches.push({ outcome, phase, objective: o, text,
            assumed: `phase ${phase} against ${towns.join(' and ')}${i ? ` after ${SEQUENCE.slice(0, i).join(', ')} won` : ''}${phase - 1 - i > 0 ? ` and ${phase - 1 - i} phase(s) missed` : ''}, ${outcome === 'won' ? `tiles ${taken[i].join(', ')} taken` : 'no ground taken'}, 4 Rizian and 9 Wehzek units lost` });
        } catch (e) {
          if (!(e instanceof Unsup)) throw e;
          problems.push(`the phase ${phase} ${o} ${outcome} dispatch could not be written: ${e.what} (${e.trail.join(' < ')})`);
        }
      }
    }
  }
  return { dispatches, problems, lines };
}

const prop = (z: Zille31, cls: string, name: string): string => z.interp.member(new TypeRef(cls), name);
