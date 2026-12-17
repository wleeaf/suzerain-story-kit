// A decree: a card on the decree panel the player can enact, with a cost, conditions and the councillors' reactions
// (the game's DecreeData, and one DecreeApprovalData per councillor, the way the game's own decrees have them).
// Counsel: while a rule holds, signing it shows a message and plays a conversation instead (Rizia's Grand Vizier asks
// to speak with the king first: DecreeCounselCondition, DecreeCounselConfirmationText, DecreeCounselConversation). The
// game then leaves the decree to the conversation, which enacts it ("Enact decree") or not; while it plays, the game's
// memory item RiziaDLC.DecreeCounsel_DecreeNameInDatabase holds the decree's internal name (the game's one counsel
// conversation serves seven decrees that way).
import { decreeFlag } from '../model.ts';
import { kindOptions } from '../luafns.ts';
import { APPROVALS, DECREE_CATEGORIES, allOf, councillors, sources, type ContentType, type Source } from './schema.ts';

/** The conversations counsel can play: the mod's and the story's. */
const counselConversations: Source = (ix, mod) => kindOptions('conversation', { ix, mod });
const counsels = (it: any) => !!String(it.counselIf ?? '').trim() || !!String(it.counselConversation ?? '').trim();

/** The game lists a decree once the turn is past HiddenUntilTurnNo, or is that turn and its step is past
 *  HiddenUntilStepNo; either one at 0 or below lists it always (DecreeData.IsEnabledInFlow). So "hidden until turn T,
 *  step S" (listed from step S of turn T) is (T, S - 1), and "until turn T" (from its first step) is (T - 1, 999):
 *  every step of the turn before is still too early. */
export function hiddenUntil(fromTurn: number | null | undefined, fromStep: number | null | undefined) {
  const never = { HiddenUntilTurnNo: -1, HiddenUntilStepNo: -1 };
  if (fromTurn == null) return never;
  const t = Number(fromTurn), s = fromStep != null ? Number(fromStep) : 1;
  if (s > 1) return { HiddenUntilTurnNo: t, HiddenUntilStepNo: s - 1 };
  return t > 1 ? { HiddenUntilTurnNo: t - 1, HiddenUntilStepNo: 999 } : never;
}

export const newBlock = () => ({ rule: '', message: '' });
export interface Reaction { councillor: string; approval: number; rule: string; otherwise: number }

export const decree: ContentType = {
  id: 'decree', label: 'decree', plural: 'Decrees', icon: '§', formNo: '4R', formName: 'Decree record',
  help: 'A decree waits on the decree panel until the player enacts it. Its cost text is only shown; the real cost and effect go under “When enacted”.',
  title: { label: 'Name of the decree', hint: 'Shown on the decree card.', placeholder: 'e.g. Build the Havas Bridge', fresh: 'New decree' },
  keyWord: 'Decree',
  parts: [
    { title: 'The decree', fields: [
      { key: 'description', kind: 'longtext', rows: 4, label: 'Description', hint: 'What the decree does, as the card tells it.', placeholder: 'A decree is issued to…' },
      { key: 'category', kind: 'select', options: DECREE_CATEGORIES, label: 'Category', hint: 'The tab of the decree panel it is listed under.' },
      { key: 'panel', kind: 'pick', source: sources.decreePanels, label: 'Decree panel', hint: 'The panel it appears on. Leave it empty to use the story’s only panel.', placeholder: 'The story’s decree panel' },
      { key: 'cost', kind: 'longtext', rows: 3, label: 'Cost, as shown', hint: 'Only shown on the card, one cost per line. Put the real cost under “When enacted”.', placeholder: '-2 Budget\n-1 Authority' },
    ] },
    { title: 'When it can be enacted', fields: [
      { key: 'unlock', kind: 'select', options: [['start', 'From the start'], ['change', 'Once a change elsewhere makes it available']], label: 'Available', hint: 'With the second choice, use “Make decree available” in a change of a conversation, decision or decree.' },
      { key: 'availableIf', kind: 'rule', label: 'Only available if', hint: 'Not listed while this rule is false.', empty: 'Always' },
      { key: 'fromTurn', kind: 'number', blank: true, min: 1, label: 'Hidden until turn', hint: 'Empty: listed from the first turn.', placeholder: 'Any' },
      { key: 'fromStep', kind: 'number', blank: true, min: 1, label: 'Hidden until step', hint: 'Of that turn. Empty: from its first step.', placeholder: 'Any', show: it => it.fromTurn != null },
      { key: 'blocked', kind: 'list', label: 'Blocked if', hint: 'Listed but can’t be enacted while a rule is true; the message says why.', addLabel: '+ Add a reason it can be blocked', itemLabel: 'Block', make: newBlock,
        fields: [
          { key: 'rule', kind: 'rule', label: 'Blocked while', hint: 'Usually: not enough of something.', empty: 'Never' },
          { key: 'message', kind: 'text', label: 'Message', hint: 'Shown on the card while it is blocked.', placeholder: 'e.g. Not enough budget for this' },
        ] },
    ] },
    { title: 'When enacted', fields: [
      { key: 'onEnact', kind: 'changes', label: 'When enacted', hint: 'The real cost and effect: what changes when the player enacts it.', empty: 'Nothing changes' },
    ] },
    { title: 'Councillors’ reactions', fields: [
      { key: 'reactions', kind: 'reactions', label: 'How each councillor reacts', hint: 'Shown on the card before the player enacts it. A rule makes the reaction depend on the story.' },
    ] },
    { title: 'Counsel before it is enacted', advanced: true, fields: [
      { key: 'counselIf', kind: 'rule', label: 'Asks for counsel while', hint: 'While this holds, enacting the decree first shows the message below and plays the conversation, as Rizia’s Grand Vizier asks to speak with the king before some decrees.', empty: 'Never' },
      { key: 'counselText', kind: 'text', label: 'Message', hint: 'Shown when the player enacts it, before the conversation.', placeholder: 'e.g. The Grand Vizier wants to speak with you before you sign this decree.' },
      { key: 'counselConversation', kind: 'pick', source: counselConversations, label: 'Conversation', hint: 'One of yours or one of the game’s. It plays instead of the decree being enacted: the conversation enacts it (“Enact decree”) if the player goes ahead, or not.', placeholder: 'Pick a conversation' },
    ] },
  ],
  defaults: () => ({ description: '', category: 'Economy', panel: '', cost: '', unlock: 'start', availableIf: '', fromTurn: null, fromStep: null, blocked: [], onEnact: '', reactions: [] as Reaction[], counselIf: '', counselText: '', counselConversation: '' }),
  migrate: it => { for (const k of ['counselIf', 'counselText', 'counselConversation']) if (typeof it[k] !== 'string') it[k] = ''; },
  /** The counsel conversation is opened by the decree (it needs no place in the story). */
  opens: it => counsels(it) && String(it.counselConversation ?? '').trim() ? [String(it.counselConversation).trim()] : [],
  memory: (it, mod) => it.unlock === 'change'
    ? [{ name: decreeFlag(mod, it.key), type: 'Boolean', value: 'False', description: `Made by the editor: the decree “${it.title}” is available.` }] : [],
  summary: it => `${it.category}${it.unlock === 'change' ? ' · made available by a change' : ''}${counsels(it) ? ' · counsel first' : ''}`,

  check(it, ctx) {
    const panels = sources.decreePanels(ctx.ix, ctx.mod);
    if (panels.length === 0) ctx.err(`${ctx.storyName} has no decree panel, so decrees can’t be shown in it.`);
    else if (it.panel && !panels.some(p => p.value === it.panel)) ctx.err(`The decree panel “${it.panel}” isn’t one of ${ctx.storyName}’s. Pick another.`);
    else if (!it.panel && panels.length > 1) ctx.err('Pick the decree panel it appears on.');
    if (!DECREE_CATEGORIES.some(([v]) => v === it.category)) ctx.err(`“${it.category}” isn’t a decree category the game knows. Pick one from the list.`);
    if (!it.description.trim()) ctx.warn('It has no description.');
    if (!it.onEnact.trim()) ctx.warn('Enacting it changes nothing. Add its cost and effect under “When enacted”.');
    ctx.checkExpr('The “only available if” rule', it.availableIf, 'condition');
    ctx.checkExpr('The “when enacted” change', it.onEnact, 'instruction');
    it.blocked.forEach((b: any, i: number) => {
      if (!b.rule.trim()) ctx.err(`Block ${i + 1} has no rule. Remove it, or say when the decree is blocked.`);
      if (!b.message.trim()) ctx.warn(`Block ${i + 1} has no message, so the player won’t know why the decree is blocked.`);
      ctx.checkExpr(`The rule of block ${i + 1}`, b.rule, 'condition');
    });
    if (it.fromStep != null && it.fromTurn == null) ctx.warn('It has a step but no turn to stay hidden until; the step is ignored.');
    const turns = ctx.ix.gameflow.find(g => g.StoryPack === ctx.pack)?.Turns;
    if (it.fromTurn != null && turns && it.fromTurn > turns.length) ctx.warn(`It stays hidden until turn ${it.fromTurn}, but ${ctx.storyName} has ${turns.length} turns, so it never shows.`);
    if (it.unlock !== 'change' && ctx.opened.has(it.key)) ctx.warn('A change makes it available, but it is available from the start. Set “Available” to “Once a change elsewhere makes it available”.');
    if (it.unlock === 'change' && !ctx.opened.has(it.key)) ctx.warn('It waits for a change to make it available, but no change in your mod does. Use “Make decree available” in a change.');
    if (counsels(it)) {
      const conv = String(it.counselConversation ?? '').trim();
      if (!conv) ctx.err('It asks for counsel, but names no conversation. Pick one under “Counsel before it is enacted”, or clear the rule.');
      else if (!counselConversations(ctx.ix, ctx.mod).some(o => o.value === conv)) ctx.err(`The counsel conversation “${conv}” is neither one of your conversations nor one of ${ctx.storyName}’s.`);
      if (!String(it.counselIf ?? '').trim()) ctx.warn('It names a counsel conversation but no rule, so counsel is never asked for. Add the rule (“true”: always).');
      if (!String(it.counselText ?? '').trim()) ctx.warn('Counsel has no message, so the player gets an empty box before the conversation.');
      const own = ctx.mod.conversations.find(c => c.key === conv);
      if (own && !JSON.stringify(own).includes(`EnactDecree(\\"${it.key}\\")`))
        ctx.warn(`Your conversation “${own.title || own.key}” never enacts the decree (“Enact decree” ${it.title}), so signing it while counsel is asked for never enacts it. Add that change where the player goes ahead.`);
      ctx.checkExpr('The “asks for counsel while” rule', it.counselIf, 'condition');
    }
    const known = councillors(ctx.ix, ctx.pack);
    for (const r of it.reactions as Reaction[]) {
      const who = known.find(c => c.name === r.councillor);
      if (!who) { ctx.warn(`A reaction is for “${r.councillor}”, who isn’t a councillor in ${ctx.storyName}. It is left out.`); continue; }
      ctx.checkExpr(`The rule on ${who.character}’s reaction`, r.rule, 'condition');
    }
  },

  compile(it, ctx) {
    const panels = sources.decreePanels(ctx.ix, ctx.mod);
    const panel = it.panel || (panels.length === 1 ? panels[0].value : '');
    const panelPath = (ctx.ix.entities.ReusableDecreesPanelData ?? []).concat(ctx.ix.entities.OneTimeDecreesPanelData ?? []).find(p => p.name === panel)?.path ?? `${ctx.prefix}/Decrees`;
    // One approval record per councillor of the story, as the game's own decrees have (neutral when not set).
    const names: string[] = [];
    for (const c of councillors(ctx.ix, ctx.pack)) {
      const r = (it.reactions as Reaction[]).find(x => x.councillor === c.name);
      const approval = r ? Number(r.approval) || 0 : 0;
      const conds = r?.rule.trim()
        ? [{ Approval: approval, Condition: r.rule.trim() }, { Approval: Number(r.otherwise) || 0, Condition: `!(${r.rule.trim()})` }]
        : [{ Approval: approval, Condition: '' }];
      const name = `${c.name}_${it.key}`;
      names.push(name);
      ctx.add('DecreeApprovalData', ctx.entity(name, {
        DecreeApprovalProperties: { DecreeApprovalCharacter: c.name, DecreeApprovalConditions: conds },
      }, `${c.path || `${ctx.prefix}/Decree Approvals`}/${ctx.mod.name}`));
    }
    const unlock = it.unlock === 'change' ? `${decreeFlag(ctx.mod, it.key)} == true` : '';
    ctx.add('DecreeData', ctx.entity(it.key, {
      DecreeProperties: {
        Title: it.title, CostText: it.cost, IsEnabled: allOf(unlock, it.availableIf), IsEnacted: false, Description: it.description,
        OnDecreeEnact: it.onEnact.trim(), DecreeApprovals: names,
        ...hiddenUntil(it.fromTurn, it.fromStep),
        AssignedDecreePanel: panel, DecreeCategoryString: it.category,
        ErrorValidationDatas: it.blocked.filter((b: any) => b.rule.trim()).map((b: any) => ({ ErrorMessage: b.message, ErrorCondition: b.rule.trim() })),
        IsNotificationActive: false, DecreeCounselCondition: String(it.counselIf ?? '').trim(), DecreeCounselConversation: String(it.counselConversation ?? '').trim(),
        DecreeCounselConfirmationText: String(it.counselText ?? '').trim(),
      },
    }, `${panelPath}/${ctx.mod.name}`));
  },
};

export { APPROVALS };
