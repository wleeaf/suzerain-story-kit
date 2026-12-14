// A reader for the subset of C# the Zille War's content files are written in: classes with constants, fields,
// properties and methods; statements; expressions with strings, interpolation, lambdas, tuples and collection
// initialisers. Enough to run the mod's content builders (interp.ts) without the game; anything it can't read is
// skipped one member at a time and reported, never guessed.

export type Tok = { k: 'id' | 'num' | 'str' | 'istr' | 'chr' | 'op' | 'end'; v: string; parts?: (string | Tok[])[]; pos: number; fmt?: string[] };

const OPS = ['>>=', '<<=', '??=', '...', '=>', '==', '!=', '<=', '>=', '&&', '||', '??', '?.', '++', '--', '+=', '-=', '*=', '/=', '%=', '|=', '&=', '^=',
  '::', '<<', '..', '{', '}', '(', ')', '[', ']', ';', ',', '.', '?', ':', '+', '-', '*', '/', '%', '!', '~', '<', '>', '=', '&', '|', '^', '@', '#'];

export class CsError extends Error {}

export function lex(src: string, base = 0): Tok[] {
  const out: Tok[] = [];
  let i = 0;
  const n = src.length;
  while (i < n) {
    const c = src[i];
    if (c === ' ' || c === '\t' || c === '\r' || c === '\n') { i++; continue; }
    if (c === '/' && src[i + 1] === '/') { while (i < n && src[i] !== '\n') i++; continue; }
    if (c === '/' && src[i + 1] === '*') { const e = src.indexOf('*/', i + 2); i = e < 0 ? n : e + 2; continue; }
    // preprocessor lines (#if, #region, #pragma): skipped whole
    if (c === '#' && /^[ \t]*$/.test(src.slice(src.lastIndexOf('\n', i - 1) + 1, i))) { while (i < n && src[i] !== '\n') i++; continue; }
    const pos = base + i;
    // strings: "..", @"..", $"..", $@"..", @$"..", """raw"""
    if (c === '"' || ((c === '@' || c === '$') && (src[i + 1] === '"' || ((src[i + 1] === '@' || src[i + 1] === '$') && src[i + 2] === '"')))) {
      let j = i, interp = false, verbatim = false;
      while (src[j] === '@' || src[j] === '$') { if (src[j] === '$') interp = true; else verbatim = true; j++; }
      if (src.startsWith('"""', j)) {
        // raw string literal
        const e = src.indexOf('"""', j + 3);
        if (e < 0) throw new CsError('raw string not closed');
        let raw = src.slice(j + 3, e);
        if (raw.startsWith('\n') || raw.startsWith('\r\n')) {
          const lines = raw.split(/\r?\n/);
          const last = lines.at(-1)!;
          const indent = /^\s*$/.test(last) ? last.length : 0;
          raw = lines.slice(1, /^\s*$/.test(last) ? -1 : undefined).map(l => l.slice(indent)).join('\n');
        }
        out.push({ k: 'str', v: raw, pos }); i = e + 3; continue;
      }
      j++; // opening quote
      const parts: (string | Tok[])[] = [];
      const fmts: string[] = [];
      let s = '';
      for (;;) {
        if (j >= n) throw new CsError('string not closed');
        const d = src[j];
        if (verbatim && d === '"' && src[j + 1] === '"') { s += '"'; j += 2; continue; }
        if (d === '"') { j++; break; }
        if (!verbatim && d === '\\') {
          const e = src[j + 1];
          const map: Record<string, string> = { n: '\n', t: '\t', r: '\r', '0': '\0', '\\': '\\', '"': '"', "'": "'" };
          if (e === 'u') { s += String.fromCharCode(parseInt(src.slice(j + 2, j + 6), 16)); j += 6; continue; }
          s += map[e] ?? e; j += 2; continue;
        }
        if (interp && d === '{' && src[j + 1] === '{') { s += '{'; j += 2; continue; }
        if (interp && d === '}' && src[j + 1] === '}') { s += '}'; j += 2; continue; }
        if (interp && d === '{') {
          // find the matching close brace, minding nested strings and braces
          let depth = 1, k = j + 1;
          while (k < n && depth > 0) {
            const ch = src[k];
            if (ch === '"' ) { k++; while (k < n && src[k] !== '"') { if (src[k] === '\\') k++; k++; } k++; continue; }
            if (ch === "'") { k++; while (k < n && src[k] !== "'") { if (src[k] === '\\') k++; k++; } k++; continue; }
            if (ch === '{') depth++;
            else if (ch === '}') depth--;
            if (depth > 0) k++;
          }
          let inner = src.slice(j + 1, k);
          // format: {expr:fmt} (a top-level colon, not inside ?: or strings)
          let fmt = '';
          let d2 = 0, inStr = false, q = 0;
          for (let x = 0; x < inner.length; x++) {
            const ch = inner[x];
            if (inStr) { if (ch === '\\') x++; else if (ch === '"') inStr = false; continue; }
            if (ch === '"') { inStr = true; continue; }
            if (ch === '(' || ch === '[' || ch === '{') d2++;
            else if (ch === ')' || ch === ']' || ch === '}') d2--;
            else if (ch === '?' && d2 === 0 && inner[x + 1] !== '.' && inner[x + 1] !== '?' && inner[x - 1] !== '?') q++;
            else if (ch === ':' && d2 === 0) { if (q > 0) q--; else { fmt = inner.slice(x + 1); inner = inner.slice(0, x); break; } }
          }
          if (s) { parts.push(s); s = ''; }
          parts.push(lex(inner, base + j + 1));
          fmts.push(fmt);
          j = k + 1;
          continue;
        }
        s += d; j++;
      }
      if (s || !parts.length) parts.push(s);
      if (interp) out.push({ k: 'istr', v: '', parts, pos, fmt: fmts });
      else out.push({ k: 'str', v: parts.join(''), pos });
      i = j;
      continue;
    }
    if (c === "'") {
      let j = i + 1, s = '';
      if (src[j] === '\\') { const e = src[j + 1]; s = ({ n: '\n', t: '\t', r: '\r', '0': '\0' } as any)[e] ?? e; j += 2; }
      else { s = src[j]; j++; }
      if (src[j] !== "'") throw new CsError('char not closed');
      out.push({ k: 'chr', v: s, pos }); i = j + 1; continue;
    }
    if (/[0-9]/.test(c) || (c === '.' && /[0-9]/.test(src[i + 1] ?? ''))) {
      const m = /^(0x[0-9A-Fa-f_]+|[0-9_]*\.?[0-9_]+([eE][+-]?[0-9]+)?)[fFdDmMuUlL]*/.exec(src.slice(i))!;
      // a real number (a point, an exponent or an f/d/m suffix) keeps a mark: its arithmetic is not whole-number
      const real = /[.eE]/.test(m[1]) && !m[1].startsWith('0x') || /[fFdDmM]$/.test(m[0]);
      out.push({ k: 'num', v: m[1].replace(/_/g, '') + (real ? 'r' : ''), pos }); i += m[0].length; continue;
    }
    if (/[A-Za-z_]/.test(c) || (c === '@' && /[A-Za-z_]/.test(src[i + 1] ?? ''))) {
      const m = /^@?[A-Za-z_][A-Za-z0-9_]*/.exec(src.slice(i))!;
      out.push({ k: 'id', v: m[0].replace(/^@/, ''), pos }); i += m[0].length; continue;
    }
    const op = OPS.find(o => src.startsWith(o, i));
    if (!op) throw new CsError(`unexpected character ${JSON.stringify(c)} at ${pos}`);
    out.push({ k: 'op', v: op, pos }); i += op.length;
  }
  out.push({ k: 'end', v: '', pos: base + n });
  return out;
}

// ---- AST ----
export type Expr =
  | { t: 'lit'; v: any }
  | { t: 'istr'; parts: (string | Expr)[]; fmts: string[] }
  | { t: 'id'; name: string }
  | { t: 'mem'; o: Expr; name: string; safe?: boolean }
  | { t: 'call'; f: Expr; args: Arg[]; generic?: string }
  | { t: 'new'; type: string; args: Arg[]; init?: Expr[] | null; initObj?: [string, Expr][] }
  | { t: 'arr'; items: Expr[]; elem?: string }
  | { t: 'idx'; o: Expr; args: Expr[]; safe?: boolean }
  | { t: 'bin'; op: string; a: Expr; b: Expr }
  | { t: 'un'; op: string; a: Expr }
  | { t: 'post'; op: string; a: Expr }
  | { t: 'cond'; c: Expr; a: Expr; b: Expr }
  | { t: 'lambda'; params: string[]; body: Expr | Stmt[] }
  | { t: 'tuple'; items: Expr[]; names: (string | null)[] }
  | { t: 'assign'; op: string; target: Expr; v: Expr }
  | { t: 'is'; a: Expr; pat: Pattern }
  | { t: 'cast'; type: string; a: Expr }
  | { t: 'switch'; a: Expr; arms: { pat: Pattern; when?: Expr; v: Expr }[] }
  | { t: 'throw'; a: Expr }
  | { t: 'decl'; name: string; type?: string }          // "out int x" / "out var x"
  | { t: 'range'; a: Expr | null; b: Expr | null }
  | { t: 'hat'; a: Expr }                  // ^1
  | { t: 'typeof'; type: string }
  | { t: 'default' }
  | { t: 'unsup'; what: string };
export type Pattern =
  | { p: 'any' } | { p: 'const'; v: Expr } | { p: 'or'; a: Pattern; b: Pattern } | { p: 'and'; a: Pattern; b: Pattern }
  | { p: 'not'; a: Pattern } | { p: 'tuple'; items: Pattern[] } | { p: 'rel'; op: string; v: Expr } | { p: 'type'; type: string; name?: string } | { p: 'null' }
  /** A property pattern: not null, and each property (a path: "CitiesGained.Count") matches its pattern. */
  | { p: 'props'; props: { path: string[]; pat: Pattern }[]; name?: string };
export interface Arg { name?: string; v: Expr; ref?: 'out' | 'ref' | 'in' }

export type Stmt =
  | { t: 'expr'; e: Expr; pos: number }
  | { t: 'var'; decls: { name: string | string[]; v: Expr | null }[]; pos: number; type?: string }
  | { t: 'block'; body: Stmt[]; pos: number }
  | { t: 'if'; c: Expr; a: Stmt; b: Stmt | null; pos: number }
  | { t: 'foreach'; name: string | string[]; e: Expr; body: Stmt; pos: number }
  | { t: 'for'; init: Stmt[]; c: Expr | null; step: Expr[]; body: Stmt; pos: number }
  | { t: 'while'; c: Expr; body: Stmt; pos: number; doWhile?: boolean }
  | { t: 'return'; e: Expr | null; pos: number }
  | { t: 'break'; pos: number } | { t: 'continue'; pos: number }
  | { t: 'fn'; name: string; params: Param[]; body: Expr | Stmt[]; pos: number; type: string }
  | { t: 'try'; body: Stmt[]; fin: Stmt[] | null; pos: number }
  | { t: 'switch'; e: Expr; cases: { pats: (Pattern | 'default')[]; guards?: (Expr | undefined)[]; body: Stmt[] }[]; pos: number }
  | { t: 'throw'; e: Expr | null; pos: number }
  | { t: 'nop'; pos: number }
  | { t: 'yield'; e: Expr; pos: number };

export interface Param { name: string; def: Expr | null; type: string; params?: boolean }
export interface Member {
  kind: 'field' | 'method' | 'prop' | 'ctor';
  name: string; isStatic: boolean; isConst: boolean; type: string;
  init?: Expr | null; params?: Param[]; body?: Expr | Stmt[] | null; getter?: Expr | Stmt[] | null;
  pos: number; file: string; cls: string;
}
export interface ClassDecl { name: string; file: string; members: Member[]; usingStatic: string[]; nested: ClassDecl[]; outer?: string; enumValues?: string[]; bases: string[] }
export interface Skipped { file: string; cls: string; what: string; pos: number; why: string }

const MODIFIERS = new Set(['public', 'private', 'protected', 'internal', 'static', 'readonly', 'const', 'sealed', 'abstract', 'virtual', 'override',
  'partial', 'unsafe', 'extern', 'new', 'async', 'volatile', 'required', 'file']);
const TYPE_KW = new Set(['string', 'int', 'bool', 'float', 'double', 'long', 'object', 'var', 'void', 'char', 'decimal', 'byte', 'uint', 'short', 'dynamic']);

export class Parser {
  p = 0;
  toks: Tok[];
  file: string;
  constructor(toks: Tok[], file = '') { this.toks = toks; this.file = file; }
  get cur() { return this.toks[this.p]; }
  peek(o = 1) { return this.toks[Math.min(this.p + o, this.toks.length - 1)]; }
  is(v: string, o = 0) { const t = this.peek(o); return (t.k === 'op' || t.k === 'id') && t.v === v; }
  eat(v: string) { if (this.is(v)) { this.p++; return true; } return false; }
  need(v: string) { if (!this.eat(v)) throw new CsError(`expected "${v}" but found "${this.cur.v || this.cur.k}" at ${this.cur.pos}`); }
  ident(): string { const t = this.cur; if (t.k !== 'id') throw new CsError(`expected a name at ${t.pos}, found "${t.v}"`); this.p++; return t.v; }

  /** Skips a balanced group starting at an opening bracket. */
  skipGroup() {
    const open = this.cur.v, close = ({ '(': ')', '[': ']', '{': '}', '<': '>' } as any)[open];
    let d = 0;
    do {
      if (this.cur.k === 'end') return;
      if (this.cur.k === 'op' && this.cur.v === open) d++;
      else if (this.cur.k === 'op' && this.cur.v === close) d--;
      this.p++;
    } while (d > 0);
  }

  // ---- types ----
  /** Tries to read a type at the current position; returns its text or null (and leaves the position unchanged). */
  tryType(): string | null {
    const save = this.p;
    try {
      const t = this.type();
      return t;
    } catch { this.p = save; return null; }
  }
  type(): string {
    let s = '';
    if (this.is('(')) {
      // tuple type (int a, string b)
      this.p++;
      const parts: string[] = [];
      while (!this.is(')')) {
        let part = this.type();
        if (this.cur.k === 'id' && !this.is(',', 0)) part += ' ' + this.ident();
        parts.push(part);
        if (!this.eat(',')) break;
      }
      this.need(')');
      s = `(${parts.join(',')})`;
    } else {
      if (this.cur.k !== 'id') throw new CsError('not a type');
      s = this.ident();
      while (this.is('.') && this.peek().k === 'id') { this.p++; s += '.' + this.ident(); }
      if (this.is('::')) { this.p++; s += '::' + this.ident(); }
      if (this.is('<')) {
        // generic arguments: only accept if it closes into a type list
        const save = this.p;
        this.p++;
        const args: string[] = [];
        try {
          while (!this.is('>')) { args.push(this.type()); if (!this.eat(',')) break; }
          this.need('>');
          s += `<${args.join(',')}>`;
        } catch { this.p = save; throw new CsError('not a type'); }
      }
    }
    while (true) {
      if (this.is('?') && this.nullableFollows()) { this.p++; s += '?'; continue; }
      if (this.is('[') && (this.is(']', 1) || this.is(',', 1))) { this.p++; while (this.eat(',')); this.need(']'); s += '[]'; continue; }
      if (this.is('*')) { this.p++; s += '*'; continue; }
      break;
    }
    return s;
  }
  /** After "T", whether "?" makes T nullable: a name follows, then something that ends a declaration. */
  nullableFollows() {
    const a = this.peek(1), b = this.peek(2);
    if (a.k === 'op' && (a.v === '[' || a.v === ')' || a.v === ',' || a.v === '>')) return true;
    if (a.k !== 'id') return false;
    return b.k === 'op' && ['(', '=', ';', ',', ')', '{', '=>'].includes(b.v) || b.k === 'end';
  }
  /** Whether the token at offset o can start an expression (to tell "T?" from "a ? b : c"). */
  startsExpr(o: number) {
    const t = this.peek(o);
    if (t.k === 'id') {
      // "string? name =" vs "a ? b : c": a name followed by = ; , ) means a declaration
      const n = this.peek(o + 1);
      if (n.k === 'op' && ['=', ';', ',', ')'].includes(n.v)) return false;
      return true;
    }
    return t.k !== 'op' || ['(', '!', '-', '"', '$', '@', 'new'].includes(t.v);
  }

  // ---- files ----
  parseFile(): ClassDecl[] {
    const classes: ClassDecl[] = [];
    const usingStatic: string[] = [];
    while (this.cur.k !== 'end') {
      if (this.is('using')) {
        this.p++;
        if (this.is('static')) { this.p++; const t = this.type(); usingStatic.push(t.split('.').at(-1)!); this.need(';'); continue; }
        while (!this.is(';') && this.cur.k !== 'end') this.p++;
        this.eat(';');
        continue;
      }
      if (this.is('namespace')) {
        this.p++; this.type();
        if (this.eat(';')) continue;
        if (this.is('{')) { this.p++; continue; }
      }
      if (this.is('}')) { this.p++; continue; }
      if (this.is('[')) { this.skipGroup(); continue; }
      const c = this.typeDecl(usingStatic);
      if (c) classes.push(c);
    }
    return classes;
  }

  typeDecl(usingStatic: string[], outer?: string): ClassDecl | null {
    while (this.cur.k === 'id' && MODIFIERS.has(this.cur.v)) this.p++;
    if (this.is('[')) { this.skipGroup(); return null; }
    const kw = this.cur.v;
    if (!['class', 'struct', 'record', 'enum', 'interface'].includes(kw)) {
      // not a type: skip to the next ; or a balanced block
      while (!this.is(';') && !this.is('{') && this.cur.k !== 'end') this.p++;
      if (this.is('{')) this.skipGroup(); else this.eat(';');
      return null;
    }
    this.p++;
    if (kw === 'record' && (this.is('class') || this.is('struct'))) this.p++;
    const name = this.ident();
    const decl: ClassDecl = { name, file: this.file, members: [], usingStatic, nested: [], outer, bases: [] };
    if (this.is('<')) this.skipGroup();
    if (kw === 'record' && this.is('(')) {
      // positional record: parameters become properties set by the constructor
      const params = this.params();
      decl.members.push({ kind: 'ctor', name, isStatic: false, isConst: false, type: name, params, body: params.map(p => ({ t: 'expr', pos: 0, e: { t: 'assign', op: '=', target: { t: 'mem', o: { t: 'id', name: 'this' }, name: p.name }, v: { t: 'id', name: p.name } } } as Stmt)), pos: this.cur.pos, file: this.file, cls: name });
    }
    if (this.eat(':')) { while (!this.is('{') && !this.is(';') && !this.is('where') && this.cur.k !== 'end') { if (this.cur.k === 'id') decl.bases.push(this.cur.v); this.p++; } }
    while (this.is('where')) { while (!this.is('{') && !this.is(';')) this.p++; }
    if (this.eat(';')) return decl;
    if (kw === 'enum') {
      this.need('{');
      decl.enumValues = [];
      while (!this.is('}')) {
        if (this.is('[')) { this.skipGroup(); continue; }
        decl.enumValues.push(this.ident());
        if (this.eat('=')) while (!this.is(',') && !this.is('}')) this.p++;
        this.eat(',');
      }
      this.need('}');
      return decl;
    }
    if (kw === 'interface') { this.skipGroup(); return decl; }
    this.need('{');
    while (!this.is('}') && this.cur.k !== 'end') {
      const start = this.p;
      try { this.member(decl, usingStatic); }
      catch (e: any) {
        // skip the member: to the next ; at this depth or past a balanced block
        this.p = start;
        let d = 0;
        while (this.cur.k !== 'end') {
          if (this.is('{') || this.is('(') || this.is('[')) d++;
          else if (this.is('}') || this.is(')') || this.is(']')) { if (d === 0) break; d--; if (d === 0 && this.toks[this.p].v === '}') { this.p++; if (!this.is(';')) break; } }
          else if (this.is(';') && d === 0) { this.p++; break; }
          if (this.cur.k !== 'end') this.p++;
        }
        skipped.push({ file: this.file, cls: name, what: this.toks[start]?.v ?? '', pos: this.toks[start]?.pos ?? 0, why: e.message });
      }
    }
    this.need('}');
    this.eat(';');
    return decl;
  }

  member(decl: ClassDecl, usingStatic: string[]) {
    const pos = this.cur.pos;
    if (this.is('[')) { this.skipGroup(); return; }
    let isStatic = false, isConst = false;
    while (this.cur.k === 'id' && MODIFIERS.has(this.cur.v)) {
      if (this.cur.v === 'static') isStatic = true;
      if (this.cur.v === 'const') { isConst = true; isStatic = true; }
      this.p++;
    }
    if (['class', 'struct', 'record', 'enum', 'interface'].includes(this.cur.v) && !(this.cur.v === 'record' && this.is('(', 1))) {
      const save = this.p;
      // a nested type: give it the outer modifiers back
      this.p = save;
      const c = this.typeDecl(usingStatic, decl.name);
      if (c) decl.nested.push(c);
      return;
    }
    if (this.is('delegate') || this.is('event')) { while (!this.is(';')) this.p++; this.p++; return; }
    // constructor: Name(
    if (this.cur.k === 'id' && this.cur.v === decl.name && this.is('(', 1)) {
      this.p++;
      const params = this.params();
      if (this.eat(':')) { this.ident(); this.skipGroup(); }
      const body = this.methodBody();
      decl.members.push({ kind: 'ctor', name: decl.name, isStatic, isConst, type: decl.name, params, body, pos, file: this.file, cls: decl.name });
      return;
    }
    // operator / implicit
    if (this.is('implicit') || this.is('explicit')) { while (!this.is('{') && !this.is('=>')) this.p++; if (this.is('=>')) { while (!this.is(';')) this.p++; this.p++; } else this.skipGroup(); return; }
    const type = this.type();
    if (this.is('operator')) { while (!this.is('{') && !this.is('=>')) this.p++; if (this.is('=>')) { while (!this.is(';')) this.p++; this.p++; } else this.skipGroup(); return; }
    let name = this.ident();
    while (this.is('.')) { this.p++; name = this.ident(); }
    if (this.is('<')) this.skipGroup();
    if (this.is('(')) {
      const params = this.params();
      while (this.is('where')) { while (!this.is('{') && !this.is('=>') && !this.is(';')) this.p++; }
      const body = this.methodBody();
      decl.members.push({ kind: 'method', name, isStatic, isConst, type, params, body, pos, file: this.file, cls: decl.name });
      return;
    }
    if (this.is('{')) {
      // property with accessors
      this.p++;
      let getter: Expr | Stmt[] | null = null;
      while (!this.is('}')) {
        while (this.cur.k === 'id' && MODIFIERS.has(this.cur.v)) this.p++;
        if (this.is('[')) { this.skipGroup(); continue; }
        const acc = this.ident();
        if (this.eat(';')) continue;
        if (this.is('=>')) { this.p++; const e = this.expr(); this.need(';'); if (acc === 'get') getter = e; continue; }
        if (this.is('{')) { const b = this.block(); if (acc === 'get') getter = b; continue; }
      }
      this.need('}');
      let init: Expr | null = null;
      if (this.eat('=')) { init = this.expr(); this.need(';'); }
      decl.members.push({ kind: 'prop', name, isStatic, isConst, type, getter, init, pos, file: this.file, cls: decl.name });
      return;
    }
    if (this.is('=>')) {
      this.p++;
      const e = this.expr();
      this.need(';');
      decl.members.push({ kind: 'prop', name, isStatic, isConst, type, getter: e, pos, file: this.file, cls: decl.name });
      return;
    }
    // field(s)
    for (;;) {
      let init: Expr | null = null;
      if (this.eat('=')) init = this.is('{') ? this.arrayInit() : this.expr();
      decl.members.push({ kind: 'field', name, isStatic, isConst, type, init, pos, file: this.file, cls: decl.name });
      if (this.eat(',')) { name = this.ident(); continue; }
      break;
    }
    this.need(';');
  }

  params(): Param[] {
    this.need('(');
    const out: Param[] = [];
    while (!this.is(')')) {
      if (this.is('[')) { this.skipGroup(); continue; }
      let isParams = false;
      while (['this', 'params', 'ref', 'out', 'in', 'scoped'].includes(this.cur.v) && this.cur.k === 'id') { if (this.cur.v === 'params') isParams = true; this.p++; }
      const type = this.type();
      const name = this.ident();
      let def: Expr | null = null;
      if (this.eat('=')) def = this.expr();
      out.push({ name, def, type, params: isParams });
      if (!this.eat(',')) break;
    }
    this.need(')');
    return out;
  }

  methodBody(): Expr | Stmt[] | null {
    if (this.eat(';')) return null;
    if (this.is('=>')) { this.p++; const e = this.expr(); this.need(';'); return e; }
    return this.block();
  }

  // ---- statements ----
  block(): Stmt[] {
    this.need('{');
    const out: Stmt[] = [];
    while (!this.is('}')) {
      if (this.cur.k === 'end') throw new CsError('block not closed');
      out.push(this.stmt());
    }
    this.need('}');
    return out;
  }
  stmt(): Stmt {
    const pos = this.cur.pos;
    if (this.is('{')) return { t: 'block', body: this.block(), pos };
    if (this.eat(';')) return { t: 'nop', pos };
    if (this.is('if')) {
      this.p++; this.need('('); const c = this.expr(); this.need(')');
      const a = this.stmt();
      const b = this.eat('else') ? this.stmt() : null;
      return { t: 'if', c, a, b, pos };
    }
    if (this.is('foreach')) {
      this.p++; this.need('(');
      let name: string | string[];
      if (this.is('var') && this.is('(', 1)) { this.p += 2; const ns: string[] = []; while (!this.is(')')) { ns.push(this.ident()); this.eat(','); } this.need(')'); name = ns; }
      else if (this.is('(')) {
        // (int a, string b)
        this.p++; const ns: string[] = [];
        while (!this.is(')')) { if (this.is('_') && (this.is(',', 1) || this.is(')', 1))) { this.p++; ns.push('_'); } else { this.type(); ns.push(this.ident()); } this.eat(','); }
        this.need(')'); name = ns;
      } else { this.type(); name = this.ident(); }
      this.need('in');
      const e = this.expr(); this.need(')');
      return { t: 'foreach', name, e, body: this.stmt(), pos };
    }
    if (this.is('for')) {
      this.p++; this.need('(');
      const init: Stmt[] = [];
      if (!this.is(';')) init.push(this.simpleStmt());
      while (this.eat(',')) init.push(this.simpleStmt());
      this.need(';');
      const c = this.is(';') ? null : this.expr(); this.need(';');
      const step: Expr[] = [];
      while (!this.is(')')) { step.push(this.expr()); if (!this.eat(',')) break; }
      this.need(')');
      return { t: 'for', init, c, step, body: this.stmt(), pos };
    }
    if (this.is('while')) { this.p++; this.need('('); const c = this.expr(); this.need(')'); return { t: 'while', c, body: this.stmt(), pos }; }
    if (this.is('do')) { this.p++; const body = this.stmt(); this.need('while'); this.need('('); const c = this.expr(); this.need(')'); this.need(';'); return { t: 'while', c, body, pos, doWhile: true }; }
    if (this.is('yield')) { this.p++; if (this.eat('break')) { this.need(';'); return { t: 'return', e: null, pos }; } this.need('return'); const e = this.expr(); this.need(';'); return { t: 'yield', e, pos }; }
    if (this.is('return')) { this.p++; const e = this.is(';') ? null : this.expr(); this.need(';'); return { t: 'return', e, pos }; }
    if (this.is('break')) { this.p++; this.need(';'); return { t: 'break', pos }; }
    if (this.is('continue')) { this.p++; this.need(';'); return { t: 'continue', pos }; }
    if (this.is('throw')) { this.p++; const e = this.is(';') ? null : this.expr(); this.need(';'); return { t: 'throw', e, pos }; }
    if (this.is('try')) {
      this.p++;
      const body = this.block();
      let fin: Stmt[] | null = null;
      while (this.is('catch')) { this.p++; if (this.is('(')) this.skipGroup(); if (this.is('when')) { this.p++; this.skipGroup(); } this.block(); }
      if (this.eat('finally')) fin = this.block();
      return { t: 'try', body, fin, pos };
    }
    if (this.is('switch')) {
      this.p++; this.need('('); const e = this.expr(); this.need(')'); this.need('{');
      const cases: { pats: (Pattern | 'default')[]; guards: (Expr | undefined)[]; body: Stmt[] }[] = [];
      while (!this.is('}')) {
        const pats: (Pattern | 'default')[] = [], guards: (Expr | undefined)[] = [];
        while (this.is('case') || this.is('default')) {
          if (this.eat('default')) { this.need(':'); pats.push('default'); guards.push(undefined); continue; }
          this.p++; pats.push(this.pattern());
          // "case X when rule:" (the case holds only while the rule does)
          guards.push(this.is('when') ? (this.p++, this.conditional()) : undefined);
          this.need(':');
        }
        const body: Stmt[] = [];
        while (!this.is('case') && !this.is('default') && !this.is('}')) body.push(this.stmt());
        cases.push({ pats, guards, body });
      }
      this.need('}');
      return { t: 'switch', e, cases, pos };
    }
    if (this.is('using') && this.is('(', 1)) { this.p++; this.skipGroup(); return this.stmt(); }
    if (this.is('using')) { this.p++; return this.stmt(); }
    if (this.is('lock')) { this.p++; this.skipGroup(); return this.stmt(); }
    if (this.is('checked') || this.is('unchecked')) { this.p++; return this.stmt(); }
    // local function: Type Name(...) { } / =>
    {
      const save = this.p;
      while (this.cur.k === 'id' && (this.cur.v === 'static' || this.cur.v === 'async')) this.p++;
      const ty = this.tryType();
      if (ty && this.cur.k === 'id' && this.is('<', 1)) { const s1 = this.p; this.p++; this.skipGroup(); if (!this.is('(')) this.p = s1; else { this.p = s1; this.toks.splice(s1 + 1, 0); } }
      if (ty && this.cur.k === 'id' && (this.is('(', 1) || this.is('<', 1))) {
        const name = this.ident();
        if (this.is('<')) this.skipGroup();
        const saveP = this.p;
        try {
          const params = this.params();
          if (this.is('{') || this.is('=>')) {
            const body = this.methodBody()!;
            return { t: 'fn', name, params, body, pos, type: ty };
          }
        } catch { /* not a local function */ }
        this.p = saveP;
      }
      this.p = save;
    }
    const s = this.simpleStmt();
    this.need(';');
    return s;
  }
  /** A declaration or an expression statement (no trailing ;). */
  simpleStmt(): Stmt {
    const pos = this.cur.pos;
    const save = this.p;
    if (this.is('const')) this.p++;
    // (int a, string b) = ... : a deconstructing declaration
    if (this.is('(')) {
      const s0 = this.p;
      try {
        this.p++;
        const ns: string[] = [];
        while (!this.is(')')) {
          if (this.is('_') && (this.is(',', 1) || this.is(')', 1))) { this.p++; ns.push('_'); }
          else { this.type(); ns.push(this.ident()); }
          if (!this.eat(',')) break;
        }
        this.need(')');
        if (this.is('=') && ns.length > 1) { this.p++; return { t: 'var', decls: [{ name: ns, v: this.expr() }], pos }; }
      } catch { /* an expression */ }
      this.p = s0;
    }
    // var (a, b) = ...
    if (this.is('var') && this.is('(', 1)) {
      this.p += 2; const ns: string[] = [];
      while (!this.is(')')) { ns.push(this.ident()); this.eat(','); }
      this.need(')'); this.need('=');
      return { t: 'var', decls: [{ name: ns, v: this.expr() }], pos };
    }
    const ty = this.tryType();
    if (ty && this.cur.k === 'id' && (this.is('=', 1) || this.is(';', 1) || this.is(',', 1)) && !TYPE_KW.has(this.cur.v)) {
      const decls: { name: string; v: Expr | null }[] = [];
      for (;;) {
        const name = this.ident();
        let v: Expr | null = null;
        if (this.eat('=')) v = this.is('{') ? this.arrayInit() : this.expr();
        decls.push({ name, v });
        if (!this.eat(',')) break;
      }
      return { t: 'var', decls, pos, type: ty };
    }
    this.p = save;
    return { t: 'expr', e: this.expr(), pos };
  }

  arrayInit(): Expr {
    this.need('{');
    const items: Expr[] = [];
    while (!this.is('}')) { items.push(this.is('{') ? this.arrayInit() : this.expr()); if (!this.eat(',')) break; }
    this.need('}');
    return { t: 'arr', items };
  }

  // ---- patterns ----
  pattern(): Pattern {
    let a = this.patternAnd();
    while (this.is('or')) { this.p++; a = { p: 'or', a, b: this.patternAnd() }; }
    return a;
  }
  patternAnd(): Pattern {
    let a = this.patternUn();
    while (this.is('and')) { this.p++; a = { p: 'and', a, b: this.patternUn() }; }
    return a;
  }
  patternUn(): Pattern {
    if (this.is('not')) { this.p++; return { p: 'not', a: this.patternUn() }; }
    if (this.is('(')) {
      this.p++;
      const items = [this.pattern()];
      while (this.eat(',')) items.push(this.pattern());
      this.need(')');
      return items.length === 1 ? items[0] : { p: 'tuple', items };
    }
    if (this.is('_')) { this.p++; return { p: 'any' }; }
    if (this.is('{')) {
      // { Won: true, CitiesGained.Count: > 0 } first
      const save = this.p;
      const props: { path: string[]; pat: Pattern }[] = [];
      let ok = true;
      this.p++;
      while (!this.is('}')) {
        if (this.cur.k !== 'id') { ok = false; break; }
        const path = [this.ident()];
        while (this.eat('.')) path.push(this.ident());
        if (!this.eat(':')) { ok = false; break; }
        props.push({ path, pat: this.pattern() });
        if (!this.eat(',')) break;
      }
      if (ok && this.is('}')) this.p++;
      else { this.p = save; this.skipGroup(); props.length = 0; ok = false; }
      const name = this.cur.k === 'id' && !['and', 'or', 'when'].includes(this.cur.v) ? this.ident() : undefined;
      return ok ? { p: 'props', props, name } : { p: 'type', type: 'object', name };
    }
    if (this.is('null')) { this.p++; return { p: 'null' }; }
    for (const op of ['<=', '>=', '<', '>']) if (this.is(op)) { this.p++; return { p: 'rel', op, v: this.unary() }; }
    if (this.cur.k === 'str' || this.cur.k === 'num' || this.cur.k === 'chr' || this.is('true') || this.is('false') || this.is('-')) return { p: 'const', v: this.unary() };
    // a type (with an optional name) or a constant name
    const save = this.p;
    const ty = this.tryType();
    if (ty && this.cur.k === 'id' && !['and', 'or', 'when'].includes(this.cur.v)) return { p: 'type', type: ty, name: this.ident() };
    if (ty && ['string', 'int', 'bool', 'float', 'double', 'long', 'object'].includes(ty)) return { p: 'type', type: ty };
    this.p = save;
    return { p: 'const', v: this.unary() };
  }

  // ---- expressions ----
  expr(): Expr { return this.assignment(); }
  assignment(): Expr {
    // lambda: x => ..., (a, b) => ..., () => ...
    const lam = this.tryLambda();
    if (lam) return lam;
    if (this.is('throw')) { this.p++; return { t: 'throw', a: this.expr() }; }
    const a = this.conditional();
    for (const op of ['=', '+=', '-=', '*=', '/=', '%=', '??=', '|=', '&=', '^=']) {
      if (this.is(op)) { this.p++; const v = this.is('{') ? this.arrayInit() : this.assignment(); return { t: 'assign', op, target: a, v }; }
    }
    return a;
  }
  tryLambda(): Expr | null {
    const save = this.p;
    if (this.is('static')) this.p++;
    if (this.cur.k === 'id' && this.is('=>', 1)) {
      const name = this.ident(); this.p++;
      return { t: 'lambda', params: [name], body: this.is('{') ? this.block() : this.expr() };
    }
    if (this.is('(')) {
      // (a, b) => or (int a, string b) =>
      let k = this.p + 1, d = 1;
      while (k < this.toks.length && d > 0) { const t = this.toks[k]; if (t.k === 'op' && t.v === '(') d++; else if (t.k === 'op' && t.v === ')') d--; k++; }
      if (this.toks[k]?.k === 'op' && this.toks[k].v === '=>') {
        this.p++;
        const ps: string[] = [];
        while (!this.is(')')) {
          const ids: string[] = [];
          while (!this.is(',') && !this.is(')')) { if (this.cur.k === 'id') ids.push(this.cur.v); this.p++; }
          ps.push(ids.at(-1) ?? '_');
          this.eat(',');
        }
        this.need(')'); this.need('=>');
        return { t: 'lambda', params: ps, body: this.is('{') ? this.block() : this.expr() };
      }
    }
    this.p = save;
    return null;
  }
  conditional(): Expr {
    const c = this.coalesce();
    if (this.is('?')) {
      this.p++;
      const a = this.expr();
      this.need(':');
      const b = this.expr();
      return { t: 'cond', c, a, b };
    }
    return c;
  }
  coalesce(): Expr {
    const a = this.binary(0);
    if (this.is('??')) { this.p++; return { t: 'bin', op: '??', a, b: this.coalesce() }; }
    return a;
  }
  static PREC: string[][] = [['||'], ['&&'], ['|'], ['^'], ['&'], ['==', '!='], ['<', '>', '<=', '>=', 'is', 'as'], ['<<', '>>'], ['+', '-'], ['*', '/', '%'], ['..']];
  binary(level: number): Expr {
    if (level >= Parser.PREC.length) return this.switchExpr();
    let a = this.binary(level + 1);
    for (;;) {
      const op = Parser.PREC[level].find(o => this.is(o) || (o === '>>' && this.is('>') && this.is('>', 1) && this.toks[this.p + 1].pos === this.cur.pos + 1));
      if (!op) break;
      if (op === '>>') { this.p += 2; a = { t: 'bin', op, a, b: this.binary(level + 1) }; continue; }
      this.p++;
      if (op === 'is') { a = { t: 'is', a, pat: this.pattern() }; continue; }
      if (op === 'as') { this.type(); continue; }
      if (op === '..') { a = { t: 'range', a, b: this.binary(level + 1) }; continue; }
      a = { t: 'bin', op, a, b: this.binary(level + 1) };
    }
    return a;
  }
  switchExpr(): Expr {
    const a = this.unary();
    if (this.is('switch') && this.is('{', 1)) {
      this.p += 2;
      const arms: { pat: Pattern; when?: Expr; v: Expr }[] = [];
      while (!this.is('}')) {
        const pat = this.pattern();
        let when: Expr | undefined;
        if (this.is('when')) { this.p++; when = this.conditional(); }
        this.need('=>');
        arms.push({ pat, when, v: this.expr() });
        if (!this.eat(',')) break;
      }
      this.need('}');
      return { t: 'switch', a, arms };
    }
    return a;
  }
  unary(): Expr {
    for (const op of ['!', '-', '+', '~', '++', '--']) if (this.is(op)) { this.p++; return { t: 'un', op, a: this.unary() }; }
    if (this.is('^')) { this.p++; return { t: 'hat', a: this.unary() }; }
    if (this.is('..')) { this.p++; return { t: 'range', a: null, b: this.is(']') ? null : this.unary() }; }
    // cast: (Type)expr, only for known simple types
    if (this.is('(') && this.peek().k === 'id' && (TYPE_KW.has(this.peek().v) || /^[A-Z]/.test(this.peek().v))) {
      let k = 1;
      while (this.peek(k).k === 'id' && this.is('.', k + 1)) k += 2;
      if (this.peek(k).k === 'id' && this.is(')', k + 1) && this.castFollows(k + 2) && (k > 1 || TYPE_KW.has(this.peek().v) || this.castFollows(k + 2) && this.peek(k + 2).k === 'id')) {
        this.p++; let type = this.ident(); while (this.eat('.')) type += '.' + this.ident(); this.need(')');
        return { t: 'cast', type, a: this.unary() };
      }
    }
    return this.postfix(this.primary());
  }
  castFollows(o: number) {
    const t = this.peek(o);
    return t.k === 'id' || t.k === 'num' || t.k === 'str' || t.k === 'istr' || (t.k === 'op' && t.v === '(');
  }
  postfix(e: Expr): Expr {
    for (;;) {
      if (this.is('.') || this.is('?.')) {
        const safe = this.cur.v === '?.';
        this.p++;
        if (safe && this.is('[')) { this.p++; const args: Expr[] = []; while (!this.is(']')) { args.push(this.expr()); this.eat(','); } this.need(']'); e = { t: 'idx', o: e, args, safe }; continue; }
        const name = this.ident();
        e = { t: 'mem', o: e, name, safe };
        continue;
      }
      if (this.is('<') && e.t === 'mem' || this.is('<') && e.t === 'id') {
        // generic call Foo<T>(...)
        const save = this.p;
        try {
          this.p++;
          const ts: string[] = [];
          while (!this.is('>')) { ts.push(this.type()); if (!this.eat(',')) break; }
          this.need('>');
          if (this.is('(')) { const args = this.args(); e = { t: 'call', f: e, args, generic: ts.join(',') }; continue; }
          if (this.is('.')) continue;
        } catch { /* comparison */ }
        this.p = save;
      }
      if (this.is('(')) { e = { t: 'call', f: e, args: this.args() }; continue; }
      if (this.is('[')) {
        this.p++; const args: Expr[] = [];
        while (!this.is(']')) { args.push(this.expr()); if (!this.eat(',')) break; }
        this.need(']');
        e = { t: 'idx', o: e, args };
        continue;
      }
      if (this.is('++') || this.is('--')) { const op = this.cur.v; this.p++; e = { t: 'post', op, a: e }; continue; }
      if (this.is('with') && this.is('{', 1)) { this.p++; this.skipGroup(); e = { t: 'unsup', what: 'a "with" expression' }; continue; }
      if (this.is('!') && !this.is('=', 1)) {
        // null-forgiving operator: only when followed by something that can't start an operand
        const n = this.peek();
        if (n.k === 'op' && ['.', ')', ';', ',', ']', '?.', '}'].includes(n.v)) { this.p++; continue; }
      }
      break;
    }
    return e;
  }
  args(): Arg[] {
    this.need('(');
    const out: Arg[] = [];
    while (!this.is(')')) {
      let name: string | undefined;
      if (this.cur.k === 'id' && this.is(':', 1) && !this.is('::', 1)) { name = this.ident(); this.p++; }
      let ref: Arg['ref'];
      if (this.is('out') || this.is('ref') || this.is('in')) { ref = this.cur.v as Arg['ref']; this.p++; }
      const s0 = this.p;
      const ot = ref === 'out' ? this.tryType() : null;
      const isDecl = !!ot && this.cur.k === 'id' && (this.is(',', 1) || this.is(')', 1));
      if (!isDecl) this.p = s0;
      if (isDecl) { out.push({ name, ref, v: { t: 'decl', name: this.ident(), type: ot! } }); }
      else if (ref === 'out' && this.is('_')) { this.p++; out.push({ name, ref, v: { t: 'decl', name: '_' } }); }
      else out.push({ name, ref, v: this.expr() });
      if (!this.eat(',')) break;
    }
    this.need(')');
    return out;
  }
  primary(): Expr {
    const t = this.cur;
    if (t.k === 'str') { this.p++; return { t: 'lit', v: t.v }; }
    if (t.k === 'chr') { this.p++; return { t: 'lit', v: { char: t.v } }; }
    if (t.k === 'num') { this.p++; return t.v.endsWith('r') ? { t: 'lit', v: Number(t.v.slice(0, -1)), real: true } as Expr : { t: 'lit', v: t.v.startsWith('0x') ? parseInt(t.v, 16) : Number(t.v) }; }
    if (t.k === 'istr') {
      this.p++;
      const parts: (string | Expr)[] = t.parts!.map(p => typeof p === 'string' ? p : new Parser(p as Tok[], this.file).expr());
      return { t: 'istr', parts, fmts: t.fmt ?? [] };
    }
    if (t.k === 'op' && t.v === '(') {
      this.p++;
      let firstName: string | null = null;
      if (this.cur.k === 'id' && this.is(':', 1)) { firstName = this.ident(); this.p++; }
      const first = this.expr();
      if (this.is(',') || (first.t === 'id' && this.cur.k === 'id' && false)) {
        const items = [first]; const names: (string | null)[] = [firstName];
        while (this.eat(',')) {
          if (this.cur.k === 'id' && this.is(':', 1)) { const nm = this.ident(); this.p++; names.push(nm); } else names.push(null);
          items.push(this.expr());
        }
        this.need(')');
        return { t: 'tuple', items, names };
      }
      this.need(')');
      return first;
    }
    if (t.k === 'op' && t.v === '[') {
      // collection expression [a, b]
      this.p++; const items: Expr[] = [];
      while (!this.is(']')) { items.push(this.expr()); if (!this.eat(',')) break; }
      this.need(']');
      return { t: 'arr', items };
    }
    if (t.k === 'op' && t.v === '{') return this.arrayInit();
    if (t.k === 'id') {
      switch (t.v) {
        case 'true': this.p++; return { t: 'lit', v: true };
        case 'false': this.p++; return { t: 'lit', v: false };
        case 'null': this.p++; return { t: 'lit', v: null };
        case 'default': this.p++; if (this.is('(')) this.skipGroup(); return { t: 'default' };
        case 'typeof': this.p++; this.need('('); { const ty = this.type(); this.need(')'); return { t: 'typeof', type: ty }; }
        case 'nameof': { this.p++; this.need('('); let last = ''; let d = 1; while (d > 0) { if (this.is('(')) d++; else if (this.is(')')) { d--; if (d === 0) break; } if (this.cur.k === 'id') last = this.cur.v; this.p++; } this.need(')'); return { t: 'lit', v: last }; }
        case 'new': return this.newExpr();
        case 'stackalloc': throw new CsError('stackalloc');
      }
      this.p++;
      return { t: 'id', name: t.v };
    }
    throw new CsError(`unexpected "${t.v || t.k}" at ${t.pos}`);
  }
  newExpr(): Expr {
    this.need('new');
    if (this.is('[')) {
      this.p++; this.need(']');
      return this.arrayInit();
    }
    if (this.is('(')) {
      const s0 = this.p;
      const ty = this.tryType();
      if (ty && this.is('[')) { while (this.is('[')) this.skipGroup(); return this.arrayInit(); }
      if (ty && ty.endsWith('[]') && this.is('{')) return this.arrayInit();
      this.p = s0;
      const args = this.args(); return this.newRest('?', args);
    }
    if (this.is('{')) {
      // anonymous object new { A = 1 }
      this.p++;
      const props: [string, Expr][] = [];
      while (!this.is('}')) {
        const e = this.expr();
        if (e.t === 'assign' && e.target.t === 'id') props.push([e.target.name, e.v]);
        else if (e.t === 'id') props.push([e.name, e]);
        else if (e.t === 'mem') props.push([e.name, e]);
        if (!this.eat(',')) break;
      }
      this.need('}');
      return { t: 'new', type: '$anon', args: [], initObj: props };
    }
    let type = '';
    // type without array rank
    type = this.ident();
    while (this.is('.')) { this.p++; type += '.' + this.ident(); }
    if (this.is('<')) { const s = this.p; this.skipGroup(); type += this.toks.slice(s, this.p).map((x, i, a) => (i && x.k === 'id' && a[i - 1].k === 'id' ? ' ' : '') + x.v).join(''); }
    if (this.is('[')) {
      this.p++;
      const sizes: Expr[] = [];
      while (!this.is(']')) { sizes.push(this.expr()); if (!this.eat(',')) break; }
      this.need(']');
      while (this.is('[')) this.skipGroup();
      if (this.is('{')) { const a = this.arrayInit() as { t: 'arr'; items: Expr[]; elem?: string }; a.elem = type; return a; }
      return { t: 'new', type: type + '[]', args: sizes.map(v => ({ v })) };
    }
    const args = this.is('(') ? this.args() : [];
    return this.newRest(type, args);
  }
  newRest(type: string, args: Arg[]): Expr {
    if (this.is('{')) {
      // object or collection initialiser
      this.p++;
      const items: Expr[] = [];
      const props: [string, Expr][] = [];
      while (!this.is('}')) {
        if (this.is('[')) {
          // [key] = value
          this.p++; const k = this.expr(); this.need(']'); this.need('=');
          items.push({ t: 'tuple', items: [k, this.expr()], names: [null, null] });
        } else if (this.is('{')) {
          const inner = this.arrayInit() as { t: 'arr'; items: Expr[] };
          items.push({ t: 'tuple', items: inner.items, names: inner.items.map(() => null) });
        } else {
          const e = this.expr();
          if (e.t === 'assign' && e.op === '=' && e.target.t === 'id') props.push([e.target.name, e.v]);
          else items.push(e);
        }
        if (!this.eat(',')) break;
      }
      this.need('}');
      return { t: 'new', type, args, init: items.length ? items : null, initObj: props.length ? props : undefined };
    }
    return { t: 'new', type, args, init: null };
  }
}

export const skipped: Skipped[] = [];

export function parseFile(src: string, file: string): ClassDecl[] {
  const toks = lex(src);
  return new Parser(toks, file).parseFile();
}
