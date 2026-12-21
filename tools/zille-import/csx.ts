// A small translator from the C# the 3.1 mod computes its state with into kit rules, values and changes.
//
// The interpreter (interp.ts) runs the mod's registration and gives back its tables: decree records, HUD lines, cards. Their
// C# parts (an "Enacted" action, a line's Func<int>, a card's Func<bool>, a step function) read the game's state at run
// time, so they can't be run here; they are translated instead. The translator evaluates the C# symbolically: anything that
// needs no game state (constants, names built from keys, the mod's own tables) is computed, and what reads the game becomes
// a kit expression:
//   Variables.GetBool(X)   -> a rule      "X == true"
//   Variables.GetInt(X)    -> a number    "X"
//   Variables.GetString(X) -> a text item "X" (compared with a word: X == "held")
//   c ? a : b with a rule  -> a choice: the first case whose rule holds, else the other value
// Statements become changes: Variables.Set(X, v) -> "X = v;", an "if" on a rule -> "if … then … else … end", an early
// "return" -> the rest in the "else". Helper methods and properties of the mod are inlined; a game API with no translation
// stops the translation with NoTr (what and where), which the caller lists as not converted. Nothing is guessed.
import type { Expr, Stmt, Pattern, Member } from './cs.ts';
import { runsOn } from '../../editor/src/lib/textvariants.ts';
import { canHold } from '../../editor/src/lib/expr.ts';
import { Closure, EnumVal, Env, Instance, Interp, Native, Rec, Tuple, TypeRef, type ClassInfo } from './interp.ts';

export class NoTr extends Error {
  what: string; where: string;
  constructor(what: string, where: string) { super(`${what} (${where})`); this.what = what; this.where = where; }
}

/** A value read from the game at run time. */
export class Sym {
  k: 'b' | 'n' | 's' | 'c' | 'list' | 'count' | 'self';
  e = '';
  cases: { when: string; v: any }[] = [];
  other: any = null;
  items: { v: any; when: string }[] = [];
  /** A list of the phases of a war operation (PhaseList), and a list mapped from it: the phase being told, mapped. */
  phases?: PhaseList;
  each?: { op: string; v: any };
  constructor(k: Sym['k']) { this.k = k; }
}
const B = (e: string) => Object.assign(new Sym('b'), { e });
const N = (e: string) => Object.assign(new Sym('n'), { e });
const S = (e: string) => Object.assign(new Sym('s'), { e });
const isSym = (v: any): v is Sym => v instanceof Sym;
/** Paragraphs of a text, some of which change with the game (3.1 NewsWire.P): kept apart, so the text can be made of
 *  parts, one per paragraph, instead of one whole text per combination. Only an article's or report's text takes them. */
export class Paras { items: any[]; constructor(items: any[]) { this.items = items; } }
/** A text joined from pieces, some of which change with the game ("…" + (a ? x : y) + string.Join(" ", optional
 *  sentences)): kept as its pieces, so a paragraph becomes a few parts that each pick their own choice, instead of one
 *  choice per combination (25 optional sentences would make 2^25). Made only while Tr.segments is on. */
export class Cat { segs: any[]; constructor(segs: any[]) { this.segs = segs; } }
export class ClassRef { name: string; constructor(name: string) { this.name = name; } }
/** A text told for each phase of a war operation (string.Join over the phases fought): the text of one phase, read
 *  with the operation's kept items as that phase left them; it becomes a group of parts told for each phase. */
export class Each { op: string; pick: 'all' | 'first' | 'last'; v: any; sep: string; constructor(op: string, pick: Each['pick'], v: any, sep: string) { this.op = op; this.pick = pick; this.v = v; this.sep = sep; } }
/** The phases of a war operation as a list read from the game: each item a phase fought (while its kept flag is yes),
 *  and the phase being told, for a text told for each phase. */
export interface PhaseList { op: string; loop: () => any }
/** A method of a value read from the game, passed as a function ("AimTowns.Where(Gained.Contains)"). */
class BoundFn { f: (args: any[]) => any; constructor(f: (args: any[]) => any) { this.f = f; } }
class Lam { params: string[]; body: Expr | Stmt[]; sc: Scope; constructor(params: string[], body: Expr | Stmt[], sc: Scope) { this.params = params; this.body = body; this.sc = sc; } }
class MethodRef { c: ClassInfo; ms: Member[]; self: any; constructor(c: ClassInfo, ms: Member[], self: any) { this.c = c; this.ms = ms; this.self = self; } }

// ---------------------------------------------------------------- rules as text
const SIMPLE = /^!?[\w.]+( (==|!=|<|<=|>|>=) (-?[\w.]+|"[^"]*"))?$/;
export const par = (x: string) => SIMPLE.test(x) || /^\(.*\)$/.test(x) && balanced(x.slice(1, -1)) ? x : `(${x})`;
function balanced(s: string) { let d = 0; for (const c of s) { if (c === '(') d++; else if (c === ')' && --d < 0) return false; } return d === 0; }
/** The parts of a rule joined at its top level by op ("&&" only where no "||" is at the top level). */
function splitTop(x: string, op: '&&' | '||'): string[] {
  let s = x.trim();
  while (/^\(.*\)$/.test(s) && balanced(s.slice(1, -1))) s = s.slice(1, -1).trim();
  const cut = (o: string) => {
    const out: string[] = [];
    let d = 0, q = false, from = 0;
    for (let i = 0; i < s.length; i++) {
      const ch = s[i];
      if (ch === '"') q = !q;
      else if (q) continue;
      else if (ch === '(') d++;
      else if (ch === ')') d--;
      else if (d === 0 && s.startsWith(o, i)) { out.push(s.slice(from, i).trim()); from = i + o.length; i += o.length - 1; }
    }
    out.push(s.slice(from).trim());
    return out;
  };
  if (op === '&&' && cut('||').length > 1) return [x.trim()];
  const parts = cut(op);
  return parts.length > 1 ? parts.flatMap(p => splitTop(p, op)) : [x.trim()];
}
const uniq = (xs: string[]) => [...new Set(xs.map(x => x.trim()))];
export function and(...xs: string[]): string {
  const r = uniq(xs.flatMap(x => splitTop(x, '&&'))).filter(x => x !== 'true');
  if (r.includes('false')) return 'false';
  return r.length ? r.map(x => r.length > 1 ? par(x) : x).join(' && ') : 'true';
}
export function or(...xs: string[]): string {
  const r = uniq(xs.flatMap(x => splitTop(x, '||'))).filter(x => x !== 'false');
  if (r.includes('true')) return 'true';
  return r.length ? r.map(x => r.length > 1 ? par(x) : x).join(' || ') : 'false';
}
const FLIP: Record<string, string> = { '==': '!=', '!=': '==', '<': '>=', '>=': '<', '>': '<=', '<=': '>' };
export function not(x: string): string {
  if (x === 'true') return 'false';
  if (x === 'false') return 'true';
  const m = /^([\w.]+) (==|!=|<|<=|>|>=) (-?[\w.]+|"[^"]*")$/.exec(x);
  if (m) {
    if (m[3] === 'true' && (m[2] === '==' || m[2] === '!=')) return `${m[1]} == ${m[2] === '==' ? 'false' : 'true'}`;
    if (m[3] === 'false' && (m[2] === '==' || m[2] === '!=')) return `${m[1]} == ${m[2] === '==' ? 'true' : 'false'}`;
    return `${m[1]} ${FLIP[m[2]]} ${m[3]}`;
  }
  if (/^!\(.*\)$/.test(x) && balanced(x.slice(2, -1))) return x.slice(2, -1);
  // De Morgan, when every part is a comparison that flips: !(a || b) = !a && !b, !(a && b) = !a || !b
  for (const [op, join] of [['||', and], ['&&', or]] as const) {
    const parts = splitTop(x, op);
    if (parts.length > 1) {
      const flipped = parts.map(flipCompare);
      if (flipped.every(Boolean)) return join(...(flipped as string[]));
    }
  }
  const one = flipCompare(x);
  if (one) return one;
  return `!${par(x)}`;
}
/** "a OP b" with its one comparison at the top level flipped ("a < b + 2" -> "a >= b + 2"), or null. */
function flipCompare(x: string): string | null {
  let s = x.trim();
  while (/^\(.*\)$/.test(s) && balanced(s.slice(1, -1))) s = s.slice(1, -1).trim();
  if (/&&|\|\||^!/.test(s.replace(/"[^"]*"/g, '""'))) return null;
  const found: [number, string][] = [];
  let d = 0, q = false;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (ch === '"') { q = !q; continue; }
    if (q) continue;
    if (ch === '(') d++;
    else if (ch === ')') d--;
    else if (d === 0) {
      const two = s.slice(i, i + 2);
      if (['==', '!=', '<=', '>='].includes(two)) { found.push([i, two]); i++; }
      else if (ch === '<' || ch === '>') found.push([i, ch]);
    }
  }
  if (found.length !== 1) return null;
  const [i, op] = found[0];
  const a = s.slice(0, i).trim(), b = s.slice(i + op.length).trim();
  if (b === 'true' && (op === '==' || op === '!=')) return `${a} == ${op === '==' ? 'false' : 'true'}`;
  if (b === 'false' && (op === '==' || op === '!=')) return `${a} == ${op === '==' ? 'true' : 'false'}`;
  return `${a} ${FLIP[op]} ${b}`;
}

/** A value as a literal of a kit expression. */
export function lit(v: any): string {
  if (v instanceof Number) v = v.valueOf();
  if (typeof v === 'boolean') return v ? 'true' : 'false';
  if (typeof v === 'number') return String(v);
  if (typeof v === 'string') return JSON.stringify(v);
  if (v == null) return '""';
  if (v instanceof EnumVal) return JSON.stringify(v.name);
  throw new Error(`no literal for ${v?.constructor?.name}`);
}

/** A choice: the first case whose rule holds, else the other value. Flattened, with impossible cases dropped. */
export function choice(cases: { when: string; v: any }[], other: any): any {
  const out: { when: string; v: any }[] = [];
  const push = (when: string, v: any) => {
    if (when === 'false') return false;
    if (v instanceof Sym && v.k === 'c') {
      for (const c of v.cases) push(and(when, c.when), c.v);
      return push(when, v.other);
    }
    out.push({ when, v });
    return when === 'true';
  };
  let closed = false;
  for (const c of cases) if (push(c.when, c.v)) { closed = true; break; }
  let rest = other;
  if (closed) { rest = out.pop()!.v; }
  else if (rest instanceof Sym && rest.k === 'c') {
    for (const c of rest.cases) if (push(c.when, c.v)) { closed = true; break; }
    rest = closed ? out.pop()!.v : rest.other;
  }
  // cases the ones before cover can never be taken (3.1's "port != null ? … {port} …" left a case for a port that is
  // neither, which printed "The Last Ferry Out of "); when the cases cover everything, the last one is the rest
  if (out.length > 1 || (out.length === 1 && !closed)) {
    const kept: { when: string; v: any }[] = [];
    for (const c of out) if (reachable(c.when, kept.map(k => k.when))) kept.push(c);
    if (kept.length && !reachable('true', kept.map(k => k.when))) rest = kept.pop()!.v;
    out.splice(0, out.length, ...kept);
  }
  // cases that give the other value anyway are dropped from the end
  while (out.length && same(out.at(-1)!.v, rest)) out.pop();
  if (!out.length) return rest;
  return Object.assign(new Sym('c'), { cases: out, other: rest });
}
/** The rows of a chain (the first whose rule holds) that can be taken: a row the ones before cover is left out. */
export function liveRows<T extends { rule: string }>(rows: T[]): T[] {
  const kept: T[] = [];
  for (const r of rows) {
    const rule = r.rule.trim();
    if (reachable(rule === '' ? 'true' : rule, kept.map(k => k.rule.trim() === '' ? 'true' : k.rule))) kept.push(r);
    if (rule === '' || rule === 'true') break;
  }
  return kept;
}
/** Whether a case can be the one taken: its rule can hold while none of the rules before it does. */
const reachCache = new Map<string, boolean>();
export function reachable(when: string, before: string[]): boolean {
  if (when === 'true' && !before.length) return true;
  const key = [when, ...before].join('\u0000');
  let r = reachCache.get(key);
  if (r === undefined) {
    r = canHold([when, ...before.map(not)], 5000);
    if (reachCache.size > 200000) reachCache.clear();
    reachCache.set(key, r);
  }
  return r;
}
function same(a: any, b: any): boolean {
  if (a === b) return true;
  if (a instanceof Number) a = a.valueOf();
  if (b instanceof Number) b = b.valueOf();
  if (a instanceof Sym && b instanceof Sym && a.k === 'c' && b.k === 'c')
    return a.cases.length === b.cases.length && a.cases.every((c, i) => c.when === b.cases[i].when && same(c.v, b.cases[i].v)) && same(a.other, b.other);
  if (a instanceof Sym || b instanceof Sym) return a instanceof Sym && b instanceof Sym && a.k === b.k && a.e === b.e && a.k !== 'c' && a.k !== 'list' && a.k !== 'count';
  return a === b;
}

/** A value that is true or false as a rule. */
export function asRule(v: any): string {
  if (v instanceof Number) v = v.valueOf();
  // nothing, as a case of a choice 3.1 tests for null first ("x.Next != null && x.Next.Contains(…)"): never yes
  if (v == null) return 'false';
  if (typeof v === 'boolean') return v ? 'true' : 'false';
  if (v instanceof Sym) {
    if (v.k === 'b') return v.e;
    if (v.k === 'c') {
      let acc = asRule(v.other);
      for (const c of [...v.cases].reverse()) {
        const r = asRule(c.v);
        acc = r === 'true' ? or(c.when, acc) : r === 'false' ? and(not(c.when), acc) : or(and(c.when, r), and(not(c.when), acc));
      }
      return acc;
    }
  }
  throw new Error(`not a yes/no value`);
}

/** The cases of a value as an if-chain reads them: the first whose rule holds (the last with "true"). */
export function chainOf(v: any): { when: string; v: any }[] {
  if (v instanceof Sym && v.k === 'c') return [...v.cases.map(c => ({ when: c.when, v: c.v })), { when: 'true', v: v.other }];
  return [{ when: 'true', v }];
}

/** The cases of a value, each with a rule of its own that excludes the ones before: [{ when, v }], the last for the rest. */
export function casesOf(v: any): { when: string; v: any }[] {
  if (v instanceof Sym && v.k === 'c') {
    const out: { when: string; v: any }[] = [];
    let prior: string[] = [];
    for (const c of v.cases) { out.push({ when: and(...prior.map(not), c.when), v: c.v }); prior.push(c.when); }
    out.push({ when: and(...prior.map(not)), v: v.other });
    return out;
  }
  return [{ when: 'true', v }];
}

// ---------------------------------------------------------------- scopes
interface Scope { vars: Map<string, { v: any }>; parent: Scope | null; cls: ClassInfo | null; ienv: Env | null; self: any }
const child = (p: Scope, o: Partial<Scope> = {}): Scope => ({ vars: new Map(), parent: p, cls: o.cls ?? p.cls, ienv: o.ienv !== undefined ? o.ienv : p.ienv, self: o.self !== undefined ? o.self : p.self });
function find(sc: Scope | null, n: string): { v: any } | undefined { for (let s = sc; s; s = s.parent) { const x = s.vars.get(n); if (x) return x; } return undefined; }

type Flow = 'fall' | 'ret' | 'cont' | 'brk';
interface Out { lines: string[]; ret?: any }

export interface Hooks {
  /** Values read from the game, by full name ("WarFlow.AtWar"): replace the mod's own computation. */
  leaves?: Record<string, (sc: unknown) => any>;
  /** Calls with a translation, by full name: their value (in a rule or a value) or their changes (as a statement). */
  calls?: Record<string, (args: any[], t: Tr) => any>;
  /** Assignments to the game's state, by full name ("ZilleCampaign.Strength"): the memory item they write ("": dropped). */
  setters?: Record<string, string>;
  /** Names of every memory item written out, rewritten (3.1 names to the port's). */
  rewrite?: (s: string) => string;
  /** Static fields and settable properties that hold the same data in every game (tables filled at registration). Any
   *  other field that isn't "const" or "readonly" holds state of the game and can't be read here. */
  data?: Set<string>;
  /** A list read from the game, in words ("Isor and Nanta"): the memory item a text shows it from. */
  listText?: (items: { when: string; v: string }[]) => string;
  /** The mod's sources by file name, to tell "readonly" fields from state. */
  sources?: Record<string, string>;
}

/** Changes for a C# effect, values and rules for C# functions. */
export class Tr {
  it: Interp;
  h: Hooks;
  where = '';
  constructor(it: Interp, hooks: Hooks) { this.it = it; this.h = hooks; }
  /** Texts may show a memory item's value: "{Set.Name}", which the game fills in when it shows the text (news, reports). */
  placeholders = false;
  /** Texts joined from pieces that change with the game are kept as pieces (Cat), for a text made of parts. */
  segments = false;
  /** A value read from the game, as a text shows it: a text or number kept in a memory item; null when it can't be shown. */
  shown(x: any): string | null {
    if (this.placeholders && x instanceof Sym && x.k === 'list' && this.h.listText && x.items.every(i => typeof i.v === 'string')) return `{${this.h.listText(x.items)}}`;
    return this.placeholders && x instanceof Sym && (x.k === 's' || x.k === 'n') && /^[A-Za-z_]\w*\.[\w.]+$/.test(x.e) ? `{${this.rw(x.e)}}` : null;
  }
  rw = (s: string) => this.h.rewrite ? this.h.rewrite(s) : s;
  fail(what: string): never { throw new NoTr(what, this.where); }
  /** A value as text, or a failure the report can show (a class, a function) instead of a crash. */
  str(v: any): string { try { return this.it.str(v); } catch (err) { this.fail(`${(err as Error).message} in a text${v instanceof ClassRef ? ` (${v.name})` : ''}`); } }
  at(m: { file: string }, pos: number) { this.where = `${m.file}:${this.it.lineOf.get(m.file)?.(pos) ?? 0}`; }

  // ---------------------------------------------------------------- entry points
  /** The value of a function (Func<int>, Func<bool>, a getter) called with these arguments. */
  value(fn: any, args: any[] = []): any { return this.callValue(fn, args); }
  /** The rule of a Func<bool>. */
  rule(fn: any, args: any[] = []): string { const v = this.value(fn, args); try { return this.rw(asRule(v)); } catch { this.fail(`a value that isn't yes or no`); } }
  /** The changes of an Action (or a void method). */
  changes(fn: any, args: any[] = []): string { const o: Out = { lines: [] }; this.callEffect(fn, args, o); return tidy(o.lines).map(this.rw).join('\n'); }
  /** A static member of the mod, as a value. */
  member(cls: string, name: string): any { return this.staticMember(this.cls(cls), name); }
  /** A method of an object (made by the caller, its fields values read from the game), as a function value. */
  bound(obj: Instance, name: string): MethodRef { const ms = obj.cls.members.get(name); if (!ms) this.fail(`${obj.cls.name}.${name}`); return new MethodRef(obj.cls, ms, obj); }
  /** The method of the mod, as a function value. */
  method(cls: string, name: string): MethodRef { const c = this.cls(cls); const ms = c.members.get(name); if (!ms) this.fail(`${cls}.${name}`); return new MethodRef(c, ms, null); }
  cls(name: string): ClassInfo { const c = this.it.classes.get(name); if (!c) this.fail(`class ${name}`); return c; }

  // ---------------------------------------------------------------- calling
  private bind(fn: any, args: any[]): { sc: Scope; body: Expr | Stmt[]; m?: Member } {
    if (fn instanceof Lam) {
      const sc = child(fn.sc);
      fn.params.forEach((p, i) => sc.vars.set(p, { v: args[i] }));
      return { sc, body: fn.body };
    }
    if (fn instanceof Closure) {
      const sc: Scope = { vars: new Map(), parent: null, cls: fn.cls, ienv: fn.env, self: fn.self };
      fn.params.forEach((p, i) => sc.vars.set(p, { v: i === fn.rest ? args.slice(i) : args[i] }));
      return { sc, body: fn.body };
    }
    let mr: MethodRef | null = fn instanceof MethodRef ? fn : null;
    if (fn instanceof Native) {
      const i = fn.name.lastIndexOf('.');
      const c = this.it.classes.get(fn.name.slice(0, i));
      const ms = c?.members.get(fn.name.slice(i + 1));
      if (!c || !ms) this.fail(`a call of ${fn.name}`);
      mr = new MethodRef(c, ms, null);
    }
    if (!mr) this.fail(`a call of a ${fn?.constructor?.name ?? typeof fn}`);
    const m = mr.ms.find(x => x.kind === 'method' && x.body && this.it.fits(x.params ?? [], args.length, {})) ?? mr.ms.find(x => x.kind === 'method' && x.body);
    if (!m) this.fail(`${mr.c.name}.${mr.ms[0].name} (no body)`);
    const sc: Scope = { vars: new Map(), parent: null, cls: mr.c, ienv: null, self: mr.self };
    (m.params ?? []).forEach((p, i) => {
      const v = p.params ? args.slice(i) : i < args.length ? args[i] : p.def ? this.ev(p.def, sc) : null;
      sc.vars.set(p.name, { v });
    });
    return { sc, body: m.body!, m };
  }
  callValue(fn: any, args: any[]): any {
    if (fn instanceof BoundFn) return fn.f(args);
    const frames = this.frames;
    this.frames = [];
    try { return this.callValue0(fn, args); } finally { this.frames = frames; }
  }
  private callValue0(fn: any, args: any[]): any {
    // a function that differs with the game (x.Info.Towns.Contains, Info read from memory): each case's
    if (fn instanceof Sym && fn.k === 'c') return lift([fn], ([f]) => this.callValue(f, args));
    // a method of a value of the mod's (a list's Contains), given values of the mod's
    if (fn instanceof Native && !this.it.classes.has(fn.name.slice(0, Math.max(0, fn.name.lastIndexOf('.'))))) {
      if (args.some(x => x instanceof Sym)) return lift(args, xs => xs.some(x => x instanceof Sym) ? this.fail(`${fn.name} of a value read from the game`) : fn.fn(xs, {}));
      return fn.fn(args, {});
    }
    // a list or an object that differs with the game (a list added to under a rule): the function runs for each case
    const i = args.findIndex(x => x instanceof Sym && x.k === 'c' && [...x.cases.map(c => c.v), x.other].some(v => Array.isArray(v) || v instanceof Instance));
    if (i >= 0) return lift([args[i]], ([x]) => this.callValue(fn, args.map((y, j) => j === i ? x : y)));
    // a count of a short list read from the game, given to a function of the mod: its value for each number it can be
    const n = args.findIndex(x => x instanceof Sym && x.k === 'count' && x.items.length <= 6);
    if (n >= 0 && !(fn instanceof Lam)) {
      const ws = (args[n] as Sym).items.map(it => it.when);
      const cases = Array.from({ length: ws.length + 1 }, (_, k) => ({ when: countRule(ws, '==', k), v: k })).filter(c => c.when !== 'false');
      return lift([choice(cases.slice(0, -1), cases.at(-1)!.v)], ([k]) => this.callValue(fn, args.map((y, j) => j === n ? k : y)));
    }
    const { sc, body, m } = this.bind(fn, args);
    const saved = this.where;
    if (m) this.at(m, m.pos);
    try {
      if (!Array.isArray(body)) return this.ev(body as Expr, sc);
      this.tops.add(body as Stmt[]);
      const o: Out = { lines: [] };
      const f = this.seq(body as Stmt[], 0, sc, o);
      if (o.lines.length) this.fail('a value computed with changes');
      if (f !== 'ret') this.fail('a function that may return nothing');
      return o.ret;
    } finally { this.where = saved; }
  }
  callEffect(fn: any, args: any[], o: Out) {
    const frames = this.frames;
    this.frames = [];
    try { this.callEffect0(fn, args, o); } finally { this.frames = frames; }
  }
  private callEffect0(fn: any, args: any[], o: Out) {
    const { sc, body, m } = this.bind(fn, args);
    const saved = this.where;
    if (m) this.at(m, m.pos);
    try {
      if (!Array.isArray(body)) { this.stmtExpr(body as Expr, sc, o); return; }
      this.tops.add(body as Stmt[]);
      this.seq(body as Stmt[], 0, sc, o);
    } finally { this.where = saved; }
  }

  // ---------------------------------------------------------------- statements
  /** The statement lists the one running is nested in, up to its method's body: each with where it goes on after the
   *  statement it is in (a loop's body is a barrier: what follows it runs once per item). */
  private frames: { stmts: Stmt[]; i: number; barrier?: boolean }[] = [];
  /** The rest of a method from stmts[i]: the rest of this list, then of each list it is nested in, out to the method's
   *  body (a branch that falls through, beside one that returns, deep in the method). */
  private runRest(stmts: Stmt[], i: number, sc: Scope, o: Out): Flow {
    let f = this.seq(stmts, i, sc, o);
    for (let j = this.frames.length - 1; f === 'fall' && j >= 0; j--) {
      const fr = this.frames[j], saved = this.frames;
      this.frames = saved.slice(0, j);
      try { f = this.seq(fr.stmts, fr.i, sc, o); } finally { this.frames = saved; }
    }
    return f;
  }
  /** Runs stmts[i..] and says how it ended. A symbolic "if" whose branch ends (return, continue) takes the rest as its "else". */
  private seq(stmts: Stmt[], i: number, sc: Scope, o: Out): Flow {
    for (; i < stmts.length; i++) {
      let s = stmts[i];
      if (s.t === 'switch') s = this.switchAsIf(s);
      const m = this.cur(sc);
      if (m) this.where = `${m.file}:${this.it.lineOf.get(m.file)?.(s.pos) ?? 0}`;
      // the last statement of a list at the end of its method (or loop body): a return in its blocks ends nothing after it
      const tail = (this.tops.has(stmts) || this.tails.has(stmts)) && i === stmts.length - 1;
      if (s.t === 'foreach') s = this.unrolled(s, sc) ?? s;
      if (s.t === 'block' && tail) this.tails.add(s.body);
      if (s.t === 'if') {
        const la = [s.a], lb = s.b ? [s.b] : null;
        if (tail) { this.tails.add(la); if (lb) this.tails.add(lb); }
        const c = this.ev(s.c, sc);
        const cr = this.ruleOf(c);
        if (cr === 'true' || cr === 'false') {
          const f = cr === 'true' ? this.seq(la, 0, sc, o) : lb ? this.seq(lb, 0, sc, o) : 'fall';
          if (f !== 'fall') { if (f === 'ret' || f === 'cont' || f === 'brk') return f; }
          continue;
        }
        // both ways, each on a copy of the scope (and of the values computed so far); the rest of the list follows each
        // branch that falls through
        const scA = fork(sc), scB = fork(sc);
        const st0 = this.state, stA = st0 && new Map(st0), stB = st0 && new Map(st0);
        const inA = <T>(f: () => T) => this.within(cr, stA, f), inB = <T>(f: () => T) => this.within(not(cr), stB, f);
        const oa: Out = { lines: [] }, ob: Out = { lines: [] };
        this.frames.push({ stmts, i: i + 1 });
        let fa: Flow, fb: Flow;
        try {
          fa = inA(() => this.seq(la, 0, scA, oa));
          fb = lb ? inB(() => this.seq(lb, 0, scB, ob)) : 'fall';
        } finally { this.frames.pop(); }
        if (fa === 'fall' && fb === 'fall') {
          emitIf(o, cr, oa.lines, ob.lines);
          merge(sc, cr, scA, scB);
          if (st0) mergeState(st0, cr, stA!, stB!);
          continue;
        }
        // one or both branches end: the rest runs in the ones that fall through. Only at the top of a method body (a
        // return) or of a loop's body (a continue): deeper, the rest of the enclosing lists would be lost.
        if (fa !== fb && !this.tops.has(stmts) && !this.tails.has(stmts)) {
          // a return deep in the method: the branch that falls through runs the rest of the method (out to its body)
          if (fa !== 'ret' && fb !== 'ret' || this.frames.some(f => f.barrier) || (fa !== 'fall' && fa !== 'ret') || (fb !== 'fall' && fb !== 'ret')) this.fail('a return or continue inside a nested block');
          const ra = fa === 'fall' ? inA(() => this.runRest(stmts, i + 1, scA, oa)) : fa;
          const rb = fb === 'fall' ? inB(() => this.runRest(stmts, i + 1, scB, ob)) : fb;
          emitIf(o, cr, oa.lines, ob.lines);
          if (st0) mergeState(st0, cr, stA!, stB!);
          if (ra !== 'ret' && ra !== 'fall' || rb !== 'ret' && rb !== 'fall') this.fail('branches that end differently');
          if (oa.ret !== undefined || ob.ret !== undefined) o.ret = choice([{ when: cr, v: oa.ret }], ob.ret);
          return 'ret';
        }
        const ra = fa === 'fall' ? inA(() => this.seq(stmts, i + 1, scA, oa)) : fa;
        const rb = fb === 'fall' ? inB(() => this.seq(stmts, i + 1, scB, ob)) : fb;
        emitIf(o, cr, oa.lines, ob.lines);
        if (st0) mergeState(st0, cr, stA!, stB!);
        if (ra === 'ret' || rb === 'ret') {
          if (oa.ret === undefined && ob.ret === undefined && ra !== rb && (ra === 'ret' ? rb : ra) === 'fall') return 'ret';   // a void method
          o.ret = choice([{ when: cr, v: oa.ret }], ob.ret);
          return 'ret';
        }
        return ra === rb ? ra : ra === 'fall' || rb === 'fall' ? 'fall' : this.fail('branches that end differently');
      }
      // a nested list goes on with the rest of this one; a loop's body can't (it runs again)
      const nests = s.t === 'block' || s.t === 'try', loops = s.t === 'foreach' || s.t === 'for' || s.t === 'while';
      if (nests || loops) this.frames.push({ stmts, i: i + 1, barrier: loops });
      let f: Flow;
      try { f = this.stmt(s, sc, o); } finally { if (nests || loops) this.frames.pop(); }
      if (f !== 'fall') return f;
    }
    return 'fall';
  }
  /**
   * A loop over a list of the mod (its items known) whose body returns: the body once per item, one after the other, as
   * nested blocks, so a return in one item's body ends the method only on its own branch and the other branch goes on
   * with the next item and, after the last, with what follows the loop. ("foreach (t in towns) if (!occupied(t)) return
   * t; return "Mave Nortus";" was cut after the first town: the other branch returned nothing.) Loops with a break or a
   * continue run as before.
   */
  private unrolled(s: Extract<Stmt, { t: 'foreach' }>, sc: Scope): Stmt | null {
    const body = s.body.t === 'block' ? s.body.body : [s.body];
    let returns = false, jumps = false;
    const walk = (x: Stmt | null, inSwitch: boolean) => {
      if (!x || jumps) return;
      switch (x.t) {
        case 'return': returns = true; return;
        case 'continue': jumps = true; return;
        case 'break': if (!inSwitch) jumps = true; return;
        case 'block': x.body.forEach(y => walk(y, inSwitch)); return;
        case 'try': x.body.forEach(y => walk(y, inSwitch)); x.fin?.forEach(y => walk(y, inSwitch)); return;
        case 'if': walk(x.a, inSwitch); walk(x.b, inSwitch); return;
        case 'switch': x.cases.forEach(c => c.body.forEach(y => walk(y, true))); return;
        case 'foreach': case 'for': case 'while': { const r = returns; walk(x.body, true); if (!r && returns) returns = true; return; }
        default: return;
      }
    };
    body.forEach(x => walk(x, false));
    if (!returns || jumps) return null;
    let list: any;
    try { list = this.ev(s.e, sc); } catch { return null; }
    if (list instanceof Sym) return null;
    const items = [...this.it.iter(list)];
    return { t: 'block', pos: s.pos, body: items.map(x => {
      const bind: Stmt[] = Array.isArray(s.name)
        ? s.name.map((n, i) => ({ t: 'var', decls: [{ name: n, v: { t: 'lit', v: (x instanceof Tuple ? x.items : x)[i] } as any }], pos: s.pos }) as Stmt)
        : [{ t: 'var', decls: [{ name: s.name as string, v: { t: 'lit', v: x } as any }], pos: s.pos }];
      return { t: 'block', body: [...bind, ...body], pos: s.pos } as Stmt;
    }) };
  }
  /** A switch statement as the "if … else if …" it means (each case ends in a break, a return or a continue). */
  private switched = new WeakMap<object, Stmt>();
  private switchAsIf(s: Extract<Stmt, { t: 'switch' }>): Stmt {
    const done = this.switched.get(s);
    if (done) return done;
    let out: Stmt | null = null;
    const dflt = s.cases.find(c => c.pats.includes('default'));
    const body = (b: Stmt[]): Stmt => {
      const xs = b.at(-1)?.t === 'break' ? b.slice(0, -1) : b;
      if (xs.some(x => x.t === 'break')) this.fail('a break in the middle of a switch case');
      return { t: 'block', body: xs, pos: s.pos };
    };
    if (dflt) out = body(dflt.body);
    for (const c of [...s.cases].reverse()) {
      if (c === dflt) continue;
      const conds = c.pats.map((p, i) => {
        const is = { t: 'is', a: s.e, pat: p } as Expr, g = c.guards?.[i];
        return g ? { t: 'bin', op: '&&', a: is, b: g } as Expr : is;
      });
      const cond = conds.reduce((a, b) => ({ t: 'bin', op: '||', a, b }) as Expr);
      out = { t: 'if', c: cond, a: body(c.body), b: out, pos: s.pos };
    }
    const r = out ?? { t: 'nop', pos: s.pos } as Stmt;
    this.switched.set(s, r);
    return r;
  }
  /** The rules of the "if"s the statement being translated is in (a call hook reads them: a routine made there). */
  path: string[] = [];
  /** Values computed so far, by memory item, while a function that computes them is translated ("compute mode"). */
  state: Map<string, any> | null = null;
  /** Statement lists at the top of a method body or a loop body. */
  tops = new Set<Stmt[]>();
  /** Statement lists nothing follows up to the top of their method or loop body (a return in them ends only them). */
  tails = new WeakSet<Stmt[]>();
  within<T>(cond: string, st: Map<string, any> | null, f: () => T): T {
    const saved = this.state;
    this.path.push(cond); this.state = st;
    try { return f(); } finally { this.path.pop(); this.state = saved; }
  }
  /** The rule of the "if"s around the current statement. */
  pathRule(): string { return and(...this.path); }
  private cur(sc: Scope): { file: string } | null { const f = this.where.split(':')[0]; return f ? { file: f } : (sc.cls ? { file: sc.cls.decl.file } : null); }

  private stmt(s: Stmt, sc: Scope, o: Out): Flow {
    switch (s.t) {
      case 'nop': return 'fall';
      case 'block': { const inner = child(sc); const f = this.seq(s.body, 0, inner, o); for (const [k, v] of inner.vars) if (find(sc, k)) find(sc, k)!.v = v.v; return f; }
      case 'expr': this.stmtExpr(s.e, sc, o); return 'fall';
      case 'var':
        for (const d of s.decls) {
          const v = d.v ? this.ev(d.v, sc) : null;
          if (Array.isArray(d.name)) {
            const items = v instanceof Tuple ? v.items : Array.isArray(v) ? v : this.fail('a deconstruction of a value from the game');
            d.name.forEach((n, i) => sc.vars.set(n, { v: items[i] }));
          } else sc.vars.set(d.name, { v });
        }
        return 'fall';
      case 'return': o.ret = s.e ? this.ev(s.e, sc) : undefined; return 'ret';
      case 'continue': return 'cont';
      case 'break': return 'brk';
      case 'try': return this.seq(s.body, 0, child(sc), o);
      case 'foreach': {
        const list = this.ev(s.e, sc);
        // a list read from the game: the body once for each item, under the rule the item is in the list by
        if (list instanceof Sym && list.k === 'list' && !Array.isArray(s.name)) {
          const body = s.body.t === 'block' ? s.body.body : [s.body];
          this.tops.add(body);
          for (const x of list.items) {
            const inner = child(sc);
            inner.vars.set(s.name, { v: x.v });
            // a loop body of its own (a "continue" in it ends this item), under the item's rule
            const one: Stmt[] = [{ t: 'if', c: { t: 'lit', v: x.when === 'true' ? true : B(x.when) } as any, a: { t: 'block', body, pos: s.pos }, b: null, pos: s.pos }];
            this.tops.add(one);
            const f = this.seq(one, 0, inner, o);
            if (f === 'ret') return 'ret';
            if (f === 'brk') this.fail('a break in a loop over a list read from the game');
          }
          return 'fall';
        }
        if (list instanceof Sym) this.fail('a loop over a list read from the game');
        const items = this.it.iter(list);
        const body = s.body.t === 'block' ? s.body.body : [s.body];
        this.tops.add(body);
        for (const x of items) {
          const inner = child(sc);
          if (Array.isArray(s.name)) { const xs = x instanceof Tuple ? x.items : x; s.name.forEach((n, i) => inner.vars.set(n, { v: xs[i] })); }
          else inner.vars.set(s.name, { v: x });
          const f = this.seq(body, 0, inner, o);
          if (f === 'brk') break;
          if (f === 'ret') return 'ret';
        }
        return 'fall';
      }
      case 'if': return this.seq([s], 0, sc, o);
      default: this.fail(`a ${s.t} statement`);
    }
  }

  private stmtExpr(e: Expr, sc: Scope, o: Out) {
    if (e.t === 'assign') { this.assign(e, sc, o); return; }
    if (e.t === 'post' || (e.t === 'un' && (e.op === '++' || e.op === '--'))) {
      const a = (e as any).a as Expr;
      this.assign({ t: 'assign', op: e.op === '++' ? '+=' : '-=', target: a, v: { t: 'lit', v: 1 } }, sc, o);
      return;
    }
    if (e.t === 'call') { this.call(e, sc, o); return; }
    if (e.t === 'lambda') return;
    this.fail(`a statement of kind ${e.t}`);
  }

  private assign(e: Extract<Expr, { t: 'assign' }>, sc: Scope, o: Out) {
    const t = e.target;
    if (t.t === 'id' && find(sc, t.name)) {
      const cell = find(sc, t.name)!;
      const v = this.ev(e.v, sc);
      cell.v = e.op === '=' ? v : this.bin(e.op.slice(0, -1), cell.v, v);
      return;
    }
    const full = this.fullName(t, sc);
    const target = full ? this.h.setters?.[full] : undefined;
    if (target === '') return;   // bookkeeping of the 3.1 mod (a log flag): nothing in the game
    if (!target) this.fail(`an assignment to ${full ?? 'a value of the game'}`);
    const v = this.ev(e.v, sc);
    const now = e.op === '=' ? v : this.bin(e.op.slice(0, -1), N(target), v);
    this.set(o, target, now);
    this.poison(sc, [target]);
  }

  /** Locals that hold a value read from a memory item just changed: C# kept the old value, the changes would read the
   *  new one, so using them afterwards stops the translation. */
  private poison(sc: Scope, names: string[]) {
    if (!names.length || this.state) return;
    for (let s: Scope | null = sc; s; s = s.parent)
      for (const cell of s.vars.values()) {
        const n = names.find(x => mentions(cell.v, x));
        if (n) cell.v = new Stale(n);
      }
  }

  /** "X = v;" for a value that may be a choice. */
  set(o: Out, name: string, v: any) {
    for (const line of setLines(name, v)) o.lines.push(line);
  }

  // ---------------------------------------------------------------- calls
  private fullName(e: Expr, sc: Scope): string | null {
    if (e.t === 'id') {
      if (find(sc, e.name) || sc.ienv?.get(e.name)) return null;
      const c = this.ownerOf(sc.cls, e.name);
      return c ? `${c.name}.${e.name}` : e.name;
    }
    if (e.t === 'mem') {
      const o = e.o.t === 'id' || e.o.t === 'mem' ? this.fullName(e.o, sc) : null;
      if (!o) return null;
      // a class's member, by its class's own name
      return `${o}.${e.name}`;
    }
    return null;
  }
  /** The class (this one, its outer classes, its "using static" ones) that has a member of this name. */
  private ownerOf(c: ClassInfo | null, name: string): ClassInfo | null {
    for (let x = c; x; x = x.outer ? this.it.classes.get(x.outer) ?? null : null) {
      if (x.members.has(name)) return x;
      for (const u of x.usingStatic) { const uc = this.it.classes.get(u.split('.').at(-1)!); if (uc?.members.has(name)) return uc; }
    }
    return null;
  }

  private call(e: Extract<Expr, { t: 'call' }>, sc: Scope, o: Out | null): any {
    const full = this.fullName(e.f, sc);
    const hook = full ? this.h.calls?.[full] ?? this.h.calls?.[full.split('.').slice(-2).join('.')] : undefined;
    const args = () => e.args.map(a => { if (a.ref) this.fail('an out argument'); return this.ev(a.v, sc); });
    if (hook) {
      const r = hook(args(), this);
      const lines = o ? (typeof r === 'string' ? (r ? r.split('\n') : []) : Array.isArray(r) ? r : []) : [];
      if (o) { o.lines.push(...lines); this.poison(sc, written(lines)); return undefined; }
      return r;
    }
    if (full && /^(Core\.)?Log\.|^LuaLint\.|^MelonLogger\./.test(full)) return undefined;
    if (full === 'Array.IndexOf' && e.args.length === 2) {
      const [list, x] = args();
      if (!Array.isArray(list) || typeof x !== 'string' || list.some(v => typeof v !== 'string')) this.fail('a place in a list of the game');
      return list.indexOf(x);
    }
    // "book.TryGetValue(key, out T x)" of a table the mod wrote, with a key known here: x is the entry
    if (e.f.t === 'mem' && e.f.name === 'TryGetValue' && e.args.length === 2 && e.args[1].ref === 'out' && e.args[1].v.t === 'decl') {
      const book = this.ev(e.f.o, sc), key = this.ev(e.args[0].v, sc);
      if (!(book instanceof Map) || typeof key !== 'string') this.fail('a table read by a key of the game');
      sc.vars.set(e.args[1].v.name, { v: book.get(key) ?? null });
      return book.has(key);
    }
    // the function: a local (a lambda passed in), a member of the mod, or a method of a value (a list, a text)
    let fn: any;
    if (e.f.t === 'id' && (find(sc, e.f.name) || sc.ienv?.get(e.f.name))) fn = (find(sc, e.f.name) ?? sc.ienv!.get(e.f.name))!.v;
    else if (e.f.t === 'id') {
      const c = this.ownerOf(sc.cls, e.f.name);
      if (!c) this.fail(`a call of ${e.f.name}`);
      fn = new MethodRef(c, c.members.get(e.f.name)!, sc.self);
    } else if (e.f.t === 'mem') {
      // a local list added to: the local holds a new list (so the two sides of an "if" keep their own)
      if (e.f.o.t === 'id' && /^(Add|AddRange)$/.test(e.f.name) && find(sc, e.f.o.name)) {
        const cell = find(sc, e.f.o.name)!;
        const isList = (v: any): boolean => Array.isArray(v) || (v instanceof Sym && v.k === 'c' && [...v.cases.map(c => c.v), v.other].every(isList));
        if (isList(cell.v)) {
          const [x] = args();
          if (e.f.name === 'AddRange' && !Array.isArray(x)) this.fail('AddRange of a list read from the game');
          cell.v = lift([cell.v], ([l]) => e.f.t === 'mem' && e.f.name === 'Add' ? [...l, x] : [...l, ...x]);
          return undefined;
        }
      }
      const recv = this.ev(e.f.o, sc);
      if (recv instanceof ClassRef) {
        const c = this.it.classes.get(recv.name);
        if (!c && BUILTIN_TYPES.test(recv.name)) {
          // string.Join, Math.Clamp: computed when nothing in them is read from the game
          const a = args();
          // string.Join of a list that differs with the game (items added under a rule): joined for each case
          if (/^(string|String)$/.test(recv.name) && e.f.name === 'Join' && a.length === 2 && a[1] instanceof Sym && a[1].k === 'c')
            return lift([a[1]], ([l]) => this.callValue(new BoundFn(xs => this.call({ ...e, args: [{ v: { t: 'lit', v: xs[0] } as any }, { v: { t: 'lit', v: xs[1] } as any }] } as any, sc, null)), [a[0], l]));
          // string.Join over the phases fought: a text told for each phase
          if (/^(string|String)$/.test(recv.name) && e.f.name === 'Join' && a.length === 2 && typeof a[0] === 'string' && a[1] instanceof Sym && a[1].each)
            return new Each(a[1].each.op, 'all', a[1].each.v, a[0]);
          // string.Join of optional sentences (a list read from the game, or choices): the pieces of a text
          if (/^(string|String)$/.test(recv.name) && e.f.name === 'Join' && a[0] === ' ' && this.segments) {
            const xs = (a.length === 2 && (Array.isArray(a[1]) || a[1] instanceof Sym) ? (Array.isArray(a[1]) ? a[1] : [a[1]]) : a.slice(1)).flat();
            if (xs.some(x => hasPieces(x) || (x instanceof Sym && x.k === 'list')))
              // the separator stays a piece of its own, so sentences that meet at it are never joined into one
              return new Cat(xs.flatMap(x => x instanceof Sym && x.k === 'list' ? x.items.map(i => choice([{ when: i.when, v: i.v }], '')) : [x]).flatMap((x, i) => i ? [' ', x] : [x]));
          }
          // string.Join of texts some of which are shown from memory items (see "shown")
          if (/^(string|String)$/.test(recv.name) && e.f.name === 'Join' && typeof a[0] === 'string' && this.placeholders) {
            const xs = (a.length === 2 && Array.isArray(a[1]) ? a[1] : a.slice(1)).flat();
            return lift(xs, ys => {
              if (ys.some(y => y instanceof Sym && !this.shown(y))) this.fail('text built from a value read from the game');
              return ys.map(y => y instanceof Sym ? this.shown(y)! : typeof y === 'string' ? y : this.str(y)).join(a[0]);
            });
          }
          if (a.some(x => x instanceof Sym)) this.fail(`${recv.name}.${e.f.name} of a value read from the game`);
          try { const nf = this.it.member(new TypeRef(recv.name), e.f.name); return nf instanceof Native ? nf.fn(a, {}) : this.fail(`${recv.name}.${e.f.name}`); }
          catch (err) { if (err instanceof NoTr) throw err; this.fail(`${recv.name}.${e.f.name} (${(err as Error).message})`); }
        }
        const ms = c?.members.get(e.f.name);
        if (!c || !ms) this.fail(`${recv.name}.${e.f.name}`);
        fn = new MethodRef(c, ms, null);
      } else return this.builtin(recv, e.f.name, args(), e);
    } else fn = this.ev(e.f, sc);
    const a = args();
    if (o) { this.callEffect(fn, a, o); return undefined; }
    return this.callValue(fn, a);
  }

  /** A method of a value: a list or a text of the mod (computed), or a list read from the game (Where, Count). */
  private builtin(recv: any, name: string, a: any[], e: Expr): any {
    // a method of each case of a choice, of an object of the mod (run here, on its values)
    if (recv instanceof Sym && recv.k === 'c') return lift([recv], ([x]) => x == null ? null : this.builtin(x, name, a, e));
    // a list read from the game joined to another (or to a list of the mod's)
    if (name === 'Concat' && a.length === 1 && ((recv instanceof Sym && recv.k === 'list') || (a[0] instanceof Sym && a[0].k === 'list')) && [recv, a[0]].every(x => Array.isArray(x) || (x instanceof Sym && x.k === 'list'))) {
      const items = (x: any) => Array.isArray(x) ? x.map(v => ({ v, when: 'true' })) : x.items;
      return Object.assign(new Sym('list'), { items: [...items(recv), ...items(a[0])] });
    }
    if (recv instanceof Instance && this.h.calls?.[`${recv.cls.name}.${name}`]) return this.h.calls[`${recv.cls.name}.${name}`](a, this);
    if (recv instanceof Instance && recv.cls.members.get(name)?.some(m => m.kind === 'method')) return this.callValue(new MethodRef(recv.cls, recv.cls.members.get(name)!, recv), a);
    // a method of the mod's own value given a choice (l.Take(l.Count - 1) of a list that differs): for each case
    if (!(recv instanceof Sym) && a.some(x => x instanceof Sym && x.k === 'c')) return lift(a, xs => this.builtin(recv, name, xs, e));
    if (recv instanceof Sym && recv.k === 'list') {
      const test = (x: { v: any; when: string }) => a.length ? and(x.when, asRuleOr(this.callValue(a[0], [x.v]), this)) : x.when;
      if (name === 'ToList' || name === 'ToArray') return recv;
      // the phases of an operation mapped: the phase being told mapped too (a text told for each phase)
      if (name === 'Select' && a.length === 1 && recv.phases) {
        // the phase's text in pieces (Cat), so each piece that changes becomes a part of the group of its own
        const was = this.segments;
        this.segments = true;
        try { return Object.assign(new Sym('list'), { items: recv.items.map(x => ({ when: x.when, v: this.callValue(a[0], [x.v]) })), each: { op: recv.phases.op, v: this.callValue(a[0], [recv.phases.loop()]) } }); }
        finally { this.segments = was; }
      }
      // the first or last item (that passes the test), or nothing
      if (/^(First|Last)(OrDefault)?$/.test(name) && a.length <= 1) {
        const xs = name.startsWith('Last') ? [...recv.items].reverse() : recv.items;
        return choice(xs.map(x => ({ when: test(x), v: x.v })), null);
      }
      if (name === 'Count' && a.length <= 1) return Object.assign(new Sym('count'), { items: recv.items.map(x => ({ v: x.v, when: test(x) })).filter(x => x.when !== 'false') });
      if (name === 'All' && a.length === 1) return B(and(...recv.items.map(x => or(not(x.when), asRuleOr(this.callValue(a[0], [x.v]), this)))));
      if (name === 'Where') return Object.assign(new Sym('list'), { items: recv.items.map(x => ({ v: x.v, when: and(x.when, asRuleOr(this.callValue(a[0], [x.v]), this)) })) });
      if (name === 'Any' && a.length === 1) return B(or(...recv.items.map(x => and(x.when, asRuleOr(this.callValue(a[0], [x.v]), this)))));
      if (name === 'Any' && a.length === 0) return B(or(...recv.items.map(x => x.when)));
      if (name === 'Contains' && a.length === 1 && !(a[0] instanceof Sym)) return B(or(...recv.items.filter(x => this.it.eq(x.v, a[0])).map(x => x.when)));
      if (name === 'Select' && a.length === 1) return Object.assign(new Sym('list'), { items: recv.items.map(x => ({ when: x.when, v: this.callValue(a[0], [x.v]) })) });
      this.fail(`${name} on a list read from the game`);
    }
    // a list in words that keeps its items: " and " in it means two or more
    if (recv instanceof Sym && recv.k === 's' && recv.items.length && name === 'Contains' && a[0] === ' and ') return B(countRule(recv.items.map(i => i.when), '>=', 2));
    // a number as text: a number of the mod's, or one read from the game shown from its memory item
    if (name === 'ToString' && a.length === 0 && (typeof recv === 'number' || (recv instanceof Sym && recv.k === 'n' && this.shown(recv)))) return typeof recv === 'number' ? String(recv) : this.shown(recv);
    if (recv instanceof Sym || a.some(x => x instanceof Sym)) this.fail(`${name} on a value read from the game`);
    if (Array.isArray(recv) && a.length === 1 && a[0] instanceof Lam && /^(First|Last)OrDefault$|^(Any|All|Count)$/.test(name)) {
      const items = recv.map(v => ({ v, when: asRuleOr(this.callValue(a[0], [v]), this) }));
      if (items.some(x => x.when !== 'true' && x.when !== 'false')) {
        if (name === 'Any') return B(or(...items.map(x => x.when)));
        if (name === 'All') return B(and(...items.map(x => x.when)));
        if (name === 'Count') return Object.assign(new Sym('count'), { items: items.filter(x => x.when !== 'false') });
        return choice((name.startsWith('Last') ? [...items].reverse() : items), null);
      }
    }
    if (Array.isArray(recv) && name === 'Where') {
      const items = recv.map(v => ({ v, when: asRuleOr(this.callValue(a[0], [v]), this) }));
      if (items.every(x => x.when === 'true' || x.when === 'false')) return items.filter(x => x.when === 'true').map(x => x.v);
      return Object.assign(new Sym('list'), { items: items.filter(x => x.when !== 'false') });
    }
    if (a.some(x => x instanceof Lam)) {
      // a lambda over the mod's own list (Exists, Any, Select): computed only if it reads nothing of the game
      const f = this.it.member(recv, name);
      try { return (f as Native).fn(a.map(x => x instanceof Lam ? new Native('λ', (xs: any[]) => { const v = this.callValue(x, xs); if (v instanceof Sym) throw new NoTr('a lambda reading the game', this.where); return v; }) : x), {}); }
      catch (err) { if (err instanceof NoTr) throw err; this.fail(`${name} on a list (${(err as Error).message})`); }
    }
    try { const f = this.it.member(recv, name); return f instanceof Native ? f.fn(a, {}) : f; }
    catch (err) { if (err instanceof NoTr) throw err; this.fail(`${name}${e ? '' : ''} (${(err as Error).message})`); }
  }

  // ---------------------------------------------------------------- values
  private staticMember(c: ClassInfo, name: string, self: any = null): any {
    // a field of the object a method or getter runs on (an object made with values read from the game)
    if (self instanceof Instance && self.fields.has(name)) return self.fields.get(name);
    const leaf = this.h.leaves?.[`${c.name}.${name}`];
    if (leaf) return leaf(null);
    const ms = c.members.get(name);
    if (!ms) {
      const nested = this.it.classes.get(`${c.name}.${name}`);
      if (nested) return new ClassRef(nested.name);
      if (c.enumValues?.includes(name)) return new EnumVal(c.name, name);
      this.fail(`${c.name}.${name}`);
    }
    const m = ms[0];
    if (m.kind === 'method') return new MethodRef(c, ms, self);
    if (m.kind === 'prop' && m.getter) {
      const sc: Scope = { vars: new Map(), parent: null, cls: c, ienv: null, self };
      const saved = this.where;
      this.at(m, m.pos);
      try {
        if (!Array.isArray(m.getter)) return this.ev(m.getter as Expr, sc);
        const o: Out = { lines: [] };
        this.tops.add(m.getter as Stmt[]);
        if (this.seq(m.getter as Stmt[], 0, sc, o) !== 'ret' || o.lines.length) this.fail(`the property ${c.name}.${name}`);
        return o.ret;
      } finally { this.where = saved; }
    }
    // data: constants, tables, names (computed once at registration, the same in every game)
    if (!m.isConst && !this.h.data?.has(`${c.name}.${name}`)) {
      const src = this.h.sources?.[m.file] ?? '';
      const a = src.lastIndexOf('\n', m.pos) + 1, b = src.indexOf('\n', m.pos);
      const line = src.slice(a, b < 0 ? undefined : b);
      if (!/\breadonly\b|\bconst\b/.test(line)) this.fail(`${c.name}.${name}, which holds state of the game`);
    }
    try { return this.it.member(new TypeRef(c.name), name); }
    catch (err) { this.fail(`${c.name}.${name} (${(err as Error).message})`); }
  }

  ev(e: Expr, sc: Scope): any {
    switch (e.t) {
      case 'lit': return (e as any).real ? Number(e.v) : e.v && typeof e.v === 'object' && 'char' in e.v ? e.v.char : e.v;
      case 'istr': {
        const parts = e.parts.map(p => typeof p === 'string' ? p : this.ev(p, sc));
        if (this.segments && parts.some(hasPieces) && parts.every(isText)) return new Cat(parts);
        return lift(parts, xs => {
          if (xs.some(x => x instanceof Paras)) this.fail('paragraphs that change with the game, inside a text');
          if (xs.some(x => x instanceof Sym && !this.shown(x))) this.fail('text built from a value read from the game');
          return xs.map(x => x instanceof Sym ? this.shown(x)! : typeof x === 'string' ? x : this.str(x)).join('');
        });
      }
      case 'id': {
        const v = find(sc, e.name);
        if (v) { if (v.v instanceof Stale) this.fail(`${e.name}, a value of ${v.v.name} kept from before it was changed`); return v.v; }
        const iv = sc.ienv?.get(e.name);
        if (iv) return iv.v;
        const c = this.ownerOf(sc.cls, e.name);
        if (c) return this.staticMember(c, e.name, sc.self);
        if (this.h.leaves?.[e.name]) return this.h.leaves[e.name](sc);
        if (this.it.classes.has(e.name) || BUILTIN_TYPES.test(e.name)) return new ClassRef(e.name);
        if (/^[A-Z]/.test(e.name)) return new ClassRef(e.name);
        this.fail(`the name ${e.name}`);
      }
      case 'mem': {
        const full = this.fullName(e, sc);
        if (full && this.h.leaves?.[full]) return this.h.leaves[full](sc);
        return this.memOf(this.ev(e.o, sc), e, sc);
      }
      case 'call': return this.call(e, sc, null);
      default: return this.ev2(e, sc);
    }
  }
  /** A member of a value: of a class, an object, a list read from the game, or each case of a choice. */
  private memOf(o: any, e: Extract<Expr, { t: 'mem' }>, sc: Scope): any {
    {
      {
        if (o == null && e.safe) return null;
        // each case (a case of nothing gives nothing: 3.1 tests it for null before it reads it)
        if (o instanceof Sym && o.k === 'c') return lift([o], ([x]) => x == null ? null : this.memOf(x, e, sc));
        if (o instanceof Instance) {
          if (o.fields.has(e.name)) return o.fields.get(e.name);
          if (o.cls.members.has(e.name)) return this.staticMember(o.cls, e.name, o);
        }
        if (o instanceof ClassRef) {
          const lf = this.h.leaves?.[`${o.name}.${e.name}`];
          if (lf) return lf(sc);
          const c = this.it.classes.get(o.name);
          if (c) return this.staticMember(c, e.name);
          if (BUILTIN_TYPES.test(o.name)) {
            try { const v = this.it.member(new TypeRef(o.name), e.name, true); return v instanceof TypeRef ? new ClassRef(v.name) : v; }
            catch (err) { this.fail(`${o.name}.${e.name} (${(err as Error).message})`); }
          }
          // a namespace before a class ("ZilleWar.Front")
          if (!c && this.it.classes.has(e.name) && !this.it.classes.has(`${o.name}.${e.name}`)) return new ClassRef(e.name);
          return new ClassRef(`${o.name}.${e.name}`);
        }
        if (o instanceof Cat && e.name === 'Length') return Object.assign(new Sym('count'), { items: o.segs.map(x => ({ when: nonEmpty(x) })).filter(i => i.when !== 'false') });
        if (o instanceof Sym) {
          if (o.k === 'list' && e.name === 'Count') return Object.assign(new Sym('count'), { items: o.items });
          // a list in words ("Isor and Nanta") that keeps its items: its length is whether any holds
          if (o.k === 's' && e.name === 'Length' && o.items.length) return Object.assign(new Sym('count'), { items: o.items });
          // the length of a text read from the game: only against nothing ("empty", "not empty")
          if (o.k === 's' && e.name === 'Length') return Object.assign(new Sym('count'), { items: [{ when: `${o.e} != ""` }] });
          // a method of a list read from the game, passed as a function
          if (o.k === 'list' && /^(Contains|Any|All|Where|Select)$/.test(e.name)) return new BoundFn(a => this.builtin(o, e.name, a, e));
          this.fail(`.${e.name} of a value read from the game`);
        }
        try { return this.it.member(o, e.name); } catch (err) { this.fail(`.${e.name} (${(err as Error).message})`); }
      }
    }
  }
  private ev2(e: Expr, sc: Scope): any {
    switch (e.t) {
      case 'cond': {
        const c = this.ev(e.c, sc);
        const r = this.ruleOf(c);
        if (r === 'true') return this.ev(e.a, sc);
        if (r === 'false') return this.ev(e.b, sc);
        return choice([{ when: r, v: this.ev(e.a, sc) }], this.ev(e.b, sc));
      }
      case 'un': {
        const a = this.ev(e.a, sc);
        if (e.op === '!') return lift([a], ([x]) => x instanceof Sym ? B(not(asRule(x))) : !x);
        if (e.op === '-') return lift([a], ([x]) => x instanceof Sym ? (x.k === 'n' ? N(`-${par(x.e)}`) : this.fail('a minus of a non-number')) : -x);
        this.fail(`the operator ${e.op}`);
      }
      case 'bin': {
        if (e.op === '&&' || e.op === '||') {
          const a = this.ev(e.a, sc);
          const ra = this.ruleOf(a);
          if (e.op === '&&' && ra === 'false') return false;
          if (e.op === '||' && ra === 'true') return true;
          const rb = this.ruleOf(this.ev(e.b, sc));
          const r = e.op === '&&' ? and(ra, rb) : or(ra, rb);
          return r === 'true' ? true : r === 'false' ? false : B(r);
        }
        if (e.op === '??') {
          const a = this.ev(e.a, sc);
          // a choice with nothing as one of its cases (FirstOrDefault of a list read from the game): the fallback there
          if (a instanceof Sym && a.k === 'c' && [...a.cases.map(x => x.v), a.other].some(x => x == null)) { const b = this.ev(e.b, sc); return lift([a], ([x]) => x ?? b); }
          return a ?? this.ev(e.b, sc);
        }
        return this.bin(e.op, this.ev(e.a, sc), this.ev(e.b, sc));
      }
      case 'is': return this.matchV(this.ev(e.a, sc), e.pat, sc);
      case 'switch': {
        const v = this.ev(e.a, sc);
        const cases: { when: string; v: any }[] = [];
        for (const arm of e.arms) {
          let w = this.ruleOf(this.matchV(v, arm.pat, sc));
          if (arm.when) w = and(w, this.ruleOf(this.ev(arm.when, sc)));
          if (w === 'false') continue;   // an arm that never matches: its value is never read
          cases.push({ when: w, v: this.ev(arm.v, sc) });
          if (w === 'true') break;
        }
        const last = cases.at(-1);
        if (!last || last.when !== 'true') this.fail('a switch with no default');
        return choice(cases.slice(0, -1), last.v);
      }
      case 'lambda': return new Lam(e.params, e.body, sc);
      // an item of the mod's list (l[0], l[^1]), of each case of a choice
      case 'idx': {
        const o = this.ev(e.o, sc);
        if (o == null && (e as any).safe) return null;
        const k = e.args.map(a => this.ev(a, sc));
        return lift([o, ...k], ([x, ...ks]) => {
          // the first or the last item of a list read from the game: the first (last) whose rule holds, or nothing
          if (x instanceof Sym && x.k === 'list' && (ks[0] === 0 || (ks[0]?.hat === 1)))
            return choice((ks[0] === 0 ? x.items : [...x.items].reverse()).map(i => ({ when: i.when, v: i.v })), null);
          if (typeof x === 'string' && typeof ks[0] === 'number') return x[ks[0]] ?? this.fail('a letter past the end of a text');
          if (x instanceof Sym || ks.some(y => y instanceof Sym)) this.fail(`an item of a list read from the game${process.env.TRDEBUG ? ` (${x?.k} ${JSON.stringify(ks)} ${JSON.stringify(x?.items?.slice?.(0, 2))})` : ''}`);
          try { return this.it.index(x, ks[0]); } catch (err) { this.fail(`an item of a list (${(err as Error).message})`); }
        });
      }
      case 'hat': { const a = this.ev((e as any).a, sc); if (a instanceof Sym) this.fail('an index from the end read from the game'); return { hat: a }; }
      case 'tuple': return new Tuple(e.items.map(x => this.ev(x, sc)), e.names);
      case 'arr': return e.items.map(x => this.ev(x, sc));
      case 'cast': return this.ev(e.a, sc);
      case 'new': {
        const args = e.args.map(a => this.ev(a.v, sc));
        if (args.some(x => x instanceof Sym)) this.fail('a new object from a value read from the game');
        if (e.init && e.init.length) { const items = e.init.map(x => this.ev(x, sc)); if (items.some(x => x instanceof Sym && !(x.k === 'c' && x.cases.every((c: any) => typeof c.v === 'string') && typeof x.other === 'string'))) this.fail('a list of values read from the game'); return items; }
        if (/^List|^\?$/.test(e.type)) return [];
        this.fail(`a new ${e.type}`);
      }
      default: this.fail(`an expression of kind ${e.t}`);
    }
  }

  /** A value as a rule ("true", "false" for known values). */
  ruleOf(v: any): string {
    if (v instanceof Sym && v.k === 'count') this.fail('a count used as yes/no');
    try { return asRule(v); } catch { this.fail(`a value that isn't yes or no (${v?.constructor?.name ?? typeof v})`); }
  }

  private matchV(v: any, p: Pattern, sc: Scope): any {
    // a value that is one of several: matched case by case
    if (v instanceof Sym && v.k === 'c') return lift([v], ([x]) => this.matchV(x, p, sc));
    switch (p.p) {
      case 'any': return true;
      case 'null': return this.bin('==', v, null);
      case 'const': return this.bin('==', v, this.ev(p.v, sc));
      case 'rel': return this.bin(p.op, v, this.ev(p.v, sc));
      case 'not': return lift([this.matchV(v, p.a, sc)], ([x]) => x instanceof Sym ? B(not(asRule(x))) : !x);
      case 'and': { const a = this.ruleOf(this.matchV(v, p.a, sc)), b = this.ruleOf(this.matchV(v, p.b, sc)); const r = and(a, b); return r === 'true' ? true : r === 'false' ? false : B(r); }
      case 'or': { const a = this.ruleOf(this.matchV(v, p.a, sc)), b = this.ruleOf(this.matchV(v, p.b, sc)); const r = or(a, b); return r === 'true' ? true : r === 'false' ? false : B(r); }
      // { Won: true } first: not nothing, each property matching (the name holds the value where it is used)
      case 'props': {
        if (v == null) return false;
        if (p.name) sc.vars.set(p.name, { v });
        const rs = p.props.map(q => this.ruleOf(this.matchV(q.path.reduce((o, k) => this.memOf(o, { t: 'mem', o: null as any, name: k, safe: true } as any, sc), v), q.pat, sc)));
        const r = and(...rs);
        return r === 'true' ? true : r === 'false' ? false : B(r);
      }
      default: this.fail(`a pattern of kind ${p.p}`);
    }
  }

  /** a op b, for values that may be read from the game. */
  bin(op: string, a: any, b: any): any {
    if (this.segments && op === '+' && isText(a) && isText(b) && (hasPieces(a) || hasPieces(b))) return new Cat([a, b]);
    if (op === '+' && (a instanceof Cat || b instanceof Cat)) this.fail('a text of pieces in a sum');
    return lift([a, b], ([x, y]) => {
      if (x instanceof Paras || y instanceof Paras) this.fail('paragraphs that change with the game, used in a sum or a comparison');
      if (x instanceof Number) x = x.valueOf();
      if (y instanceof Number) y = y.valueOf();
      // a list read from the game is never nothing
      if ((op === '==' || op === '!=') && ((x instanceof Sym && (x.k === 'list' || x.k === 'count') && y == null) || (y instanceof Sym && (y.k === 'list' || y.k === 'count') && x == null))) return op === '!=';
      if (!(x instanceof Sym) && !(y instanceof Sym)) {
        switch (op) {
          case '==': return this.it.eq(x, y);
          case '!=': return !this.it.eq(x, y);
          case '<': return x < y; case '>': return x > y; case '<=': return x <= y; case '>=': return x >= y;
          case '+': return typeof x === 'string' || typeof y === 'string' ? this.str(x) + this.str(y) : x + y;
          case '-': return x - y; case '*': return x * y;
          case '/': return Math.trunc(x / y); case '%': return x % y;
          case '&': return x && y; case '|': return x || y;
        }
        this.fail(`the operator ${op}`);
      }
      // a count of a list read from the game: only against nothing ("none", "some")
      const cnt = x instanceof Sym && x.k === 'count' ? x : y instanceof Sym && y.k === 'count' ? y : null;
      if (cnt) {
        const n = cnt === x ? y : x, o2 = cnt === x ? op : FLIP_SIDES[op];
        const any = or(...cnt.items.map(i => i.when));
        if (op === '+' || op === '-') {
          // a count plus a number: one more item that always counts (3.1: "Front.Held.Count + (treaty gives Auremina ? 1 : 0)")
          if (cnt === x && typeof n === 'number' && n >= 0 && n <= 3 && op === '+') return Object.assign(new Sym('count'), { items: [...cnt.items, ...Array.from({ length: n }, () => ({ when: 'true' }))] });
          this.fail(`a count ${op} ${n}`);
        }
        if (n === 0 && (o2 === '==' || o2 === '<=')) return B(not(any));
        if ((n === 0 && (o2 === '>' || o2 === '!=')) || (n === 1 && o2 === '>=')) return B(any);
        // a short list: the rule is every way of picking items whose number compares so
        if (typeof n === 'number' && cnt.items.length <= 8) return B(countRule(cnt.items.map(i => i.when), o2, n));
        this.fail(`a count compared with ${n}`);
      }
      const kOf = (v: any) => v instanceof Sym ? v.k : typeof v === 'string' || v == null ? 's' : typeof v === 'boolean' ? 'b' : 'n';
      if (op === '==' || op === '!=') {
        if (kOf(x) === 'b' || kOf(y) === 'b') {
          const [s, l] = x instanceof Sym ? [x, y] : [y, x];
          if (!(s instanceof Sym) || s.k !== 'b') this.fail('a comparison of a yes/no with something else');
          const r = l instanceof Sym ? `${par(s.e)} == ${par(asRule(l))}` : (l === true) === (op === '==') ? s.e : not(s.e);
          return B(l instanceof Sym && op === '!=' ? not(r) : r);
        }
        const ex = (v: any) => v instanceof Sym ? v.e : v == null ? '""' : lit(v);
        return B(`${ex(x)} ${op} ${ex(y)}`);
      }
      if (['<', '>', '<=', '>='].includes(op)) {
        if (kOf(x) !== 'n' || kOf(y) !== 'n') this.fail(`${op} on something that isn't a number`);
        const ex = (v: any) => v instanceof Sym ? v.e : lit(v);
        return B(`${ex(x)} ${op} ${ex(y)}`);
      }
      if (op === '+' && (typeof x === 'string' || typeof y === 'string') && (this.shown(x) || this.shown(y))) {
        const tx = (v: any) => v instanceof Sym ? this.shown(v) ?? this.fail('text built from a value read from the game') : this.str(v);
        return tx(x) + tx(y);
      }
      if (['+', '-', '*'].includes(op)) {
        if (kOf(x) !== 'n' || kOf(y) !== 'n') this.fail(`${op} on text read from the game`);
        if (op !== '*' && y === 0) return x;
        if (op === '+' && x === 0) return y;
        if ((op === '+' || op === '-') && typeof y === 'number' && y < 0) return this.bin(op === '+' ? '-' : '+', x, -y);
        const ex = (v: any) => v instanceof Sym ? (/^[\w.]+$/.test(v.e) ? v.e : `(${v.e})`) : lit(v);
        return N(`${ex(x)} ${op} ${ex(y)}`);
      }
      this.fail(`the operator ${op} on a value read from the game`);
    });
  }
}
/** Types of .NET whose static members are computed (when given no value of the game). */
const BUILTIN_TYPES = /^(string|String|int|Int32|char|Char|Math|Mathf|StringComparison|StringComparer)$/;
const FLIP_SIDES: Record<string, string> = { '==': '==', '!=': '!=', '<': '>', '>': '<', '<=': '>=', '>=': '<=' };

function asRuleOr(v: any, t: Tr): string { return t.ruleOf(v); }

/** f over values that may be choices: f runs once per combination of cases, and the results make a choice again. */
/** A one-line text (a headline, a cost line) as the game fills it in: its values read from memory written {Set.Name}.
 *  Choices stay choices; a value that is not a plain memory item fails. */
export function shownText(v: any, fail: (why: string) => never): any {
  if (v instanceof Cat) return lift(v.segs.map(x => shownText(x, fail)), xs => xs.join(''));
  if (v instanceof Sym && v.k === 'c') return lift([v], ([x]) => shownText(x, fail));
  if (v instanceof Sym && (v.k === 's' || v.k === 'n') && /^[A-Za-z_][\w]*\.[\w]+$/.test(v.e)) return `{${v.e}}`;
  if (v instanceof Sym || (v != null && typeof v === 'object')) return fail('a text built from a value read from the game');
  return v == null ? '' : String(v);
}

export function lift(vals: any[], f: (xs: any[]) => any): any {
  const i = vals.findIndex(v => v instanceof Sym && v.k === 'c');
  if (i < 0) return f(vals);
  const c = vals[i] as Sym;
  const at = (v: any) => { const xs = [...vals]; xs[i] = v; return lift(xs, f); };
  return choice(c.cases.map(x => ({ when: x.when, v: at(x.v) })), at(c.other));
}

function fork(sc: Scope): Scope {
  // a copy of every local visible here, so a branch can change them without the other seeing it
  const copy = (s: Scope | null): Scope | null => s ? { vars: new Map([...s.vars].map(([k, v]) => [k, { v: v.v }])), parent: copy(s.parent), cls: s.cls, ienv: s.ienv, self: s.self } : null;
  return copy(sc)!;
}
/** After "if c then A else B": each local is A's value when c holds, else B's. */
function merge(sc: Scope, c: string, a: Scope, b: Scope) {
  for (let s: Scope | null = sc, x: Scope | null = a, y: Scope | null = b; s && x && y; s = s.parent, x = x.parent, y = y.parent)
    for (const [k, cell] of s.vars) { const va = x.vars.get(k)!.v, vb = y.vars.get(k)!.v; cell.v = same(va, vb) ? va : choice([{ when: c, v: va }], vb); }
}

class Stale { name: string; constructor(name: string) { this.name = name; } }
/** The memory items change lines write ("X = …", "X += …"). */
function written(lines: string[]): string[] { return lines.map(l => /^([\w.]+) (?:=|\+=|-=) /.exec(l.trim())?.[1]).filter((x): x is string => !!x); }
/** A value read from the game that names this memory item. */
function mentions(v: any, name: string): boolean {
  if (!(v instanceof Sym)) return Array.isArray(v) ? v.some(x => mentions(x, name)) : false;
  const re = new RegExp(`(^|[^\\w.])${name.replace(/\./g, '\\.')}(?![\\w])`);
  return re.test(v.e) || v.cases.some(c => re.test(c.when) || mentions(c.v, name)) || mentions(v.other, name) || v.items.some(i => re.test(i.when) || mentions(i.v, name));
}

/** A memory item a branch did not write: it keeps the value it had. */
export const self = (name: string) => Object.assign(new Sym('self'), { e: name });
export const isSelf = (v: any, name?: string) => v instanceof Sym && v.k === 'self' && (name === undefined || v.e === name);
/** After "if c then A else B" in compute mode: each value A or B computed is A's when c holds, else B's. */
function mergeState(st: Map<string, any>, c: string, a: Map<string, any>, b: Map<string, any>) {
  for (const k of new Set([...a.keys(), ...b.keys()])) {
    const va = a.has(k) ? a.get(k) : st.has(k) ? st.get(k) : self(k), vb = b.has(k) ? b.get(k) : st.has(k) ? st.get(k) : self(k);
    st.set(k, same(va, vb) ? va : choice([{ when: c, v: va }], vb));
  }
}

function emitIf(o: Out, c: string, a: string[], b: string[]) {
  if (!a.length && !b.length) return;
  if (!a.length) { o.lines.push(`if ${not(c)} then`, ...b.map(ind), 'end'); return; }
  o.lines.push(`if ${c} then`, ...a.map(ind));
  if (b.length) {
    // "else if" chains read as "elseif"
    if (b[0].startsWith('if ') && b.at(-1) === 'end' && closesAtEnd(b)) o.lines.push(`else${b[0]}`, ...b.slice(1, -1), 'end');
    else o.lines.push('else', ...b.map(ind), 'end');
  } else o.lines.push('end');
}
const ind = (l: string) => l;
/** The first "if" of these lines ends at their last line. */
function closesAtEnd(b: string[]): boolean {
  let d = 0;
  for (let i = 0; i < b.length; i++) {
    const l = b[i];
    if (/^if .* then$/.test(l)) d++;
    else if (l === 'end') { d--; if (d === 0 && i !== b.length - 1) return false; }
  }
  return true;
}
/** "X = X + 1;" read as "X += 1;". */
function tidy(lines: string[]): string[] {
  return lines.map(l => l.replace(/^([\w.]+) = \1 ([+-]) (\d+);$/, '$1 $2= $3;'));
}

/** "X = v;" lines for a value that may be a choice. */
export function setLines(name: string, v: any): string[] {
  if (v instanceof Sym && v.k === 'c') return chainLines(chainOf(v).map(c => ({ when: c.when, lines: setLines(name, c.v) })));
  if (v instanceof Sym && v.k === 'b') return [`if ${v.e} then`, `${name} = true;`, 'else', `${name} = false;`, 'end'];
  if (v instanceof Sym && v.k === 'self') return [];
  if (v instanceof Sym) {
    if (v.k !== 'n' && v.k !== 's') throw new Error('not a value');
    if (v.e === name) return [];
    return tidy([`${name} = ${v.e};`]);
  }
  return [`${name} = ${lit(v)};`];
}

/** An if-chain: the lines of the first case whose rule holds (cases that change nothing at the end are left out). */
export function chainLines(cases: { when: string; lines: string[] }[]): string[] {
  const cs = [...cases];
  while (cs.length && !cs.at(-1)!.lines.length) cs.pop();
  if (!cs.length) return [];
  if (cs.length === 1 && cs[0].when === 'true') return cs[0].lines;
  const out: string[] = [];
  cs.forEach((c, i) => {
    if (c.when === 'true' && i > 0) out.push('else', ...c.lines);
    else out.push(`${i === 0 ? 'if' : 'elseif'} ${c.when} then`, ...c.lines);
  });
  out.push('end');
  return out;
}

// ---------------------------------------------------------------- texts of pieces (Cat)
/** A value that is text: a string, nothing, a text of pieces, or a choice between such. */
function isText(v: any): boolean {
  if (v == null || typeof v === 'string' || v instanceof Cat) return true;
  if (v instanceof Sym && v.k === 'c') return v.cases.every(c => isText(c.v)) && isText(v.other);
  return v instanceof Sym && (v.k === 's' || v.k === 'list');
}
function hasPieces(v: any): boolean { return v instanceof Cat || (v instanceof Sym && v.k === 'c' && isText(v)); }
/** The rule that a piece is not empty. */
function nonEmpty(v: any): string {
  if (v == null || (typeof v === 'string' && !v.trim())) return 'false';
  if (typeof v === 'string') return 'true';
  if (v instanceof Cat) return or(...v.segs.map(nonEmpty));
  if (v instanceof Sym && v.k === 'c') return or(...casesOf(v).map(c => and(c.when, nonEmpty(c.v))));
  if (v instanceof Sym && v.k === 's') return v.items.length ? or(...v.items.map(i => i.when)) : `${v.e} != ""`;
  return 'true';
}
/** "count op n" over items that each count while their rule holds: every way of picking them that compares so. */
export function countRule(whens: string[], op: string, n: number): string {
  // at least k of them: every way of picking k (a short rule even for a long list)
  const atLeast = (k: number): string => {
    if (k <= 0) return 'true';
    if (k > whens.length) return 'false';
    const out: string[] = [];
    const pick = (from: number, got: string[]) => {
      if (got.length === k) { out.push(and(...got)); return; }
      for (let i = from; i <= whens.length - (k - got.length); i++) pick(i + 1, [...got, whens[i]]);
    };
    pick(0, []);
    return or(...out);
  };
  switch (op) {
    case '>=': return atLeast(n);
    case '>': return atLeast(n + 1);
    case '<': return not(atLeast(n));
    case '<=': return not(atLeast(n + 1));
    case '==': return and(atLeast(n), not(atLeast(n + 1)));
    case '!=': return or(not(atLeast(n)), atLeast(n + 1));
  }
  return 'false';
}
export interface PartOut { rule: string; text: string }
/**
 * The parts of one paragraph whose text is joined from pieces: a part per piece, each its choices (the first whose rule
 * holds). Parts run on with a space in the game, so pieces are joined where a space falls; two pieces that meet without
 * one ("the province" + "; prisoners…") are made one piece first, with a choice per combination.
 */
export function piecesToParts(v: any, show: (x: any) => string): PartOut[][] {
  const texts = (x: any): string[] => x == null ? [''] : typeof x === 'string' ? [x] : x instanceof Sym && x.k === 'c' ? [...x.cases.flatMap(c => texts(c.v)), ...texts(x.other)]
    : x instanceof Cat ? [norm(x.segs).map(s => texts(s)[0]).join(' ')] : [show(x)];
  // (a piece that starts with punctuation runs on with no space in the game: it stays a part of its own)
  const tight = (a: any, b: any) => texts(a).some(t => t !== '' && !/\s$/.test(t)) && texts(b).some(t => t !== '' && !/^\s/.test(t))
    && !texts(b).every(t => t === '' || runsOn(t));
  const deep = (x: any) => x instanceof Sym && x.k === 'c' && [...x.cases.map(c => c.v), x.other].some(y => y instanceof Cat || deep(y));
  // Two pieces with no space between them become one. A choice whose cases are texts of pieces takes its neighbour
  // into each case (a choice, never a text of pieces, so the pieces around it don't flatten back into the same pair).
  const glue = (a: any, b: any): any => {
    if (deep(a)) return choice(a.cases.map((c: any) => ({ when: c.when, v: new Cat([c.v, b]) })), new Cat([a.other, b]));
    if (deep(b)) return choice(b.cases.map((c: any) => ({ when: c.when, v: new Cat([a, c.v]) })), new Cat([a, b.other]));
    return lift([a, b], ([x, y]) => (x == null ? '' : typeof x === 'string' ? x : show(x)) + (y == null ? '' : typeof y === 'string' ? y : show(y)));
  };
  let budget = 20000;
  function norm(segs: any[]): any[] {
    if (--budget < 0) throw new NoTr('a text of too many pieces that meet without a space', '');
    let xs = segs.flatMap(x => x instanceof Cat ? norm(x.segs) : [x]).filter(x => !(x == null || x === ''));
    // texts that never change are one piece ("…is " + "Zille city, its harbor " + …, a literal split over lines)
    xs = xs.reduce((acc: any[], x) => (typeof x === 'string' && typeof acc.at(-1) === 'string' ? acc.push(acc.pop() + x) : acc.push(x), acc), []);
    for (let i = 0; i + 1 < xs.length;) {
      if (tight(xs[i], xs[i + 1])) { xs.splice(i, 2, glue(xs[i], xs[i + 1])); i = Math.max(0, i - 1); }
      else i++;
    }
    return xs;
  }
  const out: PartOut[][] = [];
  const walk = (x: any, when: string) => {
    if (when === 'false' || x == null || x === '') return;
    if (x instanceof Cat) { for (const s of norm(x.segs)) walk(s, when); return; }
    if (x instanceof Sym && x.k === 'c') {
      const pieces = [...x.cases.map(c => c.v), x.other].some(y => y instanceof Cat || (y instanceof Sym && y.k === 'c'));
      // a case that holds exactly when its pieces say something ("extras.Length > 0 ? extras : …") adds nothing to their rules
      if (pieces) { for (const c of casesOf(x)) walk(c.v, c.when === nonEmpty(c.v) ? when : and(when, c.when)); return; }
      // one part: its choices in order; an empty choice before others is kept by giving each an exclusive rule
      const chain = chainOf(x), exclusive = chain.slice(0, -1).some(c => !texts(c.v)[0].trim());
      const rows = liveRows((exclusive ? casesOf(x) : chain).map(c => ({ rule: and(when, c.when), text: texts(c.v)[0].trim() })).filter(r => r.text && r.rule !== 'false'));
      if (rows.length) out.push(rows);
      return;
    }
    const t = (typeof x === 'string' ? x : show(x)).trim();
    if (t && reachable(when, [])) out.push([{ rule: when, text: t }]);
  };
  walk(v, 'true');
  return out;
}
