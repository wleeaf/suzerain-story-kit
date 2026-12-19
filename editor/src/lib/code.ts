// A story mod's C# (docs/code.md): the code/*.cs files the game compiles itself when it starts. The editor carries them
// in the project (Mod.code), writes them to code/<path> in the download, reads them back when a mod is opened, and
// checks what it can without a compiler: a class the kit will run, braces that close, paths the game will read.
import { modSet } from './model.ts';

/** A code file: its path under the mod's code folder ("Loan.cs", "sub/Helper.cs") and its text. */
export interface CodeFile { path: string; text: string }

/** The developer guide to code in a story mod. */
export const CODE_GUIDE = 'https://github.com/wleeaf/suzerain-story-kit/blob/main/docs/code.md';
/** The first Story Kit that compiles a mod's code, and the API it gives (mod.json's "api"). */
export const CODE_KIT = '0.4.0';
export const CODE_API = 1;

/**
 * A path as the writer typed it, made tidy: forward slashes, no leading slash or "code/", no empty or "." parts.
 * "..", which would leave the code folder, is dropped.
 */
export function cleanCodePath(raw: string): string {
  let p = String(raw ?? '').trim().replace(/\\/g, '/').replace(/^\/+/, '');
  if (/^code\//i.test(p)) p = p.slice(5);
  return p.split('/').map(s => s.trim()).filter(s => s && s !== '.' && s !== '..').join('/');
}

/** Two paths that are one file on Windows (and in the game's folder there): compared without case. */
const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

/** Why a path can't be a code file's (empty when it can): `others` are the other files' paths. */
export function pathProblem(path: string, others: string[]): string {
  if (!path) return 'Give the file a name, like Loan.cs.';
  if (!/\.cs$/i.test(path)) return 'A code file’s name ends in .cs: the game compiles only those.';
  if (/[<>:"|?*\u0000-\u001f]/.test(path)) return 'A file name can’t hold < > : " | ? or *.';
  if (path.split('/').some(s => s.startsWith('.') || /^(bin|obj)$/i.test(s))) return 'The game skips files in folders named bin or obj and names that start with a dot.';
  if (others.some(o => same(o, path))) return `There is already a file called ${path}.`;
  return '';
}

/** A C# class name from a file's path: "sub/early loan.cs" → "EarlyLoan". */
export function classFor(path: string): string {
  const stem = (path.split('/').pop() ?? '').replace(/\.cs$/i, '');
  const s = stem.replace(/[^A-Za-z0-9_]+(.)?/g, (_, c) => (c ?? '').toUpperCase()).replace(/^./, c => c.toUpperCase());
  return /^[A-Za-z_]/.test(s) ? s : 'Code' + s;
}

/** A new file's text: a StoryCode class named after the file whose Start() subscribes to an event. */
export function codeTemplate(path: string): string {
  const name = classFor(path);
  return `// Runs in the game: the Story Kit compiles this file when the game starts.
public class ${name} : StoryCode
{
    public override void Start()
    {
        Story.TurnStarted += turn =>
        {
            Log.Info($"Turn {turn} of {Story.Pack}");
        };
    }
}
`;
}

/** A path for a new file, not taken yet: named after the mod ("HugoVisits.cs"), then "HugoVisits2.cs", ... */
export function newCodePath(mod: { id: string; code?: CodeFile[] }): string {
  const base = modSet(mod), have = (mod.code ?? []).map(f => f.path);
  for (let n = 1; ; n++) {
    const p = `${base}${n === 1 ? '' : n}.cs`;
    if (!have.some(h => same(h, p))) return p;
  }
}

/** A renamed file whose class still has the old file's name takes the new one ("class Loan" in Loan.cs → Debt.cs). */
export function renameClass(text: string, from: string, to: string): string {
  const a = classFor(from), b = classFor(to);
  if (a === b) return text;
  return text.replace(new RegExp(`(\\bclass\\s+)${a}\\b`), `$1${b}`);
}

// --- reading C# without a compiler ---

/** What a quick read of a file found: its text with comments and strings blanked (positions kept), and the first brace
 *  that doesn't match, if any. */
export interface Scan {
  code: string;
  /** A "}" with nothing to close, or a "{" never closed; its 1-based line. */
  brace: { line: number; kind: 'extra' | 'unclosed' } | null;
  /** A comment or string that runs to the end of the file; the line where it starts. */
  open: { line: number; what: string } | null;
}

/**
 * Reads C# for braces: comments (// and block), strings (regular, verbatim @"", raw """, interpolated $"" with code in
 * their holes) and characters are skipped, so a brace in them doesn't count. Not a parser: good enough to say where a
 * brace is missing.
 */
export function scanCs(src: string): Scan {
  const out = src.split('');
  const stack: number[] = [];                 // the positions of open braces (code braces only)
  let extra = -1, open: Scan['open'] = null;
  const lineAt = (i: number) => { let n = 1; for (let k = 0; k < i && k < src.length; k++) if (src[k] === '\n') n++; return n; };
  const blank = (a: number, b: number) => { for (let k = a; k < b && k < src.length; k++) if (src[k] !== '\n') out[k] = ' '; };
  let i = 0;
  const n = src.length;
  /** Code until `}` at depth 0 of an interpolation hole (when `hole`), or the end. Returns the position after it. */
  const code = (hole: boolean): number => {
    let depth = 0;
    while (i < n) {
      const c = src[i], d = src[i + 1];
      if (c === '/' && d === '/') { const e = src.indexOf('\n', i); const end = e < 0 ? n : e; blank(i, end); i = end; continue; }
      if (c === '/' && d === '*') {
        const e = src.indexOf('*/', i + 2);
        if (e < 0) { open ??= { line: lineAt(i), what: 'comment' }; blank(i, n); i = n; break; }
        blank(i, e + 2); i = e + 2; continue;
      }
      if (c === '\'') {
        // a character: 'x', '\n', 'A', '{'
        let k = i + 1;
        if (src[k] === '\\') k += 2; else k += 1;
        while (k < n && src[k] !== '\'' && src[k] !== '\n' && k - i < 10) k++;
        if (src[k] === '\'') { blank(i, k + 1); i = k + 1; continue; }
        i++; continue;
      }
      // strings: prefixes $ @ $@ @$ (any number of $ before raw strings)
      const m = /^(\$*@?\$*)(""+"|")/.exec(src.slice(i, i + 12));
      if (m && (m[1] || c === '"')) { string(m[1], m[2]); continue; }
      if (c === '{') { stack.push(i); depth++; i++; continue; }
      if (c === '}') {
        if (hole && depth === 0) return ++i;
        if (stack.length) stack.pop(); else if (extra < 0) extra = i;
        if (depth > 0) depth--;
        i++; continue;
      }
      i++;
    }
    return i;
  };
  const string = (prefix: string, quotes: string) => {
    const start = i, interp = prefix.includes('$'), verbatim = prefix.includes('@'), raw = quotes.length >= 3;
    const dollars = (prefix.match(/\$/g) ?? []).length;
    i += prefix.length + quotes.length;
    let from = start;
    while (i < n) {
      const c = src[i];
      if (raw ? src.startsWith(quotes, i) : c === '"') {
        if (!raw && verbatim && src[i + 1] === '"') { i += 2; continue; }
        i += raw ? quotes.length : 1; blank(from, i); return;
      }
      if (!raw && !verbatim && c === '\\') { i += 2; continue; }
      if (!raw && !verbatim && c === '\n') { blank(from, i); open ??= { line: lineAt(start), what: 'string' }; return; }
      if (interp && c === '{') {
        const need = raw ? dollars : 1;
        if (!raw && src[i + 1] === '{') { i += 2; continue; }
        if (raw && !src.startsWith('{'.repeat(need), i)) { i++; continue; }
        // a hole: the code in it counts, the string around it doesn't
        i += need; blank(from, i);
        code(true);
        from = i;
        continue;
      }
      i++;
    }
    blank(from, n);
    open ??= { line: lineAt(start), what: 'string' };
  };
  code(false);
  const brace: Scan['brace'] = extra >= 0 ? { line: lineAt(extra), kind: 'extra' } : stack.length ? { line: lineAt(stack[stack.length - 1]), kind: 'unclosed' } : null;
  return { code: out.join(''), brace, open };
}

/** The classes a file declares: name, its base types, whether it is abstract. */
export function classesIn(code: string): { name: string; bases: string[]; abstract: boolean }[] {
  const out: { name: string; bases: string[]; abstract: boolean }[] = [];
  const re = /((?:\b(?:public|internal|private|protected|sealed|abstract|static|partial|unsafe|new|file)\s+)*)\bclass\s+([A-Za-z_][A-Za-z0-9_]*)\s*(?:<[^>{]*>)?\s*(?::\s*([^{;]*))?/g;
  for (const m of code.matchAll(re)) {
    const bases = (m[3] ?? '').split(/\bwhere\b/)[0].split(',').map(b => b.trim().replace(/^global::/, '').replace(/<.*$/, '').split('.').pop()!.trim()).filter(Boolean);
    out.push({ name: m[2], bases, abstract: /\babstract\b/.test(m[1]) || /\bstatic\b/.test(m[1]) });
  }
  return out;
}

/** A finding of the checks: about one file (`path`, and a `line` when one is to blame) or the whole code. */
export interface CodeCheck { level: 'error' | 'warning'; text: string; path?: string; line?: number }

/** What can be said about a mod's code without compiling it. `dlls`: the libraries it has in code/ (which may hold its
 *  StoryCode classes themselves). */
export function checkCode(files: CodeFile[], dlls: string[] = []): CodeCheck[] {
  const out: CodeCheck[] = [];
  if (!files.length) return out;
  const seen = new Map<string, string>();
  const classes: { name: string; bases: string[]; abstract: boolean }[] = [];
  for (const f of files) {
    const path = f.path;
    const key = path.toLowerCase();
    if (seen.has(key)) out.push({ level: 'error', path, text: `Two code files are called ${path}${seen.get(key) !== path ? ` (and ${seen.get(key)})` : ''}: the download can hold only one of them. Rename one.` });
    else seen.set(key, path);
    const bad = pathProblem(path, []);
    if (bad) out.push({ level: 'warning', path, text: `${path || 'A file without a name'}: ${bad}` });
    const s = scanCs(f.text);
    if (s.open) out.push({ level: 'warning', path, line: s.open.line, text: `${path}, line ${s.open.line}: a ${s.open.what} starts here and never ends.` });
    else if (s.brace) out.push({ level: 'warning', path, line: s.brace.line, text: s.brace.kind === 'extra'
      ? `${path}, line ${s.brace.line}: this } closes nothing; a { is missing before it, or it is one too many.`
      : `${path}, line ${s.brace.line}: this { is never closed; a } is missing.` });
    classes.push(...classesIn(s.code));
  }
  // a class runs if it derives from StoryCode, directly or through classes of the mod's own
  const byName = new Map(classes.map(c => [c.name, c]));
  const derives = (name: string, seenN = new Set<string>()): boolean => {
    if (name === 'StoryCode') return true;
    const c = byName.get(name);
    if (!c || seenN.has(name)) return false;
    seenN.add(name);
    return c.bases.some(b => derives(b, seenN));
  };
  const runs = classes.filter(c => !c.abstract && c.bases.some(b => derives(b)));
  if (!runs.length && !dlls.length && files.some(f => /\.cs$/i.test(f.path)))
    out.push({ level: 'warning', text: 'None of your code files has a class that derives from StoryCode (public class Loan : StoryCode), so the game makes nothing of it and none of it runs.' });
  return out;
}

/** The DLL libraries among a mod folder's files, as the game reads them: code/*.dll, not in a subfolder. */
export const isCodeDll = (rel: string) => /^code\/[^/]+\.dll$/i.test(rel) && !rel.slice(5).startsWith('.');
/** The C# files among a mod folder's files, as the game reads them: code/**\/*.cs, not under bin, obj or a dot. */
export function codeSourcePath(rel: string): string | null {
  if (!/^code\//i.test(rel) || !/\.cs$/i.test(rel)) return null;
  const p = rel.slice(5);
  if (p.split('/').some(s => !s || s.startsWith('.') || /^(bin|obj)$/i.test(s))) return null;
  return p;
}
