// The scenes the 3.1 mod adds to the story at run time (GameState.AddCustomStoryFragment with a CustomConversationFragment):
// found in the source, with what can be read without the game (fragment name, conversation, place, title, subtitle,
// type). When an argument is a parameter of a helper (DeclarationSpeech.Offer), each call of the helper is a scene.
// When the scene is offered (turn, step, rule) is decided by C# at run time and is mapped by hand (import.ts).
import type { ClassDecl, Expr, Member } from './cs.ts';
import { EnumVal, Env, Unsup, type Interp } from './interp.ts';

export interface Scene { fragment: string; conv: string; token: string; title: string; subtitle: string; type: string; file: string; line: number; method: string; dynamic: string[] }

const FIELDS = ['fragment', 'pack', 'token', 'title', 'subtitle', 'type', 'conv'] as const;

function walk(x: any, fn: (e: any) => void) {
  if (!x || typeof x !== 'object') return;
  if (Array.isArray(x)) { for (const y of x) walk(y, fn); return; }
  if (typeof x.t === 'string') fn(x);
  for (const v of Object.values(x)) if (v && typeof v === 'object') walk(v, fn);
}

export function findScenes(it: Interp, decls: ClassDecl[]): Scene[] {
  const out: Scene[] = [];
  const all: { cls: ClassDecl; m: Member }[] = [];
  const add = (c: ClassDecl) => { for (const m of c.members) all.push({ cls: c, m }); c.nested.forEach(add); };
  decls.forEach(add);
  const line = (file: string, pos: number) => it.lineOf.get(file)?.(pos) ?? 0;
  const value = (e: Expr, cls: string): any => {
    const info = it.classes.get(cls)!;
    const v = it.eval(e, new Env(null), null, info);
    if (v instanceof EnumVal) return v.name;
    if (typeof v !== 'string') throw new Unsup('a value known only at run time');
    return v;
  };
  for (const { cls, m } of all) {
    const news: any[] = [];
    walk(m.body, e => { if (e.t === 'new' && e.type.split('.').at(-1) === 'CustomConversationFragment') news.push(e); });
    for (const n of news) {
      const params = (m.params ?? []).map(p => p.name);
      const viaParam = n.args.some((a: any) => a.v.t === 'id' && params.includes(a.v.name));
      // the calls that supply the parameters (same class, by name)
      const sites: { args: Expr[]; pos: number; method: string }[] = [];
      if (viaParam) for (const o of all.filter(o => o.cls === cls)) walk(o.m.body, e => {
        if (e.t === 'call' && e.f.t === 'id' && e.f.name === m.name) sites.push({ args: e.args.map((a: any) => a.v), pos: e.pos ?? o.m.pos, method: o.m.name });
      });
      const make = (resolve: (a: Expr, i: number) => any, pos: number, method: string) => {
        const s: any = { file: m.file, line: line(m.file, pos), method, dynamic: [] as string[] };
        n.args.forEach((a: any, i: number) => {
          const f = FIELDS[i];
          if (!f || f === 'pack') return;
          try { s[f] = resolve(a.v, i); } catch (err) { if (err instanceof Unsup) { s[f] = ''; s.dynamic.push(f); } else throw err; }
        });
        out.push(s as Scene);
      };
      if (!viaParam) make(a => value(a, cls.name), m.pos, m.name);
      else for (const site of sites) make(a => {
        if (a.t === 'id' && params.includes(a.name)) { const k = params.indexOf(a.name); if (!site.args[k]) throw new Unsup('a default argument'); return value(site.args[k], cls.name); }
        return value(a, cls.name);
      }, m.pos, `${site.method} → ${m.name}`);
    }
  }
  return out;
}
