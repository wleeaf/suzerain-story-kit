// node --experimental-strip-types tests/history.test.ts — undo and redo of the whole project (lib/history.ts): typing
// grouped into steps, a rename taken back with its references, a deleted conversation brought back as it was, the
// browser's own undo in a field, a project opened over another, and the cap on the memory the history holds.
import { newMod, newConversation, newChoice, type Mod } from '../src/lib/model.ts';
import { newItem, typeById } from '../src/lib/types/index.ts';
import { renameElement, madeNames } from '../src/lib/refs.ts';
import { History, Revive, type Ctx, type Host, type ListKey, type Part, type Edit } from '../src/lib/history.ts';
import { applyOp } from '../src/lib/tabsync.ts';

let fails = 0, passes = 0;
function ok(cond: unknown, what: string) { if (cond) passes++; else { fails++; console.error('FAIL ' + what); } }

const LISTS: ListKey[] = ['conversations', 'items'];
const WHOLE = ['variables', 'images'] as const;
const json = (x: unknown) => JSON.stringify(x);
const snap = <T>(x: T): T => JSON.parse(JSON.stringify(x));

/**
 * The page's side, without a browser: notes what changed in the project since last time (as the sync's effects do,
 * each part on its own), and applies a step's edits to the project (as lib/history.svelte.ts does).
 */
class Page implements Host {
  clock = 0;
  tick = 0;
  last = new Map<object | string, string>();
  h: History; mod: Mod;
  constructor(h: History, mod: Mod) { this.h = h; this.mod = mod; this.h.reset(); this.flush(null); }
  /** The parts that changed, noted (`quiet`: not the writer's own). */
  flush(ctx: Ctx | null) {
    const m = this.mod as any;
    const top: Record<string, unknown> = {};
    for (const k of Object.keys(m)) if (!(LISTS as string[]).includes(k)) top[k] = (WHOLE as readonly string[]).includes(k) ? undefined : snap(m[k]);
    const parts: [Part, unknown][] = [['top', top], ...WHOLE.map(k => [k, snap(m[k])] as [Part, unknown])];
    for (const key of LISTS) for (const el of m[key]) parts.push([el, snap(el)]);
    for (const [p, v] of parts) {
      const j = json(v);
      if (this.last.get(p) === j) continue;
      this.last.set(p, j);
      if (!ctx) this.h.seen(p, v); else this.h.note(p, v, ctx);
    }
    for (const key of LISTS) {
      const sig = 'list:' + key, els = [...m[key]], j = els.map(e => this.id(e)).join(',');
      if (this.last.get(sig) === j) continue;
      this.last.set(sig, j);
      if (!ctx) this.h.seenList(key, els); else this.h.noteList(key, els, ctx);
    }
  }
  ids = new WeakMap<object, number>(); n = 0;
  id(o: object) { let i = this.ids.get(o); if (i === undefined) this.ids.set(o, i = ++this.n); return i; }
  /** A change by the writer: `f` changes the project, then it is noted (typing in `field`, at `ms`). */
  act(f: () => void, o: { field?: string | null; at?: number; native?: 'undo' | 'redo'; join?: boolean; sameTick?: boolean } = {}) {
    if (o.at !== undefined) this.clock = o.at;
    if (!o.sameTick) this.tick++;
    f();
    this.flush({ tick: this.tick, field: o.field ?? null, native: o.native ?? null, join: o.join });
  }
  undo() { this.h.quiet++; try { const s = this.h.undoStep(this); this.flush({ tick: ++this.tick, field: null }); return s; } finally { this.h.quiet--; } }
  redo() { this.h.quiet++; try { const s = this.h.redoStep(this); this.flush({ tick: ++this.tick, field: null }); return s; } finally { this.h.quiet--; } }
  // Host
  edit(part: Part, edits: Edit[]) {
    const m = this.mod as any;
    for (const e of edits) {
      const op = structuredClone(e);
      if (typeof part === 'object') applyOp(part, op);
      else if (part === 'top') applyOp(m, op);
      else applyOp(m, { ...op, path: [part, ...op.path] });
    }
  }
  list(key: ListKey) { return (this.mod as any)[key] as object[]; }
  setList(key: ListKey, els: (object | Revive)[]) {
    const out = els.map(e => (e instanceof Revive ? e.value as object : e));
    (this.mod as any)[key].splice(0, Infinity, ...out);
    return out;
  }
  swap(other: unknown) { const was = snap(this.mod); this.mod = other as Mod; this.h.reset(); this.last.clear(); this.flush(null); return was; }
}

function project() {
  const mod: Mod = newMod('StoryPack_Main');
  mod.id = 'hist-test'; mod.name = 'History test';
  const news = newItem(mod, typeById('news')!, 'Vice President meets President');
  mod.items.push(news);
  mod.variables.push({ name: 'HistTest.MetHugo', type: 'Boolean', value: 'False', description: '' });
  const c = newConversation('HistTest_Visit');
  c.title = 'The Visitor';
  const ch = newChoice() as any;
  ch.options[0].effects = `EnableNews("${news.key}");\nHistTest.MetHugo = true;`;
  ch.options[0].cond = `${madeNames(mod, news)[0]} == false`;
  c.body.push(ch);
  (c.body[0] as any).text = 'Hugo comes in.';
  mod.conversations.push(c);
  const later = newConversation('HistTest_Later');
  later.title = 'Later';
  later.order = { after: [c.key], before: [], blocksWar: false };
  mod.conversations.push(later);
  return { mod, news, c, ch, later };
}

// --- grouping ---
{
  let now = 0;
  const h = new History({ now: () => now });
  const { mod, c } = project();
  const pg = new Page(h, mod);
  ok(!h.canUndo && !h.canRedo, 'a project just given has nothing to undo');
  // "The Visitor" + " extra", typed a key at a time, 150 ms apart: one step
  for (const ch of ' extra') { now += 150; pg.act(() => { c.title += ch; }, { field: 'title' }); }
  h.commit();
  ok(h.undo.length === 1, 'a burst of typing in one field is one step: ' + h.undo.length);
  // a pause, then more typing in the same field: another step
  now += 2000; pg.act(() => { c.title += '!'; }, { field: 'title' });
  now += 100; pg.act(() => { c.title += '!'; }, { field: 'title' });
  // another field right after: another step
  now += 100; pg.act(() => { c.subtitle = 'Palas Rezna'; }, { field: 'subtitle' });
  h.commit();
  ok(h.undo.length === 3, 'a pause or another field starts a new step: ' + h.undo.length);
  pg.undo();
  ok(c.subtitle === '' && c.title === 'The Visitor extra!!', 'undo takes back the other field’s typing: ' + c.title);
  pg.undo();
  ok(c.title === 'The Visitor extra', 'then the typing after the pause, whole (not one letter): ' + c.title);
  pg.undo();
  ok(c.title === 'The Visitor', 'then the first burst: ' + c.title);
  ok(!h.canUndo && h.canRedo, 'nothing left to undo, three steps to redo');
  pg.redo(); pg.redo();
  ok(c.title === 'The Visitor extra!!' && c.subtitle === '', 'redo makes them again, in order: ' + c.title);
  // a new change drops what was left to redo
  now += 2000; pg.act(() => { c.subtitle = 'x'; }, { field: 'subtitle' });
  ok(!h.canRedo, 'a new change drops the steps left to redo');
  // one action changing several parts at once (same tick): one step
  now += 2000;
  pg.act(() => { c.subtitle = 'y'; mod.name = 'Renamed mod'; mod.variables[0].description = 'met'; });
  h.commit();
  const top = h.undo.at(-1)!;
  ok(top.content.length === 3, 'what one action changes in several parts is one step: ' + top.content.length);
  pg.undo();
  ok(c.subtitle === 'x' && mod.name === 'History test' && mod.variables[0].description === '', 'and is taken back together');
}

// --- a rename with its references, as one step ---
{
  const h = new History();
  const { mod, news, ch } = project();
  const pg = new Page(h, mod);
  const before = json(mod);
  pg.act(() => { news.title = 'A new headline'; }, { field: 'newstitle' });
  // leaving the field (its change event) renames the article and rewrites what names it: the same step as the typing
  pg.act(() => { renameElement(mod, news, 'HistTest_ANewHeadline'); }, { field: 'newstitle', join: true });
  h.commit();
  ok(h.undo.length === 1, 'the title typed and the rename on leaving the field are one step: ' + h.undo.length);
  ok(ch.options[0].effects.includes('HistTest_ANewHeadline'), 'the rename rewrote the reference');
  ok(!h.typingOnTop('newstitle'), 'a step with a rename is more than typing: the browser’s own undo in the field can’t take it back');
  pg.undo();
  ok(json(mod) === before, 'undo takes back the title, the key and every reference to it');
  pg.redo();
  ok(news.key === 'HistTest_ANewHeadline' && news.title === 'A new headline' && ch.options[0].effects.includes('EnableNews("HistTest_ANewHeadline")'), 'redo renames again, references too');
  // after a pause: the rename still joins the typing (it is the same field, left)
  const h2 = new History({ now: () => t });
  let t = 0;
  const p2 = project();
  const pg2 = new Page(h2, p2.mod);
  pg2.act(() => { p2.news.title = 'Other'; }, { field: 'newstitle' });
  t = 5000; h2.commit();
  pg2.act(() => { renameElement(p2.mod, p2.news, 'HistTest_Other'); }, { field: 'newstitle', join: true });
  h2.commit();
  ok(h2.undo.length === 1, 'a rename after a pause in the typing joins that typing: ' + h2.undo.length);
  pg2.undo();
  ok(p2.news.title === 'Vice President meets President' && p2.news.key !== 'HistTest_Other', 'and undo takes back both');
}

// --- delete and undo: the conversation comes back exactly, in its place ---
{
  let now = 0;
  const h = new History({ now: () => now });
  const { mod, c } = project();
  const pg = new Page(h, mod);
  now += 10; pg.act(() => { (c.body[0] as any).text = 'Hugo comes in, wet.'; }, { field: 'line1' });
  now += 3000; h.commit();
  const was = json(c);
  pg.act(() => { mod.conversations.splice(0, 1); });
  ok(mod.conversations.length === 1, 'deleted');
  pg.undo();
  ok(mod.conversations.length === 2 && json(mod.conversations[0]) === was, 'undo brings the conversation back exactly, in its place');
  const copy = mod.conversations[0];
  ok(copy !== c, 'as a copy (a new part for the sync between tabs)');
  pg.undo();
  ok((copy.body[0] as any).text === 'Hugo comes in.', 'an earlier step that changed it applies to the copy: ' + (copy.body[0] as any).text);
  pg.redo(); pg.redo();
  ok(mod.conversations.length === 1 && mod.conversations[0].key === 'HistTest_Later', 'redo deletes it again');
  pg.undo();
  ok(mod.conversations.length === 2 && (mod.conversations[0].body[0] as any).text === 'Hugo comes in, wet.', 'and undo brings it back again, with its text');
  // adding, then undo and redo
  now += 3000;
  const n = newConversation('HistTest_New'); n.title = 'New one';
  pg.act(() => { mod.conversations.push(n); });
  now += 100; pg.act(() => { mod.conversations[2].title = 'New one, named'; }, { field: 'title' });
  now += 3000; h.commit();
  pg.undo(); pg.undo();
  ok(mod.conversations.length === 2, 'undo takes back an added conversation');
  pg.redo(); pg.redo();
  ok(mod.conversations.length === 3 && mod.conversations[2].title === 'New one, named', 'redo adds it back and redoes the typing in it');
  // a part another tab added since stays when a step is taken back
  now += 3000;
  pg.act(() => { mod.conversations.splice(1, 1); });
  h.quiet++; const other = newConversation('HistTest_Other'); mod.conversations.push(other); pg.flush({ tick: ++pg.tick, field: null }); h.quiet--;
  pg.undo();
  ok(mod.conversations.map(x => x.key).join() === 'HistTest_Visit,HistTest_Later,HistTest_New,HistTest_Other', 'undo of a delete keeps a conversation another tab added: ' + mod.conversations.map(x => x.key).join());
}

// --- another tab's edit of another field of the same part stays ---
{
  let now = 0;
  const h = new History({ now: () => now });
  const { mod, c } = project();
  const pg = new Page(h, mod);
  pg.act(() => { c.title = 'Mine'; }, { field: 'title' });
  now += 3000; h.commit();
  h.quiet++; c.subtitle = 'Theirs'; pg.flush({ tick: ++pg.tick, field: null }); h.quiet--;
  pg.undo();
  ok(c.title === 'The Visitor' && c.subtitle === 'Theirs', 'undo takes back only this tab’s field, not the other tab’s edit');
  ok(!h.canUndo, 'another tab’s edits are not steps of this one');
}

// --- the browser's own undo in a field ---
{
  let now = 0;
  const h = new History({ now: () => now });
  const { mod, c } = project();
  const pg = new Page(h, mod);
  pg.act(() => { mod.name = 'Mine'; }, { field: 'name' });
  now += 3000;
  for (const s of ['The Visitor e', 'The Visitor ex', 'The Visitor ext']) { now += 100; pg.act(() => { c.title = s; }, { field: 'title' }); }
  now += 3000;
  for (const s of ['The Visitor extr', 'The Visitor extra']) { now += 100; pg.act(() => { c.title = s; }, { field: 'title' }); }
  ok(h.typingOnTop('title') && !h.typingOnTop('name'), 'the field typed in last is on top');
  // the browser takes back all the typing in the field at once (its own grouping differs)
  now += 100; pg.act(() => { c.title = 'The Visitor'; }, { field: 'title', native: 'undo' });
  ok(h.undo.length === 1 && h.redo.length === 2, 'the field’s own undo back to where the typing started takes back those steps, kept for redo: ' + h.undo.length + '/' + h.redo.length);
  pg.undo();
  ok(mod.name === 'History test' && c.title === 'The Visitor', 'the next undo takes back what came before, not the field’s undo');
  pg.redo();
  // the browser's redo in the field brings the typing back: the steps are redone, not new
  pg.act(() => { c.title = 'The Visitor extra'; }, { field: 'title', native: 'redo' });
  ok(h.undo.length === 3 && h.redo.length === 0 && c.title === 'The Visitor extra', 'the field’s own redo redoes those steps: ' + h.undo.length + '/' + h.redo.length);
  // the browser's undo to somewhere inside a step: the steps become one, open again
  now += 100; pg.act(() => { c.title = 'The Visitor e'; }, { field: 'title', native: 'undo' });
  h.commit();
  ok(h.undo.length === 2, 'an undo inside the typing merges it into one step: ' + h.undo.length);
  pg.undo();
  ok(c.title === 'The Visitor' && mod.name === 'Mine', 'which undo then takes back to where it started: ' + c.title);
}

// --- the browser's own undo and redo, its groups not the history's (typing, Enter, more typing: one burst) ---
{
  let now = 0;
  const h = new History({ now: () => now });
  const { mod, c } = project();
  const pg = new Page(h, mod);
  pg.act(() => { mod.name = 'Mine'; }, { field: 'name' });
  now += 3000;
  for (const s of ['T', 'Th', 'The', 'The\n', 'The\nd', 'The\nde', 'The\ndef']) { now += 30; pg.act(() => { c.title = s; }, { field: 'title' }); }
  // the browser takes back only "ef" (inside the one step the history has)
  now += 100; pg.act(() => { c.title = 'The\nd'; }, { field: 'title', native: 'undo' });
  ok(h.redoTyping('title') && h.redo.length === 1, 'what the browser took back is there to redo: ' + h.redo.length);
  ok(!h.redoTyping('name'), '...in that field only');
  // its own redo brings it back: redone, not new typing (nothing is lost for redo, the undo stack is right)
  now += 100; pg.act(() => { c.title = 'The\ndef'; }, { field: 'title', native: 'redo' });
  ok(c.title === 'The\ndef' && h.redo.length === 0, 'the browser’s redo brings it back: ' + JSON.stringify(c.title) + ' ' + h.redo.length);
  pg.undo();
  ok(c.title === 'The\nd', 'undo then takes back the redone part: ' + JSON.stringify(c.title));
  pg.undo();
  ok(c.title === 'The Visitor' && mod.name === 'Mine', 'and then the rest of the typing: ' + JSON.stringify(c.title));
  pg.undo();
  ok(mod.name === 'History test', 'and then what came before');
  pg.redo(); pg.redo(); pg.redo();
  ok(c.title === 'The\ndef' && mod.name === 'Mine', 'the history’s own redo brings it all back: ' + JSON.stringify(c.title));
  // the browser's redo in parts: the first part is done, the rest stays to redo
  now += 100; pg.act(() => { c.title = 'The'; }, { field: 'title', native: 'undo' });
  ok(h.redoTyping('title'), 'undone to "The"');
  now += 100; pg.act(() => { c.title = 'The\nd'; }, { field: 'title', native: 'redo' });
  ok(h.redoTyping('title') && c.title === 'The\nd', 'a redo of part of it leaves the rest to redo');
  now += 100; pg.act(() => { c.title = 'The\ndef'; }, { field: 'title', native: 'redo' });
  ok(!h.canRedo && c.title === 'The\ndef', 'and the next brings the rest');
  // new typing after the browser's undo: nothing to redo any more (as in any editor)
  now += 100; pg.act(() => { c.title = 'The\nde'; }, { field: 'title', native: 'undo' });
  now += 30; pg.act(() => { c.title = 'The\ndeX'; }, { field: 'title' });
  ok(!h.canRedo && !h.redoTyping('title'), 'typing after an undo clears what was to redo');
}

// --- a project opened in place of another ---
{
  const h = new History();
  const { mod, c } = project();
  const pg = new Page(h, mod);
  pg.act(() => { c.title = 'Edited'; }, { field: 'title' });
  h.commit();
  const was = json(pg.mod);
  const opened = newMod('StoryPack_Rizia'); opened.name = 'Opened';
  h.opened(snap(pg.mod));
  pg.mod = opened; h.reset(); pg.last.clear(); pg.flush(null);
  ok(h.canUndo && h.undo.length === 1, 'opening a project is one step');
  pg.undo();
  ok(json(pg.mod) === was, 'undo puts back the project it replaced');
  ok(!h.canUndo && h.canRedo, 'the steps before it are gone; the opening can be redone');
  pg.redo();
  ok(pg.mod.name === 'Opened', 'redo opens it again');
  // a new mod started: nothing to undo
  h.reset();
  ok(!h.canUndo && !h.canRedo, 'a new project clears the history');
}

// --- the cap on memory ---
{
  let now = 0;
  const h = new History({ now: () => now, maxBytes: 200_000 });
  const { mod, c } = project();
  const pg = new Page(h, mod);
  const big = 'x'.repeat(20_000);
  for (let i = 0; i < 40; i++) { now += 2000; pg.act(() => { c.subtitle = big + i; }, { field: 'subtitle' }); }
  h.commit();
  const total = h.undo.reduce((n, s) => n + s.size, 0);
  ok(total <= 200_000 && h.undo.length < 40 && h.undo.length > 1, `the oldest steps go once the history holds more than its cap: ${h.undo.length} steps, ${total} bytes`);
  pg.undo();
  ok(c.subtitle === big + 38, 'the newest steps stay');
  const h2 = new History({ now: () => now, maxSteps: 25 });
  const p2 = project();
  const pg2 = new Page(h2, p2.mod);
  for (let i = 0; i < 60; i++) { now += 2000; pg2.act(() => { p2.c.subtitle = 's' + i; }, { field: 'subtitle' }); }
  h2.commit();
  ok(h2.undo.length === 25, 'at most maxSteps steps: ' + h2.undo.length);
  // a typing step holds the edit, not the conversation: a big conversation costs little per step
  const h3 = new History({ now: () => now });
  const p3 = project();
  for (let i = 0; i < 2000; i++) p3.c.body.push({ ...(structuredClone(p3.c.body[0]) as any), id: 'l' + i, text: 'A line of some length, number ' + i });
  const pg3 = new Page(h3, p3.mod);
  now += 2000; pg3.act(() => { (p3.c.body[5] as any).text += '!'; }, { field: 'l' });
  h3.commit();
  ok(h3.undo[0].size < 2000, 'a step of typing in a big conversation is small: ' + h3.undo[0].size);
}

console.log(`history: ${passes} passed, ${fails} failed`);
if (fails) process.exit(1);
