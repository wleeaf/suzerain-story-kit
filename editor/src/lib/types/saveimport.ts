// Older saves: what a save made with an older version of the mod becomes when it is loaded with this one. A mod that
// changes how it keeps its story (memory items renamed, a value worked out another way, a war's phases kept as
// copies) would otherwise start such a save from its starting values: a war declared two turns ago reads as never
// declared. The values of the older version are read once, when the save is loaded (the runtime's SaveImportBridge),
// from where it kept them:
//   - "moddingkit": the file SuzerainModdingKit kept next to each save (moddingkit/<save>.json, "Variables"), for a
//     save of a mod made with that kit, which kept its values out of the game's save;
//   - "save": the save itself, values of the mod's own value set under names this version no longer has.
// Then: the values whose names this version still has are copied (when "copy" is on), each row sets a memory item from
// the older values, the copies an operation keeps for each phase that are lists of names are worked out again from the
// other copies, and a yes/no of the item turns yes. The war board kept in the save (the game resumes the next phase
// from it) gets this version's names for the older phase scenes and unit types.
//
// A save is imported only when it holds none of the mod's values ("moddingkit"), or holds the mod's values but not the
// item's yes/no ("save"): a save made with this version never is, and a new game never is.
import { keyBody, modSet, type Mod } from '../model.ts';
import { parse, type Node } from '../expr.ts';
import { textLua } from '../textvariants.ts';
import { flagName, type ContentType } from './schema.ts';
import { phaseRecord } from './warop.ts';

export const FROM: [string, string][] = [
  ['moddingkit', 'the file SuzerainModdingKit kept next to each save (moddingkit/<save>.json)'],
  ['save', 'the save itself, under the older names'],
];
/** What a row's value may call: the older values and three helpers for the lists older versions kept as text. */
export const IMPORT_FNS: [string, number, string][] = [
  ['Old', 1, 'Old("Set.Name"): the older version’s value of a memory item (nothing when it had none)'],
  ['InList', 2, 'InList(text, "Zille"): whether a list kept as text ("Zille,Nanta", "|A|B|", "Harbor;Wall") has the name'],
  ['Part', 3, 'Part(text, ";", 2): the second piece of a text cut at ";" (nothing when it has fewer)'],
  ['Shown', 1, 'Shown("Set_News_Name"): whether the save says the older version showed that record of the mod (a news article published, a report done)'],
];
export const newImportRow = () => ({ name: '', value: '' });
export const newImportName = () => ({ old: '', now: '' });
export const importDone = (mod: Mod, key: string) => flagName(modSet(mod), 'Imported', keyBody(mod, key));

/** The Lua of the helpers a row's value calls; `__old` is the table of older values the runtime fills in. */
export const IMPORT_PRELUDE = [
  // No library calls by a dotted name (string.find, math.floor): the game's expression converter reads Set.Name as a
  // memory item. Strings are cut with their own methods (s:find), numbers floored with n - n % 1.
  'local function Old(n) return __old[n] end',
  'local function Shown(n) return __shown[n] == true end',
  'local function __pieces(s, sep) local t = {} if type(s) ~= "string" then return t end',
  '  local i = 1 while true do local j = s:find(sep, i, true) local p = s:sub(i, (j or 0) - 1)',
  '  p = p:match("^%s*(.-)%s*$") t[#t + 1] = p if not j then break end i = j + #sep end return t end',
  'local function InList(s, x) if type(s) ~= "string" then return false end',
  '  local sep = s:find("|", 1, true) and "|" or (s:find(";", 1, true) and ";" or ",")',
  '  for _, p in ipairs(__pieces(s, sep)) do if p == x then return true end end return false end',
  'local function Part(s, sep, i) local t = __pieces(s, sep) local p = t[i] if p == nil or p == "" then return nil end return p end',
  'local function __as(t, v) if v == nil then return nil end',
  '  if t == "b" then return v == true or v == 1 or v == "True" or v == "true" end',
  '  if t == "i" then local n = tonumber(v) if n == nil then return nil end return n - n % 1 end',
  '  if t == "f" then return tonumber(v) end',
  '  if v == true then return "True" elseif v == false then return "False" end return tostring(v) end',
].join('\n');

const typeCode = (t: string | undefined) => t === 'Boolean' ? 'b' : t === 'Integer' ? 'i' : t === 'Float' ? 'f' : 's';
const luaStr = (s: string) => textLua(s);


/** The calls in a parsed value. */
function callsOf(nodes: Node[]): { fn: string; args: number }[] {
  const out: { fn: string; args: number }[] = [];
  const walk = (n: any) => {
    if (!n || typeof n !== 'object') return;
    if (n.n === 'call') out.push({ fn: n.fn, args: n.args.length });
    for (const v of Object.values(n)) if (Array.isArray(v)) v.forEach(walk); else if (v && typeof v === 'object') walk(v);
  };
  nodes.forEach(walk);
  return out;
}

/** The Lua the runtime runs on an older save, after the prelude and the older values (`__old`). */
export function importScript(it: any, mod: Mod, typeOf: (name: string) => string | undefined, luaRule: (s: string) => string, factsOf: (name: string) => any | null): string {
  const out: string[] = [];
  if (it.copy) {
    // Copy the values whose names this version still has (its own story memory; not what the editor makes).
    const own = mod.variables.map(v => v.name).filter(n => n.startsWith(modSet(mod) + '.'));
    if (own.length) {
      out.push('local __copy = {');
      for (const n of own) out.push(`  [${luaStr(n)}] = "${typeCode(typeOf(n))}",`);
      out.push('}', 'for n, t in pairs(__copy) do local v = __as(t, __old[n]) if v ~= nil then Variable[n] = v end end');
    }
  }
  for (const r of (it.rows ?? []) as { name: string; value: string }[]) {
    const name = String(r.name ?? '').trim(), value = String(r.value ?? '').trim();
    if (!name || !value) continue;
    // A value that can't be worked out (an older value missing where a number is compared) leaves the item as it was.
    out.push(`do local ok, v = pcall(function() return ${luaRule(value)} end) if ok then v = __as("${typeCode(typeOf(name))}", v) if v ~= nil then Variable[${luaStr(name)}] = v end end end`);
  }
  // The copies an operation keeps of its list facts, worked out again from the other copies of the same phase.
  for (const op of mod.items.filter(i => i.type === 'warop')) {
    const rec = phaseRecord(mod, op.key);
    if (!rec || !rec.kept.length || !rec.phases) continue;
    const kept = new Set(rec.kept);
    for (const name of rec.kept) {
      const f = factsOf(name);
      if (!f || f.mode !== 'list') continue;
      const rows = ((f.rows ?? []) as { value: string; rule: string }[]).filter(x => String(x.rule ?? '').trim());
      const reads = rows.flatMap(x => [...String(x.rule).matchAll(/[A-Za-z_]\w*\.[A-Za-z_]\w*/g)].map(m => m[0]));
      if (!rows.length || reads.some(n => !kept.has(n)) || rows.some(x => /\{/.test(String(x.value ?? '')))) continue;
      const sub = (lua: string) => rec.kept.reduce((s, n) => s.split(`Variable["${n}"]`).join(`Variable["${n}_P" .. k]`), lua);
      const and = ` ${String(f.join ?? '').trim() || 'and'} `;
      out.push(`for k = 1, ${rec.phases} do if Variable["${rec.keptFlag}" .. k] == true then local s, last = "", ""`);
      for (const x of rows) out.push(`  if ${sub(luaRule(x.rule))} then if last ~= "" then if s ~= "" then s = s .. ", " end s = s .. last end last = ${luaStr(String(x.value ?? ''))} end`);
      out.push(`  if s ~= "" then s = s .. ${luaStr(and)} .. last else s = last end Variable["${name}_P" .. k] = s end end`);
    }
  }
  out.push(`Variable[${luaStr(importDone(mod, it.key))}] = true`);
  return out.join('\n');
}

export const saveimport: ContentType = {
  id: 'saveimport', label: 'older saves', plural: 'Older saves', icon: '⟲', formNo: '9S', formName: 'Deed of succession',
  help: 'What a save made with an older version of your mod becomes when it is loaded with this one. Its values are read once, when the save is loaded: the ones whose names you still have are copied, and each row sets a memory item from the older values (a value renamed, or worked out another way). The war board in the save gets your new names for older phase scenes and unit types.',
  title: { label: 'Name, for you', hint: 'Only shown in this editor.', placeholder: 'e.g. Saves of version 3.1', fresh: 'Older saves' },
  keyWord: 'SaveImport',
  parts: [
    { title: 'Where the older version kept its values', fields: [
      { key: 'from', kind: 'select', options: FROM, label: 'Read from', hint: 'A mod made with SuzerainModdingKit kept its values in a file of its own next to each save; a mod made with this kit keeps them in the save.' },
      { key: 'copy', kind: 'yesno', label: 'Copy the values whose names you still have', hint: 'Every memory item of your story memory takes the older value of the same name, when the older version had one.' },
    ] },
    { title: 'Values worked out from the older ones', fields: [
      { key: 'rows', kind: 'list', label: 'Rows', hint: 'In order, after the copy. A value reads the older values with Old("Set.Name"); InList and Part read lists kept as text; Shown("Set_News_Name") says whether the older version had shown a news article or report of the mod. A row whose value comes out as nothing, or can’t be worked out, leaves the item as it was.', addLabel: '+ Add a row', itemLabel: 'Row', make: newImportRow,
        fields: [
          { key: 'name', kind: 'text', code: true, label: 'Memory item', hint: 'One of your memory items, or one the editor makes (a phase’s kept copy).', placeholder: 'e.g. Set.War_Op_NorthernCrown_PhasesPlayed' },
          { key: 'value', kind: 'text', code: true, label: 'Value', hint: 'e.g. Old("Set.State_PhaseDone"), or InList(Old("Set.Gained"), "Zille").', placeholder: 'Old("Set.OldName")' },
        ] },
    ] },
    { title: 'Names in the war board kept in the save', advanced: true, fields: [
      { key: 'names', kind: 'list', label: 'Renamed', hint: 'Phase scenes and unit types the older version named otherwise. The game resumes the next phase from the board kept in the save, by these names.', addLabel: '+ Add a name', itemLabel: 'Name', make: newImportName,
        fields: [
          { key: 'old', kind: 'text', label: 'Older name', hint: 'As the save has it.', placeholder: 'e.g. WarFragment_Zille_2' },
          { key: 'now', kind: 'text', code: true, label: 'Name now', hint: 'A phase scene or unit type of this version.', placeholder: 'e.g. Mod_Op_Phase2' },
        ] },
    ] },
  ],
  defaults: () => ({ from: 'moddingkit', copy: true, rows: [], names: [] }),
  memory: (it, mod) => [{ name: importDone(mod, it.key), type: 'Boolean', value: 'False', description: `Made by the editor: this game was carried over from a save of an older version (“${it.title}”).` }],
  summary: it => `from ${it.from === 'save' ? 'the save' : 'SuzerainModdingKit’s files'}${it.copy ? ', same names copied' : ''}, ${(it.rows ?? []).length} row${(it.rows ?? []).length === 1 ? '' : 's'}`,

  check(it, ctx) {
    if (!FROM.some(([v]) => v === it.from)) ctx.err('Pick where the older version kept its values.');
    if (ctx.mod.items.some(o => o !== it && o.type === 'saveimport' && o.from === it.from)) ctx.warn('Another “older saves” item reads from the same place; both run, in the order of your list.');
    if (!it.copy && !(it.rows ?? []).length) ctx.warn('It copies nothing and has no rows, so an older save starts from your starting values.');
    const known = (n: string) => ctx.memType(n) !== undefined;
    ((it.rows ?? []) as { name: string; value: string }[]).forEach((r, i) => {
      const n = `Row ${i + 1}`, name = String(r.name ?? '').trim(), value = String(r.value ?? '').trim();
      if (!name) { ctx.err(`${n} names no memory item.`); return; }
      if (!name.startsWith(ctx.set + '.')) ctx.err(`${n} sets ${name}, which isn’t a memory item of your mod.`);
      else if (!known(name)) ctx.warn(`${n} sets ${name}, which isn’t in your story memory.`);
      if (!value) { ctx.err(`${n} has no value.`); return; }
      try {
        for (const c of callsOf(parse(value))) {
          const fn = IMPORT_FNS.find(f => f[0] === c.fn);
          if (!fn) ctx.err(`${n} calls ${c.fn}(), which an older save’s rows don’t have (Old, InList, Part, Shown).`);
          else if (fn[1] !== c.args) ctx.err(`${n}: ${c.fn}() takes ${fn[1]} value${fn[1] === 1 ? '' : 's'}, not ${c.args}.`);
        }
      } catch (e) { ctx.err(`${n}’s value can’t be read: ${(e as Error).message}`); }
    });
    ((it.names ?? []) as { old: string; now: string }[]).forEach((r, i) => {
      if (!String(r.old ?? '').trim() || !String(r.now ?? '').trim()) ctx.err(`Name ${i + 1} needs both the older name and the name now.`);
    });
  },

  compile(it, ctx) {
    const facts = new Map<string, any>();
    for (const f of ctx.mod.items.filter(i => i.type === 'facts')) for (const x of (f.facts ?? [])) if (x?.flag) facts.set(x.flag, x);
    let script: string;
    try { script = importScript(it, ctx.mod, ctx.memType, ctx.luaRule, n => facts.get(n) ?? null); }
    catch (e) { ctx.err(`A row can’t be read: ${(e as Error).message}`); return; }
    const names = Object.fromEntries(((it.names ?? []) as { old: string; now: string }[])
      .filter(r => String(r.old ?? '').trim() && String(r.now ?? '').trim()).map(r => [String(r.old).trim(), String(r.now).trim()]));
    ctx.kit('SaveImport', { name: it.key, pack: ctx.pack, set: ctx.set, from: it.from === 'save' ? 'save' : 'moddingkit', done: importDone(ctx.mod, it.key), prelude: IMPORT_PRELUDE, script, names });
  },
};
