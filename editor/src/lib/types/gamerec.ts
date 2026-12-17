// Shared by the friendly forms that change the game's own records from the records index (decision, bill and choice
// panel edits, journal entries): the fingerprints a form notes when a record is picked, the "stale" check, and the
// way each form compiles: into the records block's changes (types/recordedit.ts RecChange), compiled by that block's
// own compiler, so a form is a thin, safe face over the same "$patch"/"$expect", "$set", "$append", "$removeFrom" and
// "$clone" operators, never a second mechanism.
import { changesHaveIf } from '../expr.ts';
import { fpValue } from '../fingerprint.ts';
import { elementPath, fieldsOf, recordLabel, rxEntry, rxOf, rxRecord, valueAt } from '../records.ts';
import type { Item } from '../model.ts';
import { recordedit, type RecChange } from './recordedit.ts';
import type { Ctx, Field, Option, Part, Source } from './schema.ts';

/** The key under which item.expects keeps the fingerprint of a record's value at a path. */
export const ek = (file: string, name: string, path: string) => `${file}/${name}#${path}`;

/** A record of the story's records index (or undefined: not connected, or the game has no such record). */
export const recOf = (pack: string, file: string, name: string) => (name ? rxRecord(rxOf(pack), file, name) : undefined);

/** Notes the fingerprints of every field of a record, every element of its lists and every list whole. */
export function noteRecord(expects: Record<string, string>, pack: string, file: string, name: string) {
  const rx = rxOf(pack), rec = rxRecord(rx, file, name);
  if (!rec) return;
  const e = rxEntry(rx, file);
  for (const f of fieldsOf(e, rec)) {
    expects[ek(file, name, f.path)] = fpValue(f.value ?? null);
    const el = elementPath(f.path);
    if (el) expects[ek(file, name, el)] = fpValue(valueAt(rec, el) ?? null);
  }
}

/** A picker of a file's records in the story (title, then internal name). */
export const recordsOf = (file: string): Source => (_ix, mod) =>
  (rxEntry(rxOf(mod.pack), file)?.records ?? []).filter(r => !r.IsWIP).map(r => {
    const n = String(r.NameInDatabase ?? '');
    return { value: n, label: recordLabel(r) || n, detail: n };
  });

/** A list's elements as choices by their place ("0", "1", …), labelled by a text field of each. */
export function placesOf(list: unknown, text: (el: any) => string): Option[] {
  return (Array.isArray(list) ? list : []).map((el, i) => ({ value: String(i), label: `${i + 1}. ${(text(el) || '(no text)').replace(/\s+/g, ' ').slice(0, 80)}`, detail: '' }));
}

/** The paths of `used` whose game value changed since the item noted it (only those it noted). */
export function stale(it: Item, pack: string, used: [file: string, name: string, path: string][]): string[] {
  const rx = rxOf(pack);
  if (!rx) return [];
  const out: string[] = [];
  for (const [file, name, path] of used) {
    const k = ek(file, name, path), was = it.expects?.[k];
    if (!was) continue;
    const rec = rxRecord(rx, file, name);
    if (!rec || fpValue(valueAt(rec, path) ?? null) !== was) out.push(path);
  }
  return [...new Set(out)];
}

/** What goes between a game's changes and changes added after them (";\n" when the game's don't end with ";"). */
export function sepAfter(pack: string, file: string, name: string, path: string): string {
  const game = String(valueAt(recOf(pack, file, name), path) ?? '').trim();
  return !game || game.endsWith(';') ? '\n' : ';\n';
}

/**
 * The changes to one game record, compiled by the records block (types/recordedit.ts): one patch per change, in the
 * block's order (fields first, then removals, then additions), the "if"s of changes put in instructions of the mod's
 * own. `key` names those instructions (and, for `mode: 'new'`, the new record).
 */
export function compileChanges(ctx: Ctx, key: string, file: string, record: string, changes: RecChange[], mode: 'edit' | 'new' = 'edit') {
  if (!changes.length) return;
  recordedit.compile({ id: key, type: 'recordedit', key, title: key, mode, file, record, remove: false, changes } as Item, ctx);
}

/**
 * A change that replaces a field of a game record, with the fingerprints noted when it was picked (the field's, and
 * its list element's for a field inside a list). Without a noted fingerprint the game's current one is taken, when the
 * records index is connected; else it is reported.
 */
export function setChange(ctx: Ctx, it: Item, file: string, name: string, path: string, value: unknown): RecChange {
  const fp = (p: string) => it.expects?.[ek(file, name, p)] || (recOf(ctx.pack, file, name) ? fpValue(valueAt(recOf(ctx.pack, file, name), p) ?? null) : '');
  const c: RecChange = { op: 'set', path, value, fp: fp(path) };
  const el = elementPath(path);
  if (el) c.efp = fp(el);
  if (!c.fp) ctx.err(`The editor can’t tell which version of the game’s ${plainPath(path)} you changed. Connect the records index (Set up, step 3) and pick it again.`);
  // Lua with an "if" can't be written into a field inside a list by the records block without the records index (it
  // reads the field's kind there): say so rather than write it as it is.
  if (el && typeof value === 'string' && changesHaveIf(value) && !rxOf(ctx.pack)) ctx.err(`Connect the records index (Set up, step 3): changes with an “if” in ${plainPath(path)} need it.`);
  return c;
}
/** A change that adds changes after a game record's own ("also do"). */
export function doChange(ctx: Ctx, it: Item, file: string, name: string, path: string, text: string): RecChange {
  const c: RecChange = { op: 'do', path, text: text.trim(), sep: sepAfter(ctx.pack, file, name, path) };
  const el = elementPath(path);
  if (el) c.efp = it.expects?.[ek(file, name, el)] || fpValue(valueAt(recOf(ctx.pack, file, name), el) ?? null);
  return c;
}
/** A rule added to a game record's own rule: "also only if" (and) or "either" (or). */
export function ruleChange(ctx: Ctx, it: Item, file: string, name: string, path: string, rule: string, op: 'and' | 'or'): RecChange {
  const c: RecChange = { op, path, rule: rule.trim() };
  const el = elementPath(path);
  const fp = (p: string) => it.expects?.[ek(file, name, p)] || fpValue(valueAt(recOf(ctx.pack, file, name), p) ?? null);
  if (op === 'or') c.fp = fp(path);
  if (el) c.efp = fp(el);
  return c;
}

/** Two pieces of changes as one text (a ";" between them when the first doesn't end with one). */
export const joinChanges = (a: string, b: string) => `${a}${a.trimEnd().endsWith(';') ? '' : ';'}\n${b}`;

/** A field path in plain words ("DecisionProperties.Options.2.Condition" → "option 3’s rule"). `word` names a list's
 *  element ("row 2’s rule"); `names` overrides the plain word of a field. */
export function plainPath(path: string, word = 'option', names: Record<string, string> = {}): string {
  const parts = path.split('.');
  const last = parts.at(-1)!;
  const words: Record<string, string> = {
    Title: 'title', Description: 'text', HubTitle: 'title in the list of the turn', HubDescription: 'line in the list of the turn',
    Text: 'text', Condition: 'rule', Instruction: 'changes', Options: 'options', StoryFragmentCondition: 'rule',
    OnStoryFragmentBeginInstruction: '“when it opens” changes', OnStoryFragmentEndInstruction: '“afterwards” changes',
    SignVariables: '“when signed” changes', VetoVariables: '“when vetoed” changes', IsVetoDisabledCondition: '“no veto while” rule',
    PanelBarIncrement: 'bar move', PanelCounterIncrement: 'counter move', Subtitle: 'question', MinimumChoiceCount: 'at least, ticked',
    MaximumChoiceCount: 'at most, ticked (−1: no limit)', ImagePath: 'picture', CharacterName: 'name', CharacterTitle: 'role',
    ColourHexCode: 'colour', PortraitImagePath: 'portrait', Variable: 'amount from',
    ...names,
  };
  const i = parts.findIndex(p => /^\d+$/.test(p));
  if (i > 0 && /^\d+$/.test(parts[i])) {
    const el = `${word} ${Number(parts[i]) + 1}`;
    return /^\d+$/.test(last) ? el : `${el}’s ${words[last] ?? last}`;
  }
  return words[last] ?? last;
}

// ---- Parts two forms share: the words of a story fragment (a decision, a bill) and "when it comes up" ----

const S = 'StoryFragmentProperties';
/** A text field left empty to keep the game's. */
export const keepField = (key: string, label: string, hint: string, long = false): Field => long
  ? { key, kind: 'longtext', rows: 4, label, hint, placeholder: 'Empty: keep the game’s' }
  : { key, kind: 'text', label, hint, placeholder: 'Empty: keep the game’s' };

/** "New wording": title, description (and a paragraph added to it), and the two lines of the turn's list. */
export const wordsPart = (what: { title: string; description: string }): Part => ({ title: 'New wording', fields: [
  keepField('newTitle', 'Title', what.title),
  keepField('newDescription', 'Description', what.description, true),
  { key: 'appendDescription', kind: 'longtext', rows: 3, label: 'Add a paragraph to the description', hint: 'Added after the game’s description (or your new one), as a paragraph of its own.', placeholder: 'Empty: nothing added' },
  keepField('newHubTitle', 'Title in the list of the turn', 'Shown in the list of things to do this turn.'),
  keepField('newHubDescription', 'One line in the list of the turn', 'A short line under that title.'),
] });
export const wordsDefaults = () => ({ newTitle: '', newDescription: '', appendDescription: '', newHubTitle: '', newHubDescription: '' });

/** "When it comes up": an extra rule, changes when it opens (added or instead), changes afterwards. */
export const fragmentPart = (word: string, after: string): Part => ({ title: 'When it comes up', fields: [
  { key: 'alsoIf', kind: 'rule', label: 'Also only comes up if', hint: `Added to the game’s own rule for the ${word}: it comes up only while both hold.`, empty: 'No extra rule' },
  { key: 'onOpen', kind: 'changes', label: 'Also when it opens', hint: `Runs when the player opens the ${word}, after the game’s own “when it opens” changes.`, empty: 'Nothing more' },
  { key: 'newOnOpen', kind: 'changes', label: 'When it opens, instead of the game’s', hint: 'Replaces the game’s own “when it opens” changes (most have none).', empty: 'Keep the game’s' },
  { key: 'onEnd', kind: 'changes', label: after, hint: 'Runs after the player’s answer’s own changes.', empty: 'Nothing more' },
] });
export const fragmentDefaults = () => ({ alsoIf: '', onOpen: '', newOnOpen: '', onEnd: '' });

/** The fields of a story fragment record (decision, bill) the "As the game has it" box shows. */
export const fragmentPaths = [`${S}.StoryFragmentCondition`, `${S}.OnStoryFragmentBeginInstruction`, `${S}.OnStoryFragmentEndInstruction`];

/** Checks of the words and "when it comes up". */
export function checkFragment(it: Item, ctx: Ctx) {
  ctx.checkExpr('The “also only comes up if” rule', it.alsoIf, 'condition');
  ctx.checkExpr('The “also when it opens” changes', it.onOpen, 'instruction');
  ctx.checkExpr('The “when it opens, instead” changes', it.newOnOpen, 'instruction');
  ctx.checkExpr('The “afterwards” changes', it.onEnd, 'instruction');
}

/** The changes of the words (group: the record's own group, "DecisionProperties") and "when it comes up". */
export function fragmentChanges(ctx: Ctx, it: Item, file: string, group: string, ch: RecChange[]) {
  const name = it.record as string;
  const set = (path: string, v: unknown) => ch.push(setChange(ctx, it, file, name, path, v));
  const para = String(it.appendDescription ?? '').trim();
  // A paragraph with versions reaches this as one placeholder whose text brings its own separator (textLead).
  const sep = /^\{[A-Za-z_]\w*\.\w+\}$/.test(para) ? '' : '\n\n';
  if (String(it.newTitle ?? '').trim()) set(`${group}.Title`, it.newTitle.trim());
  if (String(it.newDescription ?? '').trim()) set(`${group}.Description`, para ? `${it.newDescription.trimEnd()}${sep}${para}` : it.newDescription);
  else if (para) ch.push({ op: 'text', path: `${group}.Description`, text: sep + para });
  if (String(it.newHubTitle ?? '').trim()) set(`${group}.HubTitle`, it.newHubTitle.trim());
  if (String(it.newHubDescription ?? '').trim()) set(`${group}.HubDescription`, it.newHubDescription.trim());
  if (String(it.alsoIf ?? '').trim()) ch.push(ruleChange(ctx, it, file, name, `${S}.StoryFragmentCondition`, it.alsoIf, 'and'));
  const newOpen = String(it.newOnOpen ?? '').trim(), addOpen = String(it.onOpen ?? '').trim();
  if (newOpen) set(`${S}.OnStoryFragmentBeginInstruction`, addOpen ? joinChanges(newOpen, addOpen) : newOpen);
  else if (addOpen) ch.push(doChange(ctx, it, file, name, `${S}.OnStoryFragmentBeginInstruction`, addOpen));
  if (String(it.onEnd ?? '').trim()) ch.push(doChange(ctx, it, file, name, `${S}.OnStoryFragmentEndInstruction`, it.onEnd));
}
/** The paths the words and "when it comes up" replace (whose fingerprints matter). */
export function fragmentUsed(it: Item, group: string): string[] {
  const out: string[] = [];
  const has = (k: string) => !!String(it[k] ?? '').trim() || (it.variants?.[k] ?? []).length > 0 || (it.assembly?.[k]?.parts?.length ?? 0) > 0;
  if (has('newTitle')) out.push(`${group}.Title`);
  if (has('newDescription')) out.push(`${group}.Description`);
  if (has('newHubTitle')) out.push(`${group}.HubTitle`);
  if (has('newHubDescription')) out.push(`${group}.HubDescription`);
  if (String(it.newOnOpen ?? '').trim()) out.push(`${S}.OnStoryFragmentBeginInstruction`);
  return out;
}
/** A record's words with versions: the game's text while no version holds (ContentType.gameText). */
export function fragmentGameText(it: Item, key: string, file: string, group: string) {
  const field = ({ newTitle: 'Title', newDescription: 'Description' } as Record<string, string>)[key];
  if (!field || !it.record) return null;
  const path = `${group}.${field}`, e = it.expects?.[ek(file, it.record, path)];
  return { file, name: it.record as string, field: path, ...(e ? { expect: e } : {}) };
}
