// A game decision edit: changes to one of the game's own decisions (DecisionData, any story), with the parts of the
// decision form: its words, what happens when it opens and after it, when it comes up, and its options: change one of
// the game's options (its text, its rule, what it does), take one out, or add new ones. A thin face over the records
// block (types/recordedit.ts, through types/gamerec.ts): every changed field is a "$patch" with "$expect" (the
// fingerprint of the game's value when the decision was picked), a field of an option a "$set" through the list with
// the option's own fingerprint expected too (so it never lands on another option), a removed option a "$removeFrom" by
// its fingerprint, new options an "$append". A game update that changes what an edit changed makes the runtime skip
// that change and say so.
import { rxOf, valueAt } from '../records.ts';
import type { RecChange } from './recordedit.ts';
import { checkFragment, compileChanges, doChange, ek, fragmentChanges, fragmentDefaults, fragmentGameText, fragmentPart, fragmentPaths, fragmentUsed, joinChanges, noteRecord, placesOf, plainPath, recOf, ruleChange, setChange, stale, wordsDefaults, wordsPart } from './gamerec.ts';
import type { ContentType } from './schema.ts';

const FILE = 'DecisionData', P = 'DecisionProperties';
const opt = (i: number | string, f: string) => `${P}.Options.${i}.${f}`;

export interface OptionChange { at: string; action: 'change' | 'remove'; text: string; newRule: string; alsoIf: string; orIf: string; newEffects: string; alsoDo: string }
export const newOptionChange = (): OptionChange => ({ at: '', action: 'change', text: '', newRule: '', alsoIf: '', orIf: '', newEffects: '', alsoDo: '' });
export const newAddedOption = () => ({ text: '', cond: '', effects: '' });

const changing = (o: any) => o.action !== 'remove';

/** The options of the game's decision a row of the item can pick (by place). */
const gameOptions = (pack: string, record: string) => (valueAt(recOf(pack, FILE, record), `${P}.Options`) as any[] | undefined) ?? [];

export const decisionedit: ContentType = {
  id: 'decisionedit', label: 'game decision edit', plural: 'Game decision edits', icon: 'Ð', formNo: '5D', formName: 'Amendment to a decision',
  help: 'Change one of the game’s own decisions, in any story: its words, what happens when it opens and afterwards, and its options. Change an option’s text, its rule or what it does; take an option out; or add new options. Leave a field empty to keep the game’s. Your mod holds only your changes; if a game update changes what you changed, the game skips that change and the load report says so.',
  title: { label: 'Name of this change', hint: 'For you and the load report only.', placeholder: 'e.g. The coronation can be cancelled', fresh: 'Changes to a game decision' },
  keyWord: 'DecisionEdit',
  parts: [
    { title: 'The decision', fields: [
      { key: 'record', kind: 'recpick', files: [FILE], label: 'Decision of the game', hint: 'Search by title or internal name.', placeholder: 'Pick a decision' },
      { key: 'original', kind: 'recshow', label: 'As the game has it', hint: 'From your game. It is not copied into your mod.',
        at: it => it.record ? { file: FILE, name: it.record, paths: [`${P}.Title`, `${P}.Description`, `${P}.HubTitle`, `${P}.HubDescription`, ...fragmentPaths] } : null },
    ] },
    wordsPart({ title: 'Shown at the top of the decision.', description: 'The situation, shown above the options.' }),
    { title: 'The game’s options', fields: [
      { key: 'options', kind: 'list', label: 'Change or take out an option', hint: 'One row per option of the game you change. The others stay as the game has them.', addLabel: '+ Change an option', itemLabel: 'Option', make: newOptionChange,
        fields: [
          { key: 'at', kind: 'pick', source: (_ix, mod, _row, parent) => placesOf(gameOptions(mod.pack, parent?.record ?? ''), o => o.Text), label: 'Option of the game', hint: 'By its text, in the game’s order.', placeholder: 'Pick an option' },
          { key: 'game', kind: 'recshow', label: 'As the game has it', hint: 'Its text, the rule that shows it, and what it does.', empty: 'Pick the option first.',
            at: (row, parent) => parent?.record && row.at !== '' ? { file: FILE, name: parent.record, paths: [opt(row.at, 'Text'), opt(row.at, 'Condition'), opt(row.at, 'Instruction')] } : null },
          { key: 'action', kind: 'select', options: [['change', 'Change it'], ['remove', 'Take it out of the decision']], label: 'What to do', hint: 'A taken-out option is no longer offered.' },
          { key: 'text', kind: 'text', label: 'New text', hint: 'What the button says.', placeholder: 'Empty: keep the game’s', show: changing },
          { key: 'newRule', kind: 'rule', label: 'Only shown if, instead of the game’s rule', hint: 'Replaces the game’s rule of this option.', empty: 'Keep the game’s rule', show: changing },
          { key: 'alsoIf', kind: 'rule', label: 'Also only shown if', hint: 'Added to its rule: shown only while both hold.', empty: 'No extra rule', show: changing },
          { key: 'orIf', kind: 'rule', label: 'Also shown if', hint: 'Shown while its own rule holds or this one does. (An option with no rule is always shown.)', empty: 'No other rule', show: changing },
          { key: 'newEffects', kind: 'changes', label: 'When chosen, instead of the game’s changes', hint: 'Replaces what the option does.', empty: 'Keep the game’s changes', show: changing },
          { key: 'alsoDo', kind: 'changes', label: 'Also when chosen', hint: 'Runs after the option’s own changes. It may hold an “if”.', empty: 'Nothing more', show: changing },
        ] },
      { key: 'added', kind: 'list', label: 'New options', hint: 'Added after the game’s options. An option with a rule only shows while its rule holds.', addLabel: '+ Add an option', itemLabel: 'New option', make: newAddedOption,
        fields: [
          { key: 'text', kind: 'text', label: 'Text of the option', hint: 'What the button says.', placeholder: 'e.g. Cancel the parade' },
          { key: 'cond', kind: 'rule', label: 'Only shown if', hint: 'Hidden while this rule is false.', empty: 'Always shown' },
          { key: 'effects', kind: 'changes', label: 'When chosen', hint: 'What changes when the player picks it.', empty: 'Nothing changes' },
        ] },
    ] },
    fragmentPart('decision', 'After any option, also'),
  ],
  defaults: () => ({ record: '', expects: {} as Record<string, string>, ...wordsDefaults(), options: [] as OptionChange[], added: [] as ReturnType<typeof newAddedOption>[], ...fragmentDefaults() }),
  migrate: it => { if (!it.expects || typeof it.expects !== 'object' || Array.isArray(it.expects)) it.expects = {}; },
  picked: (it, _key, pack) => { const e: Record<string, string> = {}; if (it.record) noteRecord(e, pack, FILE, it.record); it.expects = e; },
  summary: it => !it.record ? 'no decision picked' : [
    it.record,
    it.options.filter((o: OptionChange) => o.action === 'remove').length ? `${it.options.filter((o: OptionChange) => o.action === 'remove').length} taken out` : '',
    it.options.filter((o: OptionChange) => o.action !== 'remove').length ? `${it.options.filter((o: OptionChange) => o.action !== 'remove').length} changed` : '',
    it.added.length ? `${it.added.length} added` : '',
  ].filter(Boolean).join(' · '),
  gameText: (it, key) => fragmentGameText(it, key, FILE, P),
  textLead: (_it, key) => key === 'appendDescription' ? '\n\n' : '',

  check(it, ctx) {
    if (!it.record) { ctx.err('Pick the decision of the game to change.'); return; }
    const rows = it.options as OptionChange[];
    const seen = new Map<string, number>();
    rows.forEach((o, i) => {
      const n = `Option row ${String.fromCharCode(65 + (i % 26))}`;
      if (o.at === '' || o.at == null) { ctx.err(`${n} doesn’t say which of the game’s options it changes. Pick one.`); return; }
      if (seen.has(o.at)) ctx.err(`${n} changes option ${Number(o.at) + 1} again (row ${String.fromCharCode(65 + (seen.get(o.at)! % 26))} does too). Put the changes in one row.`);
      seen.set(o.at, i);
      if (o.action === 'remove') return;
      const any = [o.text, o.newRule, o.alsoIf, o.orIf, o.newEffects, o.alsoDo].some(x => String(x ?? '').trim());
      if (!any) ctx.warn(`${n} changes nothing yet. Write a new text, a rule or changes, or remove the row.`);
      ctx.checkExpr(`The new rule of option ${Number(o.at) + 1}`, o.newRule, 'condition');
      ctx.checkExpr(`The “also only shown if” rule of option ${Number(o.at) + 1}`, o.alsoIf, 'condition');
      ctx.checkExpr(`The “also shown if” rule of option ${Number(o.at) + 1}`, o.orIf, 'condition');
      ctx.checkExpr(`The new changes of option ${Number(o.at) + 1}`, o.newEffects, 'instruction');
      ctx.checkExpr(`The “also when chosen” changes of option ${Number(o.at) + 1}`, o.alsoDo, 'instruction');
    });
    (it.added as any[]).forEach((o, i) => {
      const n = o.text?.trim() ? `“${o.text.trim()}”` : `New option ${String.fromCharCode(65 + (i % 26))}`;
      if (!o.text?.trim()) ctx.err(`New option ${String.fromCharCode(65 + (i % 26))} has no text.`);
      ctx.checkExpr(`The rule on new option ${n}`, o.cond, 'condition');
      ctx.checkExpr(`The change on new option ${n}`, o.effects, 'instruction');
    });
    checkFragment(it, ctx);
    if (!rxOf(ctx.pack)) { ctx.warn(`Connect the records index of ${ctx.storyName} (Set up, step 3) to check this change against your game.`); return; }
    const rec = recOf(ctx.pack, FILE, it.record);
    if (!rec) { ctx.err(`Your game has no decision “${it.record}” in ${ctx.storyName}.`); return; }
    const game = gameOptions(ctx.pack, it.record);
    for (const o of rows) {
      if (o.at === '' || o.at == null) continue;
      const i = Number(o.at);
      if (!Number.isInteger(i) || i < 0 || i >= game.length) { ctx.err(`The decision has no option ${i + 1} (it has ${game.length}). Pick again.`); continue; }
      if (o.action !== 'remove' && String(o.orIf ?? '').trim() && !String(game[i]?.Condition ?? '').trim() && !String(o.newRule ?? '').trim())
        ctx.warn(`Option ${i + 1} has no rule of its own (it is always shown), so “also shown if” changes nothing.`);
    }
    const removed = rows.filter(o => o.action === 'remove' && o.at !== '').length;
    if (game.length && removed >= game.length && !(it.added as any[]).length) ctx.err('Every option of the decision is taken out, and none is added: the player couldn’t finish it. Keep one, or add one.');
    const moved = stale(it, ctx.pack, usedPaths(it));
    if (moved.length) ctx.err(`The game changed this decision since you wrote your change (${moved.map(p => plainPath(p)).join(', ')}), so the game will skip that part. Read it again; if your change still fits, click “It still fits”.`);
  },

  compile(it, ctx) {
    if (!it.record) return;
    const name = it.record as string;
    const ch: RecChange[] = [];
    const set = (path: string, v: unknown) => ch.push(setChange(ctx, it, FILE, name, path, v));
    fragmentChanges(ctx, it, FILE, P, ch);
    for (const o of it.options as OptionChange[]) {
      if (o.at === '' || o.at == null) continue;
      if (o.action === 'remove') {
        const fp = it.expects?.[ek(FILE, name, `${P}.Options.${o.at}`)];
        if (!fp) { ctx.err(`The editor can’t tell which option ${Number(o.at) + 1} is. Connect the records index (Set up, step 3) and pick the decision again.`); continue; }
        ch.push({ op: 'remove', path: `${P}.Options`, fp, label: `option ${Number(o.at) + 1}` });
        continue;
      }
      if (o.text.trim()) set(opt(o.at, 'Text'), o.text.trim());
      const instead = String(o.newRule ?? '').trim(), also = String(o.alsoIf ?? '').trim(), either = String(o.orIf ?? '').trim();
      if (instead) set(opt(o.at, 'Condition'), `${also ? '(' : ''}${either ? `(${instead}) || (${either})` : instead}${also ? `) && (${also})` : ''}`);
      else {
        if (either) ch.push(ruleChange(ctx, it, FILE, name, opt(o.at, 'Condition'), either, 'or'));
        if (also) ch.push(ruleChange(ctx, it, FILE, name, opt(o.at, 'Condition'), also, 'and'));
      }
      const effects = String(o.newEffects ?? '').trim(), more = String(o.alsoDo ?? '').trim();
      if (effects) set(opt(o.at, 'Instruction'), more ? joinChanges(effects, more) : effects);
      else if (more) ch.push(doChange(ctx, it, FILE, name, opt(o.at, 'Instruction'), more));
    }
    const added = (it.added as any[]).filter(o => o.text?.trim()).map(o => ({ Text: o.text.trim(), Condition: String(o.cond ?? '').trim(), Instruction: String(o.effects ?? '').trim() }));
    if (added.length) ch.push({ op: 'append', path: `${P}.Options`, values: added });
    compileChanges(ctx, it.key, FILE, name, ch);
  },
};

/** The decision's fields an edit changes (whose fingerprints matter). */
function usedPaths(it: any): [string, string, string][] {
  const out = fragmentUsed(it, P);
  for (const o of (it.options ?? []) as OptionChange[]) {
    if (o.at === '' || o.at == null) continue;
    out.push(`${P}.Options.${o.at}`);
    if (o.action === 'remove') continue;
    if (o.text?.trim()) out.push(opt(o.at, 'Text'));
    if (o.newRule?.trim() || o.orIf?.trim()) out.push(opt(o.at, 'Condition'));
    if (o.newEffects?.trim()) out.push(opt(o.at, 'Instruction'));
  }
  return out.map(p => [FILE, it.record, p]);
}
