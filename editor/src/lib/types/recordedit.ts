// A game record: any record of any database file of the game (a bill, a decision, a journal entry, a desk of The Neutral
// Lens's Send Correspondents panel, a map status, a character…), changed, removed, or copied as the template of a new
// record. The generic block under the friendly forms: what it writes is the runtime's merge operators, one patch per
// change, so a game update that changes one field skips only that change.
//   Change a field: "$patch" with "$expect" (the fingerprint of the game's value when the change was made). A field of
//     a group is a nested patch (any Story Kit); a field inside a list element ("Options 3 › Instruction") is "$set" with
//     a dotted path (0.3.0), its element's fingerprint expected too, so it never lands on another element.
//   Lists: add ("$append"), put at a place ("$insert"), take out ("$removeFrom", by value or, for a list of objects, by
//     the fingerprint of the element, so the game's element is never copied).
//   Rules: "also only if" ("$andRule"), "either" ("(<game's rule>) || (<yours>)" by "$prependText"/"$appendText", with
//     the rule's fingerprint, as the decree edit does).
//   Changes (Lua): "also do" ("$appendText"); changes with an "if" go in a conditional instruction of the mod's own that
//     the record runs with EvaluateConditionalInstruction, as the decree edit does.
//   Remove the record: "$remove".
//   New record: "$clone" of a game record (0.3.0): the template's fields as the game has them, the new record's own keys,
//     and the same changes written over them. Nothing of the template is copied into the mod.
// The records index (lib/records.ts) is needed to pick and to show; compiling needs only what the item holds.
import { changesHaveIf } from '../expr.ts';
import { fpText, fpValue } from '../fingerprint.ts';
import { elementPath, fileName, fpAt, hasRecord, kindOf, refFiles, referencesTo, rxEntry, rxFiles, rxOf, rxRecord, throughList, valueAt, fieldLabel, type FieldKind } from '../records.ts';
import type { ContentType, Ctx } from './schema.ts';

export type RecOp = 'set' | 'append' | 'insert' | 'remove' | 'or' | 'and' | 'do' | 'text';
export interface RecChange {
  op: RecOp;
  /** The field (dotted; a number picks a list element), or the list for append, insert and remove. */
  path: string;
  /** set: the new value; remove: the value taken out of a list of plain values. */
  value?: unknown;
  /** append, insert: what is added. */
  values?: unknown[];
  /** insert: the place among the game's elements, as the form lists them (0 = first); the editor works out where that is
   *  after the item's own removals and earlier insertions (insertPlaces). */
  at?: number;
  /** remove: the element's place in the game's list when it was taken out (for insertPlaces). */
  place?: number;
  /** and, or: the rule. */
  rule?: string;
  /** do: the changes; text: the text added. */
  text?: string;
  /** set, or: the fingerprint of the game's value; remove (a list of objects): of the element taken out. */
  fp?: string;
  /** A change at a path through a list: the fingerprint of that list element. */
  efp?: string;
  /** do: what goes between the game's changes and these (";\n" when the game's don't end with ";"). */
  sep?: string;
  /** remove: what was taken out, in words, for the list of changes. */
  label?: string;
}

/** The feature (Compiled.uses) of changes only Story Kit 0.3.0's merge can make (lib/kitversion.ts). */
export const RECORD_OPS = 'records:0.3.0';
/** Removing a whole record: the first Story Kit's merge does it, so it needs nothing newer (noted for the report). */
const RECORD_OPS_REMOVE = 'records:remove';
/** Every records index the editor has (a new record's template may come from another story's). */
const rxOfAll = () => rxFiles;
// Changes inside the record's fields and list elements first, then what adds to or takes from its lists: a path
// through a list picks an element by its place, which an element taken out or put before it would move.
const ORDER: RecOp[] = ['set', 'or', 'and', 'do', 'text', 'remove', 'append', 'insert'];
const RANK = new Map(ORDER.map((o, i) => [o, i]));

/** Whether a change needs the 0.3.0 merge. */
export const needsNewKit = (c: RecChange, mode: string) =>
  mode === 'new' || c.op === 'remove' || ((c.op === 'set' || c.op === 'append' || c.op === 'insert') && throughList(c.path));

/** A new change, with the fingerprints of what it changes noted from the game's record. */
export function makeChange(rec: Record<string, any> | undefined, c: RecChange): RecChange {
  const out: RecChange = { ...c };
  if (c.op === 'set' || c.op === 'or') out.fp = fpAt(rec, c.path);
  const el = elementPath(c.op === 'append' || c.op === 'insert' || c.op === 'remove' ? c.path + '.x' : c.path);
  if (el && el !== c.path) out.efp = fpAt(rec, el);
  if (c.op === 'do') {
    const game = String(valueAt(rec, c.path) ?? '').trim();
    out.sep = !game || game.endsWith(';') ? '\n' : ';\n';
  }
  if (c.op === 'remove' && out.place === undefined) { const p = gamePlace(rec, c); if (p >= 0) out.place = p; }
  return out;
}

/** The place of the element a removal takes out, in the game's list (-1 when it isn't there). */
function gamePlace(rec: Record<string, any> | undefined, c: RecChange): number {
  const list = valueAt(rec, c.path);
  if (!Array.isArray(list)) return -1;
  return c.fp ? list.findIndex(x => fpValue(x) === c.fp) : list.findIndex(x => x === c.value);
}

/**
 * Where each "put at place N" lands when the game merges the item's changes in order: removals, then additions at the
 * end, then insertions by their place. N counts the game's elements as the form lists them; an element the item takes
 * out before it moves it one place up, and what an earlier insertion put before it one place down. Returns the place the
 * runtime's "$insert" gets for each insertion, and the insertions whose list has a removal of unknown place (an older
 * project made before places were noted, with no records index to look them up in).
 */
export function insertPlaces(changes: RecChange[], rec: Record<string, any> | undefined): { at: Map<RecChange, number>; unsure: RecChange[] } {
  const at = new Map<RecChange, number>(), unsure: RecChange[] = [];
  const lists = new Set(changes.filter(c => c.op === 'insert').map(c => c.path));
  for (const path of lists) {
    const places: number[] = [];
    let unknown = false;
    for (const r of changes.filter(c => c.op === 'remove' && c.path === path)) {
      const p = r.place ?? gamePlace(rec, r);
      if (p >= 0) places.push(p); else unknown = true;
    }
    const ins = changes.filter(c => c.op === 'insert' && c.path === path).map((c, i) => ({ c, i })).sort((a, b) => (a.c.at ?? 0) - (b.c.at ?? 0) || a.i - b.i);
    let added = 0;
    for (const { c } of ins) {
      const n = c.at ?? 0;
      at.set(c, Math.max(0, n - places.filter(p => p < n).length + added));
      added += (c.values ?? []).length;
      if (unknown) unsure.push(c);
    }
  }
  return { at, unsure };
}

/** The changes in the order the game merges them: inside fields and list elements first, then what takes from and adds
 *  to the lists, insertions by their place. */
export function mergeOrder(changes: RecChange[]): RecChange[] {
  return changes.map((c, i) => ({ c, i })).sort((a, b) => (RANK.get(a.c.op) ?? 9) - (RANK.get(b.c.op) ?? 9)
    || (a.c.op === 'insert' && b.c.op === 'insert' && a.c.path === b.c.path ? (a.c.at ?? 0) - (b.c.at ?? 0) : 0) || a.i - b.i).map(x => x.c);
}
const LIST_OPS = new Set<RecOp>(['remove', 'append', 'insert']);

/** Changes whose game value moved since they were made (the record's field or the list element they are in). */
export function staleChanges(rec: Record<string, any> | undefined, changes: RecChange[]): RecChange[] {
  if (!rec) return [];
  return changes.filter(c => (c.fp && (c.op === 'set' || c.op === 'or') && fpAt(rec, c.path) !== c.fp)
    || (c.efp && fpAt(rec, elementPath(c.op === 'append' || c.op === 'insert' || c.op === 'remove' ? c.path + '.x' : c.path)) !== c.efp)
    || (c.op === 'remove' && c.fp && !(Array.isArray(valueAt(rec, c.path)) && (valueAt(rec, c.path) as unknown[]).some(x => fpValue(x) === c.fp))));
}
/** The same changes with the fingerprints of the game's record as it is now ("It still fits"). */
export function refreshChanges(rec: Record<string, any> | undefined, changes: RecChange[]): RecChange[] {
  return changes.map(c => c.op === 'remove' ? c : makeChange(rec, { ...c, fp: undefined, efp: undefined }));
}

/** A change in a few words, for the list of changes and the load report. */
export function describeChange(c: RecChange): string {
  const f = fieldLabel(c.path);
  const short = (v: unknown) => { const s = typeof v === 'string' ? v : JSON.stringify(v); return s.length > 60 ? s.slice(0, 58) + '…' : s; };
  switch (c.op) {
    case 'set': return `${f}: ${short(c.value)}`;
    case 'append': return `${f}: add ${(c.values ?? []).map(short).join(', ')}`;
    case 'insert': return `${f}: put ${(c.values ?? []).map(short).join(', ')} at place ${(c.at ?? 0) + 1} of the game’s list`;
    case 'remove': return `${f}: take out ${c.label ?? short(c.value)}`;
    case 'or': return `${f}: also if ${c.rule}`;
    case 'and': return `${f}: only if also ${c.rule}`;
    case 'do': return `${f}: also do ${short(c.text)}`;
    case 'text': return `${f}: add ${short(c.text)}`;
  }
}

/** The value a typed field takes, or why it can't (a number field given words, …). */
export function typedProblem(kind: FieldKind, v: unknown, enums: Record<string, string[]>): string | null {
  if (kind === 'int') return Number.isInteger(v) ? null : 'must be a whole number';
  if (kind === 'number') return typeof v === 'number' && Number.isFinite(v) ? null : 'must be a number';
  if (kind === 'bool') return typeof v === 'boolean' ? null : 'must be yes or no';
  if (kind.startsWith('enum:')) {
    const vals = enums[kind.slice(5)] ?? [];
    return typeof v === 'string' && (!vals.length || vals.includes(v)) ? null : `must be one of ${vals.join(', ')}`;
  }
  if (kind === 'color') return typeof v === 'string' && /^#?[0-9a-fA-F]{6}([0-9a-fA-F]{2})?$/.test(v) ? null : 'must be a colour like #a0b0c0';
  if (['strings', 'variables', 'packs'].includes(kind) || kind.startsWith('refs:')) return Array.isArray(v) && v.every(x => typeof x === 'string') ? null : 'must be a list of names';
  if (kind === 'numbers') return Array.isArray(v) && v.every(x => typeof x === 'number') ? null : 'must be a list of numbers';
  if (kind === 'list') return Array.isArray(v) ? null : 'must be a list';
  if (kind === 'object') return v && typeof v === 'object' && !Array.isArray(v) ? null : 'must be a group of fields';
  return typeof v === 'string' ? null : 'must be a text';
}

/** "a decision" or "a page of advisors or a page of factions", for a reference field's kind. */
const refWords = (kind: string) => refFiles(kind).map(f => `a ${fileName(f).toLowerCase()}`).join(' or ');

/** A dotted path written as nested objects ({"A": {"B": value}}), into `into`. */
function nest(into: Record<string, any>, path: string, value: unknown) {
  const parts = path.split('.');
  let o = into;
  for (const p of parts.slice(0, -1)) o = (o[p] ??= {});
  o[parts.at(-1)!] = value;
}

export const recordedit: ContentType = {
  id: 'recordedit', label: 'game record', plural: 'Game records', icon: '⌗', formNo: '5X', formName: 'Amendment to a record of the game',
  help: 'Any record of the game, of any kind: a bill, a decision, a journal entry, a desk of the Send Correspondents panel, a map status, a character… Change any of its fields, add to or take from its lists, add a rule or changes to its own, or remove it. Or make a new record from one of the game’s, as a template, and change what differs. Your mod holds only your changes: if a game update changes what you changed, the game skips that change and the load report says so.',
  title: { label: 'Name of this change', hint: 'For you and the load report only.', placeholder: 'e.g. Signing the finance bill also angers the unions', fresh: 'Game record' },
  keyWord: 'Record',
  parts: [
    { title: 'The record', fields: [{ key: 'changes', kind: 'recordedit', label: 'Record of the game', hint: 'Pick the kind of record, then the record.' }] },
  ],
  defaults: () => ({ mode: 'edit', file: '', record: '', remove: false, changes: [] as RecChange[] }),
  migrate: it => {
    if (it.mode !== 'new') it.mode = 'edit';
    if (!Array.isArray(it.changes)) it.changes = [];
    it.changes = it.changes.filter((c: any) => c && typeof c === 'object' && ORDER.includes(c.op) && typeof c.path === 'string');
    it.remove = it.remove === true;
  },
  summary: it => !it.file || !it.record ? 'no record picked'
    : it.mode === 'new' ? `new ${fileName(it.file).toLowerCase()} from ${it.record}${it.changes.length ? `, ${it.changes.length} change${it.changes.length > 1 ? 's' : ''}` : ''}`
    : it.remove ? `removes ${fileName(it.file).toLowerCase()} ${it.record}`
    : `${fileName(it.file)} ${it.record}: ${it.changes.length} change${it.changes.length === 1 ? '' : 's'}`,

  check(it, ctx) {
    if (!it.file || !it.record) { ctx.err(it.mode === 'new' ? 'Pick the record of the game to make the new one from.' : 'Pick the record of the game to change.'); return; }
    const changes = it.changes as RecChange[];
    if (it.mode === 'edit' && !it.remove && !changes.length) ctx.warn('It changes nothing yet. Pick a field of the record and change it.');
    if (it.mode === 'edit' && it.remove && changes.length) ctx.warn('The record is removed, so its changes are left out.');
    for (const c of changes) {
      const where = `“${fieldLabel(c.path)}”`;
      if ((c.op === 'and' || c.op === 'or') && !String(c.rule ?? '').trim()) ctx.err(`The rule added to ${where} is empty.`);
      if (c.op === 'and' || c.op === 'or') ctx.checkExpr(`The rule added to ${where}`, String(c.rule ?? ''), 'condition');
      if (c.op === 'do') { if (!String(c.text ?? '').trim()) ctx.err(`The changes added to ${where} are empty.`); ctx.checkExpr(`The changes added to ${where}`, String(c.text ?? ''), 'instruction'); }
      if (c.op === 'or' && c.fp === fpText('')) ctx.warn(`${where} has no rule of its own (it always holds), so “either” changes nothing. Use “also only if”, or change the rule.`);
      if ((c.op === 'append' || c.op === 'insert') && !(c.values ?? []).length) ctx.err(`Nothing is added to ${where}.`);
      if (c.op === 'insert' && (!Number.isInteger(c.at) || (c.at ?? 0) < 0)) ctx.err(`The place in ${where} must be a whole number from 1.`);
    }
    // An element taken out and changed: the change would alter its fingerprint, so it couldn't be found to take out.
    for (const r of changes.filter(c => c.op === 'remove' && c.fp))
      for (const c of changes) if (c !== r && c.op !== 'remove' && c.efp === r.fp && c.path.startsWith(r.path + '.'))
        ctx.err(`“${fieldLabel(elementPath(c.path))}” is taken out and also changed. Drop one of the two.`);
    // An earlier item of the mod that takes out or puts in elements of a list this one reaches into by place: the game
    // merges items in order, so the place would point at another element, and the game skips the change.
    if (it.mode === 'edit' && !it.remove) {
      const before = ctx.mod.items.slice(0, Math.max(0, ctx.mod.items.indexOf(it)))
        .filter(o => o.type === 'recordedit' && o.mode === 'edit' && !o.remove && o.file === it.file && o.record === it.record);
      for (const o of before) for (const l of new Set((o.changes as RecChange[]).filter(c => c.op === 'remove' || c.op === 'insert').map(c => c.path))) {
        const hit = changes.find(c => c.path.startsWith(l + '.') && /^\d+(\.|$)/.test(c.path.slice(l.length + 1)));
        if (hit) ctx.warn(`“${o.title || o.key}”, before this, takes out or puts in elements of “${fieldLabel(l)}”, so “${fieldLabel(hit.path)}” would point at another element, and the game skips the change. Make the changes in that item instead.`);
      }
    }
    const rx = rxOf(ctx.pack);
    const tmplNow = rxRecord(rx, it.file, it.record) ?? Object.values(rxOfAll()).map(r => rxRecord(r, it.file, it.record)).find(Boolean);
    for (const c of insertPlaces(changes, tmplNow).unsure)
      ctx.warn(`“${fieldLabel(c.path)}”: the editor can’t tell where the elements you take out were, so “put at place ${(c.at ?? 0) + 1}” may land a place off. Take them out again (drop and redo the change) to fix it.`);
    if (!rx) { ctx.warn(`Connect the records index of ${ctx.storyName} (Set up, step 3) to check this against your game.`); return; }
    const e = rxEntry(rx, it.file);
    const rec = rxRecord(rx, it.file, it.record);
    if (!rec) {
      if (it.mode === 'new' && Object.values(rxOfAll()).some(r => rxRecord(r, it.file, it.record))) { /* a template from another story */ }
      else { ctx.err(`Your game has no ${fileName(it.file).toLowerCase()} “${it.record}”${it.mode === 'edit' ? ` in ${ctx.storyName}` : ''}.`); return; }
    }
    const tmpl = rec ?? Object.values(rxOfAll()).map(r => rxRecord(r, it.file, it.record)).find(Boolean);
    const entry = e ?? Object.values(rxOfAll()).map(r => rxEntry(r, it.file)).find(Boolean);
    const enums = { ...Object.assign({}, ...Object.values(rxOfAll()).map(r => r.enums)), ...rx.enums };
    for (const c of changes) {
      const where = `“${fieldLabel(c.path)}”`;
      const kind = kindOf(entry, c.path);
      if (c.op === 'set') {
        if (valueAt(tmpl, c.path) === undefined && !kind) ctx.warn(`The record has no field ${where}; it is added to it.`);
        const why = kind ? typedProblem(kind, c.value, enums) : null;
        if (why) ctx.err(`${where} ${why}.`);
        if (kind === 'rule') ctx.checkExpr(`The new rule of ${where}`, String(c.value ?? ''), 'condition');
        // A picture of the mod is "mod:<mod id>/<name>" (lib/images.ts): one that isn't uploaded shows nothing.
        const pic = kind === 'image' && typeof c.value === 'string' && c.value.startsWith(`mod:${ctx.mod.id}/`) ? c.value.slice(ctx.mod.id.length + 5) : null;
        if (pic !== null && !(ctx.mod.images ?? []).some(i => i.name === pic)) ctx.err(`${where}: the picture “${pic}” isn’t uploaded in your mod. Upload it under Pictures, or pick another.`);
        if (kind === 'lua') ctx.checkExpr(`The new changes of ${where}`, String(c.value ?? ''), 'instruction');
        if (kind.startsWith('ref:') && typeof c.value === 'string' && c.value && !hasRecord(rx, refFiles(kind), c.value) && !ctx.mod.items.some(i => i.key === c.value) && !ctx.mod.conversations.some(x => x.key === c.value))
          ctx.warn(`${where} names “${c.value}”, which is neither ${refWords(kind)} of ${ctx.storyName} nor part of your mod.`);
      }
      if ((c.op === 'append' || c.op === 'insert') && kind.startsWith('refs:'))
        for (const v of c.values ?? []) if (typeof v === 'string' && !hasRecord(rx, refFiles(kind), v) && !ctx.mod.items.some(i => i.key === v))
          ctx.warn(`${where}: “${v}” is neither ${refWords(kind)} of ${ctx.storyName} nor part of your mod.`);
    }
    if (it.mode === 'edit' && it.remove) {
      const refs = referencesTo(rx, it.file, it.record);
      if (refs.length) ctx.warn(`${refs.length} record${refs.length > 1 ? 's' : ''} of the game name “${it.record}” (${refs.slice(0, 4).map(r => `${fileName(r.file).toLowerCase()} ${r.name}`).join(', ')}${refs.length > 4 ? ', …' : ''}). Removing it may leave them naming nothing; take it out of them too, or change it instead.`);
      if ((ctx.ix.gameflow ?? []).some((g: any) => JSON.stringify(g.Turns ?? []).includes(`"${it.record}"`)))
        ctx.warn(`The game’s turn schedule names “${it.record}”. The game passes a scene it can’t find by, but check the turn plays as you want.`);
      return;
    }
    if (it.mode === 'edit') {
      const stale = staleChanges(rec, changes);
      if (stale.length) ctx.err(`The game changed this record since you wrote ${stale.length === 1 ? 'a change' : `${stale.length} changes`} (${stale.map(c => fieldLabel(c.path)).join(', ')}), so the game will skip ${stale.length === 1 ? 'it' : 'them'}. Read it again; if your change still fits, click “It still fits”.`);
    }
  },

  compile(it, ctx) {
    if (!it.file || !it.record) return;
    const file = it.file as string, name = it.record as string;
    const changes = mergeOrder(it.changes as RecChange[]);
    const tmpl = rxRecord(rxOf(ctx.pack), file, name) ?? Object.values(rxOfAll()).map(r => rxRecord(r, file, name)).find(Boolean);
    const places = insertPlaces(changes, tmpl).at;
    if (it.mode === 'edit' && it.remove) { ctx.add(file, { NameInDatabase: name, $remove: true }); ctx.use(RECORD_OPS_REMOVE); return; }
    if (changes.some(c => needsNewKit(c, it.mode))) ctx.use(RECORD_OPS);

    // Changes with an "if" can't go into the game's own text (not Lua): a conditional instruction of the mod's own, run
    // from the record.
    let ciN = 0;
    const viaInstruction = (changesText: string) => {
      const ci = `${it.key}_Do${++ciN}`;
      ctx.add('ConditionalInstructionData', ctx.entity(ci, {
        ConditionalInstructionProperties: {
          IsDone: false, Priority: 0, IsOneTime: false, CheckPerStep: false, CheckPerTurn: false, CheckOnStepNo: -1, CheckOnTurnNo: -1,
          CheckPerStoryFragment: false, ConditionalInstructions: [{ Condition: 'true', Instruction: changesText }],
        },
      }, `${ctx.prefix}/Conditional Instructions/${ctx.mod.name}`));
      return `EvaluateConditionalInstruction("${ci}");`;
    };
    const kind = (path: string) => kindOf(rxEntry(rxOf(ctx.pack), file) ?? Object.values(rxOfAll()).map(r => rxEntry(r, file)).find(Boolean), path);
    const valueOf = (c: RecChange) => kind(c.path) === 'lua' && typeof c.value === 'string' && changesHaveIf(c.value) ? viaInstruction(c.value) : c.value;
    const doText = (c: RecChange) => (c.sep ?? '\n') + (changesHaveIf(String(c.text ?? '')) ? viaInstruction(String(c.text)) : String(c.text ?? '').trim());

    if (it.mode === 'new') {
      // One new record: the template's fields, then every change over them (the runtime's "$clone"). What takes from or
      // adds to its lists follows as patches of the new record, in the order edits of a game record have, so places in
      // its lists count the template's elements, as the form shows them (the runtime applies a record's own "$insert"
      // before its "$set" and "$removeFrom").
      const rec: Record<string, any> = { Id: ctx.id(`entity/${it.key}`), IsWIP: false, Notes: `Made with the mod kit editor (${ctx.mod.id})`, StoryPacks: [ctx.pack], NameInDatabase: it.key, $clone: name };
      const op = (k: string) => (rec[k] ??= {}) as Record<string, any>;
      for (const c of changes) {
        if (c.efp) op('$expect')[elementPath(LIST_OPS.has(c.op) ? c.path + '.x' : c.path)] = c.efp;
        if (LIST_OPS.has(c.op)) continue;
        if (c.op === 'set') { if (throughList(c.path)) op('$set')[c.path] = valueOf(c); else nest(rec, c.path, valueOf(c)); }
        else if (c.op === 'and') op('$andRule')[c.path] = op('$andRule')[c.path] ? `(${op('$andRule')[c.path]}) && (${String(c.rule).trim()})` : String(c.rule).trim();
        else if (c.op === 'or') {
          op('$prependText')[c.path] = '(';
          const prev = /^\) \|\| \((.*)\)$/s.exec(op('$appendText')[c.path] ?? '')?.[1];
          op('$appendText')[c.path] = `) || (${prev ? `(${prev}) || (${String(c.rule).trim()})` : String(c.rule).trim()})`;
        }
        else if (c.op === 'do') op('$appendText')[c.path] = (op('$appendText')[c.path] ?? '') + doText(c);
        else if (c.op === 'text') op('$appendText')[c.path] = (op('$appendText')[c.path] ?? '') + String(c.text ?? '');
      }
      ctx.add(file, rec);
    }

    // A change of a game record: one patch per change. A new record's list changes: patches of the new record, whose
    // fingerprints the new record checked against its template above.
    const target = it.mode === 'new' ? String(it.key) : name;
    for (const c of changes) {
      if (it.mode === 'new' && !LIST_OPS.has(c.op)) continue;
      const patch: Record<string, any> = { NameInDatabase: target, $patch: true };
      const expect: Record<string, string> = {};
      if (c.efp && it.mode !== 'new') expect[elementPath(LIST_OPS.has(c.op) ? c.path + '.x' : c.path)] = c.efp;
      const parts = c.path.split('.'), last = parts.at(-1)!, parent = parts.slice(0, -1).join('.');
      switch (c.op) {
        case 'set':
          if (!c.fp) ctx.err(`The editor can’t tell which version of “${fieldLabel(c.path)}” you changed. Connect the records index and make the change again.`);
          else expect[c.path] = c.fp;
          if (throughList(c.path)) patch.$set = { [c.path]: valueOf(c) }; else nest(patch, c.path, valueOf(c));
          break;
        case 'append':
          if (throughList(c.path)) patch.$append = { [c.path]: c.values ?? [] };
          else if (parent) nest(patch, `${parent}.$append`, { [last]: c.values ?? [] }); else patch.$append = { [last]: c.values ?? [] };
          break;
        case 'insert': {
          const spec = { at: places.get(c) ?? c.at ?? 0, values: c.values ?? [] };
          if (throughList(c.path)) patch.$insert = { [c.path]: spec };
          else if (parent) nest(patch, `${parent}.$insert`, { [last]: spec }); else patch.$insert = { [last]: spec };
          break;
        }
        case 'remove': patch.$removeFrom = { [c.path]: c.fp ? { fingerprints: [c.fp] } : { values: [c.value] } }; break;
        case 'and': patch.$andRule = { [c.path]: String(c.rule ?? '').trim() }; break;
        case 'or':
          // "(<game's rule>) || (<yours>)": only on a rule the game has (an empty one always holds).
          if (!c.fp || c.fp === fpText('')) continue;
          expect[c.path] = c.fp;
          patch.$prependText = { [c.path]: '(' }; patch.$appendText = { [c.path]: `) || (${String(c.rule ?? '').trim()})` };
          break;
        case 'do': patch.$appendText = { [c.path]: doText(c) }; break;
        case 'text': patch.$appendText = { [c.path]: String(c.text ?? '') }; break;
      }
      if (Object.keys(expect).length) patch.$expect = expect;
      ctx.add(file, patch);
    }
  },
};


export type { Ctx };
