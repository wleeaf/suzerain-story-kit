// A map place status (the game's TokenStatusEffectData): a small badge on a place of the map, with a title, a line of
// text, an icon and a colour, and optionally a progress bar that fills over some turns. The editor puts it on its place
// from the start of the story, or while a rule holds (a ConditionalInstructionData that adds and removes it).
import { keyBody, modSet } from '../model.ts';
import { flagName, ofStory, sources, type ContentType, type Source, madeOfParts } from './schema.ts';

export const STATUS_COLORS: [string, string][] = [
  ['Default', 'Plain'], ['GreenPositive', 'Green (good news)'], ['OrangeMild', 'Orange (a worry)'], ['RedNegative', 'Red (bad news)'],
  ['Blue', 'Blue'], ['Cyan', 'Cyan'], ['Maroon', 'Maroon'], ['Brown', 'Brown'],
];
/** Icons the game's statuses use, for when the game index doesn't list them (older indexes). */
const KNOWN_ICONS = ['construction', 'industry', 'deal', 'holy', 'importexport', 'electricity', 'danger', 'port', 'tourism', 'military',
  'prison', 'administration', 'protest', 'embargo', 'trade', 'police', 'welfare', 'fort', 'flag', 'building', 'crown', 'capital', 'airbase', 'codex'];
const iconLabel = (path: string) => path.replace(/^Icons\/ui_icon_/, '').replace(/_/g, ' ');
/** The icons of the game's statuses, most used first. */
export const statusIcons: Source = (ix, mod) => {
  const count = new Map<string, number>();
  for (const e of ofStory(ix, 'TokenStatusEffectData', mod.pack)) if (e.image) count.set(e.image, (count.get(e.image) ?? 0) + 1);
  const list = count.size ? [...count.entries()].sort((a, b) => b[1] - a[1]).map(([p]) => p) : KNOWN_ICONS.map(i => `Icons/ui_icon_${i}`);
  return list.map(p => ({ value: p, label: iconLabel(p), detail: count.has(p) ? `Used by ${count.get(p)} of the game’s statuses` : 'Game icon' }));
};
export const SHOW_STATUS: [string, string][] = [['start', 'From the start of the story'], ['rule', 'While a rule holds']];

export const mapstatus: ContentType = {
  id: 'mapstatus', label: 'map place status', plural: 'Map place statuses', icon: 'S', formNo: '4T', formName: 'Notice on a place',
  help: 'A status is a small badge on a place of the map: a bridge being built, a strike, a closed port. Pointing at it shows its title and a line of text. It can have a progress bar that fills over a few turns, and changes that happen when it appears, when the bar is full, and when it goes away.',
  title: { label: 'Title of the status', hint: 'Shown when the player points at the badge.', placeholder: 'e.g. Bridge Under Construction', fresh: 'New status' },
  keyWord: 'Status',
  parts: [
    { title: 'The badge', fields: [
      { key: 'place', kind: 'pick', source: sources.places, label: 'On the place', hint: 'Which place of the map shows it.', placeholder: 'Pick a place, e.g. Havas' },
      { key: 'text', kind: 'longtext', rows: 3, label: 'Text', hint: 'One or two sentences shown under the title.', placeholder: 'e.g. Engineers are building a bridge over the river.' },
      { key: 'icon', kind: 'pick', source: statusIcons, label: 'Icon', hint: 'The picture on the badge. These are the game’s own icons.', placeholder: 'Pick an icon, e.g. construction' },
      { key: 'color', kind: 'select', options: STATUS_COLORS, label: 'Colour', hint: 'Green for good news, red for bad, orange for a worry.' },
    ] },
    { title: 'When it is on the map', fields: [
      { key: 'show', kind: 'select', options: SHOW_STATUS, label: 'Shown', hint: 'From the start, or only while a rule is true (it goes away when the rule stops being true).' },
      { key: 'rule', kind: 'rule', label: 'Shown while', hint: 'Checked after every scene.', empty: 'Pick a rule', show: it => it.show === 'rule' },
    ] },
    { title: 'Progress bar', fields: [
      { key: 'progress', kind: 'yesno', label: 'Has a progress bar', hint: 'Yes: a bar fills up over some turns, like a building site.' },
      { key: 'turns', kind: 'number', min: 1, max: 20, label: 'Turns to fill', hint: 'How many turns the bar takes to fill.', show: it => !!it.progress },
      { key: 'onFull', kind: 'changes', label: 'When the bar is full', hint: 'What changes when the bar fills up.', empty: 'Nothing changes', show: it => !!it.progress },
    ] },
    { title: 'Advanced', advanced: true, fields: [
      { key: 'onAdd', kind: 'changes', label: 'When it appears', hint: 'What changes when the badge is put on the place.', empty: 'Nothing changes' },
      { key: 'onRemove', kind: 'changes', label: 'When it goes away', hint: 'What changes when the badge is taken off.', empty: 'Nothing changes' },
    ] },
  ],
  defaults: () => ({ place: '', text: '', icon: 'Icons/ui_icon_construction', color: 'Default', show: 'start', rule: '', progress: false, turns: 2, onFull: '', onAdd: '', onRemove: '' }),
  memory: (it, mod) => [{ name: flagName(modSet(mod), 'Status', keyBody(mod, it.key)), type: 'Boolean', value: 'False', description: `Made by the editor: the status “${it.title}” is on its place.` }],
  summary: (it, ix, mod) => {
    const place = sources.places(ix, mod).find(p => p.value === it.place)?.label ?? 'no place';
    return `on ${place} · ${it.show === 'rule' ? 'while a rule holds' : 'from the start'}${it.progress ? ` · fills in ${it.turns} turn${it.turns === 1 ? '' : 's'}` : ''}`;
  },

  check(it, ctx) {
    if (!it.place) ctx.err('Pick the place of the map that shows it.');
    else if (!sources.places(ctx.ix, ctx.mod).some(p => p.value === it.place)) ctx.err(`“${it.place}” isn’t a place on ${ctx.storyName}’s map. Pick another.`);
    else {
      // The game shows statuses on cities and countries only: on an event place (and a map place copied as one) a status is
      // never put on, silently (found in the game, 4.0; the game's own data puts none on an event place).
      const kind = ctx.mod.items.find(i => i.type === 'mapplace' && i.key === it.place)?.kind
        ?? (ofStory(ctx.ix, 'MapTokenData', ctx.mod.pack).find(t => t.name === it.place) as any)?.kind;
      if (kind === 'Event') ctx.err('The game shows no statuses on an event place (only on cities and countries): a status put on it never appears. Pick a city or a country.');
    }
    if (!it.icon) ctx.err('Pick an icon for the badge.');
    if (!STATUS_COLORS.some(([v]) => v === it.color)) ctx.err(`“${it.color}” isn’t a colour the game knows. Pick one from the list.`);
    if (!it.text.trim() && !madeOfParts(it, 'text')) ctx.warn('It has no text, so pointing at it only shows the title.');
    if (it.show === 'rule') {
      if (!it.rule.trim()) ctx.err('It is shown while a rule holds, but has no rule. Add it under “When it is on the map”.');
      ctx.checkExpr('The “shown while” rule', it.rule, 'condition');
    }
    if (it.progress && !(Number(it.turns) >= 1)) ctx.err('The progress bar needs at least one turn to fill.');
    ctx.checkExpr('The “when the bar is full” change', it.onFull, 'instruction');
    ctx.checkExpr('The “when it appears” change', it.onAdd, 'instruction');
    ctx.checkExpr('The “when it goes away” change', it.onRemove, 'instruction');
  },

  compile(it, ctx) {
    const on = flagName(ctx.set, 'Status', keyBody(ctx.mod, it.key));
    const onAdd = [it.progress ? `ScheduleProgress("${it.key}", ${Math.max(1, Math.round(Number(it.turns) || 1))});` : '', it.onAdd.trim()].filter(Boolean).join('\n');
    ctx.add('TokenStatusEffectData', ctx.entity(it.key, {
      TagsProperties: { Tags: '' },
      TokenStatusEffectProperties: {
        Title: it.title, Subtitle: it.text, ImagePath: it.icon, EndingTurn: -1, StartingTurn: -1, CodexEntryTitle: '',
        ImageColorString: it.color, ProgressPercentage: it.progress ? 0 : -1, IsNotificationActive: false,
        OnAddStatusEffectInstruction: onAdd, OnProgressCompletedInstruction: it.progress ? it.onFull.trim() : '', OnRemoveStatusEffectInstruction: it.onRemove.trim(),
      },
    }, `${ctx.prefix}/Tokens/Token Status Effects/${ctx.mod.name}`));
    // Put on (and, for a rule, taken off) by a conditional instruction checked after every scene and at every step.
    const add = `AddTokenStatusImmediately("${it.place}", "${it.key}");\n${on} = true;`;
    const rows = it.show === 'rule' && it.rule.trim()
      ? [{ Condition: `${on} == false && (${it.rule.trim()})`, Instruction: add },
         { Condition: `${on} == true && !(${it.rule.trim()})`, Instruction: `RemoveTokenStatusImmediately("${it.place}", "${it.key}");\n${on} = false;` }]
      : [{ Condition: `${on} == false`, Instruction: add }];
    const name = `${it.key}_Show`;
    ctx.claim(name);
    ctx.add('ConditionalInstructionData', ctx.entity(name, {
      ConditionalInstructionProperties: {
        IsDone: false, Priority: 0, IsOneTime: false, CheckPerStep: true, CheckPerTurn: false, CheckOnStepNo: -1, CheckOnTurnNo: -1,
        CheckPerStoryFragment: it.show === 'rule', ConditionalInstructions: rows,
      },
    }, `${ctx.prefix}/Conditional Instructions/${ctx.mod.name}`));
  },
};
