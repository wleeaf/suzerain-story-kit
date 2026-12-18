// The Contents page and the sidebar's kinds: every conversation and item of the mod as one row (its name, its kind,
// when or where it comes up when that is known, its problems), the kinds the mod has with their counts, and the
// filter, the sort and the URL that keeps them (#/contents?kind=news&q=bridge&sort=name).
import type { Item, Mod } from './model.ts';
import type { GameIndex } from './gameindex.ts';
import type { Problem } from './compile.ts';
import { scheduleOf } from './gameindex.ts';
import { FAMILIES, TYPES, typeById, type ContentType } from './types/index.ts';
import { isNarration } from './kinds.ts';
import { modTurnSteps } from './types/turn.ts';

/** The kind of the mod's conversations (narration events too) in the filter and the URL. */
export const CONVERSATIONS = 'conversation';

/** Every kind in the families' order (the order of the sidebar and the "New" menu), then any other. */
const FAM = FAMILIES.flatMap(f => f.types.map(t => typeById(t)!).filter(Boolean));
export const KIND_ORDER: ContentType[] = [...FAM, ...TYPES.filter(t => !FAM.includes(t))];
const RANK = new Map<string, number>([[CONVERSATIONS, -1], ...KIND_ORDER.map((t, i) => [t.id, i] as [string, number])]);

export interface Row {
  /** "c:<index>" or "i:<id>" */
  ref: string;
  href: string;
  title: string;
  kind: string;
  kindLabel: string;
  /** When or where it comes up, when that is known; else what it is in a few words. */
  where: string;
  /** For sorting by "when": the turn and step (999 when it has none). */
  turn: number;
  errors: number;
  warnings: number;
  /** Its place in the mod (conversations first): the order "As added". */
  order: number;
  /** Lowercase text the filter looks in. */
  hay: string;
}

/** "Turn 3, step 2" for each fragment of the game's schedule and each step of the mod's own turns. */
function stepNames(ix: GameIndex | null, mod: Mod): Map<string, { name: string; turn: number }> {
  const m = new Map<string, { name: string; turn: number }>();
  const s = ix ? scheduleOf(ix, mod.pack) : undefined;
  s?.Turns.forEach((t, ti) => t.Steps.forEach((st, si) => st.Fragments.forEach(f => m.set(f, { name: `Turn ${ti + 1}, step ${si + 1}`, turn: (ti + 1) * 100 + si + 1 }))));
  for (const t of modTurnSteps(mod)) m.set(t.value, { name: t.label, turn: 9000 + t.step });
  return m;
}

/** The rows of the whole mod. Built once per change of the mod or of its problems, not per keystroke of the filter. */
export function contentRows(mod: Mod, ix: GameIndex | null, problems: Problem[]): Row[] {
  const steps = stepNames(ix, mod);
  // what is placed "at the same time as" another of the mod's scenes comes up where that one does
  const placed = new Map<string, string>();
  for (const c of mod.conversations) if (c.placement?.fragment) placed.set(c.key, c.placement.fragment);
  for (const i of mod.items) if (i.placement?.fragment) placed.set(i.key, i.placement.fragment);
  const at = (fragment: string | undefined): { name: string; turn: number } | undefined => {
    for (let k = 0, f = fragment; f && k < 8; k++) {
      const s = steps.get(f);
      if (s) return s;
      f = placed.get(f);
    }
    return undefined;
  };
  const errs = new Map<string, number>(), warns = new Map<string, number>();
  for (const p of problems) {
    const ref = p.conv !== undefined ? `c:${p.conv}` : p.item !== undefined ? `i:${p.item}` : '';
    if (!ref) continue;
    const m = p.level === 'error' ? errs : warns;
    m.set(ref, (m.get(ref) ?? 0) + 1);
  }
  const rows: Row[] = [];
  mod.conversations.forEach((c, i) => {
    const ref = `c:${i}`, s = at(c.placement?.fragment);
    const where = s ? s.name : c.placement?.fragment ? 'Placed beside another scene' : 'Not placed yet';
    const kindLabel = isNarration(c) ? 'Narration event' : 'Conversation';
    rows.push({ ref, href: `#/write/${i}`, title: c.title || 'Untitled', kind: CONVERSATIONS, kindLabel, where, turn: s?.turn ?? 99999,
      errors: errs.get(ref) ?? 0, warnings: warns.get(ref) ?? 0, order: rows.length, hay: `${c.title} ${c.subtitle} ${kindLabel} ${where} ${c.key}`.toLowerCase() });
  });
  for (const it of mod.items) {
    const ty = typeById(it.type);
    const ref = `i:${it.id}`, s = at(it.placement?.fragment);
    const kindLabel = ty ? ty.label[0].toUpperCase() + ty.label.slice(1) : it.type;
    let where = s?.name ?? '';
    if (!where) { try { where = ty?.summary?.(it, ix, mod) ?? ''; } catch { where = ''; } }
    rows.push({ ref, href: `#/write/item/${it.id}`, title: it.title || 'Untitled', kind: it.type, kindLabel, where, turn: s?.turn ?? 99999,
      errors: errs.get(ref) ?? 0, warnings: warns.get(ref) ?? 0, order: rows.length, hay: `${it.title} ${kindLabel} ${where} ${it.key}`.toLowerCase() });
  }
  return rows;
}

/** The kinds the mod has, in the sidebar's order, with their counts and whether any of them has a problem to fix. */
export function kindsOf(rows: Pick<Row, 'kind' | 'errors'>[]): { kind: string; label: string; count: number; errors: number }[] {
  const m = new Map<string, { kind: string; label: string; count: number; errors: number }>();
  for (const r of rows) {
    let k = m.get(r.kind);
    if (!k) m.set(r.kind, k = { kind: r.kind, label: r.kind === CONVERSATIONS ? 'Conversations' : typeById(r.kind)?.plural ?? r.kind, count: 0, errors: 0 });
    k.count++;
    if (r.errors) k.errors++;
  }
  return [...m.values()].sort((a, b) => (RANK.get(a.kind) ?? 999) - (RANK.get(b.kind) ?? 999));
}

/** The same for the sidebar, without building the rows: only the kinds, their counts and their problems. */
export function modKinds(mod: Mod, problems: Problem[]): { kind: string; label: string; count: number; errors: number }[] {
  const bad = new Set<string>();
  for (const p of problems) if (p.level === 'error') bad.add(p.conv !== undefined ? `c:${p.conv}` : `i:${p.item}`);
  const rows = [
    ...mod.conversations.map((_, i) => ({ kind: CONVERSATIONS, errors: bad.has(`c:${i}`) ? 1 : 0 })),
    ...mod.items.map(it => ({ kind: it.type, errors: bad.has(`i:${it.id}`) ? 1 : 0 })),
  ];
  return kindsOf(rows);
}

export type SortKey = 'order' | 'name' | 'kind' | 'where' | 'problems';

/** The rows a filter keeps (all its words, in any order), sorted. */
export function filterRows(rows: Row[], kind: string, text: string, only: boolean, sort: SortKey, desc: boolean): Row[] {
  const words = text.toLowerCase().split(/\s+/).filter(Boolean);
  const out = rows.filter(r => (!kind || r.kind === kind) && (!only || r.errors || r.warnings) && words.every(w => r.hay.includes(w)));
  const by: Record<SortKey, (a: Row, b: Row) => number> = {
    order: (a, b) => a.order - b.order,
    name: (a, b) => a.title.localeCompare(b.title, undefined, { numeric: true, sensitivity: 'base' }) || a.order - b.order,
    kind: (a, b) => (RANK.get(a.kind) ?? 999) - (RANK.get(b.kind) ?? 999) || a.order - b.order,
    where: (a, b) => a.turn - b.turn || a.where.localeCompare(b.where) || a.order - b.order,
    problems: (a, b) => b.errors - a.errors || b.warnings - a.warnings || a.order - b.order,
  };
  out.sort(by[sort]);
  if (desc) out.reverse();
  return out;
}

/** The Contents page's address for a filter. */
export function contentsHref(kind = '', text = '', sort: SortKey = 'order', desc = false, only = false): string {
  const p = new URLSearchParams();
  if (kind) p.set('kind', kind);
  if (text) p.set('q', text);
  if (sort !== 'order' || desc) p.set('sort', `${sort}${desc ? '-' : ''}`);
  if (only) p.set('problems', '1');
  const s = p.toString();
  return '/contents' + (s ? '?' + s : '');
}

/** What makes a kind, as the sidebar's "Make something" and the Contents page's "New…" name it: "News article". */
export const makeName = (ty: ContentType) => ty.label[0].toUpperCase() + ty.label.slice(1);
/** The two war wizards that are pages of their own, after the dialog wizards under "Step by step". */
export const WAR_PAGES: { what: string; short: string; href: string; sub: string }[] = [
  { what: 'A war with its map', short: 'New war on a map', href: '#/write/war', sub: 'war' },
  { what: 'A war told in decisions', short: 'New war in decisions', href: '#/write/narrativewar', sub: 'narrativewar' },
];
/** The wizards' names in the sidebar, short enough for one line; the dialog keeps the whole sentence as its title, and
 *  the sidebar shows it on hover. */
const WIZARD_SHORT: Record<string, string> = {
  rewrite: 'Rewrite game text', conversation: 'New conversation', news: 'Publish news', gameconv: 'Edit a game conversation',
  gamerule: 'Change a decree or decision', character: 'New character', decision: 'New decision', turn: 'New turn',
  menuoption: 'Add a menu option', economy: 'Change the economy', remember: 'Remember a choice',
};
export const wizardShort = (w: { id: string; what: string }) => WIZARD_SHORT[w.id] ?? w.what;

/** An item kind, or the mod's conversations. */
export const kindLabel = (kind: string, plural = false) => kind === CONVERSATIONS ? (plural ? 'Conversations' : 'Conversation')
  : (plural ? typeById(kind)?.plural : typeById(kind)?.label) ?? kind;
export type { Item };
