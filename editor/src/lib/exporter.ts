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
  // its C#, compiled by the game (lib/code.ts); the project file keeps a copy, so the project alone has all of it
  for (const f of mod.code ?? []) if (f.path) files[`code/${f.path}`] = f.text;
  return files;
}

/** The names of the files a mod builds to, without writing them (its project file, mod.json and code left out). */
export function modFileNames(out: Pick<Compiled, 'files' | 'kit' | 'images' | 'audio' | 'lang'>): string[] {
  return [...Object.keys(out.files).map(n => `data/${n}.json`), ...Object.keys(out.kit ?? {}).map(n => `kit/${n}.json`), ...Object.keys(out.images ?? {}).map(n => `images/${n}.png`),
    ...Object.entries(out.audio ?? {}).map(([n, a]) => `audio/${n}.${a.ext}`), ...Object.keys(out.lang ?? {}).map(n => `lang/${n}.json`)];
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

