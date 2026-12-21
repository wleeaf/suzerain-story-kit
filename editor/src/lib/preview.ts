// Plays a compiled conversation in the browser, following the game's flow rules:
// a dialogue fragment is a line (or a response when a player character says it and it has MenuText); a condition takes pin 0 when true and pin 1
// otherwise; an instruction runs and goes on; a hub passes through; when everything reachable next is a response,
// the player gets a menu. Variables start at their defaults and can be changed before a run.
import type { FlowGraph, FlowNode } from './compile.ts';
import { type Env, type Value, isTrue, parseDefault, run } from './expr.ts';
import { startsOf } from './dialogue.ts';
import { cueText } from './rules.ts';

export type Step =
  | { k: 'line'; speaker: string; text: string; stage?: string; /** the node said */ id?: string }
  | { k: 'choices'; options: { id: string; menu: string; action?: boolean }[] }
  | { k: 'set'; code: string; changes: string[] }
  | { k: 'call'; text: string }
  | { k: 'end'; reason: string }
  | { k: 'error'; message: string };

export class Preview {
  vars = new Map<string, Value>();
  done = false;
  /** Where the flow goes next: the start, the outputs of the last line, or nothing while a menu waits. */
  private next: string[];
  private guard = 0;
  private g: FlowGraph;
  private speakerName: (id: string) => string;
  /** An action player character (its options are shown in italics). */
  private isAction: (id: string) => boolean;
  /** A player character of the story: only their lines are responses (a narration event's Narrator lines carry their
   *  heading as MenuText). Without it, any line with MenuText counts, as before the index was known. */
  private isPlayer: ((id: string) => boolean) | undefined;

  constructor(g: FlowGraph, defaults: { name: string; type: string; value: string }[],
              speakerName: (id: string) => string, overrides: Record<string, Value> = {}, isAction: (id: string) => boolean = () => false,
              isPlayer?: (id: string) => boolean) {
    this.g = g;
    this.speakerName = speakerName;
    this.isAction = isAction;
    this.isPlayer = isPlayer;
    for (const v of defaults) this.vars.set(v.name, parseDefault(v.type, v.value));
    for (const [k, v] of Object.entries(overrides)) this.vars.set(k, v);
    this.next = [g.start];
  }

  private n(id: string): FlowNode | undefined { return this.g.nodes[id]; }
  private isResponse(id: string) {
    const n = this.n(id);
    return !!n && n.type === 'FlowDialogueFragment' && !!n.MenuText && (!this.isPlayer || this.isPlayer(n.Speaker ?? ''));
  }

  private env(out: Step[], changes: string[]): Env {
    return {
      get: k => this.vars.get(k),
      set: (k, v) => { changes.push(`${k}: ${fmt(this.vars.get(k))} → ${fmt(v)}`); this.vars.set(k, v); },
      call: (fn, args) => { if (fn !== 'End') out.push({ k: 'call', text: cueText(fn, args) ?? `${fn}(${args.map(a => JSON.stringify(a)).join(', ')})` }); return fn === 'End' ? END : undefined; },
    };
  }

  /** Follows hubs and conditions to the nodes that are valid right now. */
  private resolve(ids: string[], depth = 0): string[] {
    const out: string[] = [];
    for (const id of ids) {
      const n = this.n(id);
      if (!n || depth > 64) continue;
      if (n.type === 'FlowHub') out.push(...this.resolve(pins(n), depth + 1));
      else if (n.type === 'FlowCondition') {
        let ok = false;
        try { ok = isTrue(n.Expression ?? '', this.env([], [])); } catch { /* an error counts as false */ }
        out.push(...this.resolve(n.OutputPins[ok ? 0 : 1]?.NextNodeIds ?? [], depth + 1));
      } else out.push(id);
    }
    return out;
  }

  /** Runs until the player has something to do: read a line, pick a response, or see the end. */
  advance(): Step[] {
    const out: Step[] = [];
    // Count nodes per run between player actions: a long session of menu loops is not an endless flow.
    this.guard = 0;
    while (!this.done) {
      if (++this.guard > 5000) return this.stop(out, { k: 'error', message: 'The flow runs in a loop.' });
      const live = this.resolve(this.next);
      if (live.length === 0) return this.stop(out, { k: 'end', reason: 'nothing follows here' });
      if (live.every(id => this.isResponse(id))) {
        this.next = [];
        out.push({ k: 'choices', options: live.map(id => ({ id, menu: this.n(id)!.MenuText!, action: this.isAction(this.n(id)!.Speaker ?? '') })) });
        return out;
      }
      // The game follows the first valid output; responses mixed with other nodes are not a menu.
      const id = live.find(i => !this.isResponse(i)) ?? live[0];
      if (this.enter(id, out)) return out;
    }
    return out;
  }

  /** Picks a response from the last menu, then runs on. */
  choose(id: string): Step[] {
    const out: Step[] = [];
    if (this.enter(id, out, true)) return out;
    return [...out, ...this.advance()];
  }

  /** Handles one node; true when the player should look at the result before going on. */
  private enter(id: string, out: Step[], picked = false): boolean {
    const n = this.n(id)!;
    this.next = pins(n);
    if (n.type === 'FlowDialogueFragment') {
      out.push({ k: 'line', speaker: this.speakerName(n.Speaker ?? ''), text: n.Text ?? '', stage: (n as any).StageDirections || undefined, id: n.Id });
      // A picked response is said and the story goes straight on; other lines wait for "continue",
      // except when a menu follows (the game shows the line together with the menu).
      if (picked) return false;
      const after = this.resolve(this.next);
      return !(after.length > 0 && after.every(i => this.isResponse(i)));
    }
    if (n.type === 'FlowInstruction') {
      const changes: string[] = [];
      let r: Value;
      try { r = run(n.Expression ?? '', this.env(out, changes)); }
      catch (e: any) { out.push({ k: 'error', message: `${n.Expression?.trim()}: ${e.message}` }); }
      if (changes.length) out.push({ k: 'set', code: n.Expression ?? '', changes });
      if (r! === END || /\bEnd\s*\(\s*\)/.test(n.Expression ?? '') || n.IsExitNode) { this.stop(out, { k: 'end', reason: 'End()' }); return true; }
      return false;
    }
    this.stop(out, { k: 'error', message: `This preview cannot run ${n.type} nodes.` });
    return true;
  }

  private stop(out: Step[], s: Step): Step[] { out.push(s); this.done = true; this.next = []; return out; }
}

const END = '\u0000end';
const pins = (n: FlowNode) => n.OutputPins.flatMap(p => p.NextNodeIds);
const fmt = (v: Value) => v === undefined ? 'nil' : String(v);

/**
 * Plays a game conversation (from the dialogue index, after a mod's edits) by the game's own rules (FlowRunner in
 * 4.0). A line by a player character is an option. Options are gathered after a line, after a picked option, and
 * wherever else the flow comes to a place that leads to some: through conditions, hubs, instructions, jumps and boxes
 * (from every start of a box), and listed in canvas order (top to bottom, then left to right). Instructions that follow
 * a line or a picked option straight on run before its menu is gathered; those crossed on the way to an option run when
 * it is picked. Otherwise the flow takes the first output it can enter (at a box, its first start it can enter). When a
 * node has no way on, or a line is marked as an exit, the flow leaves the box through the box's own output; leaving the
 * conversation's dialogue ends it.
 */
export class GamePreview {
  vars = new Map<string, Value>();
  done = false;
  private at: string | null = null;
  /** The node the flow came from, and its pin: an option reached that way shows with the others that follow it. */
  private from: { id: string; pin: number } | null = null;
  private menu = new Map<string, string[]>();   // option → instructions crossed on the way to it
  private guard = 0;
  private g: FlowGraph;
  private players: Set<string>;
  private speakerName: (id: string) => string;
  /** An action player character (its options are shown in italics). */
  private isAction: (id: string) => boolean;

  constructor(g: FlowGraph, defaults: { name: string; type: string; value: string }[],
              speakerName: (id: string) => string, overrides: Record<string, Value> = {}, isAction: (id: string) => boolean = () => false) {
    this.g = g;
    this.players = new Set(g.players ?? []);
    this.speakerName = speakerName;
    this.isAction = isAction;
    for (const v of defaults) this.vars.set(v.name, parseDefault(v.type, v.value));
    for (const [k, v] of Object.entries(overrides)) this.vars.set(k, v);
    this.at = this.start(g.start) ?? null;
  }

  private n(id: string): FlowNode | undefined { return this.g.nodes[id]; }
  private isOption(n: FlowNode) { return n.type === 'FlowDialogueFragment' && this.players.has(n.Speaker ?? ''); }
  private test(expr: string) { try { return isTrue(expr, this.env([], [])); } catch { return false; } }
  private env(out: Step[], changes: string[]): Env {
    return {
      get: k => this.vars.get(k),
      set: (k, v) => { changes.push(`${k}: ${fmt(this.vars.get(k))} → ${fmt(v)}`); this.vars.set(k, v); },
      call: (fn, args) => { if (fn !== 'End') out.push({ k: 'call', text: cueText(fn, args) ?? `${fn}(${args.map(a => JSON.stringify(a)).join(', ')})` }); return fn === 'End' ? END : undefined; },
    };
  }

  /** Where the flow goes on from a condition right now. */
  private taken(n: FlowNode): string[] { return n.OutputPins[this.test(n.Expression ?? '') ? 0 : 1]?.NextNodeIds ?? []; }
  /** Whether the flow can enter a node: a condition only when its way for the current values leads to a node it can. */
  private enterable(id: string, seen = new Set<string>()): boolean {
    const n = this.n(id);
    if (!n || n.type !== 'FlowCondition') return true;
    if (seen.has(id)) return false;
    seen.add(id);
    return this.taken(n).some(x => this.enterable(x, seen));
  }
  /** The first output the flow can enter. */
  private first(ids: string[]): string | undefined { return ids.find(id => this.enterable(id)); }
  /** Where a box (or the conversation) starts: its first start the flow can enter, else its first. */
  private start(container: string): string | undefined {
    const starts = startsOf(this.g, container);
    return this.first(starts) ?? starts[0];
  }
  /** Out of the box a node is in: on through the box's own output, or that of the box around it. */
  private leave(id: string): string | null {
    let p = this.n(id)?.Parent;
    for (let i = 0; i < 64 && p && p !== this.g.start; i++) {
      const box = this.n(p);
      if (!box) return null;
      const nx = this.first(pins(box));
      if (nx) return nx;
      p = box.Parent;
    }
    return null;
  }
  /** Where the flow goes after a node: its first enterable output, or out of its box (always, for a line marked as an exit). */
  private after(id: string): string | null {
    const n = this.n(id);
    if (!n) return null;
    if (n.type === 'FlowDialogueFragment' && n.IsExitNode) return this.leave(id);
    return this.first(pins(n)) ?? this.leave(id);
  }
  /** The options that follow, with the instructions crossed on the way to each. */
  private gather(ids: string[], crossed: string[] = [], seen = new Set<string>(), out = new Map<string, string[]>()): Map<string, string[]> {
    for (const id of ids) {
      if (seen.has(id)) continue;
      seen.add(id);
      const n = this.n(id);
      if (!n) continue;
      if (n.type === 'FlowDialogueFragment') {
        if (!this.isOption(n)) continue;
        if (label(n)) { if (!out.has(id)) out.set(id, crossed); } else this.gather(pins(n), crossed, seen, out);
      }
      else if (n.type === 'FlowCondition') this.gather(this.taken(n), crossed, seen, out);
      else if (n.type === 'FlowInstruction') this.gather(pins(n), [...crossed, id], seen, out);
      else if (n.type === 'FlowJump') { if (n.Target) this.gather([n.Target], crossed, seen, out); }
      else if (n.type === 'FlowHub' || n.type === 'FlowConnector') this.gather(pins(n), crossed, seen, out);
      else if (n.type === 'FlowFragment' || n.type === 'FlowDialogue') this.gather(startsOf(this.g, id), crossed, seen, out);
    }
    return out;
  }
  /** The lines, instructions and boxes the flow comes to right now, past the conditions, hubs, links and jumps. */
  private landings(ids: string[], seen = new Set<string>(), out = new Set<string>()): Set<string> {
    for (const id of ids) {
      const n = this.n(id);
      if (!n || seen.has(id)) continue;
      seen.add(id);
      if (n.type === 'FlowCondition') this.landings(this.taken(n), seen, out);
      else if (n.type === 'FlowJump') { if (n.Target) this.landings([n.Target], seen, out); }
      else if (n.type === 'FlowHub' || n.type === 'FlowConnector') this.landings(pins(n), seen, out);
      else out.add(id);
    }
    return out;
  }
  /** Shows a menu, when there is an option. */
  private ask(opts: Map<string, string[]>, out: Step[]): boolean {
    if (!opts.size) return false;
    this.menu = opts;
    this.at = null;
    const list = [...opts.keys()].map(i => this.n(i)!).sort((a, b) => a.Position.y - b.Position.y || a.Position.x - b.Position.x);
    out.push({ k: 'choices', options: list.map(o => ({ id: o.Id, menu: label(o), action: this.isAction(o.Speaker ?? '') })) });
    return true;
  }
  /** The menu after a line or a picked option. The instructions that follow it straight on run first (what they change
   *  counts for the options' rules); true when a menu shows or the conversation ends. */
  private askAfter(id: string, out: Step[]): boolean {
    let cur = this.n(id)!;
    if (cur.IsExitNode || !this.gather(pins(cur)).size) return false;
    for (const ran = new Set<string>(); ;) {
      const on = this.landings(pins(cur)), nx = on.size === 1 ? this.n([...on][0])! : undefined;
      if (nx?.type !== 'FlowInstruction' || ran.has(nx.Id)) break;
      ran.add(nx.Id);
      if (this.run(nx.Id, out)) return true;
      cur = nx;
    }
    if (this.ask(this.gather(pins(cur)), out)) return true;
    this.go(cur.Id);
    return false;
  }
  /** On to what follows a node. */
  private go(id: string) { this.at = this.after(id); this.from = { id, pin: 0 }; }

  advance(): Step[] {
    const out: Step[] = [];
    this.guard = 0;
    while (!this.done) {
      if (++this.guard > 5000) return this.stop(out, { k: 'error', message: 'The flow runs in a loop.' });
      if (this.at === null) return this.stop(out, { k: 'end', reason: 'the conversation ends' });
      const id = this.at, n = this.n(id);
      if (!n) return this.stop(out, { k: 'end', reason: 'it goes on in another part of the game' });
      if (this.step(id, n, out)) return out;
    }
    return out;
  }

  choose(id: string): Step[] {
    const out: Step[] = [];
    for (const ins of this.menu.get(id) ?? []) if (this.run(ins, out)) return out;
    this.menu.clear();
    this.say(id, out);
    this.go(id);
    if (this.askAfter(id, out)) return out;
    return [...out, ...this.advance()];
  }

  private say(id: string, out: Step[]) {
    const n = this.n(id)!;
    out.push({ k: 'line', speaker: this.speakerName(n.Speaker ?? ''), text: n.Text ?? '', stage: n.StageDirections || undefined, id: n.Id });
  }

  /** Runs an instruction; true when it ends the conversation. */
  private run(id: string, out: Step[]): boolean {
    const n = this.n(id)!;
    const changes: string[] = [];
    let r: Value;
    try { r = run(n.Expression ?? '', this.env(out, changes)); }
    catch (e: any) { out.push({ k: 'error', message: `${n.Expression?.trim()}: ${e.message}` }); }
    if (changes.length) out.push({ k: 'set', code: n.Expression ?? '', changes });
    if (r! === END) { this.stop(out, { k: 'end', reason: 'the conversation ends here' }); return true; }
    return false;
  }

  /** Handles one node; true when the player should look at the result before going on. */
  private step(id: string, n: FlowNode, out: Step[]): boolean {
    if (n.type === 'FlowDialogueFragment') {
      if (this.isOption(n) && label(n)) {
        // reached, not gathered: it shows as an option, with the others that follow where the flow came from
        const src = this.from && this.n(this.from.id);
        const opts = src ? this.gather(src.OutputPins[this.from!.pin]?.NextNodeIds ?? []) : new Map<string, string[]>();
        return this.ask(opts.has(id) ? opts : new Map([[id, []]]), out);
      }
      if (!(n.Text ?? '').trim()) { this.go(id); return false; }   // an empty line passes the flow on
      this.say(id, out);
      this.go(id);
      this.askAfter(id, out);
      return true;
    }
    if (n.type === 'FlowInstruction') {
      if (this.run(id, out)) return true;
      this.go(id);
      return false;
    }
    if (this.ask(this.gather([id]), out)) return true;
    switch (n.type) {
      case 'FlowCondition':
        this.at = this.first(this.taken(n)) ?? this.leave(id);
        this.from = { id, pin: this.test(n.Expression ?? '') ? 0 : 1 };
        return false;
      case 'FlowJump':
        this.at = n.Target ?? null;
        this.from = null;
        if (this.at && !this.n(this.at)) { this.stop(out, { k: 'end', reason: 'it jumps to another part of the game' }); return true; }
        return false;
      case 'FlowFragment': case 'FlowDialogue': {
        const s = this.start(id);
        if (s) { this.at = s; this.from = null; } else this.go(id);
        return false;
      }
      default:
        this.go(id);
        return false;
    }
  }

  private stop(out: Step[], s: Step): Step[] { out.push(s); this.done = true; this.at = null; return out; }
}

/** What an option's button says. */
const label = (n: FlowNode) => (n.MenuText ?? '').trim() ? n.MenuText! : (n.Text ?? '').trim() ? n.Text! : '';
