// A bill (the game's BillData): a law sent to the player, who signs it or vetoes it. Like a decision it is a story
// fragment on a place on the map, placed in the turn schedule or sent by a change ("Send bill", EnableBill).
import type { ContentType } from './schema.ts';

export const bill: ContentType = {
  id: 'bill', label: 'bill', plural: 'Bills', icon: 'B', formNo: '4L', formName: 'Bill for signature',
  help: 'A bill is a law that reaches the player’s desk. The player reads it and either signs it or vetoes it, and each answer can change things. It waits on a place on the map, like a decision.',
  title: { label: 'Title of the bill', hint: 'Shown at the top of the bill.', placeholder: 'e.g. The Havas Bridge Act', fresh: 'New bill' },
  keyWord: 'Bill',
  placeable: true,
  parts: [
    { title: 'What the player reads', fields: [
      { key: 'description', kind: 'longtext', rows: 5, label: 'Text of the bill', hint: 'What the law says and who wants it. A blank line starts a new paragraph.', placeholder: 'e.g. The Assembly asks the Crown to fund a bridge over the Havas river.' },
      { key: 'hubTitle', kind: 'text', label: 'Title in the list of the turn', hint: 'Shown in the list of things to do this turn. Leave it empty to use the title.', placeholder: 'Same as the title' },
      { key: 'hubDescription', kind: 'text', label: 'One line in the list of the turn', hint: 'A short line under that title.', placeholder: 'e.g. The Assembly awaits your signature.' },
    ] },
    { title: 'Sign or veto', fields: [
      { key: 'onSign', kind: 'changes', label: 'When signed', hint: 'What changes when the player signs the bill.', empty: 'Nothing changes' },
      { key: 'onVeto', kind: 'changes', label: 'When vetoed', hint: 'What changes when the player vetoes it.', empty: 'Nothing changes' },
      { key: 'noVeto', kind: 'rule', label: 'No veto while', hint: 'While this rule is true the veto button is locked, so the player must sign.', empty: 'The player may always veto' },
    ] },
    { title: 'When and where', fields: [
      { key: 'placement', kind: 'placement', label: 'When and where', hint: 'When the bill reaches the player, and where on the map.', word: 'bill',
        openedBy: 'Or leave it unplaced and send it from a change elsewhere: “Send bill”.' },
    ] },
    { title: 'Advanced', advanced: true, fields: [
      { key: 'onEnd', kind: 'changes', label: 'After signing or vetoing, also change', hint: 'Runs after the answer’s own changes.', empty: 'Nothing more' },
    ] },
  ],
  defaults: () => ({ description: '', hubTitle: '', hubDescription: '', onSign: '', onVeto: '', noVeto: '', placement: null, token: '', condition: '', onEnd: '' }),
  summary: it => `${it.noVeto ? 'veto locked by a rule' : 'sign or veto'}${it.placement?.fragment ? '' : ' · not placed'}`,

  check(it, ctx) {
    if (!it.description.trim()) ctx.warn('The bill has no text, so the player doesn’t know what they sign.');
    if (!it.onSign.trim() && !it.onVeto.trim()) ctx.warn('Signing and vetoing change nothing. Add a change to at least one of them.');
    ctx.checkExpr('The “when signed” change', it.onSign, 'instruction');
    ctx.checkExpr('The “when vetoed” change', it.onVeto, 'instruction');
    ctx.checkExpr('The “no veto while” rule', it.noVeto, 'condition');
    ctx.checkExpr('The “only available if” rule', it.condition, 'condition');
    ctx.checkExpr('The “after signing or vetoing” change', it.onEnd, 'instruction');
    if (!it.token) ctx.warn('It has no place on the map, so players can’t open it. Choose one under “When and where”.');
    if (!it.placement?.fragment && !ctx.opened.has(it.key))
      ctx.warn('It isn’t placed in the story, and no change sends it, so it never comes up. Choose when it happens under “When and where”, or send it from a change elsewhere.');
  },

  compile(it, ctx) {
    ctx.add('BillData', ctx.entity(it.key, {
      BillProperties: {
        Title: it.title, HubTitle: it.hubTitle.trim() || it.title, Description: it.description,
        SignVariables: it.onSign.trim(), VetoVariables: it.onVeto.trim(), HubDescription: it.hubDescription,
        // Every bill of the game has a rule here; "false" keeps the veto open.
        IsVetoDisabledCondition: it.noVeto.trim() || 'false',
      },
      TagsProperties: { Tags: '' },
      AssignedTokenProperties: { AssignedToken: it.token },
      StoryFragmentProperties: { IsDone: false, StoryFragmentCondition: it.condition, OnStoryFragmentEndInstruction: it.onEnd, OnStoryFragmentBeginInstruction: '' },
    }, `${ctx.prefix}/Bills/${ctx.mod.name}`));
    if (it.placement?.fragment) ctx.place(it.key, it.placement);
  },
};
