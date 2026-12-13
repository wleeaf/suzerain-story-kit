// Phase I of Operation Northern Crown as the 3.1 mod set it up (ZilleOperation.BuildWarOperation): the mod's own
// planning code (Plan.Compute, Garrison.Build, Garrison.Fleet, DefenceType) run in the interpreter on the war's opening
// state, once for each garrison tier of the strength meter. The tile rules BuildWarOperation applies itself (forts,
// anti-air, coastal guns, deployment, border) are restated here; the line numbers say where.
import { EnumVal, Instance, Rec, TypeRef, Unsup } from './interp.ts';
import type { Zille31 } from './zille31.ts';

/** The 4.0 unit types the 3.1 code picked from vanilla Operation_1 by name (UnitTypes.FromVanilla). */
export const UNITS = { Infantry: 'LandUnit_Infantry', Tank: 'LandUnit_Armor', Militia: 'LandUnit_Militia', Ship: 'NavalUnit_MilitaryShip',
  EnemyCityTemplate: 'City_Ziqes', PlayerCityTemplate: 'City_FortAles' };
/** Strength meter values standing for each tier (ZilleCampaign.Tier), and the rule that picks the tier. */
export const TIERS = [
  { tier: 'Strong', strength: 8, when: 'ZilleWar.War_Zille_Strength >= 8 || ZilleWar.War_Zille_Strength <= 0' },
  { tier: 'Default', strength: 7, when: 'ZilleWar.War_Zille_Strength >= 6' },
  { tier: 'Strained', strength: 5, when: 'ZilleWar.War_Zille_Strength >= 4' },
  { tier: 'Starved', strength: 3, when: '' },
];

export interface PhaseBoard {
  target: string;
  tiles: { name: string; type: string; ground: string; owner: 'Player' | 'Enemy' | 'EmptySea'; fort: number; defence: string; flags: string[] }[];
  supplyLines: string[][];
  layouts: { tier: string; when: string; units: { tile: string; unit: string; side: 'Enemy' }[] }[];
  cities: { town: string; tile: string; side: 'Player' | 'Enemy' }[];
  problems: string[];
}

export function phaseOneBoard(z: Zille31): PhaseBoard {
  const it = z.interp;
  const state = new Map<string, any>();
  const problems: string[] = [];
  const get = (d: any) => (a: any[]) => state.has(a[0]) ? state.get(a[0]) : d;
  Object.assign(it.intercepts, {
    'Variables.GetBool': get(false), 'Variables.GetInt': get(0), 'Variables.GetString': get(''), 'Variables.GetFloat': get(0),
    'Variables.Set': (a: any[]) => { state.set(a[0], a[1]); return null; },
  });
  const run = (cls: string, m: string, args: any[] = []) => it.runStatic(cls, m, args);
  const prop = (cls: string, name: string) => it.member(new TypeRef(cls), name);

  const owners: Map<string, boolean> = run('ZilleCampaign', 'CurrentOwners');
  const objective = prop('ZilleCampaign', 'NextObjective');
  const info = run('ZilleCampaign', 'Info', [objective]);
  const target: string = run('ZilleCampaign', 'FocusTile', [info, owners]);
  const plan = run('Plan', 'Compute', [owners, target]) as Instance;
  const set = (k: string) => [...(plan.fields.get(k) as Set<string>)];
  const front = new Set(set('Front')), wall = new Set(set('Wall')), deployment = new Set(set('Deployment'));
  const supplyLines = (plan.fields.get('SupplyLines') as string[][]).map(l => [...l]);
  const ut = new Rec('UnitTypes', [], {}, { ...UNITS, EnemyBasic: UNITS.Infantry, EnemyStrong: UNITS.Tank });

  const spec = z.interp.statics.get('ZilleData.Tiles')!.v as Rec[];
  const towns = z.interp.statics.get('ZilleData.Towns')!.v as Rec[];
  const P = (n: string) => owners.get(n) === true, E = (n: string) => owners.get(n) === false;
  // ZilleOperation.cs:244-262 (no council orders before the first phase: no barrage, breach, landing or silenced guns)
  const tiles = spec.map(r => {
    const t = r.props;
    const land = t.Type === 'Land';
    const def = run('ZilleOperation', 'DefenceType', [r]) as EnumVal;
    const flags: string[] = [];
    if (deployment.has(t.Name)) flags.push('deployment');
    if (front.has(t.Name)) flags.push('border');
    if (t.Shore) flags.push('shore');
    if (t.Town === 'Zille' && E(t.Name)) flags.push('antiAir');
    if ((t.Town === 'Zille' || t.Town === 'Nanta') && E(t.Name)) flags.push('coastalArtillery');
    return {
      name: t.Name as string, type: t.Type as string, ground: t.Mountain ? 'Mountain' : 'Default',
      owner: (!land ? 'EmptySea' : P(t.Name) ? 'Player' : 'Enemy') as 'Player' | 'Enemy' | 'EmptySea',
      fort: t.Fort && P(t.Name) ? 2 : wall.has(t.Name) ? 1 : 0, defence: def.name, flags,
    };
  });

  const layouts: PhaseBoard['layouts'] = [];
  for (const tr of TIERS) {
    state.set('ZilleWar.War_Zille_Strength', tr.strength);
    const tier = prop('ZilleCampaign', 'Tier');
    if (tier !== tr.tier) problems.push(`strength ${tr.strength} reads as tier ${tier}, not ${tr.tier}`);
    const garrison = run('Garrison', 'Build', [owners, plan, target, ut, null]) as any[];
    let ships = 0;
    try { ships = prop('ZilleCampaign', 'EnemyShips'); }
    catch (e) {
      if (!(e instanceof Unsup)) throw e;
      // ZilleCampaign.EnemyShips with no supply-war levers pulled and no fleet orders
      ships = { Strong: 3, Default: 3, Strained: 2, Starved: 1 }[tr.tier]!;
      problems.push(`enemy ships worked out by hand for ${tr.tier} (${e.what})`);
    }
    const fleet = run('Garrison', 'Fleet', [owners, plan, ships]) as string[];
    layouts.push({ tier: tr.tier, when: tr.when, units: [
      ...garrison.map(g => ({ tile: g.items[0] as string, unit: g.items[1] as string, side: 'Enemy' as const })),
      ...fleet.map(s => ({ tile: s, unit: UNITS.Ship, side: 'Enemy' as const })),
    ] });
  }
  const cities = towns.filter(t => t.props.Role === 'city' && t.props.Tile).map(t => ({ town: t.props.Name as string, tile: t.props.Tile as string, side: (E(t.props.Tile) ? 'Enemy' : 'Player') as 'Player' | 'Enemy' }));
  return { target, tiles, supplyLines, layouts, cities, problems };
}
