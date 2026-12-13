// Conditions and changes as simple rows a writer can edit without code, converted to and from the game's notation.
//   condition:  RiziaDLC.Resources_Budget >= 3 && MyMod.MetHugo == true
//   changes:    MyMod.MetHugo = true; RiziaDLC.Resources_Budget -= 2;
// Anything more complex stays as code (parse returns null).
import { parse, type Node } from './expr.ts';

export type CondOp = 'is' | 'isnot' | 'atleast' | 'atmost' | 'over' | 'under';
export interface Cond { v: string; op: CondOp; val: string }
export interface CondSet { join: 'and' | 'or'; items: Cond[] }

export type ChangeOp = 'set' | 'add' | 'sub';
export interface Change { v: string; op: ChangeOp; val: string }

const SYM: Record<CondOp, string> = { is: '==', isnot: '!=', atleast: '>=', atmost: '<=', over: '>', under: '<' };
const FROM: Record<string, CondOp> = { '==': 'is', '!=': 'isnot', '>=': 'atleast', '<=': 'atmost', '>': 'over', '<': 'under' };

function lit(n: Node): string | null {
  // A negative number ("-2") parses as minus applied to 2; the rows write it that way, so read it back.
  if (n.n === 'un' && n.op === '-' && n.a.n === 'lit' && typeof n.a.v === 'number') return String(-n.a.v);
  if (n.n !== 'lit') return null;
  if (typeof n.v === 'boolean') return String(n.v);
  if (typeof n.v === 'number') return String(n.v);
  if (typeof n.v === 'string') return JSON.stringify(n.v);
  return null;
}

export function parseCondition(src: string): CondSet | null {
  if (!src.trim()) return { join: 'and', items: [] };
  let stmts: Node[];
  try { stmts = parse(src); } catch { return null; }
  if (stmts.length !== 1) return null;
  const leaves: Node[] = [];
  let join: '&&' | '||' | null = null;
  const walk = (n: Node): boolean => {
    if (n.n === 'bin' && (n.op === '&&' || n.op === '||')) {
      if (join && join !== n.op) return false;
      join = n.op;
      return walk(n.a) && walk(n.b);
    }
    leaves.push(n);
    return true;
  };
  if (!walk(stmts[0])) return null;
  const items: Cond[] = [];
  for (const l of leaves) {
    if (l.n === 'var') items.push({ v: l.name, op: 'is', val: 'true' });
    else if (l.n === 'un' && l.op === '!' && l.a.n === 'var') items.push({ v: l.a.name, op: 'is', val: 'false' });
    else if (l.n === 'bin' && FROM[l.op] && l.a.n === 'var' && lit(l.b) !== null) items.push({ v: l.a.name, op: FROM[l.op], val: lit(l.b)! });
    else return null;
  }
  return { join: join === '||' ? 'or' : 'and', items };
}

export function formatCondition(c: CondSet): string {
  return c.items.filter(i => i.v).map(i => `${i.v} ${SYM[i.op]} ${i.val || '0'}`).join(c.join === 'or' ? ' || ' : ' && ');
}

export function parseChanges(src: string): Change[] | null {
  if (!src.trim()) return [];
  let stmts: Node[];
  try { stmts = parse(src); } catch { return null; }
  const out: Change[] = [];
  for (const s of stmts) {
    if (s.n !== 'assign') return null;
    const v = lit(s.v);
    if (v === null) return null;
    if (s.op === '=') out.push({ v: s.name, op: 'set', val: v });
    else if (s.op === '+=') out.push({ v: s.name, op: 'add', val: v });
    else if (s.op === '-=') out.push({ v: s.name, op: 'sub', val: v });
    else return null;
  }
  return out;
}

export function formatChanges(list: Change[]): string {
  return list.filter(c => c.v).map(c => `${c.v} ${c.op === 'set' ? '=' : c.op === 'add' ? '+=' : '-='} ${c.val || '0'};`).join('\n');
}

/** A short, readable sentence for a condition or a change list, for summaries. */
export function describeCondition(src: string, label: (v: string) => string): string {
  const c = parseCondition(src);
  if (!c) return src;
  const words: Record<CondOp, string> = { is: 'is', isnot: 'is not', atleast: 'is at least', atmost: 'is at most', over: 'is more than', under: 'is less than' };
  return c.items.map(i => `${label(i.v)} ${words[i.op]} ${showVal(i.val)}`).join(c.join === 'or' ? ', or ' : ', and ');
}
export const showVal = (v: string) => (v === 'true' ? 'yes' : v === 'false' ? 'no' : v);
