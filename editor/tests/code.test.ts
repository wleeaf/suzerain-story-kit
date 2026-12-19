// node --experimental-strip-types tests/code.test.ts — a story mod's C# (src/lib/code.ts): carried in the project,
// written to code/<path> in the download, read back when the mod is opened (files on disk win), mod.json's "api" and
// "requiresKit", and the checks the editor makes without a compiler.
import { compile } from '../src/lib/compile.ts';
import { modFiles } from '../src/lib/exporter.ts';
import { normalizeIndex, type GameIndex } from '../src/lib/gameindex.ts';
import { migrateMod, newConversation, newMod, uid, folderTies, type Mod } from '../src/lib/model.ts';
import { modFromFiles, readZip, OpenError } from '../src/lib/openmod.ts';
import { zip } from '../src/lib/zip.ts';
import { checkCode, classFor, classesIn, cleanCodePath, codeSourcePath, codeTemplate, isCodeDll, newCodePath, pathProblem, renameClass, scanCs } from '../src/lib/code.ts';
import '../src/lib/types/index.ts';

let fails = 0, passes = 0;
function ok(cond: unknown, what: string) { if (cond) passes++; else { fails++; console.error('FAIL ' + what); } }

const PACK = 'StoryPack_Rizia';
function project(): Mod {
  const m = newMod(PACK); m.id = 'early-loan'; m.name = 'Early loan'; m.idSeed = 'C0DE';
  const c = newConversation('EarlyLoan_Visit'); c.autoKey = false; c.title = 'A visit'; c.subtitle = 'Porte Drazon';
  c.body = [{ t: 'line', id: uid(), speaker: 'Hugo', text: 'A loan, Mr. President?' }];
  m.conversations.push(c);
  return m;
}
const LOAN = `public class Loan : StoryCode
{
    public override void Start()
    {
        Story.DecisionFinished += d => { if (d.Is("EarlyLoan_Offer") && d.Chose(0)) Vars.Add("EarlyLoan.Debt", 50); };
    }
}
`;
const HELPER = `static class Helper
{
    public static string Money(int n) => $"{n:N0} {(n == 1 ? "bill" : "bills")} {{not a hole}}";
}
`;

// --- the model ---
{
  ok(newMod().code === undefined, 'a new project has no code field');
  const m = migrateMod({ ...project(), code: [{ path: '\\code\\sub\\Helper.cs', text: HELPER }, { path: 'X.cs' }, null, { text: 'no path' }], codeDlls: ['Lib.dll', 3] });
  ok(m.code!.length === 2 && m.code![0].path === 'sub/Helper.cs' && m.code![1].text === '', 'migration: paths tidied, a missing text is empty, broken entries dropped: ' + JSON.stringify(m.code));
  ok(JSON.stringify(m.codeDlls) === '["Lib.dll"]', 'migration: the DLL note keeps names only');
  const old = migrateMod(JSON.parse(JSON.stringify(project())));
  ok(!('code' in old) && !('codeDlls' in old), 'an older project gets no code field');
  ok(cleanCodePath(' code/../a//b/./C.cs ') === 'a/b/C.cs' && cleanCodePath('/Loan.cs') === 'Loan.cs', 'cleanCodePath');
  const t = project(); t.code = [{ path: 'Loan.cs', text: LOAN }];
  ok(folderTies(t).memory.includes('EarlyLoan.Debt'), 'a memory item named in code ties the folder name');
}

// --- export, and opening the mod again ---
const ix: GameIndex = normalizeIndex({
  stamp: 'Suzerain 4.0|db 1|runtime 0.3.0|index 10', gameVersion: '4.0', format: 10,
  flowRoots: [{ id: '0xR', name: 'Rizia' }],
  storypacks: [{ NameInDatabase: PACK, DisplayName: 'Rizia', RootContainer: '0xR', VariableSets: ['RiziaDLC'], EntityPathPrefix: 'Rizia' }],
  variables: [{ name: 'RiziaDLC.Small', type: 'Boolean', value: 'False' }],
  entities: { CharacterData: [{ id: '0xC1', name: 'Hugo', title: 'Hugo Toras', packs: [PACK] }, { id: '0xC0', name: 'Player_Romus', title: 'Romus', packs: [PACK], player: true }] },
} as any);
const zipBytes = async (f: Record<string, string | Uint8Array>) => new Uint8Array(await zip(f).arrayBuffer());
const under = (prefix: string, f: Record<string, string | Uint8Array>) => Object.fromEntries(Object.entries(f).map(([k, v]) => [prefix + k, v]));
const enc = (s: string) => new TextEncoder().encode(s);
{
  const m = project();
  m.code = [{ path: 'Loan.cs', text: LOAN }, { path: 'sub/Helper.cs', text: HELPER }];
  const out = compile(m, ix);
  ok(out.errors.length === 0, 'a mod with code builds: ' + out.errors.join(' / '));
  ok(out.manifest.api === 1, 'mod.json says "api": 1');
  ok(out.manifest.requiresKit === '0.4.0' && out.requires?.because.includes('C# code'), 'a mod with code needs Story Kit 0.4.0: ' + JSON.stringify(out.requires));
  ok(!out.problems.some(p => p.code !== undefined), 'good code has no problems: ' + out.problems.filter(p => p.code !== undefined).map(p => p.text).join(' / '));
  const files = modFiles(m, out);
  ok(files['code/Loan.cs'] === LOAN && files['code/sub/Helper.cs'] === HELPER, 'the files go into the mod as code/<path>');
  ok(JSON.parse(files['project.modkit.json'] as string).code.length === 2, 'the project file carries the code too');
  ok(JSON.parse(files['mod.json'] as string).api === 1, 'mod.json in the download has "api": 1');

  // the zip as downloaded, opened again
  const again = await modFromFiles(await readZip(await zipBytes(under('early-loan/', files))), 'zip');
  ok(JSON.stringify(again.code) === JSON.stringify(m.code), 'zip: the code comes back as it was');
  ok(again.codeDlls === undefined, 'zip: no DLL note when there are none');

  // the folder in StoryMods, where a developer changed a file, added one and has a library, a build folder and a dot file
  const changed = LOAN.replace('50', '75');
  const folder: Record<string, string | Uint8Array> = {
    ...files,
    'code/Loan.cs': '﻿' + changed.replace(/\n/g, '\r\n'),
    'code/New.cs': 'class New : StoryCode {}',
    'code/Newtonsoft.Json.dll': new Uint8Array([77, 90]),
    'code/sub/Ignored.dll': new Uint8Array([77, 90]),
    'code/obj/Debug/Gen.cs': 'class Gen {}',
    'code/.vscode/x.cs': 'class X {}',
    'code/notes.txt': 'not code',
  };
  const picked = Object.entries(folder).map(([path, v]) => ({ path: `early-loan/${path}`, read: async () => typeof v === 'string' ? enc(v) : v }));
  const fromDisk = await modFromFiles(picked, 'folder');
  const byPath = Object.fromEntries((fromDisk.code ?? []).map(f => [f.path, f.text]));
  ok(byPath['Loan.cs'] === changed, 'folder: a file on disk wins over the project\'s copy (BOM and CRLF read as plain text)');
  ok(byPath['New.cs'] === 'class New : StoryCode {}', 'folder: a file only on disk is added');
  ok(byPath['sub/Helper.cs'] === HELPER, 'folder: a file in a subfolder is read');
  ok(!('obj/Debug/Gen.cs' in byPath) && !('.vscode/x.cs' in byPath) && fromDisk.code!.length === 3, 'folder: bin, obj and dot folders are skipped as the game skips them: ' + Object.keys(byPath));
  ok(JSON.stringify(fromDisk.codeDlls) === '["Newtonsoft.Json.dll"]', 'folder: the library DLL is noted (not one in a subfolder): ' + JSON.stringify(fromDisk.codeDlls));

  // files only in the project stay; a path that differs only in case is the same file
  const partial = picked.filter(p => !p.path.includes('sub/Helper.cs')).map(p => p.path.endsWith('code/Loan.cs') ? { ...p, path: 'early-loan/code/LOAN.cs' } : p);
  const mixed = await modFromFiles(partial, 'folder');
  ok(mixed.code!.some(f => f.path === 'sub/Helper.cs' && f.text === HELPER), 'a file only in the project stays');
  ok(mixed.code!.filter(f => f.path.toLowerCase() === 'loan.cs').length === 1 && mixed.code!.find(f => f.path === 'LOAN.cs')?.text === changed, 'a file whose name differs only in case replaces the project\'s copy');

  // the project file alone keeps its code and its DLL note
  const proj = JSON.parse(modFiles(fromDisk, compile(fromDisk, ix))['project.modkit.json'] as string);
  ok(proj.code.length === 3 && proj.codeDlls[0] === 'Newtonsoft.Json.dll', 'the project file keeps the code and the DLL note');
  const reopened = await modFromFiles([{ path: 'project.modkit.json', read: async () => enc(JSON.stringify(proj)) }], 'folder');
  ok(reopened.codeDlls?.[0] === 'Newtonsoft.Json.dll' && reopened.code!.length === 3, 'a folder without the DLLs keeps the note the project had');

  // a mod without code: no api, no code folder, nothing needed for it
  const plain = compile(project(), ix);
  ok(plain.manifest.api === undefined && !plain.requires?.because.includes('C# code') && !Object.keys(modFiles(project(), plain)).some(k => k.startsWith('code/')), 'a mod without code needs nothing for it');
  ok(compile(project(), ix).manifest.requiresKit === '0.1.0', 'and needs only the first kit');
}

// --- the checks ---
{
  ok(scanCs(LOAN).brace === null && scanCs(HELPER).brace === null, 'balanced files have no brace problem');
  const extra = scanCs('class A\n{\n}\n}\n');
  ok(extra.brace?.kind === 'extra' && extra.brace.line === 4, 'an extra } is found on its line: ' + JSON.stringify(extra.brace));
  const unclosed = scanCs('class A\n{\n    void B()\n    {\n}\n');
  ok(unclosed.brace?.kind === 'unclosed' && unclosed.brace.line === 2, 'the { left open is named (the } closes the one before it): ' + JSON.stringify(unclosed.brace));
  ok(scanCs('var s = "{"; // }\n/* { */ char c = \'{\';').brace === null, 'braces in strings, comments and characters don\'t count');
  ok(scanCs('var s = @"a ""{"" b"; var t = $"{x} and {{";').brace === null, 'verbatim and interpolated strings');
  ok(scanCs('var s = $"{(a ? "x" : "y")}"; var r = """ { """;').brace === null, 'a string inside an interpolation hole, and a raw string');
  ok(scanCs('var s = $"{new int[] { 1 }.Length}";').brace === null, 'braces inside a hole count and close');
  ok(scanCs('/* never closed\nclass A {}').open?.what === 'comment', 'a comment that never ends');
  ok(scanCs('var s = "open\nclass A {}').open?.what === 'string', 'a string that runs to the end of its line');
  ok(scanCs('var s = "a\\"{";').brace === null, 'an escaped quote');

  const cls = classesIn(scanCs('public abstract class Base : StoryKit.StoryCode {}\npublic sealed class Real : Base, IDisposable {}\nclass G<T> where T : class {}').code);
  ok(cls.length === 3 && cls[0].abstract && cls[0].bases[0] === 'StoryCode' && JSON.stringify(cls[1].bases) === '["Base","IDisposable"]' && cls[2].name === 'G', 'classes and their bases: ' + JSON.stringify(cls));

  const none = checkCode([{ path: 'Helper.cs', text: HELPER }]);
  ok(none.some(c => /derives from StoryCode/.test(c.text) && c.path === undefined), 'no StoryCode class: warned');
  ok(!checkCode([{ path: 'Helper.cs', text: HELPER }], ['Prebuilt.dll']).some(c => /StoryCode/.test(c.text)), 'unless a DLL may hold the classes');
  ok(!checkCode([{ path: 'A.cs', text: 'abstract class B : StoryCode {}\nclass C : B {}' }]).some(c => /StoryCode/.test(c.text)), 'a class through an abstract class of the mod runs');
  ok(checkCode([{ path: 'A.cs', text: 'abstract class B : StoryCode {}' }]).some(c => /StoryCode/.test(c.text)), 'an abstract class alone runs nothing');
  ok(checkCode([{ path: 'A.cs', text: '// class A : StoryCode {}' }]).some(c => /StoryCode/.test(c.text)), 'a class in a comment doesn\'t count');
  const dup = checkCode([{ path: 'Loan.cs', text: LOAN }, { path: 'loan.cs', text: LOAN }]);
  ok(dup.some(c => c.level === 'error' && /Two code files/.test(c.text)), 'two files with one path (without case) are an error');
  ok(checkCode([{ path: 'Loan.txt', text: LOAN }]).some(c => /ends in \.cs/.test(c.text)), 'a path that isn\'t .cs is warned');
  ok(checkCode([{ path: 'bin/Loan.cs', text: LOAN }]).some(c => /bin or obj/.test(c.text)), 'a file the game skips is warned');
  const br = checkCode([{ path: 'Loan.cs', text: LOAN + '}\n' }]);
  ok(br.some(c => c.line === 8 && /closes nothing/.test(c.text)), 'an extra brace is warned with its line: ' + JSON.stringify(br));

  // a mod with a problem in its code: the compile lists it, linked to the file
  const m = project(); m.code = [{ path: 'Loan.cs', text: LOAN.replace(/}\n$/, '') }];
  const out = compile(m, ix);
  ok(out.problems.some(p => p.code === 'Loan.cs' && p.level === 'warning' && /never closed/.test(p.text)), 'the compile lists the code\'s problems: ' + JSON.stringify(out.problems));
}

// --- names and the template ---
{
  ok(pathProblem('Loan.cs', ['loan.CS']) !== '' && pathProblem('Loan', []) !== '' && pathProblem('a:b.cs', []) !== '' && pathProblem('sub/Loan.cs', ['Loan.cs']) === '', 'pathProblem');
  ok(classFor('sub/early loan.cs') === 'EarlyLoan' && classFor('3d.cs') === 'Code3d', 'classFor');
  const t = codeTemplate('Loan.cs');
  ok(/public class Loan : StoryCode/.test(t) && /public override void Start\(\)/.test(t) && /Story\.TurnStarted \+=/.test(t), 'the template: a StoryCode class named after the file whose Start subscribes to an event');
  ok(checkCode([{ path: 'Loan.cs', text: t }]).length === 0, 'the template passes the checks');
  ok(renameClass(t, 'Loan.cs', 'sub/Debt.cs').includes('public class Debt : StoryCode') && renameClass('class Other {}', 'Loan.cs', 'Debt.cs') === 'class Other {}', 'renaming a file renames its class when it had the file\'s name');
  const m = project();
  ok(newCodePath(m) === 'EarlyLoan.cs', 'a new file is named after the mod');
  m.code = [{ path: 'earlyloan.cs', text: '' }];
  ok(newCodePath(m) === 'EarlyLoan2.cs', 'then numbered');
  ok(codeSourcePath('code/a/B.cs') === 'a/B.cs' && codeSourcePath('code/obj/B.cs') === null && codeSourcePath('data/B.cs') === null && codeSourcePath('code/B.CS') === 'B.CS', 'codeSourcePath');
  ok(isCodeDll('code/A.dll') && !isCodeDll('code/sub/A.dll') && !isCodeDll('code/.A.dll'), 'isCodeDll');
}

// --- a mod made without the editor: mod.json and code/, no project file ---
{
  const at = (prefix: string, f: Record<string, string | Uint8Array>) => Object.entries(f).map(([path, v]) => ({ path: prefix + path, read: async () => typeof v === 'string' ? enc(v) : v }));
  const manifest = JSON.stringify({ id: 'more-decree-slots', name: 'More Decree Slots', version: '1.2.0', format: 1, api: 1, requiresKit: '0.4.0', description: 'More slots.' });
  const slots = 'public class MoreDecreeSlots : StoryCode { public override void Start() {} }\n';
  const m = await modFromFiles(at('more-decree-slots/', { 'mod.json': '\uFEFF' + manifest, 'code/MoreDecreeSlots.cs': slots, 'code/Lib.dll': new Uint8Array([77, 90]), 'README.md': '# hi' }), 'folder', 'StoryPack_Main');
  ok(m.id === 'more-decree-slots' && m.name === 'More Decree Slots' && m.version === '1.2.0' && m.description === 'More slots.', 'mod.json: id, name, version, description: ' + JSON.stringify([m.id, m.name, m.version]));
  ok(m.pack === 'StoryPack_Main', 'without a pack in its files, the story the editor would pick: ' + m.pack);
  ok(m.code?.length === 1 && m.code[0].text === slots && JSON.stringify(m.codeDlls) === '["Lib.dll"]', 'its code and the DLL note');
  ok(m.handFiles === undefined && m.conversations.length === 0 && m.items.length === 0 && /^[0-9A-F]{4}$/.test(m.idSeed), 'nothing hand-written to note; a fresh project otherwise');
  // a zip, with data/ written by hand: the story from its _StoryPacks.json, the data noted
  const loanFiles = { 'mod.json': JSON.stringify({ id: 'early-loan', name: 'Early Loan', version: '1.0.0', format: 1 }), 'code/EarlyLoan.cs': LOAN,
    'data/_StoryPacks.json': JSON.stringify({ items: [{ NameInDatabase: 'StoryPack_Main', $patch: true }] }), 'data/DecisionData.json': '{"items":[]}', 'data/_Variables.json': '{"items":[]}' };
  const loan = await modFromFiles(await readZip(await zipBytes(under('early-loan/', loanFiles))), 'zip', 'StoryPack_Rizia');
  ok(loan.pack === 'StoryPack_Main', 'the story its data adds to: ' + loan.pack);
  ok(JSON.stringify(loan.handFiles) === '["data/DecisionData.json","data/_StoryPacks.json","data/_Variables.json"]', 'its hand-written data is noted: ' + JSON.stringify(loan.handFiles));
  // the download holds none of it, and says when it would replace a hand-written file
  loan.pack = PACK;   // (the test's game index has Rizia only)
  const out = compile(loan, ix);
  const files = modFiles(loan, out);
  ok(!Object.keys(files).some(k => k.startsWith('data/')) && files['code/EarlyLoan.cs'] === LOAN, 'the download carries the code and none of the hand-written data');
  ok(!out.errors.some(e => /written by hand/.test(e)), 'no clash while the editor writes no data');
  loan.variables.push({ name: 'EarlyLoan.Taken', type: 'Boolean', value: 'False', description: '' });
  const clash = compile(loan, ix);
  ok(clash.errors.some(e => /data\/_Variables\.json/.test(e) && /written by hand/.test(e)), 'a download that would replace a hand-written file is an error: ' + clash.errors.join(' / '));
  ok(JSON.parse(modFiles(loan, out)['project.modkit.json'] as string).handFiles.length === 3, 'the project file keeps the note');
  ok(migrateMod(JSON.parse(JSON.stringify({ ...loan, handFiles: ['data/a.json', 4] }))).handFiles!.length === 1, 'migration keeps the note\'s names');
  // neither a project file nor a mod.json: the error as before; a mod.json that isn't JSON: said so
  try { await modFromFiles(at('x/', { 'code/A.cs': 'class A {}' }), 'folder'); ok(false, 'no mod.json: an error'); }
  catch (e: any) { ok(e instanceof OpenError && /no project\.modkit\.json/.test(e.message), 'neither file: the old error: ' + e?.message); }
  try { await modFromFiles(at('x/', { 'mod.json': '{ nope' }), 'folder'); ok(false, 'bad mod.json: an error'); }
  catch (e: any) { ok(e instanceof OpenError && /isn’t JSON/.test(e.message), 'a broken mod.json: ' + e?.message); }
  // a project file wins over mod.json
  const proj = project(); proj.code = [{ path: 'Loan.cs', text: LOAN }];
  const both = await modFromFiles(at('early-loan/', modFiles(proj, compile(proj, ix))), 'folder');
  ok(both.conversations.length === 1 && both.handFiles === undefined, 'with a project file, the project opens as before');
}

console.log(`code: ${passes} passed, ${fails} failed`);
if (fails) process.exit(1);
