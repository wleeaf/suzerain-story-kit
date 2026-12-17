// node --experimental-strip-types tests/wizards.test.ts — the wizards (layer 3, lib/wizards): what each one makes from
// its answers compiles to the same mod as filling in the forms by hand (the same types, fields and pickers), in each
// story it applies to; a story that lacks what a wizard needs says so; and a whole wizard run is one undo step.
import { newConversation, uid, type Mod } from '../src/lib/model.ts';
import { momentOf, statsOf, turnsOf, fromTurnRule, memoryName } from '../src/lib/wizards/common.ts';
import { WIZARDS } from '../src/lib/wizards/index.ts';
import { makeConversation, makeCharacter, newConversationAnswers, newCharacterAnswers, THEM } from '../src/lib/wizards/conversation.ts';
import { ix, SORD, RIZIA, TNL } from './wizard-fixture.ts';
import { ok, done, same, byHand, convByHand, said, project, oneStep } from './wizard-helpers.ts';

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

done();
