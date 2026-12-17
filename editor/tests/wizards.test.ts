// node --experimental-strip-types tests/wizards.test.ts — the wizards (layer 3, lib/wizards): what each one makes from
// its answers compiles to the same mod as filling in the forms by hand (the same types, fields and pickers), in each
// story it applies to; a story that lacks what a wizard needs says so; and a whole wizard run is one undo step.
import { compile } from '../src/lib/compile.ts';
import { modFiles } from '../src/lib/exporter.ts';
import { newMod, newConversation, newLine, uid, uniqueKey, type Block, type Mod } from '../src/lib/model.ts';
import { newItem, typeById } from '../src/lib/types/index.ts';
import { rxFiles } from '../src/lib/records.ts';
import { dxFiles } from '../src/lib/dialogue.ts';
import { defaultKind } from '../src/lib/kinds.ts';
import { History, Revive, type Ctx, type Host, type ListKey, type Part, type Edit } from '../src/lib/history.ts';
import { applyOp } from '../src/lib/tabsync.ts';
import { momentOf, statsOf, turnsOf, fromTurnRule, memoryName } from '../src/lib/wizards/common.ts';
import { WIZARDS } from '../src/lib/wizards/index.ts';
import { makeConversation, makeCharacter, newConversationAnswers, newCharacterAnswers, THEM } from '../src/lib/wizards/conversation.ts';
import { ix, dxRizia, rxRizia, SORD, RIZIA, TNL } from './wizard-fixture.ts';

let fails = 0, passes = 0;
function ok(cond: unknown, what: string) { if (cond) passes++; else { fails++; console.error('FAIL ' + what); } }

dxFiles[RIZIA] = dxRizia;
rxFiles[RIZIA] = rxRizia;

function project(pack: string): Mod {
  const m = newMod(pack); m.id = 'wizard-test'; m.name = 'Wizard test'; m.idSeed = 'B0B0';
  return m;
}
/** The mod's files as the game gets them, and its problems. */
function built(m: Mod) {
  const out = compile(m, ix, dxFiles[m.pack] ?? null);
  const files = modFiles(m, out);
  return { errors: out.errors, warnings: out.warnings, files: JSON.stringify(Object.entries(files).map(([k, v]) => [k, typeof v === 'string' ? v : `${v.length} bytes`])) };
}
/** The block ids are the editor's own (random, never compiled): the hand-made mod takes the wizard's, in order. */
function sameIds(a: Block[], b: Block[]) {
  a.forEach((x, i) => {
    const y = b[i]; if (!y) return;
    y.id = x.id;
    if (x.t === 'choice' && y.t === 'choice') x.options.forEach((o, j) => { if (y.options[j]) { y.options[j].id = o.id; sameIds(o.body, y.options[j].body); } });
  });
}
function same(wiz: Mod, hand: Mod, what: string) {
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
const said = (speaker: string, text: string): Block => Object.assign(newLine(speaker), { text });
/** An item as "+ New …" makes it and the form fills it in. */
function byHand(m: Mod, type: string, title: string, fields: Record<string, any>) {
  const it = newItem(m, typeById(type)!, title);
  Object.assign(it, fields);
  m.items.push(it);
  return it;
}
/** A conversation as "New conversation" makes it once its title is typed (the internal name follows the title). */
function convByHand(m: Mod, title: string) {
  const c = newConversation(uniqueKey(m, title, 'Conversation'), defaultKind(m.pack));
  c.title = title;
  m.conversations.push(c);
  return c;
}

// ---- The wizards are listed; the turn schedule in plain words ----
{
  ok(WIZARDS.length >= 11 && new Set(WIZARDS.map(w => w.id)).size === WIZARDS.length, 'eleven wizards, each with its own id');
  ok(WIZARDS.filter(w => w.group === 'start').length === 5, 'five of them are the start screen’s tasks');
  ok(turnsOf(ix, RIZIA)[0].title === 'Chapter I: King Romus', 'a turn’s card in words');
  ok(momentOf(ix, RIZIA, 1, 'start')?.fragment === 'Turn01_A_TorasPoliticalOverview', 'near the start of turn 1: the opening step is passed over');
  ok(momentOf(ix, SORD, 2, 'end')?.step === 2, 'near the end: the step before the last (a step without scenes is passed over)');
  ok(momentOf(ix, RIZIA, 2, 'middle')?.fragment === 'Turn02_A_Visit', 'in the middle');
  ok(momentOf(ix, RIZIA, 9, 'start') === null, 'a turn the story doesn’t have');
  ok(fromTurnRule('RiziaDLCSetup.CurrentTurn', 3) === 'RiziaDLCSetup.CurrentTurn >= 3' && fromTurnRule('RiziaDLCSetup.CurrentTurn', 1) === '', 'a rule from a turn on');
  ok(statsOf(ix, RIZIA).map(s => s.label).join() === 'Budget,Authority' && statsOf(ix, SORD).length === 0, 'the top bar’s numbers (no war numbers; Sordland has none)');
  const m = project(RIZIA); m.variables.push({ name: 'WizardTest.KeptIt', type: 'Boolean', value: 'False', description: '' });
  ok(memoryName(m, 'WizardTest', 'kept it!') === 'WizardTest.KeptIt2', 'a memory item’s name from words, kept unique');
  ok(WIZARDS.find(w => w.id === 'news')!.missing!(ix, TNL) === 'The Neutral Lens has no newspapers.' && WIZARDS.find(w => w.id === 'news')!.missing!(ix, RIZIA) === null, 'a story without newspapers says so');
}

// ---- Add a new conversation, in each story ----
for (const [pack, person, player, place] of [[RIZIA, 'Hugo Toras', 'Romus Toras', 'Rizia_City_Havas'], [SORD, 'Petr Vectern', 'Anton Rayne', 'Sordland_City_Lachaven'], [TNL, 'Rika Marin', 'Ilias Nikolov', 'NeutralLens_OldTown']] as const) {
  const a = { ...newConversationAnswers(), title: 'The Treasury’s Warning', subtitle: 'At the palace', people: [person], turn: 2, part: 'middle' as const, token: place,
    lines: [{ speaker: person, text: 'The treasury is empty.' }, { speaker: player, text: 'Then we must find money.' }],
    answers: [{ menu: 'Raise taxes.', reply: 'The people will not like it.', replySpeaker: person }, { menu: 'Borrow.', reply: '', replySpeaker: person }] };
  const w = project(pack);
  const c = makeConversation(w, ix, a);
  const h = project(pack);
  const hc = convByHand(h, 'The Treasury’s Warning');
  hc.subtitle = 'At the palace';
  hc.placement = { mode: 'with', fragment: momentOf(ix, pack, 2, 'middle')!.fragment };
  hc.token = place;
  hc.body = [
    { t: 'set', id: uid(), code: `AddConversant("${person}");` },
    said(person, 'The treasury is empty.'), said(player, 'Then we must find money.'),
    { t: 'choice', id: uid(), options: [
      { id: uid(), menu: 'Raise taxes.', text: '', cond: '', effects: '', body: [said(person, 'The people will not like it.')] },
      { id: uid(), menu: 'Borrow.', text: '', cond: '', effects: '', body: [] }] },
  ];
  same(w, h, `new conversation in ${pack}`);
  ok(c.placement?.fragment === momentOf(ix, pack, 2, 'middle')!.fragment, `${pack}: placed in turn 2`);
}

// ---- A new character who talks to the player ----
{
  const a = { ...newCharacterAnswers(), name: 'Lena Voss', role: 'Union Organiser', colour: '#2E5A7A', turn: 3, part: 'start' as const, token: 'Rizia_City_Havas',
    lines: [{ speaker: THEM, text: 'The docks will strike tomorrow.' }, { speaker: 'Romus Toras', text: 'Why tell me?' }],
    answers: [{ menu: 'I will meet them.', reply: 'They will be glad.', replySpeaker: THEM }] };
  const w = project(RIZIA);
  const { character, conversation } = makeCharacter(w, ix, a);
  const h = project(RIZIA);
  const hch = byHand(h, 'character', 'Lena Voss', { role: 'Union Organiser', colour: '#2E5A7A', portrait: '' });
  const hc = convByHand(h, 'A word with Lena Voss');
  hc.placement = { mode: 'with', fragment: 'Turn03_SnO_ZilleIncidentBrief' }; hc.token = 'Rizia_City_Havas';
  hc.body = [{ t: 'set', id: uid(), code: `AddConversant("${hch.key}");` }, said(hch.key, 'The docks will strike tomorrow.'), said('Romus Toras', 'Why tell me?'),
    { t: 'choice', id: uid(), options: [{ id: uid(), menu: 'I will meet them.', text: '', cond: '', effects: '', body: [said(hch.key, 'They will be glad.')] }] }];
  same(w, h, 'new character and their conversation');
  ok(conversation.body.some(b => b.t === 'line' && b.speaker === character.key), 'the character speaks their lines by their internal name');
}

// ---- A whole wizard run is one undo step ----
/** The page's side without a browser (as tests/history.test.ts): what changed is noted part by part, in one action. */
class Page implements Host {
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
{
  const m = project(RIZIA);
  m.conversations.push(newConversation('WizardTest_Old'));
  oneStep('new character', m, w => makeCharacter(w, ix, { ...newCharacterAnswers(), name: 'Lena Voss', turn: 2, lines: [{ speaker: THEM, text: 'Hello.' }] }));
}

export { ok, same, byHand, convByHand, said, project, built };
console.log(`${passes} passed, ${fails} failed`);
if (fails) process.exit(1);
