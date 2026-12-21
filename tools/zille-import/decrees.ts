// Slice 5 of the Zille War import: the royal decrees and what lasts (F17-F19).
//
// 3.1 kept its decrees, the per-turn lines under the HUD resources, the Overview cards and the rows it added to the game's
// recounts in tables (WarDecrees*, RoyalDecrees*, ActionPointDecrees, WorldModifiers, SupplyModifiers), and computed their
// values in C# every step. The tables are read through the interpreter; the C# parts (a decree's effects when signed, a
// line's value, a card's rule, the step functions) are translated by csx.ts into kit rules and changes. What it can't
// translate is listed as not converted, with where it is in 3.1.
//
//   decree record           -> a decree (title, text, cost, rules, blocks, the 13 reactions; its effects as changes)
//   HUD line (Func<int>)    -> a fact that keeps its value, and a resource line that reads it
//   card (Func<bool>)       -> a fact that keeps its yes/no, and a situation or policy shown while it is yes
//   recount row             -> a lasting change (raised, lowered or held at a value while its rule holds)
//   treaty leverage         -> a lasting change of the leverage while the decree is in force
//   step functions          -> routines (once, or once every turn), the computed values -> facts
//   vanilla decree edits    -> game decree edits (F18)
import { newItem, typeById } from '../../editor/src/lib/types/index.ts';
import { decreeExpects, gameReactions } from '../../editor/src/lib/types/decreeedit.ts';
import { gameRecord, flagName } from '../../editor/src/lib/types/schema.ts';
import { keyBody, modSet } from '../../editor/src/lib/model.ts';
import type { TextPart } from '../../editor/src/lib/textvariants.ts';
import { newEdit } from '../../editor/src/lib/types/convedit.ts';
import type { Item, Mod } from '../../editor/src/lib/model.ts';
import type { GameIndex } from '../../editor/src/lib/gameindex.ts';
import { recountOf } from '../../editor/src/lib/types/lasting.ts';
import { noteRecord } from '../../editor/src/lib/types/gamerec.ts';
import { Tr, NoTr, Sym, Paras, Cat, shownText, piecesToParts, liveRows, ClassRef, par, setLines, casesOf, chainOf, chainLines, and, not, or, lift, choice, isSelf, type Hooks } from './csx.ts';
import { EnumVal, Instance, Rec, Tuple, TypeRef } from './interp.ts';
import type { Zille31 } from './zille31.ts';

type VarType = 'Boolean' | 'Integer' | 'String';
interface Note { what: string; where?: string; why: string }
export interface Slice5 {
  z: Zille31;
  mod: Mod;
  ix: GameIndex;
  dx: any;
  report: { converted: { what: string; from: string; to: string; route: 'automatic' | 'hand-mapped' }[]; notConverted: Note[]; handMapped: Note[]; problems: string[] };
  /** 3.1 memory names to the port's (the captured cities). */
  rewrite: (s: string) => string;
  /** Memory items of the mod and their kinds (the importer's memory section reads it). */
  ownVars: Map<string, VarType>;
  /** The turn number of the story. */
  turn: string;
  /** A line of the game by 3.1 conversation and entry id, as 4.0 has it (null when not found). */
  gameEntry?: (conv: string, entry: number) => { id: string; f: string; r?: number } | null;
}

const PAPERS: Record<string, string> = { RH: 'Newspaper_RoyalHerald', G: 'SharedNewspaper_Geopolitico', V: 'Newspaper_VoiceOfRizia' };
const PANEL = 'Royal Decrees Panel';

export function portDecrees(c: Slice5) {
  const t0 = Date.now();
  const stage = (what: string) => { if (process.env.S5DEBUG) console.error(`[slice5 ${Date.now() - t0} ms] ${what}`); };
  const { z, mod, report, rewrite: rw, ownVars } = c;
  const it = z.interp;
  const K = (cls: string, name: string) => it.member(new TypeRef(cls), name);
  const f = (o: any, k: string) => it.member(o, k);
  const own = (name: string, type: VarType) => { ownVars.set(name, type); return name; };
  /** file:line of a member of the 3.1 mod. */
  const at = (cls: string, name: string) => {
    const m = it.classes.get(cls)?.members.get(name)?.find(x => x.body || x.getter || x.init) ?? it.classes.get(cls)?.members.get(name)?.[0];
    return m ? `${m.file}:${it.lineOf.get(m.file)?.(m.pos) ?? 0}` : `${cls}.${name}`;
  };
  const add = <T extends Item>(type: string, title: string, key: string, props: Record<string, any>): T => {
    // the title as given: players read it (newItem numbers a title the mod has already, for the editor's lists)
    const x = Object.assign(newItem(mod, typeById(type)!, title), { title }, props) as T;
    x.key = key; x.autoKey = false;
    mod.items.push(x);
    return x;
  };
  /** Runs a translation; when it fails, what it made (news) is taken back and the failure is reported. */
  const attempt = <T>(what: string, where: string, fn: () => T): T | undefined => {
    const n0 = mod.items.length, k0 = newsKeys.length;
    try { return fn(); } catch (e) {
      for (const k of newsKeys.splice(k0)) newsMade.delete(k);
      mod.items.splice(n0);
      skip(what, e, where);
      return undefined;
    }
  };
  const skip = (what: string, err: unknown, where?: string) => {
    if (!(err instanceof NoTr)) throw err;
    if (process.env.TRDEBUG && what.includes(process.env.TRDEBUG)) console.error(`[skip] ${what}: ${err.stack}`);
    report.notConverted.push({ what, where: err.where || where, why: `the 3.1 code reads ${err.what}, which the translator can’t express as a kit rule or change` });
  };

  // ---------------------------------------------------------------- the translator and what it knows of the game
  const strength: string = K('ZilleCampaign', 'VarStrength');
  const active: string = K('WarState', 'VarActive');
  const newsMade: Map<string, Item> = new Map();
  const newsKeys: string[] = [];
  let reportsMade = 0;
  /** A name built with a value of the game in it (3.1: "HomeFront_T{turn}"): the value left out, and the rule of the
   *  "if"s it was made under told apart by a number in the order met, so each case keeps a name of its own. */
  const pathKeys = new Map<string, Map<string, number>>();
  const plainKey = (key: string): string => {
    if (!key.includes('{')) return key;
    const base = key.replace(/\{[^}]*\}/g, '').replace(/[^A-Za-z0-9_]/g, '_').replace(/_+$/, '');
    const seen = pathKeys.get(base) ?? new Map<string, number>();
    pathKeys.set(base, seen);
    const p = tr.pathRule();
    if (!seen.has(p)) seen.set(p, seen.size + 1);
    return `${base}_${seen.get(p)}`;
  };
  // A name already used for another text (the same story printed under another "if"): the next free variant.
  const sigOf = new Map<string, string>();
  const freeKey = (k: string, sig: string) => {
    if (!sigOf.has(k) || sigOf.get(k) === sig) return k;
    for (let n = 2; ; n++) if (!sigOf.has(`${k}_v${n}`) || sigOf.get(`${k}_v${n}`) === sig) return `${k}_v${n}`;
  };
  /** An article's or report's text: written as it is, or, when it changes with the game, a text made of parts (one part
   *  per paragraph, each its first choice whose rule holds; a paragraph of a case that doesn't hold is left out), written
   *  once when the item is published, as 3.1 froze it then. */
  const textOf = (text: any, flag: string): { props: Record<string, any>; sig: string } => {
    // each case's rule excludes the cases before it: the parts are independent, so a paragraph of the "otherwise" case
    // under a bare "true" printed beside the case that held (the turn 7 paper's casualty line, twice)
    const cases = casesOf(text);
    const plain = (v: any) => { if (v instanceof Sym) tr.fail('an article built from a value read from the game'); return v; };
    if (cases.length === 1 && !(cases[0].v instanceof Paras) && !(cases[0].v instanceof Cat)) return { props: { text: plain(cases[0].v) ?? '' }, sig: String(cases[0].v) };
    const parts: TextPart[] = [];
    let n = 0;
    const id = () => `p${++n}`;
    for (const cs of cases) {
      const paras = cs.v instanceof Paras ? cs.v.items : [cs.v];
      for (const para of paras) {
        // a paragraph joined from pieces (Tr.segments): a part per piece, the first one starting the paragraph
        if (tr.segments) {
          const ps = piecesToParts(para, x => tr.shown(x) ?? tr.fail('an article built from a value read from the game'));
          ps.forEach((rows, i) => {
            const choices = liveRows(rows.map(r => ({ id: id(), rule: rw(and(cs.when, r.rule)), text: r.text })).filter(x => x.rule !== 'false'));
            if (choices.length) parts.push({ id: id(), para: i === 0, choices });
          });
          continue;
        }
        const choices = liveRows(chainOf(para).map(pc => ({ id: id(), rule: rw(and(cs.when, pc.when)), text: String(plain(pc.v) ?? '') })).filter(x => x.rule !== 'false' && x.text));
        if (choices.length) parts.push({ id: id(), para: true, choices });
      }
    }
    // the same paragraph under every case: one part that always holds
    for (const p of parts) if (p.choices.length === 1 && p.choices[0].rule === 'true') p.choices[0].rule = '';
    return { props: { text: '', assembly: { text: { written: `${flag} == true`, parts } } }, sig: JSON.stringify(parts.map(p => p.choices.map(x => [x.rule, x.text]))) };
  };
  const set = modSet(c.mod);
  /** Publishing an article: one news item per headline the C# can print, its text as 3.1 printed it at that moment. */
  const publish = (key0: any, paper: any, title: any, text: any): string[] => {
    const key = typeof key0 === 'string' ? plainKey(key0) : key0;
    if (typeof key !== 'string' || typeof paper !== 'string' || !PAPERS[paper]) tr.fail(`news “${key}” in the paper “${paper}”`);
    const base = `ZilleWar_News_${key}_${paper}`;
    // a headline in pieces (a place's name read from the game): its values shown as the game fills them in ({X})
    const headOf = (v: any) => shownText(v, () => tr.fail('a headline built from a value read from the game'));
    const titles = chainOf(headOf(title)).map(cs => ({ when: cs.when, t: String(cs.v) }));
    const keys = titles.map((cs, i) => {
      const k0 = titles.length > 1 ? `${base}_${i + 1}` : base;
      const tx = textOf(text, flagName(set, 'News', keyBody(c.mod, k0)));
      const k = freeKey(k0, cs.t + '\u0000' + tx.sig);
      if (!newsMade.has(k)) {
        const t2 = k === k0 ? tx : textOf(text, flagName(set, 'News', keyBody(c.mod, k)));
        sigOf.set(k, cs.t + '\u0000' + t2.sig);
        newsMade.set(k, add('news', cs.t, k, { ...t2.props, newspaper: PAPERS[paper], publish: 'change' })); newsKeys.push(k);
      }
      return k;
    });
    if (titles.length === 1) return [`EnableNews("${keys[0]}");`];
    return chainLines(titles.map((cs, i) => ({ when: cs.when, lines: [`EnableNews("${keys[i]}");`] })));
  };
  /** A report of the turn (3.1 NewsWire.Report): one report item per title and place the C# can print. */
  const tokenName = (smk: string) => {
    const norm = (s: string) => s.replace(/_/g, '').toLowerCase();
    return (c.ix.entities.MapTokenData ?? []).find(t => norm(t.name) === norm(smk))?.name ?? smk;
  };
  const report_ = (key0: any, token: any, title: any, text: any): string[] => {
    const key = typeof key0 === 'string' ? plainKey(key0) : key0;
    const tokOf = (k: any) => typeof k === 'string' ? k : k instanceof ClassRef ? tokenName(k.name.split('.').at(-1)!) : tr.fail(`a report pinned to a place read from the game`);
    if (typeof key !== 'string') tr.fail('a report named at run time');
    const base = `ZilleWar_Report_${key}`;
    // the place may change with the game too (3.1: Zille's event token, or the city's once it is returned)
    // a title with a value that picks one of a few texts (the town of the prisoner cages): one title per text
    const picked = (v: any): any => {
      if (v instanceof Cat) return lift(v.segs.map(picked), xs => xs.join(''));
      if (v instanceof Sym && v.k === 'c') return lift([v], ([x]) => picked(x));
      if (v instanceof Sym && v.k === 's') {
        const g = c.mod.items.filter(i => i.type === 'facts').flatMap(i => i.facts as any[]).find(x => x.flag === v.e);
        if (g && g.mode === 'first' && ![...g.rows.map((r: any) => r.value), g.otherwise].some((t: string) => String(t ?? '').includes('{')))
          return choice(g.rows.map((r: any) => ({ when: r.rule, v: String(r.value) })), String(g.otherwise ?? ''));
      }
      return v;
    };
    const heads = chainOf(lift([picked(title), token], ([t, k]) => {
      if (t instanceof Sym || t instanceof Cat) tr.fail('a report’s title built from a value read from the game');
      return { t: String(t), tok: tokOf(k) };
    }));
    const keys = heads.map((cs, i) => {
      const k0 = heads.length > 1 ? `${base}_${i + 1}` : base;
      const tx = textOf(text, flagName(set, 'Report', keyBody(c.mod, k0)));
      const k = freeKey(k0, cs.v.t + '\u0000' + cs.v.tok + '\u0000' + tx.sig);
      if (!newsMade.has(k)) {
        const t2 = k === k0 ? tx : textOf(text, flagName(set, 'Report', keyBody(c.mod, k)));
        sigOf.set(k, cs.v.t + '\u0000' + cs.v.tok + '\u0000' + t2.sig);
        newsMade.set(k, add('report', cs.v.t, k, { ...t2.props, kind: 'Default', token: cs.v.tok, show: 'change', rule: '' })); newsKeys.push(k); reportsMade++;
      }
      return k;
    });
    return chainLines(heads.map((cs, i) => ({ when: cs.when, lines: [`EnableReport("${keys[i]}");`] })));
  };
  /** The Zille cities Rizia holds, in words ("Zille city, Auremina and Nanta"): a list fact, shown in a text as {…}. */
  let heldWords: string | null = null;
  const heldWordsFact = () => {
    if (heldWords) return heldWords;
    const v = 'ZilleWar.World_HeldWords';
    const cities: string[] = [...K('Front', 'Cities')];
    heldFacts.push({ flag: own(v, 'String'), mode: 'list', rule: '', rows: cities.map(cty => ({ value: cty === 'Zille' ? 'Zille city' : cty, rule: rw(`${it.member(new TypeRef('ZilleOperation'), 'CapturedVar').fn([cty], {})} == true`) })), otherwise: '', value: '', join: 'and' });
    return heldWords = `{${v}}`;
  };
  const heldFacts: any[] = [];
  const hooks: Hooks = {
    rewrite: rw,
    sources: z.files,
    leaves: {
      'GameState.CurrentTurnNum': () => num(c.turn),
      'GameState.CurrentStepNum': () => num('RiziaDLCSetup.CurrentStep'),
      // a treaty signed, or talks that ended with a kind of settlement (3.1 read the text's length)
      'WarDecrees.TalksDone': () => bool(or(`${K('ZilleTreaty', 'VarSigned')} == true`, and(`${K('ZilleTreaty', 'VarKind')} != ""`, `${K('ZilleTreaty', 'VarKind')} != "nil"`))),
      'WarFlow.AtWar': () => bool(`${active} == true`),
      'ZilleCampaign.Strength': () => num(strength),
      // in words, for a text: the game fills in the list fact's value when it shows the text
      'Front.HeldWords': () => heldWordsFact(),
      'ZilleWar.Front.HeldWords': () => heldWordsFact(),
    },
    setters: { 'ZilleCampaign.Strength': strength },
    calls: {
      'Variables.GetBool': ([n], t) => name(n, t, v => bool(`${v} == true`)),
      'Variables.GetInt': ([n], t) => name(n, t, v => num(v)),
      'Variables.GetString': ([n], t) => name(n, t, v => str(v)),
      'Variables.Set': ([n, v], t) => {
        if (typeof n !== 'string') t.fail('a memory item named at run time');
        if (t.state) { t.state.set(n, v); return []; }
        try { return setLines(n, v); } catch { t.fail(`a value of ${n} that isn’t a number, text or yes/no`); }
      },
      'NewsWire.P': args => paras(args),
      'NewsWire.Batch': ([fn], t) => {
        // stories are written headline first and enabled in reverse, so each paper's headline leads (NewsWire.Batch)
        const o = { lines: [] as string[] };
        t.callEffect(fn, [], o);
        return units(o.lines).reverse().flat();
      },
      'NewsWire.Publish': ([k, p, ti, tx]) => publish(k, p, ti, tx),
      'NewsWire.Report': ([k, tok, ti, tx]) => report_(k, tok, ti, tx),
      // the peace talks held: a treaty, or a kind of settlement (3.1 read the text's length)
      'WorldEmbargo.TalksConcluded': () => bool(or(`${K('ZilleTreaty', 'VarPeace')} == true`, and(`${K('ZilleTreaty', 'VarKind')} != ""`, `${K('ZilleTreaty', 'VarKind')} != "nil"`))),
      'Lua.Run': () => [],
      'Math.Max': args => lift(args, xs => xs.some(x => x instanceof Sym) ? tr.fail('Math.Max of a value read from the game') : Math.max(...xs)),
      'Math.Min': args => lift(args, xs => xs.some(x => x instanceof Sym) ? tr.fail('Math.Min of a value read from the game') : Math.min(...xs)),
      'Math.Abs': args => lift(args, xs => xs.some(x => x instanceof Sym) ? tr.fail('Math.Abs of a value read from the game') : Math.abs(xs[0])),
      'string.IsNullOrEmpty': ([s]) => s instanceof Sym ? bool(`${s.e} == ""`) : !s,
    },
  };
  const tr = new Tr(it, hooks);
  // The name of a memory item read: concrete, and in compute mode the value computed for it so far.
  function name(n: any, t: Tr, make: (v: string) => any) {
    if (typeof n !== 'string') t.fail('a memory item named at run time');
    if (t.state?.has(n)) { const v = t.state.get(n); return isSelf(v) ? make(n) : v; }
    return make(n);
  }

  // ---------------------------------------------------------------- F17: the decrees
  const characters: string[] = [...K('WarDecrees', 'Characters')];
  const decrees: Instance[] = [...K('WarDecrees', 'Decrees')];
  const enactedVar = (key: string) => `ZilleWar.Decree_${key}`;
  const turnVar = (key: string) => `ZilleWar.Decree_${key}_Turn`;
  const decreeKey = (key: string) => `ZilleWar_Decree_${key}`;
  const where = (d: Instance) => {
    const fn = f(d, 'Enacted');
    const n = fn?.name as string | undefined;
    return n && n.includes('.') ? at(n.slice(0, n.indexOf('.')), n.slice(n.indexOf('.') + 1)) : 'WarDecrees';
  };
  let effects = 0, gates = 0;
  const leverage: string = K('WarDecrees', 'LeverageVar');
  own(leverage, 'Integer');
  const leverageItems: Item[] = [];
  for (const d of decrees) {
    const key: string = f(d, 'Key');
    own(enactedVar(key), 'Boolean'); own(turnVar(key), 'Integer');
    let onEnact = `${rw(String(f(d, 'Enact')).trim())}\n${enactedVar(key)} = true;\n${turnVar(key)} = ${c.turn};`;
    tr.where = where(d);
    const fx = attempt(`what signing “${f(d, 'Title')}” does beyond its script (news, the garrison)`, where(d), () => tr.changes(f(d, 'Enacted')));
    if (fx) { onEnact += `\n${fx}`; effects++; }
    let availableIf = rw(String(f(d, 'Enabled')));
    const open = f(d, 'Open');
    if (open) {
      try { availableIf = and(availableIf, tr.rule(open)); gates++; } catch (e) { skip(`the extra rule of “${f(d, 'Title')}”`, e, where(d)); availableIf = 'false'; }
    }
    const errors: Tuple[] = [...(f(d, 'Errors') ?? [])];
    const approvals: number[] = [...f(d, 'Approvals')];
    add('decree', f(d, 'Title'), decreeKey(key), {
      description: f(d, 'Description'), category: f(d, 'Category'), panel: PANEL, cost: f(d, 'Cost'), unlock: 'start', availableIf,
      fromTurn: null, fromStep: null,
      blocked: errors.map(e => ({ rule: rw(String(e.items[1])), message: String(e.items[0]) })),
      onEnact,
      reactions: approvals.map((a, i) => ({ councillor: `DecreeApproval_${characters[i]}`, approval: a, rule: '', otherwise: 0 })).filter(r => r.approval !== 0),
    });
    // the peace treaty's opening leverage, while the decree is in force
    const lev = f(d, 'Leverage');
    if (lev) {
      try {
        for (const cs of casesOf(tr.value(lev))) {
          if (typeof cs.v !== 'number' || !cs.v) { if (cs.v instanceof Sym) tr.fail('a leverage read from the game'); continue; }
          leverageItems.push(add('lasting', `${f(d, 'Title')}: treaty leverage`, `ZilleWar_Lasting_Leverage_${key}${casesOf(tr.value(lev)).length > 1 ? `_${leverageItems.length + 1}` : ''}`,
            { value: leverage, mode: 'add', amount: cs.v, rule: rw(and(`${enactedVar(key)} == true`, cs.when)) }));
        }
      } catch (e) { skip(`the treaty leverage of “${f(d, 'Title')}”`, e, where(d)); }
    }
  }
  report.converted.push({ what: `${decrees.length} royal decrees (wartime, after the war, every game, action points): title, text, cost, rules, blocks, the councillors’ reactions; what signing does beyond the script (${effects} with news or the garrison) as changes; ${gates} extra 3.1 gates folded into their rules`,
    from: 'WarDecrees.Decrees (WarDecrees.cs:107), RegisterPostWar (WarDecreesPostWar.cs:68), RegisterRoyal (RoyalDecrees.cs), RegisterActionPointDecrees (ActionPointDecrees.cs:34)', to: `decrees ${decrees.map(d => decreeKey(f(d, 'Key'))).join(', ')}; ${newsKeys.length} news articles`, route: 'automatic' });
  if (leverageItems.length) report.converted.push({ what: `the treaty leverage the decrees give while in force (${leverageItems.length})`, from: 'Decree.Leverage, summed in WarDecrees.Compute (WarDecrees.cs:924)', to: `lasting changes of ${leverage}: ${leverageItems.map(x => x.key).join(', ')}`, route: 'automatic' });
  report.handMapped.push({ what: 'the decree panel’s notification when a mod decree first becomes available', where: at('WarDecrees', 'Notify'), why: 'the game (4.0) lights it itself when a decree turns available during play (ChangeNotifications.EvaluateDecrees, read in its code), so the port sets nothing; not yet seen in a run (no war decree turned available in the runs)' });

  // ---------------------------------------------------------------- F19: HUD lines and Overview cards of the decrees
  const valueFacts: any[] = [], cardFacts: any[] = [];
  const lineItems: Item[] = [], cardItems: Item[] = [];
  const linesSeen = new Set<string>();
  const resourceLine = (name: string, stat: string, variable: string, rule: string, desc: string) => {
    const k = `ZilleWar_Line_${variable.split('.').at(-1)}`;
    if (linesSeen.has(k)) return;
    linesSeen.add(k);
    if (variable.startsWith('ZilleWar.')) own(variable, 'Integer');
    lineItems.push(add('resource', desc.replace(/^[-+]?\{0\} per turn from /, '').replace(/^[-+]?\{0\} /, ''), k, {
      stat, amountFrom: 'memory', amountVar: variable, amount: 0, rule: rw(rule),
      // 3.1 dropped a leading sign from the description: the game shows the value with its own
      reason: desc.replace(/^[-+](?=\{0\})/, '').replaceAll('{0}', '{amount}'),
    }));
    void name;
  };
  /** A number fact: the first value whose rule holds (every case a whole number). */
  const numberFact = (variable: string, v: any) => {
    const cases = chainOf(v);
    if (cases.some(cs => typeof cs.v !== 'number')) tr.fail(`a value of ${variable} that isn’t a whole number in every case`);
    return { flag: own(variable, 'Integer'), mode: 'first', rule: '', rows: cases.slice(0, -1).map(cs => ({ value: String(cs.v), rule: rw(cs.when) })), otherwise: String(cases.at(-1)!.v), value: '', join: 'and' };
  };
  for (const l of [...K('WarDecrees', 'Lines')] as Instance[]) {
    const variable: string = f(l, 'Variable');
    try {
      const fn = f(l, 'Value');
      tr.where = 'WarDecrees.Lines';
      valueFacts.push(numberFact(variable, tr.value(fn)));
      resourceLine(f(l, 'Name'), f(l, 'Stat'), variable, f(l, 'Condition'), f(l, 'Description'));
    } catch (e) { skip(`the HUD line “${f(l, 'Description')}”`, e, 'WarDecrees.Lines (WarDecrees.cs:386, WarDecreesPostWar.cs:117, RoyalDecrees.cs)'); }
  }
  for (const cd of [...K('WarDecrees', 'Cards')] as Instance[]) {
    const variable: string = f(cd, 'Variable');
    try {
      cardFacts.push({ flag: own(variable, 'Boolean'), mode: 'mirror', rule: tr.rule(f(cd, 'When')), rows: [], otherwise: '', value: '', join: 'and' });
      cardItems.push(add('situation', f(cd, 'Title'), f(cd, 'Name'), { kind: 'policy', description: f(cd, 'Description'), category: f(cd, 'Category'), severity: 'Medium', shownWhile: variable }));
    } catch (e) { skip(`the Overview card “${f(cd, 'Title')}”`, e, 'WarDecrees.Cards (WarDecrees.cs:414, WarDecreesPostWar.cs:136, RoyalDecrees.cs)'); }
  }
  const decreeFacts = add<any>('facts', 'What the decrees keep in force', 'ZilleWar_Facts_Decrees', { facts: [...valueFacts, ...cardFacts] });
  report.converted.push({ what: `the decrees’ per-turn lines under the resources (${lineItems.length}) and their Overview policy cards (${cardItems.length}), each kept up to date by a fact`,
    from: 'WarDecrees.Lines, Cards and Compute (WarDecrees.cs:386-450, 924-984), WarDecreesPostWar.cs:117-159, RoyalDecrees.cs', to: `facts ${decreeFacts.key}; resource lines ${lineItems.map(x => x.key).join(', ')}; policies ${cardItems.map(x => x.key).join(', ')}`, route: 'automatic' });

  // ---------------------------------------------------------------- recount rows: lasting changes
  const lastingFromRows = (rows: Tuple[], source: string, label: string) => {
    const made: Item[] = [];
    let n = 0;
    for (const r of rows) {
      const [ci, cond, instr] = r.items.map(String);
      // a row that only says yes or no: a row of the mod's at the end of the game's recount, as 3.1 added it
      const says = instr.split(';').map(s => s.trim()).filter(Boolean);
      if (says.every(s => /^[\w.]+\s*=\s*(true|false)$/.test(s))) {
        const expects: Record<string, string> = {};
        noteRecord(expects, mod.pack, 'ConditionalInstructionData', ci);
        if (Object.keys(expects).length) {
          made.push(add('routineedit', `${label}: ${ci}`, `ZilleWar_RoutineEdit_${ci}_${label.replace(/\W/g, '')}`, { record: ci, expects, added: [{ cond: rw(cond), effects: rw(says.map(s => `${s};`).join('\n')) }] }));
          continue;
        }
      }
      for (const st of instr.split(';').map(s => s.trim()).filter(Boolean)) {
        const m = /^([\w.]+)\s*(\+=|-=|=)\s*(-?\d+)$/.exec(st);
        if (!m) { report.notConverted.push({ what: `a row of the recount ${ci}: ${st}`, where: source, why: 'not a change of a number by a whole amount' }); continue; }
        const [, value, op, amount] = m;
        const a = Number(amount) * (op === '-=' ? -1 : 1);
        const recount = recountOf(c.ix, mod.pack, value);
        if (!recount) report.problems.push(`${label}: ${value} (row of ${ci}) isn’t recounted by the game in this index; the lasting change applies and reverses it instead`);
        n++;
        made.push(add('lasting', `${label} ${n}: ${value.split('.').at(-1)} ${op === '=' ? 'at' : a >= 0 ? '+' : ''}${a}`, `ZilleWar_Lasting_${label.replace(/\W/g, '')}_${n}`,
          { value, mode: op === '=' ? 'set' : 'add', amount: a, rule: rw(cond) }));
      }
    }
    return made;
  };
  const decreeRows = lastingFromRows([...K('WarDecrees', 'Rows')], 'WarDecrees.AddRow (WarDecrees.cs:459), Decree.Rows', 'DecreeRow');
  report.converted.push({ what: `the rows the decrees add to the game’s recounts (perception, power projection, living standards, the Houses): ${decreeRows.length}`, from: 'WarDecrees.Rows (WarDecrees.cs:456), filled by the decrees, RoyalDecreesHouses.cs, VanillaDecreesAll.cs', to: `lasting changes ZilleWar_Lasting_DecreeRow_1 … _${decreeRows.length}`, route: 'automatic' });

  // ---------------------------------------------------------------- step functions: routines
  const routines: Item[] = [];
  const routine = (key: string, title: string, when: 'once' | 'turn', rule: string, changes: string) => {
    const x = add('routine', title, key, { when, rule: rw(rule), changes });
    routines.push(x);
    return x;
  };
  /** A step function whose body is "if (…) return;" guards and changes: a routine running once, the first step the guards
   *  let it through (the function marks itself done), or each turn. */
  const stepRoutine = (cls: string, fn: string, key: string, title: string, when: 'once' | 'turn') => {
    try {
      tr.where = at(cls, fn);
      const lines = tr.changes(tr.method(cls, fn)).split('\n');
      const g = guardOf(lines);
      routine(key, title, when, g.rule, g.changes.join('\n'));
      return true;
    } catch (e) { skip(`${title} (${cls}.${fn})`, e, at(cls, fn)); return false; }
  };
  // Ticks: once every turn, as the turn begins (a decree signed in a turn first counts the next).
  for (const t of [...K('WarDecrees', 'Ticks')]) {
    const n = String(t.name ?? '');
    const [cls, fn] = [n.slice(0, n.lastIndexOf('.')), n.slice(n.lastIndexOf('.') + 1)];
    try {
      tr.where = at(cls, fn);
      routine(`ZilleWar_Routine_Tick_${fn}`, `Each turn: ${fn}`, 'turn', '', tr.changes(t));
    } catch (e) { skip(`a per-turn effect of the decrees (${n})`, e, at(cls, fn)); }
  }
  // Aftermath: each once-only consequence after the war a routine of its own (WarDecrees.Once).
  const onceHook = ([flag, when, timely, effect]: any[], t: Tr) => {
    const fx = (() => { const o = { lines: [] as string[] }; t.callEffect(effect, [], o); return o.lines.join('\n'); })();
    const tm = t.ruleOf(timely);
    const changes = [`${flag} = true;`, ...(tm === 'true' ? [fx] : tm === 'false' ? [] : [`if ${tm} then`, fx, 'end'])].join('\n');
    own(String(flag), 'Boolean');
    routine(`ZilleWar_Routine_${String(flag).split('.').at(-1)}`, `After the war: ${String(flag).split('.').at(-1)!.replace(/_/g, ' ')}`, 'once', and(t.pathRule(), t.ruleOf(when), `${flag} == false`), rw(changes));
    return [];
  };
  hooks.calls!['WarDecrees.Once'] = onceHook;
  try { tr.where = at('WarDecrees', 'Aftermath'); tr.changes(tr.method('WarDecrees', 'Aftermath')); }
  catch (e) { skip('the once-only consequences of the wartime decrees after the war', e, at('WarDecrees', 'Aftermath')); }
  delete hooks.calls!['WarDecrees.Once'];
  stepRoutine('WarDecrees', 'ResortsCompletion', 'ZilleWar_Routine_ResortsOpen', 'The Montaklar resorts open', 'once');
  stepRoutine('WarDecrees', 'HarborCompletion', 'ZilleWar_Routine_HarborReopens', 'The harbor of Zille reopens', 'once');
  // the action point projects: one routine each (ApCompletion runs the same check for every project)
  try {
    tr.where = at('WarDecrees', 'ApCompletion');
    const lines = tr.changes(tr.method('WarDecrees', 'ApCompletion')).split('\n');
    units(lines).forEach((u, i) => {
      const g = guardOf(u);
      const key = /ZilleWar\.Decree_(\w+)_Done/.exec(g.rule)?.[1] ?? String(i + 1);
      routine(`ZilleWar_Routine_ActionPoints_${key}`, `A war project completes: ${key}`, 'once', g.rule, g.changes.join('\n'));
    });
  } catch (e) { skip('the war projects completing (+1 action point)', e, at('WarDecrees', 'ApCompletion')); }
  // the turn the war ended, read by every "turns since the war" rule
  const endTurn: string = K('WorldSystems', 'VarEndTurn');
  own(endTurn, 'Integer');
  routine('ZilleWar_Routine_WarEndTurn', 'The turn the war ended', 'once', `${K('AnDeclaration', 'VarDeclared')} == true && ${active} == false`, `${endTurn} = ${c.turn};`);
  report.converted.push({ what: `the decrees’ step functions as routines: the Iza works each turn, the once-only consequences after the war, the resorts and the harbor completed, the war projects completed, the turn the war ended (${routines.length})`,
    from: 'WarDecrees.Tick, Aftermath, ResortsCompletion, HarborCompletion, ApCompletion (WarDecrees.cs:986-1200, RoyalDecrees.cs:96, WarDecreesPostWar.cs:349, ActionPointDecrees.cs:49), WorldSystems.OnStep (WorldSystems.cs:52)', to: routines.map(x => x.key).join(', '), route: 'automatic' });

  // ---------------------------------------------------------------- F19: the war's own HUD lines and Overview cards
  // WorldModifiers.Compute set every value each step from the state of the war (and the decrees adjusted some of them).
  // Translated once, as values: each becomes a fact, kept up to date after every step and scene.
  const worldFacts: any[] = [];
  const cardTextsSkipped: string[] = [];
  /** Facts that keep a value computed in C# (a number, yes/no or text that may also keep its value in some cases). */
  const factsOf = (variable: string, v: any): any[] => {
    const cases = casesOf(v).filter(cs => !isSelf(cs.v));
    const kept = cases.length < casesOf(v).length;
    const isBool = (x: any) => typeof x === 'boolean' || (x instanceof Sym && x.k === 'b');
    if (cases.every(cs => isBool(cs.v))) {
      own(variable, 'Boolean');
      const yes = or(...cases.map(cs => and(cs.when, typeof cs.v === 'boolean' ? String(cs.v) : cs.v.e)));
      if (!kept) return [{ flag: variable, mode: 'mirror', rule: rw(yes), rows: [], otherwise: '', value: '', join: 'and' }];
      const no = or(...cases.map(cs => and(cs.when, typeof cs.v === 'boolean' ? String(!cs.v) : not(cs.v.e))));
      return [
        ...(yes !== 'false' ? [{ flag: variable, mode: 'yes', rule: rw(yes), rows: [], otherwise: '', value: '', join: 'and' }] : []),
        ...(no !== 'false' ? [{ flag: variable, mode: 'no', rule: rw(no), rows: [], otherwise: '', value: '', join: 'and' }] : []),
      ];
    }
    if (!kept && cases.every(cs => typeof cs.v === 'number')) return [numberFact(variable, v)];
    // a value that is a sum, or kept in some cases: a copy for each case, while its rule holds
    own(variable, 'Integer');
    return cases.map(cs => {
      if (typeof cs.v !== 'number' && !(cs.v instanceof Sym && cs.v.k === 'n')) tr.fail(`a value of ${variable} that isn’t a number`);
      return { flag: variable, mode: 'copy', rule: rw(cs.when === 'true' ? '' : cs.when), rows: [], otherwise: '', value: rw(typeof cs.v === 'number' ? String(cs.v) : cs.v.e), join: 'and' };
    });
  };
  hooks.calls!['WorldModifiers.Set'] = ([v, value], t) => {
    if (typeof v !== 'string' || !t.state) t.fail('WorldModifiers.Set outside the computation');
    t.state.set(v, t.value(t.method('WarDecrees', 'Adjust'), [v, value]));
    return [];
  };
  hooks.calls!['WorldModifiers.UpdateCardTexts'] = () => { cardTextsSkipped.push('the armistice and defeat cards'); return []; };
  hooks.calls!['WorldModifiers.UpdateRefugeesCard'] = () => { cardTextsSkipped.push('the refugees card'); return []; };
  try {
    tr.where = at('WorldModifiers', 'Compute');
    tr.state = new Map();
    tr.changes(tr.method('WorldModifiers', 'Compute'));
    stage('Compute translated');
    for (const [variable, v] of tr.state) {
      try { worldFacts.push(...factsOf(variable, v)); }
      catch (e) { skip(`the value of ${variable} each step`, e, at('WorldModifiers', 'Compute')); }
    }
  } catch (e) { skip('the war’s per-turn values and Overview switches (WorldModifiers.Compute)', e, at('WorldModifiers', 'Compute')); }
  finally { tr.state = null; for (const k of ['WorldModifiers.Set', 'WorldModifiers.UpdateCardTexts', 'WorldModifiers.UpdateRefugeesCard']) delete hooks.calls![k]; }
  if (cardTextsSkipped.length) report.notConverted.push({ what: `the texts of ${[...new Set(cardTextsSkipped)].join(' and ')} that name the towns each side holds`, where: `${at('WorldModifiers', 'UpdateCardTexts')}, ${at('WorldModifiers', 'UpdateRefugeesCard')}`, why: 'a situation’s text can’t change with the map in the kit; the cards keep their written text' });
  const worldFactsItem = worldFacts.length ? add<any>('facts', 'The war’s lines and cards', 'ZilleWar_Facts_World', { facts: worldFacts }) : null;
  void worldFactsItem;
  // The values other parts of the mod set, with a number of turns: counted down as each turn begins, cleared at zero.
  const external: string[] = [...K('WorldModifiers', 'External')];
  external.forEach(v => { own(v, 'Integer'); own(`${v}_Turns`, 'Integer'); });
  routine('ZilleWar_Routine_LinesCountDown', 'Each turn: the lines that last a number of turns count down', 'turn', '',
    external.map(v => [`if ${v}_Turns > 0 then`, `${v}_Turns -= 1;`, `if ${v}_Turns == 0 then`, `${v} = 0;`, 'end', 'end'].join('\n')).join('\n'));
  // the lines
  const worldLines: Item[] = [];
  const n0 = lineItems.length;
  for (const l of [...K('WorldModifiers', 'Lines')] as Instance[]) resourceLine(f(l, 'Name'), f(l, 'Stat'), f(l, 'Variable'), f(l, 'Condition'), f(l, 'Description'));
  resourceLine(K('SupplyModifiers', 'Name'), K('SupplyModifiers', 'Stat'), K('SupplyWar', 'ModValgsland'), `${K('SupplyWar', 'VarValgslandPorts')} == true`, '{0} per turn from Valgslandian Port Closures');
  worldLines.push(...lineItems.slice(n0));
  // the cards
  const worldCards: Item[] = [];
  for (const [list, kind] of [['Situations', 'situation'], ['Policies', 'policy']] as const)
    for (const cd of [...K('WorldModifiers', list)] as Instance[])
      worldCards.push(add('situation', f(cd, 'Title'), f(cd, 'Name'), { kind, description: f(cd, 'Description'), category: f(cd, 'Category'), severity: kind === 'policy' ? 'Medium' : f(cd, 'Severity'), shownWhile: f(cd, 'Variable') }));
  const worldRows = lastingFromRows([...K('WorldModifiers', 'Rows')], `WorldModifiers.FixedRows, FieldArmyRows (${at('WorldModifiers', 'FixedRows')})`, 'WarRow');
  report.converted.push({ what: `the war’s per-turn lines under the resources (${worldLines.length}, with Valgsland’s port closures), their values each step (${worldFacts.length} facts, with the Overview switches and the vanilla situations the war owns), the countdown of lines that last some turns, its Overview cards (${worldCards.length}) and its recount rows (${worldRows.length})`,
    from: 'WorldModifiers.Lines, Compute, CountDown, Situations, Policies, FixedRows, FieldArmyRows (WorldModifiers.cs:84-450), SupplyModifiers.cs', to: `facts ${worldFactsItem?.key ?? '(none)'}; resource lines ${worldLines.map(x => x.key).join(', ')}; situations ${worldCards.map(x => x.key).join(', ')}; routine ZilleWar_Routine_LinesCountDown; lasting changes ZilleWar_Lasting_WarRow_1 … _${worldRows.length}`, route: 'automatic' });
  // the game's lines the war turns off: hidden while a rule holds
  const hidden: Item[] = [];
  const hideLine = (name: string, rule: string, title: string) => {
    hidden.push(add('resource', title, `ZilleWar_HideLine_${name.replace(/^Rizia_/, '')}`, { kind: 'hide', gameLine: name, hideWhile: rw(rule), stat: '', amountFrom: 'fixed', amount: 0, amountVar: '', rule: '', reason: '' }));
  };
  const wehlenGate: string = K('WorldModifiers', 'WehlenGate');
  for (const n of [...K('WorldModifiers', 'WehlenLines')] as string[]) hideLine(n, not(wehlenGate), `Off in the war: ${n.replace(/^Rizia_\w+?_Modifier_/, '')}`);
  const maveFree: string = K('VanillaDecrees', 'MaveFree');
  hideLine(K('VanillaDecrees', 'MaveOilLine'), not(maveFree), 'Off while Wehlen holds Mave Nortus: the oilfield');

  // ---------------------------------------------------------------- F19: the embargo
  // 3.1 widened the game's line "Reduced Trade from the CSP" (value RiziaDLC.Budget_Modifier_EastTradeReduced) to the war
  // and re-worded it. Here the game's line is hidden while the war's rule holds, and two lines of the mod show the same
  // value with the embargo's words then (plain, or eased by Hegel).
  {
    const line: string = K('WorldEmbargo', 'Line'), value: string = K('WorldEmbargo', 'Value');
    try {
      tr.where = at('WorldEmbargo', 'OnStep');
      const war: string = K('WorldEmbargo', 'WarCondition');
      const eased = tr.rule(tr.method('WorldEmbargo', 'Eased'));
      const n1 = lineItems.length;
      hideLine(line, war, 'The embargo replaces the game’s line of reduced CSP trade');
      resourceLine(line, 'Rizia_HUDStat_Budget', value, and(war, not(eased)), '{0} per turn from the Valgslandian and CSP Embargo');
      lineItems.at(-1)!.key = 'ZilleWar_Line_Embargo';
      linesSeen.delete(`ZilleWar_Line_${value.split('.').at(-1)}`);
      resourceLine(line, 'Rizia_HUDStat_Budget', value, and(war, eased), '{0} per turn from the Valgslandian and CSP Embargo, Eased by Chancellor Hegel');
      lineItems.at(-1)!.key = 'ZilleWar_Line_EmbargoEased';
      // the step function: the embargo announced, eased and tightened again (the value -1 or -2), lifted after the talks
      hooks.leaves!['EntityDataManager.hudPeriodicStatModifierData'] = () => null;
      hooks.leaves!['EntityDataManager.HUDPeriodicStatModifierData'] = () => null;
      const made = attempt('the embargo announced, eased, tightened and lifted (news, reports and its value)', at('WorldEmbargo', 'OnStep'), () => {
        const lines = tr.changes(tr.method('WorldEmbargo', 'OnStep')).split('\n');
        return units(lines).map((u, i) => {
          const g = guardOf(u);
          return routine(`ZilleWar_Routine_Embargo_${i + 1}`, `The embargo (${i + 1})`, 'step', g.rule, g.changes.join('\n'));
        });
      });
      delete hooks.leaves!['EntityDataManager.hudPeriodicStatModifierData'];
      delete hooks.leaves!['EntityDataManager.HUDPeriodicStatModifierData'];
      report.converted.push({ what: 'the Valgslandian and CSP embargo: its line in the war (plain and eased), announced, eased by Hegel, tightened again and lifted after the talks',
        from: 'WorldEmbargo.cs', to: `resource lines ${lineItems.slice(n1).map(x => x.key).join(', ')} and ${hidden.at(-1)!.key}; routines ${(made ?? []).map(x => x.key).join(', ') || '(none)'}`, route: 'hand-mapped' });
      report.handMapped.push({ what: 'the embargo line', where: at('WorldEmbargo', 'OnStep'), why: `3.1 widened the game’s line ${line} and changed its words; here the game’s line is hidden while the war’s rule holds and two lines of the mod show ${value} with the embargo’s words. (3.1 also re-worded the game’s line for a King shielded by the game’s own exceptions; that case keeps the game’s words.)` });
    } catch (e) { skip('the embargo', e, at('WorldEmbargo', 'OnStep')); }
  }
  report.converted.push({ what: `the game’s lines the war turns off: the Wehlen lines once the war is declared, the Mave Nortus oilfield while Wehlen holds the town, the CSP trade line while the embargo replaces it (${hidden.length})`,
    from: 'WorldModifiers.PatchWehlenLines (WorldModifiers.cs:784), VanillaDecrees.PatchMaveOilLine (VanillaDecrees.cs:184), WorldEmbargo.OnStep', to: hidden.map(x => x.key).join(', '), route: 'automatic' });

  if (heldFacts.length) {
    if (worldFactsItem) (worldFactsItem as any).facts.push(...heldFacts);
    else add('facts', 'The war’s lines and cards', 'ZilleWar_Facts_World', { facts: heldFacts });
  }

  stage('F18');
  // ---------------------------------------------------------------- F18: the game's own decrees
  // VanillaDecreesAll: edits in every game (Royal Decrees may change in peace games too). VanillaDecrees: edits only in a
  // war game, folded in with the war's rule: "also available if" the war is declared and …, "only available if" the war
  // isn't declared or …, blocked if the war is declared and …, changes "if the war is declared". One game decree edit per
  // decree, with both.
  {
    const D = `${K('AnDeclaration', 'VarDeclared')} == true`, ND = `${K('AnDeclaration', 'VarDeclared')} == false`;
    const allEdits: Map<string, Instance> = K('VanillaDecreesAll', 'Edits'), warEdits: Map<string, Instance> = K('VanillaDecrees', 'Edits');
    const approvals: Map<string, Tuple[]> = K('VanillaDecreesAll', 'Approvals');
    const users = new Map<string, string[]>();
    for (const e of c.dx?.entities ?? []) if (e.file === 'DecreeData') for (const a of (e.fields['DecreeProperties.DecreeApprovals'] as string[] | undefined) ?? []) users.set(a, [...(users.get(a) ?? []), e.name]);
    const names = new Set<string>([...allEdits.keys(), ...warEdits.keys()]);
    for (const r of approvals.keys()) for (const d of users.get(r) ?? []) names.add(d);
    const g = (o: Instance | undefined, k: string) => { if (!o) return null; const v = f(o, k); return v == null ? null : v; };
    const list = (o: Instance | undefined, k: string): any[] => o ? [...(f(o, k) ?? [])] : [];
    const textsInWar: string[] = [], priceCosts: string[] = [], edits: Item[] = [];
    let blockedFirst = 0;
    const where = (cls: string) => `${cls}.cs`;
    for (const name of names) {
      const ref = `DecreeData/${name}`;
      const rec = gameRecord(c.dx, ref);
      if (!rec) { report.notConverted.push({ what: `the edits of the game decree ${name}`, where: allEdits.has(name) ? where('VanillaDecreesAll') : where('VanillaDecrees'), why: 'the game has no such decree in this version' }); continue; }
      const a = allEdits.get(name), e = warEdits.get(name);
      const orParts: string[] = [], andParts: string[] = [], enact: string[] = [];
      const blocked: { rule: string; message: string }[] = [], changedBlocks: { from: string; rule: string }[] = [], graded: { councillor: string; rows: { approval: number; rule: string }[] }[] = [];
      const x0 = { cost: '' };
      const x: any = { decree: ref, expects: decreeExpects(c.dx, ref), newTitle: g(a, 'Title') ?? '', newDescription: g(a, 'Description') ?? '', appendDescription: g(a, 'Append') ?? '', newCost: g(a, 'Cost') ?? '',
        category: '', newRule: g(a, 'EnabledReplace') ?? '', orIf: '', alsoIf: '', fromTurn: null, fromStep: null, blocked, changedBlocks, onEnact: '', reactions: [], graded };
      // every game
      if (g(a, 'EnabledOr')) orParts.push(g(a, 'EnabledOr'));
      andParts.push(...list(a, 'EnabledAnd'));
      if (g(a, 'EnactAppend')) enact.push(g(a, 'EnactAppend'));
      if (g(a, 'EnactFn')) {
        const fx = attempt(`what enacting the game decree ${name} also does (as the world price stands)`, where('VanillaDecreesAll'), () => {
          tr.where = where('VanillaDecreesAll');
          const v = tr.value(g(a, 'EnactFn'));
          return chainLines(chainOf(v).map(cs => { if (typeof cs.v !== 'string') tr.fail('changes built from a value read from the game'); return { when: cs.when, lines: cs.v ? cs.v.split('\n') : [] }; }));
        });
        if (fx?.length) enact.push(fx.join('\n'));
      }
      // the cost line as the world price (or a memory item) stands: a version per case, the game's line when none holds
      const variants: Record<string, { id: string; rule: string; text: string }[]> = {};
      const version = (k: string, rule: string, text: string) => (variants[k] ??= []).push({ id: `${k}${(variants[k]?.length ?? 0) + 1}`, rule, text });
      if (g(a, 'CostFn')) {
        const cs = attempt(`the cost line of the game decree ${name}, as the world price stands`, where('VanillaDecreesAll'), () => {
          tr.where = where('VanillaDecreesAll');
          // in pieces, so a number read from memory ("-{n} Budget Per Turn") is shown from its memory item
          const was = tr.placeholders;
          tr.placeholders = true;
          let v: any;
          try { v = shownText(tr.value(g(a, 'CostFn')), () => tr.fail('a cost line built from a value read from the game')); } finally { tr.placeholders = was; }
          return chainOf(v).map(cs => { if (typeof cs.v !== 'string') tr.fail('a cost line built from a value read from the game'); return { when: cs.when, v: cs.v as string }; });
        });
        if (!cs) priceCosts.push(name);
        else for (const x of cs) { if (x.when === 'true') x0.cost = x.v; else version('newCost', rw(x.when), x.v); }
      }
      for (const t of list(a, 'Errors')) { blocked.push({ message: String(t.items[0]), rule: String(t.items[1]) }); blockedFirst++; }
      for (const t of list(a, 'Replace')) changedBlocks.push({ from: String(t.items[0]), rule: String(t.items[1]) });
      for (const t of list(a, 'ReplaceFn')) {
        const r = attempt(`a reason the game decree ${name} is blocked, as the world price stands`, where('VanillaDecreesAll'), () => {
          const v = tr.value(t.items[1]);
          return or(...casesOf(v).map(cs => { if (typeof cs.v !== 'string') tr.fail('a rule built from a value read from the game'); return and(cs.when, par(cs.v)); }));
        });
        if (r) changedBlocks.push({ from: String(t.items[0]), rule: r });
      }
      const game = gameReactions(c.dx, ref);
      for (const t of list(a, 'ApprovalSwaps')) {
        const [from, to] = t.items.map(String);
        const who = game.find(r => r.name === from)?.councillor;
        const conds = gameRecord(c.dx, `DecreeApprovalData/${to}`)?.fields['DecreeApprovalProperties.DecreeApprovalConditions'] as { Approval: number; Condition: string }[] | undefined;
        if (!who || !conds) { report.notConverted.push({ what: `the reaction record ${from} of ${name} swapped for ${to}`, where: where('VanillaDecreesAll'), why: 'the game has no such record in this version' }); continue; }
        graded.push({ councillor: who, rows: conds.map(cd => ({ approval: Number(cd.Approval) || 0, rule: String(cd.Condition ?? '') })) });
      }
      for (const r of game) {
        const want = approvals.get(r.name);
        if (want && !graded.some(gr => gr.councillor === r.councillor)) graded.push({ councillor: r.councillor, rows: want.map(t => ({ approval: Number(t.items[0]), rule: String(t.items[1]) })) });
      }
      // a war game only
      if (g(e, 'EnabledOr')) orParts.push(and(D, par(g(e, 'EnabledOr'))));
      if (g(e, 'EnabledAnd')) andParts.push(or(ND, par(g(e, 'EnabledAnd'))));
      if (g(e, 'EnactAppend')) enact.push(`if ${D} then\n${g(e, 'EnactAppend')}\nend`);
      for (const t of list(e, 'Errors')) { blocked.push({ message: String(t.items[0]), rule: and(D, par(String(t.items[1]))) }); blockedFirst++; }
      for (const t of list(e, 'Replace')) {
        const [from, to] = t.items.map(String);
        changedBlocks.push({ from, rule: or(and(D, par(to)), and(ND, par(from))) });
      }
      // texts in a war game only: a version while the war is declared, the every-game text (or the game's) otherwise
      if (x0.cost && !x.newCost) x.newCost = x0.cost;
      for (const [k, field] of [['Title', 'newTitle'], ['Description', 'newDescription'], ['Cost', 'newCost']] as const) {
        if (!g(e, k)) continue;
        (variants[field] ??= []).unshift({ id: `${field}War`, rule: D, text: g(e, k) });
        textsInWar.push(`${name} (${k.toLowerCase()})`);
      }
      if (g(e, 'Append')) {
        const base = String(x.appendDescription ?? '');
        if (!base && !x.newDescription) (variants.appendDescription ??= []).unshift({ id: 'appendWar', rule: D, text: g(e, 'Append') });
        else if (!x.newDescription) (variants.appendDescription ??= []).unshift({ id: 'appendWar', rule: D, text: `${base}\n\n${g(e, 'Append')}` });
        else (variants.newDescription ??= []).unshift({ id: 'descWar', rule: D, text: `${x.newDescription.trimEnd()}${base ? `\n\n${base}` : ''}\n\n${g(e, 'Append')}` });
        textsInWar.push(`${name} (a paragraph)`);
      }
      // A version that is itself the every-game text adds nothing
      for (const [k, list] of Object.entries(variants)) {
        variants[k] = list.filter(v => v.text !== x[k]);
        for (const v of variants[k]) v.rule = rw(v.rule);
        if (!variants[k].length) delete variants[k];
      }
      if (Object.keys(variants).length) x.variants = variants;
      x.orIf = rw(orParts.length ? or(...orParts.map(par)) : '');
      x.alsoIf = rw(andParts.length ? and(...andParts.map(par)) : '');
      x.onEnact = rw(enact.join('\n'));
      for (const b of blocked) b.rule = rw(b.rule);
      for (const b of changedBlocks) b.rule = rw(b.rule);
      const title = String(rec.fields['DecreeProperties.Title'] ?? name);
      edits.push(add('decreeedit', `${title}${e ? (a ? ' (every game, and in the war)' : ' (in the war)') : ''}`, `ZilleWar_DecreeEdit_${name}`, x));
    }
    report.converted.push({ what: `the game’s own decrees edited (${edits.length}): in every game (costs and texts that match their scripts, energy at the world price, arms sales, approvals in grades, swapped reactions), and in a war game (arms sales closed, works in occupied towns blocked, the war tax, the Wehzek market, the gold stake)`,
      from: 'VanillaDecreesAll.Register (VanillaDecreesAll.cs:46-460), VanillaDecrees.Register (VanillaDecrees.cs:210-330), ApplyFields (VanillaDecrees.cs:422)', to: `game decree edits ${edits.map(x => x.key).join(', ')}`, route: 'automatic' });
    if (blockedFirst) report.handMapped.push({ what: `reasons a game decree is blocked added by the mod (${blockedFirst})`, where: 'VanillaDecrees.ErrorFirst, VanillaDecreesAll.ErrorFirst', why: '3.1 put them first in the decree’s list, so their message showed before the game’s; the kit adds them after the game’s, so when a game reason also holds its message shows' });
    if (textsInWar.length) report.converted.push({ what: `texts of game decrees changed only in a war game (${textsInWar.length}): ${textsInWar.join(', ')}`, from: 'VanillaDecrees.Register (VanillaDecrees.cs:210-330), ApplyFields (VanillaDecrees.cs:422)', to: 'versions of the game decree edits’ wording, shown while the war is declared; a peace game shows the game’s own text', route: 'automatic' });
    const priced = edits.filter(x => (x as any).variants?.newCost?.some((v: any) => v.id.startsWith('newCost'))).length;
    if (priced) report.converted.push({ what: `cost lines that follow the world energy price or a memory item (${priced})`, from: 'VanillaDecreesAll.CostFn (VanillaDecreesAll.cs:139, 160, 290, 451)', to: 'versions of the game decree edits’ cost line, one per price (or value) case, the line at the average price as the text itself', route: 'automatic' });
    if (priceCosts.length) report.notConverted.push({ what: `cost lines that follow the world energy price or a memory item: ${priceCosts.join(', ')}`, where: 'VanillaDecreesAll.CostFn (VanillaDecreesAll.cs:139, 160, 290, 451)', why: 'a decree’s cost line is one text in the kit; it keeps the game’s line (what enacting the decree does, and when it is blocked, do follow the price)' });
    // The game's decree news slips that say the wrong thing (VanillaDecreesAll.FixDecreeNews): phrases replaced in the
    // game's text, in every game (the Royal Decrees are the one part of a peace game the mod changes).
    {
      const fixes: [string, [string, string][]][] = [
        ['RD_RH_Buy_BomberPlanesOne', [['a fleet of cutting-edge military support vehicles', 'a fleet of modern bomber aircraft'], ['aims to fortify', 'strengthens'], ['logistics and supply chain capabilities', 'air power']]],
        ['RD_V_BuildMaveNortusOilField', [['The Mave Nortus Oil Field has officially begun production, promising economic growth and energy security.', 'Construction has begun on the Mave Nortus Oil Field, which the government promises will bring economic growth and energy security.']]],
      ];
      const done: string[] = [];
      for (const [name, edits] of fixes) {
        const game = (c.dx?.entities ?? []).find((e: any) => e.file === 'NewsData' && e.name === name)?.fields?.['NewsProperties.Description'];
        if (typeof game !== 'string') { report.notConverted.push({ what: `the game’s decree news slip ${name} corrected`, where: 'VanillaDecreesAll.FixDecreeNews (VanillaDecreesAll.cs:79)', why: 'the game (4.0) has no such article' }); continue; }
        let text = game;
        for (const [a, b] of edits) text = text.split(a).join(b);
        if (text === game) { report.notConverted.push({ what: `the game’s decree news slip ${name} corrected`, where: 'VanillaDecreesAll.FixDecreeNews (VanillaDecreesAll.cs:79)', why: 'the 4.0 text no longer has the phrases 3.1 replaced' }); continue; }
        add('textedit', `Decree news slip corrected: ${name}`, `ZilleWar_SlipFix_${name}`, { target: `NewsData/${name}`, field: 'NewsProperties.Description', mode: 'replace', text, when: 'always', rule: '', expects: {} });
        done.push(name);
      }
      if (done.length) report.converted.push({ what: `the game’s decree news slips that say the wrong thing, corrected (${done.length})`, from: 'VanillaDecreesAll.FixDecreeNews (VanillaDecreesAll.cs:79)', to: `game text edits ${done.map(n => `ZilleWar_SlipFix_${n}`).join(', ')}`, route: 'hand-mapped' });
      report.notConverted.push({ what: 'the Nurity state religion article switched on by the Zpana dam’s item', where: 'VanillaDecreesAll.FixDecreeNews (VanillaDecreesAll.cs:90)', why: 'a fix of which memory item shows a game article; a game text edit changes texts, not that item' });
    }

    // watchers: a game flag turned on (a decree signed, a project completed); its effect runs once, then (war-only ones only
    // in a war game). A memory item of the mod's own follows the flag, so a flag turned off and on again runs it again.
    const watchers: Item[] = [];
    for (const [list_, war] of [[K('VanillaDecrees', 'Watchers'), true], [K('VanillaDecreesAll', 'Watchers'), false]] as const) {
      for (const w of [...list_] as Instance[]) {
        const flag = String(f(w, 'Flag')), seen = String(f(w, 'Seen'));
        own(seen, 'Boolean');
        const fx = attempt(`what happens when ${flag} turns on`, war ? where('VanillaDecrees') : where('VanillaDecreesAll'), () => { tr.where = war ? where('VanillaDecrees') : where('VanillaDecreesAll'); return tr.changes(f(w, 'Effect')); });
        if (fx == null) continue;
        const run = war ? [`if ${D} then`, fx, 'end'] : [fx];
        watchers.push(routine(`ZilleWar_Routine_Watch_${seen.split('.').at(-1)!.replace(/_Seen$/, '')}`, `When ${flag.split('.').at(-1)} turns on`, 'step',
          or(and(`${flag} == true`, `${seen} == false`), and(`${flag} == false`, `${seen} == true`)),
          [`if ${flag} == true then`, `${seen} = true;`, ...run, 'else', `${seen} = false;`, 'end'].join('\n')));
      }
    }
    report.converted.push({ what: `what happens when a game decree is signed or completed (${watchers.length}): the intelligence hub and the war tax in the war, the land tax, levies and religious tax cuts’ new lines, the provincial police journal`,
      from: 'VanillaDecrees.Watch (VanillaDecrees.cs:690), VanillaDecreesAll.Watch (VanillaDecreesAll.cs:590)', to: watchers.map(x => x.key).join(', '), route: 'automatic' });
    report.handMapped.push({ what: 'the watchers’ first step', where: 'VanillaDecrees.Watch, VanillaDecreesAll.Watch (VarInit)', why: '3.1 only recorded the flags on the first step it saw (a save from before the mod); the routines run the effect for a flag already on when the mod is first loaded' });
  }

  // ---------------------------------------------------------------- edits of game records the kit has no item for
  const vanillaOps = new Map<string, string>([
    // (game articles and reports hidden while a rule holds: slice 6, press.ts)
    // (3.1's gates on game scenes and instructions: stage 9, gates.ts)
    ['Require', 'a rule added to a game line'],
  ]);
  const sliceFiles = DECREE_FILES;
  // a rule added to a game option (Lua "~= true"): the option hidden while the memory item is yes
  const requires = z.vanilla.filter(v => v.op === 'Require' && sliceFiles.test(v.file));
  const requireEdits = new Map<string, Item & { edits: any[] }>();
  for (const v of requires) {
    const [conv, entry, lua] = [String(v.args[0]), Number(v.args[1]), String(v.args[2] ?? '')];
    const m = /^Variable\["([\w.]+)"\] ~= true$/.exec(lua.trim());
    const n = c.gameEntry?.(conv, entry);
    const conv40 = (c.dx?.conversations ?? []).find((x: any) => x.dialogue === conv);
    if (!m || !n || !conv40) { report.notConverted.push({ what: `a rule added to a game line: ${conv} (${entry})`, where: `${v.file}:${v.line}`, why: !m ? `the rule “${lua}” isn’t a memory item that must not be yes` : 'the line was not found in the game' }); continue; }
    let ed = requireEdits.get(conv40.name);
    if (!ed) {
      ed = add('convedit', `Options of ${conv40.title || conv40.name} the mod takes away`, `ZilleWar_Edit_${conv40.name}`, { conversation: conv40.name, edits: [] }) as any;
      requireEdits.set(conv40.name, ed!);
    }
    const e = newEdit('hide', n.id, n.f, n.r ? 'option' : 'line');
    e.rule = rw(`${m[1]} == true`);
    ed!.edits.push(e);
  }
  if (requireEdits.size) report.converted.push({ what: `options of the game hidden while a decree of the mod is in force (${requires.length})`, from: 'Vanilla.Require (VanillaDecreesAll.cs:370)', to: `game conversation edits ${[...requireEdits.values()].map(x => x.key).join(', ')}`, route: 'automatic' });
  for (const v of z.vanilla) {
    if (v.op === 'Require' || !vanillaOps.has(v.op) || !sliceFiles.test(v.file)) continue;
    report.notConverted.push({ what: `${vanillaOps.get(v.op)}: ${String(v.args[0])}${v.op === 'Require' ? ` (${String(v.args[1] ?? '')})` : ''}`, where: `${v.file}:${v.line}`, why: 'the kit has no edit of this game record; it stays as in the game' });
  }

  void decreeExpects; void choice; void EnumVal; void Rec;
  return { tr, hooks, publish, plainKey, attempt, add, own, at, skip, routine, lastingFromRows, resourceLine, numberFact, newsCount: () => newsKeys.length, reportsMade };
}

// ---------------------------------------------------------------- helpers
/** The 3.1 files whose edits of the game's records slice 5 ports (their rules on game lines are its, not slice 8's). */
export const DECREE_FILES = /^(WarDecrees|RoyalDecrees|ActionPointDecrees|VanillaDecrees|WorldModifiers|WorldEmbargo|SupplyModifiers)/;
export const paras = (args: any[]) => {
  const xs = args.flat();
  return xs.some(x => x instanceof Sym || x instanceof Paras || x instanceof Cat) ? new Paras(xs.flatMap(x => x instanceof Paras ? x.items : [x])) : xs.join('\n\n');
};
const bool = (e: string) => Object.assign(new Sym('b'), { e });
const num = (e: string) => Object.assign(new Sym('n'), { e });
const str = (e: string) => Object.assign(new Sym('s'), { e });

/** Top-level statements of change lines: a line, or an "if … end" block. */
export function units(lines: string[]): string[][] {
  const out: string[][] = [];
  let cur: string[] = [], d = 0;
  for (const l of lines) {
    if (!l.trim()) continue;
    cur.push(l);
    if (/^if .* then$/.test(l)) d++;
    else if (l === 'end') d--;
    if (d === 0) { out.push(cur); cur = []; }
  }
  if (cur.length) out.push(cur);
  return out;
}

/** "if R then <changes> end" as its rule and its changes; anything else is changes that always run. */
export function guardOf(lines: string[]): { rule: string; changes: string[] } {
  const ls = lines.filter(l => l.trim());
  const us = units(ls);
  if (us.length === 1 && /^if .* then$/.test(ls[0]) && ls.at(-1) === 'end') {
    // no "else" at the top level of the block
    let d = 0, top = true;
    for (let i = 1; i < ls.length - 1; i++) {
      if (/^if .* then$/.test(ls[i])) d++;
      else if (ls[i] === 'end') d--;
      else if (d === 0 && (ls[i] === 'else' || ls[i].startsWith('elseif '))) top = false;
    }
    if (top) {
      const inner = guardOf(ls.slice(1, -1));
      return { rule: and(ls[0].slice(3, -5), inner.rule), changes: inner.changes };
    }
  }
  return { rule: 'true', changes: ls };
}
