// Editor state, kept in the browser (IndexedDB for the game index, localStorage for the mod being edited).
import { type Mod, newMod } from './model.ts';
import type { GameIndex } from './gameindex.ts';

const MOD_KEY = 'modkit.mod';

function loadMod(): Mod {
  try { const s = localStorage.getItem(MOD_KEY); if (s) return JSON.parse(s); } catch { /* fresh start */ }
  return newMod();
}

export interface SetupProgress { os: 'windows' | 'linux'; melon: boolean; runtime: boolean; started: boolean }
const SETUP_KEY = 'modkit.setup';
function loadSetup(): SetupProgress {
  try { const s = localStorage.getItem(SETUP_KEY); if (s) return JSON.parse(s); } catch { /* fresh */ }
  return { os: navigator.userAgent.includes('Windows') ? 'windows' : 'linux', melon: false, runtime: false, started: false };
}
export function saveSetup() { localStorage.setItem(SETUP_KEY, JSON.stringify(app.setup)); }

export const app = $state<{ mod: Mod; index: GameIndex | null; setup: SetupProgress; status: string; lessonsDone: string[] }>({
  mod: loadMod(), index: null, setup: loadSetup(), status: '',
  lessonsDone: JSON.parse(localStorage.getItem('modkit.lessons') ?? '[]'),
});
export function markLesson(id: string) {
  if (!app.lessonsDone.includes(id)) app.lessonsDone.push(id);
  localStorage.setItem('modkit.lessons', JSON.stringify(app.lessonsDone));
}

let saveTimer: ReturnType<typeof setTimeout> | undefined;
export function scheduleSave() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => localStorage.setItem(MOD_KEY, JSON.stringify(app.mod)), 300);
}

// --- IndexedDB for the (large) game index ---
function db(): Promise<IDBDatabase> {
  return new Promise((res, rej) => {
    const r = indexedDB.open('modkit', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('kv');
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}
async function kv<T>(mode: IDBTransactionMode, f: (s: IDBObjectStore) => IDBRequest): Promise<T> {
  const d = await db();
  return new Promise((res, rej) => {
    const req = f(d.transaction('kv', mode).objectStore('kv'));
    req.onsuccess = () => res(req.result as T);
    req.onerror = () => rej(req.error);
  });
}
export const saveIndex = (ix: GameIndex) => kv('readwrite', s => s.put(ix, 'index'));
export const loadIndex = () => kv<GameIndex | undefined>('readonly', s => s.get('index'));
export const saveHandle = (h: FileSystemDirectoryHandle) => kv('readwrite', s => s.put(h, 'storymods'));
export const loadHandle = () => kv<FileSystemDirectoryHandle | undefined>('readonly', s => s.get('storymods'));

export function setIndex(ix: GameIndex) {
  if (!ix || !ix.entities || !ix.variables || !ix.storypacks) throw new Error('That file isn’t the game index. Pick the file called game-index.json in the StoryMods folder.');
  app.index = ix;
  saveIndex($state.snapshot(ix) as GameIndex).catch(() => {});
}

// The mod compiled for the game, kept current by App (problems, preview and export read it).
import type { Compiled } from './compile.ts';
export const build = $state<{ out: Compiled | null }>({ out: null });
