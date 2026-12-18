// node --experimental-strip-types tests/wizards-flow.test.ts — the wizards that change the game's conversations, menus
// and panels (lib/wizards/gameconv.ts, menuoption.ts): what each makes compiles to the same mod as the conversation
// edit, decision edit and choice panel edit forms make by hand, in each story; what the wizard offers for a line; and a
// whole run is one undo step.
import type { Item, Mod } from '../src/lib/model.ts';
import { rxFiles } from '../src/lib/records.ts';
import { dxFiles, dxNodes, type DxFile } from '../src/lib/dialogue.ts';
import { newEdit, kindOfNode, type ConvEdit } from '../src/lib/types/convedit.ts';
import { newAddedOption } from '../src/lib/types/decisionedit.ts';
import { newPanelAdded } from '../src/lib/types/choicepaneledit.ts';
import { typeById } from '../src/lib/types/index.ts';
import { actionsOf, makeGameConv, newGameConvAnswers, menuFollows } from '../src/lib/wizards/gameconv.ts';
import { makeMenuOption, newMenuOptionAnswers, pagesOf } from '../src/lib/wizards/menuoption.ts';
import { ix, dxRizia, dxSord, dxTnl, rxSord, rxTnl, SORD, RIZIA, TNL } from './wizard-fixture.ts';
import { ok, done, same, byHand, said, project, oneStep, sameIds } from './wizard-helpers.ts';

dxFiles[SORD] = dxSord; dxFiles[TNL] = dxTnl;
rxFiles[SORD] = rxSord; rxFiles[TNL] = rxTnl;

/** The story's conversation with a menu, its first line, one of the menu's answers, a character who speaks in it. */
const STORIES: [string, DxFile, string, string, string, string][] = [
  [RIZIA, dxRizia, 'Turn01_A_TorasPoliticalOverview', '0xL2', '0xO1', 'Hugo Toras'],
  [SORD, dxSord, 'Turn01_A_CabinetMeeting', '0xD0SL1', '0xD0SO1', 'Petr Vectern'],
  [TNL, dxTnl, 'Turn01_Work_Studio', '0xD0TL1', '0xD0TO1', 'Rika Marin'],
];
const node = (dx: DxFile, id: string) => dxNodes(dx, dx.conversations[0].root).get(id)!;
/** The edit's own ids are the editor's (random, compiled into its new parts' ids): the hand-made one takes the wizard's. */
function sameEditIds(w: Item, h: Item) {
  (w.edits as ConvEdit[]).forEach((e, i) => {
    const x = (h.edits as ConvEdit[])[i]; if (!x) return;
    x.id = e.id; x.option.id = e.option.id; sameIds(e.body, x.body); sameIds(e.option.body, x.option.body);
  });
}
/** The conversation edit as the form makes it: "+ New game conversation edit", the conversation picked (which names it),
 *  a line clicked and its action, then the edit filled in. */
function convEditByHand(m: Mod, dx: DxFile, conv: string, fill: Partial<ConvEdit> & { op: ConvEdit['op']; anchor: string }) {
  const n = node(dx, fill.anchor);
  const e = newEdit(fill.op, n.id, n.f, kindOfNode(n));
  if (e.body[0]?.t === 'line') e.body[0].speaker = '';
  Object.assign(e, fill);
  return byHand(m, 'convedit', `Changes to ${dx.conversations[0].title}`, { conversation: conv, edits: [e], only: '' });
}
function check(pack: string, w: Mod, h: Mod, what: string) {
  if (w.items[0] && h.items[0] && w.items[0].type === 'convedit') sameEditIds(w.items[0], h.items[0]);
  same(w, h, `${what} (${pack})`);
}

// ---- What the wizard offers for a line ----
{
  ok(menuFollows(dxRizia, 'Turn01_A_TorasPoliticalOverview', '0xL2') && !menuFollows(dxRizia, 'Turn01_A_TorasPoliticalOverview', '0xL1'), 'a menu follows the question, not the line before it');
  ok(actionsOf(dxRizia, 'Turn01_A_TorasPoliticalOverview', '0xL2').join() === 'text,after,menuoption,only,hide', 'a line before a menu: an answer can be added to the menu');
  ok(actionsOf(dxRizia, 'Turn01_A_TorasPoliticalOverview', '0xO1').join() === 'text,after,option,only,hide', 'an answer: another answer beside it');
  ok(actionsOf(dxRizia, 'Turn01_A_TorasPoliticalOverview', '0xL1').join() === 'text,after,only,hide', 'a line with no menu after it');
  ok(actionsOf(null, 'Turn01_A_TorasPoliticalOverview', '0xL1').length === 0, 'no dialogue index: nothing to offer');
}

// ---- Change a game conversation, every action, in each story ----
for (const [pack, dx, conv, line, answer, who] of STORIES) {
  const player = ix.entities.CharacterData.find(c => c.player && c.packs?.includes(pack) && !/italic/i.test(c.name))!.name;
  const cases: [string, Partial<ReturnType<typeof newGameConvAnswers>>, Partial<ConvEdit> & { op: ConvEdit['op']; anchor: string }][] = [
    ['replace a line’s words', { anchor: line, action: 'text', text: 'We need an answer by noon.' }, { op: 'text', anchor: line, text: 'We need an answer by noon.' }],
    ['replace an answer’s words and button', { anchor: answer, action: 'text', text: 'Yes, of course.', menu: 'Of course.' }, { op: 'text', anchor: answer, text: 'Yes, of course.', menu: 'Of course.' }],
    ['add lines after a line', { anchor: line, action: 'after', lines: [{ speaker: who, text: 'And quickly.' }, { speaker: player, text: 'I know.' }] },
      { op: 'after', anchor: line, body: [said(who, 'And quickly.'), said(player, 'I know.')] }],
    ['add an answer to the menu after a line', { anchor: line, action: 'menuoption', answer: { menu: 'Ask me tomorrow.', reply: 'Tomorrow, then.', replySpeaker: who, effects: '', cond: '' } },
      { op: 'menuoption', anchor: line }],
    ['add an answer beside an answer', { anchor: answer, action: 'option', answer: { menu: 'Perhaps.', reply: '', replySpeaker: who, effects: '', cond: '' } }, { op: 'option', anchor: answer }],
    ['show a line only sometimes', { anchor: line, action: 'only', rule: 'WizardTest.Met == true' }, { op: 'only', anchor: line, rule: 'WizardTest.Met == true' }],
    ['hide an answer', { anchor: answer, action: 'hide', rule: '' }, { op: 'hide', anchor: answer, rule: '' }],
  ];
  for (const [what, ans, fill] of cases) {
    const w = project(pack); w.variables.push({ name: 'WizardTest.Met', type: 'Boolean', value: 'False', description: '' });
    makeGameConv(w, dx, { ...newGameConvAnswers(), conversation: conv, ...ans });
    const h = project(pack); h.variables.push({ name: 'WizardTest.Met', type: 'Boolean', value: 'False', description: '' });
    const hi = convEditByHand(h, dx, conv, fill);
    if (fill.op === 'menuoption' || fill.op === 'option') {
      const e = (hi.edits as ConvEdit[])[0], a = ans.answer!;
      e.option.menu = a.menu;
      if (a.reply) e.option.body = [said(a.replySpeaker, a.reply)];
    }
    check(pack, w, h, `change a game conversation: ${what}`);
  }
}

// ---- Add an option to a game menu or panel ----
for (const [pack, dx, conv, line, answer, who] of STORIES) {
  // a conversation's menu: the new answer joins the menu of the answer picked
  {
    const w = project(pack);
    makeMenuOption(w, ix, dx, { ...newMenuOptionAnswers(), target: 'conversation', conversation: conv, anchor: answer, text: 'Ask the cabinet.', reply: 'As you wish.', replySpeaker: who,
      changes: [{ v: 'WizardTest.Asked', op: 'set', val: 'true' }], cond: '' });
    w.variables.push({ name: 'WizardTest.Asked', type: 'Boolean', value: 'False', description: '' });
    const h = project(pack);
    const hi = convEditByHand(h, dx, conv, { op: 'option', anchor: answer });
    const e = (hi.edits as ConvEdit[])[0];
    e.option.menu = 'Ask the cabinet.'; e.option.effects = 'WizardTest.Asked = true;'; e.option.body = [said(who, 'As you wish.')];
    h.variables.push({ name: 'WizardTest.Asked', type: 'Boolean', value: 'False', description: '' });
    check(pack, w, h, 'a new answer in a conversation’s menu');
  }
  // or the line before the menu: the new answer joins the menu after it
  {
    const w = project(pack);
    makeMenuOption(w, ix, dx, { ...newMenuOptionAnswers(), target: 'conversation', conversation: conv, anchor: line, text: 'Say nothing.' });
    const h = project(pack);
    const hi = convEditByHand(h, dx, conv, { op: 'menuoption', anchor: line });
    (hi.edits as ConvEdit[])[0].option.menu = 'Say nothing.';
    check(pack, w, h, 'a new answer in the menu after a line');
  }
  // a decision of the game: the decision edit form, the decision picked, one new option
  {
    const decision = rxFiles[pack].files.find(f => f.file === 'DecisionData')!.records[0].NameInDatabase as string;
    const stat = pack === RIZIA ? 'RiziaDLC.Resources_Budget' : pack === SORD ? 'BaseGame.Economy' : 'MediaStory.TV_Budget';
    const w = project(pack);
    makeMenuOption(w, ix, dx, { ...newMenuOptionAnswers(), target: 'decision', decision, text: 'Put it to a vote', cond: '', changes: [{ v: stat, op: 'add', val: '2' }, { v: stat, op: 'sub', val: '' }] });
    const h = project(pack);
    const title = (rxFiles[pack].files.find(f => f.file === 'DecisionData')!.records[0] as any).DecisionProperties.Title;
    const hi = byHand(h, 'decisionedit', `A new option for ${title}`, {});
    hi.record = decision; typeById('decisionedit')!.picked!(hi, 'record', pack);
    hi.added.push({ ...newAddedOption(), text: 'Put it to a vote', effects: `${stat} += 2;` });
    check(pack, w, h, 'a new option on a game decision');
    ok((w.items[0].added as any[])[0].effects === `${stat} += 2;`, `${pack}: the option’s changes (an empty row left out)`);
  }
  // a page of a choice panel: the choice panel edit form, the panel and its page picked, one new option
  {
    const panel = rxFiles[pack].files.find(f => f.file === 'PagedDecisionPanelData')!.records[0] as any;
    const page = pagesOf(ix, project(pack), panel.NameInDatabase)[0]?.value ?? '';
    ok(!!page, `${pack}: the panel’s pages are listed`);
    const carousel = pack === TNL;
    const w = project(pack);
    makeMenuOption(w, ix, dx, { ...newMenuOptionAnswers(), target: 'panel', panel: panel.NameInDatabase, page, text: 'A third way', description: 'Neither of the two.', bar: 2, counter: -1,
      changes: [{ v: 'WizardTest.Third', op: 'set', val: 'true' }] });
    w.variables.push({ name: 'WizardTest.Third', type: 'Boolean', value: 'False', description: '' });
    const h = project(pack);
    const hi = byHand(h, 'choicepaneledit', `A new option for ${panel.PagedDecisionPanelProperties.Title}`, {});
    const ty = typeById('choicepaneledit')!;
    hi.panel = panel.NameInDatabase; ty.picked!(hi, 'panel', pack);
    hi.page = page; ty.picked!(hi, 'page', pack);
    hi.added.push({ ...newPanelAdded(), title: 'A third way', description: carousel ? 'Neither of the two.' : '', effects: 'WizardTest.Third = true;', bar: 2, counter: -1 });
    h.variables.push({ name: 'WizardTest.Third', type: 'Boolean', value: 'False', description: '' });
    check(pack, w, h, 'a new option on a choice panel’s page');
    ok(carousel ? w.items[0].added[0].description === 'Neither of the two.' : w.items[0].added[0].description === '', `${pack}: a description only on a carousel page`);
  }
}

// ---- One undo step each ----
// A second change to the same conversation joins the mod's edit of it (E2), as "+ Add an edit" in its form does.
{
  const [pack, dx, conv, line, answer, who] = STORIES[0];
  const w = project(pack);
  makeGameConv(w, dx, { ...newGameConvAnswers(), conversation: conv, anchor: line, action: 'text', text: 'We need an answer by noon.' });
  const again = makeGameConv(w, dx, { ...newGameConvAnswers(), conversation: conv, anchor: answer, action: 'hide', rule: '' });
  const h = project(pack);
  const hi = convEditByHand(h, dx, conv, { op: 'text', anchor: line, text: 'We need an answer by noon.' });
  const n = node(dx, answer); const e2 = newEdit('hide', n.id, n.f, kindOfNode(n)); e2.rule = '';
  hi.edits.push(e2);
  ok(w.items.length === 1 && again === w.items[0] && (again.edits as ConvEdit[]).length === 2, 'the second change is the edit’s E2, not a second edit of the conversation');
  sameEditIds(w.items[0], h.items[0]);
  same(w, h, 'two changes to one conversation, in one edit');
  void who;
}
oneStep('change a game conversation', project(RIZIA), m => makeGameConv(m, dxRizia, { ...newGameConvAnswers(), conversation: 'Turn01_A_TorasPoliticalOverview', anchor: '0xL1', action: 'after', lines: [{ speaker: 'Hugo Toras', text: 'Hm.' }] }));
oneStep('a new option on a panel', project(RIZIA), m => makeMenuOption(m, ix, dxRizia, { ...newMenuOptionAnswers(), target: 'panel', panel: 'Panel_Executions', page: 'Page_Executions', text: 'Only the leaders' }));

done('wizards-flow');
