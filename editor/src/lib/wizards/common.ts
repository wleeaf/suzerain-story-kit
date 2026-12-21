// What the wizards (layer 3) share: they ask a few plain questions, then make or change the mod's items with the same
// types, fields and pickers a writer uses in the forms, so what a wizard makes is exactly what the forms would make by
// hand (tests/wizards.test.ts compiles both). Nothing here needs a browser: the wizard pages (components/wizard) gather the
// answers, and each wizard's `make` (lib/wizards/*.ts) changes the project.
import { newConversation, newLine, uid, uniqueKey, type Anchor, type Block, type Conversation, type Item, type Mod } from '../model.ts';
import { newItem, typeById } from '../types/index.ts';
import { gameRecord, ofStory, readable, type Option } from '../types/schema.ts';
import { decreeExpects } from '../types/decreeedit.ts';
import { fieldPrints } from '../types/textedit.ts';
import { formatChanges, type Change } from '../rules.ts';
import { scheduleOf, type GameIndex } from '../gameindex.ts';
import { defaultKind } from '../kinds.ts';
import type { DxFile } from '../dialogue.ts';
import { addImage } from '../images.ts';

/** Where a wizard's result opens in the editor (a route of #/write/…). */
export const routeOf = (mod: Mod, el: Item | Conversation): string => {
  const i = mod.conversations.indexOf(el as Conversation);
  return i >= 0 ? `/write/${i}` : `/write/item/${(el as Item).id}`;
};

// An element is made whole before it goes into the project's list: on the page the list holds a reactive copy of it,
// so later changes must go through the element the list gives back (these helpers return it).

/** A new item of a type with these fields, added to the mod, as "+ New …" and the form would make it. */
export function addItemOf(mod: Mod, type: string, title: string, fields: Record<string, any> = {}): Item {
  const ty = typeById(type);
  if (!ty) throw new Error(`No content type “${type}”`);
  const it = newItem(mod, ty, title.trim() || ty.title.fresh);
  Object.assign(it, structuredClone(fields));
  mod.items.push(it);
  return mod.items[mod.items.length - 1];
}

/** A new conversation with this title (its internal name follows the title, as it does when the title is typed) and
 *  these fields. */
export function addConversationOf(mod: Mod, title: string, fields: Partial<Conversation> = {}, kind = defaultKind(mod.pack)): Conversation {
  const c = newConversation(uniqueKey(mod, title.trim(), 'Conversation'), kind);
  c.title = title.trim() || c.title;
  Object.assign(c, fields);
  mod.conversations.push(c);
  return mod.conversations[mod.conversations.length - 1];
}

/** A yes/no memory item of the mod (made once: an existing one of that name is kept). */
export function addMemory(mod: Mod, name: string, description: string, type: 'Boolean' | 'Integer' = 'Boolean') {
  if (!mod.variables.some(v => v.name === name)) mod.variables.push({ name, type, value: type === 'Boolean' ? 'False' : '0', description });
}

/** A memory item's name in the mod's own set from a few words: "Kept the bridge" → "MyMod.KeptTheBridge". */
export function memoryName(mod: Mod, set: string, words: string, fallback = 'Remembered'): string {
  const body = words.normalize('NFKD').replace(/[^A-Za-z0-9 ]+/g, ' ').trim().split(/\s+/).filter(Boolean)
    .map(w => w[0].toUpperCase() + w.slice(1)).join('').replace(/^[0-9]+/, '') || fallback;
  let name = `${set}.${body}`.slice(0, 80), n = 2;
  const base = name;
  while (mod.variables.some(v => v.name === name)) name = `${base}${n++}`;
  return name;
}

/** Picks one of the game's records for a "gamepick" field (a text edit's text, a decree edit's decree): the field, and
 *  the fingerprints of the record's fields in item.expects, as the form's picker notes them (components/FormField). */
export function pickGameRecord(item: Item, key: string, ref: string, dx: DxFile | null) {
  item[key] = ref;
  const rec = gameRecord(dx, ref);
  item.expects = !rec ? {} : rec.file === 'DecreeData' ? decreeExpects(dx, ref) : fieldPrints(rec.fields);
  if ('field' in item) item.field = '';
}

/** Picks one of the game's records for a "recpick" field, as the form's picker does: the type notes what it changes. */
export function pickRecord(item: Item, key: string, value: string, pack: string) {
  item[key] = value;
  typeById(item.type)?.picked?.(item, key, pack);
}

/** Change rows (a value, up / down / becomes, an amount) as the changes text the forms write. */
export interface StatRow { v: string; op: 'add' | 'sub' | 'set'; val: string }
export function changesOf(rows: StatRow[]): string {
  return formatChanges(rows.filter(r => r.v.trim() && String(r.val).trim()).map(r => ({ v: r.v.trim(), op: r.op, val: String(r.val).trim() }) as Change));
}

/** The numbers of the story's top bar a wizard offers first (Budget, Authority, Energy; TV Budget, Personal Wealth). */
export function statsOf(ix: GameIndex | null, pack: string): Option[] {
  return ofStory(ix, 'HUDStatData', pack).filter(s => s.statVariable && !/_War_/.test(s.name))
    .map(s => ({ value: s.statVariable!, label: s.title ?? readable(s.name), detail: 'On the top bar' }));
}

/** A picture a wizard asks for: one the mod has (by name), or a PNG chosen in the wizard, added to the mod only when
 *  the wizard finishes (so a wizard closed halfway leaves nothing behind). */
export interface PictureAnswer { name: string; upload?: { fileName: string; bytes: Uint8Array } | null }
export const noPicture = (): PictureAnswer => ({ name: '' });
/** The picture's name in the mod ('' for none), adding an upload. */
export function pictureOf(mod: Mod, p: PictureAnswer | undefined): string {
  if (p?.upload) return addImage(mod, p.upload.fileName, p.upload.bytes);
  return p?.name ?? '';
}

// --- the turn schedule, in plain words ---

export interface Moment { turn: number; step: number; fragment: string; title: string }
/** "Near the start", "In the middle", "Near the end" of a turn. */
export type TurnPart = 'start' | 'middle' | 'end';
export const TURN_PARTS: [TurnPart, string, string][] = [
  ['start', 'Near the start', 'Among the first things of the turn.'],
  ['middle', 'In the middle', 'Halfway through the turn.'],
  ['end', 'Near the end', 'Among the last things before the turn ends.'],
];

/** The game's turns of a story, each with its chapter card's words and its steps. */
export function turnsOf(ix: GameIndex | null, pack: string): { no: number; title: string; steps: string[][] }[] {
  const g = ix ? scheduleOf(ix, pack) : undefined;
  return (g?.Turns ?? []).map((t, i) => ({ no: i + 1, title: String(t.TransitionTitle ?? '').replace(/<br\s*\/?>/gi, ' ').replace(/\\n|\n/g, ' ').replace(/\{[^}]*\}/g, '…').replace(/\s+/g, ' ').trim(), steps: t.Steps.map(s => s.Fragments) }));
}

/** A fragment's title, from the game index (else its name in words). */
export function fragmentTitle(ix: GameIndex | null, name: string): string {
  for (const list of Object.values(ix?.entities ?? {})) { const e = list.find(x => x.name === name); if (e?.title) return e.title; }
  return readable(name.replace(/^Turn\d+_/, ''));
}

/**
 * The moment a scene placed "on turn N, near the start / in the middle / near the end" comes up: a scene of the game in
 * that step, which the new scene comes up at the same time as. The first step of turn 1 (the story's opening) is
 * passed over; a step without scenes is too.
 */
export function momentOf(ix: GameIndex | null, pack: string, turn: number, part: TurnPart): Moment | null {
  const t = turnsOf(ix, pack).find(x => x.no === turn);
  if (!t) return null;
  const steps = t.steps.map((f, i) => ({ i, f })).filter(s => s.f.length && !(turn === 1 && s.i === 0));
  if (!steps.length) return null;
  const at = part === 'start' ? 0 : part === 'middle' ? Math.floor((steps.length - 1) / 2) : Math.max(0, steps.length - 2);
  const s = steps[Math.min(at, steps.length - 1)];
  return { turn, step: s.i + 1, fragment: s.f[0], title: fragmentTitle(ix, s.f[0]) };
}
/** The placement of a scene at a moment: at the same time as the game's scene there. */
export const anchorOf = (m: Moment | null): Anchor | null => (m ? { mode: 'with', fragment: m.fragment } : null);

/** A rule that holds from a turn on (the story's turn number), or '' when the story has none. */
export function fromTurnRule(turnVar: string | undefined, turn: number): string {
  return turnVar && turn > 1 ? `${turnVar} >= ${turn}` : '';
}

// --- a conversation's lines ---

/** A line the wizard asks for: who says it ('' the player character, picked by name) and what. */
export interface LineAnswer { speaker: string; text: string }
/** An answer the player can give: the button, and the reply it gets. */
export interface AnswerChoice { menu: string; reply: string; replySpeaker: string; effects?: string }

/** People present join at the start (their portraits), then the lines, then the player's answers if any. */
export function scriptOf(people: string[], lines: LineAnswer[], answers: AnswerChoice[] = []): Block[] {
  const body: Block[] = [];
  const joins = people.filter(Boolean).map(p => ({ act: 'call', fn: 'AddConversant', args: [p], v: '', op: 'set', val: '' }) as Change);
  if (joins.length) body.push({ t: 'set', id: uid(), code: formatChanges(joins) });
  for (const l of lines) if (l.text.trim()) { const b = newLine(l.speaker); if (b.t === 'line') b.text = l.text.trim(); body.push(b); }
  const asked = answers.filter(a => a.menu.trim());
  if (asked.length) body.push({ t: 'choice', id: uid(), options: asked.map(a => ({
    id: uid(), menu: a.menu.trim(), text: '', cond: '', effects: (a.effects ?? '').trim(),
    body: a.reply.trim() ? [Object.assign(newLine(a.replySpeaker), { text: a.reply.trim() })] : [],
  })) });
  return body;
}

// --- edits of the game's own things ---

/** A new item that changes one of the game's own things (a text, a decree, a decision, a bill, a resource line):
 *  `pick` picks the game's thing as the form's picker does (noting what the item expects of it), then the fields are
 *  filled in, and the item goes into the mod whole. */
export function addEditOf(mod: Mod, type: string, title: string, pick: (it: Item) => void, fields: Record<string, any> = {}): Item {
  const ty = typeById(type);
  if (!ty) throw new Error(`No content type “${type}”`);
  const it = newItem(mod, ty, title.trim() || ty.title.fresh);
  pick(it);
  Object.assign(it, structuredClone(fields));
  mod.items.push(it);
  return mod.items[mod.items.length - 1];
}

/** "Only while the story remembers <a yes/no memory item>", as the rule rows write it ('' for none). */
export const whileYes = (name: string) => (name.trim() ? `${name.trim()} == true` : '');

/** Answers a wizard fills in or starts with a choice for (who speaks, which newspaper, the kind of thing): they alone
 *  don't make a wizard one with something entered in it. */
const FILLED = new Set(['speaker', 'replySpeaker', 'newspaper', 'kind', 'source', 'reaction', 'action', 'change', 'when', 'mode', 'op', 'part']);
/** Whether a wizard's answers hold something the writer entered: anything that differs from the answers it opened with
 *  (`start`), but for empty boxes and what the wizard fills in itself (`filled` names more of those). */
export function entered(answers: unknown, start: unknown, filled: string[] = []): boolean {
  const skip = new Set([...FILLED, ...filled]);
  const walk = (v: unknown, was: unknown): boolean => {
    if (v === was || v === undefined || v === null) return false;
    if (typeof v === 'string') return v.trim() !== (typeof was === 'string' ? was.trim() : '');
    if (typeof v !== 'object') return was === undefined ? !!v : v !== was;
    if (ArrayBuffer.isView(v) || v instanceof ArrayBuffer) return true;
    return Object.entries(v).some(([k, x]) => !skip.has(k) && walk(x, (was as Record<string, unknown> | undefined)?.[k]));
  };
  return walk(answers, start);
}
