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

/** A conversation, a repeat of one, or an item: anything with an internal name. */
type Named = { key: string; [k: string]: any };

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** A memory item's name where it stands as a name, not as part of a longer one ("A.B" in "A.B2" or "X.A.B"). */
const varPattern = (name: string) => new RegExp(`(?<![A-Za-z0-9_.])${esc(name)}(?![A-Za-z0-9_])`, 'g');
/** An internal name as a text in quotes, the way changes name it ("EnableNews(\"X\")"). */
const keyPattern = (key: string) => new RegExp(`(["'])${esc(key)}\\1`, 'g');

/**
 * Calls `f` on every text of the project's conversations and items (rules, changes, lines, fields, lists), and puts
 * back what it returns. The elements' own internal names and ids are left alone: they are what is renamed, not
 * references.
 */
function eachText(mod: Mod, f: (s: string) => string) {
  const own = new Set<object>();
  for (const c of mod.conversations ?? []) { if (c) own.add(c); for (const r of c?.repeats ?? []) if (r) own.add(r); }
  for (const i of mod.items ?? []) if (i) own.add(i);
  const walk = (o: any) => {
    if (Array.isArray(o)) {
      for (let i = 0; i < o.length; i++) {
        const v = o[i];
        if (typeof v === 'string') { const n = f(v); if (n !== v) o[i] = n; } else if (v && typeof v === 'object') walk(v);
      }
      return;
    }
    const mine = own.has(o);
    for (const k of Object.keys(o)) {
      if (mine && (k === 'key' || k === 'id')) continue;
      const v = o[k];
      if (typeof v === 'string') { const n = f(v); if (n !== v) o[k] = n; } else if (v && typeof v === 'object') walk(v);
    }
  };
  walk(mod.conversations ?? []);
  walk(mod.items ?? []);
}

/** The conversations and items with a text that passes `test` (their own internal names and ids left out). */
function textsOf(mod: Mod, test: (s: string) => boolean): Named[] {
  const has = (o: any, own: boolean): boolean => {
    if (typeof o === 'string') return test(o);
    if (!o || typeof o !== 'object') return false;
    if (Array.isArray(o)) return o.some(x => has(x, false));
    return Object.keys(o).some(k => !(own && (k === 'key' || k === 'id')) && (k === 'repeats' && Array.isArray(o[k]) ? o[k].some((r: any) => has(r, true)) : has(o[k], false)));
  };
  return [...(mod.conversations ?? []), ...(mod.items ?? [])].filter(el => el && has(el, true)) as Named[];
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

const keyTest = (key: string) => { const re = keyPattern(key); return (s: string) => s === key || (s.includes(key) && (re.lastIndex = 0, re.test(s))); };
const varTest = (name: string) => { const re = varPattern(name); return (s: string) => s.includes(name) && (re.lastIndex = 0, re.test(s)); };

/** Rewrites every reference to the internal name `from` (a whole text, or a text in quotes in a rule or change). */
export function renameKeyRefs(mod: Mod, from: string, to: string) {
  if (!from || from === to) return;
  const re = keyPattern(from);
  eachText(mod, s => s === from ? to : s.includes(from) ? s.replace(re, (_m, q) => `${q}${to}${q}`) : s);
}

/** Rewrites every use of the memory item `from` (in rules, changes, texts' {values} and pickers). */
export function renameVarRefs(mod: Mod, from: string, to: string) {
  if (!from || from === to) return;
  const re = varPattern(from);
  eachText(mod, s => s.includes(from) ? s.replace(re, to) : s);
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
  return textsOf(mod, s => tests.some(t => t(s))).filter(o => o !== el);
}

/** The conversations and items that use a memory item. */
export function usersOfVariable(mod: Mod, name: string): Named[] {
  return name ? textsOf(mod, varTest(name)) : [];
}
