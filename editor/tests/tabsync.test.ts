// node --experimental-strip-types tests/tabsync.test.ts — the sync between tabs (src/lib/tabsync.ts), two or three
// tabs simulated as the worker and the page do it: each page's state, its worker's copy, the edits between them.
import { renameCollisions } from '../src/lib/autonames.ts';
import { newMod, newConversation, keyFor } from '../src/lib/model.ts';
import { newItem, typeById } from '../src/lib/types/index.ts';
import { TabSync, diff, setAt, getAt, movedKeys, withExtras, between, firstPlaces, equal, applyOp, type Op } from '../src/lib/tabsync.ts';

let fails = 0, passes = 0;
function ok(cond: unknown, what: string) { if (cond) passes++; else { fails++; console.error('FAIL ' + what); } }
const clone = <T>(x: T): T => structuredClone(x);

/** A tab: its page's parts (by root), its worker's copy of them, and its sync state. */
class Tab {
  sync: TabSync;
  page: Record<string, any>;
  copy: Record<string, any>;
  out: Op[] = [];
  constructor(id: string, start: Record<string, any>) {
    this.sync = new TabSync(id); this.page = clone(start); this.copy = clone(start);
    this.sync.baseOf = (root, path, kf) => { const a = getAt(this.copy[root], path); return Array.isArray(a) ? a.map((x: any) => x?.[kf]) : undefined; };
  }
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
      if (!op.path.length && !op.lst) this.page[op.root] = clone(op.v); else applyOp(this.page[op.root], clone(op));
    }
    this.sync.echoing = batch.n;
    const fixes: Op[] = [];
    for (const root of Object.keys(this.page)) {
      const old = this.copy[root];
      const d = old === undefined ? [{ path: [], v: this.page[root] }] : diff(old, this.page[root]);
      if (!d.length) continue;
      const r = this.sync.echo(root, old, this.page[root], d);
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
  const f = clone(a); f.body.splice(1, 0, { t: 'line', id: 'n', speaker: 'Vina', text: 'New' }); f.body[0].text = 'Uno';
  const df = diff(a, f);
  ok(df.length === 2 && equal(df[0].lst?.order, ['a', 'n', 'b', 'e']) && Object.keys(df[0].lst!.add).join() === 'n' && equal(df[1].path, ['body', '@id:a', 'text']),
    'a named array: its change (order, the added element) and the edit of a kept element');
}

// movedKeys, places, withExtras
{
  ok(movedKeys(['a', 'b', 'c', 'd'], ['b', 'a', 'c', 'd']).length === 1, 'movedKeys: one swap is one move');
  ok(equal(movedKeys(['a', 'b', 'c'], ['a', 'x', 'b', 'c']), []), 'movedKeys: an addition moves nothing');
  ok(equal(movedKeys(['a', 'b', 'c', 'd'], ['d', 'a', 'b', 'c']), ['d']), 'movedKeys: d to the top');
  const ps = firstPlaces(5);
  ok(ps.every((p, i) => !i || ps[i - 1] < p), 'firstPlaces: in order');
  let lo = ps[0], hi = ps[1], fine = true;
  for (let i = 0; i < 200; i++) { const m = between(lo, hi, 'ab'); if (!(lo < m && m < hi)) fine = false; if (i % 2) lo = m; else hi = m; }
  ok(fine, 'between: always strictly between, 200 times at one spot');
  ok(between('', '', 'x') !== '' && between('1', '', 'x') > '1' && between('', '1', 'x') < '1', 'between: open ends');
  ok(equal(withExtras(['a', 'y', 'b'], ['a', 'x', 'b'], new Set()), ['a', 'x', 'y', 'b']), 'withExtras: this tab\'s new one after its neighbour');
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

// --- named arrays merged element by element: lines, options, sections, memory items, pictures ---
const texts = (t: Tab) => t.page['c:x'].body.map((b: any) => b.id + (b.text ? '=' + b.text : ''));
const line = (id: string, text: string) => ({ t: 'line', id, speaker: 'Hugo', text });

// add / add: both tabs add a line after the same one at the same moment: both kept, same order everywhere
{
  const A = new Tab('A', start), B = new Tab('B', start), C = new Tab('C', start);
  A.page['c:x'].body.splice(1, 0, line('x', 'from A'));
  B.page['c:x'].body.splice(1, 0, line('y', 'from B'));
  B.page['c:x'].body.push(line('z', 'B at the end'));
  settle([A, B, C]);
  ok(equal(A.page, B.page) && equal(B.page, C.page), 'add/add: the tabs agree');
  ok(['x', 'y', 'z'].every(id => A.page['c:x'].body.some((b: any) => b.id === id)), 'add/add: both tabs\' new lines kept: ' + texts(A));
  ok(A.page['c:x'].body.length === 6, 'add/add: nothing doubled');
}
// add / add into an empty list (a first memory item in each tab)
{
  const s0 = { 't:variables': [] as any[] };
  const A = new Tab('A', s0), B = new Tab('B', s0);
  A.page['t:variables'].push({ name: 'Mod.A', type: 'Boolean', value: 'False', description: '' });
  B.page['t:variables'].push({ name: 'Mod.B', type: 'Integer', value: '0', description: '' });
  settle([A, B]);
  ok(equal(A.page, B.page) && A.page['t:variables'].length === 2, 'add/add into an empty memory list: both kept');
}
// add / remove: one tab removes a line while the other adds one next to it
{
  const A = new Tab('A', start), B = new Tab('B', start);
  A.page['c:x'].body.splice(1, 1);                       // removes b
  B.page['c:x'].body.splice(2, 0, line('y', 'after b'));  // adds y after b
  settle([A, B]);
  ok(equal(A.page, B.page) && equal(texts(A), ['a=One', 'y=after b', 'e']), 'add/remove: the removal and the addition both kept: ' + texts(A));
}
// remove / edit: one tab removes a line while the other edits it: the line stays removed (the edit is dropped)
{
  const A = new Tab('A', start), B = new Tab('B', start);
  A.page['c:x'].body.splice(1, 1);
  B.page['c:x'].body[1].text = 'edited while removed';
  settle([A, B]);
  ok(equal(A.page, B.page) && !A.page['c:x'].body.some((b: any) => b.id === 'b'), 'remove/edit: removed in both, not brought back');
  // and the other order: the edit first, then the removal
  const C = new Tab('C', start), D = new Tab('D', start);
  D.page['c:x'].body[1].text = 'edited first'; D.flush(); C.receive(D.send());
  C.page['c:x'].body.splice(1, 1);
  settle([C, D]);
  ok(equal(C.page, D.page) && C.page['c:x'].body.length === 2, 'edit then remove: removed in both');
}
// move / add: one tab moves a line while the other adds one
{
  const A = new Tab('A', start), B = new Tab('B', start);
  const b = A.page['c:x'].body.splice(1, 1)[0]; A.page['c:x'].body.unshift(b);   // b to the top
  B.page['c:x'].body.splice(2, 0, line('y', 'new'));                            // y before the end
  settle([A, B]);
  ok(equal(A.page, B.page) && equal(texts(A).map(t => t[0]), ['b', 'a', 'y', 'e']), 'move/add: the move and the addition both kept: ' + texts(A));
}
// move / move at the same moment: one order everywhere
{
  const A = new Tab('A', start), B = new Tab('B', start);
  A.page['c:x'].body.reverse();
  const bb = B.page['c:x'].body; [bb[0], bb[1]] = [bb[1], bb[0]];
  settle([A, B]);
  ok(equal(A.page, B.page) && A.page['c:x'].body.length === 3, 'move/move: the tabs agree on one order');
}
// options inside a choice: concurrent additions both kept; an edit inside an added option reaches the other tab
{
  const withChoice = { 'c:x': { title: 'T', body: [{ t: 'choice', id: 'ch', options: [{ id: 'o1', menu: 'Yes', body: [] }] }] } };
  const A = new Tab('A', withChoice), B = new Tab('B', withChoice);
  A.page['c:x'].body[0].options.push({ id: 'o2', menu: 'No', body: [] });
  B.page['c:x'].body[0].options.push({ id: 'o3', menu: 'Maybe', body: [] });
  settle([A, B]);
  A.page['c:x'].body[0].options.find((o: any) => o.id === 'o3').menu = 'Perhaps';
  settle([A, B]);
  ok(equal(A.page, B.page) && B.page['c:x'].body[0].options.map((o: any) => o.menu).sort().join() === 'No,Perhaps,Yes', 'options: both added, then edited');
}
// many rounds of random edits in three tabs, delivered late: they always agree, and no added line is ever lost
for (const startSeed of [7, 11, 23, 42, 99]) {
  let seed = startSeed;
  const rnd = (n: number) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed % n; };
  const tabs = [new Tab('A', start), new Tab('B', start), new Tab('C', start)];
  const added: string[] = [];
  const removed = new Set<string>();
  for (let round = 0; round < 80; round++) {
    for (const t of tabs) {
      const body = t.page['c:x'].body;
      const k = rnd(4);
      if (k === 0 || body.length < 2) { const id = `n${round}${t.sync.tab}`; body.splice(rnd(body.length + 1), 0, line(id, id)); added.push(id); }
      else if (k === 1) { const [x] = body.splice(rnd(body.length), 1); removed.add(x.id); }
      else if (k === 2) { const [x] = body.splice(rnd(body.length), 1); body.splice(rnd(body.length + 1), 0, x); }
      else body[rnd(body.length)].text = `t${round}`;
    }
    if (rnd(3) === 0) settle(tabs);
    else for (const t of tabs) t.flush();   // edits pile up and cross
  }
  settle(tabs);
  ok(equal(tabs[0].page, tabs[1].page) && equal(tabs[1].page, tabs[2].page), `random edits in three tabs (seed ${startSeed}): they agree`);
  const ids = new Set(tabs[0].page['c:x'].body.map((b: any) => b.id));
  ok(added.every(id => ids.has(id) || removed.has(id)), 'random edits: every added line is there unless a tab removed it');
  ok(ids.size === tabs[0].page['c:x'].body.length, 'random edits: no line doubled');
}

// names the editor made twice (two tabs adding at the same moment): renamed the same way in every tab
{
  const mod = newMod('StoryPack_Rizia');
  const conv = (title: string, autoKey = true) => ({ ...newConversation(keyFor(mod, title)), title, autoKey });
  const a = conv('New conversation'), b = conv('New conversation 2'), c = conv('New conversation 2'), typed = conv('Hugo visits', false), typed2 = conv('Hugo visits', false);
  const news = typeById('news')!, n1 = newItem(mod, news), n2 = { ...structuredClone(n1), id: 'other' };
  const gid = new Map<object, string>([[a, 'g1'], [b, 'tabA.1'], [c, 'tabB.1'], [typed, 'g2'], [typed2, 'g3'], [n1, 'tabA.2'], [n2, 'tabB.2']]);
  // two tabs whose merged lists hold the same elements (copies), maybe in another order
  const m1 = { ...mod, conversations: [a, b, c, typed, typed2], items: [n1, n2] } as any;
  const m2 = structuredClone({ ...m1, conversations: [a, c, b, typed, typed2], items: [n2, n1] });
  const g2 = new Map<object, string>();
  m2.conversations.forEach((x: any, i: number) => g2.set(x, gid.get([a, c, b, typed, typed2][i])!));
  m2.items.forEach((x: any, i: number) => g2.set(x, gid.get([n2, n1][i])!));
  renameCollisions(m1, el => gid.get(el)); renameCollisions(m2, el => g2.get(el));
  const byGid = (m: any, g: Map<object, string>) => Object.fromEntries([...m.conversations, ...m.items].map((x: any) => [g.get(x), [x.title, x.key]]));
  ok(equal(byGid(m1, gid), byGid(m2, g2)), 'auto names: both tabs rename the same element the same way');
  ok(c.title === 'New conversation 3' && b.title === 'New conversation 2' && c.key !== b.key, 'auto names: the larger id counts on: ' + c.title);
  ok(n1.key !== n2.key && n2.title !== n1.title, 'auto names: items too: ' + n2.title);
  ok(typed.key === typed2.key && typed2.title === 'Hugo visits', 'auto names: names the writer typed are left');
  const d = conv('My own title'); const e = conv('My own title'); const g3 = new Map<object, string>([[d, 'a'], [e, 'b']]);
  renameCollisions({ ...mod, conversations: [d, e], items: [] } as any, el => g3.get(el));
  ok(e.title === 'My own title' && e.key !== d.key, 'auto names: a typed title stays, only its internal name is numbered');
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
