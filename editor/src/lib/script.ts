// A game conversation as a readable script, in parts. The game's conversations are flow graphs whose branches mostly
// meet again only near the end, so a script that indents each branch under the menu or the rule that starts it sinks
// ever deeper and loses its order. Here the conversation is cut into parts instead, the way a writer reads it:
//
//  - a part is a run of the conversation that plays straight through: lines, changes, and at its end a menu or a rule;
//  - an answer's or a rule's short follow-up (a few lines that go straight on) is shown under it, indented once;
//  - a longer branch, and any place the flow comes to from more than one place, starts a part of its own, and the
//    rows that lead there say so ("→ Part 4");
//  - the parts are in story order: each comes after every part that leads to it (where the flow loops back, after
//    the part it was first reached from), so the script reads down the page as the conversation plays;
//  - a part that only goes on from the part right above it follows it without a heading, as the same scene.
//
// A menu's answers are in the order the game shows them (by canvas position); an answer behind a rule sits under that
// rule. Lines and answers are numbered in the order shown. Used by the game conversation edit form and the wizards.
import type { FlowGraph, FlowNode } from './compile.ts';
import { startsOf } from './dialogue.ts';

export type RowKind = 'line' | 'option' | 'menu' | 'if' | 'else' | 'do' | 'scene' | 'goto' | 'end' | 'more' | 'hub' | 'part';
export interface Row {
  /** The node (empty for "else", "menu" and "part" rows, and for the "→ Part" rows the layout adds). */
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
  /** "goto": the node the flow continues at; "part": the node the part starts at. */
  target?: string;
  /** "part": its number; "goto": the number of the part it goes on at (none when it goes on at a line shown before). */
  part?: number;
  /** Added or changed by an edit, or what one is attached to (its number), in the "after your edits" view. */
  edit?: number;
  /** All the edits of the row, `edit` first. */
  edits?: number[];
  /** The conversation ends after it (an exit inside a box only leaves the box, when something follows it). */
  exit?: boolean;
  /** A hub or link (with `hubs`): how many ways on it has. */
  ways?: number;
}

/** Lines a short follow-up may have and still be shown under its answer or rule. */
const SHORT = 5;
/** A letters-and-digits form of a text, to compare two texts past their quote marks, spaces and punctuation. */
const bare = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
/**
 * An option's button text, when it says something its spoken line doesn't start with (a "Bow." button before
 * "I returned his bow."). A button that only repeats the line's first words (other quote marks, a trailing space,
 * cut short with "…") is left out, so the script doesn't show the same sentence twice.
 */
export function buttonText(menu: string | undefined, text: string | undefined): string | undefined {
  const m = bare(menu ?? '');
  if (!m) return undefined;
  return bare(text ?? '').startsWith(m) ? undefined : menu!.trim();
}

/** The rows of a conversation, up to `limit`; the last row is "more" when there were more. With `hubs`, hubs, links
 *  and jumps (which only pass the flow on) get a row of their own too, so an edit can be attached to them. */
export function scriptRows(g: FlowGraph, limit = 20000, hubs = false): Row[] {
  const players = new Set(g.players ?? []);
  const N = (id: string): FlowNode | undefined => g.nodes[id];
  const isOption = (n: FlowNode) => n.type === 'FlowDialogueFragment' && (players.size ? players.has(n.Speaker ?? '') : !!n.MenuText);
  const by = (id: string) => { const l = g.edited?.[id]; return { edit: l?.[0], edits: l }; };
  const isBox = (n: FlowNode) => (n.type === 'FlowFragment' || n.type === 'FlowDialogue') && n.Id !== g.start;
  const outsOf = (n: FlowNode) => n.OutputPins.flatMap(p => p.NextNodeIds).filter(x => !!N(x));

  /** Where the flow goes after a node: a jump's target; into a box's (a scene inside the conversation) own starts;
   *  from the end of a box's inside, on after the box. "End()" goes nowhere, and a line marked as an exit leaves its
   *  box, whatever links they still have. */
  const after = (n: FlowNode): string[] => {
    if (n.type === 'FlowJump') return n.Target && N(n.Target) ? [n.Target] : [];
    if (n.type === 'FlowInstruction' && /^\s*End\s*\(\s*\)\s*;?\s*$/.test(n.Expression ?? '')) return [];
    if (isBox(n)) { const s = startsOf(g, n.Id); if (s.length) return s; }
    const outs = n.type === 'FlowDialogueFragment' && n.IsExitNode ? [] : outsOf(n);
    if (outs.length) return outs;
    // the end of a box's inside (an exit there leaves the box, not the conversation): on after the box
    for (let p = N(n.Parent); p && isBox(p); p = N(p.Parent)) { const o = outsOf(p); if (o.length) return o; }
    return [];
  };
  /** A rule that only leads to answers (an answer offered while it holds). */
  const gated = (id: string, seen = new Set<string>()): boolean => {
    const n = N(id);
    if (!n || seen.has(id)) return false;
    seen.add(id);
    if (n.type === 'FlowCondition') { const o = outsOf(n); return o.length > 0 && o.every(x => gated(x, seen) || (N(x) && isOption(N(x)!))); }
    return isOption(n);
  };
  /** The next ids form a menu: only answers (and rules that lead to answers) follow. */
  const isMenu = (ids: string[]) => ids.length > 0 && ids.every(x => N(x) && (isOption(N(x)!) || (N(x)!.type === 'FlowCondition' && gated(x))));
  // The game shows a menu's answers by canvas position (top to bottom, then left to right); an answer behind a rule
  // sits where the answer itself is.
  const at = (id: string, seen = new Set<string>()): { x: number; y: number } => {
    const n = N(id);
    if (!n) return { x: 0, y: 0 };
    if (n.type === 'FlowCondition' && !seen.has(id)) {
      seen.add(id);
      const ps = outsOf(n).map(x => at(x, seen));
      if (ps.length) return ps.reduce((a, b) => (b.y < a.y || b.y === a.y && b.x < a.x ? b : a));
    }
    return n.Position ?? { x: 0, y: 0 };
  };
  const byCanvas = (ids: string[]) => ids.map(id => [id, at(id)] as const).sort((a, b) => a[1].y - b[1].y || a[1].x - b[1].x).map(([id]) => id);

  // --- the steps: nodes, with a menu as one step ("menu:" and its answers) whose ways on are its answers' follow-ups
  const menus = new Map<string, string[]>();
  const menuKey = (ids: string[]) => {
    const order = byCanvas(ids);
    const k = 'menu:' + order.join(',');
    if (!menus.has(k)) menus.set(k, order);
    return k;
  };
  /** A menu's answers, through the rules that gate them. */
  const answersOf = (ids: string[], seen = new Set<string>()): string[] => ids.flatMap(id => {
    const n = N(id);
    if (!n || seen.has(id)) return [];
    seen.add(id);
    return n.type === 'FlowCondition' ? answersOf(outsOf(n), seen) : [id];
  });
  /** The steps after a step. */
  const nextCache = new Map<string, string[]>();
  const next = (id: string): string[] => {
    let r = nextCache.get(id);
    if (r) return r;
    if (id.startsWith('menu:')) r = [...new Set(answersOf(menus.get(id)!).flatMap(a => toSteps(after(N(a)!))))];
    else {
      const n = N(id);
      // a rule's two ways each on their own (an answer behind one way is a menu of that way)
      const pins = n?.type === 'FlowCondition' && outsOf(n).length ? n.OutputPins.map(p => toSteps(p.NextNodeIds.filter(x => !!N(x)))) : null;
      r = !n ? [] : pins ? [...new Set(pins.flat())] : toSteps(after(n));
    }
    nextCache.set(id, r);
    return r;
  };
  const toSteps = (ids: string[]): string[] => (isMenu(ids) ? [menuKey(ids)] : ids);
  /** Where each answer goes on (its follow-up's first steps). */
  const answerNext = (a: string) => toSteps(after(N(a)!));

  // the entries: the start, then parts no other part leads to (entered by jumps from elsewhere)
  const entries: string[] = g.nodes[g.start]?.type === 'FlowDialogue' || g.nodes[g.start]?.type === 'FlowFragment' ? toSteps(startsOf(g, g.start)) : [g.start];
  const reach = new Set<string>();
  const order: string[] = [];        // the steps in depth-first order from the entries (story order, roughly)
  /** The ways into each step: from a step, from each answer of a menu, from each way of a rule ("<rule>#<pin>"), so
   *  a line two answers (or both ways of a rule) lead to is a place where the flow meets, shown once. */
  const preds = new Map<string, Set<string>>();
  const menuOfAnswer = new Map<string, string>();
  const ways = (id: string): [string, string[]][] => {
    if (id.startsWith('menu:')) return answersOf(menus.get(id)!).map(a => { menuOfAnswer.set(a, id); return [a, answerNext(a)]; });
    const n = N(id);
    if (n?.type === 'FlowCondition' && outsOf(n).length) return n.OutputPins.map((p, i) => [`${id}#${i}`, toSteps(p.NextNodeIds.filter(x => !!N(x)))]);
    return [[id, next(id)]];
  };
  const visit = (start: string) => {
    const stack = [start];
    while (stack.length) {
      const id = stack.pop()!;
      if (reach.has(id)) continue;
      reach.add(id);
      order.push(id);
      for (const [k, ys] of ways(id)) for (const y of ys) { if (!preds.has(y)) preds.set(y, new Set()); preds.get(y)!.add(k); }
      const nx = next(id);
      for (let i = nx.length - 1; i >= 0; i--) if (!reach.has(nx[i])) stack.push(nx[i]);
    }
  };
  for (const e of entries) visit(e);
  const linked = new Set(Object.values(g.nodes).flatMap(n => outsOf(n)));
  for (const n of Object.values(g.nodes)) {
    if (reach.has(n.Id) || n.Id === g.start || n.Parent !== g.start || n.type === 'FlowComment' || n.type === 'FlowDialogue' || linked.has(n.Id)) continue;
    if (isOption(n)) continue;
    entries.push(n.Id);
    visit(n.Id);
  }
  const rank = new Map(order.map((id, i) => [id, i]));
  const indeg = (id: string) => preds.get(id)?.size ?? 0;

  // --- where parts start: an entry, a step the flow comes to from more than one place, a long branch
  const heads = new Set<string>(entries);
  for (const id of order) if (indeg(id) >= 2) heads.add(id);
  /** A branch short enough to show under its answer or rule: a few steps straight on, to a part or to the end. */
  const short = (h: string): boolean => {
    let cur = h;
    for (let k = 0; k < SHORT; k++) {
      if (heads.has(cur)) return true;
      const n = N(cur);
      if (!n || cur.startsWith('menu:') || n.type === 'FlowCondition') return false;
      const nx = next(cur);
      if (nx.length === 0) return true;
      if (nx.length > 1) return false;
      cur = nx[0];
    }
    return heads.has(cur);
  };
  /** The branches a step splits into. */
  const branchesOf = (id: string): string[] => {
    if (id.startsWith('menu:')) return answersOf(menus.get(id)!).flatMap(answerNext);
    const n = N(id);
    if (!n) return [];
    const nx = next(id);
    return n.type === 'FlowCondition' || nx.length > 1 ? nx : [];
  };
  for (const id of order) for (const b of branchesOf(id)) if (!heads.has(b) && !short(b)) heads.add(b);

  // --- the parts, and the parts each leads to
  const partOf = new Map<string, string>();    // step → the head of its part
  /** The part a way in comes from (a step, an answer of a menu, a way of a rule). */
  const partOfWay = (k: string) => partOf.get(k.includes('#') ? k.slice(0, k.indexOf('#')) : menuOfAnswer.get(k) ?? k);
  const leads = new Map<string, Set<string>>(); // head → heads its part goes on at
  for (const h of order) {
    if (!heads.has(h)) continue;
    const out = new Set<string>();
    const stack = [h];
    while (stack.length) {
      const id = stack.pop()!;
      if (partOf.has(id)) continue;
      partOf.set(id, h);
      for (const y of next(id)) { if (heads.has(y)) { if (y !== h) out.add(y); } else stack.push(y); }
    }
    leads.set(h, out);
  }
  // story order: a part after every part that leads to it; where the flow loops, the earliest part first
  const into = new Map<string, number>();
  for (const [, out] of leads) for (const y of out) into.set(y, (into.get(y) ?? 0) + 1);
  const left = new Set([...leads.keys()]);
  const placed: string[] = [];
  while (left.size) {
    let pick: string | undefined;
    for (const h of left) if (!(into.get(h) ?? 0) && (pick === undefined || rank.get(h)! < rank.get(pick)!)) pick = h;
    if (pick === undefined) for (const h of left) if (pick === undefined || rank.get(h)! < rank.get(pick)!) pick = h;
    left.delete(pick!);
    placed.push(pick!);
    for (const y of leads.get(pick!) ?? []) into.set(y, (into.get(y) ?? 0) - 1);
  }
  const place = new Map(placed.map((h, i) => [h, i]));
  /** A part only the part right above it leads to follows it as the same scene, with no heading, when that part
   *  always goes on there, or its branches meet there (the lines after a menu whose answers meet again; an answer
   *  that goes elsewhere says so). A long branch of one answer always has its heading. */
  const joined = (h: string) => {
    const i = place.get(h)!;
    if (i === 0 || entries.includes(h)) return false;
    const above = placed[i - 1];
    return (leads.get(above)?.size === 1 || indeg(h) >= 2) && [...(preds.get(h) ?? [])].every(p => partOfWay(p) === above);
  };
  const number = new Map<string, number>();
  for (const h of placed) if (h !== placed[0] && !joined(h)) number.set(h, number.size + 1);

  // --- the rows
  const rows: Row[] = [];
  let no = 0, stop = false;
  const shown = new Set<string>();
  const push = (r: Row) => { if (rows.length >= limit) { stop = true; return false; } rows.push(r); return true; };
  /** "→ Part 4": the flow goes on at a part (nothing when that part follows right below as the same scene). */
  const goOn = (h: string, from: string, depth: number) => {
    const i = place.get(h), j = place.get(from);
    if (i !== undefined && j !== undefined && i === j + 1 && joined(h)) return;
    push({ id: '', kind: 'goto', depth, target: h, part: number.get(h) });
  };
  /** One step's row (an answer's is drawn by its menu). */
  const row = (id: string, depth: number): boolean => {
    const n = N(id);
    if (!n) return true;
    shown.add(id);
    switch (n.type) {
      case 'FlowDialogueFragment':
        return push({ id, kind: isOption(n) ? 'option' : 'line', depth, no: ++no, speaker: n.Speaker, text: n.Text, menu: buttonText(n.MenuText, n.Text), stage: n.StageDirections || undefined, ...by(id), exit: n.IsExitNode && !after(n).length });
      case 'FlowCondition':
        return push({ id, kind: 'if', depth, code: n.Expression ?? '', ...by(id) });
      case 'FlowInstruction':
        return push({ id, kind: n.IsExitNode && /\bEnd\s*\(/.test(n.Expression ?? '') ? 'end' : 'do', depth, code: n.Expression ?? '', ...by(id), exit: n.IsExitNode });
      case 'FlowJump':
        return !hubs || push({ id, kind: 'goto', depth, target: n.Target, part: n.Target ? number.get(n.Target) : undefined, ...by(id) });
      case 'FlowFragment': case 'FlowDialogue':
        return push({ id, kind: 'scene', depth, text: n.DisplayName || '', ...by(id) });
      default:   // hubs and connectors pass the flow on
        return !(hubs && !n.quiet && (n.type === 'FlowHub' || n.type === 'FlowConnector')) || push({ id, kind: 'hub', depth, text: n.DisplayName || '', ways: outsOf(n).length, ...by(id) });
    }
  };
  /** The steps of a part (from `id`, owned by part `h`) at a depth, up to where it goes on at another part. */
  const run = (id: string, h: string, depth: number) => {
    let cur: string | undefined = id;
    // (a part whose end leads back to its own first step goes on there, it doesn't start again)
    for (let first = true; cur && !stop; first = false) {
      if (!first && heads.has(cur)) { goOn(cur, h, depth); return; }
      if (cur.startsWith('menu:')) { menu(cur, h, depth); return; }
      const n = N(cur);
      if (!n) return;
      // a line already shown (an answer of a menu above, met again on its own): pointed to, not repeated
      if (shown.has(cur) && n.type === 'FlowDialogueFragment') { push({ id: '', kind: 'goto', depth, target: cur }); return; }
      if (!row(cur, depth)) return;
      const nx = next(cur);
      if (n.type === 'FlowCondition') { rule(n, h, depth); return; }
      if (nx.length > 1) { for (const b of nx) branch(b, h, depth + 1); return; }
      cur = nx[0];
    }
  };
  /** A branch under its answer or rule: shown there when short, else where it goes on. */
  const branch = (b: string, h: string, depth: number) => {
    if (stop) return;
    if (heads.has(b)) goOn(b, h, depth);
    else run(b, h, depth);
  };
  const rule = (n: FlowNode, h: string, depth: number) => {
    const yes = toSteps(n.OutputPins[0]?.NextNodeIds.filter(x => N(x)) ?? []), no2 = toSteps(n.OutputPins[1]?.NextNodeIds.filter(x => N(x)) ?? []);
    for (const b of yes) branch(b, h, depth + 1);
    // an "otherwise" that only goes on where the part goes on anyway has nothing of its own to show
    const own = no2.filter(b => !(heads.has(b) && place.get(b) === place.get(h)! + 1 && joined(b)));
    if (own.length && !stop) { push({ id: '', kind: 'else', depth }); for (const b of own) branch(b, h, depth + 1); }
  };
  /** A menu: its answers in the game's order, each with its follow-up (or where it goes on); rules over answers. */
  const menu = (m: string, h: string, depth: number) => {
    if (!push({ id: '', kind: 'menu', depth })) return;
    const entry = (id: string, d: number) => {
      const n = N(id);
      if (!n || stop) return;
      if (n.type === 'FlowCondition') {
        if (!row(id, d)) return;
        const yes = byCanvas(n.OutputPins[0]?.NextNodeIds.filter(x => N(x)) ?? []), no2 = byCanvas(n.OutputPins[1]?.NextNodeIds.filter(x => N(x)) ?? []);
        for (const y of yes) entry(y, d + 1);
        if (no2.length && !stop) { push({ id: '', kind: 'else', depth: d }); for (const y of no2) entry(y, d + 1); }
        return;
      }
      // an answer offered in another menu shown before: pointed to, not repeated
      if (shown.has(id)) { push({ id: '', kind: 'goto', depth: d, target: id }); return; }
      if (!row(id, d)) return;
      for (const b of answerNext(id)) branch(b, h, d + 1);
    };
    for (const id of menus.get(m)!) entry(id, depth + 1);
  };

  for (const h of placed) {
    if (stop) break;
    const num = number.get(h);
    if (num !== undefined && !push({ id: '', kind: 'part', depth: 0, part: num, target: h })) break;
    run(h, h, 0);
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
