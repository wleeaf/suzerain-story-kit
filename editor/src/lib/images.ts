// A mod's pictures: PNG files the author uploads. They travel in the mod as images/<name>.png and the game uses one
// wherever a picture field names it as "mod:<mod id>/<name>" (the runtime turns the file into a sprite).
import type { Mod, ModImage } from './model.ts';

export const MAX_SIDE = 4096;
export const MAX_BYTES = 16 << 20;

/** The key the game uses for a mod picture. */
export const imageKey = (mod: { id: string }, name: string) => `mod:${mod.id}/${name}`;

/** A picture's name from its file name: letters, digits, _ and -; never empty. */
export function imageName(file: string): string {
  return file.replace(/\.png$/i, '').normalize('NFKD').replace(/[^A-Za-z0-9_-]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 60) || 'picture';
}

/** The width and height in a PNG file's header, or a plain reason it can't be used. */
export function pngSize(b: Uint8Array): { w: number; h: number } | string {
  const sig = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  if (b.length < 24 || sig.some((x, i) => b[i] !== x)) return 'isn’t a PNG picture. Save it as PNG and upload it again.';
  if (String.fromCharCode(b[12], b[13], b[14], b[15]) !== 'IHDR') return 'is a damaged PNG file.';
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const w = dv.getUint32(16), h = dv.getUint32(20);
  if (!w || !h) return 'is a PNG file with no size.';
  if (w > MAX_SIDE || h > MAX_SIDE) return `is ${w}×${h} pixels; a picture may be at most ${MAX_SIDE}×${MAX_SIDE}. Make it smaller.`;
  if (b.length > MAX_BYTES) return `is ${Math.round(b.length / 1048576)} MB; a picture may be at most ${MAX_BYTES >> 20} MB.`;
  return { w, h };
}

export function toBase64(b: Uint8Array): string {
  let s = '';
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
  return btoa(s);
}
export function fromBase64(s: string): Uint8Array {
  const bin = atob(s);
  const b = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) b[i] = bin.charCodeAt(i);
  return b;
}

/** Whether two names are one file on Windows, where the game runs: compared without case. */
export const sameFile = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

/** Adds a PNG file to the mod under a free name; returns its name, or throws a plain reason. */
export function addImage(mod: Mod, fileName: string, bytes: Uint8Array): string {
  const size = pngSize(bytes);
  if (typeof size === 'string') throw new Error(`“${fileName}” ${size}`);
  const base = imageName(fileName);
  let name = base;
  for (let n = 2; mod.images.some(i => sameFile(i.name, name)); n++) name = `${base}_${n}`;
  mod.images.push({ name, w: size.w, h: size.h, data: toBase64(bytes) });
  return name;
}

export const imageUrl = (img: ModImage | undefined) => img?.data ? `data:image/png;base64,${img.data}` : '';

/** The size rule of a picture field, checked against the uploaded picture. */
export interface ImageFit { w: number; h: number; what: string }
export function fitProblem(img: ModImage, fit: ImageFit | undefined): string | null {
  if (!fit) return null;
  const want = fit.w / fit.h, have = img.w / img.h;
  if (Math.abs(want - have) / want > 0.15)
    return `The picture “${img.name}” is ${img.w}×${img.h}; ${fit.what} is ${fit.w}×${fit.h} in the game, so it will look squeezed or stretched. Use a picture of about that shape.`;
  return null;
}

/** Whether a PNG can have clear parts: an alpha channel, or a transparency chunk before its pixels. Null when it
 *  isn't a PNG. */
export function pngHasClear(b: Uint8Array): boolean | null {
  if (b.length < 26 || b[0] !== 0x89 || b[1] !== 0x50 || b[2] !== 0x4e || b[3] !== 0x47) return null;
  const colour = b[25];
  if (colour === 4 || colour === 6) return true;
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  for (let at = 8; at + 8 <= b.length;) {
    const len = dv.getUint32(at), kind = String.fromCharCode(b[at + 4], b[at + 5], b[at + 6], b[at + 7]);
    if (kind === 'tRNS') return true;
    if (kind === 'IDAT' || kind === 'IEND') return false;
    at += 12 + len;
  }
  return false;
}
