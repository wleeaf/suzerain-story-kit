// node --experimental-strip-types tests/refs.test.ts — renaming a conversation, an item or a memory item rewrites every
// reference to it across the project (lib/refs.ts), and deleting one says what still uses it.
import { newMod, newConversation, newChoice, type Mod } from '../src/lib/model.ts';
import { TYPES, newItem, typeById } from '../src/lib/types/index.ts';
import { turnAnchor } from '../src/lib/types/turn.ts';
import { MAP_PREFIX } from '../src/lib/types/warmap.ts';
import { madeNames, renameElement, renameVariable, usersOfElement, usersOfVariable, keyProblem, varProblem } from '../src/lib/refs.ts';

let fails = 0, passes = 0;
function ok(cond: unknown, what: string) { if (cond) passes++; else { fails++; console.error('FAIL ' + what); } }

function project() {
  const mod: Mod = newMod('StoryPack_Main');
  mod.id = 'sord-test'; mod.name = 'Sord test';
  const news = newItem(mod, typeById('news')!, 'Vice President meets President');
  mod.items.push(news);
  const decree = newItem(mod, typeById('decree')!, 'Build roads');
  decree.unlock = 'change';
  mod.items.push(decree);
  const place = newItem(mod, typeById('mapplace')!, 'Old quarry');
  mod.items.push(place);
  const status = newItem(mod, typeById('mapstatus')!, 'Works');
  status.place = place.key;
  mod.items.push(status);
  mod.variables.push({ name: 'SordTest.MetHugo', type: 'Boolean', value: 'False', description: '' },
    { name: 'SordTest.MetHugo2', type: 'Boolean', value: 'False', description: '' });
  const c = newConversation('SordTest_Visit');
  c.title = 'Visit';
  const ch = newChoice() as any;
  ch.options[0].effects = `EnableNews("${news.key}");\nSordTest.MetHugo = true;`;
  ch.options[0].cond = `SordTest.MetHugo == false && SordTest.MetHugo2 == false && ${madeNames(mod, news)[0]} == false`;
  ch.options[1].effects = `${madeNames(mod, decree)[0]} = true;`;
  c.body.push(ch);
  (c.body[0] as any).text = 'You met him: {SordTest.MetHugo}.';
  c.repeats = [{ key: 'SordTest_Visit_2', title: 'Again', subtitle: '', placement: null, token: '', condition: 'SordTest.MetHugo == true' }];
  mod.conversations.push(c);
  const later = newConversation('SordTest_Later');
  later.order = { after: [c.key, 'SordTest_Visit_2'], before: [], blocksWar: false };
  mod.conversations.push(later);
  return { mod, news, decree, place, status, c, ch, later };
}

{
  const { mod, news, c, ch, later } = project();
  const flagBefore = madeNames(mod, news)[0];
  ok(flagBefore === 'SordTest.News_VicePresidentMeetsPresident', 'a news article makes its published flag from its internal name: ' + flagBefore);
  ok(usersOfElement(mod, news).includes(c) && usersOfElement(mod, news).length === 1, 'the conversation that publishes the article uses it');
  ok(renameElement(mod, news, 'SordTest_ANewHeadline'), 'the article can take a new name');
  ok(news.key === 'SordTest_ANewHeadline', 'its key is the new one');
  ok(ch.options[0].effects.includes('EnableNews("SordTest_ANewHeadline");') && !ch.options[0].effects.includes('VicePresident'), 'the change that publishes it names the new key: ' + ch.options[0].effects);
  ok(ch.options[0].cond.includes('SordTest.News_ANewHeadline == false') && !ch.options[0].cond.includes(flagBefore), 'a rule reading its published flag follows: ' + ch.options[0].cond);
  ok(later.order!.after[0] === c.key, 'a scene order naming another conversation is untouched');
}
{
  const { mod, c, later } = project();
  ok(renameElement(mod, c, 'SordTest_Visit_Renamed') && later.order!.after[0] === 'SordTest_Visit_Renamed' && later.order!.after[1] === 'SordTest_Visit_2', 'renaming a conversation rewrites a scene order that names it, not its repeat');
  ok(c.repeats![0].key === 'SordTest_Visit_2', 'the repeat keeps its own name');
  ok(renameElement(mod, c.repeats![0], 'SordTest_Visit_Again') && later.order!.after[1] === 'SordTest_Visit_Again', 'renaming a repeat rewrites the order that names it');
  ok(!renameElement(mod, c, later.key) && c.key === 'SordTest_Visit_Renamed', 'a name another conversation has is refused and changes nothing');
  ok(keyProblem(mod, c, later.key) !== '' && keyProblem(mod, c, 'has space') !== '' && keyProblem(mod, c, 'SordTest_Free') === '', 'keyProblem: taken, bad characters, free');
}
{
  const { mod, decree, ch } = project();
  ok(renameElement(mod, decree, 'SordTest_PaveRoads') && ch.options[1].effects === 'SordTest.DecreeAvailable_PaveRoads = true;', 'a decree’s “make available” flag follows its new name: ' + ch.options[1].effects);
}
{
  const { mod, place, status } = project();
  ok(usersOfElement(mod, place).includes(status), 'a status on a map place of the mod uses it');
  ok(renameElement(mod, place, 'SordTest_Quarry') && status.place === 'SordTest_Quarry', 'a field naming the place follows its new name');
}
{
  const { mod, ch, c } = project();
  const v = mod.variables[0];
  ok(usersOfVariable(mod, 'SordTest.MetHugo').includes(c) && usersOfVariable(mod, 'SordTest.Unused').length === 0, 'usersOfVariable finds the conversation using a memory item, and none for an unused one');
  ok(renameVariable(mod, v, 'SordTest.TrustsHugo'), 'a memory item can be renamed');
  ok(ch.options[0].cond.startsWith('SordTest.TrustsHugo == false && SordTest.MetHugo2 == false'), 'a rule using it follows, a longer name that starts with it does not: ' + ch.options[0].cond);
  ok(ch.options[0].effects.includes('SordTest.TrustsHugo = true;'), 'a change setting it follows');
  ok((c.body[0] as any).text === 'You met him: {SordTest.TrustsHugo}.', 'a value shown in a line follows');
  ok(c.repeats![0].condition === 'SordTest.TrustsHugo == true', 'a repeat’s rule follows');
  ok(!renameVariable(mod, v, 'SordTest.MetHugo2') && v.name === 'SordTest.TrustsHugo', 'the name of another memory item is refused');
  ok(!renameVariable(mod, v, 'SordTest.') && varProblem(mod, v, 'SordTest.') !== '', 'an empty name is refused');
}
{
  // names inside other names: a step of a new turn, a war map of the mod
  const { mod, c, later } = project();
  const turn = newItem(mod, typeById('turn')!, 'Three weeks later'), map = newItem(mod, typeById('warmap')!, 'The river'), op = newItem(mod, typeById('warop')!, 'Crossing');
  mod.items.push(turn, map, op);
  c.placement = { mode: 'with', fragment: turnAnchor(turn.key, 2) };
  later.placement = { mode: 'with', fragment: turnAnchor(turn.key + '2', 1) };
  op.board.template = MAP_PREFIX + map.key;
  ok(usersOfElement(mod, turn).join() === [c].join() && usersOfElement(mod, turn)[0] === c && usersOfElement(mod, map)[0] === op, 'a scene placed in a new turn uses it; an operation fought on a war map uses it');
  const wasLater = later.placement.fragment;
  ok(renameElement(mod, turn, 'SordTest_AfterTheStrike') && c.placement.fragment === '$turn:SordTest_AfterTheStrike:2', 'a scene placed in a new turn follows its new name: ' + c.placement.fragment);
  ok(later.placement.fragment === wasLater, 'a scene in a turn with a longer name stays: ' + later.placement.fragment);
  ok(renameElement(mod, map, 'SordTest_Delta') && op.board.template === 'map:SordTest_Delta', 'an operation’s board follows its war map: ' + op.board.template);
}
{
  // words the player reads are never references
  const { mod, news, c, ch } = project();
  renameElement(mod, news, 'Visit');
  c.title = 'Visit'; c.subtitle = 'Visit';
  c.body.push({ t: 'line', id: 'w', speaker: 'Visit', text: 'Visit' } as any);
  ch.options[0].menu = 'Visit'; ch.options[0].text = 'He said "Visit" and left ("Visit").';
  ch.options[1].cond = 'SordTest.Mood == "Visit" && (SordTest.Mood != "Visit") && IsNewsEnabled("Visit")';
  news.title = 'Visit'; news.text = 'Visit'; news.variants = { text: [{ id: 'v', rule: 'IsNewsEnabled("Visit")', text: 'Visit' }] };
  ok(renameElement(mod, news, 'SordTest_Headline'), 'renamed from a plain word');
  ok(c.title === 'Visit' && c.subtitle === 'Visit' && (c.body.at(-1) as any).text === 'Visit' && ch.options[0].menu === 'Visit' && ch.options[0].text === 'He said "Visit" and left ("Visit").', 'lines, options and titles that say the same word stay');
  ok(news.title === 'Visit' && news.text === 'Visit' && news.variants.text[0].text === 'Visit', 'an item’s own title, text and versions stay');
  ok(news.variants.text[0].rule === 'IsNewsEnabled("SordTest_Headline")' && ch.options[0].effects.includes('EnableNews("SordTest_Headline")'), 'rules and changes that name it follow');
  ok(ch.options[1].cond === 'SordTest.Mood == "Visit" && (SordTest.Mood != "Visit") && IsNewsEnabled("SordTest_Headline")', 'a text a rule compares with stays: ' + ch.options[1].cond);
  (c.body[0] as any).text = 'SordTest.MetHugo is {SordTest.MetHugo}, {SordTest.MetHugo2}.';
  renameVariable(mod, mod.variables[0], 'SordTest.Friend');
  ok((c.body[0] as any).text === 'SordTest.MetHugo is {SordTest.Friend}, {SordTest.MetHugo2}.', 'in words, a memory item is only what a {…} shows: ' + (c.body[0] as any).text);
}
{
  // translations are kept by the English text: they go along
  const { mod, news } = project();
  mod.lang = { Czech: { 'You met him: {SordTest.MetHugo}.': 'Potkal jsi ho: {SordTest.MetHugo}.', 'Hello': 'Ahoj', [`On: {${madeNames(mod, news)[0]}:N0}`]: 'Ano' }, Japanese: { 'Hello': 'X' } };
  const japanese = mod.lang.Japanese;
  renameVariable(mod, mod.variables[0], 'SordTest.TrustsHugo');
  renameElement(mod, news, 'SordTest_Paper');
  ok(JSON.stringify(mod.lang.Czech) === JSON.stringify({ 'Hello': 'Ahoj', 'You met him: {SordTest.TrustsHugo}.': 'Potkal jsi ho: {SordTest.TrustsHugo}.', 'On: {SordTest.News_Paper:N0}': 'Ano' }), 'a text’s translation follows the memory items it shows: ' + JSON.stringify(mod.lang.Czech));
  ok(mod.lang.Japanese === japanese, 'a language without the name is left as it is');
}
{
  // an older save's own names stay as that save has them
  const { mod } = project();
  const old = newItem(mod, typeById('saveimport')!, 'Older saves');
  old.rows = [{ name: 'SordTest.MetHugo', value: 'Old("SordTest.MetHugo") && !SordTest.MetHugo' }];
  mod.items.push(old);
  renameVariable(mod, mod.variables[0], 'SordTest.TrustsHugo');
  ok(old.rows[0].name === 'SordTest.TrustsHugo' && old.rows[0].value === 'Old("SordTest.MetHugo") && !SordTest.TrustsHugo', 'Old("…") keeps the older save’s name: ' + old.rows[0].value);
}
{
  // Every type's made memory items can be worked out for a fresh item (renames pair them up by position).
  const mod = newMod();
  let bad = '';
  for (const ty of TYPES) { const it = newItem(mod, ty); mod.items.push(it); try { madeNames(mod, it); } catch (e: any) { bad += ty.id + ' '; } }
  ok(!bad, 'madeNames works for every type: ' + bad);
}

console.log(`refs: ${passes} passed, ${fails} failed`);
if (fails) process.exit(1);
