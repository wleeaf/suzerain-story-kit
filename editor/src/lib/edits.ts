// Edits to the game's own conversations, as the runtime applies them (runtime/ConversationEdits.cs; the op format is
// in docs/mod-format.md). The editor compiles a "game conversation edit" into these ops, and runs them here on the outline from
// the dialogue index: to show the conversation after the edits, to play it, and to find the edits the game no longer
// fits, with the same reasons the runtime's load report gives. Keep this in step with ConversationEdits.cs.
import type { FlowGraph, FlowNode } from './compile.ts';
import { startsOf } from './dialogue.ts';
import { fpNode, fpNodeFits } from './fingerprint.ts';

export type EditOpName = 'insertAfter' | 'addScene' | 'addChanges' | 'redirect' | 'addOption' | 'gate' | 'hide' | 'replaceText' | 'setCode' | 'relink' | 'move';
export const EDIT_OPS: EditOpName[] = ['insertAfter', 'addScene', 'addChanges', 'redirect', 'addOption', 'gate', 'hide', 'replaceText', 'setCode', 'relink', 'move'];
/** The ops a Story Kit older than 0.3.0 doesn't know (lib/kitversion.ts). */
export const OPS_0_3: EditOpName[] = ['setCode', 'relink'];

/** One edit, as written to data/_ConversationEdits.json. */
export interface EditOp {
  id: string; op: EditOpName; conversation: string; anchor: string; expect: string;
  pin?: number; entry?: string; nodes?: any[]; to?: { id: string; expect: string };
  text?: string; menuText?: string; speaker?: string;
  /** Lines of the game (beside the anchor) the new nodes link to by id, each with its fingerprint. */
  links?: { id: string; expect: string }[];
  /** addOption: the anchor is the line the menu follows (not an option beside the new one). */
  after?: boolean;
  /** addOption after a line: more lines (beside the anchor) whose menus get the same new option. */
  also?: { id: string; expect: string }[];
  /** setCode: the new Lua, how it joins the game's (set, append, and, or), and the rule it waits on (Story Kit 0.3.0).
   *  With field "StageDirections", a line's stage directions instead: set, append, or remove one call. */
  expression?: string; mode?: 'set' | 'append' | 'and' | 'or' | 'remove'; only?: string; field?: 'Expression' | 'StageDirections';
  /** relink: the link it changes or removes (a jump's target now). */
  from?: string;
  /** move: where the anchor goes, beside "to" (after it when not said), and three ids for the nodes it may need. */
  place?: 'after' | 'before'; ids?: string[];
}
export interface EditResult {
  id: string; op: string; applied: boolean; reason: string; nodes: string[];
  /** An added option: the lines (or other nodes) whose menus it joined. */
  menus?: string[];
}

/** What the engine needs to know about characters. */
export interface Speakers {
  /** The story's player character ("$player"). */
  player: string;
  /** The story's player character for actions, said in italics ("$action"; the player when the story has none). */
  action?: string;
  /** null when the speaker is fine; else why not. */
  check: (id: string) => string | null;
}

class Failed extends Error {}
/** Nodes a mod changed in place (a text, code, stage directions): the first mod that did, and the node's fingerprints
 *  before (with and without its stage directions), so its own later edits still fit. */
export type ChangedBy = Map<string, { mod: string; before: string; beforeOld?: string }>;
const NEW_TYPES = ['FlowDialogueFragment', 'FlowCondition', 'FlowInstruction', 'FlowHub', 'FlowFragment'];

/** The fingerprint of a node as it is now (the index's, unless an edit changed the node). */
export function nodeFp(n: FlowNode): string {
  return n.f ?? fpNode(n.type, n.Speaker, n.Text, n.MenuText, n.Expression, n.StageDirections);
}
/** Whether a fingerprint fits a node: its own (nodeFp), or either form computed from its fields (with the stage
 *  directions, dialogue format 11; without, an edit written against an older index). */
export function nodeFits(n: FlowNode, want: string): boolean {
  return !!want && (nodeFp(n) === want || fpNodeFits(want, n.type, n.Speaker, n.Text, n.MenuText, n.Expression, n.StageDirections));
}
/** The fingerprints of a node before an edit changes it in place: with and without its stage directions. */
const before = (n: FlowNode) => ({ before: fpNode(n.type, n.Speaker, n.Text, n.MenuText, n.Expression, n.StageDirections), beforeOld: fpNode(n.type, n.Speaker, n.Text, n.MenuText, n.Expression) });

/** The calls of a line's stage directions: split at ";" outside quotes, trimmed, empty ones left out (the runtime's
 *  ConversationEdits.StageCalls; the game turns them into Lua one by one). */
export function stageCalls(sd: string | undefined | null): string[] {
  const out: string[] = [];
  let cur = '', quoted = false;
  for (const ch of sd ?? '') {
    if (ch === '"') quoted = !quoted;
    if (ch === ';' && !quoted) { if (cur.trim()) out.push(cur.trim()); cur = ''; continue; }
    cur += ch;
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}
/** Two calls are the same when they differ only in spaces outside quotes. */
export function sameCall(a: string, b: string): boolean {
  const squeeze = (s: string) => { let o = '', q = false; for (const ch of s) { if (ch === '"') q = !q; if (!q && /\s/.test(ch)) continue; o += ch; } return o; };
  return squeeze(a) === squeeze(b);
}
/** A line's stage directions after a setCode on them: "set" (the calls given), "append", or "remove" (one call).
 *  Throws the reason, as the runtime's load report gives it, when it doesn't fit. */
export function stageAfter(old: string, mode: string, add: string): string {
  const calls = stageCalls(old), mine = stageCalls(add);
  if (mode === 'set') return mine.join('; ');
  if (mode === 'append') { if (!mine.length) throw new Failed('it adds no stage directions'); return [...calls, ...mine].join('; '); }
  if (mine.length !== 1) throw new Failed('a removal names one call of the stage directions');
  const at = calls.findIndex(c => sameCall(c, mine[0]));
  if (at < 0) throw new Failed(`the line's stage directions no longer have ${mine[0]}`);
  calls.splice(at, 1);
  return calls.join('; ');
}

/**
 * Applies edits to a graph, in place, in order; each edit is applied whole or not at all. `changedBy` notes which mod
 * replaced a line's text (and the line's fingerprint before), so later edits can be checked against what they saw.
 */
export function applyEdits(g: FlowGraph, ops: EditOp[], speakers: Speakers, changedBy: ChangedBy = new Map(), mod = 'this mod'): EditResult[] {
  const results: EditResult[] = [];
  for (const e of ops) {
    const r: EditResult = { id: e.id, op: e.op, applied: false, reason: '', nodes: [] };
    results.push(r);
    // Every check comes before the first change to the graph, so a failed edit leaves it as it was.
    try {
      one(g, e, r, speakers, changedBy, mod);
      r.applied = true;
    } catch (x: any) {
      if (!(x instanceof Failed)) throw x;
      r.reason = x.message;
      delete r.menus;
    }
  }
  return results;
}

function one(g: FlowGraph, e: EditOp, r: EditResult, speakers: Speakers, changedBy: ChangedBy, mod: string) {
  const N = g.nodes;
  if (!EDIT_OPS.includes(e.op)) throw new Failed(`“${e.op}” is not an edit the runtime knows`);
  const anchor = e.anchor ? N[e.anchor] : undefined;
  if (!anchor || e.anchor === g.dialogueId) throw new Failed(`the line it edits (${e.anchor || 'no anchor given'}) is not in the game any more`);
  expect(N, e.anchor, e.expect, 'line', changedBy, mod);
  const parent = anchor.Parent;
  const pin = e.pin ?? 0;

  let to: string | undefined;
  if (e.to) {
    to = e.to.id;
    if (!to || !N[to]) throw new Failed(`the line it continues to (${to || 'none'}) is not in the game any more`);
    const jump = e.op === 'relink' && anchor.type === 'FlowJump';
    const move = e.op === 'move';
    if (jump || move ? to === g.dialogueId : N[to].Parent !== parent)
      throw new Failed(jump || move ? `the ${jump ? 'node it jumps to' : 'line it moves to'} (${to}) is not part of '${e.conversation}'` : `the line it continues to (${to}) is not in the same part of the conversation as ${e.anchor}`);
    expect(N, to, e.to.expect, move ? 'line it moves to' : 'line it continues to', changedBy, mod);
  } else if (e.op === 'redirect') throw new Failed('a redirect needs “to”: the line to continue at');

  if (e.op === 'move') { moveNode(g, e, r, anchor, parent, pin, to, speakers); return; }
  if (e.op === 'relink') { relink(g, e, r, anchor, parent, pin, to, speakers); return; }
  if (e.op === 'setCode' && (e.field ?? 'Expression') === 'StageDirections') {
    if (anchor.type !== 'FlowDialogueFragment') throw new Failed('only a line has stage directions');
    const mode = e.mode ?? 'set';
    if (e.expression === undefined) throw new Failed('a setCode needs “expression”');
    if (!['set', 'append', 'remove'].includes(mode)) throw new Failed(`“${mode}” is not a way to change stage directions the runtime knows (set, append, remove)`);
    if ((e.only ?? '').trim()) throw new Failed('stage directions can’t wait on a rule (“only”); put the rule on a copy of the line instead');
    const c = changedBy.get(e.anchor);
    if ((anchor.StageDirections ?? '').trim() && fpNode(anchor.type, anchor.Speaker, anchor.Text, anchor.MenuText, anchor.Expression, anchor.StageDirections) !== e.expect && !(c && c.mod === mod && c.before === e.expect))
      throw new Failed('its fingerprint of the line leaves out the line’s stage directions (written against an older dialogue index), so the runtime can’t tell whether the game changed them');
    const next = stageAfter(anchor.StageDirections ?? '', mode, e.expression);
    if (!changedBy.has(e.anchor)) changedBy.set(e.anchor, { mod, ...before(anchor) });
    anchor.StageDirections = next;
    anchor.f = undefined;
    return;
  }
  if (e.op === 'setCode' && (e.field ?? 'Expression') !== 'Expression') throw new Failed(`“${e.field}” is not code the runtime can change (Expression, StageDirections)`);
  if (e.op === 'setCode') {
    const cond = anchor.type === 'FlowCondition';
    if (!cond && anchor.type !== 'FlowInstruction') throw new Failed('only an instruction’s changes or a condition’s rule can be changed this way');
    const mode = e.mode ?? 'set';
    if (e.expression === undefined) throw new Failed('a setCode needs “expression”');
    if (!['set', 'append', 'and', 'or'].includes(mode)) throw new Failed(`“${mode}” is not a way to change code the runtime knows (set, append, and, or)`);
    if (cond ? mode === 'append' : mode === 'and' || mode === 'or') throw new Failed(cond ? 'a condition’s rule can be set, or combined with “and” or “or”' : 'an instruction’s changes can be set, or added to with “append”');
    if (cond && !e.expression.trim()) throw new Failed('a condition needs a rule (“true” for one that always holds)');
    if (!changedBy.has(e.anchor)) changedBy.set(e.anchor, { mod, ...before(anchor) });
    anchor.Expression = combineCode(cond, mode, anchor.Expression ?? '', e.expression, (e.only ?? '').trim());
    anchor.f = undefined;
    return;
  }

  // Lines of the game the new nodes link to, and the other menus an option joins: beside the anchor and unchanged.
  const beside = (list: { id: string; expect: string }[] | undefined, what: string) => {
    for (const l of list ?? []) {
      if (!l?.id || !N[l.id]) throw new Failed(`the ${what} (${l?.id || 'none'}) is not in the game any more`);
      if (N[l.id].Parent !== parent) throw new Failed(`the ${what} (${l.id}) is not in the same part of the conversation as ${e.anchor}`);
      expect(N, l.id, l.expect, what, changedBy, mod);
    }
  };
  beside(e.links, 'line it links to');
  beside(e.also, 'line whose menu it joins');
  if ((e.after || e.also?.length) && e.op !== 'addOption') throw new Failed('“after” and “also” belong to an added option');

  // New nodes, completed.
  const created: FlowNode[] = [];
  const seen = new Set<string>();
  const containers = new Set((e.nodes ?? []).filter(n => n?.$type === 'FlowFragment').map(n => n.Id));
  for (const src of e.nodes ?? []) {
    const type = src?.$type ?? '';
    if (!NEW_TYPES.includes(type)) throw new Failed(`a new node has “$type” '${type}'; use one of ${NEW_TYPES.join(', ')}`);
    if (!src.Id) throw new Failed('a new node has no Id');
    if (seen.has(src.Id) || N[src.Id]) throw new Failed(`the new node ${src.Id} has an Id the game (or a mod) already uses`);
    seen.add(src.Id);
    const copy = src.$copyOf === '$anchor';
    if (copy && anchor.type !== type) throw new Failed(`a copy of the anchor must have its type (${anchor.type})`);
    const base: any = copy ? { ...structuredClone(anchor), IsStartNode: false, f: undefined } : {};
    for (const [k, v] of Object.entries(src)) if (k !== '$type') base[k] = structuredClone(v);
    if (!base.Parent || base.Parent === '$parent') base.Parent = parent;
    if (base.Parent !== parent && !containers.has(base.Parent)) throw new Failed(`the new node ${src.Id} is placed in ${base.Parent}, outside the conversation part it edits`);
    if (type === 'FlowDialogueFragment') {
      if (base.Speaker === '$player') base.Speaker = speakers.player;
      else if (base.Speaker === '$action') base.Speaker = speakers.action || speakers.player;
      const why = speakers.check(base.Speaker ?? '');
      if (why) throw new Failed(`the new line ${src.Id} ${why}`);
    }
    const pins = Array.isArray(base.OutputPins) ? base.OutputPins.map((p: any) => ({ NextNodeIds: [...(p?.NextNodeIds ?? [])] })) : [];
    while (pins.length < (type === 'FlowCondition' ? 2 : 1)) pins.push({ NextNodeIds: [] });
    const ap = anchor.Position ?? { x: 0, y: 0 };
    created.push({
      ...base, Id: src.Id, type, Parent: base.Parent, OutputPins: pins, IsStartNode: !!base.IsStartNode, IsExitNode: !!base.IsExitNode,
      Position: base.Position && !copy && base.Parent !== parent ? base.Position : { x: ap.x + 40 + (base.Position?.x ?? 0) * 0.25, y: ap.y + 260 + (base.Position?.y ?? 0) * 0.25 },
    });
  }
  const ids = new Set(created.map(c => c.Id));
  const entry = e.entry;
  if (entry !== undefined && !ids.has(entry) && !(e.op === 'redirect' && entry === to)) throw new Failed(`its entry ${entry} is not one of its new nodes`);
  if (entry === undefined && e.op !== 'replaceText' && !(e.op === 'redirect' && created.length === 0)) throw new Failed('it has no “entry” (the first new node)');
  if (e.op === 'addScene') {
    // The scene, or the rule it waits on (“only while”), a condition that leads to it.
    const first = created.find(c => c.Id === entry);
    const leads = first?.type === 'FlowCondition' && first.OutputPins[0].NextNodeIds.some(id => created.some(c => c.Id === id && c.type === 'FlowFragment'));
    if (first?.type !== 'FlowFragment' && !leads) throw new Failed('a scene’s entry must be its FlowFragment, or a condition that leads to it');
  }
  const option = created.find(c => (c as any).$option === true);
  if (e.op === 'addOption' && !option) throw new Failed('an added option needs one new line marked “$option”: true');

  const outs = (n: FlowNode, p = 0) => [...(n.OutputPins[p]?.NextNodeIds ?? [])];
  const fill = (next: string[], exit: boolean) => {
    for (const n of created)
      for (const p of n.OutputPins) {
        const res: string[] = [];
        let hadNext = false;
        for (const id of p.NextNodeIds) {
          if (id === '$next') { res.push(...next); hadNext = true; }
          else if (id === '$anchor') res.push(e.anchor);
          else if (id === '$to') { if (!to) throw new Failed('a new node links to “$to”, but the edit has no “to”'); res.push(to); }
          else if (id.startsWith('$')) throw new Failed(`a new node links to '${id}', which the runtime doesn't know`);
          else res.push(id);
        }
        p.NextNodeIds = [...new Set(res)];
        if (exit && hadNext && n.type !== 'FlowFragment') n.IsExitNode = true;
      }
  };

  switch (e.op) {
    case 'insertAfter': case 'addScene': case 'addChanges': case 'redirect': {
      if (anchor.type === 'FlowJump') throw new Failed('lines can’t be added after a jump');
      const exit = anchor.IsExitNode;
      // “to”: the added lines name the line they continue at (“$to”), and “$next” is where the anchor went. Edits an
      // older editor exported write “$next” for that line and never “$to” (as the runtime reads them, ConversationEdits.One).
      const linksTo = (id: string) => created.some(c => c.OutputPins.some(p => p.NextNodeIds.includes(id)));
      const older = !!to && e.op !== 'redirect' && !linksTo('$to') && !(exit && created.find(c => c.Id === entry)?.type === 'FlowCondition');
      const cut = older || !linksTo('$next');
      fill(older ? [to!] : exit ? [] : outs(anchor, pin), exit && !older);
      if (cut) pinStarts(g, parent);
      while (anchor.OutputPins.length <= pin) anchor.OutputPins.push({ NextNodeIds: [] });
      if (exit) anchor.IsExitNode = false;
      anchor.OutputPins[pin].NextNodeIds = [e.op === 'redirect' && created.length === 0 ? to! : entry!];
      break;
    }
    case 'addOption': {
      // Beside an option: every menu that lists it (an answer two lines lead to is in two menus, one on each path).
      const menus = e.after ? [{ id: e.anchor, pin }, ...(e.also ?? []).map(a => ({ id: a.id, pin: 0 }))] : menusOf(g, e.anchor);
      if (!menus.length) throw new Failed('the option it is added beside is no longer in a menu');
      if (e.after && N[e.anchor].type === 'FlowJump') throw new Failed('an option can’t be added after a jump');
      fill(to ? [to] : e.after ? [] : outs(anchor), false);
      const opts = [...new Set(menus.flatMap(m => gather(g, m.id, m.pin)))];
      if (opts.length) {
        const last = opts.map(id => N[id].Position).sort((a, b) => a.y - b.y || a.x - b.x).at(-1)!;
        option!.Position = { x: last.x, y: last.y + 1 };
      }
      r.menus = [];
      for (const m of menus) {
        const n = N[m.id];
        if (!r.menus.includes(m.id)) r.menus.push(m.id);
        while (n.OutputPins.length <= m.pin) n.OutputPins.push({ NextNodeIds: [] });
        if (!n.OutputPins[m.pin].NextNodeIds.includes(entry!)) n.OutputPins[m.pin].NextNodeIds.push(entry!);
      }
      break;
    }
    case 'gate': case 'hide': case 'replaceText':
      if (created.length > 0) {
        fill(outs(anchor), false);
        const target = created.find(c => c.Id === entry)!;
        for (const n of Object.values(N)) {
          if (n.Parent === parent) for (const p of n.OutputPins) {
            // (a pin with no link, or one to another node, stays as it is: the common case in a big conversation)
            const ids = p.NextNodeIds;
            if (ids.length === 0 || (ids.length === 1 && ids[0] !== e.anchor)) continue;
            p.NextNodeIds = [...new Set(ids.map(x => x === e.anchor ? entry! : x))];
          }
          if (n.type === 'FlowJump' && n.Target === e.anchor) n.Target = entry;
        }
        if (anchor.IsStartNode) { anchor.IsStartNode = false; target.IsStartNode = true; }
        break;
      }
      if (anchor.type !== 'FlowDialogueFragment') throw new Failed('only a line’s text can be replaced');
      if (e.text === undefined && e.menuText === undefined) throw new Failed('a replaceText needs “text” or “menuText” (or new nodes and a rule)');
      if (e.speaker !== undefined) {
        const sp = e.speaker === '$player' ? speakers.player : e.speaker === '$action' ? speakers.action || speakers.player : e.speaker;
        const why = speakers.check(sp);
        if (why) throw new Failed(`the replaced line ${why}`);
        anchor.Speaker = sp;
      }
      if (!changedBy.has(e.anchor)) changedBy.set(e.anchor, { mod, ...before(anchor) });
      if (e.text !== undefined) anchor.Text = e.text;
      if (e.menuText !== undefined) anchor.MenuText = e.menuText;
      anchor.f = undefined;
      break;
  }
  for (const n of created) { delete (n as any).$option; delete (n as any).$copyOf; N[n.Id] = n; r.nodes.push(n.Id); }
}

/** An instruction's or condition's new Lua, as the runtime writes it (ConversationEdits.Combine): `add` set in place of
 *  `old`, added to it, or combined with it; with `only`, the change holds only while that rule does. */
export function combineCode(cond: boolean, mode: string, old: string, add: string, only: string): string {
  const none = !old.trim();
  if (cond) {
    let o = old.trim();
    const n = add.trim();
    if (!only) return mode === 'set' || none ? n : mode === 'and' ? `(${o}) && (${n})` : `(${o}) || (${n})`;
    if (none) o = 'true';
    return mode === 'set' ? `((${only}) && (${n})) || (!(${only}) && (${o}))` : mode === 'and' ? `(${o}) && (!(${only}) || (${n}))` : `(${o}) || ((${only}) && (${n}))`;
  }
  if (!only) return mode === 'append' && !none ? old.trimEnd() + '\n' + add : add;
  const block = (t: string) => t.trim().split('\n').map(l => '  ' + l.trimEnd()).join('\n');
  if (mode === 'append') return (none ? '' : old.trimEnd() + '\n') + `if ${only} then\n${block(add)}\nend`;
  return none ? `if ${only} then\n${block(add)}\nend` : `if ${only} then\n${block(add)}\nelse\n${block(old)}\nend`;
}

/** relink: a jump's target, or one link of an output pin, changes (ConversationEdits.Relink). */
function relink(g: FlowGraph, e: EditOp, r: EditResult, anchor: FlowNode, parent: string, pin: number, to: string | undefined, speakers: Speakers) {
  const N = g.nodes;
  const from = e.from;
  const only = (e.only ?? '').trim();
  if (e.nodes !== undefined) throw new Failed('a relink adds no nodes');
  // "Only while" a rule holds: a new condition takes the link's place (the runtime's ConversationEdits.Relink).
  let cond: string | undefined;
  if (only) {
    cond = e.entry;
    if (!cond) throw new Failed('a relink that waits on a rule (“only”) needs “entry”: the id of the condition it adds');
    if (N[cond]) throw new Failed(`the new node ${cond} has an Id the game (or a mod) already uses`);
  }
  const players = g.players ?? [speakers.player, speakers.action ?? ''];
  const isOption = (id: string) => N[id]?.type === 'FlowDialogueFragment' && players.includes(N[id].Speaker ?? '');
  const condition = (where: string, yes: string[], no: string[]) => {
    N[cond!] = { Id: cond!, type: 'FlowCondition', Parent: where, DisplayName: only.split('\n')[0], Expression: only, IsStartNode: false, IsExitNode: false,
      OutputPins: [{ NextNodeIds: yes }, { NextNodeIds: no }], Position: { x: anchor.Position.x + 40, y: anchor.Position.y + 260 } };
    r.nodes.push(cond!);
  };
  if (anchor.type === 'FlowJump') {
    if (!to) throw new Failed('a jump’s new target needs “to”');
    if (!from) throw new Failed('a jump’s relink needs “from”, the node it jumps to now');
    if ((anchor.Target ?? '') !== from) throw new Failed(`the jump no longer goes to ${from}, as the edit expects`);
    if (to === e.anchor) throw new Failed('a jump can’t jump to itself');
    if (cond) {
      const where = N[to].Parent;
      if (N[from]?.Parent !== where) throw new Failed('a jump can wait on a rule only when the place it goes now and the new one are in the same part of the conversation');
      condition(where, [to], [from]);
      anchor.Target = cond;
      return;
    }
    anchor.Target = to;
    return;
  }
  if (!from && !to) throw new Failed('a relink needs “from” (the link to change or remove), “to” (the new link), or both');
  if (to === e.anchor) throw new Failed('a node can’t lead to itself');
  if (pin >= anchor.OutputPins.length && from) throw new Failed(`${e.anchor} has no output ${pin}`);
  const ids = [...(anchor.OutputPins[pin]?.NextNodeIds ?? [])];
  if (from && !ids.includes(from)) throw new Failed(`${e.anchor} no longer leads to ${from}, as the edit expects`);
  let next = from && to ? [...new Set(ids.map(x => x === from ? to : x))] : to ? (ids.includes(to) ? ids : [...ids, to]) : ids.filter(x => x !== from);
  if (next.length === 0 && anchor.type !== 'FlowCondition')
    throw new Failed('removing that link leaves the node with nowhere to go; end the conversation there, or continue at another line, instead');
  let made: (() => void) | undefined;
  if (cond) {
    if (from && to) { made = () => condition(parent, [to], [from]); next = [...new Set(ids.map(x => x === from ? cond! : x))]; }
    else if (to) {
      if (!isOption(to)) throw new Failed('a way on that is added only while a rule holds must be an answer in a menu (a line of the player); a step of the conversation would stop it where the rule doesn’t hold');
      if (ids.includes(to)) throw new Failed(`${e.anchor} already leads to ${to}`);
      made = () => condition(parent, [to], []); next = [...ids, cond];
    } else {
      if (!isOption(from!)) throw new Failed('a way on that is removed only while a rule holds must be an answer in a menu (a line of the player); a step of the conversation would stop it where the rule holds');
      made = () => condition(parent, [], [from!]); next = ids.map(x => x === from ? cond! : x);
    }
  }
  if (from) pinStarts(g, parent);
  made?.();
  while (anchor.OutputPins.length <= pin) anchor.OutputPins.push({ NextNodeIds: [] });
  anchor.OutputPins[pin].NextNodeIds = next;
  if (anchor.IsExitNode && next.length > 0 && to) anchor.IsExitNode = false;
}

/** move: a line, changes or a box plays somewhere else, or an answer goes beside another (ConversationEdits.Move). */
function moveNode(g: FlowGraph, e: EditOp, r: EditResult, anchor: FlowNode, parent: string, pin: number, to: string | undefined, speakers: Speakers) {
  const N = g.nodes, x = e.anchor;
  const place = e.place ?? 'after';
  const only = (e.only ?? '').trim();
  if (!to) throw new Failed('a move needs “to”: the line it goes after or before');
  if (place !== 'after' && place !== 'before') throw new Failed(`“${place}” is not a place the runtime knows (after, before)`);
  if (e.nodes !== undefined) throw new Failed('a move adds no nodes');
  if (to === x) throw new Failed('a line can’t move next to itself');
  const ids = e.ids ?? [];
  if (ids.length !== 3 || ids.some(i => !i) || new Set(ids).size !== 3) throw new Failed('a move needs “ids”: three ids for the nodes it may need');
  for (const id of ids) if (N[id]) throw new Failed(`the new node ${id} has an Id the game (or a mod) already uses`);
  const players = g.players ?? [speakers.player, speakers.action ?? ''];
  const player = (id: string) => N[id].type === 'FlowDialogueFragment' && players.includes(N[id].Speaker ?? '');
  const ends = (id: string) => N[id].type === 'FlowInstruction' && /\bEnd\s*\(/.test(N[id].Expression ?? '');
  const there = N[to].Parent;
  const all = Object.values(N);
  const outsOf = (id: string, p: number) => [...(N[id].OutputPins[p]?.NextNodeIds ?? [])];
  const setOuts = (id: string, p: number, next: string[]) => {
    while (N[id].OutputPins.length <= p) N[id].OutputPins.push({ NextNodeIds: [] });
    N[id].OutputPins[p].NextNodeIds = [...new Set(next)];
  };
  const holders = (id: string) => all.filter(n => n.Parent === N[id].Parent).flatMap(n => n.OutputPins.flatMap((p, i) => (p.NextNodeIds.includes(id) ? [{ id: n.Id, pin: i }] : [])));
  const jumps = (id: string) => all.filter(n => n.type === 'FlowJump' && n.Target === id);
  const pos = (id: string) => N[id].Position ?? { x: 0, y: 0 };

  if (player(x)) {
    if (!player(to)) throw new Failed('an answer can only move beside another answer');
    if (only) throw new Failed('an answer can’t move only while a rule holds');
    if (there !== parent) throw new Failed(`the answer it moves beside (${to}) is not in the same part of the conversation`);
    const from = holders(x), into = holders(to);
    if (!from.length) throw new Failed('the answer is no longer in a menu');
    if (!into.length) throw new Failed('the answer it moves beside is no longer in a menu');
    if (jumps(x).length) throw new Failed('a jump of the game goes straight to the answer, so it can’t move');
    if (!reachedWithout(g, x).has(to)) throw new Failed('an answer can’t move into what follows it');
    const menus = menusOf(g, x), sure = menus.map(m => always(g, outsOf(m.id, m.pin)));
    // between the answer it goes beside and the next one of those menus (a menu shows its answers by canvas position)
    const p = pos(to), d = place === 'after' ? 1 : -1;
    const next = [...new Set(menusOf(g, to).flatMap(m => gather(g, m.id, m.pin)))].filter(o => o !== x && o !== to).map(pos)
      .filter(q => d * (q.y - p.y || q.x - p.x) > 0).sort((a, b) => d * (a.y - b.y || a.x - b.x))[0];
    const at = !next ? { x: p.x, y: p.y + d } : next.y === p.y ? { x: (p.x + next.x) / 2, y: p.y } : { x: p.x, y: (p.y + next.y) / 2 };
    const old = [...from, ...into].map(h => [h, outsOf(h.id, h.pin)] as const);
    for (const h of from) setOuts(h.id, h.pin, outsOf(h.id, h.pin).filter(i => i !== x));
    for (const h of into) setOuts(h.id, h.pin, [...outsOf(h.id, h.pin), x]);
    if (menus.some((m, i) => (sure[i] ? !always(g, outsOf(m.id, m.pin)) : !gather(g, m.id, m.pin).length))) {
      for (const [h, was] of old) setOuts(h.id, h.pin, was);
      throw new Failed('it is the only answer there, so the conversation would stop without it');
    }
    anchor.Position = at;
    return;
  }

  if (!['FlowDialogueFragment', 'FlowInstruction', 'FlowFragment', 'FlowDialogue'].includes(anchor.type) || ends(x)) throw new Failed('only a line, an answer, changes or a part of the conversation can move');
  for (let c: string | undefined = there; c; c = N[c]?.Parent) if (c === x) throw new Failed('a part can’t move into itself');
  if (only && there !== parent) throw new Failed('a line can move to another part of the conversation only for good, not while a rule holds');
  if (place === 'after' && (N[to].type === 'FlowJump' || ends(to))) throw new Failed('nothing can play after a jump or the end of the conversation');
  if (place === 'before') {
    if (player(to)) throw new Failed('a line can’t play before one answer of a menu');
    if (holders(to).some(h => outsOf(h.id, h.pin).some(i => i !== to))) throw new Failed('the line it moves before is one of several ways on');
  }
  pinStarts(g, parent);
  if (there !== parent) pinStarts(g, there);
  const add = (type: string, k: number, where: string, at: { x: number; y: number }, ...ways: string[][]) => {
    N[ids[k]] = { Id: ids[k], type, Parent: where, DisplayName: type === 'FlowCondition' ? only.split('\n')[0] : '', ...(type === 'FlowCondition' ? { Expression: only } : { quiet: true }),
      IsStartNode: false, IsExitNode: false, OutputPins: ways.map(w => ({ NextNodeIds: [...new Set(w)] })), Position: { ...at } } as FlowNode;
    all.push(N[ids[k]]);
    r.nodes.push(ids[k]);
  };
  /** Every link to a node (beside it, jumps, its start flag) goes to another (the store's Relink). */
  const relinkAll = (from: string, on: string) => {
    for (const h of holders(from)) if (h.id !== on) setOuts(h.id, h.pin, outsOf(h.id, h.pin).map(i => (i === from ? on : i)));
    for (const j of jumps(from)) j.Target = on;
    if (N[from].IsStartNode) { N[from].IsStartNode = false; N[on].IsStartNode = true; listBefore(g, on, from); }
  };

  // out of its place: what led to it goes on at what followed it
  const outs = anchor.IsExitNode ? [] : outsOf(x, 0).filter(i => i !== x);
  const here = holders(x);
  if (only || anchor.IsStartNode || (outs.length !== 1 && jumps(x).length) || here.some(h => outsOf(h.id, h.pin).length > 1)) {
    if (only) add('FlowCondition', 0, parent, pos(x), outs, [x]); else add('FlowHub', 0, parent, pos(x), outs);
    relinkAll(x, ids[0]);
  } else {
    for (const h of here) if (h.id !== x) setOuts(h.id, h.pin, outs);
    for (const j of jumps(x)) j.Target = outs[0];
  }

  // into the new one
  anchor.Parent = there;
  let then: string[];
  if (place === 'after') {
    const last = N[to].IsExitNode;
    then = last ? [] : outsOf(to, pin);
    if (last) N[to].IsExitNode = false;
    anchor.IsExitNode = last && !only;
    if (only) add('FlowCondition', 1, there, pos(to), [x], then);
    setOuts(to, pin, [only ? ids[1] : x]);
  } else {
    then = [to];
    anchor.IsExitNode = false;
    if (only) { add('FlowCondition', 1, there, pos(to), [x], [to]); relinkAll(to, ids[1]); }
    else { relinkAll(to, x); anchor.Position = { ...pos(to) }; }
  }
  if (only) { add('FlowCondition', 2, parent, pos(x), then, outs); then = [ids[2]]; }
  setOuts(x, 0, then);
}

/** The nodes the flow can come to from the start (every way, jumps, into boxes and on after them) without going through
 *  one of them (FlowStore.ReachedWithout). */
function reachedWithout(g: FlowGraph, without: string): Set<string> {
  const kids = new Map<string, FlowNode[]>();
  for (const n of Object.values(g.nodes)) if (n.type !== 'FlowComment') kids.set(n.Parent, [...(kids.get(n.Parent) ?? []), n]);
  const starts = (box: string) => {
    const k = kids.get(box) ?? [], marked = k.filter(n => n.IsStartNode);
    if (marked.length) return marked.map(n => n.Id);
    const linked = new Set(k.flatMap(n => n.OutputPins.flatMap(p => p.NextNodeIds)));
    return k.filter(n => !linked.has(n.Id)).map(n => n.Id);
  };
  const seen = new Set([without]), todo = starts(g.dialogueId);
  while (todo.length) {
    const id = todo.pop()!, n = g.nodes[id];
    if (!n || seen.has(id)) continue;
    seen.add(id);
    for (const p of n.OutputPins) todo.push(...p.NextNodeIds);
    if (n.type === 'FlowJump') { if (n.Target) todo.push(n.Target); }
    else if (n.type === 'FlowFragment' || n.type === 'FlowDialogue') todo.push(...starts(id));
  }
  seen.delete(without);
  return seen;
}

/** Whether a menu has an answer whatever its rules say (FlowStore.Always). */
function always(g: FlowGraph, ids: string[], depth = 0): boolean {
  return depth < 12 && ids.some(id => {
    const n = g.nodes[id];
    if (!n) return false;
    if (n.type === 'FlowCondition') return n.OutputPins.length === 2 && n.OutputPins.every(p => always(g, p.NextNodeIds, depth + 1));
    if (['FlowHub', 'FlowConnector', 'FlowInstruction'].includes(n.type)) return always(g, n.OutputPins.flatMap(p => p.NextNodeIds), depth + 1);
    return true;
  });
}

/** The node is as the edit saw it: as the game has it, or as it was before this same mod replaced its text. */
function expect(N: Record<string, FlowNode>, id: string, want: string, what: string, changedBy: ChangedBy, mod: string) {
  if (!want) throw new Failed(`it has no fingerprint for the ${what} (${id}), so the runtime can't tell whether the game changed it`);
  if (nodeFits(N[id], want)) return;
  const c = changedBy.get(id);
  if (c && c.mod === mod && (c.before === want || c.beforeOld === want)) return;
  throw new Failed(c && c.mod !== mod ? `mod '${c.mod}' (loaded earlier) changed the ${what} (${id}), so this edit no longer fits it` : `the game changed the ${what} (${id}) since the edit was written`);
}

/** Marks the node a container starts at, when it has none marked, before a link in it is dropped. */
function pinStarts(g: FlowGraph, parent: string) {
  if (Object.values(g.nodes).some(n => n.Parent === parent && n.Id !== parent && n.IsStartNode && n.type !== 'FlowComment')) return;
  const first = startsOf(g, parent)[0];
  if (first) g.nodes[first].IsStartNode = true;
}
/** Puts a node before another in the order the graph lists its nodes: starts without a position show in that order. */
function listBefore(g: FlowGraph, id: string, ref: string) {
  const N = g.nodes, keys = Object.keys(N).filter(k => k !== id);
  for (const k of [id, ...keys.slice(keys.indexOf(ref))]) { const n = N[k]; delete N[k]; N[k] = n; }
}

/** The menus an option is listed in: each nearest node above it that is not a condition (found through conditions),
 *  with the pin the option hangs from; by id. An answer several lines lead to is in several menus. */
export function menusOf(g: FlowGraph, option: string): { id: string; pin: number }[] {
  const parent = g.nodes[option]?.Parent;
  const seen = new Set<string>(), queue = [option], found: { id: string; pin: number }[] = [];
  while (queue.length) {
    const cur = queue.shift()!;
    if (seen.has(cur)) continue;
    seen.add(cur);
    const holders: { id: string; pin: number }[] = [];
    for (const n of Object.values(g.nodes)) {
      if (n.Parent !== parent) continue;
      n.OutputPins.forEach((p, i) => { if (p.NextNodeIds.includes(cur)) holders.push({ id: n.Id, pin: i }); });
    }
    holders.sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
    for (const h of holders) (g.nodes[h.id].type === 'FlowCondition' ? queue.push(h.id) : found.push(h));
  }
  const uniq = [...new Map(found.map(f => [`${f.id}#${f.pin}`, f])).values()];
  uniq.sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : a.pin - b.pin);
  return uniq;
}

/** The lines reachable from a pin through conditions (both ways), hubs, instructions, links and jumps. */
export function gather(g: FlowGraph, from: string, pin: number): string[] {
  const res: string[] = [], seen = new Set<string>();
  const walk = (ids: string[], depth: number) => {
    if (depth > 12) return;
    for (const id of ids) {
      if (seen.has(id)) continue;
      seen.add(id);
      const n = g.nodes[id];
      if (!n) continue;
      if (n.type === 'FlowDialogueFragment') res.push(id);
      else if (n.type === 'FlowJump') { if (n.Target) walk([n.Target], depth + 1); }
      else if (['FlowCondition', 'FlowHub', 'FlowInstruction', 'FlowConnector'].includes(n.type)) walk(n.OutputPins.flatMap(p => p.NextNodeIds), depth + 1);
    }
  };
  walk(g.nodes[from]?.OutputPins[pin]?.NextNodeIds ?? [], 0);
  return res;
}
