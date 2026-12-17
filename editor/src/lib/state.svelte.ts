// Editor state, kept in the browser: the project, its pictures and the game index in IndexedDB; small settings in
// localStorage.
import { type Mod, migrateMod, newMod } from './model.ts';
import './types/index.ts';   // registers each content type's migration before the saved mod is read
import { type GameIndex, normalizeIndex } from './gameindex.ts';
import { keepPicture, kv, picturesSig, pruneNewPictures, readPictures, saveProject, type SavedIds, type SavedMeta } from './idb.ts';
import { loadGid, syncChannel } from './tabsync.ts';
import { dropJournals, readJournals, replayJournals } from './journal.ts';

/** Where earlier editors kept the project (localStorage holds only about 5 MB; the Zille War alone is more). */
const MOD_KEY = 'modkit.mod';

/** Set up's progress: `kit` is step 1 done (the Suzerain Story Kit installed), `started` step 2 (the game started once). */
export interface SetupProgress { os: 'windows' | 'linux' | 'mac'; kit: boolean; started: boolean }
const SETUP_KEY = 'modkit.setup';
function loadSetup(): SetupProgress {
  const fresh: SetupProgress = { os: navigator.userAgent.includes('Windows') ? 'windows' : /Mac OS X|Macintosh/.test(navigator.userAgent) ? 'mac' : 'linux', kit: false, started: false };
  try {
    const s = localStorage.getItem(SETUP_KEY); const v = s && JSON.parse(s);
    if (v && typeof v === 'object') {
      // Older editors had two steps (a loader, then the runtime) and let the player pick MelonLoader or KitLoader.
      // Only KitLoader is supported now, so only a KitLoader set-up counts as step 1 done.
      const kit = typeof v.kit === 'boolean' ? v.kit : v.loader === 'kitloader' && !!v.melon && !!v.runtime;
      return { os: v.os === 'windows' || v.os === 'linux' || v.os === 'mac' ? v.os : fresh.os, kit, started: !!v.started };
    }
  } catch { /* fresh */ }
  return fresh;
}
function store(key: string, value: string) {
  try { localStorage.setItem(key, value); }
  catch (e: any) { app.status = 'Your work could not be saved in this browser: ' + (e?.message ?? e); console.error(app.status); }
}
export function saveSetup() { store(SETUP_KEY, JSON.stringify(app.setup)); }
function loadLessons(): string[] {
  try { const v = JSON.parse(localStorage.getItem('modkit.lessons') ?? '[]'); return Array.isArray(v) ? v.filter(x => typeof x === 'string') : []; }
  catch { return []; }
}

/**
 * The editor's state. The game index is kept as it is, not made deeply reactive: it is large (17,000 values, every
 * game record) and only ever replaced whole, and reading it through reactive proxies made every picker slow.
 */
class AppState {
  #mod = $state<Mod>(newMod());
  /** The project as it was last given (opened, loaded, started), before it was made reactive: the build worker takes
   *  its first copy from it, which is much cheaper than copying it out of the reactive state (lib/sync.svelte.ts). */
  given: Mod | null = null;
  /** The project just given is the saved one (loaded, or loaded again because another tab opened another): its id
   *  across tabs, its parts' ids and its clock. Otherwise (opened from a file, or started) it is a new one. */
  givenSaved: { proj: string; ids: SavedIds | null; clock: number } | null = null;
  get mod(): Mod { return this.#mod; }
  set mod(v: Mod) { this.given = v; this.#mod = v; }
  index = $state.raw<GameIndex | null>(null);
  setup = $state<SetupProgress>(loadSetup());
  status = $state('');
  lessonsDone = $state<string[]>(loadLessons());
}
export const app = new AppState();
export function markLesson(id: string) {
  if (!app.lessonsDone.includes(id)) app.lessonsDone.push(id);
  store('modkit.lessons', JSON.stringify(app.lessonsDone));
}

// Saving: the build worker (lib/sync.svelte.ts) saves the project a moment after each change, off the page's thread.
// The project is saved without its pictures' files (under "project"); the files are saved apart (under "pictures"),
// and only when they change.
let savedPictures = '';
/** Nothing is saved until the saved project is loaded: an early save would write the empty start-up project over it. */
let loaded = false;
/** IndexedDB could not be opened (some private windows): the project goes to localStorage, as before. */
let local = false;
/** How the worker saves, once the project is loaded: in IndexedDB or (local) localStorage, and the pictures it has. */
export const saveMode = () => ({ local, pictures: savedPictures });
/** Writes the project's text that the worker made (localStorage, when IndexedDB can't be used). */
export const storeProject = (text: string) => store(MOD_KEY, text);
/**
 * Saves the project from the page, at once: only when the tab is closed or hidden with a change the worker hasn't
 * saved yet (the worker may not get to it then). It copies the whole project, so it is never on the typing path.
 */
export function saveNow() {
  if (!loaded) return;
  const mod = $state.snapshot(app.mod) as Mod;
  const images = mod.images ?? [];
  const text = JSON.stringify({ ...mod, images: images.map(({ data, ...rest }) => ({ ...rest, data: '' })) });
  if (local) { store(MOD_KEY, text); return; }
  const sig = picturesSig(images);
  const pictures = sig !== savedPictures && images.every(i => i.data) ? Object.fromEntries(images.map(i => [i.name, i.data])) : null;
  // Not over another tab's newer save, nor over another project another tab opened.
  saveProject(text, tabIds.ids(), { proj: tabIds.proj, clock: tabIds.clock }, false, pictures)
    .then(r => { if (r === 'saved' && pictures) savedPictures = sig; })
    .catch(e => { app.status = 'Your work could not be saved in this browser: ' + (e?.message ?? e); console.error(app.status); });
}
/** The sync between tabs, as the page knows it (lib/sync.svelte.ts keeps it): the project's id, its parts' ids by
 *  their numbers in the page, and the clock. Used to save from the page when the tab closes. */
export const tabIds = {
  proj: '', clock: 0,
  of: new WeakMap<object, string>(),
  ids(): SavedIds {
    return { conversations: app.mod.conversations.map(c => this.of.get(c) ?? ''), items: app.mod.items.map(i => this.of.get(i) ?? '') };
  },
};
/** Puts the saved pictures' files back into the mod (those uploaded just before the page went away too: lib/idb.ts). */
async function loadPictures() {
  const { files, fresh } = await readPictures();
  for (const i of app.mod.images ?? []) if (!i.data && typeof files[i.name] === 'string') i.data = files[i.name];
  // a picture only kept as uploaded: the worker's first save writes the pictures again, with it
  savedPictures = fresh ? '' : picturesSig(app.mod.images ?? []);
  pruneNewPictures(new Set((app.mod.images ?? []).map(i => i.name))).catch(() => {});
}
/** Keeps a picture's file just uploaded at once (the worker's save comes a moment later; a reload may come first). */
export function keepUploaded(name: string, data: string) {
  if (local || !loaded) return Promise.resolve();
  return keepPicture(name, data).catch(e => { console.error('A picture could not be kept at once: ' + (e?.message ?? e)); });
}
const readMod = (text: string): Mod | null => {
  // A project saved by an older editor lacks newer fields; migrate it rather than crash on it.
  try { return migrateMod(JSON.parse(text)); } catch { return null; }
};
/**
 * Loads the saved project (once, before the editor starts). A project an older editor left in localStorage moves to
 * IndexedDB: it is written there, read back, and only then taken out of localStorage.
 */
export async function loadProject() {
  let saved: string | undefined, meta: SavedMeta | undefined, ids: SavedIds | undefined;
  try {
    saved = await kv<string | undefined>('readonly', st => st.get('project'));
    meta = await kv<SavedMeta | undefined>('readonly', st => st.get('meta')).catch(() => undefined);
    ids = await kv<SavedIds | undefined>('readonly', st => st.get('ids')).catch(() => undefined);
  }
  catch (e: any) {
    local = true;
    app.status = 'This browser can’t keep your project in IndexedDB, so it is kept in localStorage, which holds only a few megabytes. ' + (e?.message ?? '');
  }
  // The last edits of a page that went away before its save landed (lib/journal.ts): laid over the saved project, which
  // is then saved with them, before the journals go.
  let replayed: { text: string; ids: SavedIds | null } | null = null;
  const journals = local ? [] : readJournals(localStorage);
  if (journals.length && typeof saved === 'string') {
    replayed = replayJournals(saved, ids ?? null, meta ?? null, journals.map(x => x.j));
    if (replayed) {
      saved = replayed.text; ids = replayed.ids ?? undefined;
      meta = { proj: meta?.proj || 'p0', clock: Math.max(meta?.clock ?? 0, ...journals.map(x => x.j.clock)) };
    }
  }
  const legacy = (() => { try { return localStorage.getItem(MOD_KEY); } catch { return null; } })();
  const text = local ? legacy : typeof saved === 'string' ? saved : legacy;
  // A project saved before tabs were kept in sync has no id: every tab gives it the same one.
  app.givenSaved = { proj: meta?.proj || 'p0', ids: ids ?? null, clock: meta?.clock ?? 0 };
  // nothing saved: a new project, given as the saved one (so every tab that starts empty has the same)
  if (!text) app.mod = newMod();
  else {
    const m = readMod(text);
    app.mod = m ?? newMod();
    if (!m) {
      // Unreadable: keep a copy aside rather than write over it.
      if (!local) await kv('readwrite', st => st.put(text, 'project-unreadable')).catch(() => {});
      app.status = 'Your saved project could not be read, so the editor starts a new one. A copy of the old one is kept in this browser.';
    }
    if (m && !local && typeof saved !== 'string' && legacy) {
      try {
        await kv('readwrite', st => st.put(legacy, 'project'));
        if (await kv<string>('readonly', st => st.get('project')) === legacy) localStorage.removeItem(MOD_KEY);
      } catch (e: any) { local = true; app.status = 'Your project could not be moved into IndexedDB, so it stays in localStorage. ' + (e?.message ?? ''); }
    }
  }
  await loadPictures().catch(() => {});
  if (replayed && meta) await saveProject(replayed.text, replayed.ids ?? { conversations: [], items: [] }, meta, false)
    .then(() => dropJournals(localStorage)).catch(() => {});
  else if (journals.length) dropJournals(localStorage);
  loaded = true;
}
/** Another tab opened or started another project: this tab loads it too. */
export async function reloadProject() {
  if (local) return;
  const [text, meta, ids] = await Promise.all([
    kv<string | undefined>('readonly', st => st.get('project')),
    kv<SavedMeta | undefined>('readonly', st => st.get('meta')),
    kv<SavedIds | undefined>('readonly', st => st.get('ids')),
  ]);
  const m = typeof text === 'string' ? readMod(text) : null;
  // (the project this tab has already: nothing to do)
  if (!m || !meta || (meta.proj || 'p0') === tabIds.proj) return;
  // the pictures' files first, so the project is given whole
  const { files, fresh } = await readPictures();
  for (const i of m.images ?? []) if (!i.data && typeof files[i.name] === 'string') i.data = files[i.name];
  savedPictures = fresh ? '' : picturesSig(m.images ?? []);
  app.givenSaved = { proj: meta.proj || 'p0', ids: ids ?? null, clock: meta.clock };
  app.mod = m;
  app.status = 'Another tab opened a different mod, so this tab shows it too.';
}
/** The id across tabs of the i-th part of a list of the project just given. */
export const givenGid = (g: { proj: string; ids: SavedIds | null }, key: 'conversations' | 'items', i: number, n: number) =>
  (g.ids && Array.isArray(g.ids[key]) && g.ids[key].length === n && g.ids[key][i]) || loadGid(g.proj, key, i);

// --- IndexedDB (lib/idb.ts): the project, its pictures, the game index and the StoryMods folder ---
export const saveIndex = (ix: GameIndex) => kv('readwrite', s => s.put(ix, 'index'));
export const loadIndex = () => kv<GameIndex | undefined>('readonly', s => s.get('index')).then(ix => ix && ix.entities && ix.variables && ix.storypacks ? normalizeIndex(ix) : undefined);
export const saveHandle = (h: FileSystemDirectoryHandle) => kv('readwrite', s => s.put(h, 'storymods'));
export const loadHandle = () => kv<FileSystemDirectoryHandle | undefined>('readonly', s => s.get('storymods'));

export function setIndex(ix: GameIndex) {
  if (!ix || !ix.entities || !ix.variables || !ix.storypacks) throw new Error('That file isn’t the game index. Pick the file called game-index.json in the StoryMods folder.');
  app.index = normalizeIndex(ix);
  saveIndex(ix).then(() => tabs?.postMessage('index')).catch(e => { app.status = 'The game index could not be kept in this browser; you may have to pick it again next time. ' + (e?.message ?? ''); console.error(app.status); });
}

// The mod as last checked by the build worker (lib/sync.svelte.ts): its problems, which graphs it has, and the memory
// items it makes. Kept as it comes (not made deeply reactive): it is replaced whole after every build.
import type { BuildView } from './builder.ts';
class Build {
  out = $state.raw<BuildView | null>(null);
  /** Why the last check stopped (a bug of the editor, or a project it can't read), until a check completes again. */
  error = $state('');
}
export const build = new Build();

// --- The dialogue indexes (one per story; lib/dialogue.ts). The files are large, so they live outside the reactive
// state, in dxFiles; dx.version changes whenever one is added, so what reads them can depend on it. ---
import { dxFiles, loadAllDx, saveDx, checkDx, type DxFile } from './dialogue.ts';
export const dx = $state<{ version: number; packs: { pack: string; stamp: string; conversations: number }[] }>({ version: 0, packs: [] });
function refreshDx() {
  dx.packs = Object.values(dxFiles).map(f => ({ pack: f.pack, stamp: f.stamp, conversations: f.conversations.length })).sort((a, b) => a.pack.localeCompare(b.pack));
  dx.version++;
}
export function setDx(file: unknown) {
  const f = checkDx(file);
  dxFiles[f.pack] = f;
  refreshDx();
  saveDx(f).then(() => tabs?.postMessage('dx')).catch(e => { app.status = 'The dialogue index could not be kept in this browser; you may have to pick it again next time. ' + (e?.message ?? ''); console.error(app.status); });
}
/** The dialogue index of a story (reading dx.version, so it updates when one is connected). */
export function dxFor(pack: string): DxFile | null { void dx.version; return dxFiles[pack] ?? null; }
loadAllDx().then(list => { for (const f of list) if (!dxFiles[f.pack]) dxFiles[f.pack] = f; refreshDx(); }).catch(() => {});

// --- The records indexes (one per story; lib/records.ts), kept like the dialogue indexes: rx.version changes whenever
// one is added. ---
import { rxFiles, loadAllRx, saveRx, checkRx, type RxFile } from './records.ts';
export const rx = $state<{ version: number; packs: { pack: string; stamp: string; records: number }[] }>({ version: 0, packs: [] });
function refreshRx() {
  rx.packs = Object.values(rxFiles).map(f => ({ pack: f.pack, stamp: f.stamp, records: f.files.reduce((n, e) => n + e.records.length, 0) })).sort((a, b) => a.pack.localeCompare(b.pack));
  rx.version++;
}
export function setRx(file: unknown) {
  const f = checkRx(file);
  rxFiles[f.pack] = f;
  refreshRx();
  saveRx(f).then(() => tabs?.postMessage('rx')).catch(e => { app.status = 'The records index could not be kept in this browser; you may have to pick it again next time. ' + (e?.message ?? ''); console.error(app.status); });
}
/** The records index of a story (reading rx.version, so it updates when one is connected). */
export function rxFor(pack: string): RxFile | null { void rx.version; return rxFiles[pack] ?? null; }
/** Every records index the editor has (templates for a new record may come from another story's). */
export function rxAll(): RxFile[] { void rx.version; return Object.values(rxFiles); }
loadAllRx().then(list => { for (const f of list) if (!rxFiles[f.pack]) rxFiles[f.pack] = f; refreshRx(); }).catch(() => {});

// --- The war index (lib/warindex.ts): kept outside the reactive state like the dialogue indexes; war.version changes
// whenever it does. ---
import { checkWar, loadWar, saveWar, warStore, type WarIndex } from './warindex.ts';
export const war = $state<{ version: number; stamp: string; source: string; tiles: number; units: number }>({ version: 0, stamp: '', source: '', tiles: 0, units: 0 });
function refreshWar() {
  const w = warStore.current;
  war.stamp = w?.stamp ?? ''; war.source = w?.source ?? ''; war.tiles = w?.map.tiles.length ?? 0; war.units = w?.unitTypes.length ?? 0;
  war.version++;
}
export function setWar(file: unknown) {
  const w = checkWar(file);
  warStore.current = w;
  refreshWar();
  saveWar(w).then(() => tabs?.postMessage('war')).catch(e => { app.status = 'The war index could not be kept in this browser; you may have to pick it again next time. ' + (e?.message ?? ''); console.error(app.status); });
}
/** The war index (reading war.version, so it updates when one is connected). */
export function warNow(): WarIndex | null { void war.version; return warStore.current; }
loadWar().then(w => { if (w && !warStore.current) { warStore.current = w; refreshWar(); } }).catch(() => {});

// --- The other tabs: a game index, dialogue index or war index connected in one is loaded in the others; the set-up
// progress and the lessons done follow too. (The project itself is synced by the build worker: lib/tabsync.ts.) ---
const tabs: BroadcastChannel | null = typeof BroadcastChannel === 'function' ? new BroadcastChannel(syncChannel('modkit-tabs')) : null;
if (tabs) tabs.onmessage = (e: MessageEvent) => {
  if (e.data === 'index') loadIndex().then(ix => { if (ix) app.index = ix; }).catch(() => {});
  else if (e.data === 'dx') loadAllDx().then(list => { for (const f of list) dxFiles[f.pack] = f; refreshDx(); }).catch(() => {});
  else if (e.data === 'rx') loadAllRx().then(list => { for (const f of list) rxFiles[f.pack] = f; refreshRx(); }).catch(() => {});
  else if (e.data === 'war') loadWar().then(w => { if (w) { warStore.current = w; refreshWar(); } }).catch(() => {});
};
// A tab of another version of the Story Kit (one left open while the site was updated) doesn't follow this one's edits,
// nor this one its: each is told to reload. The channel's name never changes, so every version from this one on hears it.
const BUILD = import.meta.url;
const builds: BroadcastChannel | null = typeof BroadcastChannel === 'function' ? new BroadcastChannel('modkit-build') : null;
const OTHER_BUILD = 'Another tab has a different version of the Story Kit open (the site was updated). Reload your tabs, so that they follow each other’s changes again.';
if (builds) {
  builds.onmessage = (e: MessageEvent) => {
    const d = e.data as { t?: string; build?: string } | null;
    if (!d || typeof d.build !== 'string' || d.build === BUILD) return;
    app.status = OTHER_BUILD;
    if (d.t === 'hi') builds.postMessage({ t: 'here', build: BUILD });
  };
  builds.postMessage({ t: 'hi', build: BUILD });
}
addEventListener('storage', e => {
  if (e.key === SETUP_KEY) app.setup = loadSetup();
  else if (e.key === 'modkit.lessons') app.lessonsDone = loadLessons();
});
