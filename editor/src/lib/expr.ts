// A small evaluator for the expressions the game's designers write (articy style, converted to Lua by the game):
//   BaseGame.Economy >= 3 && !RiziaDLC.Flag     RiziaDLC.Count += 1; Some.Flag = true;
// Used by the browser preview and to list the variables an expression reads or writes.

/** A token, with where it stands in the text. */
type Tok = { k: 'num' | 'str' | 'id' | 'op' | 'end'; v: string; from: number; to: number };

const OPS = ['++', '--', '+=', '-=', '*=', '/=', '==', '!=', '<=', '>=', '&&', '||', '~=', '=', '<', '>', '!', '+', '-', '*', '/', '%', '(', ')', ',', ';'];
const ESC: Record<string, string> = { n: '\n', t: '\t', r: '\r' };

// Follows the game (LuaEngine.ConvertExpression): "//" starts a comment outside strings; newlines are plain spaces
// (the game's own conditions often span lines); "X++" and "X--" at the end of a statement add or take 1, and any
// other "--" is a Lua comment.
export function tokenize(src: string): Tok[] {
  const out: Tok[] = [];
  const n = src.length;
  let i = 0;
  const toEol = () => { while (i < n && src.charCodeAt(i) !== 10) i++; };
  // Character classes by code (the scanner reads every character of every rule; regular expressions per character
  // and slices of the rest of the text made it quadratic on long rules).
  const isDigit = (c: number) => c >= 48 && c <= 57;
  const isStart = (c: number) => (c >= 65 && c <= 90) || (c >= 97 && c <= 122) || c === 95;
  const isWord = (c: number) => isStart(c) || isDigit(c);
  while (i < n) {
    const code = src.charCodeAt(i);
    if (code === 32 || (code >= 9 && code <= 13) || (code > 127 && /\s/.test(src[i]))) { i++; continue; }
    if (code === 47 && src.charCodeAt(i + 1) === 47) { toEol(); continue; }
    if (isDigit(code)) {
      let j = i + 1;
      while (j < n && isDigit(src.charCodeAt(j))) j++;
      if (src.charCodeAt(j) === 46 && isDigit(src.charCodeAt(j + 1))) { j += 2; while (j < n && isDigit(src.charCodeAt(j))) j++; }
      out.push({ k: 'num', v: src.slice(i, j), from: i, to: j }); i = j; continue;
    }
    const c = src[i];
    if (c === '"' || c === "'") {
      let j = i + 1, s = '';
      while (j < n && src[j] !== c && src[j] !== '\n') {
        if (src[j] === '\\' && j + 1 < n) { j++; s += ESC[src[j]] ?? src[j]; j++; } else s += src[j++];
      }
      if (src[j] !== c) throw new Error(`a text in quotes has no closing ${c}`);
      out.push({ k: 'str', v: s, from: i, to: j + 1 }); i = j + 1; continue;
    }
    if (isStart(code)) {
      let j = i + 1;
      while (j < n) { const d = src.charCodeAt(j); if (isWord(d) || d === 46) j++; else break; }
      out.push({ k: 'id', v: src.slice(i, j), from: i, to: j }); i = j; continue;
    }
    const op = OPS.find(o => src.startsWith(o, i));
    if (!op) throw new Error(`unexpected "${c}"`);
    if (op === '++' || op === '--') {
      // Only "Name++" / "Name--" ending a statement is an operator; any other "--" starts a Lua comment.
      let r = i + 2;
      while (r < n && (src.charCodeAt(r) === 32 || src.charCodeAt(r) === 9)) r++;
      const ends = r >= n || src[r] === ';' || src[r] === '\n' || src.startsWith('//', r);
      if (out.at(-1)?.k === 'id' && ends) { out.push({ k: 'op', v: op, from: i, to: i + 2 }); i += 2; continue; }
      if (op === '--') { toEol(); continue; }
      out.push({ k: 'op', v: '+', from: i, to: i + 1 }); i++; continue;
    }
    out.push({ k: 'op', v: op, from: i, to: i + op.length }); i += op.length;
  }
  out.push({ k: 'end', v: '', from: n, to: n });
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
  | { n: 'assign'; op: string; name: string; v: Node }
  /** In changes only: "if <cond> then <changes> [elseif <cond> then <changes>] [else <changes>] end". */
  | { n: 'if'; cond: Node; then: Node[]; else: Node[] };

class Parser {
  p = 0;
  t: Tok[];
  /** The changes of the form "X op= value", with where the value stands in the text (see gameForm). */
  assigns: { op: string; v: Node; from: number; to: number }[] = [];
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
    if (this.peek('if')) { this.next(); const n = this.ifRest(); this.expect('end'); return n; }
    const a = this.t[this.p], b = this.t[this.p + 1];
    if (a.k === 'id' && b.k === 'op' && (b.v === '++' || b.v === '--')) {
      this.p += 2;
      return { n: 'assign', op: b.v === '++' ? '+=' : '-=', name: a.v, v: { n: 'lit', v: 1 } };
    }
    if (a.k === 'id' && b.k === 'op' && ['=', '+=', '-=', '*=', '/='].includes(b.v)) {
      this.p += 2;
      const from = this.t[this.p].from, v = this.expr();
      if (b.v !== '=') this.assigns.push({ op: b.v, v, from, to: this.t[this.p - 1].to });
      return { n: 'assign', op: b.v, name: a.v, v };
    }
    return this.expr();
  }
  /** After "if" (or "elseif"): the test, "then", the changes, and what follows (another "elseif", "else", or "end"). */
  ifRest(): Node {
    const cond = this.expr();
    this.expect('then');
    const then = this.block();
    let els: Node[] = [];
    if (this.peek('elseif')) { this.next(); els = [this.ifRest()]; }
    else if (this.peek('else')) { this.next(); els = this.block(); }
    return { n: 'if', cond, then, else: els };
  }
  block(): Node[] {
    const out: Node[] = [];
    while (this.t[this.p].k !== 'end' && !this.peek('elseif') && !this.peek('else') && !this.peek('end')) {
      if (this.peek(';')) { this.p++; continue; }
      out.push(this.statement());
    }
    return out;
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

// ---- Memory of what was worked out before ----
// A big project reads the same rules over and over (the Zille War's 62,000 rules are 5,300 different ones), and the
// editor checks the whole mod again after every change. What only depends on a rule's text is kept here: its parsed
// tree (frozen, as it is shared), its text as the editor writes it, and the answers of the checks below. Everything is
// forgotten together once it grows past a bound, so an editing session can't fill the memory.
const MEMO_LIMIT = 60000;
const parsed = new Map<string, readonly Node[] | Error>();
const interned = new Map<string, number>();
/** A short id for a text, for the keys of the memories below (which would otherwise hold whole rules). */
const idOf = (s: string) => { let i = interned.get(s); if (i === undefined) { i = interned.size; interned.set(s, i); } return i; };
const memos: Map<string, unknown>[] = [];
const memo = <T>() => { const m = new Map<string, T>(); memos.push(m); return m; };
function forgetIfFull() {
  if (parsed.size < MEMO_LIMIT && interned.size < MEMO_LIMIT * 4 && memos.every(m => m.size < MEMO_LIMIT)) return;
  parsed.clear(); interned.clear(); for (const m of memos) m.clear();
}
/** Forgets everything kept (tests, and the editor when a project is closed). */
export function forgetParsed() { parsed.clear(); interned.clear(); for (const m of memos) m.clear(); }

function freeze<T>(x: T): T {
  if (x && typeof x === 'object' && !Object.isFrozen(x)) { Object.freeze(x); for (const v of Object.values(x)) freeze(v); }
  return x;
}

/** The statements of a rule or of changes. The trees are shared between callers and frozen: never change one. */
export function parse(src: string): Node[] {
  let r = parsed.get(src);
  if (r === undefined) {
    forgetIfFull();
    try { r = freeze(new Parser(tokenize(src)).statements()); } catch (e) { r = e instanceof Error ? e : new Error(String(e)); }
    parsed.set(src, r);
  }
  if (r instanceof Error) throw new Error(r.message);
  return r as Node[];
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
    case 'if': {
      let last: Value = undefined;
      for (const st of truthy(ev(n.cond, env)) ? n.then : n.else) last = ev(st, env);
      return last;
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
      case 'if': walk(n.cond); n.then.forEach(walk); n.else.forEach(walk); break;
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

// ---- Writing expressions back out ----

const PREC: Record<string, number> = { '||': 1, '&&': 2, '==': 3, '!=': 3, '<': 3, '>': 3, '<=': 3, '>=': 3, '+': 4, '-': 4, '*': 5, '/': 5, '%': 5 };

function quote(v: string, lua: boolean): string {
  const body = v.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\n').replace(/\r/g, '\\r').replace(/\t/g, '\\t');
  return lua ? `"${body}"` : `"${body}"`;
}

/** An expression as the editor writes it (articy style), with the brackets its operators need. */
let enumRef: (name: string) => boolean = () => false;

/** A tree as the editor writes it, kept per node (the trees are shared and never change). */
const plain = new WeakMap<Node, string>();
export function show(n: Node, lua = false, prec = 0, sub?: (n: Node) => string | undefined): string {
  if (!lua && !sub) {
    let s = plain.get(n);
    if (s === undefined) { s = showNode(n, false, 0); plain.set(n, s); }
    // what showNode would add for this precedence: brackets around an operator that binds less tightly
    return n.n === 'bin' && (PREC[n.op] ?? 3) < prec ? `(${s})` : s;
  }
  return showNode(n, lua, prec, sub);
}
function showNode(n: Node, lua: boolean, prec: number, sub?: (n: Node) => string | undefined): string {
  const own = sub?.(n);
  if (own !== undefined) return own;
  // In Lua an enum value ("Enum.Member") is its member's name in quotes, as the game's own conversion writes it.
  const name = (x: string) => (!lua ? x : enumRef(x) ? quote(x.slice(x.indexOf('.') + 1), true) : `Variable[${quote(x, true)}]`);
  switch (n.n) {
    case 'lit': return n.v === undefined ? 'nil' : typeof n.v === 'string' ? quote(n.v, lua) : String(n.v);
    case 'var': return name(n.name);
    case 'un': return n.op === '!' ? (lua ? `not ${show(n.a, lua, 6, sub)}` : `!${show(n.a, lua, 6, sub)}`) : `-${show(n.a, lua, 6, sub)}`;
    case 'call': return `${lua && n.fn === 'random' ? 'math.random' : n.fn}(${n.args.map(a => show(a, lua, 0, sub)).join(', ')})`;
    case 'bin': {
      const p = PREC[n.op] ?? 3;
      const op = lua ? ({ '&&': 'and', '||': 'or', '!=': '~=' } as Record<string, string>)[n.op] ?? n.op : n.op;
      const s = `${show(n.a, lua, p, sub)} ${op} ${show(n.b, lua, p + 1, sub)}`;
      return p < prec ? `(${s})` : s;
    }
    case 'assign': {
      if (!lua) return `${n.name} ${n.op} ${show(n.v)}`;
      const v = n.op === '=' ? show(n.v, true) : `${name(n.name)} ${n.op[0]} ${show(n.v, true, needsBrackets(n.op, n.v) ? 9 : 5)}`;
      return `${name(n.name)} = ${v}`;
    }
    case 'if': return showIf(n, lua, '');
  }
}

function showIf(n: Extract<Node, { n: 'if' }>, lua: boolean, ind: string): string {
  const body = (list: Node[]) => list.map(x => showStmt(x, lua, ind + '  ')).join('\n');
  let s = `${ind}if ${show(n.cond, lua)} then\n${body(n.then)}`;
  let els = n.else;
  // "elseif" for an "else" that holds only another test
  while (els.length === 1 && els[0].n === 'if') {
    const e = els[0] as Extract<Node, { n: 'if' }>;
    s += `\n${ind}elseif ${show(e.cond, lua)} then\n${body(e.then)}`;
    els = e.else;
  }
  if (els.length) s += `\n${ind}else\n${body(els)}`;
  return `${s}\n${ind}end`;
}

/** A statement on its own line(s): a change ends with ";" (articy style; Lua needs none). */
export function showStmt(n: Node, lua = false, ind = ''): string {
  if (n.n === 'if') return showIf(n, lua, ind);
  return `${ind}${show(n, lua)}${lua ? '' : ';'}`;
}

/** Whether changes hold an "if … then … end". */
export const hasIf = (stmts: Node[]): boolean => stmts.some(s => s.n === 'if');

/**
 * Changes as plain MoonSharp Lua, every memory item written Variable["Set.Name"]. The game passes an instruction that
 * contains "Variable[" to Lua unchanged (LuaEngine.ConvertExpression returns it as it is, without splitting it at ";"),
 * so changes with an "if" are compiled to this, whole, and the game's own conversion (which knows no "if") never sees them.
 */
export function toLua(src: string, isEnum: (name: string) => boolean = () => false): string {
  enumRef = isEnum;
  try { return parse(src).map(s => showStmt(s, true)).join('\n'); } finally { enumRef = () => false; }
}

/**
 * Whether the value of "X op= value" must stand in brackets once it is written "X = X op value", which is how the game
 * runs it (LuaEngine.ConvertStatement puts no brackets): "X -= 2 + 3" would take 2 and then add 3.
 */
function needsBrackets(op: string, v: Node): boolean {
  if (v.n !== 'bin') return false;
  const p = PREC[v.op] ?? 3;
  if (op === '+=') return p < 4;
  if (op === '-=') return p <= 4;
  if (op === '/=') return true;
  // "X * a * b" and "X * a / b" come to the same; "X * a % b" takes the rest of the whole product
  const rest = (n: Node): boolean => n.n === 'bin' && PREC[n.op] === 5 && (n.op === '%' || rest(n.a));
  return p < 5 || rest(v);
}

const YESNO = /\b(?:true|false)\b/gi;
const gameForms = memo<string>();
/**
 * A rule or changes (articy style) so that the game reads them as the editor does; the text is returned as it is when
 * it already does. Brackets go round the value of "X -= 2 + 3" (see needsBrackets), and "True" is written "true" (Lua
 * knows no "True": a rule that asks for it would never hold). A text that isn't code is left alone.
 */
export function gameForm(src: string): string {
  if (!/[-+*/]=/.test(src) && !(src.match(YESNO) ?? []).some(w => w !== w.toLowerCase())) return src;
  let r = gameForms.get(src);
  if (r !== undefined) return r;
  forgetIfFull();
  r = src;
  try {
    const toks = tokenize(src), p = new Parser(toks);
    // (a part of a rule, as an "also" adds to one of the game's, can't be read on its own; its words can)
    try { p.statements(); } catch { p.assigns = []; }
    const cuts: { at: number; put: string; len: number }[] = [];
    for (const t of toks) if (t.k === 'id' && /^(?:true|false)$/i.test(t.v) && t.v !== t.v.toLowerCase()) cuts.push({ at: t.from, put: t.v.toLowerCase(), len: t.v.length });
    const bracketed = (a: { from: number; to: number }) => {   // the whole value stands in one pair already
      let d = 0;
      for (const t of toks) {
        if (t.from < a.from || t.to > a.to || t.k !== 'op') { if (t.from >= a.from && t.to <= a.to && d === 0) return false; continue; }
        if (t.v === '(') d++; else if (d === 0) return false; else if (t.v === ')' && --d === 0 && t.to < a.to) return false;
      }
      return true;
    };
    for (const a of p.assigns) if (needsBrackets(a.op, a.v) && !bracketed(a)) cuts.push({ at: a.from, put: '(', len: 0 }, { at: a.to, put: ')', len: 0 });
    for (const c of cuts.sort((a, b) => b.at - a.at)) r = r!.slice(0, c.at) + c.put + r!.slice(c.at + c.len);
  } catch { r = src; }
  gameForms.set(src, r!);
  return r!;
}

/** A rule (articy style) as a MoonSharp Lua expression, memory items written Variable["Set.Name"] (for Lua the editor
 *  writes itself, such as a fact that lists names). */
export function exprLua(src: string, isEnum: (name: string) => boolean = () => false): string {
  enumRef = isEnum;
  try {
    const stmts = parse(src);
    if (stmts.length !== 1 || stmts[0].n === 'assign' || stmts[0].n === 'if') throw new Error('a rule must be one test');
    return show(stmts[0], true);
  } finally { enumRef = () => false; }
}

/** Rules of one piece of Lua (a text made of parts) with the tests they share written once. */
export interface SharedRules { prelude: string; lua(src: string): string }

const TESTS = new Set(['&&', '||', '==', '!=', '<', '>', '<=', '>=']);
const isTest = (n: Node) => (n.n === 'bin' && TESTS.has(n.op)) || (n.n === 'un' && n.op === '!');

/**
 * Many rules as Lua for one function, with every test (a comparison, an "and", an "or", a "not") that comes up in two
 * or more of them, or twice in one, written once: as a function whose result is kept the first time it is asked for
 * (`m(i)`), so a test is still read only where the rule would read it (Lua's "and" and "or" stop early), and at most
 * once. Rules written by a translator repeat their conditions in every part they cover (a text of 445 parts came to
 * 412 KB of Lua, and the game keeps every compiled chunk for the rest of the session); written once they cost a few.
 * The prelude declares the functions (`name` and its tables `nameM`, `nameF`); it goes before the first use, in the
 * same function. Setting `nameM = {}` forgets the results (for rules read again with other values, a loop's).
 */
export function sharedRules(rules: string[], isEnum: (name: string) => boolean = () => false, name = 'm', minLength = 40): SharedRules {
  // Kept by the rules' texts, with the names the work asked isEnum about: used again only while it answers the same.
  forgetIfFull();
  const k = `${name}\0${minLength}\0${rules.map(idOf).join(',')}`;
  let hit = sharedMemo.get(k);
  if (!hit || hit.asked.some(([n, v]) => isEnum(n) !== v)) {
    const asked: [string, boolean][] = [];
    const seen = new Set<string>();
    const res = sharedRulesNow(rules, n => { const v = isEnum(n); if (!seen.has(n)) { seen.add(n); asked.push([n, v]); } return v; }, name, minLength);
    hit = { asked, prelude: res.prelude, out: res.out };
    sharedMemo.set(k, hit);
  }
  const { prelude, out } = hit;
  return { prelude, lua: src => out.get(src) ?? exprLua(src, isEnum) };
}
const sharedMemo = memo<{ asked: [string, boolean][]; prelude: string; out: Map<string, string> }>();

function sharedRulesNow(rules: string[], isEnum: (name: string) => boolean, name: string, minLength: number): { prelude: string; out: Map<string, string> } {
  enumRef = isEnum;
  try {
    const trees = new Map<string, Node>();
    const count = new Map<string, number>();
    const key = new Map<Node, string>();
    const walk = (n: Node) => {
      if (n.n === 'bin') { walk(n.a); walk(n.b); } else if (n.n === 'un') walk(n.a); else if (n.n === 'call') n.args.forEach(walk);
      if (!isTest(n)) return;
      const k = show(n, false);
      key.set(n, k);
      count.set(k, (count.get(k) ?? 0) + 1);
    };
    for (const src of rules) {
      if (trees.has(src)) { const t = trees.get(src); if (t) walk(t); continue; }
      let t: Node | undefined;
      try { const st = parse(src); if (st.length === 1 && st[0].n !== 'assign' && st[0].n !== 'if') t = st[0]; } catch { /* written plainly below */ }
      trees.set(src, t as Node);
      if (t) walk(t);
    }
    const slot = new Map<string, number>();
    const bodies: string[] = [];
    const sub = (n: Node): string | undefined => {
      const k = key.get(n);
      if (k === undefined || (count.get(k) ?? 0) < 2) return undefined;
      let i = slot.get(k);
      if (i === undefined) {
        const body = show(n, true, 0, x => (x === n ? undefined : sub(x)));
        if (body.length < minLength) { count.set(k, 0); return undefined; }
        i = bodies.length + 1;
        slot.set(k, i);
        bodies.push(`${name}F[${i}] = function() return ${body} end`);
      }
      return `${name}(${i})`;
    };
    const out = new Map<string, string>();
    for (const [src, t] of trees) if (t) out.set(src, show(t, true, 0, sub));
    const prelude = bodies.length
      ? [`local ${name}M, ${name}F = {}, {}`,
        `local function ${name}(i) local v = ${name}M[i] if v == nil then v = ${name}F[i]() and true or false ${name}M[i] = v end return v end`, ...bodies].join('\n')
      : '';
    return { prelude, out };
  } finally { enumRef = () => false; }
}

/** Whether a change (articy style) holds an "if"; false when it can't be read. */
export function changesHaveIf(src: string): boolean {
  if (!/\bif\b/.test(src)) return false;
  try { return hasIf(parse(src)); } catch { return false; }
}

// ---- Rules that can never hold ----

type Tri = boolean | undefined;
const CMP = new Set(['==', '!=', '<', '>', '<=', '>=']);

/**
 * Whether the tests can all hold at once, for some values of the memory items they read. Each item takes the values
 * the tests compare it with (and a number's neighbours, and one value none of them names); anything else (a function,
 * sums, two items compared with each other) is a yes/no of its own. Searched branch by branch, stopping as soon as the
 * rule is known; past a budget the answer is "yes" (only a sure "no" is reported). Rules written by a translator
 * sometimes hold a case that the cases before it cover ("the last ferry out of" a port, when neither port was taken).
 */
export function canHold(tests: (string | Node)[], budget = 20000): boolean {
  let nodes: Node[];
  try { nodes = tests.map(t => typeof t === 'string' ? exprOf(t) : t); } catch { return true; }
  const dom = new Map<string, Set<string>>();
  const atomKey = new Map<Node, string>();
  const lit = (v: Value) => typeof v === 'string' ? 's:' + v : typeof v === 'number' ? 'n:' + v : v === undefined ? 'nil' : 'b:' + v;
  const add = (name: string, ...vs: string[]) => { const d = dom.get(name) ?? new Set(); vs.forEach(x => d.add(x)); dom.set(name, d); };
  const scan = (n: Node) => {
    if (n.n === 'bin' && (n.op === '&&' || n.op === '||')) { scan(n.a); scan(n.b); return; }
    if (n.n === 'un' && n.op === '!') { scan(n.a); return; }
    if (n.n === 'var') { add(n.name, 'b:true', 'b:false'); return; }
    if (n.n === 'lit') return;
    if (n.n === 'bin' && CMP.has(n.op)) {
      const [v, l] = n.a.n === 'var' && n.b.n === 'lit' ? [n.a, n.b] : n.b.n === 'var' && n.a.n === 'lit' ? [n.b, n.a] : [null, null];
      if (v && l) {
        const x = l.v;
        if (typeof x === 'number') add(v.name, 'n:' + (x - 1), 'n:' + x, 'n:' + (x + 1));
        else if (typeof x === 'string') add(v.name, 's:' + x, 's:\u0000');
        else add(v.name, lit(x), 'b:true', 'b:false');
        return;
      }
    }
    const k = '?' + show(n);
    atomKey.set(n, k); add(k, 'b:true', 'b:false');
  };
  nodes.forEach(scan);
  const val = (s: string): Value => s.startsWith('s:') ? s.slice(2) : s.startsWith('n:') ? Number(s.slice(2)) : s === 'nil' ? undefined : s === 'b:true';
  const env = new Map<string, Value>();
  const known = (name: string) => env.has(name);
  const cmp = (op: string, a: Value, b: Value): boolean => {
    switch (op) {
      case '==': return a === b;
      case '!=': return a !== b;
      default: {
        if (typeof a !== 'number' || typeof b !== 'number') return false;   // Lua would fail; never holds
        return op === '<' ? a < b : op === '>' ? a > b : op === '<=' ? a <= b : a >= b;
      }
    }
  };
  let pick: string | null = null;
  const ev = (n: Node): Tri => {
    const k = atomKey.get(n);
    if (k !== undefined) { if (known(k)) return env.get(k) as boolean; pick ??= k; return undefined; }
    switch (n.n) {
      case 'lit': return truthy(n.v);
      case 'var': if (known(n.name)) return truthy(env.get(n.name)); pick ??= n.name; return undefined;
      case 'un': { const a = ev(n.a); return a === undefined ? undefined : !a; }
      case 'bin': {
        if (n.op === '&&') { const a = ev(n.a); if (a === false) return false; const b = ev(n.b); return b === false ? false : a === true && b === true ? true : undefined; }
        if (n.op === '||') { const a = ev(n.a); if (a === true) return true; const b = ev(n.b); return b === true ? true : a === false && b === false ? false : undefined; }
        const [v, l] = n.a.n === 'var' && n.b.n === 'lit' ? [n.a, n.b] : [n.b as Extract<Node, { n: 'var' }>, n.a as Extract<Node, { n: 'lit' }>];
        if (!known(v.name)) { pick ??= v.name; return undefined; }
        const x = env.get(v.name);
        return n.a === v ? cmp(n.op, x, l.v) : cmp(n.op, l.v, x);
      }
      default: return undefined;
    }
  };
  let steps = 0;
  const search = (): boolean => {
    if (++steps > budget) return true;
    pick = null;
    let all: Tri = true;
    for (const n of nodes) { const r = ev(n); if (r === false) return false; if (r === undefined) all = undefined; }
    if (all === true) return true;
    const name = pick;
    if (name === null) return true;
    for (const s of dom.get(name) ?? ['b:true', 'b:false']) {
      env.set(name, val(s));
      if (search()) { env.delete(name); return true; }
    }
    env.delete(name);
    return false;
  };
  return search();
}

/** A rule as a test (one, not a change). */
function exprOf(src: string): Node {
  const st = parse(src);
  if (st.length !== 1 || st[0].n === 'assign' || st[0].n === 'if') throw new Error('not one test');
  return st[0];
}

/** The cases of a chain ("if … elseif …", a text's choices, versions) that can never be the one taken: the cases
 *  before cover them, or their own rule can never hold. An empty rule always holds. */
/** The parts of a text (each its first choice whose rule holds) that can print the same sentence twice: pairs of
 *  choices of two different parts with the same text (a sentence, not a word or two) that can both be taken at once.
 *  [part, choice] indexes, first the earlier part. (A chain of cases turned into one part per case, each with only its
 *  own rule, printed the shared lines of every case that held.) */
export function repeatedChoices(parts: { choices: { rule: string; text: string }[] }[], minLength = 24): { a: [number, number]; b: [number, number]; text: string }[] {
  forgetIfFull();
  const k = `${minLength}\0` + parts.map(p => (p.choices ?? []).map(c => `${idOf(String(c.rule ?? ''))}:${idOf(String(c.text ?? ''))}`).join(',')).join('|');
  let r = repeatedMemo.get(k);
  if (!r) { r = repeatedChoicesNow(parts, minLength); repeatedMemo.set(k, r); }
  return r.map(x => ({ a: [...x.a] as [number, number], b: [...x.b] as [number, number], text: x.text }));
}
type Repeated = { a: [number, number]; b: [number, number]; text: string };
const repeatedMemo = memo<Repeated[]>();
function repeatedChoicesNow(parts: { choices: { rule: string; text: string }[] }[], minLength: number): Repeated[] {
  const taken = (p: { choices: { rule: string }[] }, j: number): Node | null => {
    const nodes: Node[] = [];
    try {
      for (let k = 0; k <= j; k++) {
        const r = String(p.choices[k].rule ?? '').trim();
        if (!r) { if (k < j) return null; continue; }   // a choice after one with no rule is never taken
        const n = exprOf(r);
        nodes.push(k === j ? n : { n: 'un', op: '!', a: n } as Node);
      }
    } catch { return null; }
    return nodes.reduce<Node | null>((acc, n) => acc ? { n: 'bin', op: '&&', a: acc, b: n } as Node : n, null) ?? exprOf('true');
  };
  const byText = new Map<string, [number, number][]>();
  parts.forEach((p, i) => (p.choices ?? []).forEach((c, j) => {
    const t = String(c.text ?? '').trim();
    if (t.length >= minLength) byText.set(t, [...(byText.get(t) ?? []), [i, j]]);
  }));
  const out: { a: [number, number]; b: [number, number]; text: string }[] = [];
  for (const [text, at] of byText) {
    if (new Set(at.map(x => x[0])).size < 2) continue;
    for (let x = 0; x < at.length; x++) for (let y = x + 1; y < at.length; y++) {
      if (at[x][0] === at[y][0]) continue;
      const ra = taken(parts[at[x][0]], at[x][1]), rb = taken(parts[at[y][0]], at[y][1]);
      if (ra && rb && canHold([ra, rb])) { out.push({ a: at[x], b: at[y], text }); x = at.length; break; }
    }
  }
  return out;
}

/** The last choice of a chain, taken when no rule before it holds, that says word for word what an earlier choice with
 *  a rule says: the index of that earlier choice, or -1. (3.1's "the first town not occupied, else Mave Nortus" sent
 *  the refugees to the occupied town when every town was taken.) */
export function fallbackRepeats(choices: { rule: string; text: string }[]): number {
  const open = (r: string) => { const t = String(r ?? '').trim(); return !t || t === 'true'; };
  const last = choices.at(-1);
  if (!last || choices.length < 2 || !open(last.rule) || !String(last.text ?? '').trim()) return -1;
  return choices.slice(0, -1).findIndex(c => !open(c.rule) && String(c.text ?? '').trim() === String(last.text).trim());
}

export function neverTaken(rules: string[]): number[] {
  if (rules.length < 2 && !rules.some(r => r.trim())) return [];
  forgetIfFull();
  const k = rules.map(idOf).join(',');
  let r = neverMemo.get(k);
  if (!r) { r = neverTakenNow(rules); neverMemo.set(k, r); }
  return [...r];
}
const neverMemo = memo<number[]>();
function neverTakenNow(rules: string[]): number[] {
  const out: number[] = [];
  const before: Node[] = [];
  for (const [i, r] of rules.entries()) {
    const src = r.trim();
    if (!src) { for (let j = i + 1; j < rules.length; j++) out.push(j); break; }
    let n: Node;
    try { n = exprOf(src); } catch { return out; }
    if (!canHold([n, ...before.map(b => ({ n: 'un', op: '!', a: b }) as Node)])) out.push(i);
    before.push(n);
  }
  return out;
}
