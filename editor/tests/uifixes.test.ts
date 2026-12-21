// The rules behind the editor's forms: an answer's button with new words, what a search finds in the edits, what the
// Translations page keeps in sight, and when a wizard has something to lose.
//   node --experimental-strip-types tests/uifixes.test.ts
import { buttonRepeats, readsAs, startWords, wordsIn, writeWords } from '../src/lib/editwords.ts';
import { newEdit } from '../src/lib/types/convedit.ts';
import { textsToShow } from '../src/lib/translations.ts';
import { entered } from '../src/lib/wizards/common.ts';
import { newConversationAnswers, newCharacterAnswers } from '../src/lib/wizards/conversation.ts';
import { newDecisionAnswers } from '../src/lib/wizards/decision.ts';
import { newEconomyAnswers } from '../src/lib/wizards/economy.ts';
import { newMenuOptionAnswers } from '../src/lib/wizards/menuoption.ts';
import { newNewsAnswers } from '../src/lib/wizards/news.ts';
import { newRewriteAnswers } from '../src/lib/wizards/rewrite.ts';

let bad = 0, n = 0;
const ok = (c: unknown, what: string) => { n++; if (!c) { bad++; console.log('FAIL ' + what); } };

// --- new words for an answer ---
{
  const g = { t: '"Only when the people have a voice."', m: '"Only when the people have a voice."\r\n' };
  ok(buttonRepeats(g) && !buttonRepeats({ t: 'I bowed.', m: 'Bow.' }) && !buttonRepeats({ t: 'I bowed.' }) && !buttonRepeats(undefined), 'a button repeats the line, says its own, or isn’t there');
  const e = startWords(g);
  ok(e.text === g.t && e.menu === g.t, 'new words start as the game’s, the repeating button with them');
  writeWords(e, '"Never."', g);
  ok(e.text === '"Never."' && e.menu === '"Never."', 'the button changes with the words');
  writeWords(e, '', g); writeWords(e, 'No.', g);
  ok(e.menu === 'No.', 'also after the words were emptied');
  e.menu = 'Refuse.'; writeWords(e, 'No, never.', g);
  ok(e.text === 'No, never.' && e.menu === 'Refuse.', 'until the writer gives the button its own words');
  const short = { t: 'I would rather stay. I built this.', m: 'I would rather stay.' }, s = startWords(short);
  ok(s.menu === 'I would rather stay.', 'a button that is the start of the line stays as short as it is');
  writeWords(s, 'I am leaving.', short);
  ok(s.menu === 'I am leaving.', 'and follows the words once they change');
  const own = { t: 'I bowed.', m: 'Bow.' }, o = startWords(own);
  writeWords(o, 'I knelt.', own);
  ok(o.menu === '' && o.text === 'I knelt.', 'a button with words of its own is left alone');
  const old = { text: 'Written in an older editor.', menu: '' };
  writeWords(old, 'Written on.', g);
  ok(old.menu === '', 'an edit that kept the game’s button keeps it');

  ok(JSON.stringify(readsAs({ text: 'New.', menu: '' }, { t: 'Old.' })) === JSON.stringify({ text: 'New.', oldText: 'Old.' }), 'a reworded line: the new words, the game’s crossed out');
  const b = readsAs({ text: '', menu: 'Kneel.' }, own);
  ok(b.text === 'I bowed.' && b.button === 'Kneel.' && b.oldText === undefined && b.oldButton === 'Bow.', 'only the button changed: the line still reads as the game’s: ' + JSON.stringify(b));
  const k = readsAs(old, g);
  ok(k.button === g.m.trim() && k.oldText === g.t, 'a button that still has the game’s words shows beside the new ones');
  ok(readsAs({ text: 'No.', menu: 'No.' }, g).button === undefined, 'a button with the line’s own words isn’t shown twice');
}

// --- "Find a line…" in the writer's words ---
{
  const e = newEdit('after', 'A', 'f', 'line');
  e.body = [{ t: 'line', id: '1', speaker: '', text: 'Hugo waits.' }, { t: 'if', id: '2', cond: '', then: [{ t: 'line', id: '3', speaker: '', text: 'Deep down.' }], else: [] },
    { t: 'choice', id: '4', options: [{ id: '5', menu: 'Leave.', text: 'I left.', cond: '', effects: '', once: false, body: [] }] }] as any;
  e.sections = [{ id: 's', name: 'S', body: [{ t: 'line', id: '6', speaker: '', text: 'In a section.' }] }] as any;
  ok(['Hugo waits.', 'Deep down.', 'Leave.', 'I left.', 'In a section.'].every(w => wordsIn(e).includes(w)), 'an edit’s words: its lines, answers and sections: ' + wordsIn(e));
  const t = newEdit('text', 'A', 'f', 'option'); t.text = 'Mine.'; t.menu = 'Button.';
  ok(wordsIn(t) === 'Mine.\nButton.', 'and a line’s new words');
}

// --- Translations: "Only texts without a translation" ---
{
  const rows = [{ english: 'A' }, { english: 'B' }, { english: 'C' }], names = (r: { english: string }[]) => r.map(x => x.english).join('');
  const table: Record<string, string> = { A: 'a' }, kept = new Set<string>();
  ok(names(textsToShow(rows, table, false, kept)) === 'ABC' && names(textsToShow(rows, table, true, kept)) === 'BC', 'all texts, or those without a translation');
  kept.add('B'); table.B = 'b';
  ok(names(textsToShow(rows, table, true, kept)) === 'BC', 'a text being translated stays in the list');
}

// --- what a wizard loses when it is closed ---
{
  for (const [name, make] of Object.entries({ newConversationAnswers, newCharacterAnswers, newDecisionAnswers, newEconomyAnswers, newMenuOptionAnswers, newNewsAnswers, newRewriteAnswers }))
    ok(!entered(make(), make()), `${name}: nothing entered when it opens`);
  const c = newConversationAnswers();
  c.lines = [{ speaker: 'Hugo Toras', text: '' }, { speaker: 'Romus', text: ' ' }];
  ok(!entered(c, newConversationAnswers()), 'the empty lines a step starts with aren’t the writer’s');
  c.lines[1].text = 'Hello.';
  ok(entered(c, newConversationAnswers()), 'a line written is');
  ok(entered({ ...newConversationAnswers(), title: 'T' }, newConversationAnswers()) && entered({ ...newConversationAnswers(), people: ['Hugo Toras'] }, newConversationAnswers()) && entered({ ...newConversationAnswers(), turn: 3 }, newConversationAnswers()), 'a title, a person picked and a turn are');
  ok(!entered({ ...newNewsAnswers(), newspaper: 'RoyalHerald' }, newNewsAnswers()), 'the first newspaper, picked by the wizard, isn’t');
  const e = { ...newEconomyAnswers(), starts: [{ v: 'RiziaDLC.Resources_Budget', value: '' }] };
  ok(!entered(e, newEconomyAnswers(), ['v']), 'the top bar’s numbers, listed by the wizard, aren’t');
  ok(entered({ ...e, starts: [{ v: 'RiziaDLC.Resources_Budget', value: '9' }] }, newEconomyAnswers(), ['v']), 'a number written is');
  ok(!entered({ ...newMenuOptionAnswers(), target: 'decision' }, newMenuOptionAnswers(), ['target', 'page']) && entered({ ...newMenuOptionAnswers(), decision: 'D' }, newMenuOptionAnswers(), ['target', 'page']), 'where an option goes is a first click; the decision picked is more');
  ok(entered({ ...newRewriteAnswers(), target: 'NewsData/N' }, newRewriteAnswers()), 'a text found is');
  ok(entered({ ...newCharacterAnswers(), portrait: { name: '', upload: { fileName: 'p.png', data: new Uint8Array(3) } } }, newCharacterAnswers()), 'a picture chosen is');
  c.lines[1].text = ''; ok(!entered(c, newConversationAnswers()), 'and nothing once it is emptied again');
}
console.log(bad ? `${bad} of ${n} failed` : `all ${n} passed`);
if (bad) process.exit(1);
