// References by name. Conversations and items are found by their internal name (a change's EnableNews("HugoVisits_Hugo"),
// a scene order's list, a status's map place, ...), and memory items by theirs ("HugoVisits.MetHugo" in rules, changes,
// texts and pickers); items also make memory items named after their internal name (a news article's "published" flag,
// a decree's "available" flag, a text's versions). Renaming one of them here rewrites every reference across the
// project in the same step, so the project is never left pointing at a name that is gone.
//
// A rename happens once the writer is done with the name (the box's change event), not on every keystroke: the
// project stays consistent while they type, and a big project is walked once, not once per letter.
import { type Mod } from './model.ts';
import { typeById } from './types/index.ts';
import { variantMemory } from './textvariants.ts';
import { warFacts } from './types/warop.ts';
import { MAP_PREFIX } from './types/warmap.ts';
import { parseTurnAnchor, turnAnchor } from './types/turn.ts';
import type { Field } from './types/schema.ts';

/** A conversation, a repeat of one, or an item: anything with an internal name. */
type Named = { key: string; [k: string]: any };

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** A memory item's name where it stands as a name, not as part of a longer one ("A.B" in "A.B2" or "X.A.B"). */
const varPattern = (name: string) => new RegExp(`(?<![A-Za-z0-9_.])${esc(name)}(?![A-Za-z0-9_])`, 'g');

/**
 * What a text of the project is. "words": the player reads them (a line, a title, a description), so a name in them is
 * a name of the story, not a reference; only a {Set.Name} in them shows a memory item. Everything else (rules, changes,
 * picked names) is made of references.
 */
type Visit = (s: string, words: boolean) => string;

/** The names words go by where no form's field says so: conversations, their lines and options, texts' versions and
 *  parts, conversation edits. */
const WORDS = new Set(['text', 'menu', 'title', 'subtitle', 'heading', 'description', 'name']);
const fieldsOf = new WeakMap<object, Map<string, Field>>();
function fieldMap(fields: Field[], owner: object): Map<string, Field> {
  let m = fieldsOf.get(owner);
  if (!m) fieldsOf.set(owner, m = new Map(fields.map(f => [f.key, f])));
  return m;
}
const formOf = (el: any): Map<string, Field> | undefined => {
  const ty = typeof el?.type === 'string' ? typeById(el.type) : undefined;
  return ty && fieldMap(ty.parts.flatMap(p => p.fields), ty);
};
const wordsAt = (k: string, f: Field | undefined) => f ? (f.kind === 'text' || f.kind === 'longtext') && !f.code : WORDS.has(k);

/** Calls `f` on every text of `o` and puts back what it returns; `own`: `o` is an element, whose own internal name and
 *  id are left alone (they are what is renamed, not references); `form`: the fields `o` holds, when a form says. */
function visit(o: any, f: Visit, own: boolean, form?: Map<string, Field>, words = false) {
  if (!o || typeof o !== 'object') return;
  const list = Array.isArray(o);
  for (const k of list ? o.keys() : Object.keys(o)) {
    if (own && (k === 'key' || k === 'id')) continue;
    const v = o[k];
    const at = list ? undefined : form?.get(k as string);
    const w = list ? words : wordsAt(k as string, at);
    if (typeof v === 'string') { const n = f(v, w); if (n !== v) o[k] = n; }
    else if (v && typeof v === 'object') {
      if (own && k === 'repeats' && Array.isArray(v)) v.forEach(r => visit(r, f, true));
      else visit(v, f, false, list ? form : at?.kind === 'list' ? fieldMap(at.fields, at) : undefined, w);
    }
  }
}

/** Calls `f` on every text of the project's conversations and items (rules, changes, lines, fields, lists), and puts
 *  back what it returns. */
function eachText(mod: Mod, f: Visit) {
  for (const c of mod.conversations ?? []) visit(c, f, true);
  for (const i of mod.items ?? []) visit(i, f, true, formOf(i));
}

/** The conversations and items with a text that passes `test` (their own internal names and ids left out). */
function textsOf(mod: Mod, test: (s: string, words: boolean) => boolean): Named[] {
  return ([...(mod.conversations ?? []), ...(mod.items ?? [])].filter(Boolean) as Named[]).filter(el => {
    let hit = false;
    visit(el, (s, w) => { hit ||= test(s, w); return s; }, true, formOf(el));
    return hit;
  });
}

/** What an older save holds goes by its older names, whatever they are called now: Old("Set.Name") in an “older saves”
 *  row is never rewritten. */
const OLD = /(\bOld\(\s*(?:"[^"]*"|'[^']*')\s*\))/;
const exceptOld = (s: string, f: (part: string) => string) => s.includes('Old(') ? s.split(OLD).map((p, i) => i % 2 ? p : f(p)).join('') : f(s);

/** Rewrites the texts in quotes that are `from` and stand among a function's values, the way changes name an element
 *  (EnableNews("X")). A text a rule compares with (Set.Mood == "X") is the writer's own. */
function renameArgs(s: string, from: string, to: string): string {
  if (!s.includes(from)) return s;
  const open: boolean[] = [];
  let out = '', call = '';
  for (let i = 0; i < s.length;) {
    const c = s[i];
    if (c === '"' || c === "'") {
      let j = i + 1;
      while (j < s.length && s[j] !== c) j += s[j] === '\\' ? 2 : 1;
      out += open.at(-1) && s.slice(i + 1, j) === from ? c + to + c : s.slice(i, j + 1);
      i = j + 1; call = '';
      continue;
    }
    if (/[A-Za-z0-9_.]/.test(c)) call = /[A-Za-z0-9_.]/.test(s[i - 1] ?? '') ? call + c : c;
    else if (c === '(') { open.push(!!call && !/^(?:if|elseif|and|or|not|while|return|\d.*)$/.test(call)); call = ''; }
    else { if (c === ')') open.pop(); if (!/\s/.test(c)) call = ''; }
    out += c; i++;
  }
  return out;
}

/** The texts that name an element as a part of them: a step of a new turn ("$turn:X:2"), a war map ("map:X"). */
function renameKeyIn(s: string, from: string, to: string): string {
  if (s === from) return to;
  if (s === MAP_PREFIX + from) return MAP_PREFIX + to;
  const t = parseTurnAnchor(s);
  if (t) return t.key === from ? turnAnchor(to, t.step) : s;
  return exceptOld(s, p => renameArgs(p, from, to));
}
/** A memory item's new name in a text; in words, only where a {…} shows it. */
function renameVarIn(s: string, re: RegExp, to: string, words: boolean): string {
  return words ? s.replace(/\{[^{}]*\}/g, m => m.replace(re, () => to)) : exceptOld(s, p => p.replace(re, () => to));
}

/** The memory items an item makes that are named after its internal name, in a fixed order (renamed in pairs). */
export function madeNames(mod: Mod, el: Named): string[] {
  const ty = mod.items.includes(el as any) ? typeById((el as any).type) : undefined;
  if (!ty) return [];
  try {
    return [
      ...(ty.memory?.(el as any, mod) ?? []).map(v => v.name),
      ...variantMemory(mod, el as any, ty).map(v => v.name),
      ...(ty.id === 'warop' ? Object.values(warFacts(mod, el as any)).map(f => f.name) : []),
    ];
  } catch { return []; }
}

const keyTest = (key: string) => (s: string, words: boolean) => !words && s.includes(key) && renameKeyIn(s, key, key + '_') !== s;
const varTest = (name: string) => { const re = varPattern(name); return (s: string, words: boolean) => s.includes(name) && renameVarIn(s, re, name + '_', words) !== s; };

/** Rewrites every reference to the internal name `from`: a picked name, or a text in quotes a rule or change gives a
 *  function. Words the player reads are left as they are, whatever they say. */
export function renameKeyRefs(mod: Mod, from: string, to: string) {
  if (!from || from === to) return;
  eachText(mod, (s, words) => words || !s.includes(from) ? s : renameKeyIn(s, from, to));
}

/** Rewrites every use of the memory item `from` (in rules, changes, texts' {values} and pickers), and the {values} of
 *  the translations: they are kept by the English text, so a text whose English changes with the name keeps its own. */
export function renameVarRefs(mod: Mod, from: string, to: string) {
  if (!from || from === to) return;
  const re = varPattern(from);
  eachText(mod, (s, words) => s.includes(from) ? renameVarIn(s, re, to, words) : s);
  for (const [lang, table] of Object.entries(mod.lang ?? {})) {
    if (!Object.entries(table).some(([en, tr]) => en.includes(from) || tr.includes(from))) continue;
    const now = Object.entries(table).map(([en, tr]) => [renameVarIn(en, re, to, true), renameVarIn(tr, re, to, true), en] as const);
    // (should the new text be in the table already, the one the mod's text had wins)
    mod.lang![lang] = Object.fromEntries([...now.filter(([e, , en]) => e === en), ...now.filter(([e, tr, en]) => e !== en && tr.trim())].map(([e, tr]) => [e, tr]));
  }
}

/** Why `key` can't be this element's new internal name, or '' when it can. */
export function keyProblem(mod: Mod, el: object, key: string): string {
  if (!/^[A-Za-z0-9_]+$/.test(key)) return 'Use only letters, digits and _.';
  const others = [...mod.conversations.flatMap(c => [c, ...(c.repeats ?? [])]), ...mod.items].filter(o => o !== el);
  if (others.some(o => o.key === key)) return 'Another part of your mod already has this internal name.';
  return '';
}

/**
 * Gives a conversation, repeat or item a new internal name, and rewrites everything that names it, or a memory item
 * named after it, to match. Returns false (and changes nothing) when another part of the mod has that name.
 */
export function renameElement(mod: Mod, el: Named, to: string): boolean {
  const from = el.key;
  if (from === to) return true;
  if ([...mod.conversations.flatMap(c => [c, ...(c.repeats ?? [])]), ...mod.items].some(o => o !== el && o.key === to)) return false;
  // Another element with the old name (a duplicate the writer has yet to fix) keeps the references.
  const shared = [...mod.conversations.flatMap(c => [c, ...(c.repeats ?? [])]), ...mod.items].some(o => o !== el && o.key === from);
  const before = madeNames(mod, el);
  el.key = to;
  const after = madeNames(mod, el);
  if (!shared) renameKeyRefs(mod, from, to);
  if (before.length === after.length) before.forEach((b, i) => { if (b !== after[i]) renameVarRefs(mod, b, after[i]); });
  return true;
}

/** Why `name` can't be the memory item `v`'s new name, or '' when it can. */
export function varProblem(mod: Mod, v: object, name: string): string {
  if (!/^[A-Za-z_]\w*\.[A-Za-z_]\w*$/.test(name)) return 'Give it a name that starts with a letter.';
  if (mod.variables.some(o => o !== v && o.name === name)) return 'Another memory item already has this name.';
  return '';
}

/** Renames a memory item of the mod and every use of it. Returns false (changing nothing) when the name can't be used. */
export function renameVariable(mod: Mod, v: { name: string }, to: string): boolean {
  if (v.name === to) return true;
  if (varProblem(mod, v, to)) return false;
  const from = v.name;
  const shared = mod.variables.some(o => o !== v && o.name === from);
  v.name = to;
  if (!shared) renameVarRefs(mod, from, to);
  return true;
}

/** The conversations and items that name this element, or a memory item named after it (itself left out). */
export function usersOfElement(mod: Mod, el: Named): Named[] {
  const keys = [el.key, ...((el as any).repeats ?? []).map((r: Named) => r.key)].filter(Boolean);
  const tests = [...keys.map(keyTest), ...madeNames(mod, el).map(varTest)];
  return textsOf(mod, (s, w) => tests.some(t => t(s, w))).filter(o => o !== el);
}

/** The conversations and items that use a memory item. */
export function usersOfVariable(mod: Mod, name: string): Named[] {
  return name ? textsOf(mod, varTest(name)) : [];
}
