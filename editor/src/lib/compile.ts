// Compiles the authoring model into the game's own database records (the files the runtime merges).
import { type Anchor, type Block, type ChoiceOption, type Conversation, type Mod, type Section, type VarType, migrateMod, modSet, decreeFlag, hasOrder, sceneKeys } from './model.ts';
import type { DxFile } from './dialogue.ts';
import { type GameIndex, FRAGMENT_TYPES, packDef, packRoot, playerOf, actionPlayerOf, scheduleOf } from './gameindex.ts';
import { parse, changesHaveIf, gameForm, toLua, exprLua, sharedRules, show, neverTaken, repeatedChoices, fallbackRepeats, canHold, refs, type Node as ExprNode } from './expr.ts';
import { typeById } from './types/index.ts';
import type { Ctx } from './types/schema.ts';
import type { WarIndex } from './warindex.ts';
import { ACTIONS, gameAudio, isCue, parseChanges } from './rules.ts';
import { OLD_ROWS, OPENS, checkCall, type CallLookups } from './luafns.ts';
import { MUSIC_USUAL, conversationTrack, musicInstruction } from './music.ts';
import { isNarration, joinHeading, splitHeading } from './kinds.ts';
import { requiredKit } from './kitversion.ts';
import { langFiles, languageName, modTexts } from './translations.ts';
import { fitProblem, imageKey, sameFile } from './images.ts';
import { AUDIO_USE, LOOP_SUFFIX, WARN_AUDIO_BYTES, megabytes, withoutFiles } from './audio.ts';
import { withModUnits } from './types/unittype.ts';
import { bypassLast, editIndex, movesFirst } from './types/convedit.ts';
import { parseTurnAnchor } from './types/turn.ts';
import { hash48, withModCharacters } from './ids.ts';
import { itemIs, itemType, newRecordFile } from './recordkinds.ts';
import { fileName } from './records.ts';
export { entityId, modCharacters, withModCharacters } from './ids.ts';
import { FORMATS, formatsUsed, partsFields, placeholders, variantFields, variantMemory, withVariants, type TextParts, type TextVariant } from './textvariants.ts';
import { allOf } from './types/schema.ts';
import { CODE_API, checkCode } from './code.ts';

/** A problem; `conv` (a conversation's number), `item` (an item's id) or `code` (a code file's path, '' for the code
 *  as a whole) says what it is about. */
export interface Problem { level: 'error' | 'warning'; text: string; conv?: number; item?: string; code?: string }
export interface Compiled {
  files: Record<string, { items: any[] }>;
  /** Kit files (kit/<Type>.json): what the game keeps outside its database, built by the runtime. */
  kit: Record<string, { format: 1; items: any[] }>;
  manifest: any;
  /** Plain-language problems; errors stop the game from using part of the mod, warnings are worth a look. */
  problems: Problem[];
  errors: string[];
  warnings: string[];
  /** Flow graph per conversation key, for the preview; "edit:<key>" is a game conversation after a mod's edits. */
  graphs: Record<string, FlowGraph>;
  /** The mod's pictures (images/<name>.png): name → the PNG file, base64. */
  images: Record<string, string>;
  /** The mod's music and sounds (audio/<name>.ogg or .wav, lib/audio.ts): name → its kind and the file, base64. */
  audio?: Record<string, { ext: 'ogg' | 'wav'; data: string }>;
  /** The lowest Story Kit the mod needs (also mod.json's "requiresKit"), and what of the mod needs it. */
  requires?: { version: string; because: string[] };
  /** What the compile found the mod using that only some Story Kits have (Ctx.use; lib/kitversion.ts reads it). */
  uses?: string[];
  /** Translations (lang/<Language>.json, lib/translations.ts): language → its file. */
  lang?: Record<string, { texts: any[] }>;
}
export interface FlowNode {
  Id: string; type: string; Parent: string; DisplayName?: string; Text?: string; MenuText?: string; Speaker?: string;
  Expression?: string; IsStartNode: boolean; IsExitNode: boolean; OutputPins: { NextNodeIds: string[] }[];
  Position: { x: number; y: number };
  StageDirections?: string;
  /** A jump's target. */
  Target?: string;
  /** A game node's fingerprint, from the dialogue index (gone once an edit changes the node). */
  f?: string;
  /** A hub a moved line left in its place: it only passes the flow on, and the script doesn't show it. */
  quiet?: boolean;
}
/**
 * A conversation's flow. With `players` (a game conversation from the dialogue index), the preview follows the game's
 * own rules: a line by a player character is a response, containers are entered and left, jumps are followed.
 */
export interface FlowGraph {
  dialogueId: string; start: string; nodes: Record<string, FlowNode>; players?: string[];
  /** For a game conversation after a mod's edits: the nodes edits added, changed or are attached to → the
   *  edits' numbers, the one that made the node what it reads first. */
  edited?: Record<string, number[]>;
}
/** Makes one flow node: its type, id, output pins, fields, and its column (for the canvas position). */
export type MakeNode = (type: string, id: string, pins: string[][], extra: any, depth: number) => string;
/** Compiles a list of blocks (lines, choices, rules, changes, ends) in front of `next`; returns the entry ids. */
export type BlockSeq = ((blocks: Block[], next: string[], depth: number, path: string) => string[]) & {
  /** The shared sections no "Continue at" reached (each compiled once all the same, so its problems are found). */
  unused?: () => Section[];
};
/**
 * The shared sections a block list may continue at. Each section is compiled once, behind a hub (its entry, so a
 * section can be continued at from inside itself), and goes on at `end` when it runs out. `game` accepts a "Continue
 * at" a line of the game conversation being edited (by id and fingerprint) and says why not when it can't.
 */
export interface SectionScope {
  sections: Section[];
  path: string;
  end: () => string[];
  game?: (id: string, expect: string) => string | null;
}

const COLORS: Record<string, { r: number; g: number; b: number }> = {
  FlowDialogueFragment: { r: 0.78, g: 0.89, b: 0.91 }, FlowCondition: { r: 1, g: 0.75, b: 0 },
  FlowInstruction: { r: 0.6, g: 0.8, b: 0.6 }, FlowHub: { r: 0, g: 0, b: 0 }, FlowDialogue: { r: 0.5, g: 0.39, b: 0.64 },
  FlowFragment: { r: 0.5, g: 0.5, b: 0.5 },
};

/** The keys of what changes in the mod open, publish or make available: EnableNews("X") and the other actions, a
 *  decree's flag set to true, and what items open by themselves. An item "shown by a change" whose key is not here
 *  never appears. */
export function openedKeys(mod: Mod, source: Mod = mod): Set<string> {
  const opened = new Set<string>();
  const decreeByFlag = new Map(mod.items.filter(i => i.type === 'decree').map(i => [decreeFlag(mod, i.key), i.key]));
  // Read from the project as the editor holds it (`source`): each conversation and item, kept while it is unchanged.
  // (an older project, which the copy fills in, is read from the copy)
  const same = (a: unknown, b: unknown[]) => Array.isArray(a) && a.length === b.length;
  const from = same(source.conversations, mod.conversations) && same(source.items, mod.items) ? source : mod;
  for (const part of [...from.conversations, ...from.items]) {
    const t = textsOpening(part);
    for (const k of t.opens) opened.add(k);
    for (const f of t.setTrue) { const d = decreeByFlag.get(f); if (d) opened.add(d); }
  }
  for (const it of mod.items) for (const k of typeById(it.type)?.opens?.(it, mod) ?? []) opened.add(k);
  return opened;
}
/** What a conversation's or an item's texts open (EnableNews("X") and the other actions) and set to true. */
const opening = new WeakMap<object, { opens: string[]; setTrue: string[] }>();
function textsOpening(part: object): { opens: string[]; setTrue: string[] } {
  let r = opening.get(part);
  if (r) return r;
  const texts = new Set<string>();
  const walk = (v: unknown) => { if (typeof v === 'string') texts.add(v); else if (Array.isArray(v)) v.forEach(walk); else if (v && typeof v === 'object') Object.values(v).forEach(walk); };
  walk(part);
  const opens: string[] = [], setTrue: string[] = [];
  for (const t of texts) {
    if (t.includes('(')) for (const m of t.matchAll(/\b([A-Za-z]+)\(\s*["']([^"']+)["']\s*\)/g)) if (ACTION_FNS.has(m[1])) opens.push(m[2]);
    // the other functions that open or run one of the mod's items (a conversation, a routine …): their first value
    if (t.includes('(')) for (const m of t.matchAll(/\b([A-Za-z]+)\(\s*["']([^"']+)["']/g)) if (OPENS[m[1]] === 0) opens.push(m[2]);
    if (/=\s*true/.test(t)) for (const m of t.matchAll(/([A-Za-z_]\w*\.[A-Za-z_]\w*)\s*=\s*true/g)) setTrue.push(m[1]);
  }
  r = { opens, setTrue };
  // Kept only for a part that can't change (the editor's worker freezes its copy of the project): a part changed in
  // place would otherwise be read from the memory.
  if (Object.isFrozen(part)) opening.set(part, r);
  return r;
}
// …and the calls (lib/luafns.ts) that show a top-bar stat, open an assignment panel or give a keepsake.
const ACTION_FNS = new Set([...ACTIONS.map(a => a.fn), 'AddHUDSlot', 'AddHUDSlotImmediately', 'ShowAssignmentPanel', 'EnableCollectionItem']);

/**
 * The game runs the instruction nodes that follow a line while that line is shown (Veins FlowRunner: a line's
 * ProcessDialogueFragment runs its stage directions, then RunForcedInstructions runs the instructions after it, to find
 * the choices that follow). So a “Joins the conversation” step between two lines would show the character one line
 * early, and music, a sound or the camera would start one line early. A “change memory” step made only of rows that
 * change the portraits (who is present, a title, a name, a portrait part) or of cues (music, a sound, the camera) is
 * run by the next line instead, in its stage directions, as Sordland's own lines do (PlayMusic, PlaySoundEffect and
 * AddConversant are in the game's stage directions): they happen when that line shows. Anything else in the step (a
 * memory change) keeps it where it is.
 */
export const PORTRAIT_FNS = new Set(['AddConversant', 'RemoveConversant', 'UpdateCharacterTitle', 'UpdateCharacterName', 'SetCustomization']);
export function portraitsOnLines(list: Block[]): Block[] {
  if (!list.some((b, i) => b.t === 'set' && list[i + 1]?.t === 'line')) return list;
  const out: Block[] = [];
  for (let i = 0; i < list.length; i++) {
    const b = list[i], n = list[i + 1];
    if (b.t === 'set' && n?.t === 'line' && b.code.trim()) {
      const rows = parseChanges(b.code);
      if (rows && rows.length && rows.every(r => r.act === 'call' && PORTRAIT_FNS.has(r.fn ?? '') || isCue(r.act))) {
        out.push({ ...n, stage: [b.code.trim(), n.stage?.trim()].filter(Boolean).join('\n'), moved: { code: b.code, stage: n.stage ?? '' } } as Block);
        i++;
        continue;
      }
    }
    out.push(b);
  }
  return out;
}

/**
 * Whether a question menu whose ways out all have a rule still always shows one: their rules can't all fail at once
 * ("Count == 1" and "Count != 1"), or a way out's rule reads only memory items that the menu's own questions set (an
 * exit shown once "Topics >= 1", where every topic adds 1 to Topics and hides itself: while no topic is left to ask,
 * one has been asked).
 */
export function menuAlwaysLeaves(options: ChoiceOption[]): boolean {
  const exits = options.filter(o => o.leave && !o.once);
  if (!exits.length) return false;
  try {
    const nots = exits.map(o => ({ n: 'un', op: '!', a: exprOne(o.cond) }) as ExprNode);
    if (!canHold(nots)) return true;
  } catch { /* a rule that can't be read is reported on its own */ }
  const set = new Set<string>();
  for (const o of options) if (!o.leave) { try { for (const w of refs(o.effects ?? '').writes) set.add(w); } catch { /* reported on its own */ } }
  return exits.some(o => {
    try { const r = refs(o.cond); return r.reads.length > 0 && r.calls.length === 0 && r.reads.every(v => set.has(v)); } catch { return false; }
  });
}
function exprOne(src: string): ExprNode {
  const st = parse(src);
  if (st.length !== 1 || st[0].n === 'assign' || st[0].n === 'if') throw new Error('not one test');
  return st[0];
}

/** What the checks of a rule or of changes need from its text, worked out once per text (see exprFacts). */
interface ExprFacts {
  statements: number; assigns: boolean; ifs: boolean;
  /** Every statement is a change (an assignment, a call, or an "if" of changes). */
  changesOnly: boolean;
  /** How many tests after an "if" (at any depth) are assignments. */
  ifAssigns: number;
  /** The tests of each "if … elseif …" chain, as the editor writes them. */
  chains: string[][];
  /** In the order the tree is read: memory items read or set (v), texts in quotes holding ";" (s), and calls. */
  walk: ({ k: 'v'; name: string } | { k: 's' } | { k: 'c'; fn: string; args: number; lit0: string | null; lit1?: { v: unknown }; nodes: ExprNode[] })[];
}
const factsMemo = new Map<string, ExprFacts>();
/** Throws when the text can't be read. */
function exprFacts(src: string): ExprFacts {
  const kept = factsMemo.get(src);
  if (kept) return kept;
  const stmts = parse(src);
  const changesOnly = (list: any[]): boolean => list.every(n => n.n === 'assign' || n.n === 'call' || (n.n === 'if' && changesOnly(n.then) && changesOnly(n.else)));
  let ifAssigns = 0;
  const ifTests = (list: any[]) => list.forEach(n => { if (n.n === 'if') { if (n.cond.n === 'assign') ifAssigns++; ifTests(n.then); ifTests(n.else); } });
  ifTests(stmts);
  const chains: string[][] = [];
  const chainsOf = (list: any[]) => list.forEach(n => {
    if (n.n !== 'if') return;
    const conds: string[] = [];
    let x: any = n;
    for (;;) { conds.push(show(x.cond)); chainsOf(x.then); if (x.else.length === 1 && x.else[0].n === 'if') x = x.else[0]; else { chainsOf(x.else); break; } }
    chains.push(conds);   // after the chains inside it, as its warnings come after theirs
  });
  chainsOf(stmts);
  const walk: ExprFacts['walk'] = [];
  const visit = (n: any) => {
    if (!n || typeof n !== 'object') return;
    if (n.n === 'var' || n.n === 'assign') walk.push({ k: 'v', name: n.name });
    if (n.n === 'lit' && typeof n.v === 'string' && n.v.includes(';')) walk.push({ k: 's' });
    if (n.n === 'call') walk.push({ k: 'c', fn: n.fn, args: n.args.length, lit0: n.args[0]?.n === 'lit' && typeof n.args[0].v === 'string' ? n.args[0].v : null,
      ...(n.args[1]?.n === 'lit' ? { lit1: { v: n.args[1].v } } : {}), nodes: n.args });
    Object.values(n).forEach(v => Array.isArray(v) ? v.forEach(visit) : visit(v));
  };
  stmts.forEach(visit);
  // Each memory item, ";" text and call once (in the order first met): a second one would only repeat a problem, and
  // the problems list keeps each once anyway.
  const seen = new Set<string>();
  const once = walk.filter(e => { const k = JSON.stringify(e); if (seen.has(k)) return false; seen.add(k); return true; });
  walk.length = 0; walk.push(...once);
  const f: ExprFacts = { statements: stmts.length, assigns: stmts.some(n => n.n === 'assign'), ifs: stmts.some(n => n.n === 'if'), changesOnly: changesOnly(stmts), ifAssigns, chains, walk };
  if (factsMemo.size > 60000) factsMemo.clear();
  factsMemo.set(src, f);
  return f;
}

/** `text`: the project as JSON text with its pictures' files left out, when the caller has it (lib/builder.ts keeps it
 *  part by part); the copy is then read from it. */
export function compile(source: Mod, ix: GameIndex, dx: DxFile | null = null, war: WarIndex | null = null, text?: string): Compiled {
  // A project saved by an older editor may lack fields added since; fill them in (on a copy) rather than crash.
  // Pictures are large and never changed here: only their names and sizes are copied.
  const mod = migrateMod(JSON.parse(text ?? JSON.stringify(withoutFiles(source))));
  const images: Record<string, string> = Object.fromEntries((source.images ?? []).map(i => [i.name, i.data]));
  const audioFiles = source.audio?.length ? Object.fromEntries(source.audio.map(a => [a.name, { ext: a.ext, data: a.data }])) : undefined;
  const problems: Problem[] = [];
  const uses = new Set<string>();
  let at: { conv?: number; item?: string } = {};   // what is being checked
  const err = (text: string) => problems.push({ level: 'error', text, ...at });
  const warn = (text: string) => problems.push({ level: 'warning', text, ...at });
  const finish = (manifest: any): Compiled => {
    // A war operation's map music may be the mod's own track.
    for (const o of kit.WarOperation?.items ?? [])
      for (const [k, label] of [['musicIntro', 'music when the map opens'], ['musicLoop', 'music during the war']] as const) {
        const v = o.settings?.[k];
        if (typeof v === 'string' && v.startsWith('mod:')) checkModAudio(`War operation “${titleOf(o.operation)}”: its ${label} is`, v, k === 'musicLoop');
      }
    // Translations into the game's other languages: of the texts as built. Ones no text has any more are noted.
    const tr = mod.lang ? langFiles(mod, modTexts(mod, { files, graphs })) : null;
    for (const [l, en] of Object.entries(tr?.unused ?? {}))
      warn(`${en.length} ${languageName(l)} translation${en.length === 1 ? ' is' : 's are'} of a text your mod no longer has (its English was changed or removed), so ${en.length === 1 ? 'it isn’t' : 'they aren’t'} used: “${en[0].slice(0, 60)}”${en.length > 1 ? ' and more' : ''}. See Translations.`);
    // the mod's C# (lib/code.ts): what can be seen without the game's compiler
    for (const c of checkCode(mod.code ?? [], mod.codeDlls)) problems.push({ level: c.level, text: c.text, code: c.path ?? '' });
    // a mod made without the editor: files written by hand stay in the game folder; the download must not replace one
    if (mod.handFiles?.length) {
      const made = new Set([...Object.keys(files).map(n => `data/${n}.json`), ...Object.keys(kit).map(n => `kit/${n}.json`),
        ...Object.keys(images).map(n => `images/${n}.png`), ...Object.entries(audioFiles ?? {}).map(([n, a]) => `audio/${n}.${a.ext}`), ...Object.keys(tr?.files ?? {}).map(n => `lang/${n}.json`)]
        .map(p => p.toLowerCase()));
      const clash = mod.handFiles.filter(h => made.has(h.toLowerCase()));
      if (clash.length) err(`Your download has ${clash.join(', ')}, and so does this mod’s folder, written by hand: putting the download in the game folder would replace ${clash.length === 1 ? 'that file' : 'those files'}. Keep what you make here in files of other names (for example, the memory items in Story memory make data/_Variables.json: declare them in the hand-written one instead), or move the hand-written data into the editor.`);
    }
    // Two pictures or sounds whose names differ only in capitals are one file on Windows, where the second would replace
    // the first. (New uploads get names of their own, lib/images.ts.) A picture of an older project goes out under a
    // free name, with everything that shows it; a sound can be uploaded again.
    const used = new Set<string>(), sounds = Object.entries(audioFiles ?? {}), renamed = new Map<string, string>();
    for (const n of Object.keys(images)) {
      let name = n;
      if (used.has(n.toLowerCase())) for (let i = 2; used.has(name.toLowerCase()) || Object.keys(images).some(o => sameFile(o, name)); i++) name = `${n}_${i}`;
      if (name !== n) { renamed.set(imageKey(mod, n), imageKey(mod, name)); images[name] = images[n]; delete images[n]; }
      used.add(name.toLowerCase());
    }
    if (renamed.size) {
      const re = new RegExp(`mod:${mod.id}/[A-Za-z0-9_-]+`, 'g');
      const walk = (o: any) => { for (const [k, v] of Object.entries(o)) if (typeof v === 'string') { if (!/Music|Sound|Audio/i.test(k)) o[k] = v.replace(re, m => renamed.get(m) ?? m); } else if (v && typeof v === 'object') walk(v); };
      walk(files); walk(kit);
    }
    sounds.forEach(([n, a], i) => {
      const other = sounds.slice(0, i).find(([o, b]) => sameFile(o, n) && b.ext === a.ext);
      if (other) err(`Your mod has two sound files, ${other[0]}.${a.ext} and ${n}.${a.ext}, whose names differ only in capitals. Windows keeps only one of them. Remove one under Music and sounds and upload it again under another name.`);
    });
    const seen = new Set<string>();
    const uniq = problems.filter(p => { const k = p.level + p.text + p.conv + p.item + p.code; if (seen.has(k)) return false; seen.add(k); return true; });
    const out: Compiled = { files, kit, manifest, problems: uniq, errors: uniq.filter(p => p.level === 'error').map(p => p.text),
      warnings: uniq.filter(p => p.level === 'warning').map(p => p.text), graphs, images, ...(audioFiles ? { audio: audioFiles } : {}), uses: [...uses],
      ...(tr && Object.keys(tr.files).length ? { lang: tr.files } : {}) };
    // The lowest Story Kit the mod needs (lib/kitversion.ts): an older kit skips it and tells the player to update.
    const need = requiredKit(mod, out);
    out.manifest = { ...manifest, requiresKit: need.version };
    out.requires = { version: need.version, because: need.because.map(f => f.what) };
    return out;
  };
  const files: Record<string, { items: any[] }> = {};
  const add = (file: string, item: any) => (files[file] ??= { items: [] }).items.push(item);
  // Changes with an "if … then … end": the game's conversion of articy-style changes knows no "if", but it passes any
  // instruction holding "Variable[" to Lua untouched. Such changes are written out whole as Lua at the end.
  const INSTRUCTION_FIELDS = new Set(['Instruction', 'Expression', 'OnStoryFragmentEndInstruction', 'OnStoryFragmentBeginInstruction',
    'OnDecreeEnact', 'SignVariables', 'VetoVariables', 'OnAddStatusEffectInstruction', 'OnProgressCompletedInstruction',
    'OnRemoveStatusEffectInstruction', 'OnStepStartInstruction', 'onStart']);
  const enumNames = new Set((ix.enums ?? []).map(e => e.name));
  const isEnum = (name: string) => !knownVars.has(name) && enumNames.has(name.slice(0, name.indexOf('.')));
  const luaPass = () => {
    const walk = (o: any) => {
      if (!o || typeof o !== 'object') return;
      if (Array.isArray(o)) { o.forEach(walk); return; }
      for (const [k, v] of Object.entries(o)) {
        if (typeof v === 'string' && INSTRUCTION_FIELDS.has(k) && changesHaveIf(v)) o[k] = toLua(v, isEnum);
        else if (k === '$appendText' && v && typeof v === 'object') {
          for (const t of Object.values(v)) if (typeof t === 'string' && changesHaveIf(t))
            problems.push({ level: 'error', text: 'Changes added to the game’s own changes can’t hold an “if”. Put the “if” in a change of your own.' });
        } else walk(v);
      }
    };
    for (const f of Object.values(files)) walk(f.items);
    // Kit files: changes the runtime runs itself (war events, landings) go through the same conversion.
    const kitWalk = (o: any) => {
      if (!o || typeof o !== 'object') return;
      if (Array.isArray(o)) { o.forEach(kitWalk); return; }
      for (const [k, v] of Object.entries(o)) {
        if (typeof v === 'string' && k === 'instruction' && changesHaveIf(v)) o[k] = toLua(v, isEnum);
        else kitWalk(v);
      }
    };
    for (const f of Object.values(kit)) kitWalk(f.items);
  };
  // Rules and changes are written so the game reads them as the editor and the preview do (brackets, "true"); one it
  // reads the same way already goes out as it was typed.
  const RULE_FIELD = /(?:Condition|Expression|Instruction|Enabled|SignVariables|VetoVariables|OperationFinishedEarly|DecreeEnact)$/;
  const KIT_RULES = new Set(['rule', 'only', 'when', 'expression', 'instruction', 'onStart', 'onComplete']);
  const formPass = () => {
    const walk = (o: any) => {
      if (!o || typeof o !== 'object') return;
      if (Array.isArray(o)) { o.forEach(walk); return; }
      for (const [k, v] of Object.entries(o)) {
        if (typeof v !== 'string') walk(v);
        else if (RULE_FIELD.test(k) || KIT_RULES.has(k)) { const g = gameForm(v); if (g !== v) o[k] = g; }
      }
    };
    for (const f of [...Object.values(files), ...Object.values(kit)]) walk(f.items);
  };
  const kit: Record<string, { format: 1; items: any[] }> = {};
  const graphs: Record<string, FlowGraph> = {};
  const id = (path: string) => '0x' + mod.idSeed + hash48(mod.id + '/' + path);

  const root = packRoot(ix, mod.pack);
  const manifest = { id: mod.id, name: mod.name, version: mod.version, format: 1, description: mod.description, madeWith: 'modkit-editor',
    // a mod with code says which Story Kit API it is written for (docs/code.md)
    ...(mod.code?.length ? { api: CODE_API } : {}) };
  if (!root) { err(`Your game data has no story called ${mod.pack}. Pick another story on the Overview page.`); return finish(manifest); }
  // Any character may speak (the Narrator belongs to Sordland but speaks in every story), the mod's own too.
  const gameIx = ix;
  ix = withModCharacters(ix, mod);
  const charByName = new Map((ix.entities.CharacterData ?? []).map(c => [c.name, c]));
  const player = playerOf(ix, mod.pack);
  const actor = actionPlayerOf(ix, mod.pack);
  // Memory items the editor makes for items (a news article's flag, a resource line's amount, ...).
  const madeVars = mod.items.flatMap(it => { const ty = typeById(it.type); return ty ? [...(ty.memory?.(it, mod, war) ?? []), ...variantMemory(mod, it, ty)] : []; });
  const knownVars = new Set([...ix.variables.map(v => v.name), ...mod.variables.map(v => v.name), ...madeVars.map(v => v.name)]);
  const memTypes = new Map<string, VarType>([...ix.variables, ...madeVars, ...mod.variables].map(v => [v.name, v.type as VarType]));
  // A value set belongs to the story whose set name it starts with (longest match); others are shared.
  const setOwner = (set: string) => {
    let best: { NameInDatabase: string; DisplayName: string } | null = null, len = 0;
    for (const p of ix.storypacks) for (const r of p.VariableSets ?? []) if (set.startsWith(r) && r.length > len) { best = p; len = r.length; }
    return best;
  };
  const storyName = ix.storypacks.find(p => p.NameInDatabase === mod.pack)?.DisplayName ?? mod.pack;
  const fnArity = new Map(ix.luaFunctions.map(f => [f.name, f.params.length]));
  // What the checks of game function calls (luafns.ts) look up: the game's records and the mod's own items and scenes.
  const sceneFiles = new Map<string, 'ConversationData' | 'NarrationData'>();
  for (const c of mod.conversations) for (const k of sceneKeys(c)) sceneFiles.set(k, isNarration(c) ? 'NarrationData' : 'ConversationData');
  const callLook: CallLookups = {
    gameHas: (files, name) => { for (const f of files) { const e = entityNamed(f, name); if (e) return e; } return undefined; },
    modItem: key => { const i = itemByKey.get(key); return i && { type: itemType(i), title: i.title }; },
    scenes: sceneFiles, pack: mod.pack, war, pictures: { mod: mod.id, names: new Set((mod.images ?? []).map(i => i.name)) },
  };
  // Music and sounds: the tracks the game's own scenes play, known from an index of format 7 (with the story's
  // dialogue index); a track outside them may not exist in the game's files, so it is a warning, never an error.
  const audio = ix.audio ? gameAudio(ix.audio, dx ? [dx as any] : []) : null;
  const places = new Set([...(ix.entities.MapTokenData ?? []).map(e => e.name), ...mod.items.filter(i => itemIs(i, ['mapplace'])).map(i => i.key)]);
  const keys = new Set<string>();
  const hidden: string[] = [];   // flags the editor makes for "only once" options
  const existing = new Set(Object.values(gameIx.entities).flat().map(e => e.name));
  const placements: { at: typeof at; key: string; mode: 'with' | 'before' | 'after'; anchor: string }[] = [];
  const turnOps: any[] = [];   // the story's "$turns" (types/turn.ts), applied before its "$steps"
  const codeOps: any[] = [];   // "code" operations of its "$steps": the game's own turn and step code (types/turncode.ts)
  const titleOf = (k: string) => mod.conversations.find(c => c.key === k)?.title || mod.conversations.flatMap(c => c.repeats ?? []).find(r => r.key === k)?.title || mod.items.find(i => i.key === k)?.title || k;
  // What changes in the mod open, publish or make available (EnableNews("X"), ..., a decree's flag set to true).
  const opened = openedKeys(mod, source);

  // Lookups the checks below make for every rule (a big project has tens of thousands): by name, not by search.
  const myVars = new Set(mod.variables.map(v => v.name));
  const itemByKey = new Map<string, typeof mod.items[number]>();
  for (const i of mod.items) if (!itemByKey.has(i.key)) itemByKey.set(i.key, i);
  const entityByName = new Map<string, Map<string, any>>();
  const entityNamed = (file: string, name: string) => {
    let m = entityByName.get(file);
    if (!m) { m = new Map(); for (const e of ix.entities[file] ?? []) if (!m.has(e.name)) m.set(e.name, e); entityByName.set(file, m); }
    return m.get(name);
  };
  /** What a mod item is, in words: "a decision", or for a new record made from a game record, "a new journal entry". */
  const itemWords = (i: { type: string }) => { const f = newRecordFile(i); return f ? `a new ${fileName(f).toLowerCase()} (made from one of the game’s)` : `a ${typeById(i.type)?.label ?? i.type}`; };
  const actionByFn = new Map<string, typeof ACTIONS[number]>();
  for (const a of ACTIONS) if (!actionByFn.has(a.fn)) actionByFn.set(a.fn, a);
  const music = audio ? new Set(audio.music) : null, sounds = audio ? new Set(audio.sounds) : null;
  /** A mod track or sound name ("mod:<id>/<name>"): the mod's own must be uploaded (a loop part "<name>_Loop" may be
   *  left out: the track then loops whole); another mod's plays only while that mod is on. */
  const checkModAudio = (what: string, name: string, loop: boolean) => {
    uses.add(AUDIO_USE);
    const [, id, file] = /^mod:([^/]*)\/(.*)$/.exec(name) ?? [];
    if (id !== mod.id) { warn(`${what} “${name}”, which is another mod’s (“${id}”); it plays only while that mod is on.`); return; }
    const have = (n: string) => (mod.audio ?? []).some(a => a.name === n);
    if (have(file) || (loop && file.endsWith(LOOP_SUFFIX) && have(file.slice(0, -LOOP_SUFFIX.length)))) {
      if ((source.audio ?? []).some(a => (a.name === file || a.name + LOOP_SUFFIX === file) && !a.data)) warn(`The music or sound “${file}” has no file in this browser. Upload it again under Music and sounds.`);
      return;
    }
    err(`${what} “${file}”, which isn’t uploaded in your mod. Upload it under Music and sounds, or pick another.`);
  };
  for (const a of mod.audio ?? [])
    if (a.bytes > WARN_AUDIO_BYTES) warn(`The ${a.ext === 'wav' ? 'WAV file' : 'music file'} “${a.name}” is ${megabytes(a.bytes)}, which players download with your mod.${a.ext === 'wav' ? ' Save it as Ogg Vorbis: it gets about ten times smaller.' : ' A lower Ogg quality makes it smaller.'}`);
  const objectives = new Set<string>((war?.objectives ?? []).map((o: any) => o.name));
  const owners = new Map<string, ReturnType<typeof setOwner>>();
  const ownerOf = (set: string) => { if (!owners.has(set)) owners.set(set, setOwner(set)); return owners.get(set)!; };

  // What a memory item read or set in a rule is worth a warning for: not known at all, or another story's (its name).
  const varNotes = new Map<string, string>();
  const varNote = (name: string): string => {
    let r = varNotes.get(name);
    if (r === undefined) {
      if (!knownVars.has(name)) r = 'unknown';
      else if (myVars.has(name)) r = '';
      else { const owner = ownerOf(name.split('.')[0]); r = owner && owner.NameInDatabase !== mod.pack ? owner.DisplayName : ''; }
      varNotes.set(name, r);
    }
    return r;
  };

  // How deep the conversation steps being checked are (0: not inside a running conversation).
  let inTalk = 0;
  const checkExpr = (where: string, src: string, kind: 'condition' | 'instruction') => {
    if (!src.trim()) return;
    let f: ExprFacts;
    try { f = exprFacts(src); } catch (e: any) { err(`${where} can't be read: ${e.message}.`); return; }
    // The game runs a condition as Lua "return (<condition>)" and an instruction as Lua statements, so a second
    // test, an "=" in a condition or a bare test in a change is a Lua syntax error there, not a warning.
    if (kind === 'condition' && f.statements > 1) err(`${where} holds more than one test. Join tests with && or ||.`);
    if (kind === 'condition' && f.assigns) err(`${where} changes a value with “=”. To test a value, use “==”.`);
    if (kind === 'condition' && f.ifs) err(`${where} holds an “if … then”, which belongs in changes. A rule is one test.`);
    if (kind === 'instruction' && !f.changesOnly) err(`${where} holds a test, which changes nothing. To change a value, use “=”, “+=” or “-=”.`);
    if (kind === 'instruction') for (let i = 0; i < f.ifAssigns; i++) err(`${where}: the test after “if” changes a value with “=”. To test a value, use “==”.`);
    // An "if … elseif …" chain: a branch whose test the ones before cover (or that can never hold) never runs.
    if (kind === 'instruction') for (const conds of f.chains)
      for (const i of neverTaken(conds)) warn(`${where}: the branch “${i ? 'elseif' : 'if'} ${conds[i].length > 90 ? conds[i].slice(0, 90) + '…' : conds[i]}” never runs: ${i ? 'the tests before it cover every case it holds in, or its test can never hold' : 'its test can never hold'}.`);
    const lua = kind === 'instruction' && f.ifs;
    for (const e of f.walk) {
      if (e.k === 'v') {
        const note = varNote(e.name);
        if (note === 'unknown') warn(`${where} uses “${e.name}”, which is neither in the game nor in your story memory.`);
        else if (note) warn(`${where} uses “${e.name}”, which belongs to ${note}. In a ${storyName} campaign it keeps its starting value.`);
        continue;
      }
      // The game splits expressions at every ";" before reading them, even inside quotes.
      if (e.k === 's') { if (!lua) err(`${where}: a text in quotes can't contain “;” (the game splits there).`); continue; }
      const act = actionByFn.get(e.fn);
      if (act && e.args === 1 && e.lit0 !== null) {
        const target = e.lit0;
        const mine = itemByKey.get(target);
        const game = entityNamed(act.file, target) ?? (act.id === 'objective' && objectives.has(target) ? { name: target } as any : undefined);
        if (mine && !itemIs(mine, [act.type], [act.file])) err(`${where}: “${act.label}” names “${mine.title}”, which is ${itemWords(mine)}, not a ${typeById(act.type)!.label}.`);
        else if (!mine && !game) err(`${where}: “${act.label}” names “${target}”, which is neither in your mod nor in the game.`);
        else if (!mine && game?.packs?.length && !game.packs.includes(mod.pack)) warn(`${where}: “${act.label}” names “${game.title ?? target}”, which belongs to another story.`);
      }
      const lit0 = e.lit0;
      if (lit0 !== null && /^Play(Music|SoundEffect|CustomMapMusic|CustomMapAmbience)$/.test(e.fn) && (lit0.startsWith('mod:') || (e.fn === 'PlayMusic' && String(e.lit1?.v ?? '').startsWith('mod:')))) {
        // the mod's own music and sounds (or another mod's): checked against the uploads, not the game's tracks
        const what = e.fn === 'PlaySoundEffect' ? 'sound' : 'music';
        if (lit0.startsWith('mod:')) checkModAudio(`${where} plays the ${what}`, lit0, false);
        else if (music && !music.has(lit0)) warn(`${where} plays the music “${lit0}”, which none of the game's scenes plays. Check the name: a track the game doesn't have stays silent.`);
        if (e.fn === 'PlayMusic' && e.lit1 && String(e.lit1.v).startsWith('mod:')) checkModAudio(`${where} loops the music`, String(e.lit1.v), true);
        else if (e.fn === 'PlayMusic' && e.lit1 && music && !music.has(String(e.lit1.v))) warn(`${where} loops the music “${e.lit1.v}”, which none of the game's scenes plays.`);
      }
      else if (lit0 !== null && music && e.fn === 'PlayMusic' && !music.has(lit0)) warn(`${where} plays the music “${lit0}”, which none of the game's scenes plays. Check the name: a track the game doesn't have stays silent.`);
      if (lit0 !== null && !lit0.startsWith('mod:') && music && e.fn === 'PlayMusic' && e.lit1 && e.lit1.v !== `${lit0}_Loop` && !String(e.lit1.v).startsWith('mod:') && !music.has(String(e.lit1.v))) warn(`${where} loops the music “${e.lit1.v}”, which none of the game's scenes plays.`);
      if (lit0 !== null && !lit0.startsWith('mod:') && sounds && e.fn === 'PlaySoundEffect' && !sounds.has(lit0)) warn(`${where} plays the sound “${lit0}”, which none of the game's scenes plays. Check the name: a sound the game doesn't have stays silent.`);
      if (lit0 !== null && e.fn === 'LookAt' && !places.has(lit0)) warn(`${where}: the camera looks at “${lit0}”, which is not a place on the map.`);
      if (!fnArity.has(e.fn)) { warn(`${where} uses ${e.fn}(), which the game doesn't have.`); continue; }
      // stubs, functions not for mods, the number and types of its values, and the records it names (the older
      // actions' names are checked above)
      for (const p of checkCall(e.fn, e.nodes as any, kind, ix, OLD_ROWS.has(e.fn) ? null : callLook)) (p.level === 'err' ? err : warn)(`${where}: ${p.text}`);
      // Tried in the game (The Neutral Lens, 2026-12-17): started from a step of a running conversation, the other
      // conversation takes its place on screen; the rest of this one never plays and it never counts as finished, so
      // it stays on the map and the day can't move on.
      if (inTalk && e.fn === 'ForceStartConversation') err(`${where}: “Start conversation at once” inside a conversation cuts it off: the rest never plays and it never counts as finished, so the day can't go on. Use “Offer conversation” (it opens once this one ends), or start it in the conversation's “when it ends” change.`);
    }
  };

  // Continuation passing: compile a block list in front of `next` (entry ids), return this list's entry ids. Used for
  // the mod's conversations and for the lines an edit adds to a game conversation. `key` names the "only once" flags.
  function blocks(key: string, where: string, mk: MakeNode, end: () => string, scope?: SectionScope): BlockSeq {
    const hubs = new Map<string, string>();   // section id → its hub
    const section = (s: Section, depth: number): string => {
      let hub = hubs.get(s.id);
      if (hub) return hub;
      hub = id(`${scope!.path}/sec/${s.id}`);
      hubs.set(s.id, hub);
      if (s.body.length === 0) err(`The section “${s.name}” is empty. Add a step to it, or remove it.`);
      const entries = seq(s.body, scope!.end(), depth + 1, `${scope!.path}/sec/${s.id}`);
      mk('FlowHub', hub, [entries], { DisplayName: s.name }, depth);
      return hub;
    };
    const seq: BlockSeq = (list, next, depth, path) => {
      list = portraitsOnLines(list);
      let cur = next;
      inTalk++;
      try {
        for (let i = list.length - 1; i >= 0; i--) {
          if (list[i].t === 'goto' && i < list.length - 1) warn('Steps below a “Continue at” never play: the conversation goes on in the section instead.');
          cur = one(list[i], cur, depth + i, `${path}/${list[i].id}`);
        }
      } finally { inTalk--; }
      return cur;
    };
    seq.unused = () => {
      const left = (scope?.sections ?? []).filter(s => !hubs.has(s.id));
      for (const s of left) section(s, 1);
      return left;
    };
    const one = (b: Block, next: string[], depth: number, path: string): string[] => {
      const w = where;
      switch (b.t) {
        case 'line': {
          const ch = charByName.get(b.speaker);
          if (!ch) err(b.speaker ? `A line is spoken by “${b.speaker}”, who isn't a character in the game. Pick a speaker from the list.` : 'A line has no speaker. Pick who says it.');
          else if (ch.player && ch.packs?.length && !ch.packs.includes(mod.pack)) warn(`A line is spoken by “${b.speaker}”, the player of another story. Pick ${player ? `“${player.name}”` : 'this story’s player'} instead.`);
          if (!b.text.trim()) warn('A line is empty.');
          for (const name of placeholders(b.text)) if (!knownVars.has(name)) warn(`A line shows {${name}}, which is neither in the game nor in your story memory, so it stays empty.`);
          const moved = (b as any).moved as { code: string; stage: string } | undefined;
          if (moved) checkExpr('A “change memory” step', moved.code, 'instruction');
          checkExpr('The stage directions of a line', moved ? moved.stage : b.stage ?? '', 'instruction');
          return [mk('FlowDialogueFragment', id(path), [next], { Text: b.text, MenuText: b.menu ?? '', StageDirections: b.stage ?? '', Speaker: ch?.id ?? '' }, depth)];
        }
        case 'set':
          checkExpr('A “change memory” step', b.code, 'instruction');
          return [mk('FlowInstruction', id(path), [next], { DisplayName: b.code.slice(0, 40), Expression: b.code }, depth)];
        case 'end':
          return [end()];
        case 'goto': {
          const s = scope?.sections.find(x => x.id === b.to);
          if (s) return [section(s, 1)];
          if (!b.to) { err('A “Continue at” step names no section. Pick the section the conversation goes on at.'); return next; }
          // A line of the game (it carries the fingerprint it was picked with).
          if (b.expect !== undefined) {
            const lines = [{ id: b.to, expect: b.expect }, ...(b.more ?? [])];
            for (const l of lines) {
              const why = scope?.game ? scope.game(l.id, l.expect) : 'Only an edit of a game conversation can continue at a line of the game.';
              if (why) { err(`A “Continue at” step: ${why}`); return next; }
            }
            return [...new Set(lines.map(l => l.id))];
          }
          err('A “Continue at” step names a section that no longer exists. Pick another section.');
          return next;
        }
        case 'if': {
          checkExpr('An “only if” rule', b.cond, 'condition');
          const yes = seq(b.then, next, depth + 1, path + '/then'), no = seq(b.else, next, depth + 1, path + '/else');
          return [mk('FlowCondition', id(path), [yes, no], { DisplayName: b.cond.slice(0, 40), Expression: b.cond }, depth)];
        }
        case 'choice': {
          if (b.options.length === 0 && !(b.game ?? []).length) err('A choice has no options.');
          if (!player) err(`The game data has no player character for this story, so choices can't be shown.`);
          if (b.repeat && !b.options.some(o => o.leave)) err('A question menu needs at least one option that leaves it, or the player gets stuck in it.');
          else if (b.repeat && !b.options.some(o => o.leave && !o.once && !o.cond.trim()) && !menuAlwaysLeaves(b.options))
            warn('Every way out of a question menu is “only once” or has a rule. When none of them shows, the player is stuck in the menu.');
          const hub = b.repeat ? id(path + '/menu') : '';
          const entries: string[] = [];
          b.options.forEach(o => {
            const op = `${path}/${o.id}`;
            if (!o.menu.trim()) err('A choice option has no text.');
            if (o.action && !actor) warn(`The option “${o.menu}” is an action, but ${storyName} has no player character for actions; it is said as words.`);
            checkExpr(`The rule on the option “${o.menu}”`, o.cond, 'condition');
            checkExpr(`The change on the option “${o.menu}”`, o.effects, 'instruction');
            let cond = o.cond.trim(), effects = o.effects.trim();
            if (o.once) {
              const flag = `${modSet(mod)}.${key}_${hash48(op).slice(0, 6)}`;
              hidden.push(flag);
              cond = cond ? `(${cond}) && ${flag} == false` : `${flag} == false`;
              effects = `${flag} = true;${effects ? '\n' + effects : ''}`;
            }
            const back = b.repeat && !o.leave ? [hub] : next;
            let after = seq(o.body, back, depth + 2, op);
            if (effects) after = [mk('FlowInstruction', id(op + '/fx'), [after], { DisplayName: effects.slice(0, 40), Expression: effects }, depth + 1)];
            const frag = mk('FlowDialogueFragment', id(op), [after], { Text: o.text.trim() || o.menu, MenuText: o.menu, StageDirections: '', Speaker: (o.action && actor ? actor : player)?.id ?? '' }, depth);
            entries.push(cond ? mk('FlowCondition', id(op + '/if'), [[frag], []], { DisplayName: cond.slice(0, 40), Expression: cond }, depth) : frag);
          });
          // The game's own options that join the menu (an edit of a game conversation): listed after the mod's.
          for (const g of b.game ?? []) {
            const why = scope?.game ? scope.game(g.id, g.expect) : 'Only an edit of a game conversation can put the game’s options in a menu.';
            if (why) err(`A choice: ${why}`); else if (!entries.includes(g.id)) entries.push(g.id);
          }
          if (!b.repeat) return entries;
          mk('FlowHub', hub, [entries], { DisplayName: 'Menu' }, depth);
          return [hub];
        }
        default:
          err('A step of a kind this editor doesn’t know was skipped. Was the project made with a newer editor?');
          return next;
      }
    };
    return seq;
  }

  // Variables
  const gameVars = new Map(ix.variables.map(v => [v.name, v]));
  const varNames = new Set<string>();
  for (const v of mod.variables) {
    if (!/^[A-Za-z_]\w*\.[A-Za-z_]\w*$/.test(v.name)) err(`The memory item “${v.name}” has an invalid name. Use letters, digits and _ only, without spaces.`);
    if (varNames.has(v.name)) err(`Two memory items are called “${v.name}”. Rename one of them.`);
    varNames.add(v.name);
    const game = gameVars.get(v.name);
    if (game && game.type !== v.type) err(`The memory item “${v.name}” already exists in the game as a ${game.type}. Rename yours.`);
    else if (game) warn(`The memory item “${v.name}” already exists in the game; your starting value replaces the game’s.`);
    else {
      const owner = setOwner(v.name.split('.')[0]);
      if (owner && owner.NameInDatabase !== mod.pack) warn(`The memory item “${v.name}” is in a value set of ${owner.DisplayName}, so a ${storyName} campaign doesn't save it.`);
    }
    // The game stores every default as text ("False", "0"); a number field can hand the editor a number or null.
    let value = v.value == null ? '' : String(v.value).trim();
    if (v.type === 'Boolean') value = /^true$/i.test(value) ? 'True' : 'False';
    else if (v.type === 'Integer') {
      if (value === '') value = '0';
      else if (!/^-?\d+$/.test(value)) err(`The memory item “${v.name}” is a number but starts as “${value}”. Use a whole number.`);
    }
    add('_Variables', { id: id('var/' + v.name).slice(2).toLowerCase(), name: v.name, type: v.type, enumName: '', value, description: v.description ?? '' });
  }
  const sets = [...new Set(mod.variables.map(v => v.name.split('.')[0]))];

  // A folder for the mod's dialogues under the pack's flow root.
  const folderId = id('folder');
  if (mod.conversations.length) add('FlowFragmentData', node('FlowFragment', folderId, root.id, 0, 0, [[]], { DisplayName: mod.name, Text: '' }));

  // Endings name their last scene: one of the mod's conversations.
  const endingOf = new Map(mod.items.filter(i => i.type === 'ending' && i.scene).map(i => [i.scene as string, i]));
  // A conversation is the game's ConversationData; a narration event (kinds.ts) its NarrationData, which has no kind
  // (TypeString) and lives beside the story's own narration events.
  const sceneFile = (c: Conversation) => isNarration(c) ? 'NarrationData' : 'ConversationData';
  const sceneProps = (c: Conversation, title: string, subtitle: string) => isNarration(c)
    ? { NarrationProperties: { Title: title, Dialogue: `${root.name}/${mod.name}/${c.key}`, Subtitle: subtitle, IsOnStart: false } }
    : { ConversationProperties: { Title: title, Dialogue: `${root.name}/${mod.name}/${c.key}`, Subtitle: subtitle, IsOnStart: false, TypeString: c.type } };
  const scenePath = (c: Conversation) => `${root.name}/${isNarration(c) ? 'NarrationEvents' : 'Conversations'}/${mod.name}`;
  mod.conversations.forEach((c, ci) => {
    at = { conv: ci };
    const where = 'This conversation';
    const ending = endingOf.get(c.key);
    if (!/^[A-Za-z0-9_]+$/.test(c.key)) err('The internal name (under Advanced) may only use letters, digits and _.');
    if (keys.has(c.key)) err(`Two conversations have the same internal name “${c.key}”. Change one of them under Advanced.`);
    if (existing.has(c.key)) err(`The game already has something called “${c.key}”. Change the internal name under Advanced.`);
    keys.add(c.key);
    if (!c.token) warn('It has no place on the map, so players can’t open it. Choose one under “When and where”.');
    checkExpr('The “only available if” rule', c.condition, 'condition');
    checkExpr('The “when it starts” change', c.onBegin, 'instruction');
    checkExpr('The “when it ends” change', c.onEnd, 'instruction');

    const dlgId = id(`conv/${c.key}`);
    const nodes: Record<string, FlowNode> = {};
    const lanes = new Map<number, number>();
    const place = (depth: number) => { const lane = lanes.get(depth) ?? 0; lanes.set(depth, lane + 1); return { x: depth * 320, y: lane * 220 }; };
    const mk = (type: string, nid: string, pins: string[][], extra: any, depth: number): string => {
      const p = place(depth);
      nodes[nid] = { Id: nid, type, Parent: dlgId, IsStartNode: false, IsExitNode: false, OutputPins: pins.map(n => ({ NextNodeIds: n })), Position: p, ...extra };
      return nid;
    };

    const endId = mk('FlowInstruction', id(`conv/${c.key}/end`), [[]], { DisplayName: 'End();', Expression: 'End();\n' }, 60);
    nodes[endId].IsExitNode = true;

    const seq = blocks(c.key, where, mk, () => endId, { sections: c.sections, path: `conv/${c.key}`, end: () => [endId] });

    if (c.body.length === 0) err('The conversation is empty. Add a line.');
    let start = seq(c.body, [endId], 1, `conv/${c.key}`);
    for (const s of seq.unused!()) warn(`No step continues at the section “${s.name}”, so it never plays.`);
    const names = new Set<string>();
    for (const s of c.sections) { if (names.has(s.name.trim())) warn(`Two sections are called “${s.name}”. Rename one, so “Continue at” is clear.`); names.add(s.name.trim()); }
    let startId = start[0];
    if (start.length !== 1) startId = mk('FlowHub', id(`conv/${c.key}/start`), [start], { DisplayName: 'Start' }, 0);
    // Its music: the first step of the dialogue, as the game's own conversations play theirs.
    const play = musicInstruction(c.music, mod.pack, c.type);
    if (play) {
      const track = conversationTrack(c.music, mod.pack, c.type);
      if (typeof track === 'string' && track.startsWith('mod:')) checkModAudio('Its music is', track, false);
      else if (typeof track === 'string' && track !== 'stop' && music && !music.has(track))
        warn(`Its music “${track}” is not a track the game's scenes play, so the conversation may be silent. Pick one from the list under “Music”.`);
      startId = mk('FlowInstruction', id(`conv/${c.key}/music`), [[startId]], { DisplayName: play.slice(0, 40), Expression: play }, 0);
    }
    else if (c.music === MUSIC_USUAL) warn(`The editor doesn't know the usual music of ${storyName}'s conversations, so this one keeps the music that is playing. Pick a track under “Music”.`);
    nodes[startId].IsStartNode = true;
    // A narration event: the heading of its lines (place and second line, at the top of the black panel). The game's
    // own narration events give every line that isn't the player's one; a line without its own gets the event's.
    const narration = isNarration(c);
    if (narration) {
      const heading = joinHeading(...splitHeading(c.heading));
      const players = new Set([player?.id, actor?.id].filter(Boolean));
      for (const n of Object.values(nodes))
        if (n.type === 'FlowDialogueFragment' && !players.has(n.Speaker ?? '') && !n.MenuText) n.MenuText = heading;
      if (!heading && !Object.values(nodes).some(n => n.type === 'FlowDialogueFragment' && n.MenuText && !players.has(n.Speaker ?? '')))
        warn('A narration event shows a heading (a place, and a second line under it) at the top of its panel. Write one under “Heading”, or the panel’s top stays empty.');
    }

    graphs[c.key] = { dialogueId: dlgId, start: startId, nodes };
    add('FlowDialogueData', node('FlowDialogue', dlgId, folderId, 100 + ci * 400, 0, [[]], { DisplayName: c.key, Text: c.title }));
    for (const n of Object.values(nodes)) {
      const { type, ...rest } = n;
      add(type + 'Data', { ...rest, ZIndex: 0, Color: COLORS[type] ?? COLORS.FlowFragment, Size: { w: 225, h: 150 } });
    }
    add(sceneFile(c), {
      Id: id(`entity/${c.key}`), IsWIP: false, Notes: `Made with the mod kit editor (${mod.id})`, StoryPacks: [mod.pack], NameInDatabase: c.key,
      TagsProperties: { Tags: '' },
      ...sceneProps(c, c.title, c.subtitle),
      AssignedTokenProperties: { AssignedToken: c.token },
      StoryFragmentProperties: { IsDone: false, StoryFragmentCondition: ending ? allOf(c.condition, ending.rule) : c.condition, OnStoryFragmentEndInstruction: c.onEnd, OnStoryFragmentBeginInstruction: c.onBegin },
      Path: scenePath(c),
    });
    if (c.placement?.fragment) placements.push({ at, key: c.key, mode: c.placement.mode, anchor: c.placement.fragment });
    else if (ending) {
      // The last scene of an ending comes up with the story's own closing scenes, in its last step.
      const last = scheduleOf(ix, mod.pack)?.Turns.at(-1)?.Steps.filter(st => st.Fragments.length).at(-1)?.Fragments[0];
      if (last) placements.push({ at, key: c.key, mode: 'with', anchor: last });
      else err(`${storyName} has no last step in your game data, so the ending’s last scene can’t be placed.`);
    }
    else if (!opened.has(c.key)) warn('It isn’t placed in the story yet, so it never comes up. Choose when it happens under “When and where”.');
    // Its other times: more scenes of the game opening the same dialogue, each with its own title, place and rule.
    (c.repeats ?? []).forEach((r, ri) => {
      const n = `Time ${ri + 2}`;
      if (!/^[A-Za-z0-9_]+$/.test(r.key)) err(`${n}: the internal name “${r.key}” may only use letters, digits and _.`);
      else if (keys.has(r.key)) err(`${n}: the internal name “${r.key}” is used twice. Give this time its own.`);
      else if (existing.has(r.key)) err(`${n}: the game already has something called “${r.key}”. Change the internal name.`);
      keys.add(r.key);
      if (!r.title.trim()) err(`${n} has no title. Give it one; the player sees it on the map.`);
      if (!r.token) warn(`${n} has no place on the map, so players can’t open it then.`);
      checkExpr(`The “only available if” rule of ${n.toLowerCase()}`, r.condition, 'condition');
      add(sceneFile(c), {
        Id: id(`entity/${r.key}`), IsWIP: false, Notes: `Made with the mod kit editor (${mod.id})`, StoryPacks: [mod.pack], NameInDatabase: r.key,
        TagsProperties: { Tags: '' },
        ...sceneProps(c, r.title, r.subtitle),
        AssignedTokenProperties: { AssignedToken: r.token },
        StoryFragmentProperties: { IsDone: false, StoryFragmentCondition: r.condition, OnStoryFragmentEndInstruction: c.onEnd, OnStoryFragmentBeginInstruction: c.onBegin },
        Path: scenePath(c),
      });
      if (r.placement?.fragment) placements.push({ at, key: r.key, mode: r.placement.mode, anchor: r.placement.fragment });
      else if (!opened.has(r.key)) warn(`${n} isn’t placed in the story, so it never comes up. Choose when it happens.`);
    });
  });

  // Every other content type, through its schema.
  const appends = new Map<string, { file: string; name: string; group: string; field: string; values: any[] }>();
  const def = packDef(ix, mod.pack);
  const ctx: Ctx = {
    mod, ix, pack: mod.pack, storyName, prefix: def?.EntityPathPrefix || root.name, set: modSet(mod), id, err, warn, checkExpr, opened,
    // last: a conditional instruction checked after every other of the mod's (a text written once reads the facts current)
    add: (file, item, last) => { if (last && file === 'ConditionalInstructionData') (last === 'kept' ? keptLast : writtenLast).push(item); else add(file, item); },
    dx: dx && dx.pack === mod.pack ? dx : null, player, actor,
    blocks: (key, mk, end, scope) => blocks(key, 'This edit', mk, end, scope),
    speakerProblem: sp => {
      const ch = (ix.entities.CharacterData ?? []).find(c => c.id === sp);
      if (!ch) return `is spoken by '${sp}', who is not a character of the game`;
      if (ch.player && ch.packs?.length && !ch.packs.includes(mod.pack)) return `is spoken by ${ch.name}, the player of another story`;
      return null;
    },
    graph: (key, g) => { graphs[key] = g; },
    use: f => { uses.add(f); },
    turns: op => { turnOps.push(op); },
    steps: op => { codeOps.push(op); },
    war: war && typeof war === 'object' && war.map ? withModUnits(war, mod) : null,
    kit: (type, item) => { (kit[type] ??= { format: 1, items: [] }).items.push(item); },
    image: (name, what) => {
      if (!name) return '';
      const img = mod.images.find(i => i.name === name);
      if (!img) { err(`${what} uses the picture “${name}”, which isn’t uploaded in your mod. Upload it again or pick another.`); return ''; }
      if (source.images?.find(i => i.name === name)?.data === '') warn(`The picture “${name}” has no file in this browser. Upload it again.`);
      return imageKey(mod, name);
    },
    picture: name => (source.images ?? []).find(i => i.name === name),
    claim: name => {
      if (!/^[A-Za-z0-9_]+$/.test(name)) err(`The internal name “${name}” may only use letters, digits and _.`);
      if (keys.has(name)) err(`Two parts of your mod have the same internal name “${name}”. Change one of them under Advanced.`);
      if (existing.has(name)) err(`The game already has something called “${name}”. Change the internal name under Advanced.`);
      keys.add(name);
    },
    append: (file, name, group, field, values) => {
      const k = [file, name, group, field].join('\0');
      const a = appends.get(k) ?? { file, name, group, field, values: [] };
      a.values.push(...values); appends.set(k, a);
    },
    order: (key, o, self = [key]) => {
      if (!hasOrder(o)) return;
      const fragments = new Set<string>([...FRAGMENT_TYPES.flatMap(f => (ix.entities[f] ?? []).map(e => e.name)),
        ...mod.conversations.flatMap(sceneKeys), ...mod.items.filter(i => typeById(i.type)?.placeable).map(i => i.key)]);
      const lists: Record<'after' | 'before', string[]> = { after: [], before: [] };
      for (const [k, word] of [['after', 'opens only after'], ['before', 'comes before']] as const) {
        for (const raw of o[k]) {
          const n = raw.trim();
          if (!n) continue;
          if (self.includes(n)) { err(`It ${word} itself. Pick another scene under “In its step”.`); continue; }
          if (!fragments.has(n)) { err(`It ${word} “${n}”, which is neither a scene of the game nor one of yours. Pick again under “In its step”.`); continue; }
          // A conversation of the mod stands for every time it comes up (only the one in the same step matters).
          const conv = mod.conversations.find(c => c.key === n);
          for (const x of conv ? sceneKeys(conv) : [n]) if (!lists[k].includes(x)) lists[k].push(x);
        }
      }
      const item = { name: key, ...(lists.after.length ? { after: lists.after } : {}), ...(lists.before.length ? { before: lists.before } : {}),
        ...(o.blocksWar ? { blocksWar: true } : {}) };
      ctx.kit('SceneOrder', item);
    },
    luaRule: src => exprLua(src, isEnum),
    memType: name => memTypes.get(name),
    luaRules: (rules, name) => sharedRules(rules, isEnum, name),
    entity: (key, groups, path) => ({ Id: id(`entity/${key}`), IsWIP: false, Notes: `Made with the mod kit editor (${mod.id})`, StoryPacks: [mod.pack], NameInDatabase: key, ...groups, Path: path }),
    place: (key: string, anchor: Anchor | null) => { if (anchor?.fragment) placements.push({ at, key, mode: anchor.mode, anchor: anchor.fragment }); },
    autoRun: (name, rule, instruction, done) => {
      if (existing.has(name)) err(`The game already has something called “${name}”. Change the internal name under Advanced.`);
      // Not IsOneTime: the game marks a one-time instruction done the first time it is checked, whether or not its
      // rule held then (ConditionalInstructionHelper.Evaluate), so a rule that comes true later would never fire.
      add('ConditionalInstructionData', ctx.entity(name, {
        ConditionalInstructionProperties: {
          IsDone: false, Priority: 0, IsOneTime: false, CheckPerStep: true, CheckPerTurn: false, CheckOnStepNo: -1, CheckOnTurnNo: -1,
          CheckPerStoryFragment: false, ConditionalInstructions: [{ Condition: `${done} == false && (${rule})`, Instruction: instruction }],
        },
      }, `${ctx.prefix}/Conditional Instructions/${mod.name}`));
    },
  };
  // Texts written once are written after every other instruction of the mod (its facts among them) is checked.
  // An operation's copies for each phase come just before them (after the facts, before the texts that read them).
  const writtenLast: any[] = [], keptLast: any[] = [], added: any[] = [];
  for (const it of mod.items) {
    at = { item: it.id };
    const ty = typeById(it.type);
    if (!ty) { err(`It is a “${it.type}”, a kind of content this editor doesn’t know. Was the project made with a newer editor?`); continue; }
    if (!it.title.trim()) err('It has no title.');
    // a name left out of a title ("The Last Ferry Out of ", "Refugees on the Road to  2")
    else if (/\s$/.test(it.title) || /\S\s{2,}\S/.test(it.title)) warn(`The title “${it.title}” ${/\s$/.test(it.title) ? 'ends with a space' : 'has two spaces in a row'}, as if a name in it were missing.`);
    if (!/^[A-Za-z0-9_]+$/.test(it.key)) err('The internal name (under Advanced) may only use letters, digits and _.');
    if (keys.has(it.key)) err(`Two parts of your mod have the same internal name “${it.key}”. Change one of them under Advanced.`);
    if (existing.has(it.key)) err(`The game already has something called “${it.key}”. Change the internal name under Advanced.`);
    keys.add(it.key);
    // Texts: the values they show must exist; versions need a rule each; a text made of parts needs its parts' rules.
    const longs = ty.parts.flatMap(p => p.fields).filter(f => f.kind === 'longtext');
    const madeOfParts = partsFields(it, ty);
    for (const f of longs) {
      const versions: TextVariant[] = variantFields(it, ty).includes(f.key) ? it.variants[f.key] : [];
      const assembled: TextParts | null = madeOfParts.includes(f.key) ? it.assembly[f.key] : null;
      // a part of a group told for each phase is named "part 2.1" (the group's first part)
      const partName = (i: number, j?: number) => j === undefined ? `${i + 1}` : `${i + 1}.${j + 1}`;
      const flat = assembled ? assembled.parts.flatMap((p, i) => p.each ? (p.each.parts ?? []).map((q, j) => ({ p: q, name: partName(i, j) })) : [{ p, name: partName(i) }]) : [];
      const texts: [string, string][] = assembled
        ? flat.flatMap(({ p, name }) => (p.choices ?? []).map((c, j) => [`${p.choices.length > 1 ? `Choice ${j + 1} of part` : 'Part'} ${name} of “${f.label}”`, c.text] as [string, string]))
        : [[`The text “${f.label}”`, String(it[f.key] ?? '')], ...versions.map((v, i) => [`Version ${i + 1} of “${f.label}”`, v.text] as [string, string])];
      for (const [what, text] of texts) {
        for (const name of placeholders(text)) if (!knownVars.has(name)) warn(`${what} shows {${name}}, which is neither in the game nor in your story memory, so it stays empty.`);
        for (const u of formatsUsed(text)) {
          if (!FORMATS[u.format]) err(`${what} shows {${u.name}:${u.format}}; “${u.format}” is not a format the editor knows (${Object.keys(FORMATS).join(', ')}).`);
          else if (!versions.length && !assembled) err(`${what} shows {${u.name}:${u.format}}, but the game fills in this text itself and knows no formats. Give the text a version or make it of parts, or write {${u.name}}.`);
        }
      }
      if (assembled) {
        if (versions.length) warn(`“${f.label}” is made of parts, so its other versions are not used.`);
        if (String(it[f.key] ?? '').trim()) warn(`“${f.label}” is made of parts, so the text written above them is not shown.`);
        checkExpr(`The rule that writes “${f.label}”`, assembled.written, 'condition');
        assembled.parts.forEach((p, i) => {
          if (!p.each) return;
          const g = p.each, op = mod.items.find(x => x.key === g.op);
          if (!g.op) err(`Part ${i + 1} of “${f.label}” is told for each phase, but names no war operation. Pick one.`);
          else if (!op || op.type !== 'warop') err(`Part ${i + 1} of “${f.label}” is told for each phase of “${g.op}”, which isn’t one of your war operations.`);
          if (!['all', 'first', 'last'].includes(g.pick)) err(`Part ${i + 1} of “${f.label}” is told for each phase in a way this editor doesn’t know. Pick every phase, the first or the last.`);
          if (!(g.parts ?? []).length) warn(`Part ${i + 1} of “${f.label}” is told for each phase but has no parts of its own, so it adds nothing.`);
          if ((g.parts ?? []).some(q => q.each)) err(`Part ${i + 1} of “${f.label}” is told for each phase and holds another such group. Groups can’t be put inside each other.`);
          if (op?.type === 'warop' && !(op.keeps ?? []).some((k: any) => String(k?.item ?? '').trim()))
            warn(`Part ${i + 1} of “${f.label}” is told for each phase of “${op.title || op.key}”, which keeps nothing for its phases, so every phase reads the same. Add the facts it tells under the operation’s “What each phase keeps”.`);
        });
        flat.forEach(({ p, name }) => {
          if (!(p.choices ?? []).some(c => String(c.text ?? '').trim())) warn(`Part ${name} of “${f.label}” has no text, so it adds nothing.`);
          (p.choices ?? []).forEach((c, j) => {
            const r = String(c.rule ?? '').trim();
            if (!r && j < p.choices.length - 1) warn(`Choice ${j + 1} of part ${name} of “${f.label}” has no rule, so it is always taken and the choices after it never are.`);
            if (r) checkExpr(`The rule of choice ${j + 1} of part ${name} of “${f.label}”`, r, 'condition');
          });
          const live = (p.choices ?? []).filter(c => String(c.text ?? '') !== '');
          for (const j of neverTaken(live.map(c => String(c.rule ?? ''))))
            if (String(live[j].rule ?? '').trim()) warn(`Choice ${(p.choices ?? []).indexOf(live[j]) + 1} of part ${name} of “${f.label}” is never taken: the choices before it cover every case its rule holds in, or its rule can never hold.`);
          const k = fallbackRepeats(live);
          if (k >= 0) warn(`The last choice of part ${name} of “${f.label}” says word for word what choice ${(p.choices ?? []).indexOf(live[k]) + 1} says, so when none of the rules before it hold it prints the same as when that choice's rule holds. Did you mean another text for that case?`);
        });
        // the same sentence in two parts that can both be taken (parts told for each phase repeat by design)
        const top = assembled.parts.map((p, i) => ({ p, i })).filter(x => !x.p.each);
        for (const r of repeatedChoices(top.map(x => ({ choices: (x.p.choices ?? []).map(c => ({ rule: String(c.rule ?? ''), text: String(c.text ?? '') })) }))))
          warn(`“${f.label}” can print a sentence twice: part ${top[r.a[0]].i + 1} and part ${top[r.b[0]].i + 1} both say “${r.text.length > 70 ? r.text.slice(0, 70) + '…' : r.text}”, and their rules can hold at the same time.`);
      } else {
        versions.forEach((v, i) => {
          if (!v.rule.trim()) err(`Version ${i + 1} of “${f.label}” has no rule, so it is never shown. Give it one, or remove it.`);
          else checkExpr(`The rule of version ${i + 1} of “${f.label}”`, v.rule, 'condition');
        });
        const ruled = versions.filter(v => v.rule.trim());
        for (const i of neverTaken(ruled.map(v => v.rule))) warn(`Version ${versions.indexOf(ruled[i]) + 1} of “${f.label}” is never shown: the versions before it cover every case its rule holds in, or its rule can never hold.`);
      }
    }
    let shown = it;
    try {
      shown = withVariants(it, ty, mod, (key, rows, last) => (last ? writtenLast : added).push(ctx.entity(key, {
        ConditionalInstructionProperties: {
          IsDone: false, Priority: 0, IsOneTime: false, CheckPerStep: true, CheckPerTurn: false, CheckOnStepNo: -1, CheckOnTurnNo: -1,
          CheckPerStoryFragment: true, ConditionalInstructions: rows,
        },
      }, `${ctx.prefix}/Conditional Instructions/${mod.name}`)), ctx.luaRule, ctx.luaRules);
    } catch (e) { err(`A text made of parts has a rule that can’t be read: ${(e as Error).message}`); }
    for (const ci of added.splice(0)) add('ConditionalInstructionData', ci);
    try { ty.check(it, ctx); ty.compile(shown, ctx); }
    catch (e: any) { err(`It couldn’t be read (${e?.message ?? e}). Was it made with a newer editor?`); }
    // Picture fields: of about the shape the game shows them at (ctx.image reports one that isn't uploaded).
    // Lists (an ending's epilogue lines, a choice panel's pages) are checked row by row.
    const fits = (fields: import('./types/schema.ts').Field[], o: any) => {
      for (const f of fields) {
        if (f.show && !f.show(o)) continue;
        if (f.kind === 'list' && Array.isArray(o[f.key])) { for (const row of o[f.key]) if (row && typeof row === 'object') fits(f.fields, row); continue; }
        if (f.kind !== 'image' || !o[f.key]) continue;
        const img = mod.images.find(i => i.name === o[f.key]);
        const bad = img && fitProblem(img, f.fit);
        if (bad) warn(bad);
      }
    };
    for (const p of ty.parts) fits(p.fields, it);
  }
  at = {};
  for (const ci of keptLast) add('ConditionalInstructionData', ci);
  for (const ci of writtenLast) add('ConditionalInstructionData', ci);
  for (const a of appends.values()) {
    const seen = new Set<string>();
    const values = a.values.filter(v => { const k = typeof v === 'string' ? v : JSON.stringify(v); return !seen.has(k) && !!seen.add(k); });
    add(a.file, { NameInDatabase: a.name, $patch: true, [a.group]: { $append: { [a.field]: values } } });
  }
  // Two items may edit the same line of a game conversation: what one adds at a line plays though another takes it out.
  if (files._ConversationEdits) {
    const editsOf = new Map(mod.items.filter(i => i.type === 'convedit').map(i => [i.key, i.edits as { op: string }[]]));
    files._ConversationEdits.items = bypassLast(movesFirst(files._ConversationEdits.items), op => editsOf.get(op.id.slice(0, op.id.lastIndexOf('/')))?.[editIndex(op)]?.op === 'before');
  }
  // Scene orders within a step, of conversations and items.
  // A conversation's order holds for every time it comes up.
  for (const c of mod.conversations) { at = { conv: mod.conversations.indexOf(c) }; for (const k of sceneKeys(c)) ctx.order(k, c.order, sceneKeys(c)); }
  for (const it of mod.items) if (typeById(it.type)?.placeable) { at = { item: it.id }; ctx.order(it.key, it.order); }
  at = {};

  // The memory items made for items (flags and amounts): new variables in the mod's own set.
  for (const v of madeVars) {
    if (varNames.has(v.name) || gameVars.has(v.name)) { err(`The editor needs a memory item called “${v.name}”, but one already exists. Rename yours, or change the internal name of the item.`); continue; }
    varNames.add(v.name);
    add('_Variables', { id: id('var/' + v.name).slice(2).toLowerCase(), name: v.name, type: v.type, enumName: '', value: v.value, description: v.description,
      ...(v.from ? { $valueFrom: v.from } : {}) });
  }
  if (madeVars.length) sets.push(modSet(mod));

  // Turn schedule. The runtime applies the $steps in order and finds an anchor in the story's live schedule, so an
  // anchor must be in this story's schedule or be one of this mod's conversations placed earlier in the list.
  const steps: any[] = [];
  if (placements.length) {
    const sched = scheduleOf(ix, mod.pack);
    // A step of one of the mod's new turns ("$turn:<key>:<step>", types/turn.ts).
    const modTurns = new Map(mod.items.filter(i => i.type === 'turn' && i.kind === 'new').map(i => [i.key, Math.max(1, Math.min(10, Math.round(Number(i.steps) || 1)))]));
    const fragsOf = (g: GameIndex['gameflow'][number] | undefined) => new Set(g?.Turns.flatMap(t => t.Steps.flatMap(s => s.Fragments)) ?? []);
    const inSchedule = fragsOf(sched);
    const byKey = new Map(placements.map(p => [p.key, p]));
    const mine = new Set([...mod.conversations.flatMap(sceneKeys), ...mod.items.filter(i => typeById(i.type)?.placeable).map(i => i.key)]);
    for (const p of placements) {
      at = p.at;
      if (!sched) err(`${storyName} has no turn schedule in your game data, so the conversation can't be placed.`);
      else if (p.anchor === p.key) err('It is placed next to itself. Choose another moment under “When and where”.');
      else if (inSchedule.has(p.anchor) || byKey.has(p.anchor)) continue;
      else if (parseTurnAnchor(p.anchor)) {
        const t = parseTurnAnchor(p.anchor)!, n = modTurns.get(t.key);
        if (n === undefined) err('It is placed in a new turn your mod no longer has. Choose again under “When and where”.');
        else if (t.step > n) err(`It is placed in step ${t.step} of “${titleOf(t.key)}”, which has ${n} step${n === 1 ? '' : 's'}. Choose again under “When and where”.`);
      }
      else if (mine.has(p.anchor)) err(`It is placed next to “${titleOf(p.anchor)}”, which isn’t placed in the story itself.`);
      else {
        const other = ix.gameflow.find(g => g.StoryPack !== mod.pack && fragsOf(g).has(p.anchor));
        const otherName = other && (ix.storypacks.find(sp => sp.NameInDatabase === other.StoryPack)?.DisplayName ?? other.StoryPack);
        err(otherName ? `It is placed next to “${p.anchor}”, which is in ${otherName}, not ${storyName}.`
          : `It is placed next to “${p.anchor}”, which isn’t in ${storyName}’s schedule (was it renamed?). Choose again under “When and where”.`);
      }
    }
    // Emit each placement after the one its anchor needs.
    const state = new Map<string, 'busy' | 'done'>();
    const visit = (p: typeof placements[number]) => {
      if (state.get(p.key) === 'done') return;
      if (state.get(p.key) === 'busy') { at = p.at; err('Parts of your mod are placed next to each other in a circle, so none of them can be placed.'); return; }
      state.set(p.key, 'busy');
      const dep = byKey.get(p.anchor);
      if (dep && dep !== p) visit(dep);
      state.set(p.key, 'done');
      const t = parseTurnAnchor(p.anchor);
      // In a step of a new turn: that step, or a new step of the turn just before or after it.
      steps.push(t ? { add: [p.key], turn: t.key, ...(p.mode === 'with' ? { step: t.step } : { newStep: p.mode === 'before' ? t.step : t.step + 1 }) }
        : { add: [p.key], [p.mode]: p.anchor });
    };
    placements.forEach(visit);
  }
  steps.push(...codeOps);
  if (placements.length || turnOps.length || codeOps.length)
    add('_GameFlow', { StoryPack: mod.pack, $patch: true, ...(turnOps.length ? { $turns: turnOps } : {}), ...(steps.length ? { $steps: steps } : {}) });

  for (const h of hidden) add('_Variables', { id: id('var/' + h).slice(2).toLowerCase(), name: h, type: 'Boolean', enumName: '', value: 'False', description: 'Made by the editor: an option was picked.' });
  if (hidden.length) sets.push(modSet(mod));

  at = {};
  // New variable sets must be saved with the story pack.
  const newSets = [...new Set(sets)].filter(s => !def?.VariableSets.includes(s) && !ix.variables.some(v => v.name.startsWith(s + '.')));
  if (newSets.length && def) add('_StoryPacks', { NameInDatabase: mod.pack, $patch: true, $append: { VariableSets: newSets } });

  luaPass();
  formPass();
  return finish(manifest);

  function node(type: string, nid: string, parent: string, x: number, y: number, pins: string[][], extra: any) {
    return { Id: nid, Parent: parent, ZIndex: 0, Color: COLORS[type], Text: '', Position: { x, y }, Size: { w: 225, h: 150 },
      OutputPins: pins.map(n => ({ NextNodeIds: n })), IsStartNode: false, IsExitNode: false, ...extra };
  }
}
