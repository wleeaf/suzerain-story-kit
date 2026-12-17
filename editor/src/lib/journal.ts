// The last edits, kept where a closing page can still write them. The build worker saves the project in IndexedDB a
// moment after each change, and the page saves what is left when it is hidden or closed; but IndexedDB is asynchronous,
// and a reload tears the page down before such a save lands: typing, then F5 within a moment, lost the last words.
//
// So when the page is hidden or goes away with changes the worker hasn't saved, it writes them synchronously to
// localStorage: the parts that changed since the last save (the conversations and items by their place in their
// list, or a whole list when its order changed; the project's own fields; its memory list). The next load lays them
// over the saved project, saves that, and removes the journal; a later save by the worker removes it too. IndexedDB
// stays the project's store: a journal holds only a moment's edits. Pictures' files are never in it: the list of
// pictures is (their names and sizes), and the page keeps a picture's file in IndexedDB as it is uploaded (lib/idb.ts
// keepPicture), so a picture uploaded just before a reload comes back whole.
import type { SavedIds, SavedMeta } from './idb.ts';

export const JOURNAL_PREFIX = 'storykit.journal:';
const LIST_KEYS = ['conversations', 'items'] as const;
type ListKey = typeof LIST_KEYS[number];

export interface Journal {
  v: 1;
  /** The project (its id across tabs) and the sync clock when the edits were made. */
  proj: string;
  clock: number;
  /** When it was written (replayed oldest first). */
  at: number;
  /** The project's own fields (not its lists or pictures), when they changed. */
  top?: Record<string, unknown>;
  /** The memory list, when it changed. */
  variables?: unknown[];
  /** The pictures (without their files), when they changed. */
  images?: unknown[];
  /** The music and sounds (without their files), when they changed. */
  audio?: unknown[];
  /** Per list: its length, and the elements that changed, by place; or the whole list (and its elements' ids across
   *  tabs), when its order changed. */
  lists: Partial<Record<ListKey, { len: number; els?: [number, unknown][]; all?: unknown[]; ids?: string[] }>>;
}

/** Whether a value read back is a journal. */
export function isJournal(j: any): j is Journal {
  return !!j && j.v === 1 && typeof j.proj === 'string' && typeof j.clock === 'number' && !!j.lists && typeof j.lists === 'object';
}

/**
 * The saved project with the journals laid over it, in the order they were written; null when none applies (another
 * project, or one saved since with newer edits). A journal that doesn't fit the saved project (a list of another
 * length) is skipped whole.
 */
export function replayJournals(text: string, ids: SavedIds | null, meta: SavedMeta | null, journals: Journal[]): { text: string; ids: SavedIds | null } | null {
  let project: any;
  try { project = JSON.parse(text); } catch { return null; }
  if (!project || typeof project !== 'object') return null;
  const proj = meta?.proj || 'p0', clock = meta?.clock ?? 0;
  let out: SavedIds | null = ids ? { conversations: [...(ids.conversations ?? [])], items: [...(ids.items ?? [])] } : null;
  let applied = 0;
  for (const j of [...journals].sort((a, b) => a.at - b.at)) {
    if ((j.proj || 'p0') !== proj || j.clock < clock) continue;
    // check first, so a journal is laid over whole or not at all
    const fits = LIST_KEYS.every(k => { const l = j.lists[k]; return !l || Array.isArray(l.all) || (Array.isArray(project[k]) && project[k].length === l.len && (l.els ?? []).every(([i]) => i >= 0 && i < l.len)); });
    if (!fits) continue;
    if (j.top) for (const [k, v] of Object.entries(j.top)) if (!LIST_KEYS.includes(k as ListKey) && k !== 'variables' && k !== 'images' && k !== 'audio') project[k] = v;
    if (Array.isArray(j.variables)) project.variables = j.variables;
    if (Array.isArray(j.images)) project.images = j.images;
    if (Array.isArray(j.audio)) project.audio = j.audio;
    for (const k of LIST_KEYS) {
      const l = j.lists[k];
      if (!l) continue;
      if (Array.isArray(l.all)) {
        project[k] = l.all;
        out = { conversations: out?.conversations ?? [], items: out?.items ?? [], [k]: Array.isArray(l.ids) && l.ids.length === l.all.length ? l.ids : l.all.map(() => '') };
      } else for (const [i, v] of l.els ?? []) project[k][i] = v;
    }
    applied++;
  }
  return applied ? { text: JSON.stringify(project), ids: out } : null;
}

/** The journals in localStorage (each tab writes its own). */
export function readJournals(store: Storage): { key: string; j: Journal }[] {
  const out: { key: string; j: Journal }[] = [];
  try {
    for (let i = 0; i < store.length; i++) {
      const key = store.key(i);
      if (!key?.startsWith(JOURNAL_PREFIX)) continue;
      try { const j = JSON.parse(store.getItem(key) ?? ''); if (isJournal(j)) out.push({ key, j }); } catch { /* a broken one is dropped below */ }
    }
  } catch { /* no localStorage */ }
  return out;
}
export function dropJournals(store: Storage) {
  try {
    const keys: string[] = [];
    for (let i = 0; i < store.length; i++) { const k = store.key(i); if (k?.startsWith(JOURNAL_PREFIX)) keys.push(k); }
    for (const k of keys) store.removeItem(k);
  } catch { /* no localStorage */ }
}
