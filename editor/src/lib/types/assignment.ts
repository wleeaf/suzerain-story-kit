// An assignment panel of the mod (the game's AssignmentPanelData, like The Neutral Lens's Send Correspondents): a
// panel of desks (AssignmentEntryData) the player picks up to a number of, each costing an amount of a number memory
// item (a budget) and running changes when picked or dropped. A change opens it ("Open assignment panel",
// ShowAssignmentPanel).
import { keyBody, modSet } from '../model.ts';
import { flagName, type ContentType } from './schema.ts';

export const assignment: ContentType = {
  id: 'assignment', label: 'assignment panel', plural: 'Assignment panels', icon: '⊞', formNo: '4A', formName: 'Posting order',
  help: 'An assignment panel lets the player send people or money to a few places from a list, like The Neutral Lens’s Send Correspondents: each choice costs some of a budget, gives part of it back when dropped, and runs changes when picked or dropped. A change opens the panel (“Open assignment panel”).',
  title: { label: 'Title', hint: 'At the top of the panel.', placeholder: 'e.g. Send Organisers', fresh: 'New assignment panel' },
  keyWord: 'Assignment',
  parts: [
    { title: 'The panel', fields: [
      { key: 'description', kind: 'longtext', rows: 3, label: 'Text', hint: 'Under the title: what the player is choosing.', placeholder: 'e.g. The union can send organisers to the ports…' },
      { key: 'stat', kind: 'memory', varType: 'Integer', label: 'Paid from', hint: 'The number memory item each choice costs, like a budget.',
        make: (mod, it) => ({ name: `${modSet(mod)}.${keyBody(mod, it.key)}_Funds`, description: `What the choices of the panel “${it.title}” are paid from.` }) },
      { key: 'statText', kind: 'text', label: 'Its name on the panel', hint: 'Shown with what is left of it.', placeholder: 'e.g. Union Funds' },
      { key: 'floor', kind: 'number', label: 'Can’t go below', hint: 'A choice that would take it below this can’t be made.' },
      { key: 'most', kind: 'number', min: 1, label: 'At most', hint: 'How many entries the player can choose.' },
    ] },
    { title: 'Its entries', fields: [
      { key: 'entries', kind: 'list', label: 'Entries', hint: 'Each entry is a choice of the panel.', addLabel: 'Add an entry', itemLabel: 'Entry', min: 1,
        make: () => ({ title: '', description: '', picture: '', cost: 1, refund: 0, rule: '', once: false, onSelect: '', onDeselect: '' }), fields: [
          { key: 'title', kind: 'text', label: 'Name', hint: '', placeholder: 'e.g. Havas' },
          { key: 'description', kind: 'longtext', rows: 2, label: 'Text', hint: '', placeholder: 'What sending someone here means.' },
          { key: 'picture', kind: 'image', label: 'Picture', hint: 'Small and about square, like a flag.', empty: 'None' },
          { key: 'cost', kind: 'number', label: 'Costs', hint: 'Taken when it is chosen.' },
          { key: 'refund', kind: 'number', label: 'Gives back', hint: 'When it is dropped again.' },
          { key: 'once', kind: 'yesno', label: 'Can’t be dropped', hint: 'Once chosen, it stays.' },
          { key: 'rule', kind: 'rule', label: 'Offered while', hint: 'Empty: always.', empty: 'Always' },
          { key: 'onSelect', kind: 'changes', label: 'When chosen', hint: '', empty: 'No changes' },
          { key: 'onDeselect', kind: 'changes', label: 'When dropped', hint: '', empty: 'No changes' },
        ] },
    ] },
  ],
  defaults: () => ({ description: '', stat: '', statText: '', floor: 0, most: 3, entries: [] }),
  memory: (it, mod) => {
    const body = keyBody(mod, it.key), set = modSet(mod);
    return [{ name: flagName(set, 'Assign', `${body}_Floor`), type: 'Integer' as const, value: String(Math.round(Number(it.floor) || 0)), description: `Made by the editor: the floor of the panel “${it.title}”.` },
      ...(it.entries ?? []).map((e: any, i: number) => ({ name: flagName(set, 'Assign', `${body}_${i + 1}`), type: 'Boolean' as const, value: 'False', description: `Made by the editor: “${e.title}” of the panel “${it.title}” is chosen.` }))];
  },
  summary: it => `${(it.entries ?? []).length} entries · at most ${it.most}`,
  check(it, ctx) {
    const name = String(it.stat ?? '').trim();
    if (!name) ctx.err('Pick the number memory item the choices are paid from.');
    else if (ctx.memType(name) !== 'Integer') ctx.err(`It is paid from “${name}”, which isn’t a number memory item of the game or your story memory.`);
    if (!Number.isInteger(Number(it.most)) || Number(it.most) < 1) ctx.err('“At most” must be 1 or more.');
    if (!(it.entries ?? []).length) ctx.err('It has no entries. Add them under “Its entries”.');
    (it.entries ?? []).forEach((e: any, i: number) => {
      if (!e.title.trim()) ctx.err(`Entry ${i + 1} has no name.`);
      if (!Number.isInteger(Number(e.cost)) || !Number.isInteger(Number(e.refund))) ctx.err(`Entry ${i + 1}: its cost and what it gives back must be whole numbers.`);
      ctx.checkExpr(`The rule of entry ${i + 1}`, e.rule, 'condition');
      ctx.checkExpr(`The changes when entry ${i + 1} is chosen`, e.onSelect, 'instruction');
      ctx.checkExpr(`The changes when entry ${i + 1} is dropped`, e.onDeselect, 'instruction');
    });
    if (!ctx.opened.has(it.key)) ctx.warn('No change opens it. Use “Open assignment panel” in a change.');
  },
  compile(it, ctx) {
    ctx.use('panels');
    const body = keyBody(ctx.mod, it.key);
    const path = `${ctx.prefix}/Assignment Panels/${ctx.mod.name}`;
    const entries = (it.entries ?? []).map((e: any, i: number) => {
      const name = `${it.key}_Entry${i + 1}`;
      ctx.claim(name);
      ctx.add('AssignmentEntryData', ctx.entity(name, { AssignmentEntryProperties: {
        Cost: Math.round(Number(e.cost) || 0), Title: e.title, Refund: Math.round(Number(e.refund) || 0), Condition: e.rule.trim(),
        ImagePath: e.picture ? ctx.image(e.picture, `The picture of entry ${i + 1}`) : '', Description: e.description, OneTimeAssignment: !!e.once,
        SelectInstruction: e.onSelect.trim(), IsSelectedVariable: flagName(ctx.set, 'Assign', `${body}_${i + 1}`), DeselectInstruction: e.onDeselect.trim() } }, `${path}/Entries`));
      return name;
    });
    ctx.add('AssignmentPanelData', ctx.entity(it.key, { AssignmentPanelProperties: {
      Title: it.title, Entries: entries, StatText: it.statText, Description: it.description, StatVariable: String(it.stat).trim(),
      StatMinVariable: flagName(ctx.set, 'Assign', `${body}_Floor`), MaximumSelectionCount: Math.max(1, Math.round(Number(it.most) || 1)) } }, path));
  },
};
