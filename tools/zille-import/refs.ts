// Every place the Zille War's 3.1 code points at the game's own content, and whether it still points at something on
// 4.0: vanilla dialogue entries (3.1 entry ids, resolved through the 3.1 database's articy ids to 4.0 node ids, else by
// the text's fingerprint), conversations, variables, characters (speakers) and other named records. The result holds
// only ids, names and fingerprints, never the game's text.
import { readFileSync } from 'node:fs';
import { fpText } from '../../editor/src/lib/fingerprint.ts';
import type { Sel, Zille31 } from './zille31.ts';

export interface Db31Entry { id: number; a: string; s: string; t: string; m: string; c: string; x: string; o: number[] }
export interface Db31 { conversations: { id: number; title: string; a: string; entries: Db31Entry[] }[]; variables: string[] }
interface DxNode { id: string; k: string; s?: string; t?: string; m?: string; x?: string; r?: 1; o: string[][]; f: string }
interface DxFile { conversations: { name: string; dialogue: string; root: string; title: string }[]; dialogues: { root: string; nodes: DxNode[] }[] }
interface GameIndex { variables: { name: string; type: string }[]; entities: Record<string, { name: string; id?: string }[]>; luaFunctions: { name: string }[] }

/** How a 3.1 entry reference was found on 4.0. */
export type EntryMatch = 'articy' | 'articy-changed' | 'text' | 'start' | 'pin' | 'none';
export interface EntryRef { conv: string; entry: number; uses: string[]; match: EntryMatch; node?: string; expect?: string; kind?: string; speaker31?: string }
export interface Refs {
  entries: EntryRef[];
  articy: { id: string; uses: string[]; found: boolean; expect?: string }[];
  conversations: { title: string; found: boolean; uses: number; renamed?: string }[];
  variables: { name: string; found: boolean; uses: number; known31: boolean }[];
  speakers: { name: string; found: boolean; uses: number; to?: string }[];
  entities: { name: string; kind: string; found: boolean; type?: string }[];
  luaFunctions: { name: string; found: boolean; uses: number; to?: string }[];
  /** Names written anywhere in the C# (runtime code included) that look like the game's records or variables. */
  literals: { name: string; kind: 'variable' | 'record'; found: boolean; type?: string; files: string[] }[];
}

/** 3.1 actor names that 4.0 spells differently (checked against CharacterData by hand). */
export const SPEAKER_MAP: Record<string, string> = {};
/** 3.1 Lua functions with a 4.0 counterpart. */
export const LUA_MAP: Record<string, string> = { PlayLoopedMusic: 'PlayMusic' };

const VAR_RE = /Variable\["([^"]+)"\]/g;
const BARE_RE = /\b([A-Z][A-Za-z0-9]*\.[A-Za-z_][A-Za-z0-9_]*)\b/g;
const CALL_RE = /\b([A-Z][A-Za-z0-9_]*)\s*\(/g;

export function measure(z: Zille31, db: Db31, dx: DxFile, gi: GameIndex, own = 'ZilleWar'): Refs {
  // ---- 4.0 lookups ----
  const dxByDialogue = new Map(dx.conversations.filter(c => c.dialogue).map(c => [c.dialogue, c]));
  const dxByRoot = new Map(dx.conversations.map(c => [c.root, c]));
  const dbByTitle0 = new Map(db.conversations.map(c => [c.title, c]));
  /** A 3.1 conversation on 4.0: by its dialogue path, else by its articy id (4.0 renamed some containers). */
  const conv40 = (title: string) => dxByDialogue.get(title) ?? (dbByTitle0.get(title) ? dxByRoot.get(dbByTitle0.get(title)!.a) : undefined);
  const dxNodes = new Map<string, Map<string, DxNode>>();
  for (const d of dx.dialogues) dxNodes.set(d.root, new Map(d.nodes.map(n => [n.id, n])));
  const allNodes = new Map<string, DxNode>();
  for (const m of dxNodes.values()) for (const [k, v] of m) allNodes.set(k, v);
  const dbByTitle = new Map(db.conversations.map(c => [c.title, c]));
  const vars40 = new Set(gi.variables.map(v => v.name));
  const vars31 = new Set(db.variables);
  const chars = new Set((gi.entities.CharacterData ?? []).map(c => c.name));
  const entityType = new Map<string, string>();
  for (const [type, list] of Object.entries(gi.entities)) for (const e of list) if (!entityType.has(e.name)) entityType.set(e.name, type);
  const lua40 = new Set(gi.luaFunctions.map(f => f.name));

  // ---- entry references ----
  const entryUses = new Map<string, { conv: string; entry: number; uses: Set<string> }>();
  const useEntry = (conv: string, entry: number, use: string) => {
    const k = `${conv}#${entry}`;
    if (!entryUses.has(k)) entryUses.set(k, { conv, entry, uses: new Set() });
    entryUses.get(k)!.uses.add(use);
  };
  const articyUses = new Map<string, Set<string>>();
  const sel = (s: Sel, conv: string, use: string) => {
    if (s.sel === 'entry') useEntry(s.conv ?? conv, s.id, use);
    else if (s.sel === 'articy') { if (!articyUses.has(s.id)) articyUses.set(s.id, new Set()); articyUses.get(s.id)!.add(use); }
  };
  const convUses = new Map<string, number>();
  for (const t of z.talks) {
    if (!t.conv.startsWith(own + '/')) convUses.set(t.conv, (convUses.get(t.conv) ?? 0) + 1);
    for (const n of t.nodes) {
      for (const s of n.next) sel(s, t.conv, 'next');
      for (const h of n.hooks) { sel(h.at, t.conv, `hook:${h.mode}`); if (h.at.sel === 'start' && !h.at.conv.startsWith(own + '/')) convUses.set(h.at.conv, (convUses.get(h.at.conv) ?? 0) + 1); }
    }
  }
  for (const v of z.vanilla) if ((v.op === 'Require' || v.op === 'AppendScript') && typeof v.args[0] === 'string') {
    useEntry(v.args[0], v.args[1], v.op);
    convUses.set(v.args[0], (convUses.get(v.args[0]) ?? 0) + 1);
  }
  const entries: EntryRef[] = [];
  for (const { conv, entry, uses } of entryUses.values()) {
    const r: EntryRef = { conv, entry, uses: [...uses].sort(), match: 'none' };
    const c31 = dbByTitle.get(conv);
    const e31 = c31?.entries.find(e => e.id === entry);
    const c40 = conv40(conv);
    const nodes = (c40 ? dxNodes.get(c40.root) : undefined) ?? allNodes;
    if (e31) r.speaker31 = e31.s;
    if (e31 && entry === 0 && c40) { r.match = 'start'; r.node = c40.root; }
    else if (e31) {
      const n = nodes.get(e31.a) ?? allNodes.get(e31.a);
      const same = (n: DxNode) => fpText(n.t) === fpText(e31.t) && fpText(n.m) === fpText(e31.m);
      const startPin = c31!.entries.find(e => e.id === 0)?.o.includes(e31.id);
      if (n) { r.match = same(n) || (!e31.t && !n.t) ? 'articy' : 'articy-changed'; r.node = n.id; r.expect = n.f; r.kind = n.k; }
      // The dialogue's own input and output pins were entries on 3.1 and are not nodes on 4.0: the start and the end.
      else if (!e31.t && startPin) { r.match = 'pin'; r.node = c40?.root ?? c31!.a; r.kind = 'start'; }
      else if (!e31.t && e31.o.length === 0) { r.match = 'pin'; r.kind = 'end'; }
      else if (e31.t) {
        const hits = [...nodes.values()].filter(x => fpText(x.t) === fpText(e31.t));
        if (hits.length === 1) { r.match = 'text'; r.node = hits[0].id; r.expect = hits[0].f; r.kind = hits[0].k; }
      }
    }
    entries.push(r);
  }
  entries.sort((a, b) => a.conv.localeCompare(b.conv) || a.entry - b.entry);
  const articy = [...articyUses].map(([id, uses]) => ({ id, uses: [...uses], found: allNodes.has(id), expect: allNodes.get(id)?.f }));

  // ---- conversations ----
  // A dialogue inside another (a nested container) has no conversation record of its own: it is found by its articy id.
  const nested = (title: string) => { const a = dbByTitle0.get(title)?.a; return !!a && (allNodes.has(a) || dxNodes.has(a)); };
  const conversations = [...convUses].map(([title, uses]) => ({ title, uses, found: !!conv40(title) || nested(title), renamed: !dxByDialogue.has(title) && !!conv40(title) ? conv40(title)!.dialogue || conv40(title)!.name : undefined }))
    .sort((a, b) => a.title.localeCompare(b.title));

  // ---- Lua and expresso text: variables and functions ----
  const texts: string[] = [];
  for (const t of z.talks) for (const n of t.nodes) texts.push(n.cond, n.script);
  for (const v of z.vanilla) for (const a of v.args) if (typeof a === 'string') texts.push(a);
  const varUses = new Map<string, number>();
  const callUses = new Map<string, number>();
  const sets = new Set([...vars40, ...vars31].map(v => v.split('.')[0]));
  for (const s of texts) {
    if (!s) continue;
    for (const m of s.matchAll(VAR_RE)) varUses.set(m[1], (varUses.get(m[1]) ?? 0) + 1);
    const noStr = s.replace(/"(?:[^"\\]|\\.)*"/g, '""');
    for (const m of noStr.matchAll(BARE_RE)) if (sets.has(m[1].split('.')[0])) varUses.set(m[1], (varUses.get(m[1]) ?? 0) + 1);
    for (const m of noStr.matchAll(CALL_RE)) if (!['Variable'].includes(m[1])) callUses.set(m[1], (callUses.get(m[1]) ?? 0) + 1);
  }
  const variables = [...varUses].filter(([n]) => !n.startsWith(own + '.')).map(([name, uses]) => ({ name, uses, found: vars40.has(name), known31: vars31.has(name) }))
    .sort((a, b) => a.name.localeCompare(b.name));
  const luaFunctions = [...callUses].map(([name, uses]) => ({ name, uses, found: lua40.has(name), to: LUA_MAP[name] })).sort((a, b) => a.name.localeCompare(b.name));

  // ---- speakers ----
  const spUses = new Map<string, number>();
  for (const t of z.talks) for (const n of t.nodes) if (n.speaker) spUses.set(n.speaker, (spUses.get(n.speaker) ?? 0) + 1);
  const speakers = [...spUses].map(([name, uses]) => ({ name, uses, found: chars.has(name), to: SPEAKER_MAP[name] })).sort((a, b) => b.uses - a.uses);

  // ---- named records: fragments the mod gates, news and reports it hides, instructions it gates ----
  const entities: Refs['entities'] = [];
  for (const v of z.vanilla) {
    const kind = { Gate: 'fragment', HideNews: 'news', HideReport: 'report', GateInstruction: 'instruction' }[v.op];
    if (kind && typeof v.args[0] === 'string') entities.push({ name: v.args[0], kind, found: entityType.has(v.args[0]), type: entityType.get(v.args[0]) });
  }
  const seen = new Set<string>();
  const uniq = entities.filter(e => { const k = e.kind + e.name; if (seen.has(k)) return false; seen.add(k); return true; });
  // ---- names in the C# source itself (the runtime code reads variables and finds records by name) ----
  const lit = new Map<string, Set<string>>();
  for (const [file, src] of Object.entries(z.files)) {
    for (const m of src.matchAll(/"((?:[^"\\\n]|\\.)*)"/g)) {
      for (const w of m[1].matchAll(/[A-Za-z][A-Za-z0-9_]*(?:\.[A-Za-z_][A-Za-z0-9_]*)?/g)) {
        const name = w[0];
        if (name.startsWith(own + '.') || name.startsWith(own + '_')) continue;
        const isVar = name.includes('.') && sets.has(name.split('.')[0]);
        const isRec = !name.includes('.') && (entityType.has(name) || /^(Turn\d\d_|Rizia_|Sordland_|StoryPack_)/.test(name));
        if (!isVar && !isRec) continue;
        if (!lit.has(name)) lit.set(name, new Set());
        lit.get(name)!.add(file);
      }
    }
  }
  const literals = [...lit].map(([name, files]) => {
    const kind = name.includes('.') ? 'variable' as const : 'record' as const;
    return { name, kind, found: kind === 'variable' ? vars40.has(name) : entityType.has(name), type: entityType.get(name), files: [...files].sort() };
  }).sort((a, b) => a.name.localeCompare(b.name));
  return { entries, articy, conversations, variables, speakers, entities: uniq, luaFunctions, literals };
}

export function loadJson<T>(path: string): T { return JSON.parse(readFileSync(path, 'utf8')) as T; }

/** Shares for the report. */
export function summary(r: Refs) {
  const pct = (a: number, b: number) => b ? Math.round(1000 * a / b) / 10 : 100;
  const by = <T,>(xs: T[], f: (x: T) => string) => { const m: Record<string, number> = {}; for (const x of xs) m[f(x)] = (m[f(x)] ?? 0) + 1; return m; };
  const ent = r.entries.length, entOk = r.entries.filter(e => e.match !== 'none').length;
  const vars = r.variables.length, varsOk = r.variables.filter(v => v.found).length;
  const sp = r.speakers.length, spOk = r.speakers.filter(s => s.found || s.to).length;
  const cv = r.conversations.length, cvOk = r.conversations.filter(c => c.found).length;
  const en = r.entities.length, enOk = r.entities.filter(e => e.found).length;
  const ar = r.articy.length, arOk = r.articy.filter(a => a.found).length;
  const lf = r.luaFunctions.length, lfOk = r.luaFunctions.filter(f => f.found || f.to).length;
  const lv = r.literals.filter(l => l.kind === 'variable'), lr = r.literals.filter(l => l.kind === 'record');
  const total = ent + vars + sp + cv + en + ar, ok = entOk + varsOk + spOk + cvOk + enOk + arOk;
  return {
    total: { refs: total, resolve: ok, pct: pct(ok, total) },
    entries: { refs: ent, resolve: entOk, pct: pct(entOk, ent), by: by(r.entries, e => e.match) },
    articyIds: { refs: ar, resolve: arOk, pct: pct(arOk, ar) },
    conversations: { refs: cv, resolve: cvOk, pct: pct(cvOk, cv) },
    variables: { refs: vars, resolve: varsOk, pct: pct(varsOk, vars), unknownOn31: r.variables.filter(v => !v.known31).length },
    speakers: { refs: sp, resolve: spOk, pct: pct(spOk, sp) },
    entities: { refs: en, resolve: enOk, pct: pct(enOk, en), by: by(r.entities, e => e.kind + (e.found ? '' : ' (missing)')) },
    luaFunctions: { refs: lf, resolve: lfOk, pct: pct(lfOk, lf) },
    sourceVariables: { refs: lv.length, resolve: lv.filter(l => l.found).length, pct: pct(lv.filter(l => l.found).length, lv.length) },
    sourceRecords: { refs: lr.length, resolve: lr.filter(l => l.found).length, pct: pct(lr.filter(l => l.found).length, lr.length) },
  };
}
