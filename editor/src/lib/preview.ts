// Plays a compiled conversation in the browser, following the game's flow rules:
// a dialogue fragment is a line (or a response when it has MenuText); a condition takes pin 0 when true and pin 1
// otherwise; an instruction runs and goes on; a hub passes through; when everything reachable next is a response,
// the player gets a menu. Variables start at their defaults and can be changed before a run.
import type { FlowGraph, FlowNode } from './compile.ts';
import { type Env, type Value, isTrue, parseDefault, run } from './expr.ts';

export type Step =
  | { k: 'line'; speaker: string; text: string; stage?: string }
  | { k: 'choices'; options: { id: string; menu: string }[] }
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

  constructor(g: FlowGraph, defaults: { name: string; type: string; value: string }[],
              speakerName: (id: string) => string, overrides: Record<string, Value> = {}) {
    this.g = g;
    this.speakerName = speakerName;
    for (const v of defaults) this.vars.set(v.name, parseDefault(v.type, v.value));
    for (const [k, v] of Object.entries(overrides)) this.vars.set(k, v);
    this.next = [g.start];
  }

  private n(id: string): FlowNode | undefined { return this.g.nodes[id]; }
  private isResponse(id: string) { const n = this.n(id); return !!n && n.type === 'FlowDialogueFragment' && !!n.MenuText; }

  private env(out: Step[], changes: string[]): Env {
    return {
      get: k => this.vars.get(k),
      set: (k, v) => { changes.push(`${k}: ${fmt(this.vars.get(k))} → ${fmt(v)}`); this.vars.set(k, v); },
      call: (fn, args) => { if (fn !== 'End') out.push({ k: 'call', text: `${fn}(${args.map(a => JSON.stringify(a)).join(', ')})` }); return fn === 'End' ? END : undefined; },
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
        out.push({ k: 'choices', options: live.map(id => ({ id, menu: this.n(id)!.MenuText! })) });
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
      out.push({ k: 'line', speaker: this.speakerName(n.Speaker ?? ''), text: n.Text ?? '', stage: (n as any).StageDirections || undefined });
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
