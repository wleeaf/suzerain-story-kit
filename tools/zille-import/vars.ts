// The memory items (variables) of the port. The 3.1 mod registered its variables by name only (Lua is untyped), so
// each one's type is read from how it is used: in the converted rules and changes ("X == \"war\"", "X += 1", "!X"), and
// in the C# that reads and writes it (Variables.GetBool / GetInt / GetString / Set). A starting value other than the
// type's empty one is given by the importer (import.ts, from the C# constant the code falls back to).
import type { Expr } from './cs.ts';
import { Env, EnumVal, Unsup } from './interp.ts';
import type { Zille31 } from './zille31.ts';
import type { Variable, VarType } from '../../editor/src/lib/model.ts';

type Votes = Map<string, Map<VarType, number>>;
const vote = (v: Votes, name: string, t: VarType) => {
  if (!v.has(name)) v.set(name, new Map());
  const m = v.get(name)!;
  m.set(t, (m.get(t) ?? 0) + 1);
};

const NAME = String.raw`([A-Z][A-Za-z0-9_]*\.[A-Za-z_][A-Za-z0-9_]*)`;

/** Votes from expressions in the kit's syntax. */
export function votesFromExpressions(texts: string[], v: Votes) {
  for (const s of texts) {
    if (!s) continue;
    for (const m of s.matchAll(new RegExp(`${NAME}\\s*(?:==|!=|=)\\s*"`, 'g'))) vote(v, m[1], 'String');
    for (const m of s.matchAll(new RegExp(`${NAME}\\s*(?:==|!=|=)\\s*(?:true|false)\\b`, 'g'))) vote(v, m[1], 'Boolean');
    for (const m of s.matchAll(new RegExp(`${NAME}\\s*(?:==|!=|=|>=|<=|>|<|\\+=|-=)\\s*-?\\d`, 'g'))) vote(v, m[1], 'Integer');
    for (const m of s.matchAll(new RegExp(`!${NAME}\\b(?!\\s*[=(])`, 'g'))) vote(v, m[1], 'Boolean');
  }
}

/** Votes from the C# (Variables.GetBool("X"), Variables.Set("X", 3), ...). */
export function votesFromSource(z: Zille31, v: Votes) {
  const it = z.interp;
  const walk = (x: any, fn: (e: any) => void) => {
    if (!x || typeof x !== 'object') return;
    if (Array.isArray(x)) { for (const y of x) walk(y, fn); return; }
    if (typeof x.t === 'string') fn(x);
    for (const y of Object.values(x)) if (y && typeof y === 'object') walk(y, fn);
  };
  const constant = (e: Expr, cls: string): any => {
    try { const r = it.eval(e, new Env(null), null, it.classes.get(cls) ?? null); return r instanceof EnumVal ? r.name : r; }
    catch (err) { if (err instanceof Unsup || err instanceof TypeError) return undefined; throw err; }
  };
  const classes = (c: any, out: any[] = []) => { out.push(c); c.nested.forEach((n: any) => classes(n, out)); return out; };
  for (const c of z.decls.flatMap(d => classes(d))) {
    for (const m of c.members) walk(m.body, (e: any) => {
      if (e.t !== 'call' || e.f.t !== 'mem' || e.f.o.t !== 'id' || e.f.o.name !== 'Variables') return;
      const name = e.args[0] && constant(e.args[0].v, c.name);
      if (typeof name !== 'string' || !/^[A-Z]\w*\.\w+$/.test(name)) return;
      const t = ({ GetBool: 'Boolean', GetInt: 'Integer', GetString: 'String' } as Record<string, VarType>)[e.f.name];
      if (t) vote(v, name, t);
      if (e.f.name === 'Set' && e.args[1]) {
        const a = e.args[1].v;
        const lit = a.t === 'lit' ? a.v : constant(a, c.name);
        const tt: VarType | undefined = typeof lit === 'boolean' ? 'Boolean' : typeof lit === 'number' || lit instanceof Number ? 'Integer' : typeof lit === 'string' ? 'String' : undefined;
        if (tt) vote(v, name, tt);
      }
    });
  }
}

export function typeOf(v: Votes, name: string): VarType | null {
  const m = v.get(name);
  if (!m) return null;
  return [...m].sort((a, b) => b[1] - a[1])[0][0];
}

export function makeVariables(names: string[], v: Votes, starts: Map<string, string>, describe: (n: string) => string): { vars: Variable[]; untyped: string[] } {
  const vars: Variable[] = [], untyped: string[] = [];
  for (const name of [...new Set(names)].sort()) {
    const t = typeOf(v, name);
    if (!t) untyped.push(name);
    const type = t ?? 'Boolean';
    vars.push({ name, type, value: starts.get(name) ?? (type === 'Boolean' ? 'False' : type === 'Integer' ? '0' : ''), description: describe(name) });
  }
  return { vars, untyped };
}

export type { Votes };
