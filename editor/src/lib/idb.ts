// The editor's IndexedDB store ("modkit", object store "kv"): the project, its pictures, the game index and the
// StoryMods folder. Used by the page (state.svelte.ts) and by the build worker, which saves the project.
// One connection per thread, kept open: read-write transactions on it run in the order they were made, so saves land
// in order.
let conn: Promise<IDBDatabase> | null = null;
function db(): Promise<IDBDatabase> {
  conn ??= new Promise<IDBDatabase>((res, rej) => {
    const r = indexedDB.open('modkit', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('kv');
    r.onsuccess = () => {
      // Another tab upgrading the database: let it, and open again next time.
      r.result.onversionchange = () => { r.result.close(); conn = null; };
      r.result.onclose = () => { conn = null; };
      res(r.result);
    };
    r.onerror = () => rej(r.error);
    r.onblocked = () => rej(new Error('the editor is open in another tab with an older version'));
  });
  conn.catch(() => { conn = null; });
  return conn;
}
export async function kv<T>(mode: IDBTransactionMode, f: (s: IDBObjectStore) => IDBRequest): Promise<T> {
  const d = await db();
  return new Promise<T>((res, rej) => {
    // Settle when the transaction does: a write that fails late (quota, say) aborts it after the request succeeded.
    const tx = d.transaction('kv', mode);
    const req = f(tx.objectStore('kv'));
    tx.oncomplete = () => res(req.result as T);
    tx.onabort = tx.onerror = () => rej(tx.error ?? req.error);
  });
}

/** The pictures' signature: their files are saved again only when it changes. */
export const picturesSig = (images: { name: string; data: string }[]) => images.map(i => `${i.name}:${i.data.length}:${i.data.slice(-16)}`).join('|');

/** Which project is saved (tabsync.ts): its id, the clock of the last edit in it, and its elements' ids across tabs. */
export interface SavedMeta { proj: string; clock: number }
export interface SavedIds { conversations: string[]; items: string[] }
/**
 * Saves the project's text with its ids and meta in one transaction, unless (without `force`) another project is saved
 * now ('other': another tab opened or started one) or the same project with a later edit than this tab has ('stale':
 * another tab saved newer work, which this tab gets anyway). Pictures' files, when given, are saved with it.
 */
export async function saveProject(text: string, ids: SavedIds, meta: SavedMeta, force: boolean, pictures?: Record<string, string> | null): Promise<'saved' | 'stale' | 'other'> {
  const d = await db();
  return new Promise((res, rej) => {
    const tx = d.transaction('kv', 'readwrite');
    const st = tx.objectStore('kv');
    let out: 'saved' | 'stale' | 'other' = 'saved';
    const r = st.get('meta');
    r.onsuccess = () => {
      const cur = r.result as SavedMeta | undefined;
      if (!force && cur && typeof cur.proj === 'string') {
        if ((cur.proj || 'p0') !== meta.proj) { out = 'other'; return; }
        if (cur.clock > meta.clock) { out = 'stale'; return; }
      }
      st.put(text, 'project');
      st.put(ids, 'ids');
      st.put(force || !cur ? meta : { proj: meta.proj, clock: Math.max(meta.clock, cur.clock) }, 'meta');
      if (pictures) st.put(pictures, 'pictures');
    };
    tx.oncomplete = () => res(out);
    tx.onabort = tx.onerror = () => rej(tx.error ?? r.error);
  });
}
