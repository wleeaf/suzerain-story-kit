// Editor state, kept in the browser (IndexedDB for the game index, localStorage for the mod being edited).
import { type Mod, newMod } from './model.ts';
import type { GameIndex } from './gameindex.ts';

const MOD_KEY = 'modkit.mod';

function loadMod(): Mod {
  try { const s = localStorage.getItem(MOD_KEY); if (s) return JSON.parse(s); } catch { /* fresh start */ }
  return newMod();
}

export const app = $state<{ mod: Mod; index: GameIndex | null; view: 'mod' | 'variables' | 'conversation' | 'help'; status: string }>({
  mod: loadMod(), index: null, view: 'mod', status: '',
});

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
  if (!ix || !ix.entities || !ix.variables || !ix.storypacks) throw new Error('This is not a game index file.');
  app.index = ix;
  saveIndex($state.snapshot(ix) as GameIndex).catch(() => {});
}
