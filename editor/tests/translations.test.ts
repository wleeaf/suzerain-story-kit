// node --experimental-strip-types tests/translations.test.ts — translations of a mod's texts (lib/translations.ts):
// which texts of a built mod are offered, the lang/<Language>.json files the compile writes for them, the Story Kit
// they need, translations of English the mod no longer has, and older projects.
import { compile } from '../src/lib/compile.ts';
import { modFiles } from '../src/lib/exporter.ts';
import { fpText } from '../src/lib/fingerprint.ts';
import { normalizeIndex, type GameIndex } from '../src/lib/gameindex.ts';
import { migrateMod, newConversation, newMod, uid, type Mod } from '../src/lib/model.ts';
import { checkRx, rxFiles, rxRecord, type RxFile } from '../src/lib/records.ts';
import { makeChange } from '../src/lib/types/recordedit.ts';
import { newItem, typeById } from '../src/lib/types/index.ts';
import { langFiles, LANGUAGES, modTexts } from '../src/lib/translations.ts';

let fails = 0, passes = 0;
function ok(cond: unknown, what: string) { if (cond) passes++; else { fails++; console.error('FAIL ' + what); } }

const PACK = 'StoryPack_Rizia';
const DECISION = { Id: '0xD1', IsWIP: false, Notes: '', StoryPacks: [PACK], NameInDatabase: 'Turn01_Decision_Party',
  DecisionProperties: { Title: 'The party', Description: 'How big?', Options: [
    { Text: 'Small', Condition: '', Instruction: 'RiziaDLC.Small = true;' },
    { Text: 'Big', Condition: 'RiziaDLC.Budget > 2', Instruction: 'RiziaDLC.Budget -= 1' }] } };
const rx: RxFile = checkRx({
  stamp: 'Suzerain 4.0|db 1|runtime 0.3.0|index 1', format: 1, pack: PACK, enums: {},
  files: [{ file: 'DecisionData', fields: { DecisionProperties: 'object', 'DecisionProperties.Title': 'text', 'DecisionProperties.Description': 'text', 'DecisionProperties.Options': 'list',
    'DecisionProperties.Options.*': 'object', 'DecisionProperties.Options.*.Text': 'text', 'DecisionProperties.Options.*.Condition': 'rule', 'DecisionProperties.Options.*.Instruction': 'lua' }, records: [DECISION] }],
});
rxFiles[PACK] = rx;
const ix: GameIndex = normalizeIndex({
  stamp: 'Suzerain 4.0|db 1|runtime 0.3.0|index 10', gameVersion: '4.0', format: 10,
  flowRoots: [{ id: '0xR', name: 'Rizia' }],
  storypacks: [{ NameInDatabase: PACK, DisplayName: 'Rizia', RootContainer: '0xR', VariableSets: ['RiziaDLC'], EntityPathPrefix: 'Rizia' }],
  variables: [{ name: 'RiziaDLC.Small', type: 'Boolean', value: 'False' }, { name: 'RiziaDLC.Budget', type: 'Integer', value: '5' }],
  entities: { DecisionData: [{ id: '0xD1', name: DECISION.NameInDatabase, packs: [PACK] }], CharacterData: [{ id: '0xC1', name: 'Hugo', title: 'Hugo Toras', packs: [PACK] }, { id: '0xC0', name: 'Player_Romus', title: 'Romus', packs: [PACK], player: true }] },
  luaFunctions: [],
} as any);

const ch = (c: any) => makeChange(rxRecord(rx, 'DecisionData', DECISION.NameInDatabase), c);
function project(): Mod {
  const m = newMod(PACK); m.id = 'tr-test'; m.name = 'Translation test'; m.idSeed = 'ABCD';
  const c = newConversation('TrTest_Visit'); c.autoKey = false; c.title = 'A visit'; c.subtitle = 'Porte Drazon';
  c.body = [{ t: 'line', id: uid(), speaker: 'Hugo', text: 'Good evening, Your Majesty.' },
    { t: 'choice', id: uid(), options: [{ id: uid(), menu: 'Welcome, Uncle.', text: 'Welcome, Uncle.', cond: 'RiziaDLC.Budget > 1', effects: 'RiziaDLC.Small = true', body: [] }] }];
  m.conversations.push(c);
  const rec = newItem(m, typeById('recordedit')!, 'Party decision');
  Object.assign(rec, { file: 'DecisionData', record: DECISION.NameInDatabase, changes: [
    ch({ op: 'set', path: 'DecisionProperties.Title', value: 'The great party' }),
    ch({ op: 'set', path: 'DecisionProperties.Options.0.Text', value: 'A small one' }),
  ] });
  m.items.push(rec);
  const made = newItem(m, typeById('recordedit')!, 'Second party');
  Object.assign(made, { key: 'TrTest_Party2', autoKey: false, mode: 'new', file: 'DecisionData', record: DECISION.NameInDatabase, changes: [
    ch({ op: 'set', path: 'DecisionProperties.Title', value: 'Another party' }),
  ] });
  m.items.push(made);
  return m;
}

// Which texts are offered: the words a player reads, where they are.
{
  const m = project();
  const out = compile(m, ix);
  ok(out.errors.length === 0, 'the project builds: ' + out.errors.join(' / '));
  const texts = modTexts(m, out);
  const en = (s: string) => texts.filter(t => t.english === s);
  ok(en('Good evening, Your Majesty.').length === 1 && en('Good evening, Your Majesty.')[0].id?.startsWith('0xABCD') && en('Good evening, Your Majesty.')[0].group === 'A visit', 'a line of the mod: its node id, under its conversation');
  ok(en('Welcome, Uncle.').length === 1, 'an answer: once (its menu and words are the same English)');
  ok(en('A visit').length === 1 && en('Porte Drazon').length === 1, 'the conversation’s title and subtitle');
  const t = en('The great party')[0], o = en('A small one')[0];
  ok(t?.file === 'DecisionData' && t.name === DECISION.NameInDatabase && !t.id && t.group === 'Party decision', 'a game record the mod changes: by file and name, under the item’s title');
  ok(o?.field.endsWith('Options.0.Text'), 'a list element’s text: ' + o?.field);
  const a = en('Another party')[0];
  ok(a?.id === out.files.DecisionData.items.find((i: any) => i.NameInDatabase === 'TrTest_Party2')?.Id, 'a new record of the mod: by its own id');
  ok(!texts.some(x => /RiziaDLC|true|Budget/.test(x.english) || x.english === 'TrTest_Visit'), 'no rule, change or name in the database is offered: ' + texts.map(x => x.english).join(' | '));
  ok(!en('How big?').length && !en('Big').length, 'the game’s own texts the mod doesn’t write are not the mod’s to translate here');
}

// The lang files: by the English, matched as the runtime matches (its fingerprint), and what is no longer used.
{
  const m = project();
  m.lang = { Chinese: { 'Good evening, Your Majesty.': '晚上好，陛下。', 'The great party ': '盛大的派对', 'A small one': '', 'Gone text': '旧的' }, Czech: { 'Welcome, Uncle.': 'Vítej, strýčku.' } };
  const out = compile(m, ix);
  const zh = out.lang?.Chinese?.texts ?? [];
  ok(zh.length === 2, 'Chinese: two texts (an empty translation is none): ' + JSON.stringify(zh));
  const line = zh.find((x: any) => x.text === '晚上好，陛下。'), title = zh.find((x: any) => x.text === '盛大的派对');
  ok(line && line.id?.startsWith('0xABCD') && line.expect === fpText('Good evening, Your Majesty.') && line.field === 'Text', 'a line: id, field, the fingerprint of its English');
  ok(title && title.file === 'DecisionData' && title.name === DECISION.NameInDatabase && title.expect === fpText('The great party'), 'trailing spaces in the kept English don’t matter');
  ok(out.lang?.Czech?.texts.length === 1 && !out.lang?.Japanese, 'one file per language that has translations');
  ok(out.warnings.some(w => w.includes('1 Chinese (中文) translation is of a text your mod no longer has') && w.includes('Gone text')), 'an unused translation is a warning: ' + out.warnings.join(' / '));
  ok(out.manifest.requiresKit === '0.3.0' && out.requires?.because.some(b => b.includes('translations')), 'needs Story Kit 0.3.0 for translations: ' + JSON.stringify(out.requires));
  const files = modFiles(m, out);
  ok(typeof files['lang/Chinese.json'] === 'string' && JSON.parse(files['lang/Chinese.json'] as string).texts.length === 2 && files['lang/Czech.json'] && !files['lang/Japanese.json'], 'written as lang/<Language>.json');
  const { unused } = langFiles(m, modTexts(m, out));
  ok(JSON.stringify(unused) === JSON.stringify({ Chinese: ['Gone text'] }), 'unused: ' + JSON.stringify(unused));
}

// A mod without translations: no lang files, and nothing more needed than without the feature.
{
  const m = newMod(PACK); m.id = 'plain'; m.idSeed = '0001';
  const c = newConversation('Plain_A'); c.autoKey = false; c.title = 'Plain'; c.body = [{ t: 'line', id: uid(), speaker: 'Hugo', text: 'Hi.' }]; m.conversations.push(c);
  const out = compile(m, ix);
  ok(!out.lang && !Object.keys(modFiles(m, out)).some(f => f.startsWith('lang/')) && out.manifest.requiresKit === '0.1.0', 'none: ' + out.manifest.requiresKit);
  m.lang = { Chinese: { 'Not in the mod': 'x' } };
  const o2 = compile(m, ix);
  ok(!o2.lang && o2.manifest.requiresKit === '0.1.0' && o2.warnings.some(w => w.includes('no longer has')), 'only unused translations: no file, no newer kit, a warning');
}

// Older projects and hand-edited ones.
{
  const old = migrateMod(JSON.parse(JSON.stringify({ ...project(), lang: undefined })));
  ok(!('lang' in old) || old.lang === undefined, 'a project from before translations stays without them');
  const junk = migrateMod({ ...project(), lang: { Chinese: { a: 'ok', b: 5 }, Klingon: { a: 'b' }, Czech: 'x' } });
  ok(JSON.stringify(junk.lang) === JSON.stringify({ Chinese: { a: 'ok' } }), 'unknown languages and non-text translations are dropped: ' + JSON.stringify(junk.lang));
  const bad = migrateMod({ ...project(), lang: [1, 2] });
  ok(bad.lang === undefined, 'a list is no translation table');
  ok(LANGUAGES.map(l => l[0]).join(',') === 'Chinese,Japanese,Czech,BrazilianPortuguese', 'the runtime’s language names (Localisation.Languages)');
}

// A game line rewritten by a conversation edit, and the lines an edit adds: as the compile writes them.
{
  const m = newMod(PACK); m.id = 'ce'; m.idSeed = '0002';
  m.items.push({ id: 'e1', type: 'convedit', key: 'Ce_Edit', title: 'Coronation edit', conversation: 'Turn01_Start_Coronation', edits: [], only: '' });
  const out = { files: { _ConversationEdits: { items: [
    { op: 'replaceText', conversation: 'Turn01_Start_Coronation', anchor: '0xA1', text: 'Rewritten line.', menuText: 'Rewritten answer.' },
    { op: 'insertAfter', conversation: 'Turn01_Start_Coronation', anchor: '0xA2', nodes: [{ $type: 'FlowDialogueFragment', Id: '0x0002AAAA', Text: 'A new line.' }, { $type: 'FlowInstruction', Id: '0x0002BBBB', Expression: 'X = 1' }] },
  ] } }, graphs: {} };
  const texts = modTexts(m, out as any);
  ok(texts.length === 3 && texts.every(t => t.group === 'Coronation edit'), 'three texts under the edit: ' + JSON.stringify(texts));
  ok(texts.some(t => t.id === '0xA1' && t.field === 'Text' && t.english === 'Rewritten line.') && texts.some(t => t.id === '0xA1' && t.field === 'MenuText')
     && texts.some(t => t.id === '0x0002AAAA' && t.english === 'A new line.'), 'the game line by its own id; the new line by its id');
}

console.log(`${passes} passed, ${fails} failed`);
if (fails) process.exit(1);
