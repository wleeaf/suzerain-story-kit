// node --experimental-strip-types tests/reload.test.ts — a project saved and opened again (a reload of the page) is
// the same project: every lesson's "Try it", a conversation with every kind of step, and an item of every type. It
// goes the way the page saves it (parts sent to the worker's Builder, saved as its text) and the way the page opens it
// (the saved text, migrated), twice.
import { newMod, newConversation, migrateMod, keyFor, newLine, newChoice, newOption, newIf, newSet, newEnd, newGoto, newSection, newRepeat, type Mod, type Block } from '../src/lib/model.ts';
import { Builder, LISTS, type ModMessage } from '../src/lib/builder.ts';
import { LESSONS } from '../src/lib/lessons.ts';
import { TYPES, newItem } from '../src/lib/types/index.ts';
import { isJournal, replayJournals, type Journal } from '../src/lib/journal.ts';

let fails = 0, passes = 0;
function ok(cond: unknown, what: string) { if (cond) passes++; else { fails++; console.error('FAIL ' + what); } }

const WHOLE = ['variables', 'images'];
/** The project as the page saves it: its parts sent to a Builder as sync.svelte.ts sends them, then the worker's text. */
function save(mod: Mod): string {
  const b = new Builder();
  const plain = JSON.parse(JSON.stringify(mod)) as Record<string, any>;
  const lists: Record<string, unknown[]> = {}, uids: Record<string, number[]> = {};
  let n = 0;
  for (const k of LISTS) { lists[k] = plain[k]; uids[k] = plain[k].map(() => ++n); }
  b.apply({ t: 'load', lists, uids } as ModMessage);
  const keys = Object.keys(plain), value: Record<string, unknown> = {};
  for (const k of keys) if (!(LISTS as readonly string[]).includes(k)) value[k] = WHOLE.includes(k) ? undefined : plain[k];
  b.apply({ t: 'top', value, keys });
  for (const k of WHOLE) b.apply({ t: 'whole', key: k, value: plain[k] });
  for (const k of LISTS) b.apply({ t: 'list', key: k, uids: uids[k] });
  return b.textWithoutPictures(b.project()!);
}
/** The project as the page opens it again. */
const open = (text: string): Mod => migrateMod(JSON.parse(text));

/** Where `was` and `now` differ, other than fields `now` adds (an opened project gains a newer editor's defaults). */
function lost(was: unknown, now: unknown, at = ''): string | null {
  if (Array.isArray(was)) {
    if (!Array.isArray(now)) return `${at}: no longer a list`;
    if (was.length !== now.length) return `${at}: ${was.length} elements, now ${now.length}`;
    for (let i = 0; i < was.length; i++) { const d = lost(was[i], now[i], `${at}/${i}`); if (d) return d; }
    return null;
  }
  if (was && typeof was === 'object') {
    if (!now || typeof now !== 'object' || Array.isArray(now)) return `${at}: no longer an object`;
    for (const [k, v] of Object.entries(was)) {
      if (v === undefined) continue;
      const d = lost(v, (now as any)[k], `${at}/${k}`);
      if (d) return d;
    }
    return null;
  }
  return was === now ? null : `${at}: ${JSON.stringify(was)} is now ${JSON.stringify(now)}`;
}

function count(bs: Block[], t: string): number {
  let n = 0;
  for (const b of bs) {
    if (b.t === t) n++;
    if (b.t === 'if') n += count(b.then, t) + count(b.else, t);
    if (b.t === 'choice') for (const o of b.options) n += count(o.body, t);
  }
  return n;
}
function steps(m: Mod): Record<string, number> {
  const out: Record<string, number> = {};
  for (const t of ['line', 'choice', 'if', 'set', 'end', 'goto'])
    out[t] = m.conversations.reduce((s, c) => s + count(c.body, t) + c.sections.reduce((z, x) => z + count(x.body, t), 0), 0);
  return out;
}

/** Saves, opens, saves and opens again: nothing is lost, and the second round changes nothing at all. */
function roundTrip(mod: Mod, what: string) {
  const before = JSON.parse(JSON.stringify(mod));
  const t1 = save(mod);
  const m1 = open(t1);
  const d = lost(before, JSON.parse(JSON.stringify(m1)));
  ok(!d, `${what}: opened again as it was (${d})`);
  ok(JSON.stringify(steps(before)) === JSON.stringify(steps(m1)), `${what}: same steps ${JSON.stringify(steps(before))} → ${JSON.stringify(steps(m1))}`);
  const t2 = save(m1);
  const m2 = open(t2);
  const t3 = save(m2);
  ok(t2 === t3, `${what}: a second reload changes nothing`);
  ok(JSON.stringify(m1) === JSON.stringify(m2), `${what}: opened twice, the same project`);
}

// every lesson's "Try it", each in a new project, then all of them in one
const all = newMod('StoryPack_Rizia');
for (const l of LESSONS) {
  if (!l.tryIt) continue;
  for (const mod of [newMod('StoryPack_Rizia'), all]) {
    if (l.tryIt.make) mod.conversations.push(l.tryIt.make(mod));
    const made = l.tryIt.build?.(mod) ?? {};
    mod.conversations.push(...(made.conversations ?? []));
    mod.items.push(...(made.items ?? []));
    if (mod !== all) roundTrip(mod, `lesson ${l.id}`);
  }
}
roundTrip(all, 'every lesson in one project');

// a conversation with every kind of step, nested in every place a step can be
const mod = newMod('StoryPack_Rizia');
const c = { ...newConversation(keyFor(mod, 'Every step')), title: 'Every step' };
const sec = newSection('Afterwards', [newLine('Narrator'), newEnd()]);
c.sections.push(sec);
const kinds = (): Block[] => [newLine('Hugo Toras'), newSet(), newGoto(sec.id), newEnd()];
const ch = newChoice() as Extract<Block, { t: 'choice' }>;
ch.options[0] = { ...newOption(), menu: 'Yes', text: 'Yes, Uncle.', cond: 'RiziaDLC.Resources_Budget > 3', effects: 'RiziaDLC.Resources_Budget += 5;\nEnableNews("MyMod_News");', once: true, action: true, body: kinds() } as any;
ch.options[1] = { ...newOption(), menu: 'No', body: [newIf(), newGoto(sec.id)] } as any;
const rep = newChoice() as Extract<Block, { t: 'choice' }>;
rep.repeat = true;
rep.options[0] = { ...rep.options[0], menu: 'Ask', body: [newLine('Hugo Toras')] };
rep.options[1] = { ...rep.options[1], menu: 'Leave', leave: true } as any;
const iff = newIf() as Extract<Block, { t: 'if' }>;
iff.cond = 'MyMod.Flag == true';
iff.then = kinds(); iff.else = [newChoice(), newGoto(sec.id)];
const gameGoto = newGoto('d1234') as Extract<Block, { t: 'goto' }>;
gameGoto.expect = 'abc'; gameGoto.more = [{ id: 'd1235', expect: 'def' }];
const set = newSet() as Extract<Block, { t: 'set' }>; set.code = 'MyMod.Flag = true;';
c.body.push(newLine('Narrator'), ch, rep, iff, set, gameGoto, newEnd());
c.repeats = [newRepeat('MyMod_EveryStep_Again', c)];
mod.conversations.push(c);
// an item of every type
for (const ty of TYPES) mod.items.push(newItem(mod, ty));
mod.variables.push({ name: 'MyMod.Flag', type: 'Boolean', value: 'False', description: 'A flag' } as any);
roundTrip(mod, 'every kind of step and item');

// The journal a page going away writes (lib/journal.ts): laid over the saved project on the next load.
{
  const base = JSON.parse(JSON.stringify(mod)) as Mod;
  const text = save(base);
  const ids = { conversations: base.conversations.map((_, i) => 'c' + i), items: base.items.map((_, i) => 'i' + i) };
  const meta = { proj: 'P1', clock: 5 };
  const edited = structuredClone(base);
  edited.name = 'Renamed just now';
  edited.conversations[0].title = 'Typed just before F5';
  edited.items[2].title = 'Also typed';
  edited.variables.push({ name: 'MyMod.New', type: 'Integer', value: '0', description: '' });
  const j: Journal = { v: 1, proj: 'P1', clock: 5, at: 1, top: { ...edited, conversations: undefined, items: undefined, variables: undefined, images: undefined },
    variables: edited.variables, lists: { conversations: { len: 1, els: [[0, edited.conversations[0]]] }, items: { len: edited.items.length, els: [[2, edited.items[2]]] } } };
  const r = replayJournals(text, ids, meta, [j]);
  ok(!!r && lost(edited, open(r.text)) === null, 'a journal of the last edits laid over the saved project gives the edited project: ' + (r ? lost(edited, open(r.text)) : 'not applied'));
  ok(r?.ids?.items[2] === 'i2', 'the parts keep their ids across tabs');
  ok(replayJournals(text, ids, meta, [{ ...j, proj: 'P2' }]) === null, 'a journal of another project is not laid over');
  ok(replayJournals(text, ids, { proj: 'P1', clock: 9 }, [j]) === null, 'a journal older than the saved project (another tab saved since) is not laid over');
  ok(replayJournals(text, ids, meta, [{ ...j, lists: { items: { len: 3, els: [[0, {}]] } } }]) === null, 'a journal that doesn’t fit the saved lists is not laid over');
  // a list whose order changed is kept whole
  const moved = structuredClone(base);
  moved.items.reverse();
  const r2 = replayJournals(text, ids, meta, [{ v: 1, proj: 'P1', clock: 6, at: 2, lists: { items: { len: moved.items.length, all: moved.items, ids: [...ids.items].reverse() } } }]);
  ok(!!r2 && lost(moved, open(r2.text)) === null && r2.ids?.items[0] === ids.items.at(-1) && r2.ids?.conversations[0] === 'c0', 'a reordered list is replaced whole, with its ids');
  ok(isJournal(j) && !isJournal({ v: 2 }), 'isJournal tells a journal');
  // a picture uploaded just before: the journal holds the list of pictures (names and sizes), not their files
  const pics = [...(base.images ?? []).map(i => ({ ...i, data: '' })), { name: 'just_uploaded', w: 4, h: 2, data: '' }];
  const r3 = replayJournals(text, ids, meta, [{ v: 1, proj: 'P1', clock: 6, at: 3, images: pics, lists: {} }]);
  const got = r3 ? open(r3.text).images : [];
  ok(got.length === pics.length && got.at(-1)?.name === 'just_uploaded' && got.at(-1)?.w === 4 && got.every(i => i.data === ''), 'a journal brings back the list of pictures, without their files');
}

console.log(`reload: ${passes} passed, ${fails} failed`);
if (fails) process.exit(1);
