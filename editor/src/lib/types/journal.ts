// A journal entry (the game's JournalEntryData): a line the player's journal lists on its Decisions page, under a turn,
// once a change writes it ("Add journal entry", EnableJournalEntry) or the rule given here first holds. The game shows
// an entry while the memory item its "IsEnabledVariable" names is yes.
// Compiled as a "$clone" of one of the game's own journal entries of the story (Story Kit 0.3.0, the records block's
// "New record", types/recordedit.ts): the template's fields as the game has them (its tags, its place in the
// database), with the entry's own name, text, turn and memory item over them, so the new entry is shaped exactly as
// the game's are, also after a game update adds fields.
import { keyBody, modSet } from '../model.ts';
import { rxEntry, rxOf, rxRecord } from '../records.ts';
import { compileChanges, recordsOf } from './gamerec.ts';
import type { RecChange } from './recordedit.ts';
import type { ContentType } from './schema.ts';

const FILE = 'JournalEntryData', P = 'JournalEntryProperties';
/** A journal entry of each story to copy (the first of its turn entries; any other is shaped the same). */
export const JOURNAL_TEMPLATES: Record<string, string> = {
  StoryPack_Main: 'Turn04_Infrastructure_TaurusReplaced',
  StoryPack_Rizia: 'Floating_Decision_AuthorityCollapse_L1_Budget',
  StoryPack_Stories_NeutralLens: 'Turn02_Budget_GreenAppleExtended',
};
/** The memory item an entry is shown by, made by the editor when the writer picks none. */
export const journalFlag = (mod: any, it: any) => `${modSet(mod)}.Journal_${keyBody(mod, it.key)}`;
/** The template an entry is copied from: the writer's, else the story's usual one, else the story's first entry. */
export function journalTemplate(it: any, pack: string): string {
  if (it.template) return it.template;
  const rx = rxOf(pack);
  if (JOURNAL_TEMPLATES[pack] && (!rx || rxRecord(rx, FILE, JOURNAL_TEMPLATES[pack]))) return JOURNAL_TEMPLATES[pack];
  return String(rxEntry(rx, FILE)?.records.find(r => !r.IsWIP)?.NameInDatabase ?? JOURNAL_TEMPLATES[pack] ?? '');
}

export const journal: ContentType = {
  id: 'journal', label: 'journal entry', plural: 'Journal entries', icon: 'J', formNo: '4J', formName: 'Entry in the journal',
  help: 'A line in the player’s journal: what they did, in their own words (“I signed the bill despite the unions.”). It is written once a change adds it (“Add journal entry”), or once its rule holds, and stays in the journal under its turn.',
  title: { label: 'Name of the entry', hint: 'For you and the change rows only; the player reads the text.', placeholder: 'e.g. The unions marched', fresh: 'New journal entry' },
  keyWord: 'Journal',
  parts: [
    { title: 'What the journal says', fields: [
      { key: 'text', kind: 'longtext', rows: 3, label: 'Text', hint: 'One or two sentences, as the player would write them: “I …”.', placeholder: 'e.g. I signed the finance bill, and the unions marched on the capital.' },
      { key: 'turn', kind: 'number', blank: true, min: 1, max: 30, label: 'Listed under turn', hint: 'The turn the journal files it under: usually the turn it is written in. The journal lists an entry only under its own turn, so one with no turn is never shown.', placeholder: 'Turn' },
    ] },
    { title: 'When it is written', fields: [
      { key: 'rule', kind: 'rule', label: 'Written once this holds', hint: 'Checked at the start of every step. Leave it empty to write it only from a change (“Add journal entry”).', empty: 'Only from a change' },
      { key: 'flag', kind: 'memory', varType: 'Boolean', label: 'Shown while', hint: 'The yes/no memory item that shows it. Empty: the editor makes one for it. Pick one of yours to write it by setting that item to yes.',
        make: (mod, it) => ({ name: journalFlag(mod, it), description: `The journal entry “${it.title}” is written.` }) },
    ] },
    { title: 'Advanced', advanced: true, fields: [
      { key: 'template', kind: 'recpick', files: [FILE], source: recordsOf(FILE), label: 'Shaped like', hint: 'The game’s journal entry it is copied from (its fields, never its text). Empty: one of the story’s own.', placeholder: 'The story’s usual entry' },
    ] },
  ],
  defaults: () => ({ text: '', turn: null as number | null, rule: '', flag: '', template: '' }),
  summary: it => `${it.turn ? `turn ${it.turn}` : 'no turn yet'}${it.rule?.trim() ? ' · when a rule holds' : ''}`,
  memory: (it, mod) => it.flag ? [] : [{ name: journalFlag(mod, it), type: 'Boolean', value: 'False', description: `Made by the editor: the journal entry “${it.title}” is written.` }],

  check(it, ctx) {
    if (!String(it.text ?? '').trim() && !(it.variants?.text ?? []).length && !(it.assembly?.text?.parts?.length)) ctx.err('It has no text.');
    if (it.turn == null || String(it.turn) === '') ctx.err('Say which turn the journal lists it under (“Listed under turn”): the journal never shows an entry with no turn.');
    else if (!Number.isInteger(Number(it.turn)) || Number(it.turn) < 1) ctx.err('“Listed under turn” must be a turn number from 1.');
    ctx.checkExpr('The “written once this holds” rule', it.rule, 'condition');
    if (it.flag) {
      const t = ctx.memType(it.flag);
      if (!t) ctx.err(`It is shown by “${it.flag}”, which is neither in the game nor in your story memory.`);
      else if (t !== 'Boolean') ctx.err(`It is shown by “${it.flag}”, which isn’t a yes/no memory item.`);
    }
    if (!String(it.rule ?? '').trim() && !ctx.opened.has(it.key) && !it.flag)
      ctx.warn('No change in your mod adds it (“Add journal entry”), and it has no rule, so it is never written.');
    const tmpl = journalTemplate(it, ctx.pack);
    if (!tmpl) ctx.err(`${ctx.storyName} has no journal entry to copy. Connect the records index (Set up, step 3).`);
    else if (rxOf(ctx.pack) && !rxRecord(rxOf(ctx.pack), FILE, tmpl)) ctx.err(`Your game has no journal entry “${tmpl}” in ${ctx.storyName} to copy. Pick another under Advanced.`);
  },

  compile(it, ctx) {
    const tmpl = journalTemplate(it, ctx.pack);
    if (!tmpl) return;
    const flag = it.flag || journalFlag(ctx.mod, it);
    const ch: RecChange[] = [
      { op: 'set', path: `${P}.Description`, value: String(it.text ?? '') },
      { op: 'set', path: `${P}.TurnNo`, value: Number(it.turn) },
      { op: 'set', path: `${P}.IsEnabledVariable`, value: flag },
      { op: 'set', path: `${P}.IsNotificationActive`, value: false },
    ];
    compileChanges(ctx, it.key, FILE, tmpl, ch, 'new');
    const rule = String(it.rule ?? '').trim();
    // The game writes the entry and sets its item; the item is set here too, so the rule is checked only until then.
    if (rule) ctx.autoRun(`${it.key}_Write`, rule, `EnableJournalEntry("${it.key}");\n${flag} = true`, flag);
  },
};
