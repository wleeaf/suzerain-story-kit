// node --experimental-strip-types tests/tabsync.test.ts — the sync between tabs (src/lib/tabsync.ts), two or three
// tabs simulated as the worker and the page do it: each page's state, its worker's copy, the edits between them.
import { TabSync, diff, setAt, getAt, listAfter, mergeOrder, equal, type Op } from '../src/lib/tabsync.ts';

let fails = 0, passes = 0;
function ok(cond: unknown, what: string) { if (cond) passes++; else { fails++; console.error('FAIL ' + what); } }
const clone = <T>(x: T): T => structuredClone(x);

/** A tab: its page's parts (by root), its worker's copy of them, and its sync state. */
class Tab {
  sync: TabSync;
  page: Record<string, any>;
  copy: Record<string, any>;
  out: Op[] = [];
  constructor(id: string, start: Record<string, any>) { this.sync = new TabSync(id); this.page = clone(start); this.copy = clone(start); }
  /** The page sends its changed parts to the worker (outside a batch: this tab's own edits). */
  flush() {
    for (const root of Object.keys(this.page)) {
      const d = this.copy[root] === undefined ? [{ path: [], v: this.page[root] }] : diff(this.copy[root], this.page[root]);
      if (d.length) this.out.push(...this.sync.local(d.map(e => ({ ...e, root }))));
    }
    this.copy = clone(this.page);
  }
  /** Takes another tab's edits into the worker: the batch for the page (not applied yet). */
  take(ops: Op[]) { return this.sync.remote(clone(ops)); }
  /** The page applies a batch, sends the parts back as its echo; the worker answers with fixes, applied the same way. */
  apply(batch: { n: number; ops: Op[] }) {
    for (const op of batch.ops) {
      if (this.page[op.root] === undefined) { if (!op.path.length) this.page[op.root] = clone(op.v); continue; }
      if (!op.path.length) this.page[op.root] = clone(op.v); else setAt(this.page[op.root], op.path, clone(op.v), !!op.del);
    }
    this.sync.echoing = batch.n;
    const fixes: Op[] = [];
    for (const root of Object.keys(this.page)) {
      const old = this.copy[root];
      const d = old === undefined ? [{ path: [], v: this.page[root] }] : diff(old, this.page[root]);
      if (!d.length) continue;
      const r = this.sync.echo(root, old, d);
      this.out.push(...r.local); fixes.push(...r.fix);
    }
    this.copy = clone(this.page);
    this.sync.done(batch.n);
    if (fixes.length) this.apply(this.sync.fixBatch(fixes));
  }
  receive(ops: Op[]) { this.apply(this.take(ops)); }
  send(): Op[] { const o = this.out; this.out = []; return o; }
}
/** Delivers every tab's outgoing edits to the others until nothing moves. */
function settle(tabs: Tab[]) {
  for (let round = 0; round < 20; round++) {
    let moved = false;
    for (const t of tabs) t.flush();
    const msgs = tabs.map(t => t.send());
    tabs.forEach((t, i) => { for (let j = 0; j < tabs.length; j++) if (j !== i && msgs[j].length) { t.receive(msgs[j]); moved = true; } });
    if (!moved) return;
  }
  throw new Error('no settle');
}

const conv = () => ({ title: 'Visit', body: [{ t: 'line', id: 'a', speaker: 'Hugo', text: 'One' }, { t: 'line', id: 'b', speaker: 'Hugo', text: 'Two' }, { t: 'end', id: 'e' }] });
const start = { 'c:x': conv(), 't:name': 'My mod' };

// diff and setAt: keyed arrays are followed by id
{
  const a = conv(), b = clone(a);
  b.body[1].text = 'Deux';
  const d = diff(a, b);
  ok(d.length === 1 && equal(d[0].path, ['body', '@id:b', 'text']) && d[0].v === 'Deux', 'diff follows lines by id');
  const c = clone(a);
  c.body.unshift({ t: 'line', id: 'z', speaker: 'Hugo', text: 'Zero' });
  setAt(c, d[0].path, d[0].v);
  ok(c.body[2].text === 'Deux' && getAt(c, ['body', '@id:b', 'text']) === 'Deux', 'an edit lands on its line after another moved it');
  const e = clone(a); delete (e as any).title;
  const de = diff(a, e);
  ok(de.length === 1 && de[0].del && equal(de[0].path, ['title']), 'a removed field');
  ok(diff([1, 2], [1, 3]).length === 1 && equal(diff([1, 2], [1, 3])[0].path, [1]), 'arrays without ids, same length: by place');
  ok(equal(diff([1, 2], [1, 2, 3])[0], { path: [], v: [1, 2, 3] }), 'arrays of another length: whole');
}

// mergeOrder, listAfter
{
  ok(equal(mergeOrder(['a', 'b', 'c'], ['a', 'x', 'b']), ['a', 'x', 'b', 'c']), 'mergeOrder puts a new one after its neighbour');
  ok(equal(mergeOrder(['a'], ['y', 'a']), ['y', 'a']), 'mergeOrder: first when nothing is before it');
  ok(equal(listAfter(['a', 'b', 'L'], ['b', 'a', 'R'], new Set(), true), ['b', 'L', 'a', 'R']), 'listAfter: the later order, both additions kept');
  ok(equal(listAfter(['a', 'b', 'L'], ['b', 'a', 'R'], new Set(), false), ['a', 'R', 'b', 'L']), 'listAfter: own order kept, the other addition comes in');
  ok(equal(listAfter(['a', 'b', 'c'], ['a', 'c'], new Set(['b']), true), ['a', 'c']), 'listAfter: removed goes');
}

// two tabs, different fields of one conversation at the same moment: both kept, everywhere
{
  const A = new Tab('A', start), B = new Tab('B', start);
  A.page['c:x'].body[0].text = 'One (A)';
  B.page['c:x'].body[1].text = 'Two (B)';
  B.page['t:name'] = 'Renamed in B';
  settle([A, B]);
  ok(equal(A.page, B.page), 'different fields: the tabs agree');
  ok(A.page['c:x'].body[0].text === 'One (A)' && A.page['c:x'].body[1].text === 'Two (B)' && A.page['t:name'] === 'Renamed in B', 'different fields: both edits kept');
  ok(equal(A.copy, A.page) && equal(B.copy, B.page), 'the workers\' copies are the pages');
  ok(!A.send().length && !B.send().length, 'an echo isn\'t sent on again');
}

// the same field at the same moment: the later edit wins, in both
{
  const A = new Tab('A', start), B = new Tab('B', start);
  A.page['c:x'].title = 'Title A';
  B.page['c:x'].title = 'Title B';
  settle([A, B]);
  ok(equal(A.page, B.page) && A.page['c:x'].title === 'Title B', 'same field: one value everywhere (B, the later stamp at a tie)');
  // then A again, later: A wins
  A.page['c:x'].title = 'Title A2';
  settle([A, B]);
  ok(B.page['c:x'].title === 'Title A2', 'a later edit wins');
}

// crossing: the worker forwards B's edit while A's own edit of that field is on its way; A's page applies B's over it
{
  const A = new Tab('A', start), B = new Tab('B', start);
  B.page['c:x'].body[0].text = 'B wrote';
  B.flush();
  const fromB = B.send();
  A.page['c:x'].body[0].text = 'A wrote';
  const batch = A.take(fromB);  // A's worker takes B's edit (A's not there yet)…
  A.flush();                    // …then A's edit reaches it: later, so it wins and goes to B
  A.apply(batch);               // A's page applies B's edit over its own: the worker puts A's back
  ok(A.page['c:x'].body[0].text === 'A wrote', 'crossing: A keeps its later edit');
  settle([A, B]);
  ok(equal(A.page, B.page) && B.page['c:x'].body[0].text === 'A wrote', 'crossing: both agree on the later edit');
}

// a whole part replaced (a line added) in one tab while the other edits a line of it
{
  const A = new Tab('A', start), B = new Tab('B', start);
  A.page['c:x'].body.splice(1, 0, { t: 'line', id: 'n', speaker: 'Vina', text: 'New' });
  B.page['c:x'].body[1].text = 'Edited';
  settle([A, B]);
  ok(equal(A.page, B.page), 'a line added and another edited: the tabs agree');
}

// a new part, and a list order with it; a third tab
{
  const A = new Tab('A', start), B = new Tab('B', start), C = new Tab('C', start);
  A.page['c:y'] = { title: 'New one', body: [] };
  B.page['c:x'].title = 'B title';
  settle([A, B, C]);
  ok(equal(A.page, B.page) && equal(B.page, C.page) && C.page['c:y']?.title === 'New one' && C.page['c:x'].title === 'B title', 'three tabs: a new part and an edit everywhere');
}

// a tab that opens later catches up from the others' edits of the last minute, taking each once
{
  const A = new Tab('A', start), B = new Tab('B', start);
  A.page['c:x'].title = 'T1'; A.flush(); B.receive(A.send());
  A.page['c:x'].title = 'T2'; A.flush(); B.receive(A.send());
  const saved = clone(A.page);   // what was saved before the new tab read it
  A.page['c:x'].body[0].text = 'after the save'; A.flush(); B.receive(A.send());
  const L = new Tab('L', saved);
  L.receive([...A.sync.recent(), ...B.sync.recent()]);
  ok(equal(L.page, A.page), 'a late tab: caught up from the log');
  ok(L.sync.remote(A.sync.recent()).ops.length === 0, 'a late tab: edits it has are not taken twice');
}

// a late tab whose saved copy lacks a new part gets it, and the later edits of it, in one catch-up
{
  const A = new Tab('A', start);
  const saved = clone(A.page);
  A.page['c:n'] = { title: 'Made', body: [{ t: 'end', id: 'e' }] }; A.flush(); A.send();
  A.page['c:n'].title = 'Made, then renamed'; A.flush(); A.send();
  const L = new Tab('L', saved);
  L.receive(A.sync.recent());
  ok(equal(L.page, A.page) && L.page['c:n'].title === 'Made, then renamed', 'a late tab: a new part and its later edit, together');
  ok(!L.send().length, 'a late tab sends nothing back');
}

// an older edit that arrives late doesn't undo a newer one
{
  const A = new Tab('A', start), B = new Tab('B', start);
  A.page['c:x'].title = 'old'; A.flush(); const first = A.send();
  A.page['c:x'].title = 'new'; A.flush(); const second = A.send();
  B.receive(second); B.receive(first);
  ok(B.page['c:x'].title === 'new', 'an older edit arriving late is ignored');
}

console.log(`tabsync: ${passes} passed, ${fails} failed`);
if (fails) process.exit(1);
