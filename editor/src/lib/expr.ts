// A small evaluator for the expressions the game's designers write (articy style, converted to Lua by the game):
//   BaseGame.Economy >= 3 && !RiziaDLC.Flag     RiziaDLC.Count += 1; Some.Flag = true;
// Used by the browser preview and to list the variables an expression reads or writes.

type Tok = { k: 'num' | 'str' | 'id' | 'op' | 'end'; v: string };

const OPS = ['++', '--', '+=', '-=', '*=', '/=', '==', '!=', '<=', '>=', '&&', '||', '~=', '=', '<', '>', '!', '+', '-', '*', '/', '%', '(', ')', ',', ';'];
const ESC: Record<string, string> = { n: '\n', t: '\t', r: '\r' };

// Follows the game (LuaEngine.ConvertExpression): "//" starts a comment outside strings; newlines are plain spaces
// (the game's own conditions often span lines); "X++" and "X--" at the end of a statement add or take 1, and any
// other "--" is a Lua comment.
export function tokenize(src: string): Tok[] {
  const out: Tok[] = [];
  let i = 0;
  const toEol = () => { while (i < src.length && src[i] !== '\n') i++; };
  while (i < src.length) {
    const c = src[i];
    if (/\s/.test(c)) { i++; continue; }
    if (src.startsWith('//', i)) { toEol(); continue; }
    if (/[0-9]/.test(c)) { const m = /^[0-9]+(\.[0-9]+)?/.exec(src.slice(i))!; out.push({ k: 'num', v: m[0] }); i += m[0].length; continue; }
    if (c === '"' || c === "'") {
      let j = i + 1, s = '';
      while (j < src.length && src[j] !== c && src[j] !== '\n') {
        if (src[j] === '\\' && j + 1 < src.length) { j++; s += ESC[src[j]] ?? src[j]; j++; } else s += src[j++];
      }
      if (src[j] !== c) throw new Error(`a text in quotes has no closing ${c}`);
      out.push({ k: 'str', v: s }); i = j + 1; continue;
    }
    if (/[A-Za-z_]/.test(c)) { const m = /^[A-Za-z_][A-Za-z0-9_.]*/.exec(src.slice(i))!; out.push({ k: 'id', v: m[0] }); i += m[0].length; continue; }
    const op = OPS.find(o => src.startsWith(o, i));
    if (!op) throw new Error(`unexpected "${c}"`);
    if (op === '++' || op === '--') {
      // Only "Name++" / "Name--" ending a statement is an operator; any other "--" starts a Lua comment.
      const rest = src.slice(i + 2).replace(/^[ \t]*/, '');
      const ends = rest === '' || rest[0] === ';' || rest[0] === '\n' || rest.startsWith('//');
      if (out.at(-1)?.k === 'id' && ends) { out.push({ k: 'op', v: op }); i += 2; continue; }
      if (op === '--') { toEol(); continue; }
      out.push({ k: 'op', v: '+' }); i++; continue;
    }
    out.push({ k: 'op', v: op }); i += op.length;
  }
  out.push({ k: 'end', v: '' });
  return out;
}

export type Value = boolean | number | string | undefined;
export interface Env {
  get(name: string): Value;
  set(name: string, v: Value): void;
  call(fn: string, args: Value[]): Value;
}

export type Node =
  | { n: 'lit'; v: Value } | { n: 'var'; name: string } | { n: 'un'; op: string; a: Node }
  | { n: 'bin'; op: string; a: Node; b: Node } | { n: 'call'; fn: string; args: Node[] }
  | { n: 'assign'; op: string; name: string; v: Node };

class Parser {
  p = 0;
  t: Tok[];
  constructor(t: Tok[]) { this.t = t; }
  peek(v?: string) { const x = this.t[this.p]; return v === undefined ? x : (x.k === 'op' || x.k === 'id') && x.v === v; }
  next() { return this.t[this.p++]; }
  expect(v: string) { const x = this.next(); if (x.v !== v) throw new Error(`expected "${v}" but found "${x.v || 'end'}"`); }
  statements(): Node[] {
    const out: Node[] = [];
    while (this.t[this.p].k !== 'end') {
      if (this.peek(';')) { this.p++; continue; }
      out.push(this.statement());
    }
    return out;
  }
  statement(): Node {
    const a = this.t[this.p], b = this.t[this.p + 1];
    if (a.k === 'id' && b.k === 'op' && (b.v === '++' || b.v === '--')) {
      this.p += 2;
      return { n: 'assign', op: b.v === '++' ? '+=' : '-=', name: a.v, v: { n: 'lit', v: 1 } };
    }
    if (a.k === 'id' && b.k === 'op' && ['=', '+=', '-=', '*=', '/='].includes(b.v)) {
      this.p += 2;
      return { n: 'assign', op: b.v, name: a.v, v: this.expr() };
    }
    return this.expr();
  }
  expr(): Node { return this.or(); }
  or(): Node { let a = this.and(); while (this.peek('||') || this.peek('or')) { this.next(); a = { n: 'bin', op: '||', a, b: this.and() }; } return a; }
  and(): Node { let a = this.cmp(); while (this.peek('&&') || this.peek('and')) { this.next(); a = { n: 'bin', op: '&&', a, b: this.cmp() }; } return a; }
  cmp(): Node {
    let a = this.add();
    while (['==', '!=', '~=', '<', '>', '<=', '>='].some(o => this.peek(o))) { const op = this.next().v; a = { n: 'bin', op: op === '~=' ? '!=' : op, a, b: this.add() }; }
    return a;
  }
  add(): Node { let a = this.mul(); while (this.peek('+') || this.peek('-')) { const op = this.next().v; a = { n: 'bin', op, a, b: this.mul() }; } return a; }
  mul(): Node { let a = this.unary(); while (this.peek('*') || this.peek('/') || this.peek('%')) { const op = this.next().v; a = { n: 'bin', op, a, b: this.unary() }; } return a; }
  unary(): Node {
    if (this.peek('!') || this.peek('not')) { this.next(); return { n: 'un', op: '!', a: this.unary() }; }
    if (this.peek('-')) { this.next(); return { n: 'un', op: '-', a: this.unary() }; }
    return this.atom();
  }
  atom(): Node {
    const x = this.next();
    if (x.k === 'num') return { n: 'lit', v: Number(x.v) };
    if (x.k === 'str') return { n: 'lit', v: x.v };
    if (x.k === 'id') {
      const lower = x.v.toLowerCase();
      if (lower === 'true') return { n: 'lit', v: true };
      if (lower === 'false') return { n: 'lit', v: false };
      if (lower === 'nil') return { n: 'lit', v: undefined };
      if (this.peek('(')) {
        this.next();
        const args: Node[] = [];
        while (!this.peek(')')) { args.push(this.expr()); if (this.peek(',')) this.next(); else break; }
        this.expect(')');
        return { n: 'call', fn: x.v, args };
      }
      return { n: 'var', name: x.v };
    }
    if (x.v === '(') { const e = this.expr(); this.expect(')'); return e; }
    throw new Error(`unexpected "${x.v || 'end'}"`);
  }
}

export function parse(src: string): Node[] {
  return new Parser(tokenize(src)).statements();
}

/** Lua truth: only false and nil are false (0 and "" are true), as MoonSharp's CastToBool decides in the game. */
export const truthy = (v: Value) => v !== false && v !== undefined && v !== null;

function ev(n: Node, env: Env): Value {
  switch (n.n) {
    case 'lit': return n.v;
    case 'var': return env.get(n.name);
    case 'un': { const a = ev(n.a, env); return n.op === '!' ? !truthy(a) : -(a as number); }
    case 'call': return env.call(n.fn, n.args.map(a => ev(a, env)));
    case 'assign': {
      const v = ev(n.v, env), cur = env.get(n.name) as number;
      const r = n.op === '=' ? v : n.op === '+=' ? (cur ?? 0) + (v as number) : n.op === '-=' ? (cur ?? 0) - (v as number)
        : n.op === '*=' ? (cur ?? 0) * (v as number) : (cur ?? 0) / (v as number);
      env.set(n.name, r); return r;
    }
    case 'bin': {
      // Lua: "a and b" is a when a is false/nil, else b; "a or b" is a when a is true-ish, else b.
      if (n.op === '&&') { const a = ev(n.a, env); return truthy(a) ? ev(n.b, env) : a; }
      if (n.op === '||') { const a = ev(n.a, env); return truthy(a) ? a : ev(n.b, env); }
      const a = ev(n.a, env) as any, b = ev(n.b, env) as any;
      switch (n.op) {
        case '==': return a === b; case '!=': return a !== b;
        case '<': return a < b; case '>': return a > b; case '<=': return a <= b; case '>=': return a >= b;
        case '+': return typeof a === 'string' || typeof b === 'string' ? `${a}${b}` : a + b;
        case '-': return a - b; case '*': return a * b; case '/': return a / b; case '%': return a - Math.floor(a / b) * b;
      }
    }
  }
  return undefined;
}

/** Runs statements; returns the value of the last one (conditions are a single expression). */
export function run(src: string, env: Env): Value {
  let last: Value = undefined;
  for (const s of parse(src)) last = ev(s, env);
  return last;
}

/** A condition as the game's EvalBool reads it: empty (or only comments) is true; otherwise Lua truth. */
export function isTrue(src: string, env: Env): boolean {
  const stmts = parse(src);
  if (stmts.length === 0) return true;
  let last: Value = undefined;
  for (const s of stmts) last = ev(s, env);
  return truthy(last);
}

/** Variables an expression reads and writes, and the functions it calls. */
export function refs(src: string): { reads: string[]; writes: string[]; calls: string[] } {
  const reads = new Set<string>(), writes = new Set<string>(), calls = new Set<string>();
  const walk = (n: Node) => {
    switch (n.n) {
      case 'var': reads.add(n.name); break;
      case 'un': walk(n.a); break;
      case 'bin': walk(n.a); walk(n.b); break;
      case 'call': calls.add(n.fn); n.args.forEach(walk); break;
      case 'assign': writes.add(n.name); if (n.op !== '=') reads.add(n.name); walk(n.v); break;
    }
  };
  parse(src).forEach(walk);
  return { reads: [...reads], writes: [...writes], calls: [...calls] };
}

/** Parses a variable's default as the game stores it ("False", "3", "text"). */
export function parseDefault(type: string, value: string): Value {
  if (type === 'Boolean') return value.toLowerCase() === 'true';
  if (type === 'Integer' || type === 'Float' || type === 'Number') return Number(value || 0);
  return value;
}
