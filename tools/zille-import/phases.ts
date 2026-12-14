// The war's phases as the port keeps them (stage 12): texts 3.1 built over the phases fought (Front.All, Front.Of) read
// them from what the operation keeps for each phase.
//
// 3.1 kept each phase's aim, result, gains and losses in memory items per phase (ZilleCampaign.AimVar(k), GainedVar(k)…)
// and read them back as Front.Phase objects. The port's War Council facts say the same of the last phase (its aim, won,
// each place gained or lost in it); the operation keeps them for each phase (the war operation's "What each phase
// keeps": Item_P1, Item_P2, Item_P3, and a kept flag per phase). A Front.Phase is then an object of the translator
// whose fields are read from those copies, and Front.All the list of the three, each while its phase was played. A text
// joined over Front.All becomes a group of parts told for each phase: the phase being told reads the kept items by
// their own names, which the group reads as that phase left them.
import { Instance, EnumVal, TypeRef, type Interp } from './interp.ts';
import { Sym, choice, lift, countRule, or, not, type Hooks, type Tr } from './csx.ts';
import { keptName, phaseRecord } from '../../editor/src/lib/types/warop.ts';
import type { Item, Mod } from '../../editor/src/lib/model.ts';
import { SEQUENCE } from './dispatch.ts';

const sym = (k: 'b' | 'n' | 's', e: string) => Object.assign(new Sym(k), { e });

export interface PhaseVoc {
  /** The War Council's facts on the last phase. */
  lastWon: string; lastObjective: string; lastAim: string;
  gained(place: string): string; lostNow(place: string): string;
  /** The aims a phase can have, as 3.1 names them ("Zille", "Isor and Nanta"). */
  aims: string[];
  /** The places a phase can gain or lose: the Zille cities, then the Rizian towns. */
  places: string[];
}

/** The items the operation keeps for each phase, so its phases can be read back as Front.Phase objects. */
export function phaseKeeps(v: PhaseVoc): string[] {
  return [v.lastWon, v.lastObjective, v.lastAim, ...v.places.map(v.gained), ...v.places.map(v.lostNow)];
}

export function phaseHooks(it: Interp, mod: Mod, op: Item, v: PhaseVoc) {
  const rec = phaseRecord(mod, op.key);
  if (!rec) throw new Error('the operation keeps nothing');
  const cls = it.classes.get('Front.Phase') ?? it.classes.get('Phase');
  if (!cls) throw new Error('Front.Phase not found');
  const flag = (j: number) => `${rec.keptFlag}${j} == true`;
  /** Phase j as it was kept, or the phase being told (its items by their own names, its number the phases played). */
  const phase = (j: number | 'loop') => {
    const n = (x: string) => j === 'loop' ? x : keptName(x, j);
    const p = new Instance(cls);
    const k = j === 'loop' ? sym('n', rec.played) : j;
    p.fields.set('K', k); p.fields.set('Number', k);
    p.fields.set('Objective', choice(SEQUENCE.map(o => ({ when: `${n(v.lastObjective)} == "${o}"`, v: new EnumVal('Objective', o) })), new EnumVal('Objective', 'Harbor')));
    p.fields.set('Aim', choice(v.aims.map(a => ({ when: `${n(v.lastAim)} == "${a}"`, v: a })), ''));
    p.fields.set('Won', sym('b', `${n(v.lastWon)} == true`));
    const list = (f: (c: string) => string) => Object.assign(new Sym('list'), { items: v.places.map(c => ({ v: c, when: `${n(f(c))} == true` })) });
    p.fields.set('Gained', list(v.gained));
    p.fields.set('Lost', list(v.lostNow));
    return p;
  };
  const js = Array.from({ length: rec.phases }, (_, i) => i + 1);
  const all = () => Object.assign(new Sym('list'), { items: js.map(j => ({ v: phase(j), when: flag(j) })), phases: { op: op.key, loop: () => phase('loop') } });
  /** A function of a small whole number read from the game (a phase's number): its value for each number. */
  const perNumber = (cls0: string, fn: string, values: number[]) => ([x, ...rest]: any[], t: Tr) => {
    const run = (k: number) => t.callValue(t.method(cls0, fn), [k, ...rest]);
    if (x instanceof Sym && x.k === 'c') return lift([x], ([y]) => perNumber(cls0, fn, values)([y, ...rest], t));
    if (!(x instanceof Sym)) return run(x);
    if (x.k !== 'n') t.fail(`${cls0}.${fn} of a value read from the game that isn’t a number`);
    return choice(values.slice(0, -1).map(k => ({ when: `${x.e} == ${k}`, v: run(k) })), run(values.at(-1)!));
  };
  const leaves: Hooks['leaves'] = {
    'Front.All': () => all(),
    'Front.Fought': () => Object.assign(new Sym('count'), { items: js.map(j => ({ when: flag(j) })) }),
    'Front.LastPhase': () => choice([...js].reverse().map(j => ({ when: flag(j), v: phase(j) })), null),
  };
  const calls: Hooks['calls'] = {
    'Front.Of': ([k], t) => typeof k === 'number' && js.includes(k) ? choice([{ when: flag(k), v: phase(k) }], null) : typeof k === 'number' ? null : t.fail('Front.Of of a value read from the game'),
    // "Phase II": the phase being told shows its number in Roman numerals
    'ZilleCampaign.Roman': ([k], t) => k instanceof Sym ? (k.k === 'n' && /^[\w.]+$/.test(k.e) ? `{${k.e}:R}` : t.fail('Roman numerals of a value read from the game')) : it.runStatic('ZilleCampaign', 'Roman', [k]),
    'ZilleCampaign.PhaseWords': perNumber('ZilleCampaign', 'PhaseWords', js),
    'ZilleCampaign.PhaseName': perNumber('ZilleCampaign', 'PhaseName', js),
  };
  return { leaves, calls, phase, rec };
}

/** The phase number read from the game a function takes, for each of its values (NewsWire.MonthsOfWar). */
export function perValue(name: string, values: number[]) {
  const [c, f] = name.split('.');
  return ([x, ...rest]: any[], t: Tr) => {
    const run = (k: number) => t.callValue(t.method(c, f), [k, ...rest]);
    if (x instanceof Sym && x.k === 'c') return lift([x], ([y]) => perValue(name, values)([y, ...rest], t));
    if (!(x instanceof Sym)) return run(x);
    if (x.k !== 'n') t.fail(`${name} of a value read from the game that isn’t a number`);
    return choice(values.slice(0, -1).map(k => ({ when: `${x.e} <= ${k}`, v: run(k) })), run(values.at(-1)!));
  };
}
void TypeRef;

// ---------------------------------------------------------------- the papers and the embassies on each phase
// 3.1 read the phase just fought (NewsWire.ReadPhase: a PhaseNews over the AfterAction of the map) and printed each paper's
// piece from it. Here a PhaseNews is an object of the translator whose fields are the port's facts on the last phase
// (the War Council's and the dispatch's), and its AfterAction one whose lists are the places gained and lost in it.

export interface PaperVoc {
  zille: string[]; rizian: string[];
  captured(c: string): string; gained(c: string): string; lostNow(c: string): string; lostEver(c: string): string;
  lastAim: string; portsAim: string; lastObjective: string; lastWon: string; lastResult: string; gainedAny: string; lostAny: string;
  nextAim: string; navy: string; aims: string[]; bombard: string; landed: string; phaseObjective(p: number): string; townsOf(o: string): string[];
  tilesTaken: string; tilesLost: string; phaseOur: string; phaseEnemy: string;
  /** The dispatch's facts (dispatch.ts): Liberated, Took, OurMen, EnemyMen, Tries, WonBack. */
  dispatch(n: string): string;
  /** Rules read through the translator: the strait closed now, the war's supply tier. */
  straitClosed: string; defeated: string; tier: any;
}

export function paperHooks(it: Interp, v: PaperVoc, keptGained: (place: string, j: number) => string) {
  const B = (e: string) => sym('b', e), N = (e: string) => sym('n', e), S = (e: string) => sym('s', e);
  const list = (cs: string[], rule: (c: string) => string) => Object.assign(new Sym('list'), { items: cs.map(c => ({ v: c, when: rule(c) })).filter(x => x.when !== 'false') });
  const inAim = (c: string) => `(${v.lastAim} == "${c}"${['Isor', 'Nanta'].includes(c) ? ` || ${v.lastAim} == "${v.portsAim}"` : ''})`;
  const aimTowns = (c: string) => `(${SEQUENCE.filter(o => v.townsOf(o).includes(c)).map(o => `${v.lastObjective} == "${o}"`).join(' || ') || 'false'})`;
  const g = (c: string) => `${v.gained(c)} == true`, l = (c: string) => `${v.lostNow(c)} == true`;
  /** An aim's name read from memory: one of the names an aim can have, so a text can test and capitalize it. */
  const aimOf = (name: string, none: any) => choice(v.aims.map(a => ({ when: `${name} == "${a}"`, v: a })), none);
  // the aim of a phase fought: always one of them (the last when none of the others)
  const aimFought = (name: string) => choice(v.aims.slice(0, -1).map(a => ({ when: `${name} == "${a}"`, v: a })), v.aims.at(-1));
  const aaCls = it.classes.get('AfterAction')!;
  const pnCls = it.classes.get('NewsWire.PhaseNews') ?? it.classes.get('PhaseNews');
  if (!pnCls) throw new Error('NewsWire.PhaseNews not found');
  const info = (o: string) => it.runStatic('ZilleCampaign', 'Info', [new EnumVal('Objective', o)]);
  const objective = () => choice(SEQUENCE.slice(1).map(o => ({ when: `${v.lastObjective} == "${o}"`, v: new EnumVal('Objective', o) })), new EnumVal('Objective', SEQUENCE[0]));
  /** The phase just fought (phase k), as AfterAction kept it. */
  const after = (k: number, headline: (a: Instance) => any) => {
    const a = new Instance(aaCls);
    const f = (n: string, x: any) => a.fields.set(n, x);
    f('K', k); f('EnemyDead', N(v.phaseEnemy)); f('PlayerDead', N(v.phaseOur)); f('TilesGained', N(v.tilesTaken)); f('TilesLost', N(v.tilesLost));
    f('CitiesTaken', list(v.zille, g)); f('CitiesLost', list(v.zille, l)); f('CitiesRetaken', list(v.rizian, g));
    f('EnemyCitiesLeft', list(v.zille, c => `${v.captured(c)} == false`));
    f('AimStart', list(v.zille, inAim)); f('AimTaken', list(v.zille, c => `${inAim(c)} && ${g(c)}`)); f('AimMissed', list(v.zille, c => `${inAim(c)} && ${v.gained(c)} == false`));
    f('Extra', list(v.zille, c => `!${inAim(c)} && ${g(c)}`)); f('Gained', list([...v.zille, ...v.rizian], g));
    f('BackLost', list(v.zille, l)); f('OwnLost', list(v.rizian, l)); f('AimLost', list(v.zille, c => `${aimTowns(c)} && ${l(c)}`));
    f('Won', B(`${v.lastWon} == true`)); f('Partial', B(`${v.lastResult} == "partial"`)); f('Gain', B(`${v.gainedAny} == true`)); f('Loss', B(`${v.lostAny} == true`));
    f('AimName', aimFought(v.lastAim)); f('AimId', objective());
    f('Headline', headline(a));
    return a;
  };
  const news = (k: number, headline: (a: Instance) => any) => {
    const a = after(k, headline);
    const x = new Instance(pnCls);
    const f = (n: string, y: any) => x.fields.set(n, y);
    const lib = `${v.dispatch('Liberated')} == true`;
    const defeated = k >= 3 ? `!(${lib})` : v.defeated;
    const final = k >= 3 ? 'true' : `${lib} || ${defeated}`;
    const zh = `${v.captured('Zille')} == true`;
    const bool = (r: string) => r === 'true' ? true : r === 'false' ? false : B(r);
    f('K', k); f('P', k); f('A', a); f('Info', choice(SEQUENCE.slice(1).map(o => ({ when: `${v.lastObjective} == "${o}"`, v: info(o) })), info(SEQUENCE[0])));
    f('Target', aimFought(v.lastAim)); f('Tier', v.tier);
    f('Liberated', B(lib)); f('ZilleHeld', B(zh)); f('Final', bool(final)); f('Divided', B(`(${defeated}) && ${zh}`)); f('Lost', B(`(${defeated}) && !(${zh})`));
    f('Cost', choice([{ when: `${v.phaseOur} <= 1`, v: 0 }, { when: `${v.phaseOur} <= 3`, v: 1 }], 2));
    f('Tries', choice([{ when: `${v.dispatch('Tries')} == "3"`, v: 3 }, { when: `${v.dispatch('Tries')} == "2"`, v: 2 }], 1));
    f('WonBack', B(`${v.dispatch('WonBack')} == true`));
    f('PrevExists', k >= 2); f('PrevPhase', k - 1); f('Held', false);
    f('PrevGain', k >= 2 ? B([...v.zille, ...v.rizian].map(c => `${keptGained(c, k - 1)} == true`).join(' || ')) : false);
    // the phases fought against the city of Zille, this one included (3.1 counted them in the history)
    const harbor = Array.from({ length: k }, (_, i) => `${v.phaseObjective(i + 1)} == "Harbor"`);
    f('HarborTries', choice(Array.from({ length: k - 1 }, (_, i) => k - i).map(n => ({ when: countRule(harbor, '>=', n), v: n })), 1));
    f('HarborEverWon', B(`${zh} || ${v.lostEver('Zille')} == true`));
    f('Landed', k >= 2 ? N(v.landed) : 0);
    f('Censored', B('ZilleWar.Decree_WarCensorship == true'));
    f('StraitShut', B(`${v.straitClosed} || ${v.navy} == "Strait"`));
    f('Next', choice([{ when: final, v: null }], aimOf(v.nextAim, null)));
    // the War Council's orders for the phase: a barrage before it, the fleet's station
    const oc = it.classes.get('WarCouncil.Orders') ?? it.classes.get('Orders');
    if (oc) { const o = new Instance(oc); o.fields.set('Bombard', B(`${v.bombard} == true`)); o.fields.set('Navy', S(v.navy)); f('O', o); }
    return x;
  };
  const calls: Hooks['calls'] = {
    // what the phase won, in words, and the men lost (the dispatch's facts)
    'AfterAction.TookWords': ([places], t) => {
      if (!places) return `{${v.dispatch('Took')}}`;
      // as places ("took the city of Zille and won back Mave Nortus"): a city won back was Rizian before (lost since)
      const fresh = list(v.zille, c => `${g(c)} && ${v.lostEver(c)} == false`);
      const back = list([...v.zille, ...v.rizian], c => v.zille.includes(c) ? `${g(c)} && ${v.lostEver(c)} == true` : g(c));
      const P = (x: any) => { const s0 = t.h.calls!['AfterAction.Places']([x], t); return typeof s0 === 'string' ? s0 : t.shown(s0) ?? t.fail('places in words'); };
      const any = (x: Sym) => or(...x.items.map(i => i.when));
      return choice([{ when: not(any(fresh)), v: `won back ${P(back)}` }, { when: not(any(back)), v: `took ${P(fresh)}` }], `took ${P(fresh)} and won back ${P(back)}`);
    },
    'AfterAction.Men': ([units, salt], t) => !(units instanceof Sym) ? t.fail('men of a number of the mod') : salt === 7 ? S(v.dispatch('OurMen')) : salt === 13 ? S(v.dispatch('EnemyMen')) : t.fail('men of another count'),
  };
  return { news, calls };
}
