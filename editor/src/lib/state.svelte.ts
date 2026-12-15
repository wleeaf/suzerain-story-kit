// Editor state, kept in the browser: the project, its pictures and the game index in IndexedDB; small settings in
// localStorage.
import { type Mod, migrateMod, newMod } from './model.ts';
import './types/index.ts';   // registers each content type's migration before the saved mod is read
import { type GameIndex, normalizeIndex } from './gameindex.ts';
import { kv, picturesSig } from './idb.ts';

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
  if (local) store(MOD_KEY, text);
  else kv('readwrite', st => st.put(text, 'project'))
    .catch(e => { app.status = 'Your work could not be saved in this browser: ' + (e?.message ?? e); console.error(app.status); });
  const sig = picturesSig(images);
  if (sig !== savedPictures && images.every(i => i.data)) {
    savedPictures = sig;
    kv('readwrite', st => st.put(Object.fromEntries(images.map(i => [i.name, i.data])), 'pictures'))
      .catch(e => { savedPictures = ''; app.status = 'Your pictures could not be saved in this browser: ' + (e?.message ?? e); });
  }
}
/** Puts the saved pictures' files back into the mod. */
async function loadPictures() {
  const files = await kv<Record<string, string> | undefined>('readonly', st => st.get('pictures')).catch(() => undefined);
  if (!files) return;
  for (const i of app.mod.images ?? []) if (!i.data && typeof files[i.name] === 'string') i.data = files[i.name];
  savedPictures = picturesSig(app.mod.images ?? []);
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
  let saved: string | undefined;
  try { saved = await kv<string | undefined>('readonly', st => st.get('project')); }
  catch (e: any) {
    local = true;
    app.status = 'This browser can’t keep your project in IndexedDB, so it is kept in localStorage, which holds only a few megabytes. ' + (e?.message ?? '');
  }
  const legacy = (() => { try { return localStorage.getItem(MOD_KEY); } catch { return null; } })();
  const text = local ? legacy : typeof saved === 'string' ? saved : legacy;
  if (text) {
    const m = readMod(text);
    if (m) app.mod = m;
    else {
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
  loaded = true;
}

// --- IndexedDB (lib/idb.ts): the project, its pictures, the game index and the StoryMods folder ---
export const saveIndex = (ix: GameIndex) => kv('readwrite', s => s.put(ix, 'index'));
export const loadIndex = () => kv<GameIndex | undefined>('readonly', s => s.get('index')).then(ix => ix && ix.entities && ix.variables && ix.storypacks ? normalizeIndex(ix) : undefined);
export const saveHandle = (h: FileSystemDirectoryHandle) => kv('readwrite', s => s.put(h, 'storymods'));
export const loadHandle = () => kv<FileSystemDirectoryHandle | undefined>('readonly', s => s.get('storymods'));

export function setIndex(ix: GameIndex) {
  if (!ix || !ix.entities || !ix.variables || !ix.storypacks) throw new Error('That file isn’t the game index. Pick the file called game-index.json in the StoryMods folder.');
  app.index = normalizeIndex(ix);
  saveIndex(ix).catch(e => { app.status = 'The game index could not be kept in this browser; you may have to pick it again next time. ' + (e?.message ?? ''); console.error(app.status); });
}

// The mod as last checked by the build worker (lib/sync.svelte.ts): its problems, which graphs it has, and the memory
// items it makes. Kept as it comes (not made deeply reactive): it is replaced whole after every build.
import type { BuildView } from './builder.ts';
class Build { out = $state.raw<BuildView | null>(null); }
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
  saveDx(f).catch(e => { app.status = 'The dialogue index could not be kept in this browser; you may have to pick it again next time. ' + (e?.message ?? ''); console.error(app.status); });
}
/** The dialogue index of a story (reading dx.version, so it updates when one is connected). */
export function dxFor(pack: string): DxFile | null { void dx.version; return dxFiles[pack] ?? null; }
loadAllDx().then(list => { for (const f of list) if (!dxFiles[f.pack]) dxFiles[f.pack] = f; refreshDx(); }).catch(() => {});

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
  saveWar(w).catch(e => { app.status = 'The war index could not be kept in this browser; you may have to pick it again next time. ' + (e?.message ?? ''); console.error(app.status); });
}
/** The war index (reading war.version, so it updates when one is connected). */
export function warNow(): WarIndex | null { void war.version; return warStore.current; }
loadWar().then(w => { if (w && !warStore.current) { warStore.current = w; refreshWar(); } }).catch(() => {});
