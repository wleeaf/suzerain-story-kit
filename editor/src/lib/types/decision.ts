// A decision: a card on the map with a few options, each with its own rule and changes (the game's DecisionData).
import type { ContentType } from './schema.ts';

export const newOption = () => ({ text: '', cond: '', effects: '' });

export const decision: ContentType = {
  id: 'decision', label: 'decision', plural: 'Decisions', icon: 'D', formNo: '4D', formName: 'Decision record',
  help: 'A decision is a card on the map. The player reads it and picks one option; each option can have a rule and changes.',
  title: { label: 'Title of the decision', hint: 'Shown at the top of the decision.', placeholder: 'e.g. A Bridge for Havas', fresh: 'New decision' },
  keyWord: 'Decision',
  placeable: true,
  parts: [
    { title: 'What the player reads', fields: [
      { key: 'description', kind: 'longtext', rows: 4, label: 'Description', hint: 'The situation, in a few sentences. Shown above the options.', placeholder: 'What is going on, and what is asked of the player' },
      { key: 'hubTitle', kind: 'text', label: 'Title in the list of the turn', hint: 'Shown in the list of things to do this turn. Leave it empty to use the title.', placeholder: 'Same as the title' },
      { key: 'hubDescription', kind: 'text', label: 'One line in the list of the turn', hint: 'A short line under that title.', placeholder: 'e.g. The engineers want an answer.' },
    ] },
    { title: 'Options', fields: [
      { key: 'options', kind: 'list', label: 'Options', hint: 'The player picks one. An option with a rule only shows when its rule is true.', addLabel: '+ Add an option', itemLabel: 'Option', make: newOption, min: 1,
        fields: [
          { key: 'text', kind: 'text', label: 'Text of the option', hint: 'What the button says.', placeholder: 'e.g. Fund the bridge' },
          { key: 'cond', kind: 'rule', label: 'Only shown if', hint: 'Hidden while this rule is false.', empty: 'Always shown' },
          { key: 'effects', kind: 'changes', label: 'When chosen', hint: 'What changes when the player picks it.', empty: 'Nothing changes' },
        ] },
    ] },
    { title: 'When and where', fields: [
      { key: 'placement', kind: 'placement', label: 'When and where', hint: 'When the decision comes up, and where on the map.',
        openedBy: 'Or leave it unplaced and open it from a change elsewhere: “Offer decision”.' },
    ] },
    { title: 'Advanced', advanced: true, fields: [
      { key: 'onOpen', kind: 'changes', label: 'When it opens', hint: 'Runs when the player opens the decision, before any option is picked (a sound, the camera, a value set).', empty: 'Nothing' },
      { key: 'onEnd', kind: 'changes', label: 'After any option, also change', hint: 'Runs after the chosen option’s own changes.', empty: 'Nothing more' },
    ] },
  ],
  defaults: () => ({ description: '', hubTitle: '', hubDescription: '', options: [newOption(), newOption()], placement: null, token: '', condition: '', onOpen: '', onEnd: '' }),
  summary: it => `${it.options.length} option${it.options.length === 1 ? '' : 's'}${it.placement?.fragment ? '' : ' · not placed'}`,

  check(it, ctx) {
    if (!it.description.trim()) ctx.warn('It has no description, so the player doesn’t know what is being decided.');
    if (it.options.length === 0) ctx.err('It has no options. Add at least one.');
    it.options.forEach((o: any, i: number) => {
      const name = o.text.trim() ? `“${o.text.trim()}”` : `${i + 1}`;
      if (!o.text.trim()) ctx.err(`Option ${i + 1} has no text.`);
      ctx.checkExpr(`The rule on option ${name}`, o.cond, 'condition');
      ctx.checkExpr(`The change on option ${name}`, o.effects, 'instruction');
    });
    if (it.options.length && it.options.every((o: any) => o.cond.trim()))
      ctx.warn('Every option has a rule. When none of them is true, the player can’t finish the decision. Leave one option without a rule.');
    if (!it.token) ctx.warn('It has no place on the map, so players can’t open it. Choose one under “When and where”.');
    ctx.checkExpr('The “only available if” rule', it.condition, 'condition');
    ctx.checkExpr('The “when it opens” change', it.onOpen, 'instruction');
    ctx.checkExpr('The “after any option” change', it.onEnd, 'instruction');
    if (!it.placement?.fragment && !ctx.opened.has(it.key))
      ctx.warn('It isn’t placed in the story, and no change offers it, so it never comes up. Choose when it happens under “When and where”, or offer it from a change elsewhere.');
  },

  compile(it, ctx) {
    ctx.add('DecisionData', ctx.entity(it.key, {
      TagsProperties: { Tags: '' },
      DecisionProperties: {
        Title: it.title, Options: it.options.map((o: any) => ({ Text: o.text, Condition: o.cond.trim(), Instruction: o.effects.trim() })),
        HubTitle: it.hubTitle.trim() || it.title, Description: it.description, HubDescription: it.hubDescription,
      },
      AssignedTokenProperties: { AssignedToken: it.token },
      StoryFragmentProperties: { IsDone: false, StoryFragmentCondition: it.condition, OnStoryFragmentEndInstruction: it.onEnd, OnStoryFragmentBeginInstruction: String(it.onOpen ?? '').trim() },
    }, `${ctx.prefix}/Decisions/${ctx.mod.name}`));
    if (it.placement?.fragment) ctx.place(it.key, it.placement);
  },
};
