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
// Told for each phase: a part of a text made of parts can be a group of parts told once for every phase of a war
// operation that has been played (or only the first or last one for which it says something). The operation keeps
// memory items for each phase ("What each phase keeps": Item_P1, Item_P2, … copied as each phase left them); inside the
// group, a kept item is read as that phase kept it, and the operation's "phases played" is the phase's number. So a
// history can tell every phase in its own sentence, and a paper can tell how this phase went against the last one.
//
// Parts run on with a space between them; a part whose text starts with punctuation (",", ".", ";", ":", "!", "?", a
// closing bracket or quote) runs on with none: "took Zille" + ", retaking Mave Nortus" + ".".
//
// Number formats: in a text the editor fills in (versions, parts, facts), {Set.Name:N0} shows a number with thousands
// separators ("1,850") and {Set.Name:R} in Roman numerals ("III"). The game fills in a plain text itself and knows no
// formats.
import { type Item, type Mod, modSet, uid } from './model.ts';
import type { ContentType } from './types/schema.ts';
import { phaseRecord } from './types/warop.ts';
import type { SharedRules } from './expr.ts';

export interface TextVariant { id: string; rule: string; text: string }
export interface TextChoice { id: string; rule: string; text: string }
/** A group of parts told once for each phase of a war operation played (pick: every phase, or only the first or the
 *  last one for which the group says something); para: each phase starts a new paragraph. */
export interface PhaseEach { op: string; pick: 'all' | 'first' | 'last'; para: boolean; parts: TextPart[] }
export interface TextPart { id: string; para: boolean; choices: TextChoice[]; each?: PhaseEach }
/** A text made of parts; written: the rule that writes it once (empty: kept up to date). */
export interface TextParts { written: string; parts: TextPart[] }

/** The number formats a value can have in a text the editor fills in. */
export const FORMATS: Record<string, string> = { N0: 'a number with thousands separators (1,850)', R: 'a number in Roman numerals (III)' };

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

/** A whole number in Roman numerals, in Lua ("III"; 0, negatives and numbers from 4000 as digits). */
const ROMAN = (v: string) => `(function(n) n = math.floor(tonumber(n) or 0) if n <= 0 or n >= 4000 then return tostring(n) end ` +
  `local r, vs, ss = "", {1000, 900, 500, 400, 100, 90, 50, 40, 10, 9, 5, 4, 1}, {"M", "CM", "D", "CD", "C", "XC", "L", "XL", "X", "IX", "V", "IV", "I"} ` +
  `for i = 1, 13 do while n >= vs[i] do r = r .. ss[i] n = n - vs[i] end end return r end)(${v})`;

/** A part's text that runs on from the one before with no space (it starts with punctuation). */
export const runsOn = (text: string) => /^[,.;:!?)\]”’…]/.test(text);

/** A text as a Lua expression: its words in quotes, its {…} values read from memory and joined on. */
export function textLua(text: string): string {
  const out: string[] = [];
  let last = 0;
  for (const m of text.matchAll(/\{([^{]*?)\}/g)) {
    if (m.index! > last) out.push(luaString(text.slice(last, m.index)));
    const p = m[1].trim(), f = p.match(/:([A-Za-z0-9]*)$/)?.[1];
    const v = `Variable[${luaString(f !== undefined ? p.slice(0, -f.length - 1) : p)}]`;
    out.push(f === 'N0' ? N0(v) : f === 'R' ? ROMAN(v) : `tostring(${v})`);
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

/** The parts of a text with those of its groups (told for each phase), in order: for checks and previews. */
export function allParts(parts: TextPart[]): { part: TextPart; group: PhaseEach | null }[] {
  return parts.flatMap((p): { part: TextPart; group: PhaseEach | null }[] => p.each ? (p.each.parts ?? []).map(q => ({ part: q, group: p.each! })) : [{ part: p, group: null }]);
}
/** Whether a text made of parts has a group told for each phase. */
export const hasGroups = (a: TextParts | null | undefined) => !!a?.parts?.some(p => p.each);

const escRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * The Lua that puts the text together: each part adds its first choice whose rule holds (an empty rule always holds),
 * parts run on with a space, a part that starts a paragraph closes the one before (an empty paragraph is left out).
 * A group told for each phase runs its parts once per phase played (the operation's kept flag for it is yes), with
 * every kept item read as that phase kept it and the operation's "phases played" as the phase's number.
 */
export function partsLua(a: TextParts, lua: (rule: string) => string, mod?: Mod | null, shared?: (rules: string[], name?: string) => SharedRules): string {
  const groups = hasGroups(a);
  const out = ['(function()', `local out, para${groups ? ', said' : ''} = "", ""${groups ? ', 0' : ''}`,
    `local function add(s, tight) if s ~= nil and s ~= "" then if para ~= "" and not tight then para = para .. " " end para = para .. s${groups ? ' said = said + 1' : ''} end end`,
    'local function close() if para ~= "" then if out ~= "" then out = out .. "\\n\\n" end out = out .. para end para = "" end'];
  // The parts' rules (outside the groups, where a kept item reads another copy each phase) with their shared tests
  // written once. k is the phase a group is telling.
  let topLua = lua, groupNo = 0;
  if (groups) out.push('local k = 0');
  if (shared) {
    const rules = a.parts.filter(p => !p.each).flatMap(p => p.choices.filter(c => String(c.text ?? '') !== '').map(c => String(c.rule ?? '').trim()).filter(Boolean));
    const set = shared(rules);
    if (set.prelude) out.push(set.prelude);
    topLua = r => { try { return set.lua(r); } catch { return lua(r); } };
  }
  const rowsOf = (part: TextPart, sub: (lua: string) => string, lua: (rule: string) => string): string | null => {
    const choices = part.choices.filter(c => String(c.text ?? '') !== '');
    const rows: string[] = [];
    for (const [j, c] of choices.entries()) {
      const r = String(c.rule ?? '').trim();
      const call = `add(${sub(textLua(c.text))}${runsOn(c.text) ? ', true' : ''})`;
      if (!r) { rows.push(j === 0 ? call : `else ${call}`); break; }
      rows.push(`${j === 0 ? 'if' : 'elseif'} ${sub(lua(r))} then ${call}`);
    }
    if (!rows.length) return null;
    const always = !String(choices[0]?.rule ?? '').trim();
    return always ? rows[0] : rows.join(' ') + ' end';
  };
  for (const part of a.parts) {
    if (part.para) out.push('close()');
    if (!part.each) { const r = rowsOf(part, x => x, topLua); if (r) out.push(r); continue; }
    const g = part.each, rec = mod ? phaseRecord(mod, g.op) : null;
    if (!rec || !rec.phases) continue;
    // Inside the group: Variable["Item"] of a kept item is Variable["Item_P" .. k]; "phases played" is k.
    const swaps = rec.kept.map(n => [new RegExp(`Variable\\["${escRe(n)}"\\]`, 'g'), `Variable["${n}_P" .. k]`] as [RegExp, string]);
    const played = new RegExp(`Variable\\["${escRe(rec.played)}"\\]`, 'g');
    const sub = (x: string) => swaps.reduce((acc, [re, to]) => acc.replace(re, to), x).replace(played, 'k');
    // The group's shared tests are asked again for each phase (their results forgotten as the phase changes).
    let groupLua = lua, reset = '';
    if (shared) {
      const name = `g${++groupNo}`;
      const set = shared((g.parts ?? []).flatMap(q => q.choices.filter(c => String(c.text ?? '') !== '').map(c => String(c.rule ?? '').trim()).filter(Boolean)), name);
      if (set.prelude) { out.push(sub(set.prelude)); reset = ` ${name}M = {}`; }
      groupLua = r => { try { return set.lua(r); } catch { return lua(r); } };
    }
    const body = (g.parts ?? []).map(q => [q.para ? 'close()' : '', rowsOf(q, sub, groupLua) ?? ''].filter(Boolean).join(' ')).filter(Boolean);
    if (!body.length) continue;
    out.push(`for kk = ${g.pick === 'last' ? `${rec.phases}, 1, -1` : `1, ${rec.phases}`} do k = kk${reset} if Variable["${rec.keptFlag}" .. k] == true then local before = said`,
      ...(g.para ? ['close()'] : []), ...body, ...(g.pick === 'all' ? [] : ['if said > before then break end']), 'end end');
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
  lua: (rule: string) => string = r => r, shared?: (rules: string[], name?: string) => SharedRules): Item {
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
    const set = `Variable[${luaString(slot)}] = ${wrap(k, partsLua(a, lua, mod, shared))}`;
    if (w) add(`${it.key}_Text_${k}`, [{ Condition: `(${w}) && ${writtenName(mod, it, k)} == false`, Instruction: `${set}\nVariable[${luaString(writtenName(mod, it, k))}] = true -- written once` }], true);
    // a text told over the phases is put together after the phases' copies are made
    else add(`${it.key}_Text_${k}`, [{ Condition: 'true', Instruction: set }], hasGroups(a));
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
