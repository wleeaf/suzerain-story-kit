// Conditions and changes as simple rows a writer can edit without code, converted to and from the game's notation.
//   condition:  RiziaDLC.Resources_Budget >= 3 && MyMod.MetHugo == true
//   changes:    MyMod.MetHugo = true; RiziaDLC.Resources_Budget -= 2;
//   if:         if RiziaDLC.Army > 3 then RiziaDLC.Army -= 1; else MyMod.Short = true; end
// Anything more complex stays as code (parse returns null).
import { parse, showStmt, type Node } from './expr.ts';
import { specOf, offered, rowValue, callLua, describeCall } from './luafns.ts';

export type CondOp = 'is' | 'isnot' | 'atleast' | 'atmost' | 'over' | 'under';
/** A test: a memory item compared with a value, or (with `fn`) a game function that gives a value (luafns.ts), called
 *  with `args` (as the rows keep them, see luafns.ts luaValue) and compared the same way. */
export interface Cond { v: string; op: CondOp; val: string; fn?: string; args?: string[] }
export interface CondSet { join: 'and' | 'or'; items: Cond[] }

export type ChangeOp = 'set' | 'add' | 'sub';
/**
 * A change row: a memory item set, raised or lowered, or (with `act`) an action that triggers something. For an
 * action, `v` is the item it names (a news article's internal name, ...), or for "make decree available" the decree's
 * flag, which the row sets to yes. A call of any other game function the editor offers (luafns.ts: “Joins the
 * conversation”, “Put someone in a position” …, and “Call a game function”) is act "call", with the function `fn` and
 * its values `args`.
 */
export interface Change { v: string; op: ChangeOp; val: string; act?: ActionId | CueId | 'call'; iff?: IfRow; fn?: string; args?: string[] }
/**
 * An "if" row: when the rule `v` (a condition) holds, the changes `then` happen, otherwise those in `else` (both as
 * changes in the game's notation, each its own list of rows). "Otherwise if" is an "if" row alone in `else`.
 */
export interface IfRow { then: string; else: string }

/** Actions a change row can take, and the game's Lua function each one calls (the 4.0 names, from the game index). */
export type ActionId = 'news' | 'report' | 'decision' | 'forcedecision' | 'bill' | 'panel' | 'codex' | 'objective' | 'showplace' | 'hideplace' | 'decree' | 'showstat' | 'hidestat' | 'assign' | 'keepsake';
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
  { id: 'showstat', fn: 'AddHUDSlot', type: 'hudstat', file: 'HUDStatData', label: 'Show top-bar stat', hint: 'It is added to the top bar.' },
  { id: 'hidestat', fn: 'RemoveHUDSlot', type: 'hudstat', file: 'HUDStatData', label: 'Hide top-bar stat', hint: 'It is taken off the top bar.' },
  { id: 'assign', fn: 'ShowAssignmentPanel', type: 'assignment', file: 'AssignmentPanelData', label: 'Open assignment panel', hint: 'It opens at once, over whatever the player is doing.' },
  { id: 'keepsake', fn: 'EnableCollectionItem', type: 'collection', file: 'CollectionItemData', label: 'Give keepsake', hint: 'It is added to the player’s collection, with today’s date.' },
  { id: 'objective', fn: 'StartObjective', type: 'objective', file: 'WarObjectiveData', label: 'Start war objective', hint: 'It shows in the list of objectives on the war map (only during a war).' },
];
/**
 * Cues: music, sounds and the camera, as the game's own scenes use them (vanilla Rizia plays them from instruction nodes:
 * PlayMusic("R_Crisis", "R_Crisis_Loop"); Sordland from a line's stage directions). A music track is named by its intro,
 * whose loop is the same name with "_Loop" (every track the game's scenes play is a pair like that). The camera looks at
 * a map place until it is sent back.
 */
export type CueId = 'music' | 'sound' | 'stopmusic' | 'look' | 'lookoff';
export const CUES: { id: CueId; fn: string; label: string; hint: string; arg: 'music' | 'sound' | 'place' | null }[] = [
  { id: 'music', fn: 'PlayMusic', label: 'Play music', hint: 'It plays from here on, looping, until other music plays or it is stopped.', arg: 'music' },
  { id: 'sound', fn: 'PlaySoundEffect', label: 'Play sound', hint: 'It plays once.', arg: 'sound' },
  { id: 'stopmusic', fn: 'StopMusic', label: 'Stop the music', hint: 'The music fades out.', arg: null },
  { id: 'look', fn: 'LookAt', label: 'Camera looks at', hint: 'The map turns to this place and stays there until the camera is sent back.', arg: 'place' },
  { id: 'lookoff', fn: 'LookAtModeOff', label: 'Camera back to the map', hint: 'The player can move the map again.', arg: null },
];
export const isCue = (act: string | undefined): act is CueId => !!act && CUES.some(c => c.id === act);
/** A cue call as a few words ("Music: R_Crisis"), for previews and summaries; null when it isn't a cue. */
export function cueText(fn: string, args: unknown[]): string | null {
  const c = CUES.find(x => x.fn === fn);
  if (!c) return null;
  const a = typeof args[0] === 'string' ? args[0] : '';
  return c.id === 'music' ? `Music: ${a}` : c.id === 'sound' ? `Sound: ${a}` : c.id === 'look' ? `Camera looks at ${a}` : c.label;
}
/** The music tracks and sound effects the game's own scenes play, from the game index (format 7) and the dialogue
 *  indexes given (their instruction nodes and stage directions), sorted. */
export function gameAudio(audio: { music?: string[]; sounds?: string[] } | undefined, dialogues: { dialogues?: { nodes: { x?: string; sd?: string }[] }[] }[]):
  { music: string[]; sounds: string[] } {
  const music = new Set(audio?.music ?? []), sounds = new Set(audio?.sounds ?? []);
  for (const d of dialogues) for (const g of d.dialogues ?? []) for (const n of g.nodes) for (const t of [n.x, n.sd]) {
    if (!t || !/Play(Music|SoundEffect)/.test(t)) continue;
    for (const m of t.matchAll(/PlayMusic\(\s*"([^"]+)"/g)) music.add(m[1]);
    for (const m of t.matchAll(/PlaySoundEffect\(\s*"([^"]+)"/g)) sounds.add(m[1]);
  }
  const sort = (x: Set<string>) => [...x].sort((a, b) => a.localeCompare(b));
  return { music: sort(music), sounds: sort(sounds) };
}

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
    const t = testCall(l);
    if (t) { items.push(t); continue; }
    if (l.n === 'var') items.push({ v: l.name, op: 'is', val: 'true' });
    else if (l.n === 'un' && l.op === '!' && l.a.n === 'var') items.push({ v: l.a.name, op: 'is', val: 'false' });
    else if (l.n === 'bin' && FROM[l.op] && l.a.n === 'var' && lit(l.b) !== null) items.push({ v: l.a.name, op: FROM[l.op], val: lit(l.b)! });
    else return null;
  }
  return { join: join === '||' ? 'or' : 'and', items };
}

export function formatCondition(c: CondSet): string {
  return c.items.filter(i => i.v || i.fn).map(i => {
    if (!i.fn) return `${i.v} ${SYM[i.op]} ${i.val || '0'}`;
    const call = callLua(i.fn, i.args ?? []);
    if (specOf(i.fn)?.returns === 'bool' && (i.op === 'is' || i.op === 'isnot') && (i.val === 'true' || i.val === 'false'))
      return (i.op === 'is') === (i.val === 'true') ? call : `!${call}`;
    return `${call} ${SYM[i.op]} ${i.val || '0'}`;
  }).join(c.join === 'or' ? ' || ' : ' && ');
}

/** The values of a call, if each is a plain value of the type its parameter needs (else the call stays code). */
function callArgs(fn: string, args: Node[]): string[] | null {
  const s = specOf(fn);
  if (!offered(s) || args.length !== s.params.length) return null;
  const out: string[] = [];
  for (let i = 0; i < args.length; i++) { const v = rowValue(s.params[i].kind, args[i] as any); if (v === null) return null; out.push(v); }
  return out;
}
/** A test that calls a game function giving a value: F(…), !F(…), F(…) >= 2. */
function testCall(l: Node): Cond | null {
  const call = (n: Node) => (n.n === 'call' && specOf(n.fn)?.returns ? n : null);
  let c = call(l);
  if (c) { const a = callArgs(c.fn, c.args); return a && { v: '', fn: c.fn, args: a, op: 'is', val: specOf(c.fn)!.returns === 'bool' ? 'true' : '1' }; }
  if (l.n === 'un' && l.op === '!' && (c = call(l.a)) && specOf(c.fn)!.returns === 'bool') { const a = callArgs(c.fn, c.args); return a && { v: '', fn: c.fn, args: a, op: 'is', val: 'false' }; }
  if (l.n === 'bin' && FROM[l.op] && (c = call(l.a)) && lit(l.b) !== null) { const a = callArgs(c.fn, c.args); return a && { v: '', fn: c.fn, args: a, op: FROM[l.op], val: lit(l.b)! }; }
  return null;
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
      const cue = CUES.find(x => x.fn === s.fn);
      if (cue) {
        const strs = s.args.map(a => (a.n === 'lit' && typeof a.v === 'string' ? a.v : null));
        if (strs.some(x => x === null)) return null;
        if (cue.arg === null && strs.length === 0) { out.push({ act: cue.id, v: '', op: 'set', val: '' }); continue; }
        if (cue.id === 'music' && strs.length === 2 && strs[1] === `${strs[0]}_Loop`) { out.push({ act: cue.id, v: strs[0]!, op: 'set', val: '' }); continue; }
        if (cue.arg !== null && cue.id !== 'music' && strs.length === 1) { out.push({ act: cue.id, v: strs[0]!, op: 'set', val: '' }); continue; }
        return null;
      }
      const a = ACTIONS.find(x => x.fn === s.fn);
      if (a) {
        if (s.args.length !== 1 || s.args[0].n !== 'lit' || typeof s.args[0].v !== 'string') return null;
        out.push({ act: a.id, v: s.args[0].v, op: 'set', val: '' });
        continue;
      }
      // any other game function the editor offers, with plain values of the right types; a test function (it gives a
      // value and changes nothing) stays code
      const args = specOf(s.fn)?.returns ? null : callArgs(s.fn, s.args);
      if (!args) return null;
      out.push({ act: 'call', fn: s.fn, args, v: '', op: 'set', val: '' });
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
  const bare = (c: Change) => CUES.some(x => x.id === c.act && x.arg === null);
  return list.filter(c => c.v || bare(c) || (c.act === 'call' && c.fn) || (c.iff && (c.iff.then.trim() || c.iff.else.trim()))).map(c => {
    if (c.iff) {
      const then = indent(c.iff.then), els = indent(c.iff.else);
      return `if ${c.v.trim() || 'true'} then${then ? '\n' + then : ''}${els ? '\nelse\n' + els : ''}\nend`;
    }
    if (c.act === 'decree') return `${c.v} = true;`;
    if (c.act === 'call') return `${callLua(c.fn!, c.args ?? [])};`;
    const cue = CUES.find(x => x.id === c.act);
    if (cue) return cue.arg === null ? `${cue.fn}();` : cue.id === 'music' ? `${cue.fn}(${JSON.stringify(c.v)}, ${JSON.stringify(c.v + '_Loop')});` : `${cue.fn}(${JSON.stringify(c.v)});`;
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
  return c.items.map(i => {
    if (!i.fn) return `${label(i.v)} ${words[i.op]} ${showVal(i.val)}`;
    const said = describeCall(i.fn, i.args ?? []);
    if (specOf(i.fn)?.returns === 'bool' && (i.val === 'true' || i.val === 'false')) return (i.op === 'is') === (i.val === 'true') ? said : `not: ${said}`;
    return `${said} ${words[i.op]} ${showVal(i.val)}`;
  }).join(c.join === 'or' ? ', or ' : ', and ');
}
/** Change rows as short sentences, for summaries; an "if" row reads "if …: …; otherwise …". */
export function describeChanges(src: string, one: (c: Change) => string, label: (v: string) => string): string[] | null {
  const rows = parseChanges(src);
  if (!rows) return null;
  const inner = (t: string) => describeChanges(t, one, label)?.join('; ') ?? t.trim().replace(/\s*\n\s*/g, ' ');
  return rows.map(r => r.iff
    ? `if ${describeCondition(r.v, label)}: ${inner(r.iff.then) || 'nothing'}${r.iff.else.trim() ? `; otherwise ${inner(r.iff.else)}` : ''}`
    : r.act === 'call' ? describeCall(r.fn!, r.args ?? []) : one(r));
}
export const showVal = (v: string) => (v === 'true' ? 'yes' : v === 'false' ? 'no' : v);
