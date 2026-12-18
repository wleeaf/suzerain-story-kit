// node --experimental-strip-types tests/wizards.test.ts — the wizards (layer 3, lib/wizards): what each one makes from
// its answers compiles to the same mod as filling in the forms by hand (the same types, fields and pickers), in each
// story it applies to; a story that lacks what a wizard needs says so; and a whole wizard run is one undo step.
import { newConversation, uid, type Mod } from '../src/lib/model.ts';
import { momentOf, statsOf, turnsOf, fromTurnRule, memoryName } from '../src/lib/wizards/common.ts';
import { WIZARDS } from '../src/lib/wizards/index.ts';
import { makeConversation, makeCharacter, newConversationAnswers, newCharacterAnswers, THEM } from '../src/lib/wizards/conversation.ts';
import { ix, SORD, RIZIA, TNL } from './wizard-fixture.ts';
import { ok, done, same, byHand, convByHand, said, project, oneStep } from './wizard-helpers.ts';
import { makeNews, newNewsAnswers } from '../src/lib/wizards/news.ts';
import { makeDecision, newDecisionAnswers } from '../src/lib/wizards/decision.ts';
import { makeTurn, newTurnAnswers } from '../src/lib/wizards/turn.ts';
import { makeRemember, newRememberAnswers, choicesOf, rememberName } from '../src/lib/wizards/remember.ts';
import { turnAnchor } from '../src/lib/types/turn.ts';
import { newOptionChange } from '../src/lib/types/decisionedit.ts';
import { DECISION } from './wizard-fixture.ts';
import { newItem, typeById } from '../src/lib/types/index.ts';
import { characterShown } from '../src/lib/ids.ts';
import { describeChanges } from '../src/lib/rules.ts';
import { kindOptions } from '../src/lib/luafns.ts';
import { compile } from '../src/lib/compile.ts';
import { makeEconomy, newEconomyAnswers } from '../src/lib/wizards/economy.ts';

// ---- The wizards are listed; the turn schedule in plain words ----
{
  ok(WIZARDS.length >= 11 && new Set(WIZARDS.map(w => w.id)).size === WIZARDS.length, 'eleven wizards, each with its own id');
  ok(WIZARDS.filter(w => w.group === 'start').length === 5, 'five of them are the start screen’s tasks');
  ok(turnsOf(ix, RIZIA)[0].title === 'Chapter I: King Romus', 'a turn’s card in words');
  ok(momentOf(ix, RIZIA, 1, 'start')?.fragment === 'Turn01_A_TorasPoliticalOverview', 'near the start of turn 1: the opening step is passed over');
  ok(momentOf(ix, SORD, 2, 'end')?.step === 2, 'near the end: the step before the last (a step without scenes is passed over)');
  ok(momentOf(ix, RIZIA, 2, 'middle')?.fragment === 'Turn02_A_Visit', 'in the middle');
  ok(momentOf(ix, RIZIA, 9, 'start') === null, 'a turn the story doesn’t have');
  ok(fromTurnRule('RiziaDLCSetup.CurrentTurn', 3) === 'RiziaDLCSetup.CurrentTurn >= 3' && fromTurnRule('RiziaDLCSetup.CurrentTurn', 1) === '', 'a rule from a turn on');
  ok(statsOf(ix, RIZIA).map(s => s.label).join() === 'Budget,Authority' && statsOf(ix, SORD).length === 0, 'the top bar’s numbers (no war numbers; Sordland has none)');
  const m = project(RIZIA); m.variables.push({ name: 'WizardTest.KeptIt', type: 'Boolean', value: 'False', description: '' });
  ok(memoryName(m, 'WizardTest', 'kept it!') === 'WizardTest.KeptIt2', 'a memory item’s name from words, kept unique');
  ok(WIZARDS.find(w => w.id === 'news')!.missing!(ix, TNL) === 'The Neutral Lens has no newspapers.' && WIZARDS.find(w => w.id === 'news')!.missing!(ix, RIZIA) === null, 'a story without newspapers says so');
}

// ---- Add a new conversation, in each story ----
for (const [pack, person, player, place] of [[RIZIA, 'Hugo Toras', 'Romus Toras', 'Rizia_City_Havas'], [SORD, 'Petr Vectern', 'Anton Rayne', 'Sordland_City_Lachaven'], [TNL, 'Rika Marin', 'Ilias Nikolov', 'NeutralLens_OldTown']] as const) {
  const a = { ...newConversationAnswers(), title: 'The Treasury’s Warning', subtitle: 'At the palace', people: [person], turn: 2, part: 'middle' as const, token: place,
    lines: [{ speaker: person, text: 'The treasury is empty.' }, { speaker: player, text: 'Then we must find money.' }],
    answers: [{ menu: 'Raise taxes.', reply: 'The people will not like it.', replySpeaker: person }, { menu: 'Borrow.', reply: '', replySpeaker: person }] };
  const w = project(pack);
  const c = makeConversation(w, ix, a);
  const h = project(pack);
  const hc = convByHand(h, 'The Treasury’s Warning');
  hc.subtitle = 'At the palace';
  hc.placement = { mode: 'with', fragment: momentOf(ix, pack, 2, 'middle')!.fragment };
  hc.token = place;
  hc.body = [
    { t: 'set', id: uid(), code: `AddConversant("${person}");` },
    said(person, 'The treasury is empty.'), said(player, 'Then we must find money.'),
    { t: 'choice', id: uid(), options: [
      { id: uid(), menu: 'Raise taxes.', text: '', cond: '', effects: '', body: [said(person, 'The people will not like it.')] },
      { id: uid(), menu: 'Borrow.', text: '', cond: '', effects: '', body: [] }] },
  ];
  same(w, h, `new conversation in ${pack}`);
  ok(c.placement?.fragment === momentOf(ix, pack, 2, 'middle')!.fragment, `${pack}: placed in turn 2`);
}

// ---- A new character who talks to the player ----
{
  const a = { ...newCharacterAnswers(), name: 'Lena Voss', role: 'Union Organiser', colour: '#2E5A7A', turn: 3, part: 'start' as const, token: 'Rizia_City_Havas',
    lines: [{ speaker: THEM, text: 'The docks will strike tomorrow.' }, { speaker: 'Romus Toras', text: 'Why tell me?' }],
    answers: [{ menu: 'I will meet them.', reply: 'They will be glad.', replySpeaker: THEM }] };
  const w = project(RIZIA);
  const { character, conversation } = makeCharacter(w, ix, a);
  const h = project(RIZIA);
  const hch = byHand(h, 'character', 'Lena Voss', { role: 'Union Organiser', colour: '#2E5A7A', portrait: '' });
  const hc = convByHand(h, 'A word with Lena Voss');
  hc.placement = { mode: 'with', fragment: 'Turn03_SnO_ZilleIncidentBrief' }; hc.token = 'Rizia_City_Havas';
  hc.body = [{ t: 'set', id: uid(), code: `AddConversant("${hch.key}");` }, said(hch.key, 'The docks will strike tomorrow.'), said('Romus Toras', 'Why tell me?'),
    { t: 'choice', id: uid(), options: [{ id: uid(), menu: 'I will meet them.', text: '', cond: '', effects: '', body: [said(hch.key, 'They will be glad.')] }] }];
  same(w, h, 'new character and their conversation');
  ok(conversation.body.some(b => b.t === 'line' && b.speaker === character.key), 'the character speaks their lines by their internal name');
}

{
  const m = project(RIZIA);
  m.conversations.push(newConversation('WizardTest_Old'));
  oneStep('new character', m, w => makeCharacter(w, ix, { ...newCharacterAnswers(), name: 'Lena Voss', turn: 2, lines: [{ speaker: THEM, text: 'Hello.' }] }));
}

// ---- A new character reads by their name in the editor, not their key ----
{
  const m = project(RIZIA);
  const { character } = makeCharacter(m, ix, { ...newCharacterAnswers(), name: 'Lena Voss', role: 'Organiser', lines: [{ speaker: THEM, text: 'Hello.' }] });
  const shown = (kind: any, v: string) => (kind === 'character' ? characterShown(m, v) : v);
  const said = describeChanges((m.conversations[0].body[0] as any).code, () => '', v => v, shown)?.[0];
  ok(character.key !== 'Lena Voss' && said === 'Lena Voss joins the conversation', 'the joins row reads “Lena Voss joins the conversation”: ' + said);
  ok(kindOptions('character', { ix, mod: m })[0]?.label === 'Lena Voss', 'the character pickers show her name');
}

// ---- An income with no "while" rule counts every turn (the game leaves out a line whose Condition is empty) ----
{
  const m = project(RIZIA);
  makeEconomy(m, ix, { ...newEconomyAnswers(), kind: 'line', stat: 'Rizia_HUDStat_Budget', amount: 3, why: 'harbour dues' });
  const out = compile(m, ix, null);
  const line = out.files.HUDPeriodicStatModifierData?.items[0] as any;
  ok(out.errors.length === 0 && line?.HUDPeriodicStatModifierProperties?.Condition === 'true', 'a line without a rule has the Condition “true”: ' + JSON.stringify(line?.HUDPeriodicStatModifierProperties));
}

// ---- Publish a news article ----
for (const [pack, paper, turnVar] of [[RIZIA, 'Newspaper_RoyalHerald', 'RiziaDLCSetup.CurrentTurn'], [SORD, 'Newspaper_LachavenTimes', 'BaseGameSetup.CurrentTurn']] as const) {
  const w = project(pack);
  makeNews(w, ix, { ...newNewsAnswers(), newspaper: paper, headline: 'Treasury Empty, Says Advisor', text: 'The royal treasury is empty.\n\nMerchants worry.', when: 'turn', turn: 3 });
  const h = project(pack);
  byHand(h, 'news', 'Treasury Empty, Says Advisor', { text: 'The royal treasury is empty.\n\nMerchants worry.', newspaper: paper, picture: '', publish: 'rule', rule: `${turnVar} >= 3` });
  same(w, h, `news on turn 3 in ${pack}`);
}
{
  const w = project(RIZIA); w.variables.push({ name: 'WizardTest.SoldYacht', type: 'Boolean', value: 'False', description: '' });
  makeNews(w, ix, { ...newNewsAnswers(), newspaper: 'SharedNewspaper_Geopolitico', headline: 'Yacht Sold', text: 'The king sold his yacht.', when: 'remembered', remembered: 'WizardTest.SoldYacht == true', turn: 2 });
  makeNews(w, ix, { ...newNewsAnswers(), newspaper: 'Newspaper_RoyalHerald', headline: 'Later', text: 'Published by a change.', when: 'change' });
  const h = project(RIZIA); h.variables.push({ name: 'WizardTest.SoldYacht', type: 'Boolean', value: 'False', description: '' });
  byHand(h, 'news', 'Yacht Sold', { text: 'The king sold his yacht.', newspaper: 'SharedNewspaper_Geopolitico', picture: '', publish: 'rule', rule: 'WizardTest.SoldYacht == true && RiziaDLCSetup.CurrentTurn >= 2' });
  byHand(h, 'news', 'Later', { text: 'Published by a change.', newspaper: 'Newspaper_RoyalHerald', picture: '', publish: 'change', rule: '' });
  same(w, h, 'news once the story remembers something (and from a turn), and news a change publishes');
  oneStep('news', project(RIZIA), m => makeNews(m, ix, { ...newNewsAnswers(), newspaper: 'Newspaper_RoyalHerald', headline: 'X', text: 'Y' }));
}

// ---- A new decision whose choices change the numbers ----
for (const [pack, num, place] of [[RIZIA, 'RiziaDLC.Resources_Budget', 'Rizia_City_Havas'], [SORD, 'BaseGame.Economy', 'Sordland_City_Lachaven'], [TNL, 'MediaStory.TV_Budget', 'NeutralLens_OldTown']] as const) {
  const w = project(pack);
  makeDecision(w, ix, { ...newDecisionAnswers(), title: 'A Bridge for Havas', description: 'The engineers ask for a bridge.', turn: 2, part: 'start', token: place,
    choices: [{ text: 'Fund it', rows: [{ v: num, op: 'sub', val: '2' }, { v: '', op: 'add', val: '1' }] }, { text: 'Not now', rows: [] }, { text: '', rows: [] }] });
  const h = project(pack);
  byHand(h, 'decision', 'A Bridge for Havas', { description: 'The engineers ask for a bridge.',
    options: [{ text: 'Fund it', cond: '', effects: `${num} -= 2;` }, { text: 'Not now', cond: '', effects: '' }],
    placement: { mode: 'with', fragment: momentOf(ix, pack, 2, 'start')!.fragment }, token: place });
  same(w, h, `decision in ${pack}`);
}
oneStep('decision', project(RIZIA), m => makeDecision(m, ix, { ...newDecisionAnswers(), title: 'D', choices: [{ text: 'A', rows: [] }] }));

// ---- A new turn with its chapter card ----
for (const [pack, person, place] of [[RIZIA, 'Hugo Toras', 'Rizia_City_PorteDrazon'], [TNL, 'Rika Marin', 'NeutralLens_OldTown']] as const) {
  const w = project(pack);
  makeTurn(w, ix, { ...newTurnAnswers(), after: 2, title: 'Three Weeks Later', subtitle: 'The Strike', scene: { title: 'The Strike Begins', people: [person], lines: [{ speaker: person, text: 'The docks are closed.' }], token: place } });
  const h = project(pack);
  const t = byHand(h, 'turn', 'Three Weeks Later', { kind: 'new', after: '2', steps: 1, keepTitle: false, subtitle: 'The Strike', picture: '' });
  const c = convByHand(h, 'The Strike Begins');
  c.placement = { mode: 'with', fragment: turnAnchor(t.key, 1) }; c.token = place;
  c.body = [{ t: 'set', id: uid(), code: `AddConversant("${person}");` }, said(person, 'The docks are closed.')];
  same(w, h, `new turn with a conversation in it, ${pack}`);
}
{
  const w = project(SORD);
  makeTurn(w, ix, { ...newTurnAnswers(), kind: 'card', after: 3, keepTitle: true, subtitle: 'The Press Strikes Back' });
  const h = project(SORD);
  byHand(h, 'turn', 'Card of turn 3', { kind: 'card', after: '3', steps: 1, keepTitle: true, subtitle: 'The Press Strikes Back', picture: '' });
  same(w, h, 'a new card for a game turn, keeping its title');
  oneStep('turn', project(RIZIA), m => makeTurn(m, ix, { ...newTurnAnswers(), after: 1, title: 'T', scene: { title: 'S', people: [], lines: [], token: '' } }));
}

// ---- Remember a choice and react to it later ----
/** A mod with a conversation that asks, and a decision with two options. */
function asking(pack: string): Mod {
  const m = project(pack);
  const c = convByHand(m, 'The Yacht');
  c.body = [said('Hugo Toras', 'What of the yacht?'), { t: 'choice', id: 'ch1', options: [
    { id: 'o1', menu: 'Sell it.', text: '', cond: '', effects: 'RiziaDLC.Resources_Budget += 1;', body: [] },
    { id: 'o2', menu: 'Keep it.', text: '', cond: '', effects: '', body: [] }] }];
  byHand(m, 'decision', 'The Parade', { description: 'A parade?', options: [{ text: 'Hold it', cond: '', effects: '' }, { text: 'Cancel it', cond: '', effects: 'RiziaDLC.Celebrated = false' }] });
  return m;
}
{
  const src = asking(RIZIA);
  ok(choicesOf(src, 'conversation').map(o => o.label).join() === 'Sell it.,Keep it.' && choicesOf(src, 'decision').map(o => o.label).join() === 'Hold it,Cancel it', 'the choices of the mod are listed');
  ok(rememberName(src, 'sold the royal yacht') === 'WizardTest.SoldTheRoyalYacht', 'the memory item is named from the words');
  // an answer of a conversation, and a news article from turn 2
  const w = asking(RIZIA);
  makeRemember(w, ix, { ...newRememberAnswers(), source: 'conversation', choice: `c:${w.conversations[0].key}:o1`, words: 'Sold the royal yacht', reaction: 'news', turn: 2,
    news: { newspaper: 'Newspaper_RoyalHerald', headline: 'Royal Yacht Sold', text: 'The king sold the yacht.' } });
  const h = asking(RIZIA);
  h.variables.push({ name: 'WizardTest.SoldTheRoyalYacht', type: 'Boolean', value: 'False', description: 'The player sold the royal yacht.' });
  (h.conversations[0].body[1] as any).options[0].effects = 'RiziaDLC.Resources_Budget += 1;\nWizardTest.SoldTheRoyalYacht = true;';
  byHand(h, 'news', 'Royal Yacht Sold', { text: 'The king sold the yacht.', newspaper: 'Newspaper_RoyalHerald', picture: '', publish: 'rule', rule: 'WizardTest.SoldTheRoyalYacht == true && RiziaDLCSetup.CurrentTurn >= 2' });
  same(w, h, 'remember an answer, react with news');
  // an option of the mod's decision (its changes not in rows), and a conversation on turn 3
  const w2 = asking(RIZIA);
  makeRemember(w2, ix, { ...newRememberAnswers(), source: 'decision', choice: `d:${w2.items[0].id}:1`, words: 'Cancelled the parade', reaction: 'conversation', turn: 3, part: 'start',
    conversation: { title: 'No Parade', people: ['Hugo Toras'], lines: [{ speaker: 'Hugo Toras', text: 'The people missed the parade.' }], token: 'Rizia_City_PorteDrazon' } });
  const h2 = asking(RIZIA);
  h2.variables.push({ name: 'WizardTest.CancelledTheParade', type: 'Boolean', value: 'False', description: 'The player cancelled the parade.' });
  h2.items[0].options[1].effects = 'RiziaDLC.Celebrated = false;\nWizardTest.CancelledTheParade = true;';
  const hc = convByHand(h2, 'No Parade');
  hc.condition = 'WizardTest.CancelledTheParade == true'; hc.token = 'Rizia_City_PorteDrazon'; hc.placement = { mode: 'with', fragment: 'Turn03_SnO_ZilleIncidentBrief' };
  hc.body = [{ t: 'set', id: uid(), code: 'AddConversant("Hugo Toras");' }, said('Hugo Toras', 'The people missed the parade.')];
  same(w2, h2, 'remember a decision’s option, react with a conversation');
  // an option of the game's decision
  const w3 = project(RIZIA);
  makeRemember(w3, ix, { ...newRememberAnswers(), source: 'game', gameDecision: DECISION.NameInDatabase, gameOption: '1', words: 'Held a modest feast', reaction: 'news', turn: 0,
    news: { newspaper: 'Newspaper_RoyalHerald', headline: 'A Modest King', text: 'No grand parade.' } });
  const h3 = project(RIZIA);
  h3.variables.push({ name: 'WizardTest.HeldAModestFeast', type: 'Boolean', value: 'False', description: 'The player held a modest feast.' });
  const de = newItem(h3, typeById('decisionedit')!, 'Remember: Held a modest feast');
  de.record = DECISION.NameInDatabase; typeById('decisionedit')!.picked!(de, 'record', RIZIA);
  de.options = [{ ...newOptionChange(), at: '1', alsoDo: 'WizardTest.HeldAModestFeast = true;' }];
  h3.items.push(de);
  byHand(h3, 'news', 'A Modest King', { text: 'No grand parade.', newspaper: 'Newspaper_RoyalHerald', picture: '', publish: 'rule', rule: 'WizardTest.HeldAModestFeast == true' });
  same(w3, h3, 'remember an option of the game’s decision');
  oneStep('remember', asking(RIZIA), m => makeRemember(m, ix, { ...newRememberAnswers(), choice: `c:${m.conversations[0].key}:o2`, words: 'Kept the yacht', news: { newspaper: 'Newspaper_RoyalHerald', headline: 'H', text: 'T' } }));
}

done();
