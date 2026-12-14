// The General Staff's after-action dispatch (AfterAction.FullReport, AfterAction.cs), as a text made of parts that
// changes with the phase played.
//
// 3.1 wrote the dispatch at a phase's end from the map, the losses, the War Council's orders and the earlier phases:
// about 150 sentences in a dozen methods, each picked by C# branches and joined into paragraphs whose order differs by
// phase. The kit has the same pieces as standard parts: a report's text made of parts, each part its first choice whose
// rule holds, written once when the phase ends; facts for the values a sentence shows (lists of cities, "has" or
// "have", the losses in men); and war facts for the phase as fought (tiles taken and lost, both sides' losses).
//
// The sentences are read from the 3.1 code, never copied by hand: each sentence's method (or the expression of the
// sentence inside it) is run in the interpreter once for every combination of the things it branches on, with the
// values it shows replaced by markers. The texts that come out are grouped, and each text's rule is the combinations
// that give it, simplified (a thing whose every value gives the same text is left out of the rule).
import { Env, EnumVal, Instance, TypeRef, Unsup, type ClassInfo } from './interp.ts';
import type { Expr, Stmt } from './cs.ts';
import type { Zille31 } from './zille31.ts';
import type { TextChoice, TextPart } from '../../editor/src/lib/textvariants.ts';

/** The names the dispatch's rules read: the port's memory items, by what they mean. */
export interface Voc {
  zille: string[]; rizian: string[];
  captured(c: string): string; gained(c: string): string; lostNow(c: string): string; lostEver(c: string): string; startHeld(c: string): string; occ(t: string): string;
  aimOf(o: string): string; townsOf(o: string): string[];
  lastAim: string; lastObjective: string; lastResult: string; lastPart: string; extraList: string; lostZList: string; leftList: string; occupied: string;
  lostAny: string; objective: string; phases: string; nextAim: string; phaseObjective(p: number): string;
  tilesTaken: string; tilesLost: string; phaseOur: string; phaseEnemy: string;
  strength: string; landed: string; landedAt: string;
  approach: string; form: string; adapt: string; navy: string; subsOut: string; bombard: string; recalled: string; delegated: string;
  straitClosed: string; allTaken: string; eventFlag(name: string): string;
}

export interface Fact { flag: string; mode: string; rule: string; rows: { value: string; rule: string }[]; otherwise: string; value: string; join: string }

export interface DispatchOut {
  /** Facts the parts read, in order (after the council's). */
  facts: Fact[];
  /** Their memory items and kinds, and the per-phase losses kept when each phase ends. */
  vars: Map<string, 'Boolean' | 'Integer' | 'String'>;
  /** Per phase (1..3): the parts of its dispatch. */
  parts: Map<number, TextPart[]>;
  /** Per phase: the changes its end makes for the dispatch (keep the phase's losses). */
  onEnd: Map<number, string>;
  /** Changes when the next phase is ordered: the event notes told so far. */
  toldOnOrder: string;
  /** What was read: sentence methods run, combinations, choices. */
  stats: { runs: number; choices: number; parts: number; problems: string[] };
}

/** The aims in the order the campaign takes them (ZilleCampaign.Sequence). */
export const SEQUENCE = ['Harbor', 'Wall', 'Ports'] as const;
const SEQ = SEQUENCE;
const D = (n: string) => `ZilleWar.Dispatch_${n}`;

// ---------------------------------------------------------------- enumerating a sentence's branches

interface Dim { name: string; vals: { key: string; rule: string }[] }
type Env1 = Record<string, string>;

/** Rules for the combinations: a cube is, per thing, the values it may have. */
function cubeRule(dims: Dim[], cube: Map<string, Set<string>>): string {
  const and: string[] = [];
  for (const d of dims) {
    const s = cube.get(d.name)!;
    if (s.size === d.vals.length) continue;
    const ors = d.vals.filter(v => s.has(v.key)).map(v => v.rule);
    const nots = d.vals.filter(v => !s.has(v.key)).map(v => v.rule);
    if (ors.some(r => !r.trim())) continue;
    // Most values allowed: say which are not.
    if (nots.length < ors.length) and.push(nots.map(r => `!(${r})`).join(' && '));
    else and.push(ors.length === 1 ? `(${ors[0]})` : `(${ors.map(r => `(${r})`).join(' || ')})`);
  }
  return and.join(' && ') || 'true';
}

/**
 * Runs `run` for every combination of the dims that `ok` allows and returns one choice per text: its rule is the
 * combinations giving it, simplified. Combinations `ok` rules out can never happen, so a rule may cover them.
 */
function enumerate(dims: Dim[], run: (e: Env1) => string, ok: (e: Env1) => boolean, stats: DispatchOut['stats']): TextChoice[] {
  const combos: Env1[] = [{}];
  for (const d of dims) {
    const next: Env1[] = [];
    for (const c of combos) for (const v of d.vals) next.push({ ...c, [d.name]: v.key });
    combos.splice(0, combos.length, ...next);
  }
  const key = (e: Env1) => dims.map(d => e[d.name]).join('|');
  const textOf = new Map<string, string>();
  for (const c of combos) {
    if (!ok(c)) continue;
    stats.runs++;
    textOf.set(key(c), run(c).replace(/\s+/g, ' ').trim());
  }
  const byText = new Map<string, Env1[]>();
  for (const c of combos) { const t = textOf.get(key(c)); if (t === undefined) continue; (byText.get(t) ?? byText.set(t, []).get(t)!).push(c); }
  // A combination is "free" for a text when it gives that text or can't happen.
  const free = (t: string, e: Env1) => { const x = textOf.get(key(e)); return x === undefined || x === t; };
  const choices: TextChoice[] = [];
  for (const [text, list] of byText) {
    if (!text) continue;
    let cubes = list.map(e => new Map(dims.map(d => [d.name, new Set([e[d.name]])])));
    // Widen each cube on one thing at a time while every combination it then covers is free.
    const covers = (cube: Map<string, Set<string>>): Env1[] => {
      let out: Env1[] = [{}];
      for (const d of dims) out = out.flatMap(e => [...cube.get(d.name)!].map(v => ({ ...e, [d.name]: v })));
      return out;
    };
    cubes = cubes.map(c => {
      for (const d of dims) {
        if (c.get(d.name)!.size === d.vals.length) continue;
        const wide = new Map(c); wide.set(d.name, new Set(d.vals.map(v => v.key)));
        if (covers(wide).every(e => free(text, e))) c = wide;
        else for (const v of d.vals) {
          if (c.get(d.name)!.has(v.key)) continue;
          const w = new Map(c); w.set(d.name, new Set([...c.get(d.name)!, v.key]));
          if (covers(w).every(e => free(text, e))) c = w;
        }
      }
      return c;
    });
    // Drop cubes another cube covers.
    const sig = (c: Map<string, Set<string>>) => dims.map(d => [...c.get(d.name)!].sort().join(',')).join('|');
    const uniq = [...new Map(cubes.map(c => [sig(c), c])).values()];
    const kept = uniq.filter((c, i) => !uniq.some((o, j) => j !== i && dims.every(d => [...c.get(d.name)!].every(v => o.get(d.name)!.has(v))) && (sig(o) !== sig(c) || j < i)));
    const rules = kept.map(c => cubeRule(dims, c));
    choices.push({ id: '', rule: rules.includes('true') ? '' : rules.length === 1 ? rules[0] : rules.map(r => `(${r})`).join(' || '), text });
  }
  stats.choices += choices.length;
  // An unconditional choice goes last (it is the "otherwise").
  return [...choices.filter(c => c.rule), ...choices.filter(c => !c.rule)];
}

const B = (name: string, rule: string): Dim => ({ name, vals: [{ key: 'T', rule }, { key: 'F', rule: `!(${rule})` }] });
const is = (e: Env1, n: string) => e[n] === 'T';

// ---------------------------------------------------------------- reading the 3.1 code

function* walk(stmts: Stmt[] | Stmt | null | undefined): Generator<Stmt> {
  if (!stmts) return;
  for (const s of Array.isArray(stmts) ? stmts : [stmts]) {
    yield s;
    switch (s.t) {
      case 'block': yield* walk(s.body); break;
      case 'if': yield* walk(s.a); yield* walk(s.b); break;
      case 'foreach': case 'while': case 'for': yield* walk(s.body); break;
      case 'try': yield* walk(s.body); yield* walk(s.fin); break;
      case 'switch': for (const c of s.cases) yield* walk(c.body); break;
    }
  }
}

export function dispatchParts(z: Zille31, v: Voc): DispatchOut {
  const it = z.interp;
  const cls = it.classes.get('AfterAction')!;
  const stats: DispatchOut['stats'] = { runs: 0, choices: 0, parts: 0, problems: [] };
  const method = (name: string) => cls.members.get(name)!.find(m => m.kind === 'method')!;
  const body = (name: string) => method(name).body as Stmt[];
  const localInit = (m: string, name: string): Expr => {
    for (const s of walk(body(m))) if (s.t === 'var') for (const d of s.decls) if (d.name === name && d.v) return d.v;
    throw new Error(`AfterAction.${m}: no local ${name}`);
  };
  const appended = (m: string, name: string): Expr => {
    for (const s of walk(body(m))) if (s.t === 'expr' && s.e.t === 'assign' && s.e.op === '+=' && s.e.target.t === 'id' && s.e.target.name === name) return s.e.v;
    throw new Error(`AfterAction.${m}: nothing added to ${name}`);
  };
  /** The notes of EventNotes: Note("flag", "text") calls, in order. */
  const notes: { flag: string; text: Expr }[] = [];
  for (const s of walk(body('EventNotes'))) if (s.t === 'expr' && s.e.t === 'call' && s.e.f.t === 'id' && s.e.f.name === 'Note') notes.push({ flag: (s.e.args[0].v as any).v, text: s.e.args[1].v });

  // State the methods read through Variables, and markers for the values a sentence shows.
  const state = new Map<string, any>();
  const get = (d: any) => (a: any[]) => state.has(a[0]) ? state.get(a[0]) : d;
  const keep = { ...it.intercepts };
  const tag = (name: string, xs: string[]) => { const a = [...xs]; Object.defineProperty(a, '__tag', { value: name }); return a; };
  const tagOf = (a: any): string | undefined => a?.__tag;
  const join = (l: string[]) => l.length <= 1 ? l.join('') : l.slice(0, -1).join(', ') + ' and ' + l[l.length - 1];
  const used = new Set<string>();
  const mark = (n: string) => { used.add(n); return `§${n}§`; };
  let realPlans = true, realNavy = true, garrisonMark = false;
  Object.assign(it.intercepts, {
    'Variables.GetBool': get(false), 'Variables.GetInt': get(0), 'Variables.GetString': get(''), 'Variables.GetFloat': get(0),
    'Variables.Set': () => null,
    'AfterAction.Join': (a: any[]) => tagOf(a[0]) ? mark(tagOf(a[0])!) : join(a[0]),
    'AfterAction.Has': (a: any[]) => tagOf(a[0]) ? mark(`${tagOf(a[0])}_Has`) : a[0].length > 1 ? 'have' : 'has',
    'AfterAction.Is': (a: any[]) => tagOf(a[0]) ? mark(`${tagOf(a[0])}_Is`) : a[0].length > 1 ? 'are' : 'is',
    'AfterAction.Places': (a: any[]) => { if (tagOf(a[0]) !== 'Left') throw new Unsup('Places of an untold list'); return mark('LeftPlaces'); },
    'AfterAction.Cap': (a: any[]) => a[0] === '§LeftPlaces§' ? mark('LeftPlacesCap') : a[0].length ? a[0][0].toUpperCase() + a[0].slice(1) : a[0],
    'AfterAction.TookWords': () => mark('Took'),
    'AfterAction.ButNot': () => mark('ButNot'),
    'AfterAction.Men': (a: any[]) => mark(a[1] === 7 ? 'OurMen' : a[1] === 13 ? 'EnemyMen' : 'OpMen'),
    'AfterAction.RearTown': () => mark('Rear'),
    'AfterAction.GarrisonSentence': (a: any[]) => garrisonMark ? '§garrison§' : it.callMethod(cls, [method('GarrisonSentence')], null, a, {}, false),
    'AfterAction.FirstPlan': (a: any[]) => realPlans ? it.callMethod(cls, [method('FirstPlan')], null, a, {}, false) : '',
    'AfterAction.SecondPlan': (a: any[]) => realPlans ? it.callMethod(cls, [method('SecondPlan')], null, a, {}, false) : '',
    'AfterAction.LastPlan': (a: any[]) => realPlans ? it.callMethod(cls, [method('LastPlan')], null, a, {}, false) : '',
    'AfterAction.NavySentence': (a: any[]) => realNavy ? it.callMethod(cls, [method('NavySentence')], null, a, {}, false) : '',
    'ZilleCampaign.OwnersAtStart': () => null,
    'ZilleCampaign.AimName': () => state.get('§nextPlural') ? `${mark('Next')} and x` : mark('Next'),
    'ZilleCampaign.Available': () => [new EnumVal('Objective', state.get('§next') ?? 'Harbor')],
  });
  const K = (c: string, n: string) => it.member(new TypeRef(c), n);
  const S = (c: string, m: string, ...a: any[]) => it.runStatic(c, m, a);
  const ZC = { strength: K('ZilleCampaign', 'VarStrength'), next: K('ZilleCampaign', 'VarNextObjective'), landed: K('PhaseResume', 'VarLanded'), landedAt: K('PhaseResume', 'VarLandedAt'),
    staff: (k: number) => S('ZilleCampaign', 'StaffVar', k) as string, lespia: K('WorldSystems', 'LespiaStraitVar') };
  const info = (o: string) => S('ZilleCampaign', 'Info', new EnumVal('Objective', o));
  const ordersCls = [...it.classes.values()].find(c => c.name.endsWith('Orders') && c.outer === 'WarCouncil') ?? it.classes.get('WarCouncil.Orders') ?? it.classes.get('Orders');
  if (!ordersCls) throw new Error('WarCouncil.Orders not found');
  const orders = (o: Partial<{ Approach: string; Plan: string; Adapt: string; Navy: string; SubsOut: boolean; Bombard: boolean; FleetRecalled: boolean }>) => {
    const x = new Instance(ordersCls as ClassInfo);
    const ap = (n: string) => new EnumVal('Approach', n);
    x.fields.set('Approach', ap(o.Approach ?? 'Direct')); x.fields.set('Plan', ap(o.Plan ?? o.Approach ?? 'Direct')); x.fields.set('Adapt', o.Adapt ?? '');
    x.fields.set('Navy', o.Navy ?? 'Home'); x.fields.set('SubsOut', !!o.SubsOut); x.fields.set('Bombard', !!o.Bombard); x.fields.set('FleetRecalled', !!o.FleetRecalled);
    x.fields.set('Delegated', false); x.fields.set('FleetSplit', false); x.fields.set('Reinforcements', 0);
    return x;
  };
  /** An AfterAction as a phase left it: k, results, lists (tagged lists are told as values; their cities are real). */
  const after = (k: number, f: Partial<Record<string, any>>) => {
    const a = new Instance(cls);
    const L = (n: string, xs: string[] = []) => a.fields.set(n, tag(n, xs));
    a.fields.set('K', k); a.fields.set('EnemyDead', 9); a.fields.set('PlayerDead', 4); a.fields.set('TilesGained', 3); a.fields.set('TilesLost', 0);
    for (const n of ['CitiesTaken', 'CitiesLost', 'CitiesRetaken', 'EnemyCitiesLeft', 'ZilleHeldBefore', 'RizianHeld', 'AimStart', 'AimTaken', 'AimMissed', 'Extra', 'Gained', 'BackLost', 'OwnLost', 'AimLost']) L(n);
    for (const b of ['Won', 'Partial', 'Gain', 'Loss']) a.fields.set(b, false);
    a.fields.set('AimName', mark('AimName')); a.fields.set('AimId', new EnumVal('Objective', 'Harbor'));
    a.fields.set('Headline', ''); a.fields.set('CitiesTakenSentence', ''); a.fields.set('LossesSentence', ''); a.fields.set('_retell', null);
    for (const [n, x] of Object.entries(f)) a.fields.set(n, Array.isArray(x) ? tag((x as any).__tag ?? n, x) : x);
    return a;
  };
  const call = (name: string, self: any, args: any[]) => it.callMethod(cls, cls.members.get(name)!, self, args, {}, false) as string;
  const evalIn = (e: Expr, self: any, locals: Record<string, any>) => { const env = new Env(null); for (const [k, x] of Object.entries(locals)) env.def(k, x); return it.eval(e, env, self, cls); };

  // ---- the rules of the things a sentence branches on
  const atLeastTwo = (flags: string[]) => { const o: string[] = []; for (let i = 0; i < flags.length; i++) for (let j = i + 1; j < flags.length; j++) o.push(`(${flags[i]} && ${flags[j]})`); return o.length ? o.join(' || ') : 'false'; };
  const anyOf = (xs: string[]) => xs.length ? xs.map(x => `(${x})`).join(' || ') : 'false';
  const gainedZ = v.zille.map(c => `${v.gained(c)} == true`);
  const inAim = (c: string) => [`${v.lastAim} == "${c}"`, ...(['Isor', 'Nanta'].includes(c) ? [`${v.lastAim} == "${v.aimOf('Ports')}"`] : [])].join(' || ');
  const inObj = (c: string, obj: string) => SEQ.filter(o => v.townsOf(o).includes(c)).map(o => `${obj} == "${o}"`).join(' || ') || 'false';
  const same = (a: string, b: string) => SEQ.map(o => `(${a} == "${o}" && ${b} == "${o}")`).join(' || ');
  const aimPl = `${v.lastAim} == "${v.aimOf('Ports')}"`;
  const res: Dim = { name: 'res', vals: ['won', 'partial', 'other', 'missed'].map(k => ({ key: k, rule: `${v.lastResult} == "${k}"` })) };
  const lib: Dim = B('lib', `${D('Liberated')} == true`);
  const zh: Dim = B('zh', `${v.captured('Zille')} == true`);
  const loss: Dim = B('loss', `${v.lostAny} == true`);
  // Short names for the long conditions the sentences branch on (facts below), so the rules stay readable.
  const takenN: Dim = { name: 'takenN', vals: [
    { key: '0', rule: `${D('TakenAny')} == false` }, { key: '2', rule: `${D('TakenMany')} == true` },
    { key: '1', rule: `${D('TakenAny')} == true && ${D('TakenMany')} == false` }] };
  const deadRule = (p: number, op: '>' | '<') => p === 1 ? 'true' : Array.from({ length: p - 1 }, (_, j) => `${v.phaseOur} ${op} ${D(`Dead${j + 1}`)}`).join(' && ');
  // How many phases running this aim has been fought (Dispatch_Tries, a fact below).
  const triesDim = (p: number): Dim => ({ name: 'tries', vals: p === 1 ? [{ key: '1', rule: '' }]
    : ['1', '2', '3'].slice(0, p).map(n => ({ key: n, rule: `${D('Tries')} == "${n}"` })) });
  const resFlags = (r: string) => ({ Won: r === 'won', Partial: r === 'partial', Gain: r !== 'missed' });
  const finalOf = (p: number, e: Env1) => p >= 3 || is(e, 'lib');
  // The result's constraints: missed takes no Zille city; a won or partial aim took one; liberated is won with Zille held.
  const resOk = (e: Env1) => !(e.res === 'missed' && e.takenN !== '0') && !((e.res === 'won' || e.res === 'partial') && e.takenN === '0')
    && !(is(e, 'lib') && (e.res !== 'won' || !is(e, 'zh')));

  const parts = new Map<number, TextPart[]>();
  const part = (choices: TextChoice[], para = false): TextPart => { stats.parts++; return { id: '', para, choices }; };
  const one = (rule: string, text: string): TextChoice[] => text.trim() ? [{ id: '', rule, text: text.replace(/\s+/g, ' ').trim() }] : [];

  for (let p = 1; p <= 3; p++) {
    const k = p, name: string = S('ZilleCampaign', 'PhaseName', p);
    // ---- the opening and the front
    const opening = enumerate([lib, zh, res, loss, triesDim(p), B('wonBack', `${D('WonBack')} == true`), B('aimPl', aimPl), takenN,
      B('zBack', `${v.lostNow('Zille')} == true`), B('ground', `${v.tilesLost} > ${v.tilesTaken}`), B('anyGround', `${v.tilesTaken} > 0`), B('missedAny', `${D('AimMissed')} != ""`)], e => {
      const r = resFlags(e.res);
      const n = Number(e.takenN), aimN = is(e, 'aimPl') ? 2 : 1;
      const a = after(k, { ...r, Loss: is(e, 'loss'), CitiesTaken: tag('Taken', Array(n).fill('X')), AimStart: tag('AimStart', Array(aimN).fill('X')),
        AimTaken: tag('AimTaken', ['X']), AimMissed: tag('AimMissed', is(e, 'missedAny') ? ['X'] : []), AimLost: tag('AimLost', ['X']),
        BackLost: tag('BackLost', is(e, 'zBack') ? ['Zille'] : []), EnemyCitiesLeft: tag('Left', ['X']),
        TilesGained: is(e, 'anyGround') ? (is(e, 'ground') ? 1 : 3) : 0, TilesLost: is(e, 'ground') ? (is(e, 'anyGround') ? 2 : 1) : 0 });
      return call('Opening', a, [p, k, finalOf(p, e), is(e, 'lib'), is(e, 'zh'), Number(e.tries), is(e, 'wonBack'), name]);
    }, e => resOk(e) && !(is(e, 'missedAny') && e.res === 'won'), stats);
    const front = enumerate([{ name: 'gain', vals: [{ key: '8', rule: `${v.tilesTaken} >= 8` }, { key: '4', rule: `${v.tilesTaken} >= 4 && ${v.tilesTaken} < 8` },
      { key: '1', rule: `${v.tilesTaken} > 0 && ${v.tilesTaken} < 4` }, { key: '0', rule: `${v.tilesTaken} <= 0` }] }, B('lost', `${v.tilesLost} > 0`)],
      e => call('FrontSentence', after(k, { TilesGained: Number(e.gain), TilesLost: is(e, 'lost') ? 1 : 0 }), [p]), () => true, stats);

    // ---- the plan, in its pieces (PlanSentence runs with every other piece off)
    const runPlan = (o: ReturnType<typeof orders>, f: Partial<Record<string, any>>, won: boolean, staff = false) => {
      state.clear(); if (staff) state.set(ZC.staff(k), true);
      return call('PlanSentence', after(k, f), [o, won, p]);
    };
    realPlans = false; realNavy = false;
    const staff = enumerate([res], e => runPlan(orders({}), resFlags(e.res), e.res === 'won' || e.res === 'partial', true), () => true, stats)
      .map(c => ({ ...c, rule: `${v.delegated} == true${c.rule ? ` && (${c.rule})` : ''}` }));
    const bombard = enumerate([res], e => runPlan(orders({ Bombard: true }), resFlags(e.res), e.res === 'won' || e.res === 'partial'), () => true, stats)
      .map(c => ({ ...c, rule: `${v.bombard} == true${c.rule ? ` && (${c.rule})` : ''}` }));
    realPlans = true;
    const APP = ['Direct', 'Feint', 'Landing', 'Armor', 'Airborne', 'Mountain'];
    const plan = enumerate([
      { name: 'adapt', vals: ['', 'hills', 'inland', 'units'].map(a => ({ key: a || 'none', rule: `${v.adapt} == "${a}"` })) },
      { name: 'form', vals: APP.map(a => ({ key: a, rule: `${v.form} == "${a}"` })) },
      { name: 'plan', vals: APP.map(a => ({ key: a, rule: `${v.approach} == "${a}"` })) },
      res, B('aimPl', aimPl)], e => {
      const r = resFlags(e.res), adapt = e.adapt === 'none' ? '' : e.adapt;
      return runPlan(orders({ Approach: e.form, Plan: e.plan, Adapt: adapt }), { ...r, AimStart: tag('AimStart', is(e, 'aimPl') ? ['Isor', 'Nanta'] : ['X']),
        AimTaken: tag('AimTaken', ['X']), AimMissed: tag('AimMissed', []) }, e.res === 'won' || e.res === 'partial');
    }, e => {
      const adapt = e.adapt === 'none' ? '' : e.adapt;
      if (adapt === '' && e.form !== e.plan) return false;
      if (adapt === 'hills' && !(e.plan === 'Armor' && e.form === 'Direct')) return false;
      if (adapt === 'inland' && !(e.plan === 'Landing' && e.form === 'Feint')) return false;
      if (adapt === 'units' && !(['Armor', 'Airborne', 'Mountain', 'Landing'].includes(e.plan) && (e.form === 'Direct' || (e.plan === 'Landing' && e.form === 'Feint')))) return false;
      return true;
    }, stats);
    realPlans = false;
    const ranOut = one(`${v.lastResult} == "partial" && ${D('AimMissed')} != ""`,
      runPlan(orders({}), { Partial: true, Gain: true, AimMissed: tag('AimMissed', ['X']) }, true));
    realNavy = true;
    const navy = enumerate([{ name: 'navy', vals: ['Strait', 'Coast', 'Home'].map(n => ({ key: n, rule: `${v.navy} == "${n}"` })) }, B('subs', `${v.subsOut} == true`),
      { name: 'won', vals: [{ key: 'T', rule: `${v.lastResult} == "won" || ${v.lastResult} == "partial"` }, { key: 'F', rule: `${v.lastResult} == "other" || ${v.lastResult} == "missed"` }] },
      { name: 'aim', vals: [['Zille', 'Harbor'], ['Auremina', 'Wall'], [v.aimOf('Ports'), 'Ports'], ['Isor', 'Ports'], ['Nanta', 'Ports']].map(([n]) => ({ key: n, rule: `${v.lastAim} == "${n}"` })) },
      B('nantaStart', `${v.startHeld('Nanta')} == true`), B('isorStart', `${v.startHeld('Isor')} == true`)], e => {
      state.clear();
      const aimCities = e.aim === v.aimOf('Ports') ? ['Isor', 'Nanta'] : [e.aim];
      const obj = e.aim === 'Zille' ? 'Harbor' : e.aim === 'Auremina' ? 'Wall' : 'Ports';
      it.intercepts['ZilleCampaign.IsEnemy'] = (a: any[]) => a[1] === S('ZilleCampaign', 'TownTile', 'Nanta') ? !is(e, 'nantaStart') : !is(e, 'isorStart');
      return it.callMethod(cls, [method('NavySentence')], null, [orders({ Navy: e.navy, SubsOut: is(e, 'subs') }), new EnumVal('Objective', obj), tag('AimStart', aimCities), is(e, 'won'), p], {}, false) as string;
    }, () => true, stats);
    delete it.intercepts['ZilleCampaign.IsEnemy'];
    realNavy = false;
    const recalled = one(`${v.recalled} == true`, runPlan(orders({ FleetRecalled: true }), {}, true));

    // ---- the cities beyond the opening (CitiesParagraph runs with one list at a time)
    const cityRun = (f: Partial<Record<string, any>>, libd = false) => call('CitiesParagraph', after(k, f), [libd]);
    const told = `(${v.lastResult} == "won" || ${v.lastResult} == "partial")`;
    const cExtra = one(`${told} && ${D('Liberated')} == false && ${v.extraList} != ""`, cityRun({ Won: true, Extra: tag('Extra', ['X']) }));
    const cRetaken = one(`(${told} || ${D('Liberated')} == true) && ${D('Retaken')} != ""`, cityRun({ Won: true, CitiesRetaken: tag('Retaken', ['X']) }));
    const cBack = one(`${v.lostZList} != ""`, cityRun({ BackLost: tag('BackLost', ['X']) }));
    const cOwn = one(`${D('OwnLost')} != ""`, cityRun({ OwnLost: tag('OwnLost', ['X']) }));

    // ---- the losses: ours, the whole operation's, theirs
    const cost: Dim = { name: 'cost', vals: [{ key: '1', rule: `${v.phaseOur} <= 1` }, { key: '3', rule: `${v.phaseOur} > 1 && ${v.phaseOur} <= 3` }, { key: '5', rule: `${v.phaseOur} > 3` }] };
    const ours = enumerate([cost, B('heaviest', deadRule(p, '>')), B('lightest', deadRule(p, '<'))],
      e => evalIn(localInit('LossesParagraph', 'ours'), after(k, { PlayerDead: Number(e.cost) }), { p, heaviest: is(e, 'heaviest'), lightest: is(e, 'lightest') }),
      e => p > 1 ? !(is(e, 'heaviest') && is(e, 'lightest')) : is(e, 'heaviest') && is(e, 'lightest'), stats).map(c => p === 1 ? { ...c, rule: c.rule.replace(/ && \(true\)|\(true\) && /g, '') } : c);
    const opDead = [1, 2, 3].map(j => D(`Dead${j}`)).join(' + ');
    const total = p > 1 ? one(`(${p === 3 ? 'true' : `${D('Liberated')} == true`}) && ${opDead} > ${v.phaseOur}`,
      evalIn(appended('LossesParagraph', 'ours'), after(k, {}), { all: 0 })) : [];
    const theirs = enumerate([B('enemy', `${v.phaseEnemy} > 0`)], e => evalIn(localInit('LossesParagraph', 'theirs'), after(k, { EnemyDead: is(e, 'enemy') ? 9 : 0 }), { p }), () => true, stats);

    // ---- what Wehlen landed between phases
    const landed = p < 2 ? [] : enumerate([{ name: 'n', vals: [{ key: '0', rule: `${v.landed} <= 0` }, { key: '1', rule: `${v.landed} == 1` }, { key: '77', rule: `${v.landed} > 1` }] },
      { name: 'navy', vals: [{ key: 'Strait', rule: `${v.navy} == "Strait"` }, { key: 'Other', rule: `${v.navy} != "Strait"` }] }, B('closed', v.straitClosed), B('at', `${v.landedAt} != ""`)], e => {
      state.clear(); state.set(ZC.landed, Number(e.n)); state.set(ZC.landedAt, is(e, 'at') ? '§LandedAt§' : ''); state.set(ZC.lespia, is(e, 'closed'));
      used.add('LandedAt');
      return (it.callMethod(cls, [method('LandedSentence')], null, [p, orders({ Navy: e.navy === 'Strait' ? 'Strait' : 'Home' })], {}, false) as string).replace(/\b77\b/, '§Landed§');
    }, () => true, stats);

    // ---- event notes, told once each
    const noteParts = notes.map(n => part(one(`${v.eventFlag(n.flag)} == true && ${D(`Told_${n.flag}`)} == false`, evalIn(n.text, null, {}))));

    // ---- the closing: the garrison and the next aim, or how the war ended
    garrisonMark = true;
    const closing = enumerate([lib, zh, res, B('rizHeld', `${v.occupied} != ""`),
      B('same', `${D('SameAim')} == true`), B('backNext', `${D('BackNext')} == true`), B('nextPl', `${v.nextAim} == "${v.aimOf('Ports')}"`)], e => {
      // The next aim is the Harbor; this phase's aim is the same or another (only "the same aim again" changes the text).
      state.clear(); state.set('§next', 'Harbor'); state.set('§nextPlural', is(e, 'nextPl'));
      const a = after(k, { ...resFlags(e.res), RizianHeld: tag('RizianHeld', is(e, 'rizHeld') ? ['X'] : []), BackLost: tag('BackLost', is(e, 'backNext') ? [v.townsOf('Harbor')[0]] : []) });
      return call('Closing', a, [p, finalOf(p, e), is(e, 'lib'), is(e, 'zh'), info(is(e, 'same') ? 'Harbor' : 'Wall')]).replace('§garrison§', '').replace('§Next§ and x', '§Next§');
    }, e => !(is(e, 'lib') && (e.res !== 'won' || !is(e, 'zh'))), stats);
    const garrison = enumerate([{ name: 'tier', vals: [{ key: '9', rule: `${v.strength} >= 8 || ${v.strength} <= 0` }, { key: '7', rule: `${v.strength} >= 6 && ${v.strength} < 8` },
      { key: '5', rule: `${v.strength} >= 4 && ${v.strength} < 6` }, { key: '3', rule: `${v.strength} > 0 && ${v.strength} < 4` }] }], e => {
      state.clear(); state.set(ZC.strength, Number(e.tier));
      return it.callMethod(cls, [method('GarrisonSentence')], null, [p], {}, false) as string;
    }, () => true, stats).map(c => ({ ...c, rule: `${D('Liberated')} == false${c.rule ? ` && (${c.rule})` : ''}` }));
    garrisonMark = false;

    // ---- the paragraphs, in the order 3.1 gave each phase (FullReport)
    const P = (...ps: TextChoice[][]) => ps.filter(c => c.length).map((c, i) => part(c, i === 0));
    const planParts = [staff, bombard, plan, ranOut, navy, recalled];
    const cityParts = [cExtra, cRetaken, cBack, cOwn];
    const lossParts = [ours, total, theirs];
    const noteBlock = noteParts.map((x, i) => ({ ...x, para: i === 0 }));
    const close = p < 3 ? [garrison, closing] : [closing];
    const list: TextPart[] = p === 1
      ? [...P(opening, front), ...P(...planParts, ...cityParts), ...P(...lossParts), ...noteBlock, ...P(...close)]
      : p === 2
        ? [...P(opening, front, ...cityParts), ...P(landed, ...planParts), ...noteBlock, ...P(...lossParts), ...P(...close)]
        : [...P(opening, front), ...P(...cityParts, landed), ...P(...planParts), ...noteBlock, ...P(...lossParts), ...P(...close)];
    parts.set(p, list);
  }
  it.intercepts = keep as any;
  for (const k2 of Object.keys(it.intercepts)) if (!(k2 in keep)) delete (it.intercepts as any)[k2];

  // ---------------------------------------------------------------- the values the sentences show, as facts
  const F = (flag: string, mode: string, o: Partial<Fact>): Fact => ({ flag, mode, rule: o.rule ?? '', rows: o.rows ?? [], otherwise: o.otherwise ?? '', value: o.value ?? '', join: 'and' });
  const vars = new Map<string, 'Boolean' | 'Integer' | 'String'>();
  const facts: Fact[] = [];
  const add = (f: Fact, type: 'Boolean' | 'Integer' | 'String') => { facts.push(f); vars.set(f.flag, type); };
  const list = (n: string, rows: { value: string; rule: string }[]) => add(F(D(n), 'list', { rows }), 'String');
  const plural = (n: string, rule: string) => {
    if (used.has(`${n}_Has`)) add(F(D(`${n}_Has`), 'first', { rows: [{ value: 'have', rule }], otherwise: 'has' }), 'String');
    if (used.has(`${n}_Is`)) add(F(D(`${n}_Is`), 'first', { rows: [{ value: 'are', rule }], otherwise: 'is' }), 'String');
  };
  const aimCity = (c: string) => `(${inAim(c)})`;
  add(F(D('Liberated'), 'mirror', { rule: v.allTaken }), 'Boolean');
  add(F(D('TakenAny'), 'mirror', { rule: anyOf(gainedZ) }), 'Boolean');
  add(F(D('TakenMany'), 'mirror', { rule: atLeastTwo(gainedZ) }), 'Boolean');
  add(F(D('Tries'), 'first', { rows: [
    { value: '3', rule: `${v.phases} == 3 && (${same(v.phaseObjective(1), v.phaseObjective(2))}) && (${same(v.phaseObjective(2), v.phaseObjective(3))})` },
    { value: '2', rule: `(${v.phases} == 2 && (${same(v.phaseObjective(1), v.phaseObjective(2))})) || (${v.phases} == 3 && (${same(v.phaseObjective(2), v.phaseObjective(3))}))` }],
    otherwise: '1' }), 'String');
  add(F(D('SameAim'), 'mirror', { rule: same(v.objective, v.lastObjective) }), 'Boolean');
  add(F(D('BackNext'), 'mirror', { rule: anyOf(v.zille.map(c => `${v.lostNow(c)} == true && (${inObj(c, v.objective)})`)) }), 'Boolean');
  list('Taken', v.zille.map(c => ({ value: c, rule: `${v.gained(c)} == true` })));
  plural('Taken', `${D('TakenMany')} == true`);
  plural('AimStart', aimPl);
  plural('AimTaken', 'false');
  list('AimMissed', v.zille.map(c => ({ value: c, rule: `${aimCity(c)} && ${v.gained(c)} == false` })));
  plural('AimMissed', 'false');
  const aimTowns = (c: string) => SEQ.filter(o => v.townsOf(o).includes(c)).map(o => `${v.lastObjective} == "${o}"`).join(' || ') || 'false';
  list('AimLost', v.zille.map(c => ({ value: c, rule: `(${aimTowns(c)}) && ${v.lostNow(c)} == true` })));
  plural('AimLost', atLeastTwo(v.zille.map(c => `(${aimTowns(c)}) && ${v.lostNow(c)} == true`)));
  list('Retaken', v.rizian.map(t => ({ value: t, rule: `${v.gained(t)} == true` })));
  plural('Retaken', atLeastTwo(v.rizian.map(t => `${v.gained(t)} == true`)));
  plural('BackLost', atLeastTwo(v.zille.map(c => `${v.lostNow(c)} == true`)));
  list('OwnLost', v.rizian.map(t => ({ value: t, rule: `${v.lostNow(t)} == true` })));
  plural('OwnLost', atLeastTwo(v.rizian.map(t => `${v.lostNow(t)} == true`)));
  const left = (c: string) => `${v.captured(c)} == false`;
  plural('Left', atLeastTwo(v.zille.map(left)));
  // Places: "the city of Zille, Auremina and the ports of Isor and Nanta" (the two ports together), and capitalized first.
  const placeRows = (cap: boolean) => {
    const up = (s: string) => cap ? s[0].toUpperCase() + s.slice(1) : s;
    const first = (c: string) => v.zille.slice(0, v.zille.indexOf(c)).map(x => `!(${left(x)})`).join(' && ') || 'true';
    const rows: { value: string; rule: string }[] = [];
    for (const c of v.zille) {
      if (c === 'Nanta') continue;
      const both = `${left('Isor')} && ${left('Nanta')}`;
      const items: [string, string][] = c === 'Isor'
        ? [['the ports of Isor and Nanta', both], ['the port of Isor', `${left('Isor')} && !(${left('Nanta')})`], ['the port of Nanta', `${left('Nanta')} && !(${left('Isor')})`]]
        : [[c === 'Zille' ? 'the city of Zille' : c, left(c)]];
      for (const [text, rule] of items) {
        const f = c === 'Isor' ? v.zille.slice(0, v.zille.indexOf('Isor')).map(x => `!(${left(x)})`).join(' && ') : first(c);
        if (cap && text !== up(text)) { rows.push({ value: up(text), rule: `${rule} && (${f})` }); rows.push({ value: text, rule: `${rule} && !(${f})` }); }
        else rows.push({ value: text, rule });
      }
    }
    return rows;
  };
  if (used.has('LeftPlaces')) list('LeftPlaces', placeRows(false));
  if (used.has('LeftPlacesCap')) list('LeftPlacesCap', placeRows(true));
  // TookWords: what the phase won, fresh and won back (a Rizian town, or a Zille city held in an earlier phase).
  list('TookFresh', v.zille.map(c => ({ value: c, rule: `${v.gained(c)} == true && ${v.lostEver(c)} == false` })));
  list('TookBack', [...v.zille.map(c => ({ value: c, rule: `${v.gained(c)} == true && ${v.lostEver(c)} == true` })), ...v.rizian.map(t => ({ value: t, rule: `${v.gained(t)} == true` }))]);
  add(F(D('Took'), 'first', { rows: [{ value: `won back {${D('TookBack')}}`, rule: `${D('TookFresh')} == ""` }, { value: `took {${D('TookFresh')}}`, rule: `${D('TookBack')} == ""` }],
    otherwise: `took {${D('TookFresh')}} and won back {${D('TookBack')}}` }), 'String');
  add(F(D('ButNot'), 'first', { rows: [{ value: `but not {${D('AimMissed')}}`, rule: `${D('AimMissed')} != ""` }], otherwise: `but lost {${D('AimLost')}}` }), 'String');
  add(F(D('WonBack'), 'mirror', { rule: anyOf(v.zille.map(c => `${aimCity(c)} && ${v.lostEver(c)} == true`)) }), 'Boolean');
  // Men: a destroyed formation is about a battalion with its support (units × 850, and a little more by the count).
  const men = (n: string, units: string, salt: number) => {
    add(F(D(`${n}N`), 'copy', { value: `(${units}) * 850 + ((${units}) * 137 + ${salt * 31}) % 300` }), 'Integer');
    add(F(D(n), 'first', { rows: [{ value: 'a few dozen', rule: `${units} <= 0` }], otherwise: `{${D(`${n}N`)}:N0}` }), 'String');
  };
  men('OurMen', v.phaseOur, 7);
  men('EnemyMen', v.phaseEnemy, 13);
  men('OpMen', [1, 2, 3].map(j => D(`Dead${j}`)).join(' + '), 3);
  for (const j of [1, 2, 3]) vars.set(D(`Dead${j}`), 'Integer');
  add(F(D('Rear'), 'first', { rows: ['Dapalle', 'Balle'].map(t => ({ value: t, rule: `${v.occ(t)} == false && ${v.lostNow(t)} == false` })), otherwise: 'Iza' }), 'String');
  for (const n of notes) vars.set(D(`Told_${n.flag}`), 'Boolean');

  // Markers to the values' names.
  const NAME: Record<string, string> = {
    AimName: v.lastAim, AimTaken: v.lastPart, Extra: v.extraList, BackLost: v.lostZList, Left: v.leftList, RizianHeld: v.occupied,
    Next: v.nextAim, LandedAt: v.landedAt, Landed: v.landed, AimStart: v.lastAim,
  };
  const ph = (m: string) => `{${NAME[m] ?? D(m)}}`;
  for (const list2 of parts.values()) for (const pt of list2) for (const c of pt.choices) c.text = c.text.replace(/§([A-Za-z_]+)§/g, (_, m) => ph(m));
  for (const list2 of parts.values()) for (const pt of list2) for (const c of pt.choices) if (/§/.test(c.text)) stats.problems.push(`a marker was left in: ${c.text}`);

  const onEnd = new Map<number, string>();
  for (const p of [1, 2, 3]) onEnd.set(p, `${D(`Dead${p}`)} = ${v.phaseOur};`);
  const toldOnOrder = notes.map(n => `if ${v.eventFlag(n.flag)} == true then\n${D(`Told_${n.flag}`)} = true;\nend`).join('\n');
  return { facts, vars, parts, onEnd, toldOnOrder, stats };
}

