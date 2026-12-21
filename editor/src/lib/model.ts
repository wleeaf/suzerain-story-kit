// The authoring model: what a writer edits. Compiled into the game's own database records by compile.ts.

import { MUSIC_KEEP, MUSIC_USUAL } from './music.ts';
import { cleanCodePath, type CodeFile } from './code.ts';

export type VarType = 'Boolean' | 'Integer' | 'String';

export interface Variable {
  name: string;          // "Set.Name"
  type: VarType;
  value: string;         // default, as the game writes it: "False", "0", ""
  description: string;
}

export type Block =
  | { t: 'line'; id: string; speaker: string; text: string; stage?: string; /** a heading only the prologue and epilogue show ("1958|Porte Drazon") */ menu?: string }
  /** `game`: in an edit of a game conversation, options of the game (or the game's conditions in front of them) that
   *  join this menu, each with its fingerprint. */
  | { t: 'choice'; id: string; options: ChoiceOption[]; repeat?: boolean; game?: { id: string; expect: string }[] }
  | { t: 'if'; id: string; cond: string; then: Block[]; else: Block[] }
  | { t: 'set'; id: string; code: string }
  | { t: 'end'; id: string }
  /** "Continue at": the conversation goes on at a shared section (`to` is the section's id) and does not come back.
   *  In an edit of a game conversation, `to` may also be a line of the game (its id, with its fingerprint `expect`), and
   *  `more` further lines of the game beside it: the game picks among them as among its own (a menu, when they are
   *  options). */
  | { t: 'goto'; id: string; to: string; expect?: string; more?: { id: string; expect: string }[] };

/**
 * A named part of a conversation that several places continue at ("Continue at: <section>"), written once. Branches that
 * meet again away from a common end (the game's own conversations do this all the time, by linking to one line from
 * several places) are a section each. A section plays to its own end, then the conversation ends; it can itself end with
 * "Continue at".
 */
export interface Section { id: string; name: string; body: Block[] }
/** In an edit of a game conversation: a line of the game that steps can continue at, picked in the game's script, and
 *  a readable label for one. */
export interface GameLines { pick: (done: (id: string, expect: string) => void) => void; label: (id: string) => string }

export interface ChoiceOption {
  id: string;
  menu: string;          // button text
  text: string;          // what the player character then says (optional)
  cond: string;          // shown only when true (optional)
  effects: string;       // run when chosen (optional)
  once?: boolean;        // hidden after it has been picked once
  leave?: boolean;       // in a repeating menu: goes on with the story instead of back to the menu
  action?: boolean;      // an action, not words: said by the story's italic player character (shown in italics)
  body: Block[];
}

export type Anchor = { mode: 'with' | 'before' | 'after'; fragment: string };
/** The order of a scene within its step (kit/SceneOrder.json): it opens only once the scenes `after` names are done,
 *  the scenes `before` names wait until it is done, and it can hold the war table until it is done. A name may be a
 *  conversation of the mod: it stands for every time that conversation comes up. The end of the turn needs no order:
 *  it always waits until every scene of a mod is done (`blocksTurnEnd` was that choice in older projects; it is
 *  read as "no" and changes nothing). */
export interface Order { after: string[]; before: string[]; blocksWar: boolean; /** Older projects only; no effect. */ blocksTurnEnd?: boolean }
export const newOrder = (): Order => ({ after: [], before: [], blocksWar: false });
export const hasOrder = (o: Order | null | undefined): o is Order => !!o && !!(o.after.some(x => x.trim()) || o.before.some(x => x.trim()) || o.blocksWar);

export interface Conversation {
  key: string;           // NameInDatabase, unique in the game
  autoKey?: boolean;     // false once the writer edits the internal name; until then it follows the title
  title: string;
  subtitle: string;
  /** TypeString: Administration, Personal, Work, ... (lib/kinds.ts); "Narration" (kinds.ts NARRATION): a narration
   *  event, compiled as the game's NarrationData. */
  type: string;
  /** A narration event's heading at the top of its panel, as the game writes it ("Place|Second line"): every line not
   *  spoken by the player that has none of its own gets it. Conversations don't use it. */
  heading?: string;
  token: string;         // map token the conversation sits on
  placement: Anchor | null;
  condition: string;     // story fragment condition (optional)
  onBegin: string;
  onEnd: string;
  /** The music it plays (lib/music.ts): 'auto' the usual track of the game's conversations of its kind (new
   *  conversations), 'keep' (or no field, as in older projects) none of its own, the map's music goes on, 'silence', or a track the game's scenes play. */
  music?: string;
  body: Block[];
  /** Its order within its step (optional). */
  order?: Order | null;
  /** Shared sections that steps of the conversation continue at. */
  sections: Section[];
  /** Other times it comes up (a council every war turn): each with its own title, place in the story, map place and
   *  rule, playing the same lines. Compiled as more scenes of the game that open the one dialogue, as the game's own
   *  scenes sometimes do. */
  repeats?: Repeat[];
}

/** One more time a conversation comes up (Conversation.repeats). */
export interface Repeat { key: string; title: string; subtitle: string; placement: Anchor | null; token: string; condition: string }
export const newRepeat = (key: string, c: Conversation): Repeat => ({ key, title: c.title, subtitle: c.subtitle, placement: null, token: c.token, condition: '' });
/** The internal names of a conversation's scenes: its own and those of its repeats. */
export const sceneKeys = (c: Conversation): string[] => [c.key, ...(c.repeats ?? []).map(r => r.key)];

/**
 * Any content other than a conversation: a decision, decree, news article, ... Its fields depend on its type, and the
 * type's schema (lib/types) lists them, makes new ones, checks and compiles them.
 */
export interface Item {
  id: string;            // stable, for links in the editor; never shown or compiled
  type: string;          // the schema's id: "decision", "decree", ...
  key: string;           // NameInDatabase, unique in the game
  autoKey?: boolean;     // the internal name follows the title until the writer edits it
  title: string;
  [field: string]: any;
}

export interface Mod {
  format: 1;
  id: string;
  name: string;
  version: string;
  description: string;
  pack: string;          // StoryPack_Rizia, StoryPack_Main, ...
  idSeed: string;        // 4 hex digits that start every generated node id
  variables: Variable[];
  conversations: Conversation[];
  items: Item[];
  /** Uploaded PNG pictures (lib/images.ts), used by picture fields as "mod:<id>/<name>". */
  images: ModImage[];
  /** Translations into the game's other languages (lib/translations.ts): language → English text → translation. */
  lang?: Record<string, Record<string, string>>;
  /** Uploaded music and sounds (lib/audio.ts), played as "mod:<id>/<name>". A project without any has none. */
  audio?: ModAudio[];
  /** C# the game compiles when it starts (lib/code.ts, docs/code.md): code/<path> in the mod folder. A project without
   *  any has none. */
  code?: CodeFile[];
  /** The library DLLs (code/*.dll) the mod's folder or zip had when it was opened here: the editor doesn't carry them,
   *  so the Code page reminds the writer to keep them in the game folder. */
  codeDlls?: string[];
  /** Files the mod's folder or zip had when it was opened here that the editor can't turn back into what it edits: all
   *  of a mod made without the editor (its mod.json, no project file), such as data/ written by hand, or those added by
   *  hand beside a project's own. They stay in the game folder; the download doesn't hold them. */
  handFiles?: string[];
}

export interface ModImage { name: string; w: number; h: number; /** the PNG file, base64 */ data: string }
export interface ModAudio {
  name: string; ext: 'ogg' | 'wav'; channels: number; rate: number; secs: number; bytes: number;
  /** the file, base64 */
  data: string;
}

/** The variable set a mod's own variables live in, from its id: "hugo-visits" -> "HugoVisits". */
export function modSet(mod: { id: string }): string {
  const s = mod.id.replace(/[^A-Za-z0-9]+(.)?/g, (_, c) => (c ?? '').toUpperCase()).replace(/^./, c => c.toUpperCase());
  return /^[A-Za-z_]/.test(s) ? s : 'Mod' + s;
}

/** A folder name from a mod's name: "Hugo’s Secrets" -> "hugos-secrets"; empty when the name has no letters or digits. */
export function folderFor(name: string): string {
  return name.normalize('NFKD').replace(/[\u0300-\u036f’'`]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60);
}

/** The folder name is still the editor's own: the new mod's "my-mod", or the one made from the mod's name. */
export const folderIsAuto = (mod: { id: string; name: string }) => mod.id === 'my-mod' || mod.id === folderFor(mod.name);

/** What is named after the folder, so that renaming the folder would cut it off: memory items (declared, or used by a
 *  rule, a change or any other text of the mod, under the mod's set, e.g. "MyMod.MetHugo"), pictures ("mod:my-mod/x") and
 *  music and sounds (the same). */
export function folderTies(mod: Mod): { memory: string[]; pictures: number; audio: number } {
  const set = modSet(mod), memory = new Set<string>();
  const re = new RegExp(`(?<![A-Za-z0-9_.])${set}\\.[A-Za-z_][A-Za-z0-9_]*`, 'g');
  const walk = (v: unknown) => {
    if (typeof v === 'string') { for (const m of v.matchAll(re)) memory.add(m[0]); }
    else if (Array.isArray(v)) v.forEach(walk);
    else if (v && typeof v === 'object') Object.values(v).forEach(walk);
  };
  walk([mod.variables, mod.conversations, mod.items, (mod.code ?? []).map(f => f.text)]);
  return { memory: [...memory].sort(), pictures: mod.images?.length ?? 0, audio: mod.audio?.length ?? 0 };
}

/** A new name for the mod. Its folder name follows while it is the editor's own and nothing is named after it yet;
 *  returns whether it followed. Memory items keep their names, so a folder with ties stays as it is. */
export function renameMod(mod: Mod, name: string): boolean {
  const follow = folderIsAuto(mod) && !hasTies(mod);
  mod.name = name;
  if (follow) mod.id = folderFor(name) || 'my-mod';
  return follow;
}
const hasTies = (mod: Mod) => { const t = folderTies(mod); return t.memory.length > 0 || t.pictures > 0 || t.audio > 0; };

let counter = 0;
export function uid(): string {
  counter = (counter + 1) % 0xffff;
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 7) + counter.toString(36);
}

export function newMod(pack = 'StoryPack_Rizia'): Mod {
  const seed = Math.floor(Math.random() * 0xffff).toString(16).toUpperCase().padStart(4, '0');
  return {
    format: 1, id: 'my-mod', name: 'My mod', version: '0.1.0', description: '', pack, idSeed: seed,
    variables: [], conversations: [], items: [], images: [],
  };
}

/** An internal name from a title: "An Evening Visit" in mod "hugo-visits" -> "HugoVisits_AnEveningVisit". */
export function keyFor(mod: { id: string }, title: string, fallback = 'Conversation'): string {
  const words = title.normalize('NFKD').replace(/[^A-Za-z0-9 ]+/g, ' ').trim().split(/\s+/).filter(Boolean);
  const body = words.map(w => w[0].toUpperCase() + w.slice(1)).join('') || fallback;
  return `${modSet(mod)}_${body}`.slice(0, 80);
}

/** The part of an internal name after the mod's prefix: "HugoVisits_BuildRoads" -> "BuildRoads". */
export function keyBody(mod: { id: string }, key: string): string {
  const p = modSet(mod) + '_';
  return key.startsWith(p) && key.length > p.length ? key.slice(p.length) : key;
}

/** The yes/no memory item that makes a decree available ("made available by a change elsewhere"). */
export function decreeFlag(mod: { id: string }, key: string): string {
  return `${modSet(mod)}.DecreeAvailable_${keyBody(mod, key)}`;
}

/** Every internal name the mod uses (conversations and items), so a new one can be kept unique. */
export function usedKeys(mod: Mod, except?: object): Set<string> {
  return new Set([...mod.conversations.flatMap(c => [...(c !== except ? [c.key] : []), ...(c.repeats ?? []).filter(r => r !== except).map(r => r.key)]), ...mod.items.filter(i => i !== except).map(i => i.key)]);
}

/** A unique internal name for a title, numbered when another conversation or item already has it. */
export function uniqueKey(mod: Mod, title: string, fallback: string, except?: object): string {
  const used = usedKeys(mod, except), base = keyFor(mod, title, fallback);
  let key = base, n = 2;
  while (used.has(key)) key = base + n++;
  return key;
}

export function newConversation(key: string, type = 'Administration'): Conversation {
  const narration = type === 'Narration';
  return {
    key, autoKey: true, title: narration ? 'New narration event' : 'New conversation', subtitle: '', type, token: '', placement: null,
    condition: '', onBegin: '', onEnd: '', music: MUSIC_USUAL,
    // a narration event is told by the Narrator, as the game's own are
    body: [{ t: 'line', id: uid(), speaker: narration ? 'Narrator' : '', text: '' }], sections: [],
    ...(narration ? { heading: '' } : {}),
  };
}

export const newLine = (speaker = ''): Block => ({ t: 'line', id: uid(), speaker, text: '' });
export const newChoice = (): Block => ({ t: 'choice', id: uid(), options: [newOption(), newOption()] });
export const newOption = (): ChoiceOption => ({ id: uid(), menu: '', text: '', cond: '', effects: '', body: [] });
export const newIf = (): Block => ({ t: 'if', id: uid(), cond: '', then: [], else: [] });
export const newSet = (): Block => ({ t: 'set', id: uid(), code: '' });
export const newEnd = (): Block => ({ t: 'end', id: uid() });
export const newGoto = (to = ''): Block => ({ t: 'goto', id: uid(), to });
export const newSection = (name: string, body: Block[] = []): Section => ({ id: uid(), name, body });

/** Every block list of a conversation's script: the main body, then each shared section's. */
export function scriptLists(c: { body: Block[]; sections?: Section[] }): Block[][] {
  return [c.body, ...(c.sections ?? []).map(s => s.body)];
}
/** Calls f on every block of the lists, depth first (inside "only if" branches and choice options too). */
export function eachBlock(lists: Block[][], f: (b: Block) => void) {
  const walk = (bs: Block[]) => { for (const b of bs) {
    f(b);
    if (b.t === 'if') { walk(b.then); walk(b.else); }
    else if (b.t === 'choice') for (const o of b.options) walk(o.body);
  } };
  lists.forEach(walk);
}

/** Brings a whole project up to date after its items are (a change that moves content between items); registered by
 *  lib/types. */
export const modMigrators: ((mod: any) => void)[] = [];

/** Fills an item's missing fields with its type's defaults; registered by lib/types for each type. */
export const itemMigrators: Record<string, (item: any) => void> = {};

/**
 * Brings a project saved or exported by an older editor up to the current shape, in place: fills fields added
 * since (missing text becomes "", missing lists []), and keeps internal names the writer typed before `autoKey`
 * existed from being overwritten by the next title edit.
 */
/** A saved scene order, made whole (or dropped when it isn't one). */
function fixOrder(o: any) {
  if (o.order == null) return;
  if (typeof o.order !== 'object') { o.order = null; return; }
  // Older projects named one scene each (a text); now each names a list.
  for (const k of ['after', 'before'] as const) {
    const v = o.order[k];
    o.order[k] = typeof v === 'string' ? (v.trim() ? [v.trim()] : []) : Array.isArray(v) ? v.filter((x: unknown) => typeof x === 'string') : [];
  }
  o.order.blocksWar = o.order.blocksWar === true;
  // "Can't end the turn until it is done" is the rule for every scene of a mod now: an older project's choice is
  // kept as "no" (the file reads as before; it changes nothing either way).
  if ('blocksTurnEnd' in o.order) o.order.blocksTurnEnd = false;
}

export function migrateMod(m: any): Mod {
  const base = newMod();
  if (!m || typeof m !== 'object') return base;
  const str = (o: any, k: string, d = '') => { if (typeof o[k] !== 'string') o[k] = o[k] == null ? d : String(o[k]); };
  const list = (o: any, k: string) => { if (!Array.isArray(o[k])) o[k] = []; return o[k] as any[]; };
  for (const k of ['id', 'name', 'version', 'description', 'pack'] as const) str(m, k, base[k]);
  if (m.format == null) m.format = 1;
  if (typeof m.idSeed !== 'string' || !/^[0-9A-Fa-f]{4}$/.test(m.idSeed)) m.idSeed = base.idSeed;
  m.images = list(m, 'images').filter((i: any) => i && typeof i.name === 'string' && /^[A-Za-z0-9_-]+$/.test(i.name))
    .map((i: any) => ({ name: i.name, w: Number(i.w) || 0, h: Number(i.h) || 0, data: typeof i.data === 'string' ? i.data : '' }));
  if (m.audio != null) {
    const seen = new Set<string>();
    m.audio = list(m, 'audio').filter((a: any) => a && typeof a.name === 'string' && /^[A-Za-z0-9_-]+$/.test(a.name) && !seen.has(a.name) && seen.add(a.name))
      .map((a: any) => ({ name: a.name, ext: a.ext === 'wav' ? 'wav' : 'ogg', channels: Number(a.channels) || 0, rate: Number(a.rate) || 0, secs: Number(a.secs) || 0,
        bytes: Number(a.bytes) || 0, data: typeof a.data === 'string' ? a.data : '' }));
  }
  if (m.code != null) {
    m.code = list(m, 'code').filter((f: any) => f && typeof f === 'object' && typeof f.path === 'string')
      .map((f: any) => ({ path: cleanCodePath(f.path), text: typeof f.text === 'string' ? f.text : '' }));
  }
  if (m.codeDlls != null) m.codeDlls = list(m, 'codeDlls').filter((d: any) => typeof d === 'string' && d);
  if (m.handFiles != null) m.handFiles = list(m, 'handFiles').filter((d: any) => typeof d === 'string' && d);
  // Entries that aren't objects (a null a hand edit left, say) are dropped: everything after reads their fields.
  const objects = (o: any, k: string) => (o[k] = list(o, k).filter((x: any) => x && typeof x === 'object' && !Array.isArray(x)));
  for (const v of objects(m, 'variables')) {
    str(v, 'name'); str(v, 'type', 'Boolean'); str(v, 'description');
    if (v.value == null) v.value = v.type === 'Boolean' ? 'False' : v.type === 'Integer' ? '0' : '';
    else v.value = String(v.value);
  }
  const blocks = (o: any, k: string) => {
    for (const b of objects(o, k)) {
      str(b, 'id', uid());
      if (b.t === 'line') { str(b, 'speaker'); str(b, 'text'); }
      else if (b.t === 'set') str(b, 'code');
      else if (b.t === 'goto') { str(b, 'to'); if (b.expect != null && typeof b.expect !== 'string') b.expect = String(b.expect); }
      else if (b.t === 'if') { str(b, 'cond'); blocks(b, 'then'); blocks(b, 'else'); }
      else if (b.t === 'choice') for (const o of objects(b, 'options')) {
        str(o, 'id', uid()); for (const k of ['menu', 'text', 'cond', 'effects']) str(o, k);
        blocks(o, 'body');
      }
    }
  };
  // Items of every other type; each type fills in its own fields (lib/types). Unknown types are kept as they are.
  m.items = list(m, 'items').filter((it: any) => it && typeof it === 'object');
  for (const it of m.items) {
    str(it, 'id', uid()); str(it, 'type'); str(it, 'key'); str(it, 'title');
    if (typeof it.autoKey !== 'boolean') it.autoKey = false;
    itemMigrators[it.type]?.(it);
    // A map paint's `order` is its drawn order (a number), not a scene order.
    if (it.type !== 'mappaint') fixOrder(it);
  }
  for (const c of objects(m, 'conversations')) {
    for (const k of ['key', 'title', 'subtitle', 'token', 'condition', 'onBegin', 'onEnd']) str(c, k);
    str(c, 'type', 'Administration');
    // A conversation saved before the music field plays none of its own, as before (no field: MUSIC_KEEP).
    if (c.music != null && typeof c.music !== 'string') c.music = MUSIC_KEEP;
    if (c.heading != null && typeof c.heading !== 'string') c.heading = String(c.heading);
    if (!c.placement || typeof c.placement.fragment !== 'string') c.placement = null;
    blocks(c, 'body');
    for (const x of objects(c, 'sections')) { str(x, 'id', uid()); str(x, 'name', 'Section'); blocks(x, 'body'); }
    objects(c, 'repeats');
    for (const r of c.repeats) {
      for (const k of ['key', 'title', 'subtitle', 'token', 'condition']) str(r, k);
      if (!r.placement || typeof r.placement.fragment !== 'string') r.placement = null;
    }
    if (typeof c.autoKey !== 'boolean') c.autoKey = c.key === keyFor(m, c.title);
    fixOrder(c);
  }
  for (const f of modMigrators) f(m);
  return m as Mod;
}
