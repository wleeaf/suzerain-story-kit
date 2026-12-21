// Slice 6 of the Zille War import: news, reports, codex and the game's texts in a war game (F22-F25).
//
// 3.1 published its press from C# step functions: SupplyNews (what happened on the supply calls, the step after), WorldVoices
// (the war's calendar: the home front, editorials, abroad, two wars, after the war), ReactionsPress (the papers on the King's
// policies), and NewsWire's packages (the declaration, each phase, the end of the war). Each item was published once, its
// text as it stood at that moment. Here each step function is translated by csx.ts (through the decrees' translator, which
// knows the game's state and turns NewsWire.Publish and Report into news and report items, one per text the C# can print)
// into routines that run every step and publish once. The game's own texts rewritten, added to or hidden in a war game
// (WorldPress, PalesIncidentPress, WorldText, Vanilla.Hide*) become game text edits while a rule holds; the codex entries
// of the war (WorldCodex) become codex entries, and the game's entries amended become text edits.
import type { Item } from '../../editor/src/lib/model.ts';
import { Tr, Sym, Paras, Cat, Each, and, or, not, lift, choice, chainOf, casesOf, chainLines, piecesToParts, liveRows, type Hooks } from './csx.ts';
import { EnumVal, TypeRef } from './interp.ts';
import { phaseHooks, phaseKeeps, perValue, paperHooks } from './phases.ts';
import { keptName, warFacts } from '../../editor/src/lib/types/warop.ts';
import { units, guardOf, paras, type Slice5, type portDecrees } from './decrees.ts';
import { fieldText } from '../../editor/src/lib/types/textedit.ts';
import { portBooks } from './books.ts';
import { markGuards } from './rules.ts';
import { gameRecord } from '../../editor/src/lib/types/schema.ts';

type S5 = ReturnType<typeof portDecrees>;

/** A yes/no read from a rule. */
const yes = (rule: string) => Object.assign(new Sym('b'), { e: rule });

export function portPress(c: Slice5, s5: S5) {
  const { z, report, rewrite: rw } = c;
  const it = z.interp;
  const K = (cls: string, name: string) => it.member(new TypeRef(cls), name);
  const { tr, hooks, at, own, skip, routine } = s5;
  const made: Item[] = [];
  const gameHas = (file: string, name: string) => (c.dx?.entities ?? []).some((e: any) => e.file === file && e.name === name);
  // the papers print a memory item's value where 3.1 printed it (the game fills it in when it shows the story)
  tr.placeholders = true;
  hooks.calls!['SupplyNews.P'] = args => paras(args);
  hooks.calls!['ReactionsPress.P'] = args => paras(args);
  // a text memory item, empty when never set (3.1 read "nil" as empty too)
  const strOf = ([n]: any[], t: Tr) => typeof n === 'string' ? Object.assign(new Sym('s'), { e: n }) : t.fail('a memory item named at run time');
  hooks.setters!['NewsWire._logged'] = '';
  // Lists of places in words: a fact that keeps the list, and the text shows it ("Isor and Nanta").
  const wordFacts: any[] = [];
  const wordsOf = new Map<string, string>();
  const words = (rows: { value: string; rule: string }[]): string => {
    const sig = JSON.stringify(rows);
    if (wordsOf.has(sig)) return wordsOf.get(sig)!;
    const name = own(`ZilleWar.Words_${wordsOf.size + 1}`, 'String');
    wordFacts.push({ flag: name, mode: 'list', rule: '', rows, otherwise: '', value: '', join: 'and' });
    wordsOf.set(sig, name);
    return name;
  };
  /** A list in words with its first word capitalized: each row capitalized while no row before it holds. */
  const capWords = (name: string): string | null => {
    const up0 = (x: string) => x && !x.startsWith('{') ? x[0].toUpperCase() + x.slice(1) : x;
    const f = wordFacts.find(w => w.flag === name);
    if (!f) {
      // a fact of the mod's that picks a text (the men lost: "a few dozen"): a copy with each text capitalized
      const g = c.mod.items.filter(i => i.type === 'facts').flatMap(i => i.facts as any[]).find(x => x.flag === name);
      if (!g || g.mode !== 'first') return null;
      const cap = own(`${name}_Cap`, 'String');
      if (!wordFacts.some(w => w.flag === cap)) wordFacts.push({ ...g, flag: cap, rows: g.rows.map((r: any) => ({ ...r, value: up0(r.value) })), otherwise: up0(g.otherwise) });
      return cap;
    }
    const rows: { value: string; rule: string }[] = [];
    f.rows.forEach((r: any, i: number) => {
      const before = f.rows.slice(0, i).map((x: any) => x.rule);
      const up = r.value ? r.value[0].toUpperCase() + r.value.slice(1) : r.value;
      if (up === r.value || !before.length) rows.push({ value: up, rule: r.rule });
      else rows.push({ value: up, rule: and(r.rule, ...before.map((b: string) => not(b))) }, { value: r.value, rule: and(r.rule, or(...before)) });
    });
    return words(rows);
  };
  hooks.listText = items => words(items.map(x => ({ value: x.v, rule: rw(x.when) })));
  const cap = (c0: string) => `${it.member(new TypeRef('ZilleOperation'), 'CapturedVar').fn([c0], {})} == true`;
  const held = (c0: string) => rw(cap(c0)), free = (c0: string) => `!(${held(c0)})`;
  const list = (items: { when: string; v: string }[]) => Object.assign(new Sym('list'), { items });
  const shownWords = (rows: { value: string; rule: string }[]) => Object.assign(new Sym('s'), { e: words(rows) });
  const zilleCities: string[] = [...K('AfterAction', 'ZilleCities')];
  const rizianCities: string[] = ((z.interp.statics.get('ZilleData.Towns')?.v ?? []) as any[]).map(r => r.props).filter(t => t.Side !== 'zille' && t.Role === 'city').map(t => t.Name);
  const occupied = (t0: string) => rw(`${it.member(new TypeRef('WarFlags'), 'Occupied').fn([t0], {})} == true`);
  const placeHooks: Record<string, (a: any[], t: Tr) => any> = {
    'AfterAction.HeldNow': () => list(zilleCities.map(c0 => ({ when: held(c0), v: c0 }))),
    'NewsWire.RizianOccupied': () => list(rizianCities.map(t0 => ({ when: occupied(t0), v: t0 }))),
    // the places each side holds, in words (NewsWire.HeldByWehlen, HeldByRizia)
    'NewsWire.HeldByWehlen': () => shownWords([
      { value: 'the city of Zille', rule: free('Zille') },
      { value: 'the northern ports of Isor and Nanta', rule: and(free('Isor'), free('Nanta')) },
      { value: 'the northern port of Isor', rule: and(free('Isor'), held('Nanta')) },
      { value: 'the northern port of Nanta', rule: and(held('Isor'), free('Nanta')) },
      { value: 'the hills around Auremina', rule: free('Auremina') }]),
    'NewsWire.HeldByRizia': () => shownWords([
      { value: 'the city of Zille', rule: held('Zille') }, { value: 'its harbor', rule: held('Zille') },
      { value: 'the gold hills of Auremina', rule: held('Auremina') },
      { value: 'the ports of Isor and Nanta', rule: and(held('Isor'), held('Nanta')) },
      { value: 'the port of Isor', rule: and(held('Isor'), free('Nanta')) },
      { value: 'the port of Nanta', rule: and(free('Isor'), held('Nanta')) }]),
  };
  // Places of a list read from the game ("the city of Zille, Auremina and the ports of Isor and Nanta"): its words, the
  // two ports together where both are in it (AfterAction.Places)
  placeHooks['AfterAction.Places'] = ([l0]: any[], t: Tr) => lift([l0], ([l]) => {
    if (!(l instanceof Sym && l.k === 'list')) return t.callValue(t.method('AfterAction', 'Places'), [l]);
    const when = (c0: string) => l.items.find((i: any) => i.v === c0)?.when ?? 'false';
    const place = (c0: string): string => it.runStatic('AfterAction', 'Place', [c0]);
    const rows: { value: string; rule: string }[] = [];
    for (const x of l.items as { v: string; when: string }[]) {
      if (x.v === 'Isor') rows.push({ value: 'the ports of Isor and Nanta', rule: rw(and(x.when, when('Nanta'))) }, { value: place('Isor'), rule: rw(and(x.when, not(when('Nanta')))) });
      else if (x.v === 'Nanta' && l.items.some((i: any) => i.v === 'Isor')) rows.push({ value: place('Nanta'), rule: rw(and(x.when, not(when('Isor')))) });
      else rows.push({ value: place(x.v), rule: rw(x.when) });
    }
    return shownWords(rows.filter(r => r.rule !== 'false'));
  });
  // A list in words capitalized (NewsWire.Cap, WorldCodex.Cap of "the city of Zille and Auremina")
  const capOf = (x: any, t: Tr): any => {
    if (x instanceof Sym && x.k === 'c') return lift([x], ([y]) => capOf(y, t));
    if (typeof x === 'string' || x == null) return x ? x[0].toUpperCase() + x.slice(1) : x;
    // a text of pieces: its first piece that says something
    if (x instanceof Cat) { const i = x.segs.findIndex((g: any) => g != null && g !== ''); return i < 0 ? x : new Cat(x.segs.map((g: any, j: number) => j === i ? capOf(g, t) : g)); }
    const n = x instanceof Sym && x.k === 's' ? capWords(x.e) : null;
    return n ? Object.assign(new Sym('s'), { e: n }) : t.fail('a capital letter on text read from the game');
  };
  for (const k of ['NewsWire.Cap', 'AfterAction.Cap', 'WorldCodex.Cap']) placeHooks[k] = ([s0]: any[], t: Tr) => capOf(s0, t);
  // Join of a list read from the game: its words (NewsWire.Join, Front.Join)
  for (const k of ['NewsWire.Join', 'Front.Join']) placeHooks[k] = ([l0]: any[], t: Tr) => lift([l0], ([l]) => l instanceof Sym && l.k === 'list' ? Object.assign(new Sym('s'), { e: words(l.items.map((x: any) => ({ value: String(x.v), rule: rw(x.when) }))) }) : t.callValue(t.method(k.split('.')[0], 'Join'), [l]));
  // the Zille cities held, in words, as a list of this slice's (so a text can capitalize it): Front.HeldWords translated
  const heldLeaves = ['Front.HeldWords', 'ZilleWar.Front.HeldWords'].map(k => [k, hooks.leaves![k]] as const);
  for (const [k] of heldLeaves) delete hooks.leaves![k];
  const placeAdded = Object.keys(placeHooks).filter(k => !hooks.calls![k]);
  for (const k of placeAdded) hooks.calls![k] = placeHooks[k];
  const added = ['SupplyWar.Str', 'ZilleCampaign.Str'].filter(k => !hooks.calls![k]);
  for (const k of added) hooks.calls![k] = strOf;
  // The phases fought, read from what the operation keeps for each phase (phases.ts): Front.All, Front.Of, a phase's number.
  const op = c.mod.items.find(i => i.type === 'warop' && i.key === 'ZilleWar_Op_NorthernCrown');
  if (!op) throw new Error('the war operation is not made yet');
  const W = (n: string): string => rw(K('WarCouncil', n));
  const idOf = (x: string) => x.replace(/ /g, '');
  const portsAim: string = it.member(it.runStatic('ZilleCampaign', 'Info', [new EnumVal('Objective', 'Ports')]), 'Target');
  const pv = { lastWon: W('VarLastWon'), lastObjective: W('VarLastObjective'), lastAim: W('VarLastAim'),
    gained: (x: string) => `ZilleWar.Council_Gained_${idOf(x)}`, lostNow: (x: string) => `ZilleWar.Council_LostNow_${idOf(x)}`,
    aims: [...zilleCities, portsAim], places: [...zilleCities, ...rizianCities] };
  op.keeps = phaseKeeps(pv).map(item => ({ item }));
  const ph = phaseHooks(it, c.mod, op, pv);
  const phaseAdded = [...Object.keys(ph.calls!).filter(k => !hooks.calls![k]).map(k => ['calls', k] as const), ...Object.keys(ph.leaves!).filter(k => !hooks.leaves![k]).map(k => ['leaves', k] as const)];
  for (const [w, k] of phaseAdded) (hooks as any)[w][k] = (ph as any)[w][k];
  if (!hooks.calls!['NewsWire.MonthsOfWar']) { hooks.calls!['NewsWire.MonthsOfWar'] = perValue('NewsWire.MonthsOfWar', [1, 2, 3]); phaseAdded.push(['calls', 'NewsWire.MonthsOfWar']); }
  /** A text told for each phase (Each) as a group of parts: the phase's text in parts, under the rule it is told by. */
  let groupN = 0;
  const groupOf = (e: Each, when: string) => {
    const sub = piecesToParts(e.v, x => tr.shown(x) ?? tr.fail('a phase’s text built from a value read from the game'));
    const parts = sub.map(rows => ({ id: `g${++groupN}`, para: false, choices: liveRows(rows.map(r => ({ id: `g${++groupN}`, rule: rw(and(when, r.rule)), text: r.text })).filter(x => x.rule !== 'false')) }))
      .filter(p => p.choices.length);
    for (const p of parts) for (const x of p.choices) if (x.rule === 'true') x.rule = '';
    return { id: `g${++groupN}`, para: true, choices: [], each: { op: e.op, pick: e.pick, para: e.sep.includes('\n'), parts } };
  };
  const counts = { routines: 0, news0: s5.newsCount(), reports0: s5.reportsMade };
  /** Changes of a step function: the "if … end" blocks each a routine that runs every step, its guard as its rule. */
  const stepRoutines = (cls: string, fn: string, keyBase: string, title: string, guard: string, args: any[] = [], post: (ls: string[]) => string[] = x => x) => {
    return !!s5.attempt(`${title} (${cls}.${fn})`, at(cls, fn), () => {
      tr.where = at(cls, fn);
      const lines = post(tr.changes(tr.method(cls, fn), args).split('\n'));
      const us = units(lines);
      us.forEach((u, i) => {
        const g = guardOf(u);
        made.push(routine(`${keyBase}${us.length > 1 ? `_${i + 1}` : ''}`, `${title}${us.length > 1 ? ` (${i + 1})` : ''}`, 'step' as any, and(guard, g.rule), g.changes.join('\n')));
        counts.routines++;
      });
      return true;
    });
  };
  const withHooks = <T>(add: Hooks['calls'], leaves: Hooks['leaves'], fn: () => T): T => {
    const saved: [string, any, 'calls' | 'leaves'][] = [];
    for (const [k, v] of Object.entries(add ?? {})) { saved.push([k, hooks.calls![k], 'calls']); hooks.calls![k] = v; }
    for (const [k, v] of Object.entries(leaves ?? {})) { saved.push([k, hooks.leaves![k], 'leaves']); hooks.leaves![k] = v; }
    try { return fn(); } finally {
      for (const [k, v, w] of saved.reverse()) { if (v === undefined) delete (hooks as any)[w][k]; else (hooks as any)[w][k] = v; }
    }
  };

  // ---------------------------------------------------------------- SupplyNews: once each, the step after the call
  {
    const flagOf = (key: string) => `ZilleWar.SupNews_${key}`;
    let ok = 0, failed = 0;
    // The price of Smolak's ceasefire: 3.1 listed in words the demands he made that the King had not met already. Here a
    // list fact names them, and the story is told two ways: he asked for something, or for nothing new.
    const quietPrice = (publish: any, t: Tr, o: { lines: string[] }) => {
      const V = (n: string): string => K('SupplyWar', n), kind = V('VarCeasefireTerms'), snapped = V('VarPreSnapped');
      const open = (pre: string) => `(${snapped} == false || ${V(pre)} == false)`;
      const told = (asked: { kind: string; yes: string[] }, words: ((s: string) => string) | null) => {
        const str = hooks.calls!['SupplyWar.Str'], get = hooks.calls!['Variables.GetBool'], P = hooks.calls!['SupplyNews.P'], pub = hooks.calls!['NewsWire.Publish'];
        const deep = (v: any): any => typeof v === 'string' ? words!(v) : v instanceof Cat ? new Cat(v.segs.map(deep))
          : v instanceof Sym && v.k === 'c' ? choice(v.cases.map((x: any) => ({ when: x.when, v: deep(x.v) })), deep(v.other)) : v;
        const out = { lines: [] as string[] };
        try {
          hooks.calls!['SupplyWar.Str'] = (a, x) => a[0] === kind ? asked.kind : str(a, x);
          hooks.calls!['Variables.GetBool'] = (a, x) => /Ceasefire_Pre/.test(String(a[0])) ? asked.yes.includes(a[0]) : get(a, x);
          if (words) {
            hooks.calls!['SupplyNews.P'] = (a, x) => P(a.flat().map(deep), x);
            hooks.calls!['NewsWire.Publish'] = ([k, ...rest], x) => pub([`${k}Price`, ...rest], x);
          }
          t.callEffect(publish, [], out);
        } finally { Object.assign(hooks.calls!, { 'SupplyWar.Str': str, 'Variables.GetBool': get, 'SupplyNews.P': P, 'NewsWire.Publish': pub }); }
        return out.lines;
      };
      const terms: { value: string; rule: string }[] = [], src = z.files['SupplyNews.cs'] ?? '';
      for (const [start, rule] of [['the extradition of Ricardus Toras', `${kind} == "full" && ${snapped} == true && ${V('VarPreRico')} == true`],
        ['the closure of Rizia', `(${kind} == "full" || ${kind} == "reduced") && ${open('VarPreBan')}`], ['full civil rights for Wehzeks', `${kind} == "rights" || ${open('VarPreRights')}`]]) {
        const value = new RegExp(`asked\\.Add\\("(${start}[^"]*)"\\)`).exec(src)?.[1];
        if (!value) t.fail('a demand of Smolak’s not found in the source');
        terms.push({ value: value!, rule: rw(rule) });
      }
      const words = own('ZilleWar.Ceasefire_AskedWords', 'String');
      made.push(s5.add('facts', 'What Smolak asked for his ceasefire, in words', 'ZilleWar_Facts_CeasefireAsked', { facts: [{ flag: words, mode: 'list', rule: '', rows: terms, otherwise: '', value: '', join: 'and' }] }));
      const nothing = told({ kind: 'full', yes: [snapped, V('VarPreBan'), V('VarPreRights')] }, null);
      const price = told({ kind: 'rights', yes: [] }, x => x.replaceAll(terms[2].value, `{${words}}`));
      o.lines.push(...chainLines([{ when: terms.map(x => `(${x.rule})`).join(' || '), lines: price }, { when: 'true', lines: nothing }]));
    };
    const onceHook = ([key, when, publish]: any[], t: Tr) => {
      if (typeof key !== 'string') t.fail('a story named at run time');
      const flag = own(flagOf(key), 'Boolean');
      const rule = and(t.pathRule(), t.ruleOf(when), `${flag} == false`);
      const saved = t.path.splice(0);
      try {
        const r = s5.attempt(`the supply war’s story “${key}”`, at('SupplyNews', 'OnStep'), () => {
          const o = { lines: [] as string[] };
          if (key === 'SmolakAccepted') quietPrice(publish, t, o); else t.callEffect(publish, [], o);
          return routine(`ZilleWar_Routine_SupNews_${key}`, `The papers on the supply war: ${key}`, 'step' as any, rw(rule), rw([`${flag} = true;`, ...o.lines].join('\n')));
        });
        if (r) { made.push(r); counts.routines++; ok++; } else failed++;
      } finally { t.path.push(...saved); }
      return [];
    };
    // the Rizian towns the Wehzek army holds, read from the war's own record of them (3.1 looked at the tiles)
    withHooks({ 'SupplyNews.Once': onceHook, 'ZilleCampaign.CurrentOwners': () => null,
      'ZilleCampaign.IsEnemy': ([, tile]) => { const town = (it.statics.get('ZilleData.Towns')!.v as any[]).find(x => it.member(x, 'Tile') === tile); return yes(`${it.runStatic('WarFlags', 'Occupied', [it.member(town, 'Name')])} == true`); } }, { 'ZilleData.Towns': () => it.statics.get('ZilleData.Towns')!.v }, () => {
      for (const fn of ['Rumburg', 'Lespia', 'Navy', 'Others', 'Surprises']) {
        try { tr.where = at('SupplyNews', fn); tr.changes(tr.method('SupplyNews', fn)); }
        catch (e) { skip(`the supply war’s stories (SupplyNews.${fn})`, e, at('SupplyNews', fn)); }
      }
    });
    report.converted.push({ what: `the papers and the embassies on the supply war: ${ok} stories, each once, the step after the call (${failed} not converted)`, from: 'SupplyNews.cs', to: 'routines ZilleWar_Routine_SupNews_*, news ZilleWar_News_Sup*, reports ZilleWar_Report_Sup*', route: 'automatic' });
  }

  // ---------------------------------------------------------------- WorldVoices: the war's calendar
  {
    // WorldSystems.Once: a yes/no of its own per key; the block it guards sets it (marked below).
    const doneOf = (key: string) => `ZilleWar.World_Done_${key.replace(/[^A-Za-z0-9_]/g, '_')}`;
    const onceHook = ([key]: any[], t: Tr) => {
      if (typeof key !== 'string') t.fail('a story named at run time');
      return Object.assign(new Sym('b'), { e: `${own(doneOf(s5.plainKey(key)), 'Boolean')} == false` });
    };
    let voices = 0;
    const r0 = counts.routines;
    withHooks({ 'WorldSystems.Once': onceHook }, {}, () => {
      // Each part of the calendar on its own, under the rule WorldVoices.OnStep calls it with (a part the translator
      // can't express doesn't take the others with it).
      const W = (n: string) => { tr.where = at('WorldSystems', n); return tr.member('WorldSystems', n); };
      const R = (n: string) => tr.ruleOf(W(n));
      const step = (n: number) => `RiziaDLCSetup.CurrentStep >= ${n}`;
      const base = and(R('Declared'), step(2)), active = and(base, R('Active'));
      const warTurn = W('WarTurn');
      const wr = (n: number) => tr.ruleOf(tr.bin('==', warTurn, n));
      const parts: [string, string, any[], string][] = [
        ['OnDeclaration', and(active, wr(1)), [], 'the declaration’s first consequences'],
        ['HomeFront', active, [warTurn], 'the home front'],
        ['Editorials', and(active, step(3)), [warTurn], 'the editorials'],
        ['GoodNews', and(active, step(3)), [warTurn], 'good news'],
        ['Abroad', and(active, step(5)), [warTurn], 'abroad'],
        ['TwoWars', and(base, R('TwoWars')), [], 'two wars at once'],
        ['AfterWar', and(R('WarEnded'), `${K('WorldSystems', 'VarEndTurn')} > 0`, step(2)), [W('TurnsSinceEnd')], 'after the war'],
      ];
      for (const [fn, guard, args, what] of parts) {
        if (stepRoutines('WorldVoices', fn, `ZilleWar_Routine_Voices_${fn}`, `The war in the papers: ${what}`, guard, args, markOnce)) voices++;
      }
    });
    report.converted.push({ what: `the war’s calendar in the papers and the reports: ${voices} of its 7 parts (${counts.routines - r0} routines), each story once`, from: 'WorldVoices.cs', to: 'routines ZilleWar_Routine_Voices_*, news ZilleWar_News_W_*, reports ZilleWar_Report_W_*', route: 'automatic' });
    report.handMapped.push({ what: 'a story printed once', where: 'WorldSystems.Once (WorldSystems.cs:153)', why: '3.1 kept one list of the stories printed; the port keeps a yes/no per story (ZilleWar.World_Done_*), set by the block that prints it. A story named with the turn in it (“HomeFront_T5”) is named per case of the rule it is printed under' });
  }

  // ---------------------------------------------------------------- ReactionsPress: the papers on the King's policies
  {
    const flags = new Set<string>();
    const onceHook = ([g]: any[], t: Tr) => {
      if (typeof g !== 'string') t.fail('a story named at run time');
      flags.add(own(g, 'Boolean'));
      return Object.assign(new Sym('b'), { e: `${g} == false` });
    };
    const r0 = counts.routines;
    withHooks({ 'ReactionsPress.Once': onceHook, 'GameState.IsCurrentStoryPack': () => true }, {}, () => {
      stepRoutines('ReactionsPress', 'OnStep', 'ZilleWar_Routine_PolicyPress', 'The papers on the King’s policies', 'true', [], ls => markOnce(ls, flags));
    });
    if (counts.routines > r0) report.converted.push({ what: 'the papers on the King’s policies (the refugee boats, the occupation of a liberated Zille), each story once, and the two-turn windows of their perception rows', from: 'ReactionsPress.OnStep (ReactionsPress.cs)', to: `routines ZilleWar_Routine_PolicyPress*`, route: 'automatic' });
  }

  // ---------------------------------------------------------------- NewsWire: the levers, the declaration, the end of the war
  {
    // LeverNews: the first pulls of each lever of the supply war (the embargo, the strait and the fighters once, the others
    // up to three times), each when its count reaches it (SupplyWar.ReportNewLevers).
    const L = K('SupplyWar', 'Lever');
    const names: string[] = it.classes.get('Lever')?.enumValues ?? it.classes.get('SupplyWar.Lever')?.enumValues ?? ['Embargo', 'BffRaids', 'BffFighters', 'RoyalNavy', 'Submarines', 'Lespia'];
    let n0 = 0, nOk = 0;
    for (const name of names) {
      const lv = it.member(L, name);
      const count: string = it.member(new TypeRef('SupplyWar'), 'Count').fn([lv], {});
      const max = ['Embargo', 'Lespia', 'BffFighters'].includes(name) ? 1 : 3;
      for (let n = 1; n <= max; n++) {
        n0++;
        const flag = own(`ZilleWar.LeverNews_${name}${n}`, 'Boolean');
        const r = s5.attempt(`the news of the lever ${name} pulled ${n === 1 ? 'once' : `${n} times`}`, at('NewsWire', 'LeverNews'), () => {
          tr.where = at('NewsWire', 'LeverNews');
          const ch = tr.changes(tr.method('NewsWire', 'LeverNews'), [lv, n]);
          return ch.trim() ? routine(`ZilleWar_Routine_LeverNews_${name}${n}`, `The papers on the supply war: ${name} (${n})`, 'step' as any, rw(and(`${count} >= ${n}`, `${flag} == false`)), `${flag} = true;\n${ch}`) : null;
        });
        if (r) { made.push(r); counts.routines++; nOk++; }
      }
    }
    report.converted.push({ what: `the news and reports of the supply war’s levers: ${nOk} of ${n0} (lever and pull), each once when its count reaches it`, from: 'NewsWire.LeverNews (NewsWire.cs:2192), SupplyWar.ReportNewLevers (SupplyWar.cs:848)', to: 'routines ZilleWar_Routine_LeverNews_*', route: 'automatic' });

    // The declaration's package: the first step of the war that isn't the game's first (WarFlow.OnStep "mobilization").
    const atWar = tr.ruleOf(tr.member('WarFlow', 'AtWar'));
    const declFlag = own('ZilleWar.News_DeclarationPublished', 'Boolean');
    const decl = s5.attempt('the papers on the declaration of war', at('NewsWire', 'PublishDeclaration'), () => {
      tr.where = at('NewsWire', 'PublishDeclaration');
      const ch = tr.changes(tr.method('NewsWire', 'PublishDeclaration'));
      return routine('ZilleWar_Routine_News_Declaration', 'The papers on the declaration of war', 'step' as any,
        rw(and(atWar, `!(${c.turn} == 1 && RiziaDLCSetup.CurrentStep < 2)`, `${declFlag} == false`)), `${declFlag} = true;\n${units(ch.split('\n')).reverse().flat().join('\n')}`);
    });
    if (decl) { made.push(decl); counts.routines++; report.converted.push({ what: 'the papers on the declaration of war', from: 'NewsWire.PublishDeclaration (NewsWire.cs:333), WarFlow.OnStep', to: decl.key, route: 'automatic' }); }

    // The end of the war: victory, a divided Zille, defeat or a ceasefire (WarFlow.OnStep "war end news").
    const declared: string = K('AnDeclaration', 'VarDeclared');
    const endFlag = own('ZilleWar.News_WarEndPublished', 'Boolean');
    const lib = tr.ruleOf(tr.member('ZilleCampaign', 'Liberated')), def = tr.ruleOf(tr.member('ZilleCampaign', 'Defeated'));
    const zille = rw(`${it.member(new TypeRef('ZilleOperation'), 'CapturedVar').fn(['Zille'], {})} == true`);
    const kinds: [string, string][] = [['victory', lib], ['divided', and(`!(${lib})`, def, zille)], ['defeat', and(`!(${lib})`, def, `!(${zille})`)], ['ceasefire', and(`!(${lib})`, `!(${def})`)]];
    let ends = 0;
    for (const [kind, rule] of kinds) {
      const r = s5.attempt(`the papers on the end of the war (${kind})`, at('NewsWire', 'PublishWarEnd'), () => {
        tr.where = at('NewsWire', 'PublishWarEnd');
        const ch = tr.changes(tr.method('NewsWire', 'PublishWarEnd'), [kind]);
        return routine(`ZilleWar_Routine_News_WarEnd_${kind}`, `The papers on the end of the war: ${kind}`, 'step' as any,
          rw(and(`${declared} == true`, `!(${atWar})`, `${endFlag} == false`, rule)), `${endFlag} = true;\n${units(ch.split('\n')).reverse().flat().join('\n')}`);
      });
      if (r) { made.push(r); counts.routines++; ends++; }
    }
    report.converted.push({ what: `the papers and the embassies on the end of the war: ${ends} of its 4 endings`, from: 'NewsWire.PublishWarEnd, EndStatements (NewsWire.cs:2341-2571), WarFlow.OnStep', to: 'routines ZilleWar_Routine_News_WarEnd_*', route: 'automatic' });
  }

  // ---------------------------------------------------------------- the papers and the embassies on each phase
  // 3.1 printed them when a phase ended (ZilleCampaign.OnPhaseEnded: NewsWire.PublishOperationResult, OperationReports),
  // each piece read from the phase just fought (ReadPhase). Here the phase is the port's facts on the last phase
  // (phases.ts), and each phase's pieces are published once, after its kept items are kept (so the facts have read the
  // phase's end), by a routine of their own.
  {
    const wf = warFacts(c.mod, op);
    const cap0 = (x: string): string => rw(it.member(new TypeRef('ZilleOperation'), 'CapturedVar').fn([x], {}));
    const pv2 = {
      zille: zilleCities, rizian: rizianCities, captured: cap0, gained: pv.gained, lostNow: pv.lostNow, lostEver: (x: string) => `ZilleWar.Council_LostEver_${idOf(x)}`,
      lastAim: pv.lastAim, portsAim, lastObjective: pv.lastObjective, lastWon: pv.lastWon, lastResult: W('VarLastResult'), gainedAny: W('VarGainedAny'), lostAny: W('VarLostAny'),
      nextAim: W('VarNextAim'), navy: W('VarNavy'), aims: pv.aims, bombard: W('VarBombard'), landed: rw(K('PhaseResume', 'VarLanded')), phaseObjective: (p: number) => `ZilleWar.Council_Phase${p}Objective`,
      townsOf: (o: string): string[] => [...it.member(it.runStatic('ZilleCampaign', 'Info', [new EnumVal('Objective', o)]), 'Towns')],
      tilesTaken: wf.tilesTaken.name, tilesLost: wf.tilesLost.name, phaseOur: wf.phaseOurLosses.name, phaseEnemy: wf.phaseEnemyLosses.name,
      dispatch: (n: string) => `ZilleWar.Dispatch_${n}`,
      straitClosed: rw(tr.ruleOf(tr.member('WorldSystems', 'StraitClosedNow'))), defeated: rw(tr.ruleOf(tr.member('ZilleCampaign', 'Defeated'))), tier: tr.member('ZilleCampaign', 'Tier'),
    };
    const pp = paperHooks(it, pv2, (x, j) => keptName(pv.gained(x), j));
    const doneOf = (key: string) => `ZilleWar.World_Done_${key.replace(/[^A-Za-z0-9_]/g, '_')}`;
    const onceHook = ([key]: any[], t: Tr) => typeof key === 'string' ? Object.assign(new Sym('b'), { e: `${own(doneOf(s5.plainKey(key)), 'Boolean')} == false` }) : t.fail('a story named at run time');
    const PIECES: [string, string, string][] = [['HeraldPiece', 'RH', ''], ['FarusColumn', 'RH', '_Farus'], ['GeopoliticoPiece', 'G', ''], ['VoicePiece', 'V', '']];
    const REPORTS = ['HomeFrontReport', 'StaffReport', 'BorderReports', 'TakenCityReports'], ABROAD = ['WehlenReport', 'RumburgReport', 'ValgslandReport', 'ArcasiaReport', 'ContanaReport', 'LespiaReport'];
    let ok = 0, all = 0;
    const wasSeg = tr.segments;
    tr.segments = true;
    withHooks({ ...pp.calls, 'WorldSystems.Once': onceHook }, {}, () => {
      for (let k = 1; k <= ph.rec.phases; k++) {
        const x = pp.news(k, a => tr.callValue(tr.bound(a, 'HeadlineSentence'), []));
        const key = `Operation${k}`;
        const news: string[] = [], reps: string[] = [];
        for (const [fn, paper, suffix] of PIECES) {
          all++;
          const r = s5.attempt(`the ${paper === 'RH' ? (suffix ? 'Mark Farus column' : 'Royal Herald') : paper === 'G' ? 'Geopolitico' : 'Voice of Rizia'} on Phase ${k} (NewsWire.${fn})`, at('NewsWire', fn), () => {
            tr.where = at('NewsWire', fn);
            const v = tr.value(tr.method('NewsWire', fn), [x]);
            const part = (i: number) => lift([v], ([t]) => t?.items?.[i] ?? tr.fail('a piece that isn’t a title and a text'));
            return hooks.calls!['NewsWire.Publish']([key + suffix, paper, part(0), part(1)], tr) as string[];
          });
          if (r) { news.push(...r); ok++; }
        }
        for (const fn of [...REPORTS, ...ABROAD]) {
          all++;
          const r = s5.attempt(`the report on Phase ${k} (NewsWire.${fn})`, at('NewsWire', fn), () => {
            tr.where = at('NewsWire', fn);
            return markOnce(tr.changes(tr.method('NewsWire', fn), [x, key]).split('\n'));
          });
          if (!r) continue;
          ok++;
          // the war-end coverage speaks for the foreign capitals after the final phase (OperationReports)
          const final = x.fields.get('Final');
          if (ABROAD.includes(fn) && final !== false) reps.push(...(final === true ? [] : [`if ${not(final.e)} then`, ...r, 'end']));
          else reps.push(...r);
        }
        if (!news.length && !reps.length) continue;
        const done = own(`ZilleWar.News_Operation${k}Published`, 'Boolean');
        made.push(routine(`ZilleWar_Routine_News_Operation${k}`, `The papers and the embassies on Phase ${k}`, 'step' as any,
          `${ph.rec.keptFlag}${k} == true && ${ph.rec.played} == ${k} && ${done} == false`,
          rw([`${done} = true;`, ...units(news).reverse().flat(), ...reps].join('\n'))));
        counts.routines++;
      }
    });
    tr.segments = wasSeg;
    report.converted.push({ what: `the papers’ and the embassies’ coverage of each phase: ${ok} of its ${all} pieces (the Herald, the Mark Farus column, Geopolitico, the Voice, the home front, the Staff, the border, the taken cities and the foreign reports, for Phases I–III), read from the War Council’s and the dispatch’s facts on the phase just fought`,
      from: 'NewsWire.PublishOperationResult, OperationReports (NewsWire.cs:940-2190), from ZilleCampaign.OnPhaseEnded', to: 'routines ZilleWar_Routine_News_Operation1-3, news ZilleWar_News_Operation*, reports ZilleWar_Report_Operation*', route: 'automatic' });
    report.handMapped.push({ what: 'the phase the papers read', where: 'NewsWire.ReadPhase (NewsWire.cs:836)', why: '3.1 read the phase from the map it was fought on (AfterAction); the port reads the War Council’s facts on the last phase (its aim, the places gained and lost in it), the dispatch’s (liberated, the men lost, how many phases ran at this aim) and the phase before’s kept copies, once its kept items are kept' });
  }

  // ---------------------------------------------------------------- texts that change with the war: parts
  /** A text 3.1 computed (choices, paragraphs that change): as written, or made of parts (one per paragraph, each its
   *  first choice whose rule holds), kept up to date. "ORIG" (the game's own text, 3.1 WorldText.OriginalText) may only
   *  start it: the rest is then added to the game's text. */
  const ORIG = '\u0001ORIGINAL\u0001';
  const partsOf = (cases: { when: string; v: any }[]): { text: string; assembly?: any; append: boolean } | null => {
    let append: boolean | null = null;
    const parts: any[] = [];
    let n = 0;
    const plain = (v: any) => { if (v instanceof Sym) tr.fail('a text built from a value read from the game'); return v == null ? '' : String(v); };
    for (const cs of cases) {
      if (cs.v == null) continue;
      let paras: any[] = cs.v instanceof Paras ? [...cs.v.items] : [cs.v];
      // the game's own text first: the rest is added to it
      const first = paras[0];
      const starts = first === ORIG || (typeof first === 'string' && first.startsWith(ORIG));
      if (append !== null && append !== starts) tr.fail('a text added to the game’s in one case and written whole in another');
      append = starts;
      if (starts) paras = typeof first === 'string' && first !== ORIG ? [first.slice(ORIG.length).replace(/^\n\n/, ''), ...paras.slice(1)] : paras.slice(1);
      for (const para of paras) {
        // told for each phase: a group (the cases it isn't told in say nothing)
        const exc = casesOf(para);
        if (exc.some(pc => pc.v instanceof Each)) {
          for (const pc of exc) {
            if (pc.v instanceof Each) parts.push(groupOf(pc.v, and(cs.when, pc.when)));
            else if (pc.v != null && pc.v !== '') tr.fail('a paragraph told for each phase in one case and written once in another');
          }
          continue;
        }
        const choices = chainOf(para).map(pc => ({ id: `p${++n}`, rule: rw(and(cs.when, pc.when)), text: plain(pc.v) }))
          .filter(x => x.rule !== 'false' && x.text);
        choices.splice(0, choices.length, ...liveRows(choices));
        if (choices.some(x => x.text.includes(ORIG))) tr.fail('the game’s text inside the mod’s');
        if (choices.length) parts.push({ id: `p${++n}`, para: true, choices });
      }
    }
    if (!parts.length) return null;
    for (const p of parts) for (const x of p.choices) if (x.rule === 'true') x.rule = '';
    if (parts.length === 1 && parts[0].choices.length === 1 && !parts[0].choices[0].rule) return { text: parts[0].choices[0].text, append: !!append };
    return { text: '', assembly: { text: { written: '', parts } }, append: !!append };
  };

  /** The lists in words a text told for each phase shows of the phase being told (its gains, its aim taken): kept for
   *  each phase too, so each phase shows its own. */
  function keepWordsOfGroups(items: Item[]) {
    const base = new Set((op!.keeps as { item: string }[]).map(k => k.item));
    const reads = (rule: string) => [...base].some(b => new RegExp(`(^|[^\\w.])${b.replace(/\./g, '\\.')}(?![\\w])`).test(rule));
    for (const x of items) for (const a of Object.values((x as any).assembly ?? {}) as any[]) for (const g of a?.parts ?? []) {
      if (!g.each) continue;
      for (const p of g.each.parts) for (const ch of p.choices) for (const m of ch.text.matchAll(/\{([\w.]+)\}/g)) {
        const f = wordFacts.find(w => w.flag === m[1]);
        if (f && f.rows.some((r: any) => reads(r.rule)) && !base.has(f.flag)) { base.add(f.flag); op!.keeps.push({ item: f.flag }); }
      }
    }
  }

  // ---------------------------------------------------------------- the game's articles and reports hidden in a war game
  {
    const byName = new Map<string, { file: string; rules: string[]; where: string[] }>();
    let skipped = 0;
    for (const v of z.vanilla) {
      if (v.op !== 'HideNews' && v.op !== 'HideReport') continue;
      const file = v.op === 'HideNews' ? 'NewsData' : 'ReportData';
      const name = String(v.args[0]);
      const where = `${v.file}:${v.line}`;
      if (!gameHas(file, name)) { skipped++; report.notConverted.push({ what: `a game ${file === 'NewsData' ? 'article' : 'report'} hidden in a war game: ${name}`, where, why: 'the game (4.0) has no such record' }); continue; }
      let rule: string;
      try { tr.where = where; rule = rw(tr.rule(v.args[1])); }
      catch (e) { skip(`a game ${file === 'NewsData' ? 'article' : 'report'} hidden in a war game: ${name}`, e, where); continue; }
      const x = byName.get(`${file}/${name}`) ?? { file, rules: [], where: [] };
      if (!x.rules.includes(rule)) x.rules.push(rule);
      x.where.push(where);
      byName.set(`${file}/${name}`, x);
    }
    const hides: Item[] = [];
    for (const [target, x] of byName) {
      const name = target.split('/')[1];
      // hidden while any of the rules that hide it holds (3.1 swapped its "shown" item for one that is never yes)
      const rule = x.rules.length === 1 ? x.rules[0] : x.rules.map(r => `(${r})`).join(' || ');
      hides.push(s5.add('textedit', `${x.file === 'NewsData' ? 'Article' : 'Report'} of the game hidden in a war: ${name}`, `ZilleWar_Hide_${name}`,
        { target, field: '', mode: 'hide', text: '', when: 'rule', rule, expects: {} }));
    }
    made.push(...hides);
    report.converted.push({ what: `the game’s articles and reports a war with Wehlen contradicts, hidden while it does: ${hides.filter(h => (h as any).target.startsWith('News')).length} articles, ${hides.filter(h => (h as any).target.startsWith('Report')).length} reports${skipped ? ` (${skipped} the game no longer has)` : ''}`,
      from: 'Vanilla.HideNews and HideReport (Vanilla.cs:143-185), called from WorldPress, EarlyT4-T7, LateState and others', to: 'game text edits ZilleWar_Hide_* (hide while a rule holds)', route: 'automatic' });
  }

  // ---------------------------------------------------------------- the codex: the war's entries, and the game's amended
  {
    const sv = (n: string) => tr.ruleOf(tr.member('WorldSystems', n));
    const declared = sv('Declared');
    hooks.calls!['WorldCodex.P'] = args => paras(args);
    hooks.calls!['WorldText.OriginalText'] = () => ORIG;
    const entries: any[] = [...K('WorldCodex', 'NewEntries')];
    let made0 = 0;
    for (const e of entries) {
      const f = (k: string) => it.member(e, k);
      const name: string = f('Name');
      const x = s5.attempt(`the codex entry “${f('Title')}”`, at('WorldCodex', 'NewText'), () => {
        tr.where = at('WorldCodex', 'NewText');
        const t = partsOf(chainOf(tr.value(tr.method('WorldCodex', 'NewText'), [name])));
        if (!t) tr.fail('an entry with no text');
        return s5.add('codex', f('Title'), `ZilleWar_Codex_${name}`, { topic: f('Topic'), picture: '', text: t.text, ...(t.assembly ? { assembly: t.assembly } : {}),
          keywords: [...f('Keywords')].join(', '), unlock: 'rule', rule: rw(declared) });
      });
      if (x) { made.push(x); made0++; }
    }
    const edited: string[] = [...K('WorldCodex', 'Edited')];
    let edits = 0;
    for (const n of edited) {
      if (!gameHas('CodexEntryData', n)) { report.notConverted.push({ what: `the codex entry ${n} amended in a war game`, where: at('WorldCodex', 'Edit'), why: 'the game (4.0) has no such entry' }); continue; }
      const x = s5.attempt(`the codex entry ${n} amended in a war game`, at('WorldCodex', 'Edit'), () => {
        tr.where = at('WorldCodex', 'Edit');
        let t: ReturnType<typeof partsOf> = null;
        try { t = partsOf(chainOf(tr.value(tr.method('WorldCodex', 'Edit'), [n, ORIG]))); } catch { /* read again from the game's text */ }
        // an entry 3.1 rewrote in place (o.Replace, a sentence of the game's replaced): read from the game's text itself
        if (!t || !t.append) {
          const game = (c.dx?.entities ?? []).find((e: any) => e.file === 'CodexEntryData' && e.name === n)?.fields?.['CodexEntryProperties.Description'];
          if (typeof game !== 'string' || !game) tr.fail('an amendment of a text the dialogue index doesn’t have');
          t = partsOf(chainOf(tr.value(tr.method('WorldCodex', 'Edit'), [n, game])));
          if (!t || (!t.assembly && t.text === game)) tr.fail('an amendment with no text');
          t.append = false;
        }
        return s5.add('textedit', `Codex in a war game: ${n}`, `ZilleWar_CodexEdit_${n}`, { target: `CodexEntryData/${n}`, field: 'CodexEntryProperties.Description',
          mode: t.append ? 'append' : 'replace', text: t.text, ...(t.assembly ? { assembly: t.assembly } : {}), when: 'rule', rule: rw(declared), expects: {} });
      });
      if (x) { made.push(x); edits++; }
    }
    delete hooks.calls!['WorldCodex.P'];
    keepWordsOfGroups(made);
    report.converted.push({ what: `the codex in a war game: ${made0} of its ${entries.length} new entries (unlocked at the declaration) and ${edits} of the ${edited.length} game entries amended while the war is declared, each a text made of parts kept up to date`,
      from: 'WorldCodex.NewText and Edit (WorldCodex.cs)', to: 'codex entries ZilleWar_Codex_*, game text edits ZilleWar_CodexEdit_*', route: 'automatic' });
    if (made0) report.notConverted.push({ what: 'the pictures of the war’s new codex entries (the game’s own “Codex Entries/c_zille” and others)', where: at('WorldCodex', 'NewEntries'), why: 'a codex entry of the kit shows a picture of the mod’s; the game’s pictures are not copied' });

    // WorldPress: the game's articles and reports a war rewrites in place (the event happens, the words assumed peace).
    const rec: { kind: string; name: string; when: string; title: any; text: any }[] = [];
    const rewrite = ([kind, name, when, title, text]: any[], t: Tr) => {
      if (typeof name !== 'string' || typeof kind !== 'string') t.fail('a text named at run time');
      rec.push({ kind, name, when: and(t.pathRule(), t.ruleOf(when)), title, text });
      return [];
    };
    const keep = (kind: string) => ([name, title, text]: any[], t: Tr) => rewrite([kind, name, true, title, text], t);
    const r0 = made.length;
    // The intelligence hub story keeps the war's state of the day it ran (WorldPress.IntelHubState): kept by a routine
    // the step it is first seen, read by the text.
    const hub: string = K('WorldPress', 'VarIntelHub');
    own(hub, 'String');
    const hubNews = 'RiziaDLCSupport.News_RD_RH_BuildMaveNortusIntelligenceHub';
    const lib = tr.ruleOf(tr.member('WorldSystems', 'Liberated')), act = tr.ruleOf(tr.member('WorldSystems', 'Active'));
    made.push(routine('ZilleWar_Routine_IntelHubState', 'The war’s state the day the intelligence hub story ran', 'step' as any,
      rw(and(declared, `${hubNews} == true`, `${hub} == ""`)), rw(chainLines([{ when: act, lines: [`${hub} = "war";`] }, { when: lib, lines: [`${hub} = "lib";`] }, { when: 'true', lines: [`${hub} = "over";`] }]).join('\n'))));
    withHooks({ 'WorldPress.IntelHubState': () => Object.assign(new Sym('s'), { e: hub }), 'WorldPress.Rewrite': rewrite, 'WorldText.News': keep('news'), 'WorldText.Report': keep('report'), 'WorldText.RestoreNews': () => [], 'WorldText.RestoreReport': () => [] }, {}, () => {
      s5.attempt('the game’s articles and reports a war rewrites in place', at('WorldPress', 'OnStep'), () => {
        tr.where = at('WorldPress', 'OnStep');
        tr.changes(tr.method('WorldPress', 'OnStep'));
        const by = new Map<string, typeof rec>();
        for (const r of rec) by.set(`${r.kind}/${r.name}`, [...(by.get(`${r.kind}/${r.name}`) ?? []), r]);
        for (const [k, rs] of by) {
          const [kind, name] = k.split('/');
          const file = kind === 'news' ? 'NewsData' : 'ReportData', group = kind === 'news' ? 'NewsProperties' : 'ReportProperties';
          if (!gameHas(file, name)) { report.notConverted.push({ what: `a game ${kind === 'news' ? 'article' : 'report'} rewritten in a war game: ${name}`, where: at('WorldPress', 'OnStep'), why: 'the game (4.0) has no such record' }); continue; }
          const rule = or(...rs.map(r => r.when));
          for (const [field, pick] of [['Title', (r: any) => r.title], ['Description', (r: any) => r.text]] as const) {
            const cases = rs.filter(r => pick(r) != null).map(r => ({ when: r.when, v: pick(r) }));
            if (!cases.length) continue;
            const t = partsOf(cases.flatMap(cs => chainOf(cs.v).map(x => ({ when: and(cs.when, x.when), v: x.v }))));
            if (!t) continue;
            made.push(s5.add('textedit', `${kind === 'news' ? 'Article' : 'Report'} of the game in a war: ${name} (${field === 'Title' ? 'title' : 'text'})`, `ZilleWar_Press_${name}_${field}`,
              { target: `${file}/${name}`, field: `${group}.${field}`, mode: t.append ? 'append' : 'replace', text: t.text, ...(t.assembly ? { assembly: t.assembly } : {}), when: 'rule', rule: rw(rule), expects: {} }));
          }
        }
      });
    });
    report.converted.push({ what: `the game’s articles and reports a war rewrites in place (the AN announcement, the Aureus ruling and others): ${made.length - r0} text edits, each while its rule holds`, from: 'WorldPress.OnStep, Rewrite (WorldPress.cs)', to: 'game text edits ZilleWar_Press_*', route: 'automatic' });
    delete hooks.calls!['WorldText.OriginalText'];
  }

  // ---------------------------------------------------------------- the game's press a war rewrites, as it read the day it ran
  // SweepEarlyKit.News, Report, AppendNews, AppendReport (PalesIncidentPress among the callers): 3.1 kept the war's state
  // in a text the step the game's item was first enabled in a declared war, and wrote the item from it. Here the state is
  // a fact, and each text a game text edit written the day the game shows the item, as it reads that day.
  {
    const r0 = made.length;
    const stateV = own('ZilleWar.SE_State', 'String');
    const st = s5.attempt('the war’s state the press reads', at('SweepEarlyKit', 'State'), () => {
      tr.where = at('SweepEarlyKit', 'State');
      const cs = chainOf(tr.value(tr.method('SweepEarlyKit', 'State')));
      const rows = cs.filter(x => x.when !== 'true').map(x => ({ value: String(x.v), rule: rw(x.when) }));
      const other = cs.find(x => x.when === 'true');
      if (cs.some(x => typeof x.v !== 'string')) tr.fail('a state that isn’t a word');
      return s5.add('facts', 'The war’s state, as the papers read it', 'ZilleWar_Facts_PressState', { facts: [
        { flag: stateV, mode: 'first', rule: '', rows, otherwise: String(other?.v ?? ''), value: '', join: 'and' }] });
    });
    if (st) made.push(st);
    const stateSym = Object.assign(new Sym('s'), { e: stateV });
    // the winery gala: a paragraph 3.1 added only if the King drank to the soldiers
    const toast: string = K('EarlyT4', 'VarToastSoldiers'), gala = 'SweepEarlyT5Family.WineryGossip';
    hooks.calls![gala] = ([lucita], t) => {
      const hook = hooks.calls![gala], get = hooks.calls!['Variables.GetBool'];
      delete hooks.calls![gala];
      try {
        const told = (yes: boolean): any[] => {
          hooks.calls!['Variables.GetBool'] = (a, x) => a[0] === toast ? yes : get(a, x);
          return (t.callValue(t.method('SweepEarlyT5Family', 'WineryGossip'), [lucita]) as Paras).items;
        };
        const plain = new Set(told(false).filter(x => typeof x === 'string'));
        return paras(told(true).map(x => typeof x === 'string' && !plain.has(x) ? choice([{ when: `${toast} == true`, v: x }], null) : x));
      } finally { hooks.calls![gala] = hook; hooks.calls!['Variables.GetBool'] = get; }
    };
    // what 3.1 noted the day it printed the report ("Latch"): the text is written that day here, so it asks then
    hooks.calls!['AuditT45.Latch'] = ([key]) => /Supplies$/.test(key) ? yes(`${rw(it.runStatic('ZilleOperation', 'CapturedVar', ['Zille']))} == true`) : tr.fail('a note of the day of a kind not met before');
    const keepP = hooks.calls!['SweepEarlyKit.P'];
    hooks.calls!['SweepEarlyKit.P'] = args => paras(args.flat().filter((x: any) => x !== '' && x != null));
    const press: any[] = [...(K('SweepEarlyKit', 'Press') ?? [])];
    const p = (o: any, k: string) => { try { return it.member(o, k); } catch { return null; } };
    let failed = 0, missing = 0;
    for (const item of press) {
      const kind: string = p(item, 'Kind'), name: string = p(item, 'Name');
      const file = kind === 'news' ? 'NewsData' : 'ReportData', group = kind === 'news' ? 'NewsProperties' : 'ReportProperties';
      const where = at('SweepEarlyKit', 'AddPress');
      if (!gameHas(file, name)) { missing++; report.notConverted.push({ what: `a game ${kind === 'news' ? 'article' : 'report'} rewritten with the war’s state: ${name}`, where, why: 'the game (4.0) has no such record' }); continue; }
      const ok = s5.attempt(`the game’s ${kind === 'news' ? 'article' : 'report'} ${name}, as it read the day it ran`, where, () => {
        tr.where = where;
        // its rule, the day it is shown: in a declared war, and what 3.1 asked of the state (by default, any state)
        let when = `${stateV} != ""`;
        const w = p(item, 'When');
        if (w) { try { when = rw(and(`${stateV} != ""`, tr.rule(w, [stateSym]))); } catch { /* the default (s.Length > 0) */ } }
        const out: Item[] = [];
        for (const [field, fn, args] of [['Title', p(item, 'Title'), [stateSym]], ['Description', p(item, 'Text'), [stateSym, ORIG]]] as const) {
          if (!fn) continue;
          // 3.1 wrote most of them from the game's text ("o": the rest is added to it); a text it edited in place
          // (o.Replace) or wrote whole in one case and added to in another is read again from the game's text itself.
          let t: ReturnType<typeof partsOf> = null;
          let only = when;
          try { t = partsOf(chainOf(tr.value(fn, args as any[]))); } catch (e) { if (field === 'Title') throw e; }
          if (!t && field === 'Description') {
            // the game's text as it is in some cases, 3.1's own in the others: the edit holds in those only
            try {
              const cs = casesOf(tr.value(fn, args as any[])), ours = cs.filter(x => x.v !== ORIG);
              if (ours.length && ours.length < cs.length) { t = partsOf(ours); if (t) only = rw(and(when, or(...ours.map(x => x.when)))); }
            } catch { /* read again from the game's text */ }
          }
          const gameText = field === 'Description' ? (c.dx?.entities ?? []).find((e: any) => e.file === file && e.name === name)?.fields?.[`${group}.Description`] : undefined;
          if (!t && typeof gameText === 'string' && gameText) {
            t = partsOf(chainOf(tr.value(fn, [stateSym, gameText])));
            if (t && !t.assembly && t.text === gameText) t = null;
          }
          if (!t) continue;
          out.push(s5.add('textedit', `${kind === 'news' ? 'Article' : 'Report'} of the game, as it ran in a war: ${name} (${field === 'Title' ? 'title' : 'text'})`, `ZilleWar_Ran_${name}_${field}`,
            { target: `${file}/${name}`, field: `${group}.${field}`, mode: t.append ? 'append' : 'replace', text: t.text, ...(t.assembly ? { assembly: t.assembly } : {}), when: 'shown', rule: only, expects: {} }));
        }
        if (!out.length) tr.fail('a text that comes out empty');
        return out;
      });
      if (ok) made.push(...ok); else failed++;
    }
    if (keepP) hooks.calls!['SweepEarlyKit.P'] = keepP; else delete hooks.calls!['SweepEarlyKit.P'];
    report.converted.push({ what: `the game’s articles and reports a war rewrites, kept as they read the day they ran: ${press.length - failed - missing} of ${press.length} (the Pales incident stories among them), ${made.length - r0 - (st ? 1 : 0)} text edits written the day the game shows them`,
      from: 'SweepEarlyKit.News, Report, AppendNews, AppendReport, ApplyPress (SweepEarlyKit.cs:157-219), called from SweepEarly*, SweepMiddle and PalesIncidentPress', to: `game text edits ZilleWar_Ran_* (from the day the game shows them); facts ZilleWar_Facts_PressState`, route: 'automatic' });
    report.handMapped.push({ what: 'the day a game article keeps', where: 'SweepEarlyKit.ApplyPress (SweepEarlyKit.cs:180)', why: '3.1 kept the war’s state the first step the item was enabled in a declared war, so an item shown before the declaration was rewritten when the war began; the port writes it the day the game first shows it, and an item shown before the declaration keeps the game’s text' });
  }

  // ---------------------------------------------------------------- the bookkeeping, and the game's texts in a war (slice 10)
  portBooks(c, s5, { withHooks, partsOf, paras, gameHas, ORIG, made,
    gameText: (file, name, field) => { const v = fieldText(gameRecord(c.dx, `${file}/${name}`)?.fields, field); return typeof v === 'string' ? v : undefined; } });

  // ---------------------------------------------------------------- what this slice leaves
  report.handMapped.push({ what: 'a story’s text as 3.1 printed it', where: 'NewsWire.Publish (NewsWire.cs:228)', why: 'an article or report whose paragraphs change with the war is a text made of parts written once, when it is published; a value 3.1 printed in a sentence (a name, a number) is shown from its memory item when the game shows the text, so it stays current' });

  tr.placeholders = false;
  delete hooks.listText;
  for (const k of [...added, ...placeAdded]) delete hooks.calls![k];
  for (const [w, k] of phaseAdded) delete (hooks as any)[w][k];
  for (const [k, v] of heldLeaves) if (v) hooks.leaves![k] = v;
  if (wordFacts.length) {
    const fx = s5.add('facts', 'The places the papers name', 'ZilleWar_Facts_PressWords', { facts: wordFacts });
    made.push(fx);
  }
  delete hooks.calls!['SupplyNews.P'];
  delete hooks.calls!['ReactionsPress.P'];
  delete hooks.setters!['NewsWire._logged'];
  void K;
  return { made, counts };
}

/** Marks a once-only block: "if … X == false … then" gets "X = true;" as its first change (X: a name with the prefix, or
 *  one of the names given). */
export function markOnce(lines: string[], prefix: string | Set<string> = 'ZilleWar.World_Done_'): string[] {
  return markGuards(lines, typeof prefix === 'string' ? f => f.startsWith(prefix) : f => prefix.has(f));
}
