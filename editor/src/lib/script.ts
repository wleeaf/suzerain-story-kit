// A game conversation as a readable script: its flow graph walked from the start, one row per node, indented under
// the rules and menus that lead to it, in the order the game plays it. Where the flow splits (a menu, a rule with an
// "otherwise", lines behind several rules) each branch is shown only up to where the branches meet again, and the
// conversation then goes on at the depth it split from, as the player reads it; a menu's choices are in the order
// the game shows them (by canvas position). A node reached a second time is not repeated; a row says where the flow
// goes on instead ("continues at line 12"). Used by the game conversation edit form.
import type { FlowGraph, FlowNode } from './compile.ts';
import { startOf } from './dialogue.ts';

export type RowKind = 'line' | 'option' | 'menu' | 'if' | 'else' | 'do' | 'scene' | 'goto' | 'end' | 'more' | 'hub';
export interface Row {
  /** The node (empty for "else" and "menu" rows). */
  id: string;
  kind: RowKind;
  depth: number;
  /** Number of the row as shown (only for lines and options). */
  no?: number;
  speaker?: string;
  text?: string;
  /** The button text of an option, when it differs from what is said. */
  menu?: string;
  stage?: string;
  /** A rule or change, as code. */
  code?: string;
  /** "goto": the node the flow continues at. */
  target?: string;
  /** Added or attached to by an edit (its number), in the "after your edits" view. */
  edit?: number;
  /** The node ends the conversation. */
  exit?: boolean;
  /** A hub or link (with `hubs`): how many ways on it has. */
  ways?: number;
}

/** The rows of a conversation, up to `limit`; the last row is "more" when there were more. With `hubs`, hubs and links
 *  (which only pass the flow on) get a row of their own too, so an edit can be attached to them. */
export function scriptRows(g: FlowGraph, limit = 4000, hubs = false): Row[] {
  const players = new Set(g.players ?? []);
  const rows: Row[] = [];
  const shown = new Map<string, number>();     // node → row index
  let no = 0, stop = false;
  const N = (id: string): FlowNode | undefined => g.nodes[id];
  const isOption = (n: FlowNode) => n.type === 'FlowDialogueFragment' && (players.size ? players.has(n.Speaker ?? '') : !!n.MenuText);
  const edit = (id: string) => g.edited?.[id];

  const push = (r: Row) => { if (rows.length >= limit) { stop = true; return false; } rows.push(r); return true; };
  /** A node seen before: say where the flow goes on. */
  const ref = (id: string, depth: number) => push({ id: '', kind: 'goto', depth, target: id });

  // Where the flow goes from a node, for finding where branches meet (a container is passed over: what follows it).
  const succ = (id: string): string[] => {
    const n = N(id);
    if (!n) return [];
    if (n.type === 'FlowJump') return n.Target ? [n.Target] : [];
    return n.OutputPins.flatMap(p => p.NextNodeIds);
  };
  /** Where branches meet again: the node every branch reaches, the nearest for the branch farthest from it. */
  const joinOf = (ids: string[]): string | undefined => {
    if (ids.length < 2) return undefined;
    const dist = ids.map(start => {
      const d = new Map<string, number>([[start, 0]]);
      const q = [start];
      for (let i = 0; i < q.length && d.size < 5000; i++) for (const y of succ(q[i])) if (!d.has(y)) { d.set(y, d.get(q[i])! + 1); q.push(y); }
      return d;
    });
    let best: string | undefined, far = Infinity;
    for (const k of dist[0].keys()) {
      if (ids.includes(k)) continue;
      let m = 0;
      for (const d of dist) { const v = d.get(k); if (v === undefined) { m = Infinity; break; } m = Math.max(m, v); }
      if (m < far) { far = m; best = k; }
    }
    return best;
  };
  /** The nodes a branch stops at: where an enclosing split meets again (shown after that split, at its depth). */
  const stops: string[] = [];
  /** Shows the branches (`each`) up to where `heads` meet again, then the flow from there at `depth`. */
  const split = (heads: string[], depth: number, guard: number, each: () => void) => {
    const j = joinOf(heads);
    if (j) stops.push(j);
    each();
    if (j) { stops.pop(); node(j, depth, guard + 1); }
  };
  // The game shows a menu's choices by canvas position (top to bottom, then left to right); a choice behind a rule
  // sits where the choice itself is.
  const at = (id: string, seen = new Set<string>()): { x: number; y: number } => {
    const n = N(id);
    if (!n) return { x: 0, y: 0 };
    if (n.type === 'FlowCondition' && !seen.has(id)) {
      seen.add(id);
      const ps = succ(id).map(x => at(x, seen));
      if (ps.length) return ps.reduce((a, b) => (b.y < a.y || b.y === a.y && b.x < a.x ? b : a));
    }
    return n.Position ?? { x: 0, y: 0 };
  };
  const byCanvas = (ids: string[]) => ids.map(id => [id, at(id)] as const).sort((a, b) => a[1].y - b[1].y || a[1].x - b[1].x).map(([id]) => id);

  // Through the graph from the start. `walk` follows a list of next ids at a depth.
  const walk = (ids: string[], depth: number, guard = 0): void => {
    if (stop || guard > 400) return;
    const opts = ids.filter(id => N(id) && isOption(N(id)!));
    const rest = ids.filter(id => !opts.includes(id));
    if (opts.length && rest.length === 0 && ids.length > 1) { menu(ids, depth, guard); return; }
    if (ids.length > 1) split(ids, depth, guard, () => { for (const id of ids) node(id, depth, guard + 1); });
    else for (const id of ids) node(id, depth, guard + 1);
  };
  const menu = (ids: string[], depth: number, guard: number) => {
    push({ id: '', kind: 'menu', depth });
    const order = byCanvas(ids);
    split(order, depth, guard, () => { for (const id of order) node(id, depth + 1, guard + 1); });
  };
  const node = (id: string, depth: number, guard: number): void => {
    if (stop) return;
    const n = N(id);
    if (!n) { push({ id, kind: 'goto', depth, target: id, text: 'another part of the game' }); return; }
    if (stops.includes(id)) return;   // where an enclosing split meets again: shown after it
    if (shown.has(id)) { ref(id, depth); return; }
    shown.set(id, rows.length);
    const outs = n.OutputPins.flatMap(p => p.NextNodeIds);
    switch (n.type) {
      case 'FlowDialogueFragment': {
        const opt = isOption(n);
        if (!push({ id, kind: opt ? 'option' : 'line', depth, no: ++no, speaker: n.Speaker, text: n.Text, menu: n.MenuText && n.MenuText !== n.Text ? n.MenuText : undefined, stage: n.StageDirections || undefined, edit: edit(id), exit: n.IsExitNode })) return;
        // What follows a line: a menu when only options follow, else the next lines (an option's follow-up is indented).
        const nexts = outs;
        const allOpts = nexts.length > 0 && nexts.every(x => N(x) && (isOption(N(x)!) || N(x)!.type === 'FlowCondition' && gatedOption(x)));
        if (allOpts) menu(nexts, depth, guard);
        else walk(nexts, opt ? depth + 1 : depth, guard);
        return;
      }
      case 'FlowCondition': {
        if (!push({ id, kind: 'if', depth, code: n.Expression ?? '', edit: edit(id) })) return;
        const yes = n.OutputPins[0]?.NextNodeIds ?? [], no2 = n.OutputPins[1]?.NextNodeIds ?? [];
        // the branches meet again where the "yes" lines and the "otherwise" lines (or the flow when there are none) go on
        split(yes.length && no2.length ? [yes[0], no2[0]] : [], depth, guard, () => {
          walk(yes, depth + 1, guard);
          // an "otherwise" that only goes straight on to where the branches meet has nothing of its own to show
          const own = no2.filter(x => !stops.includes(x));
          if (own.length) { push({ id: '', kind: 'else', depth }); walk(own, depth + 1, guard); }
        });
        return;
      }
      case 'FlowInstruction':
        if (!push({ id, kind: n.IsExitNode && /\bEnd\s*\(/.test(n.Expression ?? '') ? 'end' : 'do', depth, code: n.Expression ?? '', edit: edit(id), exit: n.IsExitNode })) return;
        walk(outs, depth, guard);
        return;
      case 'FlowJump':
        push({ id, kind: 'goto', depth, target: n.Target, edit: edit(id) });
        if (n.Target && N(n.Target) && !shown.has(n.Target)) node(n.Target, depth, guard + 1);
        return;
      case 'FlowFragment': case 'FlowDialogue': {
        if (!push({ id, kind: 'scene', depth, text: n.DisplayName || '', edit: edit(id) })) return;
        const s = startOf(g, id);
        if (s) walk([s], depth + 1, guard);
        walk(outs, depth, guard);
        return;
      }
      default:   // hubs and connectors pass the flow on
        if (hubs && (n.type === 'FlowHub' || n.type === 'FlowConnector') && !push({ id, kind: 'hub', depth, text: n.DisplayName || '', ways: outs.length, edit: edit(id) })) return;
        walk(outs, depth, guard);
    }
  };
  const gatedOption = (id: string): boolean => {
    const seen = new Set<string>();
    const ok = (x: string): boolean => {
      if (seen.has(x)) return true;
      seen.add(x);
      const n = N(x);
      if (!n) return false;
      if (n.type === 'FlowCondition') return n.OutputPins.flatMap(p => p.NextNodeIds).every(ok);
      return isOption(n);
    };
    return ok(id);
  };

  const first = g.nodes[g.start]?.type === 'FlowDialogue' || g.nodes[g.start]?.type === 'FlowFragment' ? startOf(g, g.start) : g.start;
  if (first) walk([first], 0);
  // Parts not reached from the start (entered by jumps from elsewhere, or left over): listed after it.
  for (const n of Object.values(g.nodes)) {
    if (stop) break;
    if (shown.has(n.Id) || n.Id === g.start || n.Parent !== g.start || n.type === 'FlowComment') continue;
    const linked = Object.values(g.nodes).some(m => m.Parent === n.Parent && m.OutputPins.some(p => p.NextNodeIds.includes(n.Id)));
    if (!linked && n.type !== 'FlowDialogue') node(n.Id, 0, 0);
  }
  if (stop) rows.push({ id: '', kind: 'more', depth: 0 });
  return rows;
}

/** Row numbers by node, for "continues at line N". */
export function rowNumbers(rows: Row[]): Map<string, number> {
  const m = new Map<string, number>();
  for (const r of rows) if (r.no && r.id) m.set(r.id, r.no);
  return m;
}
