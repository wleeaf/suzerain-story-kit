// node --experimental-strip-types tests/openmod.test.ts — opening a mod again from its zip, its folder or its project
// file (src/lib/openmod.ts), pictures included.
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { modFileNames, modFiles } from '../src/lib/exporter.ts';
import { zip } from '../src/lib/zip.ts';
import { addImage } from '../src/lib/images.ts';
import { newMod, newConversation, migrateMod, keyFor } from '../src/lib/model.ts';
import { Builder } from '../src/lib/builder.ts';
import { readZip, cameWithFiles, modFromFiles, modFromPick, noteHandFiles, parseProject, OpenError, type Picked } from '../src/lib/openmod.ts';
import '../src/lib/types/index.ts';

let fails = 0, passes = 0;
function ok(cond: unknown, what: string) { if (cond) passes++; else { fails++; console.error('FAIL ' + what); } }
async function throwsOpen(p: Promise<unknown>, has: string, what: string) {
  try { await p; ok(false, what + ' (no error)'); }
  catch (e: any) { ok(e instanceof OpenError && e.message.includes(has), `${what}: ${e?.message}`); }
}

// a mod with a conversation and a picture, exported as the editor exports it
const mod = newMod('StoryPack_Rizia');
mod.name = 'Picture test'; mod.id = 'picture-test';
mod.conversations.push({ ...newConversation(keyFor(mod, 'Hugo visits')), title: 'Hugo visits' });
const png = new Uint8Array(readFileSync(new URL('./art/havas_bridge.png', import.meta.url)));
const imgName = addImage(mod, 'havas bridge.png', png);
const out = { manifest: { id: mod.id }, files: {}, kit: {}, images: Object.fromEntries(mod.images.map(i => [i.name, i.data])) } as any;
const files = modFiles(mod, out);
const expect = JSON.stringify(migrateMod(JSON.parse(JSON.stringify(mod))));
ok(JSON.parse(files['project.modkit.json'] as string).images[0].data.length > 1000, 'the exported project file carries the picture');

// the worker's copy (what the download is made from) keeps the pictures' files
{
  const b = new Builder();
  const { conversations, items, images, variables, ...top } = mod;
  b.apply({ t: 'load', lists: { conversations, items }, uids: { conversations: conversations.map((_, i) => i + 1), items: [] } });
  b.apply({ t: 'top', value: { ...top, variables: undefined, images: undefined }, keys: Object.keys(mod) });
  b.apply({ t: 'whole', key: 'variables', value: variables });
  b.apply({ t: 'whole', key: 'images', value: images });
  ok(b.project()?.images[0].data === mod.images[0].data, 'the download\'s project has the picture\'s file');
}

const zipBytes = async (f: Record<string, string | Uint8Array>) => new Uint8Array(await zip(f).arrayBuffer());
const under = (prefix: string, f: Record<string, string | Uint8Array>) => Object.fromEntries(Object.entries(f).map(([k, v]) => [prefix + k, v]));

// the zip as downloaded from Write
{
  const m = await modFromFiles(await readZip(await zipBytes(under(`${mod.id}/`, files))), 'zip');
  ok(JSON.stringify(m) === expect, 'zip: the same project, picture included');
  ok(m.images[0].name === imgName && m.images[0].data === mod.images[0].data, 'zip: the picture');
}
// a project file without the picture's file: taken from the images folder beside it
{
  const bare = { ...files, 'project.modkit.json': JSON.stringify({ ...mod, images: mod.images.map(i => ({ ...i, data: '' })) }) };
  const m = await modFromFiles(await readZip(await zipBytes(under('StoryMods/picture-test/', bare))), 'zip');
  ok(m.images[0].data === mod.images[0].data, 'a picture missing from the project file comes from images/');
}
// a zip made by another program (deflated), and the release layout (StoryMods/<mod>/)
{
  const dir = mkdtempSync(join(tmpdir(), 'openmod-'));
  try {
    const zp = join(dir, 'm.zip');
    writeFileSync(join(dir, 'p.json'), files['project.modkit.json'] as string);
    execFileSync('python3', ['-I', '-c', `import zipfile,sys
z = zipfile.ZipFile(sys.argv[1], 'w', zipfile.ZIP_DEFLATED)
z.writestr('StoryMods/picture-test/project.modkit.json', open(sys.argv[2]).read())
z.writestr('README.txt', 'hello')
z.close()`, zp, join(dir, 'p.json')]);
    const m = await modFromFiles(await readZip(new Uint8Array(readFileSync(zp))), 'zip');
    ok(JSON.stringify(m) === expect, 'a deflated zip, mod one folder down: the same project');
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

// a folder (as a folder picker gives it: paths under the folder's name)
{
  const picked: Picked[] = Object.entries(files).map(([k, v]) => ({ path: `picture-test/${k}`, read: async () => (typeof v === 'string' ? new TextEncoder().encode(v) : v) }));
  ok(JSON.stringify(await modFromFiles(picked, 'folder')) === expect, 'folder: the same project');
  const two = [...picked, ...picked.map(f => ({ ...f, path: f.path.replace('picture-test/', 'other/') }))].map(f => ({ ...f, path: 'StoryMods/' + f.path }));
  await throwsOpen(modFromFiles(two, 'folder'), 'several mods (picture-test, other)', 'StoryMods itself: says to pick one mod');
  await throwsOpen(modFromFiles([{ path: 'x/readme.txt', read: async () => new Uint8Array() }], 'folder'), 'no project.modkit.json', 'a folder without a project');
}
// files beside the project's own that it doesn't make: noted, so the writer knows the download doesn't hold them
{
  const built = { ...out, files: { NewsData: { items: [] } }, kit: { MapPlace: { items: [] } } };
  const mine = modFiles(mod, built), extra = { 'data/BillData.json': '{"items":[]}', 'images/crest.png': png, 'lang/Czech.json': '{}', 'data/.old.json': '{}', 'README.md': 'x' };
  const open = async (f: Record<string, string | Uint8Array>, what: 'zip' | 'folder') => {
    const m = await modFromFiles(await readZip(await zipBytes(under('picture-test/', f))), what);
    return m;
  };
  ok(modFileNames(built).join() === Object.keys(mine).filter(k => k.includes('/')).join(), 'the names of the files a mod builds to: ' + modFileNames(built));
  const own = await open(mine, 'folder');
  ok(cameWithFiles(own), 'its folder has data to look at');
  noteHandFiles(own, modFileNames(built));
  ok(own.handFiles === undefined, 'a folder with only the project’s own files: nothing to note');
  const m = await open({ ...mine, ...extra }, 'folder');
  noteHandFiles(m, modFileNames(built));
  ok(JSON.stringify(m.handFiles) === '["data/BillData.json","images/crest.png","lang/Czech.json"]', 'files added by hand are noted: ' + JSON.stringify(m.handFiles));
  const blind = await open({ ...mine, ...extra }, 'folder');
  noteHandFiles(blind, null);
  ok(JSON.stringify(blind.handFiles) === '["images/crest.png"]', 'without the game index, those that are surely not the project’s: ' + JSON.stringify(blind.handFiles));
  // the note goes along in the project file: kept from a zip (it holds none of them), checked against a folder
  const noted = { ...mine, 'project.modkit.json': JSON.stringify({ ...mod, handFiles: ['data/BillData.json', 'data/NewsData.json'] }) };
  const z = await open(noted, 'zip'), f = await open(noted, 'folder');
  noteHandFiles(z, modFileNames(built)); noteHandFiles(f, modFileNames(built));
  ok(z.handFiles?.length === 2 && JSON.stringify(f.handFiles) === '["data/NewsData.json"]', 'an older note: kept from a zip, and what is still there from a folder: ' + JSON.stringify([z.handFiles, f.handFiles]));
}
// the picked file itself: a zip or the project file (File objects as the browser gives them)
{
  const z = new File([await zipBytes(under('picture-test/', files))], 'picture-test-0.1.0.zip');
  ok(JSON.stringify(await modFromPick([z])) === expect, 'picked zip');
  ok(JSON.stringify(await modFromPick([new File([files['project.modkit.json'] as string], 'project.modkit.json')])) === expect, 'picked project file');
  await throwsOpen(modFromPick([new File(['{"hello": 1}'], 'game-index.json')]), 'isn’t a Story Kit project', 'another JSON file');
  await throwsOpen(modFromPick([new File([await zipBytes({ 'a.txt': 'x' })], 'other.zip')]), 'has no project.modkit.json', 'a zip without a project');
  await throwsOpen(modFromPick([new File([new Uint8Array([0x50, 0x4b, 3, 4, 9, 9])], 'cut.zip')]), 'cut short', 'a broken zip');
  ok((() => { try { parseProject('nope'); return false; } catch (e) { return e instanceof OpenError; } })(), 'text that isn\'t JSON');
}

console.log(`openmod: ${passes} passed, ${fails} failed`);
if (fails) process.exit(1);
