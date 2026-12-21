// Translations of a mod's texts into the game's other languages (Options → Language): Chinese, Japanese, Czech and
// Brazilian Portuguese. A player who plays in one of them reads, for each text of the mod:
//   the mod's translation into that language, if it has one for the text as it is now;
//   else the mod's English (also for a game text the mod rewrote: never the game's old translation of it).
// The project keeps them by language and English text (`mod.lang[language][english] = translation`), so a text keeps
// its translation while its English stays the same, and loses it when the English is rewritten (it is then listed as no
// longer used). The compile writes lang/<Language>.json for the runtime (runtime/Localisation.cs): each translated
// text of the built mod, named by its record's or line's id (or a game record's file and name) and the fingerprint of
// its English.
import { modMigrators, type Mod } from './model.ts';
import { fpText } from './fingerprint.ts';

/** The game's languages besides English, by the name the runtime and the lang/ files use, with what Options shows. */
export const LANGUAGES: [string, string][] = [
  ['Chinese', 'Chinese (中文)'], ['Japanese', 'Japanese (日本語)'], ['Czech', 'Czech (Čeština)'], ['BrazilianPortuguese', 'Brazilian Portuguese (Português do Brasil)'],
];
export const languageName = (l: string) => LANGUAGES.find(([k]) => k === l)?.[1] ?? l;

/** language → English text → its translation. */
export type Translations = Record<string, Record<string, string>>;

// Projects from before translations have none; anything else is dropped rather than crash the editor.
modMigrators.push(m => {
  if (m.lang == null) return;
  if (typeof m.lang !== 'object' || Array.isArray(m.lang)) { delete m.lang; return; }
  for (const [l, t] of Object.entries(m.lang)) {
    if (!LANGUAGES.some(([k]) => k === l) || !t || typeof t !== 'object' || Array.isArray(t)) { delete m.lang[l]; continue; }
    for (const [en, tr] of Object.entries(t as Record<string, unknown>)) if (typeof tr !== 'string') delete (t as any)[en];
  }
});

/** One text of the built mod a player reads: where it is (a record of the mod or the game, or a line), and its English. */
export interface ModText {
  /** The record's or line's id; or, for a game record the mod changes by name, its file and name. */
  id?: string; file?: string; name?: string;
  /** The field (for people; the runtime matches on the English). */
  field: string;
  /** What the editor calls the thing it is in: a conversation's or item's title, or the record's name. */
  group: string;
  english: string;
}

/** Fields that hold words a player reads, by the last part of their name. The rest (rules, changes, names in the
 *  database, pictures, …) is never offered. */
const TEXT_FIELD = /(Title|Subtitle|Description|Text|Name|Heading|Year|Message)$/;
const NOT_TEXT = new Set(['NameInDatabase', 'DisplayName', 'StatName_Internal', 'ImageName', 'SpriteName']);
const isText = (key: string) => TEXT_FIELD.test(key) && !NOT_TEXT.has(key) && !/Variable|Instruction|Condition|Image|Sprite|Icon|Sound|Music/.test(key);

/** Every text of the built mod a player reads (the compile's files), once per place. */
export function modTexts(mod: Mod, out: { files: Record<string, { items: any[] }>; graphs?: Record<string, { nodes: Record<string, unknown> }> }): ModText[] {
  const texts: ModText[] = [];
  const seen = new Set<string>();
  const titleOf = new Map<string, string>();
  for (const c of mod.conversations) titleOf.set(c.key, c.title || c.key);
  for (const it of mod.items) if (it.key) titleOf.set(it.key, it.title || it.key);
  // Edits of the game's records go by the record's name: a record edit's record, a text edit's or decree edit's target.
  for (const it of mod.items) {
    const name = it.mode !== 'new' && typeof it.record === 'string' && it.record ? it.record
      : typeof it.target === 'string' && it.target.includes('/') ? it.target.slice(it.target.indexOf('/') + 1) : typeof it.decree === 'string' ? it.decree : '';
    if (name && !titleOf.has(name)) titleOf.set(name, it.title || name);
  }
  // A line's conversation: the conversation whose flow graph has it (a game conversation's for an edit).
  const lineIn = new Map<string, string>();
  for (const [key, g] of Object.entries(out.graphs ?? {})) {
    const k = key.startsWith('edit:') ? key.slice(5) : key;
    const edit = mod.items.find(i => i.type === 'convedit' && i.conversation === k);
    const title = titleOf.get(k) ?? (edit ? edit.title || k : k);
    for (const id of Object.keys(g.nodes ?? {})) if (!lineIn.has(id)) lineIn.set(id, title);
  }
  const push = (t: ModText) => {
    if (typeof t.english !== 'string' || !t.english.trim()) return;
    const k = `${t.id ?? t.file + '\0' + t.name}\0${fpText(t.english)}`;
    if (seen.has(k)) return;
    seen.add(k); texts.push(t);
  };
  // The strings of a record at fields that hold words, with their paths ("DecisionProperties.Options.0.Text").
  const walk = (v: any, path: string, at: (path: string, s: string) => void) => {
    if (Array.isArray(v)) v.forEach((x, i) => walk(x, path ? `${path}.${i}` : String(i), at));
    else if (v && typeof v === 'object') {
      for (const [k, x] of Object.entries(v)) {
        if (k === '$set' && x && typeof x === 'object') { for (const [p, y] of Object.entries(x)) walk(y, path ? `${path}.${p}` : p, at); continue; }
        if (k.startsWith('$')) continue;
        walk(x, path ? `${path}.${k}` : k, at);
      }
    } else if (typeof v === 'string') { const last = path.split('.').filter(p => !/^\d+$/.test(p)).at(-1) ?? ''; if (isText(last)) at(path, v); }
  };
  for (const [file, { items }] of Object.entries(out.files)) {
    if (file.startsWith('_')) continue;
    for (const it of items ?? []) {
      if (!it || typeof it !== 'object' || it.$remove) continue;
      if (file.startsWith('Flow')) {
        if (file !== 'FlowDialogueFragmentData' || typeof it.Id !== 'string') continue;
        const group = lineIn.get(it.Id) ?? 'Conversation lines';
        for (const f of ['Text', 'MenuText']) if (typeof it[f] === 'string') push({ id: it.Id, field: f, group, english: it[f] });
        continue;
      }
      const name = typeof it.NameInDatabase === 'string' ? it.NameInDatabase : undefined;
      // A record the mod makes has its own id; a game record the mod changes ("$patch") is named by its name.
      const where = it.$patch ? (name ? { file, name } : null) : typeof it.Id === 'string' ? { id: it.Id } : name ? { file, name } : null;
      if (!where) continue;
      const group = (name && titleOf.get(name)) ?? name ?? file;
      walk(it, '', (field, s) => push({ ...where, field, group, english: s }));
    }
  }
  // Conversation edits: a game line the mod rewrites, and the new lines it puts in.
  for (const op of out.files._ConversationEdits?.items ?? []) {
    const edit = mod.items.find(i => i.type === 'convedit' && i.conversation === op.conversation);
    const group = edit?.title || op.conversation || 'Conversation edits';
    if (op.op === 'replaceText' && typeof op.anchor === 'string') {
      if (typeof op.text === 'string') push({ id: op.anchor, field: 'Text', group, english: op.text });
      if (typeof op.menuText === 'string') push({ id: op.anchor, field: 'MenuText', group, english: op.menuText });
    }
    for (const n of Array.isArray(op.nodes) ? op.nodes : []) {
      if (!n || typeof n.Id !== 'string') continue;
      for (const f of ['Text', 'MenuText']) if (typeof n[f] === 'string') push({ id: n.Id, field: f, group: lineIn.get(n.Id) ?? group, english: n[f] });
    }
  }
  return texts;
}

/** The lang/<Language>.json files of the built mod (language → file), and the translations no text of the mod has any
 *  more (language → English texts). */
export function langFiles(mod: Mod, texts: ModText[]): { files: Record<string, { texts: any[] }>; unused: Record<string, string[]> } {
  const files: Record<string, { texts: any[] }> = {}, unused: Record<string, string[]> = {};
  for (const [lang] of LANGUAGES) {
    const table = mod.lang?.[lang];
    if (!table) continue;
    // Matched on the English as the runtime does (its fingerprint: spaces and line ends around it don't count).
    const byFp = new Map<string, string>();
    for (const [en, tr] of Object.entries(table)) if (tr.trim()) byFp.set(fpText(en), tr);
    const used = new Set<string>();
    const list: any[] = [];
    for (const t of texts) {
      const fp = fpText(t.english), tr = byFp.get(fp);
      if (tr === undefined) continue;
      used.add(fp);
      list.push({ ...(t.id ? { id: t.id } : { file: t.file, name: t.name }), field: t.field, expect: fp, text: tr });
    }
    if (list.length) files[lang] = { texts: list };
    const left = Object.entries(table).filter(([en, tr]) => tr.trim() && !used.has(fpText(en))).map(([en]) => en);
    if (left.length) unused[lang] = left;
  }
  return { files, unused };
}

/** The texts the Translations page lists: all, or those without a translation, with those written since that was asked
 *  for (`kept`): a text doesn't leave the list under the writer's hands at its first letter. */
export const textsToShow = <T extends { english: string }>(rows: T[], table: Record<string, string>, onlyMissing: boolean, kept: { has(en: string): boolean }): T[] =>
  onlyMissing ? rows.filter(r => kept.has(r.english) || !(table[r.english] ?? '').trim()) : rows;
