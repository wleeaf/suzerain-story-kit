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
//
// Made of parts: a long text can instead be put together from parts, each with its own rule (or a few choices, the
// first whose rule holds); a part with no choice that holds is left out. Parts run on as sentences, joined by a space;
// a part can start a new paragraph, and a paragraph with nothing in it is left out. The text is either kept up to date
// (like versions) or written once, the first time a rule holds, and then kept as it was (a dispatch about the phase
// just fought, read again later, still tells that phase). A text written once is written after the mod's facts are
// checked, so it reads them as they stand.
//
// Number formats: in a text the editor fills in (versions, parts, facts), {Set.Name:N0} shows a number with thousands
// separators ("1,850"). The game fills in a plain text itself and knows no formats.
import { type Item, type Mod, modSet, uid } from './model.ts';
import type { ContentType } from './types/schema.ts';

export interface TextVariant { id: string; rule: string; text: string }
export interface TextChoice { id: string; rule: string; text: string }
export interface TextPart { id: string; para: boolean; choices: TextChoice[] }
/** A text made of parts; written: the rule that writes it once (empty: kept up to date). */
export interface TextParts { written: string; parts: TextPart[] }

/** The number formats a value can have in a text the editor fills in. */
export const FORMATS: Record<string, string> = { N0: 'a number with thousands separators (1,850)' };

/** The {…} values a text shows: the names between braces, as the game reads them (a format after ":" left off). */
export function placeholders(text: string): string[] {
  return [...(text ?? '').matchAll(/\{([^{]*?)\}/g)].map(m => m[1].trim().replace(/:[A-Za-z0-9]*$/, ''));
}

/** The formats a text asks for ({Set.Name:N0}), with the value they format. */
export function formatsUsed(text: string): { name: string; format: string }[] {
  return [...(text ?? '').matchAll(/\{([^{]*?)\}/g)].map(m => m[1].trim()).filter(p => /:[A-Za-z0-9]*$/.test(p))
    .map(p => ({ name: p.replace(/:[A-Za-z0-9]*$/, ''), format: p.slice(p.lastIndexOf(':') + 1) }));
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

/** A whole number with thousands separators, in Lua (arithmetic only, so it needs nothing but math.floor). */
const N0 = (v: string) => `(function(n) n = math.floor(tonumber(n) or 0) local neg = n < 0 if neg then n = -n end local s = "" ` +
  `while n >= 1000 do local r = n % 1000 s = "," .. (r < 10 and "00" or (r < 100 and "0" or "")) .. tostring(r) .. s n = math.floor(n / 1000) end ` +
  `s = tostring(n) .. s if neg then s = "-" .. s end return s end)(${v})`;

/** A text as a Lua expression: its words in quotes, its {…} values read from memory and joined on. */
export function textLua(text: string): string {
  const out: string[] = [];
  let last = 0;
  for (const m of text.matchAll(/\{([^{]*?)\}/g)) {
    if (m.index! > last) out.push(luaString(text.slice(last, m.index)));
    const p = m[1].trim(), f = p.match(/:([A-Za-z0-9]*)$/)?.[1];
    const v = `Variable[${luaString(f !== undefined ? p.slice(0, -f.length - 1) : p)}]`;
    out.push(f === 'N0' ? N0(v) : `tostring(${v})`);
    last = m.index! + m[0].length;
  }
  if (last < text.length || out.length === 0) out.push(luaString(text.slice(last)));
  return out.join(' .. ');
}

// ---------------------------------------------------------------- texts made of parts

export const newChoice = (rule = '', text = ''): TextChoice => ({ id: uid(), rule, text });
export const newPart = (para = false, choices: TextChoice[] = [newChoice()]): TextPart => ({ id: uid(), para, choices });

/** The fields of an item made of parts (top-level long texts with at least one part). */
export function partsFields(it: Item, ty: ContentType): string[] {
  const keys = new Set(ty.parts.flatMap(p => p.fields).filter(f => f.kind === 'longtext').map(f => f.key));
  return Object.entries((it.assembly ?? {}) as Record<string, TextParts>)
    .filter(([k, a]) => keys.has(k) && Array.isArray(a?.parts) && a.parts.length > 0).map(([k]) => k);
}

/** The yes/no memory item that says a text written once has been written. */
export const writtenName = (mod: Mod, it: Item, key: string) => `${slotName(mod, it, key)}_Written`;

/**
 * The Lua that puts the text together: each part adds its first choice whose rule holds (an empty rule always holds),
 * parts run on with a space, a part that starts a paragraph closes the one before (an empty paragraph is left out).
 */
export function partsLua(a: TextParts, lua: (rule: string) => string): string {
  const out = ['(function()', 'local out, para = "", ""',
    'local function add(s) if s ~= nil and s ~= "" then if para ~= "" then para = para .. " " end para = para .. s end end',
    'local function close() if para ~= "" then if out ~= "" then out = out .. "\\n\\n" end out = out .. para end para = "" end'];
  for (const part of a.parts) {
    if (part.para) out.push('close()');
    const choices = part.choices.filter(c => String(c.text ?? '') !== '');
    const rows: string[] = [];
    for (const [j, c] of choices.entries()) {
      const r = String(c.rule ?? '').trim();
      if (!r) { rows.push(j === 0 ? `add(${textLua(c.text)})` : `else add(${textLua(c.text)})`); break; }
      rows.push(`${j === 0 ? 'if' : 'elseif'} ${lua(r)} then add(${textLua(c.text)})`);
    }
    if (!rows.length) continue;
    const always = !String(choices[0]?.rule ?? '').trim();
    out.push(always ? rows[0] : rows.join(' ') + ' end');
  }
  out.push('close()', 'return out', 'end)()');
  return out.join('\n');
}

/** The memory item that holds the game's own text of a field, for a field of a game record's edit whose versions fall
 *  back on the game's text (ContentType.gameText): it starts with the game's text (the runtime's "$valueFrom"). */
export const gameSlotName = (mod: Mod, it: Item, key: string) => `${modSet(mod)}.TextGame_${it.key}_${key}`;

/** A field's fallback: the game's own text, when the field's own text is empty and the type knows the game's text. */
function fallbackOf(mod: Mod, it: Item, ty: ContentType, key: string) {
  if (String(it[key] ?? '').trim()) return null;
  const from = ty.gameText?.(it, key);
  return from ? { name: gameSlotName(mod, it, key), from } : null;
}

/** The memory items the versions and parts need: one text item per field with versions or parts, and a yes/no for a
 *  text written once. */
export function variantMemory(mod: Mod, it: Item, ty: ContentType): ReturnType<NonNullable<ContentType['memory']>> {
  if (ty.ownsText?.(it)) return [];
  const parts = partsFields(it, ty);
  const games = [...new Set([...variantFields(it, ty), ...parts])].flatMap(k => {
    const f = fallbackOf(mod, it, ty, k);
    return f ? [{ name: f.name, type: 'String' as const, value: '', description: `Made by the editor: the game’s own text of “${it.title || it.key}” (${k}), shown while no version holds.`, from: f.from }] : [];
  });
  return [...games,
    ...variantFields(it, ty).filter(k => !parts.includes(k)).map(k => ({
      name: slotName(mod, it, k), type: 'String' as const, value: '',
      description: `Made by the editor: the version of “${it.title || it.key}” (${k}) the game shows now.`,
    })),
    ...parts.flatMap(k => [
      { name: slotName(mod, it, k), type: 'String' as const, value: '', description: `Made by the editor: the text of “${it.title || it.key}” (${k}), put together from its parts.` },
      ...(String(it.assembly[k].written ?? '').trim() ? [{ name: writtenName(mod, it, k), type: 'Boolean' as const, value: 'False',
        description: `Made by the editor: the text of “${it.title || it.key}” (${k}) has been written, and is kept as it was.` }] : []),
    ]),
  ];
}

/**
 * The item as its type should compile it: each field with versions reads its memory item instead. Adds the
 * conditional instruction that keeps those memory items up to date (rows in order, each only while the rules before it
 * don't hold, the text itself last).
 */
export function withVariants(it: Item, ty: ContentType, mod: Mod, add: (key: string, rows: { Condition: string; Instruction: string }[], last?: boolean) => void,
  lua: (rule: string) => string = r => r): Item {
  if (ty.ownsText?.(it)) return it;
  const parts = partsFields(it, ty);
  const fields = variantFields(it, ty).filter(k => !parts.includes(k));
  if (!fields.length && !parts.length) return it;
  const shown: Item = { ...it };
  // A type may put a separator before a text that isn't empty (a paragraph added to a game text), and fall back on the
  // game's own text when no version holds and the field's own text is empty (a game record's edit).
  const leadOf = (k: string) => ty.textLead?.(it, k) ?? '';
  const wrap = (k: string, expr: string) => {
    const lead = leadOf(k), fb = fallbackOf(mod, it, ty, k);
    if (!lead && !fb) return expr;
    return `(function() local s = ${expr} if s == nil or s == "" then return ${fb ? `Variable[${luaString(fb.name)}] or ""` : '""'} end return ${lead ? `${luaString(lead)} .. ` : ''}s end)()`;
  };
  for (const k of parts) {
    // One row: the text put together in Lua. Written once: only while its rule holds and it is not written yet, then
    // marked written; checked after the mod's facts (added last).
    const slot = slotName(mod, it, k), a = it.assembly[k] as TextParts, w = String(a.written ?? '').trim();
    const set = `Variable[${luaString(slot)}] = ${wrap(k, partsLua(a, lua))}`;
    if (w) add(`${it.key}_Text_${k}`, [{ Condition: `(${w}) && ${writtenName(mod, it, k)} == false`, Instruction: `${set}\nVariable[${luaString(writtenName(mod, it, k))}] = true -- written once` }], true);
    else add(`${it.key}_Text_${k}`, [{ Condition: 'true', Instruction: set }]);
    shown[k] = `{${slot}}`;
  }
  for (const k of fields) {
    const slot = slotName(mod, it, k);
    const list = (it.variants[k] as TextVariant[]).filter(v => v.rule.trim());
    const rows: { Condition: string; Instruction: string }[] = [];
    const earlier: string[] = [];
    for (const v of list) {
      rows.push({ Condition: [`(${v.rule.trim()})`, ...earlier.map(r => `!(${r})`)].join(' && '), Instruction: `Variable[${luaString(slot)}] = ${wrap(k, textLua(v.text))}` });
      earlier.push(v.rule.trim());
    }
    rows.push({ Condition: earlier.map(r => `!(${r})`).join(' && ') || 'true', Instruction: `Variable[${luaString(slot)}] = ${wrap(k, textLua(String(it[k] ?? '')))}` });
    add(`${it.key}_Text_${k}`, rows);
    shown[k] = `{${slot}}`;
  }
  return shown;
}
