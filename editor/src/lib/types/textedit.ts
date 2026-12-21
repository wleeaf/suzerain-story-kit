// A game text edit: rewrites, or adds to, the title or text of one of the game's own news articles, reports,
// decisions, situations, policies, journal entries or codex entries; always, or only while a rule holds. Or hides one
// of them (all but decisions) while a rule holds: the game shows such a record while the memory item its
// "IsEnabledVariable" names is yes; while the rule holds, a repeating conditional instruction turns that item off and
// remembers it did, and turns it back on when the rule stops holding. The item's name comes from the game's record
// through the runtime's "$valueFrom", and the instruction reads it in Lua (Variable[Variable["…"]]).
//   Always: a "$patch" of the field (or "$appendText"), with "$expect" holding the fingerprint of the game's text, so
//   the runtime leaves the change out, and says so, if an update rewrote that text.
//   From the day the game shows it: the text is written once, the first time the record is shown (its own "shown"
//   item, read from the game's record with "$valueFrom", turns yes) and, if given, a rule holds that day; from then on
//   the record keeps the text as it read that day (a newspaper article keeps the day it ran). Versions and parts are
//   put together that day. A replaced text that comes out empty keeps the game's text.
//   While a rule holds: the game fills "{Set.Name}" placeholders in these texts from memory items when it shows them
//   (StringExtensions.ToVariableFormatted, as the game's own "{RiziaDLCText.…}" texts do). The field becomes a
//   placeholder for a text memory item, and a repeating conditional instruction sets that item to the new text while
//   the rule holds and back to the game's text when it doesn't. The game's text reaches the item through the runtime's
//   "$valueFrom", so the mod never holds a copy of it.
import { keyBody, modSet } from '../model.ts';
import { fpText, fpValue } from '../fingerprint.ts';
import { GAME_FILES, gameRecord, madeOfParts, type ContentType, type Ctx, type Option } from './schema.ts';
import { dxOf } from './schema.ts';
import { partsLua, textLua, type TextParts, type TextVariant } from '../textvariants.ts';

/** Texts that can change while a rule holds (the game fills in "{Set.Name}" placeholders in them when it shows them),
 *  and, all but decisions, be hidden or written the day they are shown. */
export const RULE_FILES = ['NewsData', 'ReportData', 'DecisionData', 'SituationData', 'PolicyData', 'JournalEntryData', 'CodexEntryData'];
/** Texts of the game's panels, map and top bar (The Neutral Lens's Send Correspondents desks, Prologue Choices pages,
 *  TV Ratings graph and Ratings labels among them): rewritten or added to for good ("Always"), as the game reads them
 *  straight from its records. */
export const PANEL_FILES = ['AssignmentPanelData', 'AssignmentEntryData', 'PagedDecisionPanelData', 'CarouselChoicePageData', 'CarouselChoiceOptionData',
  'MultipleChoicePageData', 'MultipleChoiceOptionData', 'GraphPanelData', 'HUDTextStatData', 'HUDStatData', 'HUDPortraitStatData',
  'HUDPeriodicStatModifierData', 'ConversationData', 'NarrationData', 'MapTokenData', 'TooltipData', 'TimelineElementData'];
/** Texts read from the story's records index (the dialogue index doesn't list them): a bill's. Changed for good only:
 *  whether the game fills in "{Set.Name}" placeholders in them is not known. */
export const RECORD_TEXT_FILES = ['BillData'];
export const TEXT_FILES = [...RULE_FILES, ...PANEL_FILES, ...RECORD_TEXT_FILES];
/** Whether a text can only be changed for good (no rule, no hiding, no versions): a panel's, the map's, the top bar's
 *  or a bill's. */
export const alwaysOnly = (target: string) => PANEL_FILES.includes(parts(target)[0]) || RECORD_TEXT_FILES.includes(parts(target)[0]);

/** The text fields the editor offers, in plain words. */
const FIELD_LABELS: Record<string, string> = {
  Title: 'Title', Description: 'Text', HubTitle: 'Title on the map', HubDescription: 'Text on the map', Subtitle: 'Subtitle',
  StatText: 'Label of the amount', YAxisTitle: 'Title of the side axis', PanelBarText: 'Label of the bar', PanelCounterText: 'Label of the counter',
  VeryBadText: 'Word for the lowest level', BadText: 'Word for a low level', NeutralText: 'Word for the middle level',
  GoodText: 'Word for a high level', VeryGoodText: 'Word for the highest level', Year: 'Year',
};
export function fieldLabel(path: string): string {
  const o = OPTION.exec(path);
  if (o) return `Option ${Number(o[2]) + 1}`;
  const f = path.split('.').at(-1) ?? path;
  return FIELD_LABELS[f] ?? f;
}
/** What an option of a decision says, by the option's place: "DecisionProperties.Options.2.Text". */
const OPTION = /^(\w+\.Options)\.(\d+)\.Text$/;
/** A text of a game record, by its field. */
export function fieldText(fields: Record<string, unknown> | undefined, path: string): unknown {
  const m = OPTION.exec(path);
  return m ? (fields?.[m[1]] as any[] | undefined)?.[Number(m[2])]?.Text : fields?.[path];
}
/** The fingerprints of a record's fields, and of what a decision's options say. */
export const fieldPrints = (fields: Record<string, unknown>): Record<string, string> => Object.fromEntries([...Object.keys(fields),
  ...textFields(fields).map(o => o.value).filter(p => OPTION.test(p))].map(p => [p, fpValue(fieldText(fields, p))]));
export function textFields(fields: Record<string, unknown> | undefined): Option[] {
  const options = fields?.['DecisionProperties.Options'];
  return [
    ...Object.entries(fields ?? {}).filter(([k, v]) => typeof v === 'string' && (k.split('.').at(-1) ?? '') in FIELD_LABELS)
      .map(([k]) => ({ value: k, label: fieldLabel(k) })),
    ...(Array.isArray(options) ? options : []).map((o: any, i) => ({ value: `DecisionProperties.Options.${i}.Text`, label: `Option ${i + 1}: ${o?.Text ?? ''}` })),
  ];
}
const sepFor = (path: string) => /Description$/.test(path) ? '\n\n' : ' ';
const parts = (ref: string) => { const i = ref.indexOf('/'); return i < 0 ? ['', ref] : [ref.slice(0, i), ref.slice(i + 1)]; };

/** The memory items of a text edit that holds while a rule does: what is shown, the new text, the game's text. */
function names(it: any, ctx: { set: string; mod: any }) {
  const b = keyBody(ctx.mod, it.key);
  return { shown: `${ctx.set}.Text_${b}`, mine: `${ctx.set}.TextNew_${b}`, game: `${ctx.set}.TextGame_${b}` };
}

/** Records that can be hidden, by file: the group holding their "IsEnabledVariable". */
export const HIDE_GROUP: Record<string, string> = { NewsData: 'NewsProperties', ReportData: 'ReportProperties', SituationData: 'SituationProperties',
  PolicyData: 'PolicyProperties', JournalEntryData: 'JournalEntryProperties', CodexEntryData: 'CodexEntryProperties' };
function hideNames(it: any, ctx: { set: string; mod: any }) {
  const b = keyBody(ctx.mod, it.key);
  return { from: `${ctx.set}.ShownBy_${b}`, hidden: `${ctx.set}.Hidden_${b}` };
}

const seenName = (it: any, ctx: { set: string; mod: any }) => `${ctx.set}.Seen_${keyBody(ctx.mod, it.key)}`;

/** The fingerprint the edit expects of the game's text: noted when the text was picked, else the game's now. */
export function expectOf(it: any, ctx: Pick<Ctx, 'dx'>): string {
  const now = fieldText(gameRecord(ctx.dx, it.target)?.fields, it.field);
  return it.expects?.[it.field] || (typeof now === 'string' ? fpText(now) : '');
}

export const textedit: ContentType = {
  id: 'textedit', label: 'game text edit', plural: 'Game text edits', icon: 'Ŧ', formNo: '5T', formName: 'Amendment to a published text',
  help: 'Rewrite or add to the title or text of the game’s own news, reports, decisions, bills, situations, policies, journal entries or codex entries; or the words of its panels, map and top bar: a conversation’s or narration event’s title on the map, a map place, a tooltip, The Neutral Lens’s Send Correspondents desks, its Prologue Choices pages and options, the TV Ratings graph and the Ratings words (Weak, Stable, Growing…). Your mod holds only your words: if a game update rewrites the text, the game skips your change and the load report says so.',
  title: { label: 'Name of this change', hint: 'For you and the load report only.', placeholder: 'e.g. The Herald mentions the bridge', fresh: 'Changes to a game text' },
  keyWord: 'Text',
  parts: [
    { title: 'The text', fields: [
      { key: 'target', kind: 'gamepick', files: TEXT_FILES, label: 'Text of the game', hint: 'Search by title or internal name.', placeholder: 'Pick a news article, report, bill, codex entry…' },
      { key: 'field', kind: 'pick', source: (_ix, mod, it) => textFields(gameRecord(dxOf(mod.pack), it?.target ?? '')?.fields), label: 'Part', hint: 'Which part of it to change.', placeholder: 'Title or text', show: it => it.mode !== 'hide' },
      { key: 'original', kind: 'original', path: it => it.field, label: 'As the game has it', hint: 'From your game. It is not copied into your mod.', show: it => it.mode !== 'hide' },
    ] },
    { title: 'Your change', fields: [
      { key: 'mode', kind: 'select', options: [['replace', 'Replace it with my text'], ['append', 'Add my text at the end'], ['hide', 'Hide it']], label: 'Change', hint: 'Adding keeps the game’s text and puts yours after it. Hiding keeps it out of the paper, the reports or the codex while your rule holds (a decision can’t be hidden this way).', show: it => !alwaysOnly(it.target) },
      { key: 'mode', kind: 'select', options: [['replace', 'Replace it with my text'], ['append', 'Add my text at the end']], label: 'Change', hint: 'Adding keeps the game’s text and puts yours after it.', show: it => alwaysOnly(it.target) },
      { key: 'text', kind: 'longtext', rows: 5, label: 'Your text', hint: 'A blank line starts a new paragraph.', placeholder: 'Write the new text', show: it => it.mode !== 'hide' },
      { key: 'when', kind: 'select', options: [['always', 'Always'], ['rule', 'Only while a rule holds'], ['shown', 'From the day the game shows it, as it read that day']], label: 'When', hint: 'With a rule, the game shows your text while the rule holds and its own text otherwise. A hidden text comes back when the rule stops holding. “From the day the game shows it”: your text is written once, the day the game first shows the record, and kept as it read then.', show: it => !alwaysOnly(it.target) },
      { key: 'when', kind: 'select', options: [['always', 'Always']], label: 'When', hint: 'The game reads this text straight from its records, so your text replaces it for good: it can’t change while a rule holds, and it can’t have versions.', show: it => alwaysOnly(it.target) },
      { key: 'rule', kind: 'rule', label: 'While', hint: 'Checked at the start of every step and after every conversation.', empty: 'Pick a rule', show: it => it.when === 'rule' && it.mode !== 'shown' },
      { key: 'rule', kind: 'rule', label: 'Only if, that day', hint: 'Checked once, the day the game first shows it. If it doesn’t hold then, the game’s text stays for good.', empty: 'Always', show: it => it.when === 'shown' && it.mode !== 'hide' },
    ] },
  ],
  defaults: () => ({ target: '', field: '', mode: 'replace', text: '', when: 'always', rule: '', expects: {} as Record<string, string> }),
  migrate: it => { if (!it.expects || typeof it.expects !== 'object' || Array.isArray(it.expects)) it.expects = {}; },
  // Written the day it is shown: the edit puts its versions or parts together itself, that day.
  ownsText: it => it.when === 'shown' && it.mode !== 'hide' && !alwaysOnly(it.target),
  summary: it => `${GAME_FILES[parts(it.target)[0]] ?? 'nothing picked'} · ${it.mode === 'hide' ? 'hidden' : `${it.mode === 'append' ? 'adds' : 'replaces'} ${fieldLabel(it.field || 'text').toLowerCase()}`}${it.when === 'rule' ? ' while a rule holds' : it.when === 'shown' ? ', from the day it is shown' : ''}`,
  memory: (it, mod) => {
    if (alwaysOnly(it.target)) return [];
    if (it.mode === 'hide') {
      const [file, name] = parts(it.target);
      if (!HIDE_GROUP[file] || !name) return [];
      const h = hideNames(it, { set: modSet(mod), mod });
      return [
        { name: h.from, type: 'String', value: '', description: `Made by the editor: the memory item that shows “${it.title}” in the game.`, from: { file, name, field: `${HIDE_GROUP[file]}.IsEnabledVariable` } },
        { name: h.hidden, type: 'Boolean', value: 'False', description: `Made by the editor: “${it.title}” is hidden now.` },
      ];
    }
    if (it.when === 'shown') {
      const [file, name] = parts(it.target);
      if (!HIDE_GROUP[file] || !name || !it.field) return [];
      const n = names(it, { set: modSet(mod), mod }), h = hideNames(it, { set: modSet(mod), mod });
      const game = { file, name, field: it.field, ...(it.expects?.[it.field] ? { expect: it.expects[it.field] as string } : {}) };
      return [
        { name: h.from, type: 'String', value: '', description: `Made by the editor: the memory item that shows “${it.title}” in the game.`, from: { file, name, field: `${HIDE_GROUP[file]}.IsEnabledVariable` } },
        { name: seenName(it, { set: modSet(mod), mod }), type: 'Boolean', value: 'False', description: `Made by the editor: the game has shown “${it.title}”, and its text was written then.` },
        { name: n.shown, type: 'String', value: '', description: `Made by the editor: the text shown for “${it.title}”, as it read the day the game first showed it.`, ...(it.mode === 'replace' ? { from: game } : {}) },
      ];
    }
    if (it.when !== 'rule' || !it.target || !it.field) return [];
    const n = names(it, { set: modSet(mod), mod });
    const [file, name] = parts(it.target);
    const game = { file, name, field: it.field, ...(it.expects?.[it.field] ? { expect: it.expects[it.field] as string } : {}) };
    const sep = it.mode === 'append' ? sepFor(it.field) : '';
    return [
      { name: n.shown, type: 'String', value: '', description: `Made by the editor: the text shown for “${it.title}”.`, ...(it.mode === 'replace' ? { from: game } : {}) },
      { name: n.mine, type: 'String', value: sep + it.text, description: `Made by the editor: your text for “${it.title}”.` },
      ...(it.mode === 'replace' ? [{ name: n.game, type: 'String' as const, value: '', description: `Made by the editor: the game’s text for “${it.title}”.`, from: game }] : []),
    ];
  },

  check(it, ctx) {
    if (!it.target) { ctx.err('Pick the text of the game to change.'); return; }
    const [file] = parts(it.target);
    if (!TEXT_FILES.includes(file)) ctx.err(`“${it.target}” isn’t a text this kind of change can edit.`);
    if (alwaysOnly(it.target)) {
      const what = `This text (${(GAME_FILES[file] ?? file).toLowerCase()})`;
      if (it.mode === 'hide') { ctx.err(`${what} can’t be hidden. Pick “Replace it with my text” or “Add my text at the end”.`); return; }
      if (it.when !== 'always') ctx.err(`${what} can only be changed for good: the game reads it straight from its records. Pick “Always” under “When”.`);
      if ((it.variants?.text ?? []).length || madeOfParts(it, 'text')) ctx.err(`${what} can’t have versions or be made of parts: the game shows it as written. Remove them, or write one text.`);
    }
    if (it.mode === 'hide') {
      if (!HIDE_GROUP[file]) ctx.err('A decision can’t be hidden this way. Hide its options with a game conversation edit, or change its text.');
      if (it.when === 'rule') {
        if (!it.rule.trim()) ctx.err('Pick the rule that decides when it is hidden.');
        ctx.checkExpr('The “while” rule', it.rule, 'condition');
      }
      if (ctx.dx && !gameRecord(ctx.dx, it.target)) ctx.err(`Your game has no “${it.target}” in ${ctx.storyName}.`);
      return;
    }
    if (!it.field) ctx.err('Pick which part to change: its title or its text.');
    if (it.when === 'shown') {
      if (!HIDE_GROUP[file]) ctx.err('A decision has no “shown” item of its own, so it can’t be written the day it is shown. Pick “Always” or “Only while a rule holds”.');
      ctx.checkExpr('The “only if, that day” rule', it.rule, 'condition');
    }
    if (!it.text.trim() && !madeOfParts(it, 'text') && !(it.variants?.text ?? []).length) ctx.warn('Your text is empty.');
    if (it.when === 'rule') {
      if (!it.rule.trim()) ctx.err('Pick the rule that decides when your text shows.');
      ctx.checkExpr('The “while” rule', it.rule, 'condition');
    }
    if (!ctx.dx) { ctx.warn(`Connect the dialogue index of ${ctx.storyName} (Set up, step 3) to check this change against your game.`); return; }
    const rec = gameRecord(ctx.dx, it.target);
    if (!rec) { ctx.err(`Your game has no “${it.target}” in ${ctx.storyName}.`); return; }
    const now = fieldText(rec.fields, it.field);
    if (it.field && typeof now !== 'string') { ctx.err(`It has no ${fieldLabel(it.field).toLowerCase()}.`); return; }
    if (it.field && it.expects?.[it.field] && fpText(now as string) !== it.expects[it.field])
      ctx.err('The game changed this text since you wrote your change, so the game will skip it. Read it again; if your change still fits, click “It still fits”.');
    if (it.when === 'rule' && it.mode === 'replace' && typeof now === 'string' && /\{[^{}]*\}/.test(now))
      ctx.warn('The game’s text has a placeholder in braces; while your rule doesn’t hold, the game shows it as it is, braces and all.');
  },

  compile(it, ctx) {
    if (it.mode === 'hide') {
      const [file] = parts(it.target);
      if (!it.target || !HIDE_GROUP[file]) return;
      const h = hideNames(it, ctx);
      const rule = it.when === 'rule' ? it.rule.trim() : 'true';
      const shown = `Variable[Variable["${h.from}"]]`;
      ctx.add('ConditionalInstructionData', ctx.entity(`${it.key}_Hide`, {
        ConditionalInstructionProperties: {
          IsDone: false, Priority: 0, IsOneTime: false, CheckPerStep: true, CheckPerTurn: false, CheckOnStepNo: -1, CheckOnTurnNo: -1,
          CheckPerStoryFragment: true, ConditionalInstructions: [
            // no ";": the game splits instructions there; Lua needs none
            { Condition: rule, Instruction: `if ${shown} == true then ${shown} = false Variable["${h.hidden}"] = true end` },
            { Condition: `!(${rule}) && ${h.hidden} == true`, Instruction: `${shown} = true Variable["${h.hidden}"] = false` },
          ],
        },
      }, `${ctx.prefix}/Conditional Instructions/${ctx.mod.name}`));
      return;
    }
    if (!it.target || !it.field) return;
    const [file, name] = parts(it.target);
    if (alwaysOnly(it.target) && (it.when !== 'always' || it.mode === 'hide')) return;
    const expect = expectOf(it, ctx);
    if (!expect) { ctx.err('The editor can’t tell which version of the game’s text you wrote this for. Connect the dialogue index and pick the text again.'); return; }
    const [group, field] = it.field.split('.');
    const patch: any = { NameInDatabase: name, $patch: true, $expect: { [it.field]: expect } };
    const put = (text: string) => { if (OPTION.test(it.field)) patch.$set = { [it.field]: text }; else patch[group] = { [field]: text }; };
    if (it.when === 'shown') {
      if (!HIDE_GROUP[file]) return;
      const n = names(it, ctx), h = hideNames(it, ctx), seen = seenName(it, ctx);
      if (it.mode === 'append') patch.$appendText = { [it.field]: `{${n.shown}}` };
      else put(`{${n.shown}}`);
      ctx.add(file, patch);
      // The text in Lua, put together that day: its parts, else its first version whose rule holds, else the text.
      const asm = it.assembly?.text as TextParts | undefined;
      const versions = ((it.variants?.text ?? []) as TextVariant[]).filter(v => String(v.rule ?? '').trim());
      let text = textLua(String(it.text ?? ''));
      if (asm?.parts?.length) text = partsLua(asm, ctx.luaRule, ctx.mod, ctx.luaRules);
      else if (versions.length) text = `(function() ${versions.map((v, i) => `${i ? 'elseif' : 'if'} ${ctx.luaRule(v.rule)} then return ${textLua(v.text)}`).join(' ')} end return ${text} end)()`;
      const sep = it.mode === 'append' ? `${sepFor(it.field) === ' ' ? '" "' : '"\\n\\n"'} .. ` : '';
      const rule = String(it.rule ?? '').trim();
      // no ";": the game splits instructions there; Lua needs none
      const write = `local s = ${text} if s ~= nil and s ~= "" then Variable["${n.shown}"] = ${sep}s end`;
      ctx.add('ConditionalInstructionData', ctx.entity(`${it.key}_Write`, {
        ConditionalInstructionProperties: {
          IsDone: false, Priority: 0, IsOneTime: false, CheckPerStep: true, CheckPerTurn: false, CheckOnStepNo: -1, CheckOnTurnNo: -1,
          CheckPerStoryFragment: true, ConditionalInstructions: [
            { Condition: `${seen} == false`, Instruction: `if Variable[Variable["${h.from}"]] == true then Variable["${seen}"] = true ${rule ? `if ${ctx.luaRule(rule)} then ${write} end` : write} end` },
          ],
        },
      }, `${ctx.prefix}/Conditional Instructions/${ctx.mod.name}`), true);
      return;
    }
    if (it.when !== 'rule') {
      if (it.mode === 'append') patch.$appendText = { [it.field]: sepFor(it.field) + it.text };
      else put(it.text);
      ctx.add(file, patch);
      return;
    }
    const n = names(it, ctx);
    if (it.mode === 'append') patch.$appendText = { [it.field]: `{${n.shown}}` };
    else put(`{${n.shown}}`);
    ctx.add(file, patch);
    const rule = it.rule.trim();
    // Your text with versions or made of parts reaches this as "{<its memory item>}": the game fills in values in one
    // pass, so the instruction copies that item's value (after the separator, when there is something to add).
    const slot = /^\{([A-Za-z_]\w*\.\w+)\}$/.exec(String(it.text ?? '').trim())?.[1];
    const sep = sepFor(it.field) === ' ' ? '" "' : '"\\n\\n"';
    const mine = !slot ? `${n.shown} = ${n.mine};`
      : it.mode === 'append' ? `local s = Variable["${slot}"] if s ~= nil and s ~= "" then Variable["${n.shown}"] = ${sep} .. s else Variable["${n.shown}"] = "" end`
      : `${n.shown} = ${slot};`;
    ctx.add('ConditionalInstructionData', ctx.entity(`${it.key}_Show`, {
      ConditionalInstructionProperties: {
        IsDone: false, Priority: 0, IsOneTime: false, CheckPerStep: true, CheckPerTurn: false, CheckOnStepNo: -1, CheckOnTurnNo: -1,
        CheckPerStoryFragment: true, ConditionalInstructions: [
          { Condition: rule, Instruction: mine },
          { Condition: `!(${rule})`, Instruction: it.mode === 'append' ? `${n.shown} = "";` : `${n.shown} = ${n.game};` },
        ],
      },
    }, `${ctx.prefix}/Conditional Instructions/${ctx.mod.name}`));
  },
};
