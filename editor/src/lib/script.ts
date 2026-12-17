// A game conversation as a readable script: its flow graph walked from the start, one row per node, indented under
// the rules and menus that lead to it. A node reached a second time is not repeated; a row says where the flow goes
// on instead ("continues at line 12"). Used by the game conversation edit form.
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

  // Depth-first through the graph. `walk` follows a list of next ids at a depth.
  const walk = (ids: string[], depth: number, guard = 0): void => {
    if (stop || guard > 400) return;
    const opts = ids.filter(id => N(id) && isOption(N(id)!));
    const rest = ids.filter(id => !opts.includes(id));
    if (opts.length && rest.length === 0 && ids.length > 1) { menu(ids, depth, guard); return; }
    for (const id of ids) node(id, depth, guard + 1);
  };
  const menu = (ids: string[], depth: number, guard: number) => {
    push({ id: '', kind: 'menu', depth });
    for (const id of ids) node(id, depth + 1, guard + 1);
  };
  const node = (id: string, depth: number, guard: number): void => {
    if (stop) return;
    const n = N(id);
    if (!n) { push({ id, kind: 'goto', depth, target: id, text: 'another part of the game' }); return; }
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
        walk(n.OutputPins[0]?.NextNodeIds ?? [], depth + 1, guard);
        const no2 = n.OutputPins[1]?.NextNodeIds ?? [];
        if (no2.length) { push({ id: '', kind: 'else', depth }); walk(no2, depth + 1, guard); }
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
