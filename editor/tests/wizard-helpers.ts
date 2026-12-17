// What the wizard tests share (tests/wizards*.test.ts): a project of a story, the mod's files as the game gets them,
// the check that a wizard's mod is the mod made by hand with the forms, and a page without a browser whose undo history
// notes a wizard's run as one action.
import { compile } from '../src/lib/compile.ts';
import { modFiles } from '../src/lib/exporter.ts';
import { newMod, newConversation, newLine, uniqueKey, type Block, type Mod } from '../src/lib/model.ts';
import { newItem, typeById } from '../src/lib/types/index.ts';
import { rxFiles } from '../src/lib/records.ts';
import { dxFiles } from '../src/lib/dialogue.ts';
import { defaultKind } from '../src/lib/kinds.ts';
import { History, Revive, type Ctx, type Host, type ListKey, type Part, type Edit } from '../src/lib/history.ts';
import { applyOp } from '../src/lib/tabsync.ts';
import { ix, dxRizia, rxRizia, RIZIA } from './wizard-fixture.ts';

dxFiles[RIZIA] = dxRizia;
rxFiles[RIZIA] = rxRizia;

let fails = 0, passes = 0;
export function ok(cond: unknown, what: string) { if (cond) passes++; else { fails++; console.error('FAIL ' + what); } }
/** Says how the file's tests went, and fails the run if one failed. */
export function done(name = "wizards") { console.log(`${name}: ${passes} passed, ${fails} failed`); if (fails) process.exit(1); }

export function project(pack: string): Mod {
  const m = newMod(pack); m.id = 'wizard-test'; m.name = 'Wizard test'; m.idSeed = 'B0B0';
  return m;
}
/** The mod's files as the game gets them, and its problems. */
export function built(m: Mod) {
  const out = compile(m, ix, dxFiles[m.pack] ?? null);
  const files = modFiles(m, out);
  return { errors: out.errors, warnings: out.warnings, files: JSON.stringify(Object.entries(files).map(([k, v]) => [k, typeof v === 'string' ? v : `${v.length} bytes`])) };
}
/** The block ids are the editor's own (random, never compiled): the hand-made mod takes the wizard's, in order. */
export function sameIds(a: Block[], b: Block[]) {
  a.forEach((x, i) => {
    const y = b[i]; if (!y) return;
    y.id = x.id;
    if (x.t === 'choice' && y.t === 'choice') x.options.forEach((o, j) => { if (y.options[j]) { y.options[j].id = o.id; sameIds(o.body, y.options[j].body); } });
  });
}
export function same(wiz: Mod, hand: Mod, what: string) {
  for (let i = 0; i < wiz.conversations.length; i++) if (hand.conversations[i]) sameIds(wiz.conversations[i].body, hand.conversations[i].body);
  for (let i = 0; i < wiz.items.length; i++) if (hand.items[i]) hand.items[i].id = wiz.items[i].id;
  const a = built(wiz), b = built(hand);
  ok(a.errors.length === 0, `${what}: the wizard’s mod compiles without errors: ${a.errors.join(' / ')}`);
  ok(a.files === b.files, `${what}: the wizard’s mod is the mod made by hand`);
  if (a.files !== b.files) { console.error('  wizard: ' + a.files.slice(0, 1500)); console.error('  hand:   ' + b.files.slice(0, 1500)); }
  ok(JSON.stringify(wiz) === JSON.stringify(hand), `${what}: and the project holds the same`);
  if (JSON.stringify(wiz) !== JSON.stringify(hand)) { console.error('  wizard: ' + JSON.stringify(wiz).slice(0, 2500)); console.error('  hand:   ' + JSON.stringify(hand).slice(0, 2500)); }
  return a;
}
/** A line as the line table makes one. */
export const said = (speaker: string, text: string): Block => Object.assign(newLine(speaker), { text });
/** An item as "+ New …" makes it and the form fills it in. */
export function byHand(m: Mod, type: string, title: string, fields: Record<string, any>) {
  const it = newItem(m, typeById(type)!, title);
  Object.assign(it, fields);
  m.items.push(it);
  return it;
}
/** A conversation as "New conversation" makes it once its title is typed (the internal name follows the title). */
export function convByHand(m: Mod, title: string) {
  const c = newConversation(uniqueKey(m, title, 'Conversation'), defaultKind(m.pack));
  c.title = title;
  m.conversations.push(c);
  return c;
}

// ---- A whole wizard run is one undo step ----
/** The page's side without a browser (as tests/history.test.ts): what changed is noted part by part, in one action. */
export class Page implements Host {
  tick = 0; last = new Map<object | string, string>(); h: History; mod: Mod;
  constructor(h: History, mod: Mod) { this.h = h; this.mod = mod; h.reset(); this.flush(null); }
  flush(ctx: Ctx | null) {
    const m = this.mod as any, snap = (x: unknown) => JSON.parse(JSON.stringify(x));
    const top: Record<string, unknown> = {};
    for (const k of Object.keys(m)) if (k !== 'conversations' && k !== 'items') top[k] = ['variables', 'images'].includes(k) ? undefined : snap(m[k]);
    const parts: [Part, unknown][] = [['top', top], ['variables', snap(m.variables)], ['images', snap(m.images)]];
    for (const key of ['conversations', 'items'] as ListKey[]) for (const el of m[key]) parts.push([el, snap(el)]);
    for (const [p, v] of parts) { const j = JSON.stringify(v); if (this.last.get(p) === j) continue; this.last.set(p, j); if (!ctx) this.h.seen(p, v); else this.h.note(p, v, ctx); }
    for (const key of ['conversations', 'items'] as ListKey[]) {
      const els = [...m[key]], j = els.map(e => this.id(e)).join(',');
      if (this.last.get('list:' + key) === j) continue;
      this.last.set('list:' + key, j);
      if (!ctx) this.h.seenList(key, els); else this.h.noteList(key, els, ctx);
    }
  }
  ids = new WeakMap<object, number>(); n = 0;
  id(o: object) { let i = this.ids.get(o); if (i === undefined) this.ids.set(o, i = ++this.n); return i; }
  /** One wizard run: all its changes noted in one action (lib/history.svelte.ts histOneStep). */
  run(f: () => void) { this.h.commit(); this.tick++; f(); this.flush({ tick: this.tick, field: null }); this.h.commit(); }
  undo() { this.h.quiet++; try { this.h.undoStep(this); this.flush({ tick: ++this.tick, field: null }); } finally { this.h.quiet--; } }
  redo() { this.h.quiet++; try { this.h.redoStep(this); this.flush({ tick: ++this.tick, field: null }); } finally { this.h.quiet--; } }
  edit(part: Part, edits: Edit[]) {
    const m = this.mod as any;
    for (const e of edits) { const op = structuredClone(e); if (typeof part === 'object') applyOp(part, op); else if (part === 'top') applyOp(m, op); else applyOp(m, { ...op, path: [part, ...op.path] }); }
  }
  list(key: ListKey) { return (this.mod as any)[key] as object[]; }
  setList(key: ListKey, els: (object | Revive)[]) { const out = els.map(e => (e instanceof Revive ? e.value as object : e)); (this.mod as any)[key].splice(0, Infinity, ...out); return out; }
}
export function oneStep(name: string, mod: Mod, f: (m: Mod) => void) {
  const page = new Page(new History(), mod);
  const before = JSON.stringify(mod);
  page.run(() => f(page.mod));
  const after = JSON.stringify(page.mod);
  ok(after !== before, `${name}: the wizard changed the project`);
  ok(page.h.undo.length === 1, `${name}: its run is one undo step (${page.h.undo.length})`);
  page.undo();
  ok(JSON.stringify(page.mod) === before, `${name}: one undo takes all of it back`);
  page.redo();
  ok(JSON.stringify(page.mod) === after, `${name}: one redo makes it all again`);
}
