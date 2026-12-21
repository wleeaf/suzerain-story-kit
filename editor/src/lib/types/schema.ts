// Content types. Every kind of content a mod holds besides conversations (decisions, decrees, news, ...) is defined
// once, by a schema: its fields with their kinds (the form is drawn from them), its defaults, a check that gives
// plain-language problems, and a compiler that writes the game's own records. The sidebar, the form, the problems
// list, search and the project file all read the schemas, so a new type is one new file in this folder.
import type { GameIndex, IndexEntity } from '../gameindex.ts';
import type { Anchor, Item, Mod, VarType } from '../model.ts';
import type { BlockSeq, FlowGraph, MakeNode } from '../compile.ts';
import { dxFiles, type DxEntity, type DxFile } from '../dialogue.ts';
import type { WarIndex } from '../warindex.ts';
import type { SharedRules } from '../expr.ts';
import { recordLabel, rxEntry, rxFiles, rxRecord } from '../records.ts';

export interface Option { value: string; label?: string; detail?: string }
/** Choices for a picker, from the game index and the mod. `parent`: for a field of a list row, the item (or row) the
 *  list belongs to (the decision whose option a row changes). */
export type Source = (ix: GameIndex | null, mod: Mod, item?: Item, parent?: Item) => Option[];

interface FieldBase {
  key: string;
  label: string;
  /** One line under the field, in plain words. */
  hint: string;
  /** Shown only when this is true (a severity only for situations, say). */
  show?: (item: Item) => boolean;
}
export type Field =
  | FieldBase & { kind: 'text' | 'longtext'; placeholder?: string; rows?: number; /** a #rrggbb colour: a colour picker beside the box */ swatch?: boolean;
      /** names or sums the editor works with, not words the player reads (a rename rewrites names in it, lib/refs.ts) */ code?: boolean }
  | FieldBase & { kind: 'number'; min?: number; max?: number; placeholder?: string; blank?: boolean; step?: number }
  | FieldBase & { kind: 'yesno' }
  /** An uploaded picture of the mod (lib/images.ts), stored by name; `fit` is the size the game shows it at. */
  | FieldBase & { kind: 'image'; fit?: import('../images.ts').ImageFit; empty?: string }
  | FieldBase & { kind: 'select'; options: [string, string][] }
  | FieldBase & { kind: 'pick'; source: Source; placeholder?: string }
  | FieldBase & { kind: 'rule'; empty?: string }
  | FieldBase & { kind: 'changes'; empty?: string }
  /** A memory item (of one kind) from the mod or the game, with a button that makes a new one for this item. */
  | FieldBase & { kind: 'memory'; varType: VarType | ((item: Item) => VarType | undefined); make: (mod: Mod, item: Item) => { name: string; description: string } }
  /** A list of sub-items, each with its own fields. */
  | FieldBase & { kind: 'list'; fields: Field[]; addLabel: string; itemLabel: string; make: () => any; min?: number }
  /** "When and where": the moment in the turn schedule (or "opened by a change"), the map place and a rule. */
  | FieldBase & { kind: 'placement'; openedBy?: string; word?: string }
  /** A war operation's board, drawn on the Pales war map from the war index (item.board). */
  | FieldBase & { kind: 'warboard' }
  | FieldBase & { kind: 'warmap' }
  /** A map paint's preview: its region picture with the parts ticked painted and the band. */
  | FieldBase & { kind: 'mappaint' }
  /** The decree panel's councillors, one row each. */
  | FieldBase & { kind: 'reactions' }
  /** A game conversation as a script, with the edits attached to its lines (game conversation edits). */
  | FieldBase & { kind: 'convedits' }
  /** One of the game's own records (from the dialogue index), of the files given; picking it notes the fingerprints
   *  of its texts in item.expects. */
  | FieldBase & { kind: 'gamepick'; files: string[]; placeholder?: string }
  /** One of the game's records from the records index (lib/records.ts), of the files given (or the `source`'s
   *  choices); stored by its internal name. Picking it calls the type's `picked`, which notes the fingerprints of what
   *  the item will change. */
  | FieldBase & { kind: 'recpick'; files: string[]; source?: Source; placeholder?: string }
  /** Fields of one of the game's records as the game has them, from the records index (shown only, never copied into
   *  the mod); marked when the game changed one since it was picked (item.expects, keys from types/gamerec.ts). */
  | FieldBase & { kind: 'recshow'; at: (item: Item, parent?: Item) => RecShowAt | null; empty?: string }
  /** Any record of the game, from the records index (lib/records.ts): its file, the record, and the changes to it
   *  (types/recordedit.ts, components/RecordEdit.svelte). */
  | FieldBase & { kind: 'recordedit' }
  /** The game's own value of a field of the picked record, shown as the game has it (never copied into the mod). */
  | FieldBase & { kind: 'original'; path: (item: Item) => string }
  /** A read-only list worked out from the item and the game (the rows of a game instruction a gate takes, say):
   *  each row a text, marked when `on`; `empty` when there are none. */
  | FieldBase & { kind: 'preview'; rows: (item: Item, ix: GameIndex | null, mod: Mod) => { text: string; on?: boolean }[]; empty: string };

export interface Part { title: string; fields: Field[]; advanced?: boolean }

/** What a 'recshow' field shows: fields of one game record; `word` names a list's element in the labels ("row 2’s
 *  rule"; default "option"), `names` overrides a field's plain word. */
export interface RecShowAt { file: string; name: string; paths: string[]; word?: string; names?: Record<string, string> }

export interface ContentType {
  id: string;
  label: string;          // "decision"
  plural: string;         // "Decisions"
  icon: string;           // a short mark for the sidebar
  formNo: string;         // the printed form number
  formName: string;       // the printed form name
  help: string;           // a paragraph at the top of the form
  title: { label: string; hint: string; placeholder: string; fresh: string };
  /** The word used in internal names when the title has none ("Decision"). */
  keyWord: string;
  parts: Part[];
  /** Every field besides id, type, key and title, with its starting value. */
  defaults: () => Record<string, any>;
  /** Memory items the editor makes for an item (its "published" flag, its amount, ...). `from` starts one with a text
   *  of the game's (the runtime's "$valueFrom"), so the mod never holds a copy of it. */
  /** `war`: the war index the mod is compiled against (else the one the editor has loaded). */
  memory?: (item: Item, mod: Mod, war?: WarIndex | null) => { name: string; type: VarType; value: string; description: string; from?: { file: string; name: string; field: string; expect?: string } }[];
  check: (item: Item, ctx: Ctx) => void;
  compile: (item: Item, ctx: Ctx) => void;
  /** A short line for the overview list. */
  summary?: (item: Item, ix: GameIndex | null, mod: Mod) => string;
  /** Where the player finds it in the game, and when (the Test page's list). */
  where?: (item: Item) => { where: string; when?: string };
  /** Can be placed in the turn schedule (other items can be placed next to it). */
  placeable?: boolean;
  /** Internal names this item opens or shows by itself (a war's reports and event scenes), so they don't count as
   *  "never comes up". */
  opens?: (item: Item, mod: Mod) => string[];
  /** A game record's edit: where the game's own text of a field is, so a field with versions (or made of parts) whose
   *  own text is empty shows the game's text while no version holds (read by the runtime's "$valueFrom", never copied). */
  gameText?: (item: Item, key: string) => { file: string; name: string; field: string; expect?: string } | null;
  /** A separator put before a field's text when it isn't empty ("\n\n" before a paragraph added to a game's text). */
  textLead?: (item: Item, key: string) => string;
  /** The item puts its texts' versions and parts together itself (a text written the day the game shows it), so the
   *  editor makes no memory items or instructions for them. */
  ownsText?: (item: Item) => boolean;
  /** A "recpick" field was picked (or the writer clicked "It still fits"): note in item.expects the fingerprints of
   *  the game's records the item changes, as they are now. */
  picked?: (item: Item, key: string, pack: string) => void;
  /** Brings an item saved by an older editor up to date, after the defaults are filled in. */
  migrate?: (item: any) => void;
}

/** What a type's check and compiler get: the mod, the game, and ways to write records and report problems. */
export interface Ctx {
  mod: Mod;
  ix: GameIndex;
  pack: string;
  storyName: string;
  /** The story's entity path prefix ("Rizia", "Stories/NeutralLens"). */
  prefix: string;
  /** The mod's own value set ("HugoVisits"). */
  set: string;
  /** A deterministic record id from a stable path. */
  id: (path: string) => string;
  /** last: a conditional instruction checked after every other of the mod's (true: with the texts written once, last of
   *  all; 'kept': before them, the copies an operation keeps for each phase). */
  add: (file: string, record: any, last?: boolean | 'kept') => void;
  /** Adds values (names, or whole rows) to a list of a game record, by "$patch" + "$append" (merged per record). */
  append: (file: string, name: string, group: string, field: string, values: any[]) => void;
  /** The scene order of a story fragment of the mod (kit/SceneOrder.json); checks the scenes it names. */
  order: (key: string, order: import('../model.ts').Order | null | undefined, self?: string[]) => void;
  err: (text: string) => void;
  warn: (text: string) => void;
  checkExpr: (where: string, src: string, kind: 'condition' | 'instruction') => void;
  /** The common fields of a new entity record, in the game's order. */
  entity: (key: string, groups: Record<string, any>, path: string) => any;
  /** Places a story fragment in the turn schedule (like a conversation). */
  place: (key: string, anchor: Anchor | null) => void;
  /** Runs an instruction once, at the start of the first step where the rule holds (a ConditionalInstructionData). */
  /** Runs `instruction` once, at the end of the first step in which `rule` holds; `done` is a memory item the
   *  instruction itself sets (a news or report flag), which keeps it from running again. */
  autoRun: (name: string, rule: string, instruction: string, done: string) => void;
  /** Internal names that some change in the mod opens, publishes or makes available. */
  opened: Set<string>;
  /** The dialogue index of the mod's story (lib/dialogue.ts), or null when it isn't connected. */
  dx: DxFile | null;
  /** The block compiler of conversations, for lines an edit adds to a game conversation. */
  blocks: (key: string, mk: MakeNode, end: () => string, scope?: import('../compile.ts').SectionScope) => BlockSeq;
  /** The story's player character. */
  player: IndexEntity | undefined;
  /** The story's player character for actions (said in italics), when it has one. */
  actor: IndexEntity | undefined;
  /** Why a character can't speak a new line in this story (null when it can). */
  speakerProblem: (id: string) => string | null;
  /** Keeps a flow graph for the preview ("edit:<key>"). */
  graph: (key: string, g: FlowGraph) => void;
  /** The war index (lib/warindex.ts), or null when it isn't connected. */
  war: WarIndex | null;
  /** Adds an item to a kit file (kit/<type>.json, read by the runtime). */
  kit: (type: string, item: any) => void;
  /** Reserves an extra internal name an item makes (a war's phases): reports a clash with the game or the mod. */
  claim: (name: string) => void;
  /** The game key ("mod:<id>/<name>") of an uploaded picture, '' for none; reports a missing one (`what` says where). */
  image: (name: string, what: string) => string;
  /** An uploaded picture with its file (the pictures of `mod` here carry none), or undefined. */
  picture: (name: string) => import('../model.ts').ModImage | undefined;
  /** A rule as a Lua expression (memory items as Variable["…"], the game's enum values in quotes). */
  luaRule: (src: string) => string;
  /** Many rules of one piece of Lua, with the tests they share written once (a text made of parts). */
  luaRules: (rules: string[], name?: string) => SharedRules;
  /** The type of a memory item: the game's, the mod's story memory, or one the editor makes; undefined when unknown. */
  memType: (name: string) => VarType | undefined;
  /** Adds an operation to the story's "$turns" (a new turn of the mod, a game turn's new card: types/turn.ts). */
  turns: (op: any) => void;
  /** Adds a "code" operation to the story's "$steps" (the game's own turn and step code: types/turncode.ts). */
  steps: (op: any) => void;
  /** Notes that the mod uses something only a newer Story Kit has (Compiled.uses, read by lib/kitversion.ts). */
  use: (feature: string) => void;
}

// --- Closed vocabularies: C# enums in Suzerain.Data (4.0); the game only accepts these names. ---
export const DECREE_CATEGORIES: [string, string][] = [['Order', 'Order'], ['Economy', 'Economy'], ['Welfare', 'Welfare'], ['Trade', 'Trade'], ['Construction', 'Construction'], ['Religion', 'Religion']];
export const OVERVIEW_CATEGORIES: [string, string][] = [['Military', 'Military'], ['Law', 'Law'], ['Economy', 'Economy'], ['Welfare', 'Welfare'], ['Order', 'Order'], ['Diplomacy', 'Diplomacy']];
export const SEVERITIES: [string, string][] = [['Low', 'Low'], ['Medium', 'Medium'], ['High', 'High']];
export const REPORT_KINDS: [string, string][] = [['Default', 'Report'], ['Letter', 'Letter']];
export const APPROVALS: [string, string][] = [['1', 'Approves'], ['0', 'Neutral'], ['-1', 'Disapproves']];

// --- Helpers for sources and compilers ---

/** Entities of a file that belong to a story (or to every story). */
export function ofStory(ix: GameIndex | null, file: string, pack: string): IndexEntity[] {
  return (ix?.entities[file] ?? []).filter(e => !e.wip && (!e.packs || e.packs.length === 0 || e.packs.includes(pack)));
}
/** "Newspaper_RoyalHerald" -> "Royal Herald"; "SharedNewspaper_Geopolitico" -> "Geopolitico". */
export function readable(name: string): string {
  return name.replace(/^[A-Za-z]*Newspaper_/, '').replace(/^DecreeApproval_/, '').replace(/_/g, ' ')
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/\s+/g, ' ').trim();
}
const lastPart = (path?: string) => path?.split('/').at(-1) ?? '';

/** The dialogue index the editor has for a story (loaded by the Setup page; empty in tests). */
export const dxOf = (pack: string): DxFile | null => dxFiles[pack] ?? null;
/** Files whose texts the dialogue index doesn't list, read from the story's records index instead (lib/records.ts). */
export const RX_TEXT_FILES = ['BillData'];
const fromRx = new WeakMap<object, DxEntity>();
/** A record of the records index in the dialogue index's shape: its groups' fields as "Group.Field". */
function rxAsDx(file: string, rec: Record<string, any>): DxEntity {
  let e = fromRx.get(rec);
  if (!e) {
    const fields: Record<string, unknown> = {};
    for (const [g, v] of Object.entries(rec)) if (g.endsWith('Properties') && v && typeof v === 'object' && !Array.isArray(v))
      for (const [k, x] of Object.entries(v)) fields[`${g}.${k}`] = x;
    e = { file, name: String(rec.NameInDatabase ?? ''), fields };
    fromRx.set(rec, e);
  }
  return e;
}
/** A game record from the dialogue index, by "File/Name" (a bill from the story's records index). */
export function gameRecord(dx: DxFile | null, ref: string): DxEntity | undefined {
  const i = ref.indexOf('/');
  if (i < 0) return undefined;
  const file = ref.slice(0, i), name = ref.slice(i + 1);
  const hit = dx?.entities.find(e => e.file === file && e.name === name);
  if (hit || !dx || !RX_TEXT_FILES.includes(file)) return hit;
  const rec = rxRecord(rxFiles[dx.pack], file, name);
  return rec ? rxAsDx(file, rec) : undefined;
}
/** What the game's files are called in plain words. */
export const GAME_FILES: Record<string, string> = {
  NewsData: 'News article', ReportData: 'Report', DecisionData: 'Decision', SituationData: 'Situation', PolicyData: 'Policy',
  JournalEntryData: 'Journal entry', CodexEntryData: 'Codex entry', DecreeData: 'Decree', DecreeApprovalData: 'Councillor reaction',
  AssignmentPanelData: 'Assignment panel', AssignmentEntryData: 'Assignment desk', PagedDecisionPanelData: 'Paged choice panel',
  CarouselChoicePageData: 'Choice page', CarouselChoiceOptionData: 'Choice page option', MultipleChoicePageData: 'Multiple-choice page',
  MultipleChoiceOptionData: 'Multiple-choice option', GraphPanelData: 'Graph panel', HUDTextStatData: 'Top-bar rating', HUDStatData: 'Top-bar amount',
  HUDPortraitStatData: 'Portrait meter', HUDPeriodicStatModifierData: 'Top-bar amount line', ConversationData: 'Conversation on the map',
  NarrationData: 'Narration event on the map', MapTokenData: 'Map place', TooltipData: 'Tooltip', TimelineElementData: 'Timeline entry',
  BillData: 'Bill',
};
/** A game record's title for lists: its title or text, shortened. */
export function recordTitle(e: DxEntity): string {
  const f = e.fields;
  const t = Object.entries(f).find(([k, v]) => /\.Title$/.test(k) && typeof v === 'string' && v.trim())?.[1] as string | undefined
    ?? Object.entries(f).find(([k, v]) => /\.Description$/.test(k) && typeof v === 'string' && v.trim())?.[1] as string | undefined;
  const one = (t ?? '').replace(/\{[^}]*\}/g, '…').replace(/\s+/g, ' ').trim();
  return one.length > 70 ? one.slice(0, 68) + '…' : one || readable(e.name);
}

export const sources = {
  places: ((ix, mod) => [
    ...mod.items.filter(i => i.type === 'mapplace').map(i => ({ value: i.key, label: i.title || i.key, detail: 'Your map place' })),
    ...ofStory(ix, 'MapTokenData', mod.pack).map(t => ({ value: t.name, label: t.title ?? t.name, detail: t.path?.split('/').slice(1).join(' › ') }))]) as Source,
  /** The game's map places only (a new map place copies one of them). */
  gamePlaces: ((ix, mod) => ofStory(ix, 'MapTokenData', mod.pack)
    .map(t => ({ value: t.name, label: t.title ?? t.name, detail: t.path?.split('/').slice(1).join(' › ') }))) as Source,
  newspapers: ((ix, mod) => [
    ...mod.items.filter(i => i.type === 'newspaper').map(i => ({ value: i.key, label: i.title || i.key, detail: 'Your newspaper' })),
    ...ofStory(ix, 'NewsCategoryData', mod.pack).map(n => ({ value: n.name, label: readable(n.name), detail: n.packs && n.packs.length > 1 ? 'Shared by several stories' : 'Newspaper' }))]) as Source,
  decreePanels: ((ix, mod) => [...ofStory(ix, 'ReusableDecreesPanelData', mod.pack), ...ofStory(ix, 'OneTimeDecreesPanelData', mod.pack)]
    .map(p => ({ value: p.name, label: p.title ?? p.name, detail: p.path }))) as Source,
  stats: ((ix, mod) => ofStory(ix, 'HUDStatData', mod.pack)
    .map(s => ({ value: s.name, label: s.title ?? s.name, detail: s.statVariable ? `Changes ${s.statVariable}` : s.path }))) as Source,
  /** The game's own records of some files, from the dialogue index: "File/Name". */
  gameRecords: (files: string[]): Source => (_ix, mod) => [
    ...(dxOf(mod.pack)?.entities ?? []).filter(e => files.includes(e.file))
      .map(e => ({ value: `${e.file}/${e.name}`, label: recordTitle(e), detail: `${GAME_FILES[e.file] ?? e.file} · ${e.name}` })),
    // a bill's texts come from the records index (once the dialogue index is connected, as the rest)
    ...(dxOf(mod.pack) ? files.filter(f => RX_TEXT_FILES.includes(f)) : []).flatMap(f => (rxEntry(rxFiles[mod.pack], f)?.records ?? []).filter(r => !r.IsWIP)
      .map(r => ({ value: `${f}/${r.NameInDatabase}`, label: recordLabel(r) || String(r.NameInDatabase), detail: `${GAME_FILES[f] ?? f} · ${r.NameInDatabase}` }))),
  ],
};

/** The councillors who react to decrees in a story, with their character's name. */
export function councillors(ix: GameIndex | null, pack: string): { name: string; character: string; path: string }[] {
  return ofStory(ix, 'DecreeApprovalCharacterData', pack)
    .map(c => ({ name: c.name, character: c.character || lastPart(c.path) || readable(c.name), path: c.path ?? '' }));
}

/** The flags and amounts the editor makes for items: hidden memory items in the mod's own value set. */
export const flagName = (set: string, kind: string, body: string) => `${set}.${kind}_${body}`;

/** Joins rules with "and", keeping each one whole. */
export function allOf(...rules: string[]): string {
  const r = rules.map(x => x.trim()).filter(Boolean);
  return r.length <= 1 ? (r[0] ?? '') : r.map(x => /\|\||&&/.test(x) ? `(${x})` : x).join(' && ');
}

/** Whether a long text of an item is made of parts (textvariants.ts): its own text is then not used. */
export const madeOfParts = (it: Record<string, any>, key: string): boolean => (it.assembly?.[key]?.parts?.length ?? 0) > 0;
