// Edits to the game's own conversations, as the runtime applies them (runtime/ConversationEdits.cs; the op format is
// in the README). The editor compiles a "game conversation edit" into these ops, and runs them here on the outline from
// the dialogue index: to show the conversation after the edits, to play it, and to find the edits the game no longer
// fits, with the same reasons the runtime's load report gives. Keep this in step with ConversationEdits.cs.
import type { FlowGraph, FlowNode } from './compile.ts';
import { fpNode } from './fingerprint.ts';

export type EditOpName = 'insertAfter' | 'addScene' | 'addChanges' | 'redirect' | 'addOption' | 'gate' | 'hide' | 'replaceText' | 'setCode' | 'relink';
export const EDIT_OPS: EditOpName[] = ['insertAfter', 'addScene', 'addChanges', 'redirect', 'addOption', 'gate', 'hide', 'replaceText', 'setCode', 'relink'];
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
  /** setCode: the new Lua, how it joins the game's (set, append, and, or), and the rule it waits on (Story Kit 0.3.0). */
  expression?: string; mode?: 'set' | 'append' | 'and' | 'or'; only?: string;
  /** relink: the link it changes or removes (a jump's target now). */
  from?: string;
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
const NEW_TYPES = ['FlowDialogueFragment', 'FlowCondition', 'FlowInstruction', 'FlowHub', 'FlowFragment'];

/** The fingerprint of a node as it is now (the index's, unless an edit changed the node). */
export function nodeFp(n: FlowNode): string {
  return n.f ?? fpNode(n.type, n.Speaker, n.Text, n.MenuText, n.Expression);
}

/**
 * Applies edits to a graph, in place, in order; each edit is applied whole or not at all. `changedBy` notes which mod
 * replaced a line's text (and the line's fingerprint before), so later edits can be checked against what they saw.
 */
export function applyEdits(g: FlowGraph, ops: EditOp[], speakers: Speakers, changedBy: Map<string, { mod: string; before: string }> = new Map(), mod = 'this mod'): EditResult[] {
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

function one(g: FlowGraph, e: EditOp, r: EditResult, speakers: Speakers, changedBy: Map<string, { mod: string; before: string }>, mod: string) {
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
    if (jump ? to === g.dialogueId : N[to].Parent !== parent)
      throw new Failed(jump ? `the node it jumps to (${to}) is not part of '${e.conversation}'` : `the line it continues to (${to}) is not in the same part of the conversation as ${e.anchor}`);
    expect(N, to, e.to.expect, 'line it continues to', changedBy, mod);
  } else if (e.op === 'redirect') throw new Failed('a redirect needs “to”: the line to continue at');

  if (e.op === 'relink') { relink(g, e, anchor, parent, pin, to); return; }
  if (e.op === 'setCode') {
    const cond = anchor.type === 'FlowCondition';
    if (!cond && anchor.type !== 'FlowInstruction') throw new Failed('only an instruction’s changes or a condition’s rule can be changed this way');
    const mode = e.mode ?? 'set';
    if (e.expression === undefined) throw new Failed('a setCode needs “expression”');
    if (!['set', 'append', 'and', 'or'].includes(mode)) throw new Failed(`“${mode}” is not a way to change code the runtime knows (set, append, and, or)`);
    if (cond ? mode === 'append' : mode === 'and' || mode === 'or') throw new Failed(cond ? 'a condition’s rule can be set, or combined with “and” or “or”' : 'an instruction’s changes can be set, or added to with “append”');
    if (cond && !e.expression.trim()) throw new Failed('a condition needs a rule (“true” for one that always holds)');
    if (!changedBy.has(e.anchor)) changedBy.set(e.anchor, { mod, before: nodeFp(anchor) });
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
  if (e.op === 'addScene' && created.find(c => c.Id === entry)?.type !== 'FlowFragment') throw new Failed('a scene’s entry must be its FlowFragment');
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
      const next = exit ? [] : to && e.op !== 'redirect' ? [to] : outs(anchor, pin);
      fill(next, exit);
      if ((to && e.op !== 'redirect') || (e.op === 'redirect' && created.length === 0)) pinStarts(g, parent);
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
      if (!changedBy.has(e.anchor)) changedBy.set(e.anchor, { mod, before: nodeFp(anchor) });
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
function relink(g: FlowGraph, e: EditOp, anchor: FlowNode, parent: string, pin: number, to: string | undefined) {
  const from = e.from;
  if (e.nodes !== undefined) throw new Failed('a relink adds no nodes');
  if (anchor.type === 'FlowJump') {
    if (!to) throw new Failed('a jump’s new target needs “to”');
    if (!from) throw new Failed('a jump’s relink needs “from”, the node it jumps to now');
    if ((anchor.Target ?? '') !== from) throw new Failed(`the jump no longer goes to ${from}, as the edit expects`);
    if (to === e.anchor) throw new Failed('a jump can’t jump to itself');
    anchor.Target = to;
    return;
  }
  if (!from && !to) throw new Failed('a relink needs “from” (the link to change or remove), “to” (the new link), or both');
  if (to === e.anchor) throw new Failed('a node can’t lead to itself');
  if (pin >= anchor.OutputPins.length && from) throw new Failed(`${e.anchor} has no output ${pin}`);
  const ids = [...(anchor.OutputPins[pin]?.NextNodeIds ?? [])];
  if (from && !ids.includes(from)) throw new Failed(`${e.anchor} no longer leads to ${from}, as the edit expects`);
  const next = from && to ? [...new Set(ids.map(x => x === from ? to : x))] : to ? (ids.includes(to) ? ids : [...ids, to]) : ids.filter(x => x !== from);
  if (next.length === 0 && anchor.type !== 'FlowCondition')
    throw new Failed('removing that link leaves the node with nowhere to go; end the conversation there, or continue at another line, instead');
  if (from) pinStarts(g, parent);
  while (anchor.OutputPins.length <= pin) anchor.OutputPins.push({ NextNodeIds: [] });
  anchor.OutputPins[pin].NextNodeIds = next;
  if (anchor.IsExitNode && next.length > 0 && to) anchor.IsExitNode = false;
}

/** The node is as the edit saw it: as the game has it, or as it was before this same mod replaced its text. */
function expect(N: Record<string, FlowNode>, id: string, want: string, what: string, changedBy: Map<string, { mod: string; before: string }>, mod: string) {
  if (!want) throw new Failed(`it has no fingerprint for the ${what} (${id}), so the runtime can't tell whether the game changed it`);
  if (nodeFp(N[id]) === want) return;
  const c = changedBy.get(id);
  if (c && c.mod === mod && c.before === want) return;
  throw new Failed(c && c.mod !== mod ? `mod '${c.mod}' (loaded earlier) changed the ${what} (${id}), so this edit no longer fits it` : `the game changed the ${what} (${id}) since the edit was written`);
}

/** Marks a container's start nodes, when it has none marked, before a link in it is dropped. */
function pinStarts(g: FlowGraph, parent: string) {
  const kids = Object.values(g.nodes).filter(n => n.Parent === parent && n.Id !== parent && n.type !== 'FlowComment');
  if (kids.some(n => n.IsStartNode)) return;
  const linked = new Set(kids.flatMap(n => n.OutputPins.flatMap(p => p.NextNodeIds)));
  for (const n of kids) if (!linked.has(n.Id)) n.IsStartNode = true;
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
