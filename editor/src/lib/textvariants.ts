// Text built from the story's state, for the long texts of items (a decision's description, a news article, a report).
//
// Values: a text may show a memory item's value as {Set.Name}. The game fills these in itself each time it shows the
// text (StringExtensions.ToVariableFormatted: every {…} becomes the variable's value, in one pass).
//
// Versions: a text may have other versions, each shown while its rule holds (the first that holds wins; with none, the
// text itself). The text the game reads is then one placeholder, {Set.Text_<item>_<field>}, a memory item of the mod
// that a repeating conditional instruction rewrites after every step and every scene (and the runtime runs it again
// just before the game fills in the text, so a text shown mid-scene is current too). Because the game fills in
// placeholders in one pass only, a version's own {…} values are filled in by that instruction (in Lua, which the game
// runs as it is since it names Variable["…"]), not left for the game.
import { type Item, type Mod, modSet, uid } from './model.ts';
import type { ContentType } from './types/schema.ts';

export interface TextVariant { id: string; rule: string; text: string }

/** The {…} values a text shows: the names between braces, as the game reads them. */
export function placeholders(text: string): string[] {
  return [...(text ?? '').matchAll(/\{([^{]*?)\}/g)].map(m => m[1].trim());
}

/** The fields of an item with other versions (top-level long texts with at least one version). */
export function variantFields(it: Item, ty: ContentType): string[] {
  const keys = new Set(ty.parts.flatMap(p => p.fields).filter(f => f.kind === 'longtext').map(f => f.key));
  return Object.entries((it.variants ?? {}) as Record<string, TextVariant[]>)
    .filter(([k, list]) => keys.has(k) && Array.isArray(list) && list.length > 0).map(([k]) => k);
}

export const slotName = (mod: Mod, it: Item, key: string) => `${modSet(mod)}.Text_${it.key}_${key}`;

export const newVariant = (rule = '', text = ''): TextVariant => ({ id: uid(), rule, text });

const luaString = (s: string) => '"' + s.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\n').replace(/\r/g, '\\r').replace(/\t/g, '\\t') + '"';

/** A text as a Lua expression: its words in quotes, its {…} values read from memory and joined on. */
export function textLua(text: string): string {
  const out: string[] = [];
  let last = 0;
  for (const m of text.matchAll(/\{([^{]*?)\}/g)) {
    if (m.index! > last) out.push(luaString(text.slice(last, m.index)));
    out.push(`tostring(Variable[${luaString(m[1].trim())}])`);
    last = m.index! + m[0].length;
  }
  if (last < text.length || out.length === 0) out.push(luaString(text.slice(last)));
  return out.join(' .. ');
}

/** The memory items the versions need: one text item per field with versions. */
export function variantMemory(mod: Mod, it: Item, ty: ContentType): ReturnType<NonNullable<ContentType['memory']>> {
  return variantFields(it, ty).map(k => ({
    name: slotName(mod, it, k), type: 'String' as const, value: '',
    description: `Made by the editor: the version of “${it.title || it.key}” (${k}) the game shows now.`,
  }));
}

/**
 * The item as its type should compile it: each field with versions reads its memory item instead. Adds the
 * conditional instruction that keeps those memory items up to date (rows in order, each only while the rules before it
 * don't hold, the text itself last).
 */
export function withVariants(it: Item, ty: ContentType, mod: Mod, add: (key: string, rows: { Condition: string; Instruction: string }[]) => void): Item {
  const fields = variantFields(it, ty);
  if (!fields.length) return it;
  const shown: Item = { ...it };
  for (const k of fields) {
    const slot = slotName(mod, it, k);
    const list = (it.variants[k] as TextVariant[]).filter(v => v.rule.trim());
    const rows: { Condition: string; Instruction: string }[] = [];
    const earlier: string[] = [];
    for (const v of list) {
      rows.push({ Condition: [`(${v.rule.trim()})`, ...earlier.map(r => `!(${r})`)].join(' && '), Instruction: `Variable[${luaString(slot)}] = ${textLua(v.text)}` });
      earlier.push(v.rule.trim());
    }
    rows.push({ Condition: earlier.map(r => `!(${r})`).join(' && ') || 'true', Instruction: `Variable[${luaString(slot)}] = ${textLua(String(it[k] ?? ''))}` });
    add(`${it.key}_Text_${k}`, rows);
    shown[k] = `{${slot}}`;
  }
  return shown;
}
