// Runs the Zille War's content builders (the static Register methods and what they call) without the game, so the
// dialogue, variables and vanilla edits they would have registered on 3.1 are recorded as data. Game and SMK calls are
// either recorded (the builder APIs, see `intercept`) or refused (anything that reads live game state); a refused
// statement is skipped and reported, and the rest of the method goes on.
import type { Arg, ClassDecl, Expr, Member, Param, Pattern, Stmt } from './cs.ts';

export class Unsup extends Error {
  what: string;
  /** The methods it passed through on the way out, innermost first ("AfterAction.Opening (AfterAction.cs)"). */
  trail: string[] = [];
  constructor(what: string) { super(what); this.what = what; }
}
class BreakSig { }
class ContinueSig { }
class ReturnSig { v: any; constructor(v: any) { this.v = v; } }
class ThrowSig extends Error { v: any; constructor(v: any) { super('throw'); this.v = v; } }

export class Tuple { items: any[]; names: (string | null)[]; constructor(items: any[], names: (string | null)[] = []) { this.items = items; this.names = names; } }
export class Rec { type: string; args: any[]; named: Record<string, any>; props: Record<string, any>; constructor(type: string, args: any[], named: Record<string, any> = {}, props: Record<string, any> = {}) { this.type = type; this.args = args; this.named = named; this.props = props; } }
export class Instance { fields = new Map<string, any>(); cls: ClassInfo; constructor(cls: ClassInfo) { this.cls = cls; } }
/** An out/ref argument: the caller's variable itself, which the called method binds its parameter to. */
export class Cell { c: { v: any }; constructor(c: { v: any }) { this.c = c; } }
/** A local whose declaration needed the game: reading it skips the statement that reads it. */
export class Poison { name: string; constructor(name: string) { this.name = name; } }
export class TypeRef { name: string; constructor(name: string) { this.name = name; } }
export class EnumVal { type: string; name: string; constructor(type: string, name: string) { this.type = type; this.name = name; } toString() { return this.name; } }
export class Closure {
  params: string[]; body: Expr | Stmt[]; env: Env; self: any; cls: ClassInfo | null; defs: (Expr | null)[]; isVoid: boolean;
  /** The index of a "params T[]" parameter (the rest of the arguments as one array), or -1. */
  rest: number;
  constructor(params: string[], body: Expr | Stmt[], env: Env, self: any, cls: ClassInfo | null, defs: (Expr | null)[] = [], isVoid = false, rest = -1) {
    this.params = params; this.body = body; this.env = env; this.self = self; this.cls = cls; this.defs = defs; this.isVoid = isVoid; this.rest = rest;
  }
}
/** A function implemented here (a stub of the game, SMK or .NET). */
export class Native { name: string; fn: (args: any[], named: Record<string, any>) => any; constructor(name: string, fn: (args: any[], named: Record<string, any>) => any) { this.name = name; this.fn = fn; } }

export interface ClassInfo { name: string; decl: ClassDecl; members: Map<string, Member[]>; usingStatic: string[]; outer?: string; enumValues?: string[] }

export class Env {
  vars = new Map<string, { v: any }>();
  parent: Env | null;
  constructor(parent: Env | null) { this.parent = parent; }
  get(n: string): { v: any } | undefined { return this.vars.get(n) ?? this.parent?.get(n); }
  def(n: string, v: any) { this.vars.set(n, { v }); }
}

export interface Skip { file: string; cls: string; method: string; line: number; what: string }

/** Registered interceptions: "Class.Method" → implementation. Class names are simple names. */
export type Intercepts = Record<string, (args: any[], named: Record<string, any>, it: Interp) => any>;

export class Interp {
  classes = new Map<string, ClassInfo>();
  statics = new Map<string, { v: any; state: 'init' | 'busy' | 'done' }>();
  skips: Skip[] = [];
  /** The declared type a value is made for (target-typed "new(...)", tuple element names). */
  expect: string | null = null;
  withType<T>(type: string | null | undefined, f: () => T): T {
    const saved = this.expect;
    this.expect = type ?? null;
    try { return nameTuples(f(), type ?? null); } finally { this.expect = saved; }
  }
  where: { file: string; cls: string; method: string } = { file: '', cls: '', method: '' };
  lineOf = new Map<string, (pos: number) => number>();
  intercepts: Intercepts;
  newHooks: Record<string, (args: any[], named: Record<string, any>) => any>;
  constructor(decls: ClassDecl[], intercepts: Intercepts, newHooks: Record<string, (args: any[], named: Record<string, any>) => any>, sources: Record<string, string>) {
    this.intercepts = intercepts; this.newHooks = newHooks;
    const add = (d: ClassDecl, outer?: string) => {
      const members = new Map<string, Member[]>();
      for (const m of d.members) members.set(m.name, [...(members.get(m.name) ?? []), m]);
      const info: ClassInfo = { name: d.name, decl: d, members, usingStatic: d.usingStatic, outer, enumValues: d.enumValues };
      // nested types are known by "Outer.Name" (two classes may nest a record of the same name: WarDecrees.Card and
      // WorldModifiers.Card) and, the first of each name, by their simple name too; only the same full name is a partial class
      const full = outer ? `${outer}.${d.name}` : d.name;
      const found = this.classes.get(full);
      const prev = found && (outer ? found.outer === outer : !found.outer) ? found : undefined;
      if (prev && prev.decl !== d) {
        // a partial class: merge members. A partial method declared without a body in one file and implemented in another
        // is the implementation (C#: the bodiless declaration only announces it), whichever file came first.
        for (const [k, v] of members) {
          const all = [...(prev.members.get(k) ?? []), ...v];
          const bodied = all.some(m => m.kind === 'method' && m.body);
          prev.members.set(k, bodied ? all.filter(m => m.kind !== 'method' || m.body) : all);
        }
      } else this.classes.set(full, info);
      if (outer && !this.classes.has(d.name)) this.classes.set(d.name, this.classes.get(full)!);
      for (const n of d.nested) add(n, d.name);
    };
    for (const d of decls) add(d);
    for (const [file, src] of Object.entries(sources)) {
      const starts = [0];
      for (let i = 0; i < src.length; i++) if (src[i] === '\n') starts.push(i + 1);
      this.lineOf.set(file, pos => { let lo = 0, hi = starts.length - 1; while (lo < hi) { const m = (lo + hi + 1) >> 1; if (starts[m] <= pos) lo = m; else hi = m - 1; } return lo + 1; });
    }
  }

  skip(pos: number, what: string) {
    const line = this.lineOf.get(this.where.file)?.(pos) ?? 0;
    this.skips.push({ ...this.where, line, what });
  }

  // ---- running methods ----
  /** Runs a static method by name (e.g. "AnDiagnostics", "Register"). */
  runStatic(cls: string, method: string, args: any[] = []) {
    const info = this.classes.get(cls);
    if (!info) throw new Unsup(`class ${cls}`);
    const m = (info.members.get(method) ?? []).find(x => x.kind === 'method' && (x.params?.length ?? 0) >= args.length);
    if (!m) throw new Unsup(`${cls}.${method}`);
    return this.invoke(m, info, null, args, {}, m.type === 'void');
  }

  invoke(m: Member, cls: ClassInfo, self: any, args: any[], named: Record<string, any>, resilient: boolean): any {
    // A method that returns nothing registers content: one statement that needs the game is skipped, the rest still runs.
    resilient = resilient || m.type === 'void';
    const saved = this.where;
    this.where = { file: m.file, cls: cls.name, method: m.name };
    try {
      const env = new Env(null);
      this.bindParams(env, m.params ?? [], args, named, cls, self);
      const body = m.body;
      if (!body) return null;
      if (!Array.isArray(body)) return this.withType(m.type, () => this.eval(body as Expr, env, self, cls));
      const gen = hasYield(body as Stmt[]);
      if (gen) env.def('$yield', []);
      env.def('$ret', m.type);
      try { this.withType(null, () => this.execBlock(body as Stmt[], env, self, cls, resilient && !gen)); }
      catch (e) { if (e instanceof ReturnSig) return gen ? env.get('$yield')!.v : nameTuples(e.v, m.type); throw e; }
      return gen ? env.get('$yield')!.v : null;
    } catch (e) {
      if (e instanceof Unsup && e.trail.length < 12) e.trail.push(`${cls.name}.${m.name} (${m.file})`);
      throw e;
    } finally { this.where = saved; }
  }

  /** A target-typed "new(...)" passed where the type is only known from the parameter. */
  materialize(v: any, type: string | undefined, cls: ClassInfo | null): any {
    if (!(v instanceof Rec) || v.type !== '?' || !type) return v;
    const simple = type.replace(/<.*$/, '').replace(/\?$/, '').split('.').at(-1)!;
    return this.construct({ t: 'new', type: simple, args: [...v.args.map(x => ({ v: { t: 'lit', v: x } as Expr })), ...Object.entries(v.named).map(([k, x]) => ({ name: k, v: { t: 'lit', v: x } as Expr }))] } as any, new Env(null), null, cls);
  }
  bindParams(env: Env, params: Param[], args: any[], named: Record<string, any>, cls: ClassInfo | null, self: any) {
    params.forEach((p, i) => {
      let v: any;
      if (p.params) v = nameTuples(args.slice(i).length === 1 && Array.isArray(args[i]) ? args[i] : args.slice(i), p.type);
      else if (p.name in named) v = named[p.name];
      else if (i < args.length) v = args[i];
      else v = p.def ? this.eval(p.def, env, self, cls) : null;
      if (v instanceof Cell) { env.vars.set(p.name, v.c); return; }
      env.def(p.name, nameTuples(this.materialize(v, p.type, cls), p.type));
    });
  }

  // ---- statements ----
  execBlock(stmts: Stmt[], env: Env, self: any, cls: ClassInfo | null, resilient: boolean) {
    // local functions are visible to the whole block (hoisted)
    for (const s of stmts) if (s.t === 'fn') env.def(s.name, new Closure(s.params.map(p => p.name), s.body, env, self, cls, s.params.map(p => p.def), s.type === 'void', s.params.findIndex(p => p.params)));
    for (const s of stmts) {
      if (!resilient) { this.exec(s, env, self, cls, resilient); continue; }
      try { this.exec(s, env, self, cls, resilient); }
      catch (e) {
        if (e instanceof Unsup) {
          this.skip(s.pos, e.what);
          if (s.t === 'var') for (const d of s.decls) for (const n of Array.isArray(d.name) ? d.name : [d.name]) env.def(n, new Poison(n));
          continue;
        }
        if (e instanceof ThrowSig) { this.skip(s.pos, 'an exception thrown'); continue; }
        if (e instanceof TypeError || e instanceof RangeError) { this.skip(s.pos, `internal: ${e.message}`); continue; }
        throw e;
      }
    }
  }

  exec(s: Stmt, env: Env, self: any, cls: ClassInfo | null, res: boolean): void {
    switch (s.t) {
      case 'nop': case 'fn': return;
      case 'yield': {
        const y = env.get('$yield');
        if (!y) throw new Unsup('yield outside an iterator');
        y.v.push(this.eval(s.e, env, self, cls));
        return;
      }
      case 'expr': {
        // list.Reverse(); as a statement is List<T>.Reverse, which turns the list itself around
        const e = s.e;
        if (e.t === 'call' && e.f.t === 'mem' && e.f.name === 'Reverse' && e.args.length === 0) {
          const o = this.eval(e.f.o, env, self, cls);
          if (Array.isArray(o)) { o.reverse(); return; }
        }
        this.withType(null, () => this.eval(s.e, env, self, cls, res));
        return;
      }
      case 'var':
        for (const d of s.decls) {
          const v = d.v ? this.withType(s.type === 'var' ? null : s.type, () => this.eval(d.v!, env, self, cls)) : null;
          if (Array.isArray(d.name)) { const items = v instanceof Tuple ? v.items : v; d.name.forEach((n, i) => n !== '_' && env.def(n, items?.[i])); }
          else env.def(d.name, v);
        }
        return;
      case 'block': this.execBlock(s.body, new Env(env), self, cls, res); return;
      case 'if': {
        const c = this.truthy(this.eval(s.c, env, self, cls));
        if (c) this.exec(s.a, new Env(env), self, cls, res); else if (s.b) this.exec(s.b, new Env(env), self, cls, res);
        return;
      }
      case 'foreach': {
        const coll = this.iter(this.eval(s.e, env, self, cls));
        for (const x of coll) {
          const e2 = new Env(env);
          if (Array.isArray(s.name)) { const items = x instanceof Tuple ? x.items : Array.isArray(x) ? x : x instanceof Rec && x.type === 'KeyValuePair' ? [x.props.Key, x.props.Value] : [x]; s.name.forEach((n, i) => n !== '_' && e2.def(n, items[i])); }
          else e2.def(s.name, x);
          try { this.exec(s.body, e2, self, cls, res); }
          catch (e) { if (e instanceof BreakSig) break; if (e instanceof ContinueSig) continue; throw e; }
        }
        return;
      }
      case 'for': {
        const e2 = new Env(env);
        for (const i of s.init) this.exec(i, e2, self, cls, false);
        let guard = 0;
        while (!s.c || this.truthy(this.eval(s.c, e2, self, cls))) {
          if (++guard > 20000) throw new Unsup('a loop that does not end');
          try { this.exec(s.body, new Env(e2), self, cls, res); }
          catch (e) { if (e instanceof BreakSig) break; if (!(e instanceof ContinueSig)) throw e; }
          for (const st of s.step) this.eval(st, e2, self, cls);
        }
        return;
      }
      case 'while': {
        let guard = 0;
        if (s.doWhile) {
          do {
            if (++guard > 20000) throw new Unsup('a loop that does not end');
            try { this.exec(s.body, new Env(env), self, cls, res); }
            catch (e) { if (e instanceof BreakSig) break; if (!(e instanceof ContinueSig)) throw e; }
          } while (this.truthy(this.eval(s.c, env, self, cls)));
          return;
        }
        while (this.truthy(this.eval(s.c, env, self, cls))) {
          if (++guard > 20000) throw new Unsup('a loop that does not end');
          try { this.exec(s.body, new Env(env), self, cls, res); }
          catch (e) { if (e instanceof BreakSig) break; if (!(e instanceof ContinueSig)) throw e; }
        }
        return;
      }
      case 'return': throw new ReturnSig(s.e ? this.withType(env.get('$ret')?.v ?? null, () => this.eval(s.e!, env, self, cls)) : null);
      case 'break': throw new BreakSig();
      case 'continue': throw new ContinueSig();
      case 'throw': throw new ThrowSig(s.e ? this.eval(s.e, env, self, cls) : null);
      case 'try': {
        try { this.execBlock(s.body, new Env(env), self, cls, res); }
        catch (e) { if (e instanceof ThrowSig) { /* caught */ } else throw e; }
        finally { if (s.fin) this.execBlock(s.fin, new Env(env), self, cls, res); }
        return;
      }
      case 'switch': {
        const v = this.eval(s.e, env, self, cls);
        let hit = s.cases.findIndex(c => c.pats.some((p, i) => p !== 'default' && this.match(v, p, env, self, cls) && (!c.guards?.[i] || this.truthy(this.eval(c.guards[i]!, env, self, cls)))));
        if (hit < 0) hit = s.cases.findIndex(c => c.pats.includes('default'));
        if (hit < 0) return;
        try { this.execBlock(s.cases[hit].body, new Env(env), self, cls, res); }
        catch (e) { if (!(e instanceof BreakSig)) throw e; }
        return;
      }
    }
  }

  truthy(v: any): boolean {
    if (typeof v === 'boolean') return v;
    throw new Unsup(`a condition that isn't true or false (${typeof v})`);
  }
  iter(v: any): any[] {
    if (Array.isArray(v)) return v;
    if (typeof v === 'string') return [...v];
    if (v instanceof Map) return [...v.entries()].map(([k, x]) => new Rec('KeyValuePair', [], {}, { Key: k, Value: x }));
    if (v instanceof Set) return [...v];
    if (v && typeof v === 'object' && Array.isArray(v.__list)) return v.__list;
    throw new Unsup(`a loop over something that isn't a list`);
  }

  // ---- expressions ----
  eval(e: Expr, env: Env, self: any, cls: ClassInfo | null, discard = false): any {
    switch (e.t) {
      case 'lit': return (e as any).real ? new Number(e.v) : e.v && typeof e.v === 'object' && 'char' in e.v ? e.v.char : e.v;
      case 'istr': {
        let s = '';
        let fi = 0;
        for (const p of e.parts) {
          if (typeof p === 'string') { s += p; continue; }
          const fmt = e.fmts[fi++] ?? '';
          s += this.format(this.eval(p, env, self, cls), fmt);
        }
        return s;
      }
      case 'id': return this.lookup(e.name, env, self, cls);
      case 'mem': {
        const o = this.evalTarget(e.o, env, self, cls);
        if (o == null && (e.safe || safeChain(e.o))) return null;
        return this.member(o, e.name);
      }
      case 'call': return this.call(e, env, self, cls, discard);
      case 'new': return this.construct(e, env, self, cls);
      case 'arr': { const el = e.elem ?? elemType(this.expect); return e.items.map(x => this.withType(el, () => this.eval(x, env, self, cls))); }
      case 'idx': {
        const o = this.eval(e.o, env, self, cls);
        if (o == null && e.safe) return null;
        const k = e.args.map(a => this.eval(a, env, self, cls));
        return this.index(o, k[0]);
      }
      case 'bin': return this.binary(e, env, self, cls);
      case 'un': {
        if (e.op === '++' || e.op === '--') { const v = this.eval(e.a, env, self, cls) + (e.op === '++' ? 1 : -1); this.assignTo(e.a, v, env, self, cls); return v; }
        const v = this.eval(e.a, env, self, cls);
        if (e.op === '!') return !this.truthy(v);
        if (e.op === '-') return v instanceof Number ? new Number(-v) : -this.num(v);
        if (e.op === '+') return v;
        throw new Unsup(`operator ${e.op}`);
      }
      case 'post': { const v = this.eval(e.a, env, self, cls); this.assignTo(e.a, v + (e.op === '++' ? 1 : -1), env, self, cls); return v; }
      case 'cond': return this.truthy(this.eval(e.c, env, self, cls)) ? this.eval(e.a, env, self, cls) : this.eval(e.b, env, self, cls);
      case 'lambda': return new Closure(e.params, e.body, env, self, cls);
      case 'tuple': return new Tuple(e.items.map(x => this.eval(x, env, self, cls)), e.names);
      case 'assign': {
        if (e.op === '=') { const v = this.eval(e.v, env, self, cls); this.assignTo(e.target, v, env, self, cls); return v; }
        if (e.op === '??=') { const cur = this.eval(e.target, env, self, cls); if (cur != null) return cur; const v = this.eval(e.v, env, self, cls); this.assignTo(e.target, v, env, self, cls); return v; }
        if ((e.op === '+=' || e.op === '-=') && e.target.t === 'mem') {
          const path = dotted(e.target);
          if (path && /(^|\.)Events\.On|\.On[A-Z]\w*$/.test(path) && (e.v.t === 'lambda' || e.v.t === 'id' || e.v.t === 'mem')) throw new Unsup(`a game event handler (${path.split('.').slice(-2).join('.')})`);
        }
        const cur = this.eval(e.target, env, self, cls), v = this.eval(e.v, env, self, cls);
        const op = e.op.slice(0, -1);
        const r = this.arith(op, cur, v);
        this.assignTo(e.target, r, env, self, cls);
        return r;
      }
      case 'is': return this.match(this.eval(e.a, env, self, cls), e.pat, env, self, cls);
      case 'cast': {
        const v = this.eval(e.a, env, self, cls);
        if (['int', 'long', 'short'].includes(e.type)) return Math.trunc(this.num(v));
        if (['float', 'double', 'decimal'].includes(e.type)) return new Number(this.num(v));
        if (e.type === 'string' || e.type === 'object' || e.type === 'bool') return v;
        return v;
      }
      case 'switch': {
        const v = this.eval(e.a, env, self, cls);
        for (const arm of e.arms) {
          const e2 = new Env(env);
          if (this.match(v, arm.pat, e2, self, cls) && (!arm.when || this.truthy(this.eval(arm.when, e2, self, cls)))) return this.eval(arm.v, e2, self, cls);
        }
        throw new Unsup('a switch with no matching case');
      }
      case 'throw': throw new ThrowSig(null);
      case 'decl': return null;
      case 'hat': return { hat: this.num(this.eval(e.a, env, self, cls)) };
      case 'range': return { range: [e.a ? this.eval(e.a, env, self, cls) : null, e.b ? this.eval(e.b, env, self, cls) : null] };
      case 'typeof': return new TypeRef(e.type);
      case 'default': return null;
      case 'unsup': throw new Unsup(e.what);
    }
  }

  evalTarget(e: Expr, env: Env, self: any, cls: ClassInfo | null): any {
    // A name that is a class (Talk.Romus) or namespace part (System.IO.File) resolves to a type reference.
    if (e.t === 'id' && e.name === 'this') return self;
    if (e.t === 'id' && !env.get(e.name) && !this.hasMember(cls, e.name) && !(self instanceof Instance && (this.hasMember(self.cls, e.name) || self.fields.has(e.name)))) {
      const c = this.findClass(e.name, cls);
      if (c) return new TypeRef(c.name);
      return new TypeRef(e.name);
    }
    if (e.t === 'id') { const b = env.get(e.name); if (b?.v instanceof Poison) throw new Unsup(`${e.name}, which needed the game`); }
    if (e.t === 'mem') {
      const o = this.evalTarget(e.o, env, self, cls);
      if (o instanceof TypeRef) {
        const nested = this.classes.get(`${o.name}.${e.name}`) ?? (this.classes.has(o.name) ? undefined : this.classes.get(e.name));
        if (nested && !this.classes.get(o.name)?.members.has(e.name)) return new TypeRef(nested.name);
        if (!this.classes.has(o.name)) {
          // namespace path or an outside type: keep the qualified name
          const known = this.classes.get(o.name);
          if (!known) return this.member(o, e.name, true);
        }
      }
      if (o == null && e.safe) return null;
      return this.member(o, e.name);
    }
    return this.eval(e, env, self, cls);
  }

  isLocal(name: string, env: Env, self: any, cls: ClassInfo | null) { return !!env.get(name) || this.hasMember(cls, name) || (self instanceof Instance && this.hasMember(self.cls, name)); }
  hasMember(cls: ClassInfo | null, name: string): boolean {
    for (let c = cls; c; c = c.outer ? this.classes.get(c.outer) ?? null : null) if (c.members.has(name)) return true;
    return false;
  }
  findClass(name: string, cls: ClassInfo | null): ClassInfo | undefined {
    if (cls) { const n = this.classes.get(`${cls.name}.${name}`); if (n) return n; if (cls.outer) { const o = this.classes.get(`${cls.outer}.${name}`); if (o) return o; } }
    return this.classes.get(name);
  }

  lookup(name: string, env: Env, self: any, cls: ClassInfo | null): any {
    const v = env.get(name);
    if (v) { if (v.v instanceof Poison) throw new Unsup(`${name}, which needed the game`); return v.v; }
    if (name === 'this') return self;
    if (self instanceof Instance) {
      if (self.fields.has(name)) return self.fields.get(name);
      const m = this.findMember(self.cls, name);
      if (m) return this.memberValue(self.cls, m, self);
    }
    // class members (own, outer classes), then using static
    for (let c = cls; c; c = c.outer ? this.classes.get(c.outer) ?? null : null) {
      if (c.members.has(name)) return this.memberValue(c, c.members.get(name)!, null);
    }
    for (const u of cls?.usingStatic ?? []) {
      const c = this.classes.get(u);
      if (c?.members.has(name)) return this.memberValue(c, c.members.get(name)!, null);
    }
    const c = this.findClass(name, cls);
    if (c) return new TypeRef(c.name);
    return new TypeRef(name);
  }

  findMember(c: ClassInfo, name: string): Member[] | undefined { return c.members.get(name); }

  /** A member's value: a field or property is read; a method group becomes a callable. */
  memberValue(c: ClassInfo, ms: Member[], self: any): any {
    const m = ms[0];
    if (m.kind === 'method') return new Native(`${c.name}.${m.name}`, (args, named) => this.callMethod(c, ms, self, args, named, false));
    if (m.kind === 'field') {
      if (!m.isStatic && self instanceof Instance) return self.fields.get(m.name);
      const key = `${c.name}.${m.name}`;
      let s = this.statics.get(key);
      if (s?.state === 'done') return s.v;
      if (s?.state === 'busy') throw new Unsup(`a field that needs itself (${key})`);
      s = { v: null, state: 'busy' };
      this.statics.set(key, s);
      const saved = this.where;
      this.where = { file: m.file, cls: c.name, method: m.name };
      try {
        s.v = m.init ? this.withType(m.type, () => this.eval(m.init!, new Env(null), null, c)) : defaultOf(m.type);
        s.state = 'done';
      } catch (e) { this.statics.delete(key); throw e; }
      finally { this.where = saved; }
      return s.v;
    }
    if (m.kind === 'prop') {
      if (m.getter) {
        const saved = this.where;
        this.where = { file: m.file, cls: c.name, method: m.name };
        try {
          if (Array.isArray(m.getter)) {
            try { this.execBlock(m.getter as Stmt[], new Env(null), self, c, false); } catch (e) { if (e instanceof ReturnSig) return e.v; throw e; }
            return null;
          }
          return this.eval(m.getter as Expr, new Env(null), self, c);
        } finally { this.where = saved; }
      }
      const key = `${c.name}.${m.name}`;
      const s = this.statics.get(key);
      if (s) return s.v;
      if (m.init) { const v = this.withType(m.type, () => this.eval(m.init!, new Env(null), null, c)); this.statics.set(key, { v, state: 'done' }); return v; }
      throw new Unsup(`the property ${key}, set at run time`);
    }
    throw new Unsup(`member ${m.name}`);
  }

  callMethod(c: ClassInfo, ms: Member[], self: any, args: any[], named: Record<string, any>, resilient: boolean): any {
    const n = args.length;
    const m = ms.find(x => x.kind === 'method' && this.fits(x.params ?? [], n, named)) ?? ms.find(x => x.kind === 'method');
    if (!m) throw new Unsup(`${c.name}.${ms[0].name}`);
    return this.invoke(m, c, self, args, named, resilient);
  }
  fits(params: Param[], n: number, named: Record<string, any>) {
    const req = params.filter(p => !p.def && !p.params && !(p.name in named)).length;
    return n >= req && (n <= params.length || params.some(p => p.params));
  }

  member(o: any, name: string, quiet = false): any {
    if (o instanceof TypeRef) {
      const ic = this.intercepts[`${o.name}.${name}`];
      if (ic) return new Native(`${o.name}.${name}`, (a, n) => ic(a, n, this));
      const c = this.classes.get(o.name);
      if (c) {
        if (c.enumValues?.includes(name)) return new EnumVal(c.name, name);
        const ms = c.members.get(name);
        if (ms) return this.memberValue(c, ms, null);
        const nested = this.classes.get(`${c.name}.${name}`);
        if (nested) return new TypeRef(nested.name);
        throw new Unsup(`${o.name}.${name}`);
      }
      const b = builtinStatic(o.name, name);
      if (b !== undefined) return b;
      if (/^(char|Char|string|String|Math|Mathf|int)$/.test(o.name)) return new Native(`${o.name}.${name}`, a => { const r = builtinStaticCall(o.name, name, a, this); if (r === NONE) throw new Unsup(`${o.name}.${name}`); return r; });
      if (quiet) return new TypeRef(`${o.name}.${name}`);
      // an enum of the game: keep its name (e.g. ConversationType.SecurityAndOrder)
      if (/^[A-Z]/.test(name) && /^[A-Z]/.test(o.name.split('.').at(-1)!) && !/^(Variables|GameState|Lua|Managers|Singleton)/.test(o.name)) return new EnumVal(o.name, name);
      throw new Unsup(`${o.name}.${name}`);
    }
    if (o instanceof Instance) {
      if (o.fields.has(name)) return o.fields.get(name);
      const ms = o.cls.members.get(name);
      if (ms) return this.memberValue(o.cls, ms, o);
      throw new Unsup(`${o.cls.name}.${name}`);
    }
    if (o instanceof Tuple) {
      const i = o.names.indexOf(name);
      if (i >= 0) return o.items[i];
      const m = /^Item(\d+)$/.exec(name);
      if (m) return o.items[+m[1] - 1];
      throw new Unsup(`tuple field ${name}`);
    }
    if (o instanceof Rec) {
      if (name in o.props) return o.props[name];
      if (name in o.named) return o.named[name];
      const stub = o.props.__methods?.[name];
      if (stub) return stub;
      throw new Unsup(`${o.type}.${name}`);
    }
    if (o && typeof o === 'object' && '__obj' in o) {
      const v = o.__obj[name];
      if (v === undefined) throw new Unsup(`.${name}`);
      return v;
    }
    return builtinMember(o, name, this);
  }

  index(o: any, k: any): any {
    if (typeof o === 'string' || Array.isArray(o)) {
      if (k && typeof k === 'object' && 'hat' in k) return o[o.length - k.hat];
      if (k && typeof k === 'object' && 'range' in k) { const [a, b] = k.range; const res = o.slice(a ?? 0, b == null ? undefined : b); return res; }
      if (typeof k !== 'number' || k < 0 || k >= o.length) throw new Unsup('an index out of range');
      return o[k];
    }
    if (o instanceof Map) { if (!o.has(k)) throw new Unsup(`a missing key ${k}`); return o.get(k); }
    throw new Unsup('an index into something that is not a list');
  }

  assignTo(t: Expr, v: any, env: Env, self: any, cls: ClassInfo | null) {
    if (t.t === 'id') {
      const b = env.get(t.name);
      if (b) { b.v = v; return; }
      if (self instanceof Instance && (self.fields.has(t.name) || self.cls.members.has(t.name))) { self.fields.set(t.name, v); return; }
      for (let c = cls; c; c = c.outer ? this.classes.get(c.outer) ?? null : null) {
        if (c.members.has(t.name)) { this.statics.set(`${c.name}.${t.name}`, { v, state: 'done' }); return; }
      }
      throw new Unsup(`an assignment to ${t.name}`);
    }
    if (t.t === 'mem') {
      const o = this.evalTarget(t.o, env, self, cls);
      if (o instanceof Instance) { o.fields.set(t.name, v); return; }
      if (o instanceof Rec) { o.props[t.name] = v; return; }
      if (o instanceof TypeRef && this.classes.has(o.name)) { this.statics.set(`${o.name}.${t.name}`, { v, state: 'done' }); return; }
      throw new Unsup(`an assignment to .${t.name}`);
    }
    if (t.t === 'idx') {
      const o = this.eval(t.o, env, self, cls);
      const k = this.eval(t.args[0], env, self, cls);
      if (o instanceof Map) { o.set(k, v); return; }
      if (Array.isArray(o)) { if (k && typeof k === 'object' && 'hat' in k) o[o.length - k.hat] = v; else o[k] = v; return; }
      throw new Unsup('an indexed assignment');
    }
    if (t.t === 'tuple') { const items = v instanceof Tuple ? v.items : v; t.items.forEach((x, i) => !(x.t === 'id' && x.name === '_') && this.assignTo(x, items[i], env, self, cls)); return; }
    throw new Unsup('an assignment');
  }

  num(v: any): number { if (typeof v === 'number') return v; if (v instanceof Number) return v.valueOf(); throw new Unsup(`arithmetic on ${typeof v}`); }
  arith(op: string, a: any, b: any): any {
    if (op === '+') {
      if (typeof a === 'string' || typeof b === 'string') return this.str(a) + this.str(b);
      const r = this.num(a) + this.num(b);
      return a instanceof Number || b instanceof Number ? new Number(r) : r;
    }
    // A real number (float, double) is a boxed Number: whole-number arithmetic (int / int) truncates, real does not.
    const real = a instanceof Number || b instanceof Number;
    const out = (r: number) => real ? new Number(r) : r;
    if (op === '-') return out(this.num(a) - this.num(b));
    if (op === '*') return out(this.num(a) * this.num(b));
    if (op === '/') { const r = this.num(a) / this.num(b); return real || !Number.isInteger(this.num(a)) || !Number.isInteger(this.num(b)) ? out(r) : Math.trunc(r); }
    if (op === '%') return out(this.num(a) % this.num(b));
    if (op === '|') return typeof a === 'boolean' ? a || b : a | b;
    if (op === '<<') return this.num(a) << this.num(b);
    if (op === '>>') return this.num(a) >> this.num(b);
    if (op === '^') return typeof a === 'boolean' ? a !== b : a ^ b;
    if (op === '&') return typeof a === 'boolean' ? a && b : a & b;
    throw new Unsup(`operator ${op}`);
  }
  binary(e: Extract<Expr, { t: 'bin' }>, env: Env, self: any, cls: ClassInfo | null): any {
    if (e.op === '&&') return this.truthy(this.eval(e.a, env, self, cls)) && this.truthy(this.eval(e.b, env, self, cls));
    if (e.op === '||') return this.truthy(this.eval(e.a, env, self, cls)) || this.truthy(this.eval(e.b, env, self, cls));
    if (e.op === '??') { const a = this.eval(e.a, env, self, cls); return a ?? this.eval(e.b, env, self, cls); }
    const a = this.eval(e.a, env, self, cls), b = this.eval(e.b, env, self, cls);
    switch (e.op) {
      case '==': return this.eq(a, b);
      case '!=': return !this.eq(a, b);
      case '<': return this.num(a) < this.num(b);
      case '>': return this.num(a) > this.num(b);
      case '<=': return this.num(a) <= this.num(b);
      case '>=': return this.num(a) >= this.num(b);
      default: return this.arith(e.op, a, b);
    }
  }
  eq(a: any, b: any): boolean {
    if (a instanceof Number) a = a.valueOf();
    if (b instanceof Number) b = b.valueOf();
    if (a instanceof EnumVal && b instanceof EnumVal) return a.type.split('.').at(-1) === b.type.split('.').at(-1) && a.name === b.name;
    return a === b;
  }
  str(v: any): string {
    if (v == null) return '';
    if (typeof v === 'string') return v;
    if (typeof v === 'number' || v instanceof Number) return String(+v);
    if (typeof v === 'boolean') return v ? 'True' : 'False';
    if (v instanceof EnumVal) return v.name;
    throw new Unsup(`text from a ${v?.constructor?.name ?? typeof v}${v instanceof TypeRef ? ' ' + v.name : v instanceof Rec ? ' ' + v.type : ''}`);
  }
  format(v: any, fmt: string): string {
    if (!fmt) return this.str(v);
    if (v instanceof Number) v = v.valueOf();
    if (typeof v === 'number') {
      if (/^0(\.0+)?$/.test(fmt)) return v.toFixed((fmt.split('.')[1] ?? '').length);
      if (/^[NF]\d$/i.test(fmt)) return v.toFixed(+fmt[1]);
      if (/^D\d$/i.test(fmt)) return String(Math.trunc(v)).padStart(+fmt[1], '0');
      if (/^X\d*$/i.test(fmt)) return v.toString(16).toUpperCase().padStart(+(fmt.slice(1) || 0), '0');
    }
    throw new Unsup(`the format {:${fmt}}`);
  }

  match(v: any, p: Pattern, env: Env, self: any, cls: ClassInfo | null): boolean {
    switch (p.p) {
      case 'any': return true;
      case 'null': return v == null;
      case 'const': return this.eq(v, this.eval(p.v, env, self, cls));
      case 'or': return this.match(v, p.a, env, self, cls) || this.match(v, p.b, env, self, cls);
      case 'and': return this.match(v, p.a, env, self, cls) && this.match(v, p.b, env, self, cls);
      case 'not': return !this.match(v, p.a, env, self, cls);
      case 'rel': { const x = this.num(this.eval(p.v, env, self, cls)); const y = this.num(v); return p.op === '<' ? y < x : p.op === '>' ? y > x : p.op === '<=' ? y <= x : y >= x; }
      case 'tuple': { const items = v instanceof Tuple ? v.items : null; return !!items && p.items.every((q, i) => this.match(items[i], q, env, self, cls)); }
      case 'props': {
        if (v == null) return false;
        const ok = p.props.every(q => this.match(q.path.reduce((o, k) => o == null ? null : this.member(o, k), v), q.pat, env, self, cls));
        if (ok && p.name) env.def(p.name, v);
        return ok;
      }
      case 'type': {
        if (v == null) return false;
        const ok = p.type === 'object' || (p.type.endsWith('[]') && Array.isArray(v)) || (p.type === 'string' && typeof v === 'string') || (p.type === 'int' && typeof v === 'number') || (p.type === 'bool' && typeof v === 'boolean')
          || (v instanceof Instance && v.cls.name === p.type) || (v instanceof Rec && v.type === p.type);
        if (ok && p.name) env.def(p.name, v);
        return ok;
      }
    }
  }

  // ---- calls ----
  evalArgs(args: Arg[], env: Env, self: any, cls: ClassInfo | null): { pos: any[]; named: Record<string, any>; outs: [number, Expr][] } {
    const pos: any[] = [], named: Record<string, any> = {}, outs: [number, Expr][] = [];
    args.forEach((a, i) => {
      if (a.ref === 'out' || a.ref === 'ref') {
        outs.push([i, a.v]);
        // the caller's variable (declared here for "out var x"), passed as a cell the callee's parameter shares
        let cell: { v: any } | undefined;
        if (a.v.t === 'decl') { if (a.v.name !== '_') { env.def(a.v.name, null); cell = env.get(a.v.name); } else cell = { v: null }; }
        else if (a.v.t === 'id') cell = env.get(a.v.name);
        const v = cell ? new Cell(cell) : null;
        if (a.name) named[a.name] = v; else pos.push(v);
        return;
      }
      const v = this.eval(a.v, env, self, cls);
      if (a.name) named[a.name] = v; else pos.push(v);
    });
    return { pos, named, outs };
  }

  call(e: Extract<Expr, { t: 'call' }>, env: Env, self: any, cls: ClassInfo | null, discard: boolean): any {
    // a call by a dotted path an interception names ("Core.Log.Msg" by its last two parts "Log.Msg")
    const path = dotted(e.f);
    if (path && path.includes('.')) {
      const parts = path.split('.');
      for (let i = 0; i < parts.length - 1; i++) {
        const k = parts.slice(i).join('.');
        const ic = this.intercepts[k];
        if (ic && !(i === parts.length - 2 && this.isLocal(parts[i], env, self, cls))) { const { pos, named } = this.evalArgs(e.args, env, self, cls); return ic(pos, named, this); }
      }
    }
    // method call on a target: o.M(args)
    if (e.f.t === 'mem') {
      const o = this.evalTarget(e.f.o, env, self, cls);
      if (o == null && (e.f.safe || safeChain(e.f.o))) return null;
      const name = e.f.name;
      const { pos, named, outs } = this.evalArgs(e.args, env, self, cls);
      const source = (o instanceof TypeRef && this.classes.has(o.name)) || o instanceof Instance;
      if (outs.length && !source) {
        let found: boolean, value: any;
        if (name === 'TryGetValue' && o instanceof Map) { found = o.has(pos[0]); value = found ? o.get(pos[0]) : null; }
        else if (name === 'TryParse' && o instanceof TypeRef && /^(int|Int32)$/.test(o.name)) { const n = Number(this.str(pos[0])); found = Number.isInteger(n) && this.str(pos[0]).trim() !== ''; value = found ? n : 0; }
        else if (name === 'TryParse' && o instanceof TypeRef && /(^|\.)Enum$/.test(o.name)) {
          const out = outs[0][1];
          const type = (e.generic ?? (out.t === 'decl' ? out.type : '') ?? '').replace(/^<|>$/g, '').split('.').at(-1)!;
          const en = this.classes.get(type);
          if (!en?.enumValues) throw new Unsup(`Enum.TryParse of ${type}`);
          const txt = this.str(pos[0]);
          found = en.enumValues.includes(txt);
          value = found ? new EnumVal(en.name, txt) : new EnumVal(en.name, en.enumValues[0]);
        }
        else throw new Unsup(`${name}(out ...)`);
        const [i, target] = outs[0];
        const cell = (e.args[i].name ? named[e.args[i].name!] : pos[i]) as Cell | null;
        if (cell) cell.c.v = value; else if (target.t !== 'decl') this.assignTo(target, value, env, self, cls);
        return found;
      }
      if (o instanceof TypeRef) {
        const ic = this.intercepts[`${o.name}.${name}`] ?? this.intercepts[`*.${name}`];
        if (ic) return ic(pos, named, this);
        const c = this.classes.get(o.name);
        if (c) {
          const ms = c.members.get(name);
          if (ms && ms[0].kind === 'method') return this.callMethod(c, ms, null, pos, named, discard);
          if (ms) return this.apply(this.memberValue(c, ms, null), pos, named, discard);
          throw new Unsup(`${o.name}.${name}()`);
        }
        if (o.name.endsWith('Enum') && name === 'GetValues' && e.generic) {
          const en = this.classes.get(e.generic.replace(/^<|>$/g, '').split('.').at(-1)!);
          if (en?.enumValues) return en.enumValues.map(v => new EnumVal(en.name, v));
        }
        const b = builtinStaticCall(o.name, name, pos, this);
        if (b !== NONE) return b;
        throw new Unsup(`${o.name}.${name}()`);
      }
      if (o instanceof Instance) {
        const ms = o.cls.members.get(name);
        if (ms && ms[0].kind === 'method') return this.callMethod(o.cls, ms, o, pos, named, discard);
        if (o.fields.has(name)) return this.apply(o.fields.get(name), pos, named, discard);
        throw new Unsup(`${o.cls.name}.${name}()`);
      }
      if (o instanceof Rec) {
        const stub = o.props.__methods?.[name];
        if (stub) return this.apply(stub, pos, named, discard);
        throw new Unsup(`${o.type}.${name}()`);
      }
      if (o && typeof o === 'object' && '__obj' in o && typeof o.__obj[name] === 'function') return o.__obj[name](pos, named);
      return builtinCall(o, name, pos, this, e.generic);
    }
    const { pos, named, outs } = this.evalArgs(e.args, env, self, cls);
    if (outs.length && pos.concat(Object.values(named)).some(x => x instanceof Cell) === false) throw new Unsup('a call with out arguments');
    if (e.f.t === 'id') {
      const name = e.f.name;
      const local = env.get(name);
      if (local) { if (local.v instanceof Poison) throw new Unsup(`${name}, which needed the game`); return this.apply(local.v, pos, named, discard); }
      if (self instanceof Instance) {
        const ic = this.intercepts[`${self.cls.name}.${name}`];
        if (ic) return ic(pos, named, this);
        const ms = self.cls.members.get(name);
        if (ms && ms[0].kind === 'method') return this.callMethod(self.cls, ms, self, pos, named, discard);
      }
      for (let c = cls; c; c = c.outer ? this.classes.get(c.outer) ?? null : null) {
        const ic = this.intercepts[`${c.name}.${name}`];
        if (ic) return ic(pos, named, this);
        const ms = c.members.get(name);
        if (ms && ms[0].kind === 'method') return this.callMethod(c, ms, null, pos, named, discard);
      }
      for (const u of cls?.usingStatic ?? []) {
        const ic = this.intercepts[`${u}.${name}`];
        if (ic) return ic(pos, named, this);
        const c = this.classes.get(u);
        const ms = c?.members.get(name);
        if (c && ms && ms[0].kind === 'method') return this.callMethod(c, ms, null, pos, named, discard);
      }
      throw new Unsup(`${name}()`);
    }
    return this.apply(this.eval(e.f, env, self, cls), pos, named, discard);
  }

  apply(f: any, args: any[], named: Record<string, any> = {}, resilient = false): any {
    if (f instanceof Native) return f.fn(args, named);
    if (f instanceof Closure) {
      const env = new Env(f.env);
      env.def('$ret', null);
      f.params.forEach((p, i) => env.def(p, i === f.rest ? (args.length - i === 1 && Array.isArray(args[i]) ? args[i] : args.slice(i))
        : p in named ? named[p] : i < args.length ? args[i] : f.defs[i] ? this.eval(f.defs[i]!, env, f.self, f.cls) : null));
      if (!Array.isArray(f.body)) return this.eval(f.body as Expr, env, f.self, f.cls);
      try { this.execBlock(f.body as Stmt[], env, f.self, f.cls, resilient || f.isVoid); } catch (e) { if (e instanceof ReturnSig) return e.v; throw e; }
      return null;
    }
    if (typeof f === 'function') return f(args, named);
    throw new Unsup('a call of something that is not a function');
  }

  construct(e: Extract<Expr, { t: 'new' }>, env: Env, self: any, cls: ClassInfo | null): any {
    const { pos, named } = this.evalArgs(e.args, env, self, cls);
    let type = e.type.replace(/<.*$/, '');
    if (type === '?' && this.expect) type = this.expect.replace(/<.*$/, '').replace(/\?$/, '');
    if (type === '?' || type === 'void') return new Rec('?', pos, named);
    const simple = type.split('.').at(-1)!;
    let obj: any;
    const hook = this.newHooks[simple];
    if (hook) obj = hook(pos, named);
    else if (['List', 'HashSet', 'string', 'Dictionary', 'SortedDictionary', 'Queue', 'Stack', 'StringBuilder', 'Random'].includes(simple)) {
      if (simple === 'List' || simple === 'Queue' || simple === 'Stack') {
        obj = Array.isArray(pos[0]) ? [...pos[0]] : [];
        const full = e.type === '?' ? this.expect : e.type;
        // the element type: names a tuple's items, and makes a target-typed "new(...)" added later (List.Add)
        const el = full && full.includes('<') ? full.slice(full.indexOf('<') + 1, full.lastIndexOf('>')) : null;
        if (el) Object.defineProperty(obj, '__elem', { value: el, enumerable: false });
      }
      else if (simple === 'HashSet') obj = new Set(Array.isArray(pos[0]) ? pos[0] : []);
      else if (simple === 'StringBuilder') { let s = typeof pos[0] === 'string' ? pos[0] : ''; const sb = { __obj: { Append: (a: any[]) => { s += this.str(a[0]); return sb; }, AppendLine: (a: any[]) => { s += (a.length ? this.str(a[0]) : '') + '\n'; return sb; }, ToString: () => s, Length: 0 } }; Object.defineProperty(sb.__obj, 'Length', { get: () => s.length }); obj = sb; }
      else if (simple === 'Random') throw new Unsup('random numbers');
      else if (simple === 'string') obj = (Array.isArray(pos[0]) ? pos[0] : []).join('');
      else obj = new CsMap();
    } else if (type === '$anon') {
      obj = new Rec('anon', [], {}, Object.fromEntries((e.initObj ?? []).map(([k, v]) => [k, this.eval(v, env, self, cls)])));
      return obj;
    } else {
      const c = this.findClass(simple, cls);
      if (c && !c.enumValues) {
        obj = new Instance(c);
        // field initialisers, then the constructor
        for (const [, ms] of c.members) for (const m of ms) if ((m.kind === 'field' || (m.kind === 'prop' && !m.getter)) && !m.isStatic && !m.isConst)
          obj.fields.set(m.name, m.init ? this.withType(m.type, () => this.eval(m.init!, new Env(null), obj, c)) : defaultOf(m.type));
        const ctor = (c.members.get(c.name) ?? []).filter(m => m.kind === 'ctor').find(m => this.fits(m.params ?? [], pos.length, named));
        if (ctor) this.invoke(ctor, c, obj, pos, named, false);
      } else if (type.endsWith('[]')) {
        obj = new Array(this.num(pos[0])).fill(null);
      } else {
        obj = new Rec(simple, pos, named);
      }
    }
    if (e.init) {
      const el = elemType(e.type === '?' ? this.expect : e.type);
      const items = e.init.map(x => this.withType(el, () => this.eval(x, env, self, cls)));
      if (obj instanceof Map) for (const it of items) { const kv = it instanceof Tuple ? it.items : it; obj.set(kv[0], kv[1]); }
      else if (obj instanceof Set) for (const it of items) obj.add(it);
      else if (Array.isArray(obj)) obj.push(...items.map(x => nameTuples(x, (obj as any).__elem ?? null)));
      else if (obj instanceof Rec) obj.props.__items = items;
    }
    if (e.initObj) {
      for (const [k, v] of e.initObj) {
        const val = this.eval(v, env, self, cls);
        if (obj instanceof Instance) obj.fields.set(k, val);
        else if (obj instanceof Rec) obj.props[k] = val;
      }
    }
    return obj;
  }
}

const NONE = Symbol('none');
/** A C# dictionary: tuple and enum keys compare by value, as in .NET. */
export class CsMap extends Map<any, any> {
  orig?: Map<any, any>;
  static norm(k: any): any {
    if (k instanceof Tuple) return '\u0000T(' + k.items.map(CsMap.norm).join('\u0001') + ')';
    if (k instanceof EnumVal) return `\u0000E${k.type.split('.').at(-1)}.${k.name}`;
    return k;
  }
  set(k: any, v: any) { (this.orig ??= new Map()).set(CsMap.norm(k), k); return super.set(CsMap.norm(k), v); }
  get(k: any) { return super.get(CsMap.norm(k)); }
  has(k: any) { return super.has(CsMap.norm(k)); }
  delete(k: any) { this.orig?.delete(CsMap.norm(k)); return super.delete(CsMap.norm(k)); }
  *entries(): MapIterator<[any, any]> { for (const [n, v] of super.entries()) yield [this.orig?.get(n) ?? n, v]; }
  *keys(): MapIterator<any> { for (const [k] of this.entries()) yield k; }
  [Symbol.iterator]() { return this.entries(); }
}
/** C#'s a?.b.c(): a null from a ?. ends the whole chain. */
function safeChain(e: Expr): boolean {
  for (let x: any = e; x;) {
    if ((x.t === 'mem' || x.t === 'idx') && x.safe) return true;
    x = x.t === 'mem' || x.t === 'idx' ? x.o : x.t === 'call' ? x.f : null;
  }
  return false;
}
function defaultOf(type: string | undefined): any {
  if (!type) return null;
  if (/^(int|long|short|float|double|decimal|byte)$/.test(type)) return 0;
  if (type === 'bool') return false;
  return null;
}
function hasYield(stmts: Stmt[]): boolean {
  const walk = (s: any): boolean => {
    if (!s || typeof s !== 'object') return false;
    if (s.t === 'yield') return true;
    if (s.t === 'fn' || s.t === 'lambda') return false;
    for (const v of Object.values(s)) if (Array.isArray(v) ? v.some(walk) : walk(v)) return true;
    return false;
  };
  return stmts.some(walk);
}
/** The element type of a collection type: "List<Decree>" or "Decree[]" -> "Decree". */
export function elemType(type: string | null): string | null {
  if (!type) return null;
  if (type.endsWith('[]')) return type.slice(0, -2);
  const m = /^(?:[\w.]+\.)?(List|HashSet|IEnumerable|IReadOnlyList|Queue|Stack|ICollection|IList)<(.+)>$/.exec(type);
  return m ? m[2] : null;
}
/** Names a tuple (or a list of tuples) after its declared type "(string Who, string Say)[]". */
function nameTuples(v: any, type: string | null): any {
  if (!type || !type.includes('(')) return v;
  const m = /\(([^()]*)\)/.exec(type);
  if (!m) return v;
  const names = m[1].split(',').map(p => p.trim().split(/\s+/)[1] ?? null);
  if (!names.some(Boolean)) return v;
  const name = (x: any) => { if (x instanceof Tuple) x.names = x.names.map((n, i) => n ?? names[i] ?? null); return x; };
  if (Array.isArray(v)) v.forEach(name); else name(v);
  return v;
}
function dotted(e: Expr): string | null {
  if (e.t === 'id') return e.name;
  if (e.t === 'mem') { const o = dotted(e.o); return o ? `${o}.${e.name}` : null; }
  return null;
}

function builtinStatic(type: string, name: string): any {
  const t = type.split('.').at(-1);
  if ((t === 'string' || t === 'String') && name === 'Empty') return '';
  if ((t === 'int' || t === 'Int32') && name === 'MaxValue') return 2147483647;
  if ((t === 'int' || t === 'Int32') && name === 'MinValue') return -2147483648;
  if (t === 'Math' && name === 'PI') return Math.PI;
  if (t === 'StringComparer' || t === 'StringComparison') return new EnumVal(t, name);
  if (t === 'Environment' && name === 'NewLine') return '\n';
  return undefined;
}

function builtinStaticCall(type: string, name: string, a: any[], it: Interp): any {
  const t = type.split('.').at(-1);
  if (t === 'string' || t === 'String') {
    switch (name) {
      case 'Join': { const sep = it.str(a[0]); const items = a.length === 2 && (Array.isArray(a[1]) || a[1] instanceof Set) ? it.iter(a[1]) : a.slice(1); return items.map(x => it.str(x)).join(sep); }
      case 'Concat': { const items = a.length === 1 && Array.isArray(a[0]) ? a[0] : a; return items.map(x => it.str(x)).join(''); }
      case 'IsNullOrEmpty': return a[0] == null || a[0] === '';
      case 'IsNullOrWhiteSpace': return a[0] == null || String(a[0]).trim() === '';
      case 'Format': { const f = it.str(a[0]); return f.replace(/\{(\d+)(?::([^}]*))?\}/g, (_m, i, fm) => it.format(a[+i + 1], fm ?? '')); }
      case 'Equals': return a[0] === a[1];
    }
  }
  if (t === 'Math' || t === 'Mathf' || t === 'MathF') {
    switch (name) {
      case 'Max': return a[0] instanceof Number || a[1] instanceof Number ? new Number(Math.max(it.num(a[0]), it.num(a[1]))) : Math.max(it.num(a[0]), it.num(a[1]));
      case 'Min': return a[0] instanceof Number || a[1] instanceof Number ? new Number(Math.min(it.num(a[0]), it.num(a[1]))) : Math.min(it.num(a[0]), it.num(a[1]));
      case 'Abs': return Math.abs(it.num(a[0]));
      case 'Clamp': return Math.min(Math.max(it.num(a[0]), it.num(a[1])), it.num(a[2]));
      case 'Round': { const x = it.num(a[0]); const f = Math.floor(x), d = x - f; return d > 0.5 || (d === 0.5 && f % 2 !== 0) ? f + 1 : f; }   // .NET: to even
      case 'RoundToInt': return Math.round(it.num(a[0]));
      case 'Sqrt': return new Number(Math.sqrt(it.num(a[0])));
      case 'Pow': return new Number(Math.pow(it.num(a[0]), it.num(a[1])));
      case 'Floor': case 'FloorToInt': return Math.floor(it.num(a[0]));
      case 'Ceiling': case 'CeilToInt': return Math.ceil(it.num(a[0]));
      case 'Sign': return Math.sign(it.num(a[0]));
    }
  }
  if (t === 'char' || t === 'Char') {
    const c = String(a[0] ?? '');
    switch (name) {
      case 'IsUpper': return /\p{Lu}/u.test(c);
      case 'IsLower': return /\p{Ll}/u.test(c);
      case 'IsLetter': return /\p{L}/u.test(c);
      case 'IsDigit': return /[0-9]/.test(c);
      case 'IsWhiteSpace': return /\s/.test(c);
      case 'IsLetterOrDigit': return /[\p{L}0-9]/u.test(c);
      case 'ToUpper': case 'ToUpperInvariant': return c.toUpperCase();
      case 'ToLower': case 'ToLowerInvariant': return c.toLowerCase();
    }
  }
  if ((t === 'int' || t === 'Int32') && name === 'Parse') { const n = parseInt(it.str(a[0]), 10); if (isNaN(n)) throw new Unsup('int.Parse of text'); return n; }
  if (t === 'Array' && name === 'Empty') return [];
  if (t === 'Regex') {
    const re = (flags = '') => new RegExp(it.str(a[1]), flags);
    const m2rec = (m: RegExpExecArray) => new Rec('Match', [], {}, { Value: m[0], Index: m.index, Success: true, Groups: m.map(g => new Rec('Group', [], {}, { Value: g ?? '', Success: g != null })) });
    if (name === 'Matches') return [...it.str(a[0]).matchAll(re('g'))].map(m2rec);
    if (name === 'IsMatch') return re().test(it.str(a[0]));
    if (name === 'Replace') { if (typeof a[2] !== 'string') throw new Unsup('Regex.Replace with a function'); return it.str(a[0]).replace(re('g'), a[2]); }
    if (name === 'Match') { const m = re().exec(it.str(a[0])); return m ? m2rec(m) : new Rec('Match', [], {}, { Success: false, Value: '', Groups: [] }); }
  }
  if (t === 'Array' && name === 'IndexOf') return (a[0] as any[]).findIndex(x => it.eq(x, a[1]));
  if (t === 'Array' && name === 'Exists') return (a[0] as any[]).some(x => it.truthy(it.apply(a[1], [x])));
  if (t === 'Enumerable') {
    if (name === 'Range') return Array.from({ length: it.num(a[1]) }, (_, i) => it.num(a[0]) + i);
    if (name === 'Repeat') return Array.from({ length: it.num(a[1]) }, () => a[0]);
    if (name === 'Empty') return [];
  }
  return NONE;
}

function builtinMember(o: any, name: string, it: Interp): any {
  // Nullable<T>: a value that is there
  if ((o instanceof EnumVal || typeof o === 'number' || typeof o === 'boolean' || o instanceof Number) && (name === 'Value' || name === 'HasValue')) return name === 'Value' ? o : true;
  if (typeof o === 'string') {
    if (name === 'Length') return o.length;
  }
  if (Array.isArray(o)) {
    if (name === 'Length' || name === 'Count') return o.length;
  }
  if (o instanceof Map) { if (name === 'Count') return o.size; if (name === 'Keys') return [...o.keys()]; if (name === 'Values') return [...o.values()]; }
  if (o instanceof Set) { if (name === 'Count') return o.size; }
  if ((typeof o === 'string' || Array.isArray(o) || o instanceof Map || o instanceof Set) && /^[A-Z]/.test(name))
    return new Native(`.${name}`, a => builtinCall(o, name, a, it));
  if (o instanceof EnumVal) return new Native(`${o.name}.${name}`, () => { throw new Unsup(`${o.type}.${o.name}.${name}`); });
  if (o instanceof Tuple || o instanceof Rec) return it.member(o, name);
  throw new Unsup(`.${name} of ${o === null ? 'null' : typeof o}`);
}

function builtinCall(o: any, name: string, a: any[], it: Interp, _generic?: string): any {
  const fn = (f: any) => (...xs: any[]) => it.apply(f, xs);
  if (o == null) throw new Unsup(`.${name}() on nothing`);
  if ((o instanceof Closure || o instanceof Native) && name === 'Invoke') return it.apply(o, a);
  if (typeof o === 'string') {
    const s = o;
    switch (name) {
      case 'Replace': return s.split(it.str(a[0])).join(it.str(a[1]));
      case 'Contains': return s.includes(it.str(a[0]));
      case 'StartsWith': return s.startsWith(it.str(a[0]));
      case 'EndsWith': return s.endsWith(it.str(a[0]));
      case 'Trim': return a.length ? trimChars(s, a, true, true) : s.trim();
      case 'TrimEnd': return a.length ? trimChars(s, a, false, true) : s.trimEnd();
      case 'TrimStart': return a.length ? trimChars(s, a, true, false) : s.trimStart();
      case 'Substring': return a.length > 1 ? s.substr(it.num(a[0]), it.num(a[1])) : s.slice(it.num(a[0]));
      case 'IndexOf': return a.length > 1 && typeof a[1] === 'number' ? s.indexOf(it.str(a[0]), a[1]) : s.indexOf(it.str(a[0]));
      case 'LastIndexOf': return s.lastIndexOf(it.str(a[0]));
      case 'ToLower': case 'ToLowerInvariant': return s.toLowerCase();
      case 'ToUpper': case 'ToUpperInvariant': return s.toUpperCase();
      case 'Split': { const seps = a.filter(x => typeof x === 'string'); const parts = seps.length ? s.split(new RegExp(seps.map(x => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|'))) : s.split(/\s/); const count = a.find(x => typeof x === 'number'); return count && parts.length > count ? [...parts.slice(0, count - 1), parts.slice(count - 1).join(seps[0] ?? ' ')] : parts; }
      case 'ToString': return s;
      case 'Equals': return s === a[0];
      case 'PadLeft': return s.padStart(it.num(a[0]), a[1] ?? ' ');
      case 'PadRight': return s.padEnd(it.num(a[0]), a[1] ?? ' ');
      case 'Insert': return s.slice(0, it.num(a[0])) + it.str(a[1]) + s.slice(it.num(a[0]));
      case 'Remove': return a.length > 1 ? s.slice(0, it.num(a[0])) + s.slice(it.num(a[0]) + it.num(a[1])) : s.slice(0, it.num(a[0]));
      case 'Any': case 'Select': case 'Where': case 'Count': case 'All': case 'First': case 'ToArray': return builtinCall([...s], name, a, it);
    }
    throw new Unsup(`text.${name}()`);
  }
  if (o instanceof Number) o = o.valueOf();
  if (typeof o === 'number') {
    if (name === 'ToString') return a.length ? it.format(o, it.str(a[0])) : String(o);
    if (name === 'CompareTo') return Math.sign(o - it.num(a[0]));
    throw new Unsup(`number.${name}()`);
  }
  if (typeof o === 'boolean' && name === 'ToString') return o ? 'True' : 'False';
  if (o instanceof EnumVal && name === 'ToString') return o.name;
  if (o instanceof Map) {
    switch (name) {
      case 'ContainsKey': return o.has(a[0]);
      case 'Add': if (o.has(a[0])) throw new ThrowSig('duplicate key'); o.set(a[0], a[1]); return null;
      case 'Remove': return o.delete(a[0]);
      case 'GetValueOrDefault': return o.has(a[0]) ? o.get(a[0]) : a[1] ?? null;
      case 'Clear': o.clear(); return null;
    }
    return builtinCall([...o.entries()].map(([k, v]) => new Rec('KeyValuePair', [], {}, { Key: k, Value: v })), name, a, it);
  }
  if (o instanceof Set) {
    switch (name) {
      case 'Add': { const had = o.has(a[0]); o.add(a[0]); return !had; }
      case 'Contains': return o.has(a[0]);
      case 'Remove': return o.delete(a[0]);
      case 'UnionWith': for (const x of it.iter(a[0])) o.add(x); return null;
    }
    return builtinCall([...o], name, a, it);
  }
  if (Array.isArray(o)) {
    const f = a[0] !== undefined && (a[0] instanceof Closure || a[0] instanceof Native) ? fn(a[0]) : null;
    switch (name) {
      // a target-typed "new(...)" added to a typed list is made as the list's element type
      case 'Add': o.push(nameTuples(it.materialize(a[0], (o as any).__elem ?? undefined, it.classes.get(it.where.cls) ?? null), (o as any).__elem ?? null)); return null;
      case 'AddRange': o.push(...it.iter(a[0]).map(x => nameTuples(it.materialize(x, (o as any).__elem ?? undefined, it.classes.get(it.where.cls) ?? null), (o as any).__elem ?? null))); return null;
      case 'Insert': o.splice(it.num(a[0]), 0, a[1]); return null;
      case 'Enqueue': case 'Push': o.push(a[0]); return null;
      case 'Dequeue': if (!o.length) throw new ThrowSig('empty queue'); return o.shift();
      case 'Pop': if (!o.length) throw new ThrowSig('empty stack'); return o.pop();
      case 'Peek': return o[0];
      case 'Remove': { const i = o.indexOf(a[0]); if (i >= 0) o.splice(i, 1); return i >= 0; }
      case 'RemoveAt': o.splice(it.num(a[0]), 1); return null;
      case 'RemoveAll': { let n = 0; for (let i = o.length - 1; i >= 0; i--) if (f!(o[i])) { o.splice(i, 1); n++; } return n; }
      case 'Clear': o.length = 0; return null;
      case 'Contains': return o.some(x => it.eq(x, a[0]));
      case 'IndexOf': return o.findIndex(x => it.eq(x, a[0]));
      case 'Select': return o.map((x, i) => it.apply(a[0], [x, i]));
      case 'SelectMany': return o.flatMap(x => it.iter(f!(x)));
      case 'Where': return o.filter((x, i) => it.truthy(it.apply(a[0], [x, i])));
      case 'Any': return f ? o.some(x => it.truthy(f(x))) : o.length > 0;
      case 'All': return o.every(x => it.truthy(f!(x)));
      case 'Count': return f ? o.filter(x => it.truthy(f(x))).length : o.length;
      case 'Sum': return o.reduce((s, x) => s + it.num(f ? f(x) : x), 0);
      case 'Max': return Math.max(...o.map(x => it.num(f ? f(x) : x)));
      case 'Min': return Math.min(...o.map(x => it.num(f ? f(x) : x)));
      case 'First': { const r = f ? o.find(x => it.truthy(f(x))) : o[0]; if (r === undefined) throw new Unsup('First() of an empty list'); return r; }
      case 'FirstOrDefault': { const r = f ? o.find(x => it.truthy(f(x))) : o[0]; return r === undefined ? null : r; }
      case 'Last': return o[o.length - 1];
      case 'LastOrDefault': return o.length ? o[o.length - 1] : null;
      case 'Single': return o[0];
      case 'ToArray': case 'ToList': case 'AsEnumerable': return [...o];
      case 'ToHashSet': return new Set(o);
      case 'ToDictionary': { const m = new CsMap(); for (const x of o) m.set(f!(x), a[1] && (a[1] instanceof Closure || a[1] instanceof Native) ? it.apply(a[1], [x]) : x); return m; }
      case 'Distinct': return o.filter((x, i) => o.findIndex(y => it.eq(x, y)) === i);
      case 'Concat': return [...o, ...it.iter(a[0])];
      case 'Append': return [...o, a[0]];
      case 'Prepend': return [a[0], ...o];
      case 'Reverse': return [...o].reverse();
      case 'Skip': return o.slice(it.num(a[0]));
      case 'Take': return o.slice(0, it.num(a[0]));
      case 'OrderBy': case 'OrderByDescending': return sortBy(o, [{ f: f!, desc: name === 'OrderByDescending' }]);
      case 'ThenBy': case 'ThenByDescending': {
        const ord = (o as any).__order as { src: any[]; keys: { f: (x: any) => any; desc: boolean }[] } | undefined;
        if (!ord) throw new Unsup(`${name} without OrderBy`);
        return sortBy(ord.src, [...ord.keys, { f: f!, desc: name === 'ThenByDescending' }]);
      }
      case 'Aggregate': return a.length === 2 ? o.reduce((acc, x) => it.apply(a[1], [acc, x]), a[0]) : o.reduce((acc, x) => it.apply(a[0], [acc, x]));
      case 'Zip': { const b = it.iter(a[0]); return o.slice(0, Math.min(o.length, b.length)).map((x, i) => a[1] ? it.apply(a[1], [x, b[i]]) : new Tuple([x, b[i]])); }
      case 'GroupBy': { const m = new Map<any, any[]>(); for (const x of o) { const k = f!(x); if (!m.has(k)) m.set(k, []); m.get(k)!.push(x); } return [...m].map(([k, v]) => Object.assign([...v], { Key: k })); }
      case 'SequenceEqual': { const b = it.iter(a[0]); return o.length === b.length && o.every((x, i) => it.eq(x, b[i])); }
      case 'ElementAt': return o[it.num(a[0])];
      case 'Sort': o.sort(f ? (x, y) => it.num(it.apply(a[0], [x, y])) : cmp); return null;
      case 'Exists': return o.some(x => it.truthy(f!(x)));
      case 'Find': return o.find(x => it.truthy(f!(x))) ?? null;
      case 'FindIndex': return o.findIndex(x => it.truthy(f!(x)));
      case 'ForEach': o.forEach(x => f!(x)); return null;
      case 'Cast': case 'OfType': return [...o];
    }
    throw new Unsup(`list.${name}()`);
  }
  throw new Unsup(`.${name}()`);
}
function cmp(a: any, b: any) {
  if (a instanceof Number) a = a.valueOf();
  if (b instanceof Number) b = b.valueOf();
  if (a instanceof EnumVal || b instanceof EnumVal) throw new Unsup('sorting by an enum');
  return a < b ? -1 : a > b ? 1 : 0;
}
/** LINQ OrderBy/ThenBy: a stable sort by keys; the result remembers its keys for a following ThenBy. */
function sortBy(src: any[], keys: { f: (x: any) => any; desc: boolean }[]): any[] {
  const ks = src.map(x => keys.map(k => k.f(x)));
  const idx = src.map((_, i) => i).sort((i, j) => {
    for (let n = 0; n < keys.length; n++) { const c = cmp(ks[i][n], ks[j][n]); if (c) return keys[n].desc ? -c : c; }
    return i - j;
  });
  const out = idx.map(i => src[i]);
  Object.defineProperty(out, '__order', { value: { src, keys }, enumerable: false });
  return out;
}
function trimChars(s: string, a: any[], start: boolean, end: boolean) {
  const cs = new Set(a.flatMap(x => Array.isArray(x) ? x : [x]).map(String));
  let i = 0, j = s.length;
  if (start) while (i < j && cs.has(s[i])) i++;
  if (end) while (j > i && cs.has(s[j - 1])) j--;
  return s.slice(i, j);
}

export { ThrowSig, ReturnSig };
