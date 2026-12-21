// node --experimental-strip-types tests/audio.test.ts — a mod's own music and sounds (lib/audio.ts): reading an
// uploaded file's headers, names, the pickers, saving the files apart from the project, the compiled mod (audio/
// files, checks of the names it plays, the Story Kit it needs), opening it again, and older projects.
import { readFileSync } from 'node:fs';
import { compile } from '../src/lib/compile.ts';
import { modFiles } from '../src/lib/exporter.ts';
import { normalizeIndex, type GameIndex } from '../src/lib/gameindex.ts';
import { migrateMod, newConversation, newMod, uid, folderTies, type Mod } from '../src/lib/model.ts';
import { newItem, typeById } from '../src/lib/types/index.ts';
import { addAudio, audioInfo, audioName, audioOptions, duration, loopOf, modAudioOf, restoreFiles, savedFiles, withoutFiles } from '../src/lib/audio.ts';
import { modFromFiles } from '../src/lib/openmod.ts';
import { replayJournals } from '../src/lib/journal.ts';
import { musicInstruction, trackName } from '../src/lib/music.ts';
import { toBase64 } from '../src/lib/images.ts';

let fails = 0, passes = 0;
function ok(cond: unknown, what: string) { if (cond) passes++; else { fails++; console.error('FAIL ' + what); } }

// tests/audio/tone.ogg (repository root): a 440 Hz sine, 0.5 s, mono, 22050 Hz, made with ffmpeg for the tests
const TONE = new Uint8Array(readFileSync(new URL('../../tests/audio/tone.ogg', import.meta.url)));
/** A 16-bit PCM WAV of silence. */
function wav(frames: number, rate = 44100, channels = 2, bits = 16, format = 1): Uint8Array {
  const data = frames * channels * (bits / 8), b = new Uint8Array(44 + data), dv = new DataView(b.buffer);
  const tag = (at: number, s: string) => [...s].forEach((c, i) => (b[at + i] = c.charCodeAt(0)));
  tag(0, 'RIFF'); dv.setUint32(4, 36 + data, true); tag(8, 'WAVE'); tag(12, 'fmt '); dv.setUint32(16, 16, true);
  dv.setUint16(20, format, true); dv.setUint16(22, channels, true); dv.setUint32(24, rate, true); dv.setUint32(28, rate * channels * bits / 8, true);
  dv.setUint16(32, channels * bits / 8, true); dv.setUint16(34, bits, true); tag(36, 'data'); dv.setUint32(40, data, true);
  return b;
}

// Reading a file's headers.
{
  const o = audioInfo(TONE);
  ok(typeof o === 'object' && o.ext === 'ogg' && o.channels === 1 && o.rate === 22050 && Math.abs(o.secs - 0.5) < 0.02, 'an Ogg Vorbis file: ' + JSON.stringify(o));
  const w = audioInfo(wav(22050));
  ok(typeof w === 'object' && w.ext === 'wav' && w.channels === 2 && w.rate === 44100 && w.secs === 0.5, 'a PCM WAV: ' + JSON.stringify(w));
  ok(typeof audioInfo(wav(100, 44100, 2, 16, 2)) === 'string' && /compressed/.test(audioInfo(wav(100, 44100, 2, 16, 2)) as string), 'a compressed WAV is refused');
  ok(/MP3/.test(audioInfo(new Uint8Array([0x49, 0x44, 0x33, 3, 0, 0, 0, 0, 0, 0])) as string), 'an MP3 is refused, saying to use Ogg or WAV');
  ok(/isn’t an Ogg Vorbis or WAV/.test(audioInfo(new TextEncoder().encode('hello world, not a sound file at all')) as string), 'anything else is refused');
  ok(/channels/.test(audioInfo(wav(100, 44100, 6)) as string), 'more than two channels are refused');
  ok(/no sound/.test(audioInfo(wav(0)) as string), 'an empty file is refused');
  const opus = TONE.slice(); opus.set([0x4f, 0x70, 0x75, 0x73, 0x48, 0x65, 0x61, 0x64], 27 + opus[26]);
  ok(/Opus/.test(audioInfo(opus) as string), 'an Ogg Opus file is refused');
  ok(audioName('My Theme (loop).OGG') === 'My_Theme_loop' && audioName('.wav') === 'track', 'names from file names');
  ok(duration(65.4) === '1:05' && duration(3) === '0:03', 'durations');
}

// Adding files, loop parts, pickers.
const PACK = 'StoryPack_Rizia';
function project(): Mod {
  const m = newMod(PACK); m.id = 'au-test'; m.name = 'Audio test'; m.idSeed = 'AD10';
  const c = newConversation('AuTest_Visit'); c.autoKey = false; c.title = 'A visit'; c.subtitle = 'Porte Drazon';
  c.body = [{ t: 'line', id: uid(), speaker: 'Hugo', text: 'Listen.' }];
  m.conversations.push(c);
  return m;
}
{
  const m = project();
  ok(m.audio === undefined && !('audio' in withoutFiles(m)), 'a project without music has no audio field, before or after saving');
  const a = addAudio(m, 'theme.ogg', TONE), b = addAudio(m, 'theme.ogg', TONE), l = addAudio(m, 'theme_Loop.wav', wav(4410)), s = addAudio(m, 'Bell.wav', wav(441, 44100, 1));
  ok(a === 'theme' && b === 'theme_2' && l === 'theme_Loop' && s === 'Bell', 'files get free names: ' + [a, b, l, s].join(','));
  ok(m.audio!.map(x => x.name).join(',') === 'Bell,theme,theme_2,theme_Loop', 'listed by name');
  ok(addAudio(m, 'theme.ogg', TONE, true) === 'theme' && m.audio!.length === 4, 'replacing a file keeps its name');
  // the game runs on Windows, where theme.ogg and Theme.ogg are one file
  const caps = project();
  ok([addAudio(caps, 'theme.ogg', TONE), addAudio(caps, 'Theme.ogg', TONE), addAudio(caps, 'THEME.ogg', TONE, true)].join(',') === 'theme,Theme_2,theme', 'names that differ only in capitals are one name: ' + caps.audio!.map(x => x.name));
  let threw = ''; try { addAudio(m, 'song.mp3', new Uint8Array([0x49, 0x44, 0x33, 3, 0, 0, 0, 0, 0, 0])); } catch (e: any) { threw = e.message; }
  ok(/“song.mp3” is an MP3/.test(threw) && m.audio!.length === 4, 'a refused file is not added: ' + threw);
  ok(loopOf(m, 'theme_Loop') === 'theme' && loopOf(m, 'theme') === null && loopOf(m, 'other_Loop') === null, 'a loop part goes with its track');
  const music = audioOptions(m, 'music'), sounds = audioOptions(m, 'sound');
  ok(music.map(o => o.value).join(',') === 'mod:au-test/Bell,mod:au-test/theme,mod:au-test/theme_2', 'music lists tracks, not loop parts: ' + music.map(o => o.value));
  ok(music.find(o => o.label === 'theme')!.detail!.includes('then its loop part') && music.find(o => o.label === 'theme_2')!.detail!.includes('loops whole'), 'music says whether a track has a loop part');
  ok(sounds.length === 4, 'sounds list every file');
  ok(modAudioOf(m, 'mod:au-test/theme')?.name === 'theme' && modAudioOf(m, 'mod:other/theme') === null && modAudioOf(m, 'R_Crisis') === null, 'a name is the mod’s own upload');
  ok(trackName('mod:au-test/theme') === 'theme', 'a mod track’s name for people');
  ok(folderTies(m).audio === 4, 'music and sounds tie the folder name (their names start with it)');

  // saved apart from the project's text, put back after
  const files = savedFiles(m), text = JSON.stringify(withoutFiles(m));
  ok(files.some(f => f.name === 'audio/theme' && f.data.length > 1000) && !text.includes(m.audio![0].data.slice(0, 40)), 'files are saved apart as audio/<name>; the text has none');
  const back = migrateMod(JSON.parse(text));
  ok(back.audio!.every(x => x.data === '') && back.audio!.length === 4, 'the text keeps names and sizes');
  restoreFiles(back, Object.fromEntries(files.map(f => [f.name, f.data])));
  ok(back.audio!.every((x, i) => x.data === m.audio![i].data), 'files are put back');
  // a journal of edits made before a reload keeps the list (files come from the store)
  const j = { v: 1, proj: 'p0', clock: 1, at: 1, lists: {}, audio: back.audio!.map(x => ({ ...x, data: '' })).slice(0, 2) };
  const replayed = replayJournals(JSON.stringify(withoutFiles(project())), null, { proj: 'p0', clock: 0 }, [j as any]);
  ok(replayed && JSON.parse(replayed.text).audio.length === 2, 'a journal’s music list is laid over the saved project');
}

// Older projects, and hand edits.
{
  const old = migrateMod(JSON.parse(JSON.stringify(project())));
  ok(!('audio' in old), 'an older project stays without music');
  const bad = migrateMod({ ...project(), audio: [null, { name: 'ok', ext: 'mp3', data: 5 }, { name: 'bad name' }, { name: 'ok' }] });
  ok(bad.audio!.length === 1 && bad.audio![0].ext === 'ogg' && bad.audio![0].data === '', 'broken entries are dropped or mended');
}

// Compiling: the files, the names played, the Story Kit.
const ix: GameIndex = normalizeIndex({
  stamp: 'Suzerain 4.0|db 1|runtime 0.3.0|index 10', gameVersion: '4.0', format: 10,
  flowRoots: [{ id: '0xR', name: 'Rizia' }],
  storypacks: [{ NameInDatabase: PACK, DisplayName: 'Rizia', RootContainer: '0xR', VariableSets: ['RiziaDLC'], EntityPathPrefix: 'Rizia' }],
  variables: [{ name: 'RiziaDLC.Small', type: 'Boolean', value: 'False' }],
  entities: { CharacterData: [{ id: '0xC1', name: 'Hugo', title: 'Hugo Toras', packs: [PACK] }, { id: '0xC0', name: 'Player_Romus', title: 'Romus', packs: [PACK], player: true }] },
  luaFunctions: [{ name: 'PlayMusic', args: ['string', 'string'] }, { name: 'PlaySoundEffect', args: ['string'] }, { name: 'StopMusic', args: [] }],
  audio: { music: ['R_Crisis', 'R_Crisis_Loop'], sounds: ['Door'] },
} as any);
const step = (code: string) => ({ t: 'set' as const, id: uid(), code });
{
  const m = project();
  addAudio(m, 'theme.ogg', TONE); addAudio(m, 'bell.wav', wav(441));
  m.conversations[0].body.push(step('PlayMusic("mod:au-test/theme", "mod:au-test/theme_Loop");\nPlaySoundEffect("mod:au-test/bell");'));
  const out = compile(m, ix);
  ok(out.errors.length === 0, 'a mod playing its own music and sound builds: ' + out.errors.join(' / '));
  ok(!out.warnings.some(w => /au-test/.test(w)), 'no warning for its own names: ' + out.warnings.join(' / '));
  ok(out.manifest.requiresKit === '0.3.0' && out.requires?.because.includes('its own music and sounds'), 'it needs Story Kit 0.3.0: ' + JSON.stringify(out.requires));
  const files = modFiles(m, out);
  ok(files['audio/theme.ogg'] instanceof Uint8Array && (files['audio/theme.ogg'] as Uint8Array).length === TONE.length && files['audio/bell.wav'] instanceof Uint8Array, 'the files go into the mod as audio/<name>.<ext>');
  const proj = JSON.parse(files['project.modkit.json'] as string);
  ok(proj.audio.length === 2 && proj.audio.every((a: any) => a.data === ''), 'the project file carries the names, not the files twice');
  ok(Object.keys(files).filter(k => k.startsWith('audio/')).length === 2, 'nothing else in audio/');

  // opened again from the zip or folder: the files come from audio/
  const picked = Object.entries(files).map(([path, v]) => ({ path: `au-test/${path}`, read: async () => typeof v === 'string' ? new TextEncoder().encode(v) : v }));
  const again = await modFromFiles(picked as any, 'zip');
  ok(again.audio!.length === 2 && again.audio!.find(a => a.name === 'theme')!.data === toBase64(TONE), 'opening the mod again brings its music and sounds back');

  // a mod without any audio needs nothing for it, and writes no audio/
  const plain = compile(project(), ix);
  ok(!plain.requires?.because.includes('its own music and sounds') && !Object.keys(modFiles(project(), plain)).some(k => k.startsWith('audio/')), 'a mod without music needs nothing for it');
}
{
  const m = project();
  addAudio(m, 'theme.ogg', TONE);
  m.conversations[0].body.push(step('PlayMusic("mod:au-test/gone", "mod:au-test/gone_Loop");\nPlaySoundEffect("mod:au-test/theme_Loop");\nPlaySoundEffect("mod:friend/bell");\nPlayMusic("R_Crisis", "R_Crisis_Loop");'));
  const out = compile(m, ix);
  ok(out.errors.some(e => /“gone”, which isn’t uploaded/.test(e)), 'a track that isn’t uploaded is an error: ' + out.errors.join(' / '));
  ok(out.errors.some(e => /sound “theme_Loop”, which isn’t uploaded/.test(e)), 'a loop part falls back to its track only as music, not as a sound');
  ok(out.warnings.some(w => /“mod:friend\/bell”, which is another mod’s/.test(w)), 'another mod’s sound is a warning: ' + out.warnings.join(' / '));
  ok(!out.warnings.some(w => /R_Crisis/.test(w)), 'the game’s own tracks are checked as before');
  // uploaded, but its file isn't in this browser
  m.audio![0].data = '';
  m.conversations[0].body.splice(1);
  m.conversations[0].body.push(step('PlayMusic("mod:au-test/theme", "mod:au-test/theme_Loop");'));
  ok(compile(m, ix).warnings.some(w => /“theme” has no file in this browser/.test(w)), 'a track without its file in this browser is a warning');
}
{
  // a conversation's music may be the mod's own track
  const m = project();
  addAudio(m, 'theme.ogg', TONE);
  m.conversations[0].music = 'mod:au-test/theme';
  const out = compile(m, ix);
  const ins = (out.files.FlowInstructionData?.items ?? []).map((x: any) => x.Expression);
  ok(out.errors.length === 0 && ins.includes('PlayMusic("mod:au-test/theme", "mod:au-test/theme_Loop");'), 'a conversation plays the mod’s track first: ' + ins.join(' | '));
  ok(musicInstruction('mod:au-test/theme', PACK, 'Personal') === 'PlayMusic("mod:au-test/theme", "mod:au-test/theme_Loop");', 'the instruction names its loop part, which the runtime finds or loops the track for');
  m.conversations[0].music = 'mod:au-test/nothing';
  ok(compile(m, ix).errors.some(e => /Its music is “nothing”, which isn’t uploaded/.test(e)), 'a conversation’s music that isn’t uploaded is an error');
}

{
  // a big file is worth a warning: players download it
  const m = project();
  addAudio(m, 'huge.wav', wav(44100 * 60));
  ok(compile(m, ix).warnings.some(w => /“huge” is 10\.1 MB.*Ogg Vorbis/.test(w)), 'a big WAV file is a warning that says to use Ogg');
}

console.log(`${passes} passed, ${fails} failed`);
if (fails) process.exit(1);
