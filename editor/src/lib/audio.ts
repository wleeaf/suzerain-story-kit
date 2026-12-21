// A mod's music and sounds: Ogg Vorbis or WAV files the author uploads. They travel in the mod as audio/<name>.ogg (or
// .wav) and the game plays one wherever a track or sound name is "mod:<mod id>/<name>" (the runtime decodes the file:
// runtime/AudioBridge.cs). Music plays like the game's own: its intro once, then its loop part over and over. A track's
// loop part is the file named like it with "_Loop" (theme and theme_Loop); a track without one loops whole.
import type { Mod, ModAudio } from './model.ts';
import type { PickOption } from './pick.ts';
import { sameFile, toBase64 } from './images.ts';

/** The largest file the runtime takes (AudioKit.MaxBytes), and the size above which the editor warns. */
export const MAX_AUDIO_BYTES = 64 << 20;
export const WARN_AUDIO_BYTES = 10 << 20;
/** The longest track the runtime takes (AudioKit.MaxSeconds). */
export const MAX_AUDIO_SECONDS = 20 * 60;
export const LOOP_SUFFIX = '_Loop';
/** What compile notes when a mod plays mod audio (lib/kitversion.ts: it needs Story Kit 0.3.0). */
export const AUDIO_USE = 'audio';

/** The name the game plays a mod track or sound by. */
export const audioKey = (mod: { id: string }, name: string) => `mod:${mod.id}/${name}`;
/** The mod's own track or sound a name plays ("mod:<this mod>/<name>"), or null. */
export function modAudioOf(mod: Pick<Mod, 'id' | 'audio'>, name: string): ModAudio | null {
  const pre = `mod:${mod.id}/`;
  if (!name.startsWith(pre)) return null;
  return (mod.audio ?? []).find(a => a.name === name.slice(pre.length)) ?? null;
}
export const isModName = (name: string) => name.startsWith('mod:');

/** A track's name from its file name: letters, digits, _ and -; never empty. "Theme (loop).ogg" → "Theme_loop". */
export function audioName(file: string): string {
  return file.replace(/\.(ogg|oga|wav)$/i, '').normalize('NFKD').replace(/[^A-Za-z0-9_-]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 60) || 'track';
}

/** "1:05", "0:03". */
export function duration(secs: number): string {
  const s = Math.round(secs);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}
export const megabytes = (bytes: number) => bytes >= 1 << 20 ? `${(bytes / (1 << 20)).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;

/** What an audio file holds, from its headers, or a plain reason it can't be used. */
export function audioInfo(b: Uint8Array): { ext: 'ogg' | 'wav'; channels: number; rate: number; secs: number } | string {
  const tag = (at: number) => String.fromCharCode(b[at], b[at + 1], b[at + 2], b[at + 3]);
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  let out: { ext: 'ogg' | 'wav'; channels: number; rate: number; secs: number };
  if (b.length >= 58 && tag(0) === 'OggS') {
    // the first page holds the Vorbis identification header: 0x01 "vorbis", version, channels, sample rate
    const segs = b[26], at = 27 + segs;
    if (b[at] === 0x7f && tag(at + 1) === 'FLAC') return 'is an Ogg FLAC file. Save it as Ogg Vorbis (.ogg) or WAV.';
    if (tag(at + 1) === 'Opus' || tag(at) === 'Opus') return 'is an Ogg Opus file. Save it as Ogg Vorbis (.ogg) or WAV.';
    if (b[at] !== 1 || String.fromCharCode(...b.subarray(at + 1, at + 7)) !== 'vorbis') return 'isn’t an Ogg Vorbis file. Save it as Ogg Vorbis (.ogg) or WAV.';
    const channels = b[at + 11], rate = dv.getUint32(at + 12, true);
    // the last page's granule position is the number of samples per channel
    let last = -1;
    for (let i = b.length - 27; i >= 0 && i >= b.length - 70000; i--) if (b[i] === 0x4f && tag(i) === 'OggS') { last = i; break; }
    const frames = last >= 0 ? Number(dv.getBigUint64(last + 6, true)) : 0;
    out = { ext: 'ogg', channels, rate, secs: rate ? frames / rate : 0 };
  } else if (b.length >= 44 && tag(0) === 'RIFF' && tag(8) === 'WAVE') {
    let fmt: { format: number; channels: number; rate: number; bits: number } | null = null, data = -1;
    for (let at = 12; at + 8 <= b.length;) {
      const id = tag(at), size = dv.getUint32(at + 4, true);
      if (id === 'fmt ' && at + 24 <= b.length) {
        let format = dv.getUint16(at + 8, true);
        if (format === 0xfffe && size >= 40 && at + 34 <= b.length) format = dv.getUint16(at + 32, true);
        fmt = { format, channels: dv.getUint16(at + 10, true), rate: dv.getUint32(at + 12, true), bits: dv.getUint16(at + 22, true) };
      } else if (id === 'data') { data = Math.min(size, b.length - at - 8); break; }
      at += 8 + size + (size % 2);
    }
    if (!fmt || data < 0) return 'is a damaged WAV file.';
    if (fmt.format !== 1 && fmt.format !== 3) return 'is a compressed WAV file. Save it as PCM WAV or Ogg Vorbis (.ogg).';
    if (fmt.format === 1 ? ![8, 16, 24, 32].includes(fmt.bits) : fmt.bits !== 32) return `is a WAV file of ${fmt.bits}-bit samples. Save it as 16-bit PCM.`;
    out = { ext: 'wav', channels: fmt.channels, rate: fmt.rate, secs: fmt.rate && fmt.channels ? data / (fmt.channels * (fmt.bits / 8)) / fmt.rate : 0 };
  } else if (tag(0).slice(0, 3) === 'ID3' || (b[0] === 0xff && (b[1] & 0xe0) === 0xe0)) return 'is an MP3 file. The game can’t play MP3: save it as Ogg Vorbis (.ogg) or WAV.';
  else return 'isn’t an Ogg Vorbis or WAV file. Save it as one of those.';
  if (out.channels < 1 || out.channels > 2) return `has ${out.channels} channels. Use mono or stereo.`;
  if (out.rate < 8000 || out.rate > 192000) return `has a sample rate of ${out.rate} Hz. Use 44100 or 48000 Hz.`;
  if (!(out.secs > 0)) return 'has no sound in it.';
  if (out.secs > MAX_AUDIO_SECONDS) return `is ${Math.round(out.secs / 60)} minutes long; a track may be at most ${MAX_AUDIO_SECONDS / 60}.`;
  if (b.length > MAX_AUDIO_BYTES) return `is ${megabytes(b.length)}; a sound file may be at most ${MAX_AUDIO_BYTES >> 20} MB. Save it as Ogg Vorbis, which is much smaller.`;
  return out;
}

/** Adds an audio file to the mod under a free name (or, with `replace`, in place of the one of that name); returns
 *  its name, or throws a plain reason. */
export function addAudio(mod: Mod, fileName: string, bytes: Uint8Array, replace = false): string {
  const info = audioInfo(bytes);
  if (typeof info === 'string') throw new Error(`“${fileName}” ${info}`);
  const list = (mod.audio ??= []);
  const base = audioName(fileName);
  let name = base;
  if (replace) { const i = list.findIndex(a => sameFile(a.name, name)); if (i >= 0) name = list.splice(i, 1)[0].name; }
  for (let n = 2; list.some(a => sameFile(a.name, name)); n++) name = `${base}_${n}`;
  list.push({ name, ext: info.ext, channels: info.channels, rate: info.rate, secs: Math.round(info.secs * 100) / 100, bytes: bytes.length, data: toBase64(bytes) });
  list.sort((a, b) => a.name.localeCompare(b.name));
  return name;
}

/** The track a loop part belongs to ("theme_Loop" → "theme"), when the mod has it. */
export function loopOf(mod: Pick<Mod, 'audio'>, name: string): string | null {
  if (!name.endsWith(LOOP_SUFFIX)) return null;
  const t = name.slice(0, -LOOP_SUFFIX.length);
  return (mod.audio ?? []).some(a => a.name === t) ? t : null;
}

/** The mod's tracks and sounds for a picker: music lists tracks (a loop part goes with its track), sounds every file. */
export function audioOptions(mod: Pick<Mod, 'id' | 'audio'>, what: 'music' | 'sound', key: (name: string) => string = n => audioKey(mod, n)): PickOption[] {
  const list = mod.audio ?? [];
  const names = new Set(list.map(a => a.name));
  return list.filter(a => what === 'sound' || !loopOf(mod, a.name)).map(a => ({
    value: key(a.name), label: a.name,
    detail: `Your ${what === 'music' ? 'track' : 'sound'} · ${duration(a.secs)}${what === 'music' ? names.has(a.name + LOOP_SUFFIX) ? ' · then its loop part' : ' · loops whole' : ''}`,
  }));
}

/** The files saved apart from the project's text (lib/idb.ts): pictures by name, audio as "audio/<name>". */
export function savedFiles(mod: Pick<Mod, 'images' | 'audio'>): { name: string; data: string }[] {
  return [...(mod.images ?? []).map(i => ({ name: i.name, data: i.data })), ...(mod.audio ?? []).map(a => ({ name: `audio/${a.name}`, data: a.data }))];
}
/** The project without its pictures' and sounds' files (they are saved apart): what is saved as its text. A project
 *  without music or sounds stays as it was (no "audio" field). */
export function withoutFiles<T extends Pick<Mod, 'images' | 'audio'>>(mod: T): T {
  const out: T = { ...mod, images: (mod.images ?? []).map(({ data: _d, ...rest }) => ({ ...rest, data: '' })) };
  if (mod.audio) out.audio = mod.audio.map(({ data: _d, ...rest }) => ({ ...rest, data: '' }));
  return out;
}
/** Puts saved files back into a project read without them. */
export function restoreFiles(mod: Pick<Mod, 'images' | 'audio'>, files: Record<string, string>) {
  for (const i of mod.images ?? []) if (!i.data && typeof files[i.name] === 'string') i.data = files[i.name];
  for (const a of mod.audio ?? []) if (!a.data && typeof files[`audio/${a.name}`] === 'string') a.data = files[`audio/${a.name}`];
}

/** A data: URL to listen to an uploaded file in the editor. */
export const audioUrl = (a: ModAudio | undefined) => a?.data ? `data:audio/${a.ext === 'wav' ? 'wav' : 'ogg'};base64,${a.data}` : '';
