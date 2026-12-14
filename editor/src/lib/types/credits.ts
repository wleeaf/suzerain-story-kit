// Lines in the story's credits: the roll after the ending and Credits in the main menu. The game builds the roll from
// a CSV text asset of the story ("Text,Type" rows: a group title, a name, a role), which is a Unity asset, not a
// database record; so this is a kit type (kit/Credits.json), and the runtime hands the game a copy of the story's
// CSV with the mod's rows at the start (after its header) or at the end (CreditsBridge.cs). Nothing of the game's
// credits is copied into the mod.
import type { ContentType } from './schema.ts';

/** The kinds of credit row the game styles (CreditsPanel.CreateCreditsText reads "-group-title", "-name", "-role"). */
export const CREDIT_KINDS: [string, string][] = [['primary-group-title', 'A heading (underlined)'], ['primary-name', 'A name'], ['primary-role', 'A role, under a name']];
export const CREDIT_AT: [string, string][] = [['start', 'Before the game’s own credits'], ['end', 'After the game’s own credits']];
export const newCredit = () => ({ text: '', kind: 'primary-name' });

export const credits: ContentType = {
  id: 'credits', label: 'credits lines', plural: 'Credits lines', icon: '©', formNo: '6C', formName: 'Roll of honour',
  help: 'Lines of your own in the story’s credits: the roll after the ending, and Credits in the main menu. They are styled as the game’s own: a heading, a name, or a role under a name.',
  title: { label: 'Name, for you', hint: 'Only shown in this editor.', placeholder: 'e.g. The makers of the mod', fresh: 'Credits lines' },
  keyWord: 'Credits',
  parts: [
    { title: 'The lines', fields: [
      { key: 'at', kind: 'select', options: CREDIT_AT, label: 'Where', hint: 'Before: your lines open the roll, after its heading. After: they close it.' },
      { key: 'rows', kind: 'list', label: 'Lines', hint: 'In order, as the roll shows them.', addLabel: '+ Add a line', itemLabel: 'Line', make: newCredit,
        fields: [
          { key: 'kind', kind: 'select', options: CREDIT_KINDS, label: 'Kind', hint: 'How the roll styles it.' },
          { key: 'text', kind: 'text', label: 'Text', hint: 'One line of the roll.', placeholder: 'e.g. The Havas Bridge (a story mod)' },
        ] },
    ] },
  ],
  defaults: () => ({ at: 'start', rows: [{ text: '', kind: 'primary-group-title' }, newCredit()] }),
  summary: it => `${it.rows?.length ?? 0} line${it.rows?.length === 1 ? '' : 's'} ${it.at === 'end' ? 'after' : 'before'} the game’s credits`,

  check(it, ctx) {
    if (!CREDIT_AT.some(([v]) => v === it.at)) ctx.err('Pick where your lines go.');
    if (!it.rows?.length) ctx.warn('It has no lines, so it changes nothing.');
    (it.rows ?? []).forEach((r: any, i: number) => {
      if (!String(r.text ?? '').trim()) ctx.err(`Line ${i + 1} has no text.`);
      if (/[\r\n]/.test(String(r.text ?? ''))) ctx.err(`Line ${i + 1} runs over more than one line; the roll takes one line per row.`);
      if (!CREDIT_KINDS.some(([v]) => v === r.kind)) ctx.err(`Line ${i + 1} has no kind the game knows. Pick one.`);
    });
    if (ctx.mod.items.some(o => o !== it && o.type === 'credits' && o.at === it.at)) ctx.warn('Another credits item of your mod goes in the same place; their lines follow each other in the order of your list.');
  },

  compile(it, ctx) {
    const rows = (it.rows ?? []).filter((r: any) => String(r.text ?? '').trim() && CREDIT_KINDS.some(([v]) => v === r.kind))
      .map((r: any) => ({ text: String(r.text).trim(), type: r.kind }));
    if (rows.length) ctx.kit('Credits', { name: it.key, pack: ctx.pack, at: it.at === 'end' ? 'end' : 'start', rows });
  },
};
