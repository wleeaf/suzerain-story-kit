import type { Compiled } from './compile.ts';
import type { Mod } from './model.ts';
import { zip } from './zip.ts';
import { fromBase64 } from './images.ts';

/** Files of the mod folder, relative to it (text, or the bytes of a picture or sound). The project file lets the editor
 *  open the mod again, pictures included; its music and sounds are read back from the audio folder (they are big, so
 *  the project file doesn't carry them twice). */
export function modFiles(mod: Mod, out: Compiled): Record<string, string | Uint8Array> {
  const files: Record<string, string | Uint8Array> = {
    'mod.json': JSON.stringify(out.manifest, null, 2),
    'project.modkit.json': JSON.stringify(mod.audio ? { ...mod, audio: mod.audio.map(a => ({ ...a, data: '' })) } : mod, null, 1),
  };
  for (const [name, content] of Object.entries(out.files)) files[`data/${name}.json`] = JSON.stringify(content, null, 1);
  for (const [type, content] of Object.entries(out.kit ?? {})) files[`kit/${type}.json`] = JSON.stringify(content, null, 1);
  for (const [name, data] of Object.entries(out.images ?? {})) if (data) files[`images/${name}.png`] = fromBase64(data);
  for (const [lang, content] of Object.entries(out.lang ?? {})) files[`lang/${lang}.json`] = JSON.stringify(content, null, 1);
  for (const [name, a] of Object.entries(out.audio ?? {})) if (a.data) files[`audio/${name}.${a.ext}`] = fromBase64(a.data);
  return files;
}

export function download(name: string, blob: Blob) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

export function downloadZip(mod: Mod, out: Compiled) {
  const files = Object.fromEntries(Object.entries(modFiles(mod, out)).map(([k, v]) => [`${mod.id}/${k}`, v]));
  download(`${mod.id}-${mod.version}.zip`, zip(files));
}

/** Writes the mod straight into the game's StoryMods folder (Chromium browsers). Replaces the mod's data, kit, images, audio and lang folders. */
export async function writeToFolder(dir: FileSystemDirectoryHandle, mod: Mod, out: Compiled) {
  await writeFiles(dir, mod.id, modFiles(mod, out));
}
/** Writes a mod folder's files (modFiles) into StoryMods/<id>, replacing its data, kit, images, audio and lang folders. */
export async function writeFiles(dir: FileSystemDirectoryHandle, id: string, files: Record<string, string | Uint8Array>) {
  const target = await dir.getDirectoryHandle(id, { create: true });
  for (const sub of ['data', 'kit', 'images', 'audio', 'lang']) try { await target.removeEntry(sub, { recursive: true }); } catch { /* not there yet */ }
  for (const [path, content] of Object.entries(files)) {
    const parts = path.split('/');
    let d = target;
    for (const p of parts.slice(0, -1)) d = await d.getDirectoryHandle(p, { create: true });
    const f = await d.getFileHandle(parts.at(-1)!, { create: true });
    const w = await f.createWritable();
    await w.write(content as FileSystemWriteChunkType);
    await w.close();
  }
}
