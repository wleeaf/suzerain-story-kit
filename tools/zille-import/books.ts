// Slice 10 of the Zille War import: the bookkeeping 3.1 did in C# every step, outside the systems the earlier slices took
// one by one (decrees, supply war, press calendar, treaty): the war's record the game's own conversations ask about, the
// stories and reports of EarlyT4-T7, Sweep*, Finish*, Late* and Reactions*, the game's decisions, cards, policies and
// journal entries reworded in a war game, the small effects, and four scenes C# offered (the council after Konstantium,
// Vina on Manus at the front, Carlos after a court-martial, Smolak's call on turn 9).
//
// Until this slice these were read by the port and never set: a line that asked "is Auremina ours?" or "what came of
// Manus?" never held. check-state.py checks that no memory item is read without something that sets it.
import type { Conversation, Item, Mod } from '../../editor/src/lib/model.ts';
import { newItem, typeById } from '../../editor/src/lib/types/index.ts';
import { keptName, warFacts } from '../../editor/src/lib/types/warop.ts';
import { newOptionChange } from '../../editor/src/lib/types/decisionedit.ts';
import { noteRecord } from '../../editor/src/lib/types/gamerec.ts';
import { decreeExpects } from '../../editor/src/lib/types/decreeedit.ts';
import { gameRecord } from '../../editor/src/lib/types/schema.ts';
import { luaScript } from './lua.ts';
import { ands, guards, markGuards } from './rules.ts';
import { Sym, and, or, not, casesOf, chainLines, choice, type Hooks, type Tr } from './csx.ts';
import { Instance, Rec, TypeRef } from './interp.ts';
import { structure } from './structure.ts';
import type { LateCtx } from './late.ts';
import { units, guardOf, type Slice5, type portDecrees } from './decrees.ts';

type S5 = ReturnType<typeof portDecrees>;
type VarType = 'Boolean' | 'Integer' | 'String';

/** What the press slice lends (its translator hooks are in place while it runs this one). */
export interface PressTools {
  withHooks: <T>(add: Hooks['calls'], leaves: Hooks['leaves'], fn: () => T) => T;
  partsOf: (cases: { when: string; v: any }[]) => { text: string; assembly?: any; append: boolean } | null;
  paras: (args: any[]) => any;
  gameHas: (file: string, name: string) => boolean;
  gameText: (file: string, name: string, field: string) => string | undefined;
  ORIG: string;
  made: Item[];
}

export function portBooks(c: Slice5, s5: S5, t: PressTools) {
  const { z, mod, report, rewrite: rw } = c;
  const it = z.interp;
  const K = (cls: string, name: string) => it.member(new TypeRef(cls), name);
  const { tr, hooks, at, own, routine, skip } = s5;
  const made: Item[] = t.made;
  const op = mod.items.find(i => i.type === 'warop' && i.key === 'ZilleWar_Op_NorthernCrown')!;
  const CUR = c.turn, STEP = 'RiziaDLCSetup.CurrentStep';
  const declared: string = K('WarFlags', 'Declared'), over: string = K('WarFlags', 'Over'), lib: string = K('ZilleCampaign', 'VarLiberated');
  const active: string = K('WarFlags', 'Active'), cityHeld: string = K('WarFlags', 'ZilleCityHeld');
  const captured = (town: string): string => rw(it.runStatic('ZilleOperation', 'CapturedVar', [town]));
  const id = (town: string) => town.replace(/ /g, '');
  const zilleCities: string[] = [...K('AfterAction', 'ZilleCities')];
  const towns: string[] = [...zilleCities, ...K('WarFlags', 'RizianTowns')];
  const ZC = 'ZilleCampaign';
  const M = (cls: string, m: string, ...a: any[]): string => it.runStatic(cls, m, a);
  const step = (key: string, title: string, rule: string, changes: string[]) => { const r = routine(`ZilleWar_Routine_${key}`, title, 'step' as any, rw(rule), rw(changes.join('\n'))); made.push(r); return r; };

  // ================================================================ the war's record, as the game's conversations read it
  {
    const phases = warFacts(mod, op).phases.name;
    const kept = (n: string, k: number) => `ZilleWar.Council_${n}_P${k}`;
    const facts: any[] = [];
    const F = (flag: string, type: VarType, f: any) => facts.push({ flag: own(flag, type), mode: 'copy', rule: '', rows: [], otherwise: '', value: '', join: 'and', ...f });
    F(K(ZC, 'VarOpsDone'), 'Integer', { value: phases });
    F(K(ZC, 'VarPhase'), 'Integer', { value: phases });
    for (let k = 1; k <= 3; k++) {
      F(M(ZC, 'AimVar', k), 'String', { value: kept('LastAim', k) });
      const list = (what: string) => towns.map(n => ({ value: n, rule: `${kept(`${what}_${id(n)}`, k)} == true` }));
      const any = (what: string) => list(what).map(r => r.rule).join(' || ');
      F(M(ZC, 'GainedVar', k), 'String', { mode: 'list', rows: list('Gained') });
      F(M(ZC, 'LostVar', k), 'String', { mode: 'list', rows: list('LostNow') });
      // the conversations only ask whether a phase won or lost a place, not how many
      F(M(ZC, 'GainsVar', k), 'Integer', { mode: 'first', rows: [{ value: '1', rule: any('Gained') }], otherwise: '0' });
      F(M(ZC, 'LossesVar', k), 'Integer', { mode: 'first', rows: [{ value: '1', rule: any('LostNow') }], otherwise: '0' });
    }
    const ever = (n: string) => [1, 2, 3].map(k => `${kept(`Gained_${id(n)}`, k)} == true`).join(' || ');
    F(K('EarlyT7Diplomacy', 'VarCityEverTaken'), 'Boolean', { mode: 'mirror', rule: ever('Zille') });
    F(K('EarlyT7Diplomacy', 'VarAnyCityEverTaken'), 'Boolean', { mode: 'mirror', rule: zilleCities.map(ever).join(' || ') });
    F(K('VictoryParade', 'VarEndTurn'), 'Integer', { value: K('WorldSystems', 'VarEndTurn') });
    made.push(s5.add('facts', 'The war’s record', 'ZilleWar_Facts_WarRecord', { facts }));
    report.converted.push({ what: 'the war’s record the game’s conversations ask about: the phases fought, each phase’s aim, the places it won and lost, the cities ever taken', from: `ZilleCampaign.RecordPhase (${at(ZC, 'OperationsDone')}), Front.EverTaken, EarlyT7Diplomacy.OnStep`, to: 'facts ZilleWar_Facts_WarRecord, read from what the operation keeps of each phase', route: 'hand-mapped' });
    report.handMapped.push({ what: 'how many places a phase won or lost (War_Zille_Operation<k>_Gains, _Losses)', where: at(ZC, 'GainsVar'), why: 'every rule asks only whether there were any, so the port keeps 1 or 0' });
  }
  {
    const two: string = own(K('WorldSystems', 'VarTwoWarsTurn'), 'Integer');
    step('TwoWarsTurn', 'The turn the second war began', `${K('WarFlags', 'TwoWars')} == true && ${two} == 0`, [`${two} = ${CUR};`]);
    const plane: string = own(K('SupplyNews', 'VarSaltanaTurn'), 'Integer');
    step('SaltanaTurn', 'The turn Saltana’s fighters came', `${K('SupplyWar', 'VarMorellaAircraft')} == true && ${plane} == 0`, [`${plane} = ${CUR};`]);
    // the treaty of Kreleck's sum in the recount of power projection (WorldModifiers' Kreleck rows)
    const T = 'ZilleTreaty', signed: string = K(T, 'VarSigned');
    const on = (k: string): string => M(T, 'Term', k);
    const terms: [string, [string, string][]][] = [['Renounce', [['2', on('Renounce')]]], ['Army', [['2', on('Army')]]], ['Demil', [['2', on('Demil')], ['1', on('DemilTerm')]]], ['Fleet', [['2', on('Fleet')]]], ['Isles', [['1', on('Isles')]]]];
    const base = `${lib} == true && ${signed} == true`;
    const part = (k: string) => own(`ZilleWar.Treaty_Power_${k}`, 'Integer');
    const facts: any[] = [{ flag: part('Signing'), mode: 'first', rule: '', rows: [{ value: '3', rule: base }], otherwise: '0', value: '', join: 'and' },
      ...terms.map(([k, rows]) => ({ flag: part(k), mode: 'first', rule: '', rows: rows.map(([value, v]) => ({ value, rule: `${base} && ${v} == true` })), otherwise: '0', value: '', join: 'and' })),
      { flag: own(K(T, 'VarPowerProjection'), 'Integer'), mode: 'copy', rule: '', rows: [], otherwise: '', value: ['Signing', ...terms.map(x => x[0])].map(part).join(' + '), join: 'and' }];
    made.push(s5.add('facts', 'What the treaty of Kreleck is worth', 'ZilleWar_Facts_TreatyPower', { facts }));
    // whether Rumburg's oil cut held while the war lasted, noted when it ends
    const oil: string = own(K('LateT9', 'VarRumburgOilInWar'), 'String');
    s5.attempt('whether Rumburg’s oil cut held during the war', at('LateT9', 'OnStep'), () => {
      tr.where = at('LateT9', 'OnStep');
      const held = tr.ruleOf(tr.member('SupplyWar', 'RumburgEmbargo'));
      return step('RumburgOilInWar', 'Whether Rumburg’s oil cut held during the war', `${declared} == true && ${over} == true && ${oil} != "yes" && ${oil} != "no"`, [`if ${held} then`, `${oil} = "yes";`, 'else', `${oil} = "no";`, 'end']);
    });
  }

  // ================================================================ the stories and reports of the step functions
  const flags = new Set<string>(), setVar = hooks.calls!['Variables.Set'];
  const once = ([g]: any[], x: Tr) => {
    if (typeof g !== 'string') x.fail('a story named at run time');
    flags.add(own(g, 'Boolean'));
    return Object.assign(new Sym('b'), { e: `${g} == false` });
  };
  /** Functions whose texts are joined by string.Join: each combination of their sentences is a text of its own. */
  const PLAIN = new Set(['EarlyT7.OnStep', 'LateT9.OnStep']);
  const stories: { what: string; ok: boolean }[] = [];
  /** One step function (or a part of one) as routines that run every step, each block its guard as its rule. */
  const story = (cls: string, fn: string, title: string, guard: string, args: any[] = [], calls: Hooks['calls'] = {}, leaves: Hooks['leaves'] = {}, post: (ls: string[]) => string[] = x => x, suffix = '') => {
    const P = ['NewsWire', 'EarlyT4', 'EarlyT5', 'EarlyT6', 'EarlyT7', 'SweepEarlyKit', 'FinishManus', 'LateT10'].map(k => [`${k}.P`, (a: any[]) => t.paras(a.flat().filter((x: any) => x !== '' && x != null))] as const);
    const r = s5.attempt(`${title} (${cls}.${fn})`, at(cls, fn), () => t.withHooks({
      ...Object.fromEntries(P), 'GameState.IsCurrentStoryPack': () => true, 'SweepEarlyKit.Once': once, 'EarlyT6.Once': once, ...calls,
    }, leaves, () => {
      tr.segments = !PLAIN.has(`${cls}.${fn}`);
      try {
        tr.where = at(cls, fn);
        const lines = post(markGuards(tr.changes(tr.method(cls, fn), args).split('\n'), x => flags.has(x)));
        // one routine: its own rule when it is one block, else the function's, with its blocks in their order
        const us = units(lines), g = us.length === 1 ? guardOf(us[0]) : { rule: 'true', changes: lines };
        const mine = guards(g.rule, x => flags.has(x)).filter(x => !g.changes.includes(`${x} = true;`));
        return step(`${cls}_${fn}${suffix}`, title, and(guard, ...ands(g.rule)), [...mine.map(x => `${x} = true;`), ...g.changes]);
      } finally { tr.segments = false; }
    }));
    stories.push({ what: `${cls}.${fn}`, ok: !!r });
    return r;
  };
  const war = `${declared} == true`;
  const none = () => [];
  /** Lua the mod ran at once ("Lua.Run"), as changes. */
  const runLua = ([code]: any[], x: Tr) => {
    if (typeof code !== 'string') x.fail('Lua built from the game');
    const r = luaScript(code);
    if (r.problems.length) x.fail(r.problems[0]);
return r.code.replace(/ then /g, ' then\n').replace(/; /g, ';\n').replace(/\bend\b;?\s*/g, 'end\n').split('\n').map(l => l.trim()).filter(Boolean);
  };
  story('EarlyT4', 'FileResistanceReports', 'Zille’s resistance on the first day of the war', `${war} && ${CUR} == 4 && ${own(K('EarlyT4', 'VarReportsFiled'), 'Boolean')} == false`, [], {}, {}, ls => [`${K('EarlyT4', 'VarReportsFiled')} = true;`, ...ls]);
  // what stood before Smolak's ceasefire call, for the papers; and no promise of Ricardus when Smolak never named him
  story('SupplyWar', 'CeasefireTerms', 'What was granted before Smolak’s ceasefire call', war);
  // the council itself is a conversation (below); the arms export option is a change of the game's panel
  const E5 = 'EarlyT5';
  const councilOffered: string = own(K(E5, 'VarCouncilOffered'), 'Boolean');
  story(E5, 'OnStep', 'The war on turn 5', `${war} && ${CUR} == 5`, [], { [`${E5}.GateArmsExportOption`]: none,
    'GameState.StoryFragmentExistsInCurrentStep': () => true, 'Lua.Run': runLua });
  const late = (n: number) => `${CUR} <= ${n}`;   // a save from before this slice: not a pile of old papers at the end of the game
  // who backed the ruling, worked out for each way the three votes can have gone
  const backers = () => {
    const votes = ['RiziaDLC.Diplomacy_Morella_Arbitration_Support', 'RiziaDLC.Diplomacy_Derdia_Arbitration_Support', own(K('EarlyT6', 'VarValgslandArbitration'), 'Boolean')];
    const ic = (it as any).intercepts, was = ic['Variables.GetBool'];
    try {
      const all = Array.from({ length: 8 }, (_, n) => {
        const yes = votes.filter((_v, i) => n >> i & 1);
        ic['Variables.GetBool'] = (a: any[]) => yes.includes(String(a[0]));
        return { when: and(...votes.map(v => `${v} == ${yes.includes(v)}`)), v: it.runStatic('EarlyT6', 'Backers', []) };
      });
      return choice(all.slice(0, -1), all.at(-1)!.v);
    } finally { if (was) ic['Variables.GetBool'] = was; else delete ic['Variables.GetBool']; }
  };
  for (const fn of ['ANRuling', 'Buildup', 'LespiaBothSides', 'SmolakOnLespia', 'AzaroOfficers'])
    story('EarlyT6', fn, `The war on turn 6: ${fn}`, `${war} && ${CUR} >= 6 && ${late(8)}`, [], { 'EarlyT6.Backers': backers });
  story('EarlyT7', 'OnStep', 'The war on turn 7', war, [], { 'EarlyT7Diplomacy.OnStep': none, 'EarlyT7Home.OnStep': none, 'WorldText.News': none, 'WorldText.RestoreNews': none });
  story('FinishGold', 'OnStep', 'Rizian Royal Gold taken for the war', war);
  const manus: string = K('FinishManus', 'VarZille');
  story('FinishManus', 'OnStep', 'Manus Sazon at the Zille front', `${manus} == true`, [], { 'FinishManus.ApplyTexts': none, 'FinishManus.OfferVina': none, 'FinishManus.ResolveFate': none });
  story('FinishManus', 'ReportPresumedDead', 'Manus Sazon presumed dead', `${manus} == true`);
  manusFate();
  story('LateT10', 'OnStep', 'The last turns after the war', war);
  story('LateT9', 'OnStep', 'Wehlen’s vote in Zille', `${war} && ${CUR} == 9 && ${STEP} >= 8`, [], { 'GameState.StoryFragmentExistsInCurrentStep': () => true,
    // (whether Rumburg's oil cut held is noted when the war ends, above)
    'Variables.Set': ([n, v], x) => n === K('LateT9', 'VarRumburgOilInWar') ? [] : setVar([n, v], x) });
  story('SweepEarly', 'CampaignReport', 'The war comes to the campaign', war, [], { 'SweepEarlyKit.State': () => Object.assign(new Sym('s'), { e: 'ZilleWar.SE_State' }) });
  story('SweepEarlyReligion', 'DastnuristReport', 'The Dastnurists of Iza', `${war} && ${CUR} >= 6 && ${late(8)}`);
  story('SweepEarlyT6Home', 'OnStep', 'Montoro’s pledge in the papers', war);
  story('SweepEarlyT6War', 'OnStep', 'Volunteers for the north', war);
  story('SweepLateSystems', 'OnStep', 'Tourism and the stock exchange after the war', war, [], { 'LateState.Lua': ([code]) => {
    return chainLines(casesOf(code).map(x => {
      const m = /^Variable\["([\w.]+)"\] = \(Variable\["\1"\] or 0\) \+ \((-?\d+)\)$/.exec(String(x.v));
      if (!m) tr.fail('Lua built from the game');
      return { when: x.when, lines: m![2] === '0' ? [] : [`${m![1]} += ${m![2]};`] };
    })); } });
  const RF = 'ReactionsForeign', opinion = 'RiziaDLC.Country_PublicOpinion';
  story(RF, 'InterneesNews', 'The internees go home', war);
  story(RF, 'RevokedNews', 'The Caleqabiz lease revoked', war);
  story(RF, 'LegionNews', 'The Legion’s mothers', war, [Object.assign(new Sym('n'), { e: CUR })], {
    'Variables.Set': ([n, v], x) => n === opinion ? [`${opinion} -= 1;`] : setVar([n, v], x) });
  // the King's guarantee to Hegel (the miners of Isor), and how it was broken: 3.1 worked it out live (Breach)
  {
    const phases = warFacts(mod, op).phases.name, S = (n: string) => own(K(RF, n), 'String'), I = (n: string) => own(K(RF, n), 'Integer');
    const isor = own(K(RF, 'VarBarrageIsor'), 'Boolean'), isorTurn = I('VarBarrageIsorTurn'), checked = I('VarBarrageChecked');
    const aims = ['Isor', 'Nanta and Isor', 'Isor and Nanta'];
    for (let k = 1; k <= 3; k++)
      step(`BarrageIsor_${k}`, `Whether Phase ${k} shelled Isor`, `${phases} >= ${k} && ${checked} < ${k}`, [`${checked} = ${k};`,
        `if ${K('WarCouncil', 'VarBombard')} == true && (${aims.map(a => `ZilleWar.Council_LastAim_P${k} == "${a}"`).join(' || ')}) then`, `${isor} = true;`, `${isorTurn} = ${CUR};`, 'end']);
    const cable: string = K(RF, 'ValgslandCable'), stage: string = K(RF, 'ValgslandStageTurn'), before = S('VarInternAtGuarantee');
    const interned = M(RF, 'Dec', 'InternWehzeks'), internTurn = own(M(RF, 'DecTurn', 'InternWehzeks'), 'Integer'), oath = M(RF, 'Dec', 'LoyaltyOath');
    const given = `${cable} == "guarantee" && ${war}`;
    step('InternAtGuarantee', 'Whether Wehzeks were interned when the King gave his guarantee', `${given} && ${before} != "yes" && ${before} != "no"`,
      [`if ${interned} == true && ${internTurn} <= ${stage} then`, `${before} = "yes";`, 'else', `${before} = "no";`, 'end']);
    made.push(s5.add('facts', 'How the guarantee to Hegel was broken', 'ZilleWar_Facts_Guarantee', { facts: [{ flag: S('VarBreach'), mode: 'first', rule: '', otherwise: '', value: '', join: 'and', rows: [
      { value: 'barrage', rule: `${given} && ${isor} == true && ${isorTurn} >= ${stage}` },
      { value: 'intern', rule: `${given} && ${interned} == true && (${before} == "no" || ${internTurn} > ${stage})` },
      { value: 'oath', rule: `${given} && ${oath} == true && ${captured('Isor')} == true` }] }] }));
    report.converted.push({ what: 'how the guarantee to Hegel was broken (the barrage on Isor, the internment, the oath)', from: `ReactionsForeign.Breach, BookBarrage (${at(RF, 'Breach')})`, to: 'facts ZilleWar_Facts_Guarantee, routines ZilleWar_Routine_BarrageIsor_*', route: 'hand-mapped' });
  }
  const good = stories.filter(s => s.ok).length;
  report.converted.push({ what: `the war’s stories and reports of turns 4 to 10 and what they keep: ${good} of ${stories.length} step functions`, from: 'EarlyT4-T7, Sweep*, FinishGold, FinishManus, LateT9, LateT10, ReactionsForeign (each OnStep and what it calls)', to: 'routines ZilleWar_Routine_<class>_<function>*, news and reports of the same keys as 3.1', route: 'automatic' });

  // Manus's fate, a step after the phase he was sent into (FinishManus.ResolveFate, PublishFate): the operation he fought
  // in is the first after he left, so each phase is asked with what the operation kept of it.
  function manusFate() {
    const FM = 'FinishManus', V = (n: string) => K(FM, n) as string;
    const fate = own(V('VarFate'), 'String'), sent = own(V('VarOps'), 'Integer'), reported = own(V('VarFateReported'), 'Boolean');
    const fateTurn = own(V('VarFateTurn'), 'Integer'), missing = own(V('VarMissing'), 'Boolean'), honored = own(V('VarHonored'), 'Boolean');
    const sazon = V('SazonDead'), sazonAt = own(V('VarSazonDeadAtSend'), 'Integer');
    const phases = warFacts(mod, op).phases.name;
    const set = (f: string) => [`${fate} = "${f}";`, `${fateTurn} = ${CUR};`, `${missing} = ${f === 'missing'};`, `${honored} = ${f === 'decorated' || f === 'wounded'};`,
      ...(f === 'killed' ? ['RiziaDLC.Manus_DiesInWar = true;', 'RiziaDLCSupport.News_Floating_RH_ManusFuneral = true;'] : [])];
    const base = `${manus} == true && ${fate} == ""`;
    // each phase's losses, kept as the phase ended
    const losses = warFacts(mod, op).phaseOurLosses.name;
    if (!op.keeps.some((k: { item: string }) => k.item === losses)) op.keeps.push({ item: losses });
    const dead = (k: number) => keptName(losses, k), won = (k: number) => M(ZC, 'ResultVar', k);
    for (let k = 1; k <= 3; k++) {
      const lost = `${M(ZC, 'LossesVar', k)} >= 1`, gain = `${M(ZC, 'GainsVar', k)} >= 1`;
      step(`ManusFate_${k}`, `What became of Manus Sazon in Phase ${k}`, `${base} && ${phases} >= ${k} && ${sent} == ${k - 1}`, [
        `if ${sazon} > ${sazonAt} then`, ...set('killed'),
        `elseif ${dead(k)} >= 3 then`, ...set('wounded'),
        `elseif (${won(k)} == true && !(${lost})) || (${gain} && !(${lost})) then`, ...set('decorated'),
        'else', ...set('line'), 'end']);
    }
    step('ManusFate_Over', 'Manus Sazon when the war ended before another phase', `${base} && ${phases} <= ${sent} && ${declared} == true && ${active} == false`, set('line'));
    // the papers on it, with the name of the operation he fought in
    const code = (k: number) => `ZilleWar.Council_LastObjective_P${k}`;
    const names: [string, string][] = ['Harbor', 'Wall', 'Ports'].map(o => [o, it.member(it.runStatic(ZC, 'Info', [new (K('Objective', o).constructor)('Objective', o)]), 'Codename')]);
    const words = own('ZilleWar.Fin_ManusOperation', 'String');
    made.push(s5.add('facts', 'The operation Manus Sazon fought in', 'ZilleWar_Facts_Manus', { facts: [{ flag: words, mode: 'first', rule: '', otherwise: 'the last offensive', value: '', join: 'and',
      rows: [1, 2, 3].flatMap(k => names.map(([o, n]) => ({ value: n, rule: `${phases} >= ${k} && ${sent} == ${k - 1} && ${code(k)} == "${o}"` }))) }] }));
    for (const f of ['decorated', 'wounded', 'killed', 'line'])
      story(FM, 'PublishFate', `The papers on Manus Sazon: ${f}`, `${fate} == "${f}" && ${reported} == false`, [f, Object.assign(new Sym('s'), { e: words })], { 'string.IsNullOrEmpty': () => false }, {},
        ls => ls, `_${f}`);
    report.handMapped.push({ what: 'what becomes of Manus Sazon at the front', where: at(FM, 'ResolveFate'), why: '3.1 worked it out in C# from the operation after he left; the port asks each phase in turn (killed with his house’s unit, wounded in a costly phase, decorated in one that gained and lost nothing, else holding the line)' });
  }

  // ================================================================ the game's own texts while (and after) a war
  // 3.1 set each text every step: the first of its rewrites whose rule held, else the game's. A text edit per text, with
  // a version per rule, shown while any of them holds.
  type Row = { when: string; title?: string | null; text?: string | null };
  const counts = { texts: 0, records: 0, tagged: [] as string[] };
  const oneText = (file: string, name: string, field: string, rows: { when: string; v: string }[], title: string, suffix = '') => {
    const live = rows.map(r => ({ when: rw(r.when), v: r.v })).filter(r => r.when !== 'false');
    if (!live.length) return;
    const append = live.every(r => r.v.startsWith(t.ORIG));
    const swaps = live.some(r => r.v.includes(t.ORIG)) && !append;
    if (swaps) tr.fail('a text added to the game’s in one case and written whole in another');
    const game = t.gameText(file, name, field);
    if (game === undefined) tr.fail(`the game has no ${field} in ${file}/${name}`);
    if (append && /\]\s*$/.test(game!)) counts.tagged.push(name);
    const texts = live.map(r => ({ when: r.when, v: append ? r.v.slice(t.ORIG.length).trim() : r.v }));
    if (texts.some(r => !r.v)) tr.fail('a rewrite that changes nothing');
    const sym = choice(texts.map(r => ({ when: r.when, v: r.v })), null);
    const p = t.partsOf([{ when: 'true', v: sym }]);
    if (!p) tr.fail('a text that comes out empty');
    const key = `ZilleWar_Text_${name}${suffix || (/Title$/.test(field) ? '_Title' : '')}`;
    made.push(s5.add('textedit', title, key, { target: `${file}/${name}`, field, mode: append ? 'append' : 'replace', text: p!.text, ...(p!.assembly ? { assembly: p!.assembly } : {}),
      when: 'rule', rule: or(...live.map(r => r.when)), expects: {} }));
    counts.texts++;
  };
  const PROPS: Record<string, string> = { DecisionData: 'DecisionProperties', SituationData: 'SituationProperties', PolicyData: 'PolicyProperties', NewsData: 'NewsProperties', ReportData: 'ReportProperties', JournalEntryData: 'JournalEntryProperties', CodexEntryData: 'CodexEntryProperties' };
  const rewriteOf = (file: string, name: string, rows: Row[], where: string) => {
    if (!t.gameHas(file, name)) { report.notConverted.push({ what: `the war’s words in ${name}`, where, why: 'the game (4.0) has no such record' }); return; }
    const ok = s5.attempt(`the war’s words in ${name}`, where, () => {
      const label = t.gameText(file, name, `${PROPS[file]}.Title`) || name;
      for (const [k, field] of [['title', 'Title'], ['text', 'Description']] as const) {
        const rs = rows.filter(r => r[k]).map(r => ({ when: r.when, v: r[k]! }));
        if (rs.length) oneText(file, name, `${PROPS[file]}.${field}`, rs, `In a war with Wehlen: ${label}${k === 'title' ? ' (title)' : ''}`);
      }
      return true;
    });
    if (ok) counts.records++;
  };
  /** The cases of a rewrite given the game's text: each with its own rule, those that keep the game's left out. */
  const cases = (fn: any, guard: string): Row[] => casesOf(tr.callValue(fn, [t.ORIG])).filter(x => x.v != null && x.v !== t.ORIG)
    .map(x => { if (typeof x.v !== 'string') tr.fail('a text built from a value read from the game'); return { when: and(guard, x.when), text: x.v }; });
  const f = (o: any, k: string) => it.member(o, k);
  // which cities of the three are whose, said outright (3.1 compared sorted lists)
  const three = ['Auremina', 'Isor', 'Nanta'];
  const exactly = (state: string, ours: (city: string) => boolean) => Object.assign(new Sym('b'), { e: and(tr.ruleOf(tr.member('SweepLateSystems', state)), ...three.map(n => `${captured(n)} == ${ours(n)}`)) });
  t.withHooks({ 'SweepLateSystems.PartWith': ([w]) => exactly('Part', n => ![...w].includes(n)), 'SweepLateSystems.LostHolding': ([h]) => exactly('Lost', n => [...h].includes(n)),
    'SweepEarlyKit.BeforeTag': ([o, sentence]) => `${o} ${sentence}` }, {}, () => {
    // SweepEarlyKit.Decision: several rewrites of one decision, the first that isn't null
    const early: Map<string, any[]> = K('SweepEarlyKit', 'DecisionRewrites');
    for (const [name, list] of early) {
      const where = at('SweepEarlyKit', 'Decision');
      const rows = s5.attempt(`the war’s words in ${name}`, where, () => { tr.where = where; return [...list].flatMap(fn => cases(fn, war)); });
      if (rows) rewriteOf('DecisionData', name, rows, where);
    }
    // SweepMiddle.Text: a rule and a rewrite each
    const middle = new Map<string, any[]>();
    for (const x of K('SweepMiddle', 'Texts') as any[]) { const n = f(x, 'Name'); middle.set(n, [...(middle.get(n) ?? []), x]); }
    for (const [name, list] of middle) {
      const where = at('SweepMiddle', 'RegisterDecisionTexts');
      const rows = s5.attempt(`the war’s words in ${name}`, where, () => { tr.where = where; return list.flatMap(x => cases(f(x, 'Rewrite'), tr.ruleOf(tr.callValue(f(x, 'When'), [])))); });
      if (rows) rewriteOf('DecisionData', name, rows, where);
    }
    // SLK: decrees, policies, situations and decisions
    const kinds: Record<string, string> = { decision: 'DecisionData', situation: 'SituationData', policy: 'PolicyData' };
    const late = new Map<string, any[]>();
    for (const x of K('SLK', 'TextEdits') as any[]) { const k = `${f(x, 'Kind')}/${f(x, 'Name')}`; late.set(k, [...(late.get(k) ?? []), x]); }
    let decrees = 0;
    for (const [k, list] of late) {
      const [kind, name] = k.split('/'), where = at('SweepLateSystems', 'Register');
      const rows = s5.attempt(`the war’s words in ${name}`, where, () => { tr.where = where; return list.map(x => ({ when: tr.ruleOf(tr.callValue(f(x, 'When'), [])), title: f(x, 'Title') as string | null, text: f(x, 'Text') == null ? null : `${f(x, 'Append') ? t.ORIG + '\n\n' : ''}${f(x, 'Text')}` })); });
      if (!rows) continue;
      if (kinds[kind]) { rewriteOf(kinds[kind], name, rows, where); continue; }
      if (kind !== 'decree') { report.notConverted.push({ what: `the words of the game’s token status ${name} in a war (${rows.length})`, where, why: 'the kit does not edit the game’s token statuses' }); continue; }
      const ref = `DecreeData/${name}`;
      if (!gameRecord(c.dx, ref)) { report.notConverted.push({ what: `the war’s words in the decree ${name}`, where, why: 'the game (4.0) has no such decree' }); continue; }
      let x: any = mod.items.find(i => i.type === 'decreeedit' && (i as any).decree === ref);
      if (!x) made.push(x = s5.add('decreeedit', `${gameRecord(c.dx, ref)!.fields['DecreeProperties.Title'] ?? name} (in the war)`, `ZilleWar_DecreeEdit_${name}`, { decree: ref, expects: decreeExpects(c.dx, ref) }));
      const v = (x.variants ??= {});
      for (const [a, b] of [['title', 'newTitle'], ['text', 'newDescription']] as const) {
        const rs = rows.filter(r => r[a]).map((r, i) => ({ id: `${b}Late${i + 1}`, rule: rw(r.when), text: r[a]! })).filter(r => r.rule !== 'false');
        if (rs.length) v[b] = [...rs, ...(v[b] ?? [])];
      }
      decrees++;
    }
    report.converted.push({ what: `the game’s own texts reworded while and after a war: ${counts.records} decisions, situations and policies (${counts.texts} texts), ${decrees} decrees`, from: 'SweepEarlyKit.Decision, SweepMiddle.Text, SLK.Situation, Policy, Append, Decision, Decree', to: 'game text edits ZilleWar_Text_* (shown while a rule holds), versions of the game decree edits', route: 'automatic' });
    if (counts.tagged.length) report.handMapped.push({ what: `sentences 3.1 put before a decision’s closing cost tag: ${counts.tagged.join(', ')}`, where: at('SweepEarlyKit', 'BeforeTag'), why: 'the kit adds to the end of the game’s text, so the sentence follows the tag' });
  });

  // Texts set from C# each step: the medicine for the front, the war tax lifted, Manus sent to Zille.
  {
    const seen = new Map<string, Row[]>();
    const note = (file: string) => ([name, title, text]: any[], x: Tr) => {
      if (typeof name !== 'string') x.fail('a text named at run time');
      const k = `${file}/${name}`;
      for (const v of casesOf(text ?? null)) if (v.v != null && typeof v.v !== 'string') x.fail('a text built from a value read from the game');
      seen.set(k, [...(seen.get(k) ?? []), { when: and(x.pathRule(), noteGuard), title: title ?? null, text: text ?? null }]);
      return [];
    };
    let noteGuard = 'true';
    const journal = ([name, text]: any[], x: Tr) => text == null ? [] : note('JournalEntryData')([name, null, text], x);
    const catchTexts: Hooks['calls'] = { 'WorldText.News': note('NewsData'), 'WorldText.Report': note('ReportData'), 'WorldText.RestoreNews': none, 'WorldText.RestoreReport': none, 'WorldText.RestoreCodex': none,
      'FinishManus.Journal': journal, 'SweepMiddle.Journal': journal, 'FinishManus.ReplaceCodex': none, 'FinishManus.DecisionDescription': none, 'EarlyT7Diplomacy.OnStep': none, 'EarlyT7Home.OnStep': none, 'NewsWire.Publish': none, 'NewsWire.PublishReport': none };
    const front: string = own(K('SweepMiddle', 'VarMedicineFront'), 'String');
    const read = (cls: string, fn: string, title: string, calls: Hooks['calls'] = {}, post: (ls: string[]) => string[] = () => []) => s5.attempt(`${title} (${cls}.${fn})`, at(cls, fn), () => t.withHooks({ 'NewsWire.P': (a: any[]) => t.paras(a.flat()), ...catchTexts, ...calls }, {}, () => {
      tr.where = at(cls, fn);
      const lines = post(tr.changes(tr.method(cls, fn), []).split('\n').filter(Boolean));
      if (lines.length) for (const [i, u] of units(lines).entries()) { const g = guardOf(u); step(`${cls}_${fn}${i ? `_${i + 1}` : ''}`, title, g.rule, g.changes); }
      return true;
    }));
    void front;
    read('FinishManus', 'ApplyTexts', 'Manus Sazon sent to Zille');
    // the front the medicine went to is noted by a routine; the texts follow it (and the war, until the choice)
    {
      const sentTo = 'RiziaDLC.Decision_Turn08_SurplusOfMedicine_SendToWarEffort', pales: string = K('WarFlags', 'PalesWar');
      step('MedicineFront', 'The front the surplus medicine went to', `${front} == "" && ${sentTo} == true && ${active} == true`, [`if ${pales} == true then`, `${front} = "both";`, 'else', `${front} = "zille";`, 'end']);
      const before = `${front} == "" && ${sentTo} == false && ${active} == true`;
      const is: Record<string, string> = { zille: or(`${front} == "zille"`, `${before} && ${pales} == false`), both: or(`${front} == "both"`, `${before} && ${pales} == true`) };
      const src = it.classes.get('SweepMiddle')!.members.get('ApplyMedicine')![0].body as any[];
      // the last statements: if (front == "zille") … else if (front == "both") … else restore
      const tail = src.filter((x: any) => x.t === 'if').at(-1);
      s5.attempt('the surplus medicine’s stories', at('SweepMiddle', 'ApplyMedicine'), () => t.withHooks(catchTexts, {}, () => {
        for (const [w, rule] of Object.entries(is)) {
          noteGuard = rule;
          const sc: any = { vars: new Map([['front', { v: w }]]), parent: null, cls: it.classes.get('SweepMiddle'), ienv: null, self: null };
          (tr as any).seq([tail], 0, sc, { lines: [] });
        }
        noteGuard = 'true';
        return true;
      }));
    }
    s5.attempt('the war profits tax lifted', at('EarlyT7', 'OnStep'), () => t.withHooks({ ...catchTexts, 'SweepEarlyKit.Once': () => false, 'EarlyT7.P': (a: any[]) => t.paras(a.flat()) }, {}, () => {
      const src = it.classes.get('EarlyT7')!.members.get('OnStep')![0].body as any[];
      const sc: any = { vars: new Map(), parent: null, cls: it.classes.get('EarlyT7'), ienv: null, self: null };
      (tr as any).seq([src.find((x: any) => x.t === 'if')], 0, sc, { lines: [] });
      return true;
    }));
    for (const [k, rows] of seen) {
      const [file, name] = k.split('/');
      // each case of a text on its own row (an article's paragraphs are one text here)
      const flat = rows.flatMap(r => casesOf(r.text ?? null).map(x => ({ when: and(r.when, x.when), title: r.title, text: x.v as string | null })));
      rewriteOf(file, name, flat, 'WorldText.News, Report (WorldText.cs)');
    }
  }
  // Two phrases of the game's that name the wrong war, once Manus went to Zille.
  {
    const swap = (file: string, name: string, pairs: [string, string][]) => {
      let text = t.gameText(file, name, `${PROPS[file]}.Description`);
      const all = pairs.filter(([a]) => text?.includes(a));
      if (!text || !all.length) { report.notConverted.push({ what: `the war named in ${name}`, where: at('FinishManus', 'ApplyTexts'), why: 'the phrase 3.1 replaced is not in the game’s text' }); return; }
      for (const [a, b] of all) text = text.split(a).join(b);
      rewriteOf(file, name, [{ when: `${manus} == true`, text }], at('FinishManus', 'ApplyTexts'));
    };
    swap('DecisionData', 'Turn07_Decision_Manus_Gone_SentToWar', [['to the front lines in the war against the Grand Duchy of Pales', 'to the front lines in the war for Zille'], ['in the war against the Grand Duchy of Pales', 'in the war for Zille']]);
    swap('CodexEntryData', 'Characters_PartyLeaders_ManusSazon_Commander', [['the Second Reclamation War against Pales', 'the war to liberate Zille, the land his family lost in 1927']]);
    swap('CodexEntryData', 'Characters_PartyLeaders_ManusSazon_DiedInWar', [['during the Invasion of Pales', 'in the war for Zille']]);
  }

  // ================================================================ the money for Zille's resistance, and the charities
  {
    const E = 'EarlyBookkeeping', TEXT = 'DecisionProperties';
    const held = own('ZilleWar.Front_HeldWords', 'String'), words = own('ZilleWar.Front_WehzekWords', 'String');
    made.push(s5.add('facts', 'The cities of Zille on each side of the line, in words', 'ZilleWar_Facts_FrontWords', { facts: [[held, true], [words, false]].map(([flag, ours]) => ({ flag, mode: 'list', rule: '',
      rows: zilleCities.map(n => ({ value: n === 'Zille' ? 'Zille city' : n, rule: rw(`${captured(n)} == ${ours}`) })), otherwise: '', value: '', join: 'and' })) }));
    const mine = zilleCities.map(n => rw(`${captured(n)} == true`)), theirs = zilleCities.map(n => rw(`${captured(n)} == false`));
    const several = or(...theirs.flatMap((a, i) => theirs.slice(i + 1).map(b => and(a, b))));
    /** What a function of 3.1 wrote after the war, for each way the map can stand in words: whether we hold any city, and
     *  whether one city or more is Wehzek. */
    const during = <T>(put: Record<string, (a: any[]) => any>, fn: () => T): T => {
      const was = Object.keys(put).map(k => [k, it.intercepts[k]] as const);
      Object.assign(it.intercepts, put);
      try { return fn(); } finally { for (const [k, v] of was) if (v) it.intercepts[k] = v; else delete it.intercepts[k]; }
    };
    const byMap = (fn: string, name: string) => ([[['Auremina'], and(or(...mine), several)], [['Auremina', 'Isor', 'Nanta'], and(or(...mine), not(several))], [[], and(...theirs)]] as [string[], string][]).map(([ours, when]) => ({ when,
      r: during({ 'Variables.GetBool': ([n]) => ours.some(x => it.runStatic('ZilleOperation', 'CapturedVar', [x]) === n), 'Front.Join': ([l]) => `{${[...l].join() === ours.join() ? held : words}}` },
        () => (it.runStatic(E, fn, []) as Map<string, any>).get(name)) }));
    /** A decision's words in a war: its text and each option's, by the state of the war. */
    const reword = (name: string, where: string, states: { when: string; r: any }[]) => s5.attempt(`the war's words in ${name}`, where, () => {
      tr.where = where;
      const label = t.gameText('DecisionData', name, `${TEXT}.Title`) || name;
      oneText('DecisionData', name, `${TEXT}.Description`, states.map(s => ({ when: s.when, v: f(s.r, 'Description') })), `In a war with Wehlen: ${label}`);
      const options = (gameRecord(c.dx, `DecisionData/${name}`)?.fields[`${TEXT}.Options`] as any[] | undefined) ?? [];
      if (states.some(s => f(s.r, 'Options').length !== options.length)) tr.fail('the decision has other options on 4.0');
      options.forEach((_, i) => {
        // one state's words after another's: those said twice are one version
        const rows: { when: string; v: string }[] = [];
        for (const s of states) { const v = [...f(s.r, 'Options')][i], had = rows.find(x => x.v === v); if (had) had.when = or(had.when, s.when); else rows.push({ when: s.when, v }); }
        oneText('DecisionData', name, `${TEXT}.Options.${i}.Text`, rows, `In a war with Wehlen: ${label} (option ${i + 1})`, `_Option${i + 1}`);
      });
      return true;
    });
    /** What OnFundingChosen does for an option picked in the war, or after it (where it knew the option by its place too). */
    const funded = (name: string, text: string, on: boolean, turn: number) => t.withHooks({
      'Variables.GetBool': ([n]) => n === declared || (on && n === active), [`${E}.DividedText`]: () => K(E, 'WarText'), [`${E}.LostText`]: () => K(E, 'WarText') },
      { 'GameState.CurrentTurnNum': () => turn }, () => {
        const lines = tr.changes(tr.method(E, 'OnFundingChosen'), [new Rec('DecisionOptionInfo', [], {}, { DecisionName: name, Text: text })]).split('\n').filter(Boolean);
        if (!lines.length && on) tr.fail('an option that does nothing');
        return lines;
      });
    const fighting = `${war} && ${lib} == false && ${active} == true`, quiet = `${war} && ${lib} == false && ${active} == false`;
    for (const [turn, name] of [[5, K(E, 'Funding5')], [7, K(E, 'Funding7')]] as [number, string][]) {
      const war3 = K(E, 'WarText').get(name);
      reword(name, at(E, 'RewriteFundingDecisions'), [{ when: fighting, r: war3 },
        ...byMap('DividedText', name).slice(0, 2).map(x => ({ when: and(quiet, `${cityHeld} == true`, x.when), r: x.r })),
        ...byMap('LostText', name).map(x => ({ when: and(quiet, `${cityHeld} == false`, x.when), r: x.r }))]);
      // what the money does: 3.1 acted as the option was picked; here the step after, by the item the game's option sets
      s5.attempt(`what the resistance does with the money of turn ${turn}`, at(E, 'OnFundingChosen'), () => {
        tr.where = at(E, 'OnFundingChosen');
        const options = (gameRecord(c.dx, `DecisionData/${name}`)?.fields[`${TEXT}.Options`] as any[] | undefined) ?? [];
        const cases: { when: string; lines: string[] }[] = [];
        options.slice(0, 5).forEach((o, i) => {
          const picked = `${/RiziaDLC\.Decision_\w+(?= = true)/.exec(o.Instruction)?.[0] ?? tr.fail('an option that notes nothing')} == true`;
          // what 3.1 did for the option in a war that is on: the garrison's strength, and its reports
          const lines = funded(name, [...f(war3, 'Options')][i], true, turn);
          const had = cases.find(x => x.lines.join() === lines.join());
          if (had) had.when = or(had.when, picked); else cases.push({ when: picked, lines });
        });
        const done = own(`ZilleWar.E_FundingAnswered_T${turn}`, 'Boolean');
        return step(`FundingAnswered_T${turn}`, `What Zille’s resistance does with the money of turn ${turn}`, `${fighting} && ${CUR} == ${turn} && ${done} == false && (${cases.map(x => x.when).join(' || ')})`, [`${done} = true;`, ...chainLines(cases)]);
      });
      // after the war the money keeps the networks alive underground: one report, whoever got it
      const under = own(`ZilleWar.E_UndergroundPaid_T${turn}`, 'Boolean');
      s5.attempt(`the resistance’s money of turn ${turn}, after the war`, at(E, 'OnFundingChosen'), () => {
        const options = (gameRecord(c.dx, `DecisionData/${name}`)?.fields[`${TEXT}.Options`] as any[] | undefined) ?? [];
        const lines = funded(name, [...f(war3, 'Options')][0], false, turn);
        const paid = options.slice(0, 5).map(o => `${/RiziaDLC\.Decision_\w+(?= = true)/.exec(o.Instruction)![0]} == true`).join(' || ');
        return step(`FundingUnderground_T${turn}`, `Zille’s resistance on Crown money after the war (turn ${turn})`, `${quiet} && ${CUR} == ${turn} && ${under} == false && ${own(`ZilleWar.E_FundingAnswered_T${turn}`, 'Boolean')} == false && (${paid})`, [`${under} = true;`, ...lines]);
      });
    }
    const R = 'SweepEarlyReligion';
    reword(K(R, 'Charities'), at(R, 'RewriteCharities'), [{ when: `${war} && ${active} == true`, r: K(R, 'CharitiesWar') }, { when: `${war} && ${active} == false`, r: K(R, 'CharitiesAfter') }]);
    report.converted.push({ what: 'the resistance funding of turns 5 and 7 and the charities of turn 6 in a war: their words, their options’ words, and what the resistance does with the money', from: `${E}.cs, ${R}.cs`, to: 'game text edits, routines ZilleWar_Routine_FundingAnswered_*', route: 'translated' });
  }

  // ================================================================ options of the game's decisions
  {
    const expects = (record: string) => { const e: Record<string, string> = {}; noteRecord(e, mod.pack, 'DecisionData', record); if (!Object.keys(e).length) report.problems.push(`${record}: the records index has no such decision`); return e; };
    const yacht = 'Turn05_Decision_RoyalYachtRestoration';
    s5.attempt('the royal yacht as a hospital ship', at('SweepEarlyT5Family', 'OnDecisionFinished'), () => t.withHooks({ 'SweepEarlyKit.P': a => t.paras(a.flat()), 'SweepEarlyKit.Lua': runLua, 'Lua.Run': runLua }, {}, () => {
      tr.where = at('SweepEarlyT5Family', 'OnDecisionFinished');
      const text: string = K('SweepEarlyT5Family', 'HospitalOption');
      const effects = tr.changes(tr.method('SweepEarlyT5Family', 'OnDecisionFinished'), [new Rec('DecisionOptionInfo', [], {}, { DecisionName: yacht, Text: text })]);
      made.push(s5.add('decisionedit', 'Royal Yacht Restoration: a hospital ship for the war', 'ZilleWar_DecisionEdit_RoyalYacht', { record: yacht, expects: expects(yacht), added: [{ text, cond: rw(`${active} == true && RiziaDLC.Resources_Budget >= 1`), effects: rw(effects) }] }));
      return true;
    }));
    const medicine: string = K('SweepMiddle', 'Medicine'), only: string = K('SweepMiddle', 'MedicineWarCondition');
    const opts = (gameRecord(c.dx, `DecisionData/${medicine}`)?.fields['DecisionProperties.Options'] as any[] | undefined) ?? [];
    const i = opts.findIndex(o => String(o.Condition ?? '').trim() === only);
    if (i < 0) report.notConverted.push({ what: 'medicine for the war effort while only the Zille war is fought', where: at('SweepMiddle', 'WidenMedicineOption'), why: 'the option was not found on 4.0' });
    else made.push(s5.add('decisionedit', 'Surplus of Medicine: also for the war in Zille', 'ZilleWar_DecisionEdit_Medicine', { record: medicine, expects: expects(medicine), options: [{ ...newOptionChange(), at: String(i), orIf: rw(`${active} == true`) }] }));
    report.converted.push({ what: 'two options of the game’s decisions: the royal yacht as a hospital ship, the surplus medicine for the Zille front', from: 'SweepEarlyT5Family.OnDecisionShow, OnDecisionFinished; SweepMiddle.WidenMedicineOption', to: 'game decision edits ZilleWar_DecisionEdit_*', route: 'hand-mapped' });
  }
  void Instance; void not;
  return { stories, councilOffered, manus };
}

/** The four scenes 3.1 added from C#: each placed with a scene of the game in the step 3.1 waited for. */
export function portScenes(c: Slice5, s5: S5, x: LateCtx) {
  const { z, mod, report } = c;
  const it = z.interp;
  const K = (cls: string, name: string): any => it.member(new TypeRef(cls), name);
  const { own, at } = s5;
  const war = `${x.declared} == true`, over = `${K('WarFlags', 'Over')} == true`, CUR = x.cur;
  const scene = (conv: string, key: string, title: string, subtitle: string, type: string, token: string, condition: string, onBegin: string, fragments: string[], from: string, order?: any) => {
    const ns = z.talks.filter(t => t.conv === conv).flatMap(t => t.nodes);
    const start = ns.find(n => n.hooks.some(h => h.at.sel === 'start' && h.at.conv === conv)) ?? ns[0];
    if (!start) { report.problems.push(`${conv}: not found in the 3.1 source`); return; }
    const r = structure(ns, start.name, x.rename, x.gameLink);
    const [first, ...more] = fragments.map((fragment, i) => ({ key: `${key}${i ? `_${i + 1}` : ''}`, title, subtitle, placement: { mode: 'with' as const, fragment }, token, condition }));
    const co: Conversation = { key: first.key, autoKey: false, title, subtitle, type, token, placement: first.placement, condition, onBegin, onEnd: '', body: r.body, sections: r.sections, repeats: more, ...(order ? { order } : {}) } as any;
    mod.conversations.push(co);
    for (const q of r.problems) report.notConverted.push({ what: `${conv}: a line or link`, why: q });
    report.converted.push({ what: `“${title}” (${ns.length} nodes)`, from, to: `conversation ${key}`, route: 'automatic (placement by hand)' } as any);
  };
  const palace = x.tokenName('RiziaCityPorteDrazon');
  const STEP1 = ['Turn05_FPnT_WehlenNegotiations', 'Turn06_Decision_MalenyevistWorkersStrike', 'Turn07_Decision_OP1_MilitiaJoinsWar', 'Turn08_Decision_VendonesamLoses', 'Turn9_FPnT_Mediation', 'Turn10_RelationshipAnnouncement'];
  const offered = own(K('EarlyT5', 'VarCouncilOffered'), 'Boolean');
  scene(K('EarlyT5', 'CouncilConv'), 'ZilleWar_EarlyCouncil', 'The Council After Konstantium', 'Council Chambers, Palas Rezna', 'Administration', palace,
    `${war} && ${x.active} == true && ${offered} == false`, `${offered} = true;`, [STEP1[0]], at('EarlyT5', 'OnStep'),
    { after: [], before: ['ZilleWar_Council', 'ZilleWar_Call_Beatrice', 'ZilleWar_Call_Alvarez', 'ZilleWar_Call_Saltana', 'ZilleWar_Call_Hegel_Cable', 'ZilleWar_Call_Smolak'], blocksWar: true, blocksTurnEnd: false });
  const called = own(K('LateT9', 'VarCallOffered'), 'Boolean');
  scene(K('LateT9', 'CallConv'), 'ZilleWar_Late_SmolakT9', 'An Evening in Monqiz', 'Palas Toras, Monqiz', 'ForeignPolicyAndTrade', 'Rizia_City_Monqiz', `${war} && ${called} == false`, `${called} = true;`, ['Turn9_FPnT_CallWithSmolak'], at('LateT9', 'OnStep'));
  const RH = 'ReactionsHome', carlos = own(K(RH, 'VarCarlosAudience'), 'Boolean'), court: string = K(RH, 'DecCourt'), inquiry: string = K(RH, 'DecInquiry');
  const later = (d: string) => `${d} == true && ${CUR} > ${own(`${d}_Turn`, 'Integer')}`;
  scene(K(RH, 'CarlosConv'), 'ZilleWar_Late_CarlosAudience', 'An Audience with General Carlos', 'Palas Rezna, Porte Drazon', 'SecurityAndOrder', palace,
    `${war} && ${over} && ${K('ZilleCampaign', 'VarLiberated')} == false && ${carlos} == false && ((${later(court)}) || (${court} == false && ${later(inquiry)})) && RiziaDLC.Carlos_Arrested == false && RiziaDLC.Carlos_Deranked == false`,
    `${carlos} = true;`, STEP1, at(RH, 'OfferCarlos'));
  const FM = 'FinishManus', done = own(K(FM, 'VarVinaDone'), 'Boolean'), fate = own(K(FM, 'VarFate'), 'String'), fateTurn = own(K(FM, 'VarFateTurn'), 'Integer');
  const away = ['Vina_Hostage', 'Vina_Escapes', 'Vina_EarlyExile', 'Vina_TravelsAbroad', 'Vina_FuneralHappened'].map(v => `RiziaDLC.${v} == false`).join(' && ');
  scene(K(FM, 'VinaConv'), 'ZilleWar_Late_ManusVina', 'News from Zille', 'The King’s study, Palas Rezna', 'Personal', palace,
    `(${fate} == "decorated" || ${fate} == "wounded" || ${fate} == "killed" || ${fate} == "missing") && ${done} == false && ${CUR} >= ${fateTurn} && ${away}`, `${done} = true;`,
    ['Turn07_FPnT_DukeVisit', 'Turn07_P_TorasDinner', 'Turn08_Decision_NewManufacturing', 'Turn08_Decision_SurplusOfMedicine', 'Turn9_FPnT_MITZ_BoardMeeting', 'Turn9_FPnT_ZilleReferendumInterference', 'Turn10_P_BirthdayGathering', 'Turn10_War_Pales_Loss'], at(FM, 'OfferVina'));
  report.handMapped.push({ what: 'when the four scenes 3.1 added from C# come up', where: 'EarlyT5.OnStep, LateT9.OnStep, ReactionsHome.OfferCarlos, FinishManus.OfferVina', why: '3.1 added them in the step their rule first held; the port places each with a scene of the game in those steps, and its rule decides' },
    { what: 'Smolak’s call of turn 8 (ZilleWar/Late/SmolakT8)', where: at('LateT8', 'OnStep'), why: 'it needs a war still fought on turn 8, which no 3.1 game reached: left out' });
}
