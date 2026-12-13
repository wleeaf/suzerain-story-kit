// Conditions and changes as simple rows a writer can edit without code, converted to and from the game's notation.
//   condition:  RiziaDLC.Resources_Budget >= 3 && MyMod.MetHugo == true
//   changes:    MyMod.MetHugo = true; RiziaDLC.Resources_Budget -= 2;
//   if:         if RiziaDLC.Army > 3 then RiziaDLC.Army -= 1; else MyMod.Short = true; end
// Anything more complex stays as code (parse returns null).
import { parse, showStmt, type Node } from './expr.ts';

export type CondOp = 'is' | 'isnot' | 'atleast' | 'atmost' | 'over' | 'under';
export interface Cond { v: string; op: CondOp; val: string }
export interface CondSet { join: 'and' | 'or'; items: Cond[] }

export type ChangeOp = 'set' | 'add' | 'sub';
/**
 * A change row: a memory item set, raised or lowered, or (with `act`) an action that triggers something. For an
 * action, `v` is the item it names (a news article's internal name, ...), or for "make decree available" the decree's
 * flag, which the row sets to yes.
 */
export interface Change { v: string; op: ChangeOp; val: string; act?: ActionId; iff?: IfRow }
/**
 * An "if" row: when the rule `v` (a condition) holds, the changes `then` happen, otherwise those in `else` (both as
 * changes in the game's notation, each its own list of rows). "Otherwise if" is an "if" row alone in `else`.
 */
export interface IfRow { then: string; else: string }

/** Actions a change row can take, and the game's Lua function each one calls (the 4.0 names, from the game index). */
export type ActionId = 'news' | 'report' | 'decision' | 'forcedecision' | 'bill' | 'panel' | 'codex' | 'objective' | 'showplace' | 'hideplace' | 'decree';
export const ACTIONS: { id: ActionId; fn: string; type: string; file: string; label: string; hint: string }[] = [
  { id: 'news', fn: 'EnableNews', type: 'news', file: 'NewsData', label: 'Publish news article', hint: 'It appears in this turn’s news.' },
  { id: 'report', fn: 'EnableReport', type: 'report', file: 'ReportData', label: 'Show report', hint: 'It is added to this turn’s reports.' },
  { id: 'decision', fn: 'EnableDecision', type: 'decision', file: 'DecisionData', label: 'Offer decision', hint: 'It is added to the current step, on its place on the map.' },
  { id: 'forcedecision', fn: 'ForceStartDecision', type: 'decision', file: 'DecisionData', label: 'Start decision at once', hint: 'It opens right away, without waiting for the player.' },
  { id: 'bill', fn: 'EnableBill', type: 'bill', file: 'BillData', label: 'Send bill', hint: 'It is added to the current step, on its place on the map.' },
  { id: 'panel', fn: 'ShowPagedDecisionsPanel', type: 'choicepanel', file: 'PagedDecisionPanelData', label: 'Open choice panel', hint: 'It opens at once, over whatever the player is doing.' },
  { id: 'codex', fn: 'EnableCodexEntry', type: 'codex', file: 'CodexEntryData', label: 'Unlock codex entry', hint: 'It can be read in the codex from now on.' },
  { id: 'showplace', fn: 'EnableToken', type: 'mapplace', file: 'MapTokenData', label: 'Show map place', hint: 'It appears on the map from now on.' },
  { id: 'hideplace', fn: 'DisableToken', type: 'mapplace', file: 'MapTokenData', label: 'Hide map place', hint: 'It is taken off the map.' },
  { id: 'objective', fn: 'StartObjective', type: 'objective', file: 'WarObjectiveData', label: 'Start war objective', hint: 'It shows in the list of objectives on the war map (only during a war).' },
];
/** "Make decree available": sets the decree's flag (see decreeFlag in model.ts) to yes. */
export const DECREE_ACTION = { id: 'decree' as const, label: 'Make decree available', hint: 'It is listed on the decree panel from now on.' };
export const isDecreeFlag = (name: string) => /^[A-Za-z_]\w*\.DecreeAvailable_\w+$/.test(name);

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
    if (s.n === 'if') {
      const list = (l: Node[]) => l.map(x => showStmt(x)).join('\n');
      out.push({ v: showStmt(s.cond).replace(/;$/, ''), op: 'set', val: '', iff: { then: list(s.then), else: list(s.else) } });
      continue;
    }
    if (s.n === 'call') {
      const a = ACTIONS.find(x => x.fn === s.fn);
      if (!a || s.args.length !== 1 || s.args[0].n !== 'lit' || typeof s.args[0].v !== 'string') return null;
      out.push({ act: a.id, v: s.args[0].v, op: 'set', val: '' });
      continue;
    }
    if (s.n !== 'assign') return null;
    const v = lit(s.v);
    if (v === null) return null;
    if (s.op === '=' && v === 'true' && isDecreeFlag(s.name)) out.push({ act: 'decree', v: s.name, op: 'set', val: 'true' });
    else if (s.op === '=') out.push({ v: s.name, op: 'set', val: v });
    else if (s.op === '+=') out.push({ v: s.name, op: 'add', val: v });
    else if (s.op === '-=') out.push({ v: s.name, op: 'sub', val: v });
    else return null;
  }
  return out;
}

export function formatChanges(list: Change[]): string {
  const indent = (t: string) => t.split('\n').filter(l => l.trim()).map(l => '  ' + l).join('\n');
  return list.filter(c => c.v || (c.iff && (c.iff.then.trim() || c.iff.else.trim()))).map(c => {
    if (c.iff) {
      const then = indent(c.iff.then), els = indent(c.iff.else);
      return `if ${c.v.trim() || 'true'} then${then ? '\n' + then : ''}${els ? '\nelse\n' + els : ''}\nend`;
    }
    if (c.act === 'decree') return `${c.v} = true;`;
    const a = c.act && ACTIONS.find(x => x.id === c.act);
    if (a) return `${a.fn}(${JSON.stringify(c.v)});`;
    return `${c.v} ${c.op === 'set' ? '=' : c.op === 'add' ? '+=' : '-='} ${c.val || '0'};`;
  }).join('\n');
}

/** A short, readable sentence for a condition or a change list, for summaries. */
export function describeCondition(src: string, label: (v: string) => string): string {
  const c = parseCondition(src);
  if (!c) return src;
  const words: Record<CondOp, string> = { is: 'is', isnot: 'is not', atleast: 'is at least', atmost: 'is at most', over: 'is more than', under: 'is less than' };
  return c.items.map(i => `${label(i.v)} ${words[i.op]} ${showVal(i.val)}`).join(c.join === 'or' ? ', or ' : ', and ');
}
/** Change rows as short sentences, for summaries; an "if" row reads "if …: …; otherwise …". */
export function describeChanges(src: string, one: (c: Change) => string, label: (v: string) => string): string[] | null {
  const rows = parseChanges(src);
  if (!rows) return null;
  const inner = (t: string) => describeChanges(t, one, label)?.join('; ') ?? t.trim().replace(/\s*\n\s*/g, ' ');
  return rows.map(r => r.iff
    ? `if ${describeCondition(r.v, label)}: ${inner(r.iff.then) || 'nothing'}${r.iff.else.trim() ? `; otherwise ${inner(r.iff.else)}` : ''}`
    : one(r));
}
export const showVal = (v: string) => (v === 'true' ? 'yes' : v === 'false' ? 'no' : v);
