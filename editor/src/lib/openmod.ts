// Opening a mod again from what the writer has of it: its zip as downloaded, its folder (in StoryMods, say), or the
// project file inside them (project.modkit.json). The project file holds the whole project, pictures included; a
// picture it lacks is taken from the mod's images folder, and its music and sounds from its audio folder. Its C# is read
// from its code folder: a file there wins over the project's copy (a developer may have changed it in another editor).
import { migrateMod, newMod, type Mod } from './model.ts';
import { toBase64 } from './images.ts';
import { codeSourcePath, isCodeDll } from './code.ts';

export const PROJECT_FILE = 'project.modkit.json';

/** Whether a parsed JSON value is a Story Kit project. */
export const isProject = (m: any) => !!m && m.format === 1 && Array.isArray(m.conversations) && Array.isArray(m.variables ?? []) && Array.isArray(m.items ?? [])
  && ['id', 'name', 'version', 'description', 'pack', 'idSeed'].every(k => m[k] === undefined || typeof m[k] === 'string')
  && m.conversations.every((c: any) => c && typeof c.key === 'string' && Array.isArray(c.body))
  && (m.variables ?? []).every((v: any) => v && typeof v.name === 'string');

/** A file of what was picked: its path (inside the zip or the folder) and how to read it. */
export interface Picked { path: string; read: () => Promise<Uint8Array> }

/** The files of a zip (stored or deflated entries; folders left out). */
export async function readZip(bytes: Uint8Array): Promise<Picked[]> {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  // the end of the central directory: its signature, searched from the end (a comment may follow it)
  let end = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 22 - 0xffff); i--) if (dv.getUint32(i, true) === 0x06054b50) { end = i; break; }
  if (end < 0) throw new OpenError('That file isn’t a zip, or it is cut short (a download that didn’t finish?).');
  const count = dv.getUint16(end + 10, true);
  let at = dv.getUint32(end + 16, true);
  const dec = new TextDecoder();
  const out: Picked[] = [];
  for (let n = 0; n < count; n++) {
    if (dv.getUint32(at, true) !== 0x02014b50) throw new OpenError('That zip is damaged: its list of files can’t be read.');
    const method = dv.getUint16(at + 10, true), size = dv.getUint32(at + 20, true);
    const nameLen = dv.getUint16(at + 28, true), extraLen = dv.getUint16(at + 30, true), commentLen = dv.getUint16(at + 32, true);
    const local = dv.getUint32(at + 42, true);
    const path = dec.decode(bytes.subarray(at + 46, at + 46 + nameLen)).replace(/\\/g, '/');
    at += 46 + nameLen + extraLen + commentLen;
    if (path.endsWith('/')) continue;
    const start = local + 30 + dv.getUint16(local + 26, true) + dv.getUint16(local + 28, true);
    const data = bytes.subarray(start, start + size);
    out.push({
      path,
      read: async () => {
        if (method === 0) return data;
        if (method === 8 && typeof DecompressionStream === 'function') {
          const s = new Blob([data as BlobPart]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
          return new Uint8Array(await new Response(s).arrayBuffer());
        }
        throw new OpenError('That zip is packed in a way this browser can’t open. Unzip it first, then open its folder or the project.modkit.json inside it.');
      },
    });
  }
  return out;
}

/** A problem with what was picked, in words for the writer. */
export class OpenError extends Error {}

const NOT_A_PROJECT = 'That isn’t a Story Kit project. Pick your mod’s zip as you downloaded it, its folder (in StoryMods in the game folder), or the project.modkit.json inside them.';

/** The project among the files of a zip or a folder: the project file nearest the top, its pictures filled in. A mod
 *  without one (a mod.json and code written by hand) becomes a new project with its code (modFromManifest); `pack` is
 *  the story such a project gets when its files don't say. */
export async function modFromFiles(files: Picked[], what: 'zip' | 'folder', pack?: string): Promise<Mod> {
  const projects = files.filter(f => f.path === PROJECT_FILE || f.path.endsWith('/' + PROJECT_FILE));
  if (!projects.length && files.some(isManifest)) return modFromManifest(files, what, pack);
  if (!projects.length) throw new OpenError(what === 'zip'
    ? 'That zip has no project.modkit.json, so it isn’t a mod made with the Story Kit. Pick the zip you downloaded from Write, or your mod’s folder in StoryMods.'
    : 'That folder has no project.modkit.json. Pick your mod’s own folder (for example StoryMods/my-mod), not the folder around it.');
  const depth = (p: string) => p.split('/').length;
  const top = Math.min(...projects.map(f => depth(f.path)));
  const atTop = projects.filter(f => depth(f.path) === top);
  if (atTop.length > 1) {
    const names = atTop.map(f => f.path.split('/').slice(-2, -1)[0] || f.path).join(', ');
    throw new OpenError(`That ${what} holds several mods (${names}). Pick the folder of the one you want.`);
  }
  const pf = atTop[0];
  const mod = parseProject(new TextDecoder().decode(await pf.read()));
  // pictures the project file lacks: from the mod's images folder beside it
  const dir = pf.path.slice(0, pf.path.length - PROJECT_FILE.length);
  for (const img of mod.images ?? []) {
    if (img.data) continue;
    const f = files.find(x => x.path === `${dir}images/${img.name}.png`);
    if (f) img.data = toBase64(await f.read());
  }
  // music and sounds: from the mod's audio folder (the project file carries only their names)
  for (const a of mod.audio ?? []) {
    if (a.data) continue;
    const f = files.find(x => x.path === `${dir}audio/${a.name}.${a.ext}`);
    if (f) a.data = toBase64(await f.read());
  }
  const mine = files.filter(f => f.path.startsWith(dir)).map(f => ({ rel: f.path.slice(dir.length), f }));
  await readCode(mod, mine);
  foundFiles.set(mod, { what, files: dataFiles(mine.map(x => x.rel)) });
  return mod;
}

/** Of a mod folder's files, those of the folders the editor writes (hidden ones left out). */
const dataFiles = (rels: string[]) => rels.filter(r => /^(data|kit|lang|images|audio)\//.test(r) && !r.split('/').some(s => s.startsWith('.'))).sort();
const foundFiles = new WeakMap<Mod, { what: 'zip' | 'folder'; files: string[] }>();
/** Whether the mod just opened came with files that may not be its project's (noteHandFiles). */
export const cameWithFiles = (mod: Mod) => (foundFiles.get(mod)?.files.length ?? 0) > 0;

/**
 * Notes (Mod.handFiles) the files a mod opened with its project file came with that its project doesn't make: added by
 * hand beside it, or left from an earlier version. The editor doesn't carry them, so a download put in place of the
 * folder would lose them. `made`: the files the project builds to (exporter.ts modFileNames), or null when it can't be
 * built here (no game index): then only pictures and sounds the project doesn't have are told apart.
 */
export function noteHandFiles(mod: Mod, made: string[] | null) {
  const found = foundFiles.get(mod);
  if (!found) return;
  const own = new Set([...(made ?? []), ...(mod.images ?? []).map(i => `images/${i.name}.png`), ...(mod.audio ?? []).map(a => `audio/${a.name}.${a.ext}`)].map(p => p.toLowerCase()));
  // (the note the project had: a folder shows which of them are still there; a zip downloaded from here holds none)
  const before = mod.handFiles ?? [];
  const kept = found.what === 'zip' ? before : before.filter(p => found.files.includes(p));
  const extra = found.files.filter(p => !own.has(p.toLowerCase()) && (made || /^(images|audio)\//.test(p)));
  const all = [...new Set([...kept, ...extra])].sort();
  if (all.length) mod.handFiles = all; else delete mod.handFiles;
}

/**
 * The mod's C# from its code folder (code/**\/*.cs, as the game reads it): a file there replaces the project's copy of
 * it (paths compared without case, as on Windows), and files only in the project stay. Library DLLs (code/*.dll) can't
 * be carried by the editor: their names are noted on the project (Mod.codeDlls) so the Code page can say so. A folder
 * without any keeps the note the project had (the zip downloaded from here has none, the game folder still has them).
 */
async function readCode(mod: Mod, files: { rel: string; f: Picked }[]) {
  const dec = new TextDecoder();
  const dlls: string[] = [];
  for (const { rel, f } of files.sort((a, b) => (a.rel < b.rel ? -1 : a.rel > b.rel ? 1 : 0))) {
    if (isCodeDll(rel)) { dlls.push(rel.slice(5)); continue; }
    const path = codeSourcePath(rel);
    if (path === null) continue;
    const text = dec.decode(await f.read()).replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
    const code = (mod.code ??= []);
    const i = code.findIndex(c => c.path.toLowerCase() === path.toLowerCase());
    if (i >= 0) code[i] = { path, text }; else code.push({ path, text });
  }
  if (dlls.length) mod.codeDlls = dlls;
}

const isManifest = (f: Picked) => f.path === 'mod.json' || f.path.endsWith('/mod.json');

/**
 * A mod made without the editor: its mod.json (and code/, and maybe data/ written by hand), no project file. It opens
 * as a new project named as its mod.json says, with its code (and the note of its library DLLs). The files the editor
 * can't turn back into what it edits (data/, kit/, lang/, images/, audio/) are noted on the project (Mod.handFiles):
 * they stay in the game folder, the editor says so, and the download doesn't hold them.
 */
async function modFromManifest(files: Picked[], what: 'zip' | 'folder', pack?: string): Promise<Mod> {
  const depth = (p: string) => p.split('/').length;
  const all = files.filter(isManifest);
  const top = Math.min(...all.map(f => depth(f.path)));
  const atTop = all.filter(f => depth(f.path) === top);
  if (atTop.length > 1) {
    const names = atTop.map(f => f.path.split('/').slice(-2, -1)[0] || f.path).join(', ');
    throw new OpenError(`That ${what} holds several mods (${names}). Pick the folder of the one you want.`);
  }
  const mf = atTop[0], dir = mf.path.slice(0, mf.path.length - 'mod.json'.length);
  let j: any;
  try { j = JSON.parse(new TextDecoder().decode(await mf.read()).replace(/^\uFEFF/, '')); } catch { j = null; }
  if (!j || typeof j !== 'object' || Array.isArray(j)) throw new OpenError(`That ${what}’s mod.json can’t be read: it isn’t JSON. Fix it in a text editor, or pick another mod.`);
  const mine = files.filter(f => f.path.startsWith(dir)).map(f => ({ rel: f.path.slice(dir.length), f }));
  // the story: mod.json's "pack", else the one story its data adds to, else the editor's
  let story = typeof j.pack === 'string' && /^StoryPack_/.test(j.pack) ? j.pack : '';
  const packsFile = mine.find(x => x.rel === 'data/_StoryPacks.json');
  if (!story && packsFile) {
    try {
      const names = [...new Set((JSON.parse(new TextDecoder().decode(await packsFile.f.read())).items ?? []).map((i: any) => i?.NameInDatabase).filter((n: any) => typeof n === 'string'))];
      if (names.length === 1) story = names[0] as string;
    } catch { /* not readable: the editor's story */ }
  }
  const m = newMod(story || pack);
  const str = (v: unknown) => (typeof v === 'string' ? v : '');
  const folder = dir.split('/').filter(Boolean).pop() ?? '';
  m.id = (str(j.id) || folder || m.id).toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '') || 'my-mod';
  m.name = str(j.name) || m.id;
  m.version = str(j.version) || m.version;
  m.description = str(j.description);
  await readCode(m, mine);
  const hand = dataFiles(mine.map(x => x.rel));
  if (hand.length) m.handFiles = hand;
  const out = migrateMod(m);
  madeFromManifest.add(out);
  return out;
}

/** The mods opened from a mod.json alone (modFromManifest), for the message that says so. */
export const madeFromManifest = new WeakSet<Mod>();

/** A project from the text of its project file. */
export function parseProject(text: string): Mod {
  let m: any;
  try { m = JSON.parse(text); } catch { throw new OpenError(NOT_A_PROJECT); }
  if (!isProject(m)) throw new OpenError(NOT_A_PROJECT);
  return migrateMod({ ...newMod(typeof m.pack === 'string' ? m.pack : undefined), ...m, variables: m.variables ?? [] });
}

const bytesOf = async (f: Blob) => new Uint8Array(await f.arrayBuffer());
/** The project from what the writer picked: a zip, a project file, or the files of a folder (webkitdirectory). */
export async function modFromPick(list: File[], pack?: string): Promise<Mod> {
  if (!list.length) throw new OpenError(NOT_A_PROJECT);
  const folder = list.length > 1 || !!(list[0] as any).webkitRelativePath;
  if (folder) return modFromFiles(list.map(f => ({ path: ((f as any).webkitRelativePath || f.name).replace(/\\/g, '/'), read: () => bytesOf(f) })), 'folder', pack);
  // a mod.json on its own: a project from it (a mod made without the editor)
  if (list[0].name === 'mod.json') return modFromManifest([{ path: 'mod.json', read: () => bytesOf(list[0]) }], 'folder', pack);
  const f = list[0], head = await bytesOf(f.slice(0, 4));
  if (head[0] === 0x50 && head[1] === 0x4b) return modFromFiles(await readZip(await bytesOf(f)), 'zip', pack);
  return parseProject(await f.text());
}

/** Whether this browser lets a page pick a whole folder. */
export const canPickFolder = () => typeof HTMLInputElement !== 'undefined' && 'webkitdirectory' in HTMLInputElement.prototype;
