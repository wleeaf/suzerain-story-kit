// 3.1 Lua (what the Zille War handed the Dialogue System) to the articy-style expressions the kit and 4.0 use:
//   Variable["RiziaDLC.X"] ~= true and (Variable["ZilleWar.N"] or 0) > 2      ->  RiziaDLC.X != true && ZilleWar.N > 2
//   Variable["ZilleWar.N"] = (Variable["ZilleWar.N"] or 0) + (2);            ->  ZilleWar.N += 2;
// In 4.0 every variable is declared with a default, so "(X or 0)" and "(X or false)" read X. A default other than the
// variable's own ("(X or 8)") changes the meaning and is reported. Lua the kit cannot say ("if ... then ... end", loops,
// local variables) is reported and left out.

export interface LuaResult { code: string; problems: string[] }

type Tok = { k: 'id' | 'str' | 'num' | 'op' | 'var' | 'end'; v: string };

const OPS = ['==', '~=', '<=', '>=', '..', '(', ')', ',', ';', '=', '<', '>', '+', '-', '*', '/', '%', '{', '}', '[', ']', '.', ':', '#'];

function lex(src: string): Tok[] {
  const out: Tok[] = [];
  let i = 0;
  while (i < src.length) {
    const c = src[i];
    if (/\s/.test(c)) { i++; continue; }
    if (src.startsWith('--', i)) { while (i < src.length && src[i] !== '\n') i++; continue; }
    if (src.startsWith('Variable["', i) || src.startsWith("Variable['", i)) {
      const q = src[i + 9];
      const j = src.indexOf(q + ']', i + 10);
      if (j < 0) throw new Error('an unclosed Variable[...]');
      out.push({ k: 'var', v: src.slice(i + 10, j) });
      i = j + 2;
      continue;
    }
    if (c === '"' || c === "'") {
      let j = i + 1, s = '';
      while (j < src.length && src[j] !== c) { if (src[j] === '\\') { s += src[j] + src[j + 1]; j += 2; } else s += src[j++]; }
      out.push({ k: 'str', v: s });
      i = j + 1;
      continue;
    }
    if (/[0-9]/.test(c)) { const m = /^[0-9]+(\.[0-9]+)?/.exec(src.slice(i))!; out.push({ k: 'num', v: m[0] }); i += m[0].length; continue; }
    if (/[A-Za-z_]/.test(c)) { const m = /^[A-Za-z_][A-Za-z0-9_]*/.exec(src.slice(i))!; out.push({ k: 'id', v: m[0] }); i += m[0].length; continue; }
    const op = OPS.find(o => src.startsWith(o, i));
    if (!op) throw new Error(`unexpected "${c}"`);
    out.push({ k: 'op', v: op });
    i += op.length;
  }
  out.push({ k: 'end', v: '' });
  return out;
}

type Ex = { e: 'var'; name: string } | { e: 'lit'; v: string } | { e: 'un'; op: string; a: Ex } | { e: 'bin'; op: string; a: Ex; b: Ex }
  | { e: 'call'; fn: string; args: Ex[] } | { e: 'or0'; name: string; def: string };

class P {
  p = 0;
  toks: Tok[];
  problems: string[];
  vars: Map<string, string>;
  constructor(toks: Tok[], problems: string[], vars: Map<string, string>) { this.toks = toks; this.problems = problems; this.vars = vars; }
  get cur() { return this.toks[this.p]; }
  is(v: string) { const t = this.cur; return (t.k === 'op' || t.k === 'id') && t.v === v; }
  eat(v: string) { if (this.is(v)) { this.p++; return true; } return false; }
  need(v: string) { if (!this.eat(v)) throw new Error(`expected "${v}" but found "${this.cur.v}"`); }
  expr(): Ex { return this.or(); }
  or(): Ex { let a = this.and(); while (this.eat('or')) a = { e: 'bin', op: '||', a, b: this.and() }; return a; }
  and(): Ex { let a = this.cmp(); while (this.eat('and')) a = { e: 'bin', op: '&&', a, b: this.cmp() }; return a; }
  cmp(): Ex {
    let a = this.add();
    for (;;) {
      const op = ['==', '~=', '<=', '>=', '<', '>'].find(o => this.is(o));
      if (!op) return a;
      this.p++;
      a = { e: 'bin', op: op === '~=' ? '!=' : op, a, b: this.add() };
    }
  }
  add(): Ex {
    let a = this.mul();
    for (;;) {
      if (this.eat('..')) { this.problems.push('joins texts with ".."'); a = { e: 'bin', op: '+', a, b: this.mul() }; continue; }
      const op = ['+', '-'].find(o => this.is(o));
      if (!op) return a;
      this.p++;
      a = { e: 'bin', op, a, b: this.mul() };
    }
  }
  mul(): Ex {
    let a = this.unary();
    for (;;) { const op = ['*', '/', '%'].find(o => this.is(o)); if (!op) return a; this.p++; a = { e: 'bin', op, a, b: this.unary() }; }
  }
  unary(): Ex {
    if (this.eat('not')) return { e: 'un', op: '!', a: this.unary() };
    if (this.eat('-')) return { e: 'un', op: '-', a: this.unary() };
    return this.primary();
  }
  primary(): Ex {
    const t = this.cur;
    if (t.k === 'var') { this.p++; return { e: 'var', name: t.v }; }
    if (t.k === 'str') { this.p++; return { e: 'lit', v: JSON.stringify(t.v.replace(/\\(.)/g, '$1')) }; }
    if (t.k === 'num') { this.p++; return { e: 'lit', v: t.v }; }
    if (t.k === 'id') {
      if (t.v === 'true' || t.v === 'false') { this.p++; return { e: 'lit', v: t.v }; }
      if (t.v === 'nil') { this.p++; this.problems.push('compares with nil'); return { e: 'lit', v: 'nil' }; }
      this.p++;
      let fn = t.v;
      while (this.eat('.')) fn += '.' + this.cur.v, this.p++;
      if (this.eat('(')) {
        const args: Ex[] = [];
        while (!this.is(')')) { args.push(this.expr()); if (!this.eat(',')) break; }
        this.need(')');
        return { e: 'call', fn, args };
      }
      throw new Error(`a Lua name "${fn}" the kit cannot read`);
    }
    if (this.eat('(')) {
      // (Variable["X"] or <default>): the variable itself in 4.0
      const save = this.p;
      if (this.cur.k === 'var' && this.toks[this.p + 1].v === 'or') {
        const name = this.cur.v;
        this.p += 2;
        const d = this.cur;
        if ((d.k === 'num' || d.k === 'id' || d.k === 'str') && this.toks[this.p + 1].v === ')') {
          this.p += 2;
          return { e: 'or0', name, def: d.k === 'str' ? JSON.stringify(d.v) : d.v };
        }
        this.p = save;
      }
      const e = this.expr();
      this.need(')');
      return e.e === 'bin' ? { ...e, paren: true } as any : e;
    }
    throw new Error(`unexpected "${t.v}"`);
  }
}

const PREC: Record<string, number> = { '||': 1, '&&': 2, '==': 3, '!=': 3, '<': 3, '>': 3, '<=': 3, '>=': 3, '+': 4, '-': 4, '*': 5, '/': 5, '%': 5 };

/** Lua function names 3.1 used that 4.0 calls differently. */
export const LUA_RENAME: Record<string, string> = { PlayLoopedMusic: 'PlayMusic' };

function show(e: Ex, vars: Map<string, string>, problems: string[], parent = 0): string {
  switch (e.e) {
    case 'var': return e.name;
    case 'lit': return e.v;
    case 'or0': {
      const type = vars.get(e.name);
      const plain = e.def === '0' || e.def === 'false' || e.def === '""';
      const own = type === 'Integer' ? '0' : type === 'Boolean' ? 'false' : type === 'String' ? '""' : null;
      if (!plain || (own && own !== e.def)) problems.push(`reads ${e.name} with the default ${e.def}`);
      return e.name;
    }
    case 'un': return e.op + show(e.a, vars, problems, 6);
    case 'call': return `${LUA_RENAME[e.fn] ?? e.fn}(${e.args.map(a => show(a, vars, problems)).join(', ')})`;
    case 'bin': {
      const p = PREC[e.op];
      const s = `${show(e.a, vars, problems, p)} ${e.op} ${show(e.b, vars, problems, p + 1)}`;
      return p < parent ? `(${s})` : s;
    }
  }
}

/** A Lua condition as an expression. */
export function luaCondition(src: string, vars: Map<string, string> = new Map()): LuaResult {
  const problems: string[] = [];
  if (!src.trim()) return { code: '', problems };
  try {
    const p = new P(lex(src), problems, vars);
    const e = p.expr();
    if (p.cur.k !== 'end') throw new Error(`unexpected "${p.cur.v}"`);
    return { code: simplify(show(e, vars, problems)), problems };
  } catch (err: any) {
    return { code: '', problems: [`condition not converted (${err.message}): ${src}`] };
  }
}

/** A Lua script as instructions ("X = 1; Y += 2; Fn(a);", and "if … then … elseif … else … end", which the kit
 *  compiles to Lua again). A statement that can't be converted is left out and reported. */
export function luaScript(src: string, vars: Map<string, string> = new Map()): LuaResult {
  const problems: string[] = [];
  if (!src.trim()) return { code: '', problems };
  const out: string[] = [];
  let toks: Tok[];
  try { toks = lex(src); } catch (err: any) { return { code: '', problems: [`script not converted (${err.message}): ${src}`] }; }
  const p = new P(toks, problems, vars);
  const ends = () => p.cur.k === 'end' || p.is('end') || p.is('else') || p.is('elseif');
  // One statement: an assignment, a call, or an if.
  const statement = (): string => {
    if (p.eat('if')) {
      const tail = (): string => {
        const cond = simplify(show(p.expr(), vars, problems));
        p.need('then');
        const then = block();
        if (p.eat('elseif')) return `${cond} then ${then} elseif ${tail()}`;
        if (p.eat('else')) { const els = block(); p.need('end'); return `${cond} then ${then} else ${els} end`; }
        p.need('end');
        return `${cond} then ${then} end`;
      };
      return `if ${tail()}`;
    }
    if (p.is('for') || p.is('while') || p.is('local') || p.is('function') || p.is('return')) throw new Error(`"${p.cur.v}" statements`);
    if (p.cur.k === 'var' && p.toks[p.p + 1].v === '=') {
      const name = p.cur.v;
      p.p += 2;
      const v = p.expr();
      // X = (X or 0) + (n)   ->  X += n
      if (v.e === 'bin' && (v.op === '+' || v.op === '-') && ((v.a.e === 'or0' && v.a.name === name) || (v.a.e === 'var' && v.a.name === name)))
        return `${name} ${v.op}= ${show(v.b, vars, problems)};`;
      return `${name} = ${show(v, vars, problems)};`;
    }
    const e = p.expr();
    if (e.e !== 'call') throw new Error('a statement that is not an assignment or a call');
    return show(e, vars, problems) + ';';
  };
  // Statements up to an "end", "else" or "elseif" (inside an if); an error there fails the whole if.
  const block = (): string => {
    const list: string[] = [];
    while (!ends()) { if (p.eat(';')) continue; list.push(statement()); }
    return list.join(' ');
  };
  while (p.cur.k !== 'end') {
    if (p.eat(';')) continue;
    const start = p.p;
    try {
      if (p.is('end') || p.is('else') || p.is('elseif')) throw new Error(`an "${p.cur.v}" without its "if"`);
      out.push(statement());
    } catch (err: any) {
      // skip to the end of this statement and report it
      let depth = 0;
      p.p = start;
      const from = p.p;
      while (p.cur.k !== 'end') {
        const v = p.cur.v;
        if (v === 'if' || v === 'function' || v === 'for' || v === 'while') depth++;
        if (v === 'end' && p.cur.k === 'id') { depth--; p.p++; if (depth <= 0) break; continue; }
        if (v === ';' && depth === 0) break;
        p.p++;
      }
      if (p.p === from) p.p++;
      problems.push(`left out (${err.message}): ${p.toks.slice(from, p.p).map(t => t.k === 'var' ? `Variable["${t.v}"]` : t.k === 'str' ? JSON.stringify(t.v) : t.v).join(' ')}`);
    }
  }
  return { code: out.join(' '), problems };
}

/** "X != true" -> "!X", "X == true" -> "X", for yes/no variables (the kit's own style). */
function simplify(s: string): string {
  return s.replace(/(^|[(&|!] ?|\s)([A-Z][A-Za-z0-9_]*\.[A-Za-z0-9_.]+) == true\b/g, '$1$2').replace(/(^|[(&| ]\s?)([A-Z][A-Za-z0-9_]*\.[A-Za-z0-9_.]+) != true\b/g, '$1!$2');
}

/**
 * A 3.1 Pixel Crushers sequence (a node's "Sequence" field) as kit changes: the cues 4.0 plays from a scene's
 * instructions. 3.1 used one sequencer command with an effect, PlaySceneMusic(<Category>), which named the game's
 * scene music by category; 4.0 names the same tracks S_<Category> (an intro, and its "_Loop"), as Sordland's own
 * scenes play them (PlayMusic("S_Security", "S_Security_Loop")). WaitForMessage(Continue) only kept the line up until
 * the player clicked Continue, as every 4.0 line does, and Continue() moved on at once, as a node without a line does:
 * neither needs a cue. Anything else is reported.
 */
export function sequenceCues(seq: string): LuaResult & { dropped: string[] } {
  const problems: string[] = [], dropped: string[] = [], code: string[] = [];
  for (const raw of seq.split(';')) {
    const cmd = raw.trim();
    if (!cmd) continue;
    const music = /^PlaySceneMusic\(\s*([A-Za-z]+)\s*\)$/.exec(cmd);
    if (music) { code.push(`PlayMusic("S_${music[1]}", "S_${music[1]}_Loop");`); continue; }
    if (/^WaitForMessage\(\s*Continue\s*\)$/.test(cmd) || /^Continue\(\s*\)$/.test(cmd)) { dropped.push(cmd); continue; }
    problems.push(`a sequencer command with no cue in 4.0: ${cmd}`);
  }
  return { code: code.join('\n'), problems, dropped };
}
