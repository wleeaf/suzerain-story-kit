// The page's side of the build worker (lib/build.worker.ts, lib/builder.ts). The worker keeps its own copy of the
// project; this sends it what changes, part by part, and takes back the checks (build.out), graphs and files.
//
// A big project can't be copied on every keystroke (the Zille War, 76 MB, took a second each time). So each
// conversation and each item has an effect of its own that copies only it, and runs again only when something in it
// changes; the lists send their order, the project's own fields, its memory list and its pictures go apart. Checking,
// compiling and saving happen in the worker, so typing never waits for them.
import { flushSync, untrack } from 'svelte';
import { app, build, dx, rx, givenGid, reloadProject, saveMode, saveNow, storeProject, tabIds, warNow } from './state.svelte.ts';
import { applyOp, newTabId, withExtras } from './tabsync.ts';
import { renameCollisions } from './autonames.ts';
import type { PageOp } from './build.worker.ts';
import { route } from './router.svelte.ts';
import { goNow } from './write.svelte.ts';
import { dxFiles } from './dialogue.ts';
import { rxFiles } from './records.ts';
import { LISTS, type ListKey, type ModMessage } from './builder.ts';
import type { FromWorker, ToWorker } from './build.worker.ts';
import type { FlowGraph } from './compile.ts';
import { withoutFiles } from './audio.ts';
import type { Mod } from './model.ts';
import { JOURNAL_PREFIX, type Journal } from './journal.ts';
import { histGiven, histNote, histNoteList, histQuiet, histSeen, histSeenList } from './history.svelte.ts';

let worker: Worker | null = null;
/** Changes sent, and the last one the worker has saved. */
let sent = 0, saved = 0;
let reqs = 0;
const waiting = new Map<number, (m: any) => void>();
let lastVars: any[] = [];

/** Graphs fetched from the worker, by key, with the build number they belong to (not deeply reactive: large). */
class Graphs { have = $state.raw<Record<string, { v: number; g: FlowGraph | null }>>({}); }
const graphs = new Graphs();
const asked = new Map<string, number>();

const post = (m: ToWorker) => worker?.postMessage(m);
// (sends run inside the sync's effects: the save state is read untracked, or every save would run them again)
const send = (m: ModMessage) => { post({ ...m, n: ++sent } as ToWorker); untrack(() => { if (savingOn && !saveState.pending) saveState.pending = true; }); return sent; };
/** What the status bar says about saving: changes not saved yet, and when the last save finished (ms since 1970).
 *  Only changes made after the project was loaded count (the first copy is saved only if something needs it). */
export const saveState = $state({ pending: false, at: 0 });
let savingOn = false;

// What was sent since the worker last saved, for the journal a closing page writes (lib/journal.ts): each element's
// last change, the project's own fields, the memory list, a list whose order changed, and a project just given.
const changed = new Map<object, number>();
let topAt = 0, varsAt = 0, imagesAt = 0, audioAt = 0, givenAt = 0;
const orderAt: Record<ListKey, number> = { conversations: 0, items: 0 };
const lastOrder: Record<ListKey, string> = { conversations: '', items: '' };
/** This page's journal (each tab writes its own), and the change it covers up to (0: none written). */
const journalKey = JOURNAL_PREFIX + Math.random().toString(36).slice(2, 10);
let journaled = 0;
function savedUpTo(n: number) {
  saved = Math.max(saved, n);
  if (saved >= sent) untrack(() => { saveState.pending = false; saveState.at = Date.now(); });
  for (const [el, at] of changed) if (at <= saved) changed.delete(el);
  if (journaled && journaled <= saved) { try { localStorage.removeItem(journalKey); } catch { /* none */ } journaled = 0; }
}

let uids = 1;
const uidOf = new WeakMap<object, number>();
const uid = (o: object) => { let u = uidOf.get(o); if (u === undefined) { u = uids++; uidOf.set(o, u); } return u; };

/** The elements of a project just given, and the plain objects they were given as (sent to the worker already). */
const givenAs = new WeakMap<object, object>();
/**
 * Whether a reactive value is still as it was given (reading all of it, so the effect that asks follows all of it,
 * unless a difference is found first; the caller then copies it, which reads the rest).
 */
function sameAs(a: any, b: any): boolean {
  if (a === b) return true;
  if (typeof a !== 'object' || a === null || typeof b !== 'object' || b === null) return false;
  if (Array.isArray(a)) {
    if (!Array.isArray(b) || a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) if (!sameAs(a[i], b[i])) return false;
    return true;
  }
  const ka = Object.keys(a);
  if (ka.length !== Object.keys(b).length) return false;
  for (const k of ka) if (!Object.prototype.hasOwnProperty.call(b, k) || !sameAs(a[k], b[k])) return false;
  return true;
}

/** The fields of the project sent whole (each by its own effect), and the lists sent element by element. */
const WHOLE = ['variables', 'images', 'audio'] as const;

export function startSync() {
  if (worker) return;
  worker = new Worker(new URL('./build.worker.ts', import.meta.url), { type: 'module' });
  worker.onmessage = (e: MessageEvent<FromWorker>) => {
    const m = e.data;
    switch (m.t) {
      case 'result': {
        build.error = '';
        if (!m.view) { build.out = null; break; }
        if (m.view.variables) lastVars = m.view.variables; else m.view.variables = lastVars;
        build.out = m.view;
        break;
      }
      case 'graph':
        if (asked.get(m.key) === m.v) asked.delete(m.key);
        graphs.have = { ...graphs.have, [m.key]: { v: m.v, g: m.g } };
        break;
      case 'saved': savedUpTo(m.n); break;
      case 'saveText': storeProject(m.text); savedUpTo(m.n); break;
      case 'saveError': app.status = 'Your work could not be saved in this browser: ' + m.message; console.error(app.status); break;
      case 'files': case 'zip': case 'names': waiting.get(m.req)?.(m); waiting.delete(m.req); break;
      case 'error': build.error = m.message; console.error('The check of your mod stopped: ' + m.message); break;
      case 'remote': applyRemote(m.n, m.ops); break;
      case 'gid': { const el = app.mod[m.key].find(x => uid(x) === m.uid); if (el) tabIds.of.set(el, m.gid); break; }
      case 'clock': tabIds.clock = m.clock; break;
      case 'switch': reloadProject().catch(e => console.error('The other tab’s project could not be loaded: ' + (e?.message ?? e))); break;
    }
  };

  $effect.root(() => {
    // The indexes: copied when they change (rarely).
    $effect(() => { post({ t: 'ix', ix: app.index }); });
    $effect(() => { void dx.version; post({ t: 'dx', files: Object.values(dxFiles) }); });
    $effect(() => { void rx.version; post({ t: 'rx', files: Object.values(rxFiles) }); });
    $effect(() => { post({ t: 'war', war: warNow() }); });

    // The project: all of it again when it is replaced (opened, or a new one), then part by part.
    $effect(() => {
      const mod = app.mod as unknown as Record<string, any>;
      const roots: Record<ListKey, Map<object, () => void>> = { conversations: new Map(), items: new Map() };
      // A project just given: its lists go to the worker as they were given, at once (copying them out of the reactive
      // state, element by element, takes seconds and twice the memory). Each element's effect then only checks, as it
      // starts following the element, that it is still as given, and sends it only if not.
      const given = app.given as unknown as Record<string, any> | null;
      app.given = null;
      // which project it is, for the sync between tabs: the saved one, or a new one (opened from a file, or started)
      const saved = app.givenSaved;
      app.givenSaved = null;
      const proj = saved?.proj ?? newTabId();
      tabIds.proj = proj;
      // undo and redo (lib/history.svelte.ts): each effect below reports its part, first as given, then each change
      untrack(histGiven);
      if (given) untrack(() => {
        const lists: Partial<Record<ListKey, unknown[]>> = {}, ids: Partial<Record<ListKey, number[]>> = {};
        for (const key of LISTS) {
          const was = given[key], live = mod[key];
          if (!Array.isArray(was) || !live || live.length !== was.length) continue;
          lists[key] = was;
          ids[key] = was.map((plain: object, i: number) => { const el = live[i]; givenAs.set(el, plain); return uid(el); });
        }
        const gids: Partial<Record<ListKey, string[]>> = {};
        for (const key of LISTS) {
          const live = mod[key] as object[] | undefined;
          if (!ids[key] || !live) continue;
          gids[key] = live.map((el, i) => { const g = saved ? givenGid(saved, key, i, live.length) : `${proj}.${key[0]}${i}`; tabIds.of.set(el, g); return g; });
        }
        try { givenAt = send({ t: 'load', lists, uids: ids, proj, gids, clock: saved?.clock ?? 0, fresh: !saved }); changed.clear(); }
        catch { for (const key of LISTS) for (let i = 0; i < (ids[key]?.length ?? 0); i++) givenAs.delete(mod[key][i]); }
      });
      // its own fields, and the order of all of them
      let topSeen = false;
      $effect(() => {
        const keys = Object.keys(mod);
        const value: Record<string, unknown> = {};
        for (const k of keys) if (!(LISTS as readonly string[]).includes(k)) value[k] = (WHOLE as readonly string[]).includes(k) ? undefined : $state.snapshot(mod[k]);
        topAt = send({ t: 'top', value, keys });
        untrack(() => { if (topSeen) histNote('top', value); else { topSeen = true; histSeen('top', value); } });
      });
      for (const k of WHOLE) {
        let seen = false;
        $effect(() => {
          const value = $state.snapshot(mod[k]);
          const at = send({ t: 'whole', key: k, value });
          if (k === 'variables') varsAt = at; else if (k === 'audio') audioAt = at; else imagesAt = at;
          untrack(() => { if (seen) histNote(k, value); else { seen = true; histSeen(k, value); } });
        });
      }
      for (const key of LISTS) {
        let listSeen = false;
        $effect(() => {
          const list: object[] = mod[key] ?? [];
          const live = new Set<object>(), order: number[] = [];
          for (let i = 0; i < list.length; i++) {
            const el = list[i];
            if (!el || typeof el !== 'object') continue;
            live.add(el);
            const u = uid(el);
            order.push(u);
            // each element's own effect: copies it (and so follows everything in it), sends it, again on each change
            if (!roots[key].has(el)) roots[key].set(el, $effect.root(() => {
              let seen = false;
              $effect(() => {
                const plain = givenAs.get(el);
                if (plain) { givenAs.delete(el); if (sameAs(el, plain)) { seen = true; untrack(() => histSeen(el, plain)); return; } }
                const value = $state.snapshot(el);
                changed.set(el, send({ t: 'el', key, uid: u, value }));
                untrack(() => { if (seen) histNote(el, value); else { seen = true; histSeen(el, value); } });
              });
            }));
          }
          for (const [el, stop] of roots[key]) if (!live.has(el)) { stop(); roots[key].delete(el); }
          const at = send({ t: 'list', key, uids: order });
          const els = list.filter(el => el && typeof el === 'object');
          untrack(() => { if (listSeen) histNoteList(key, els); else { listSeen = true; histSeenList(key, els); } });
          const sig = order.join(',');
          if (sig !== lastOrder[key]) { lastOrder[key] = sig; orderAt[key] = at; }
        });
      }
      return () => { for (const k of LISTS) { for (const stop of roots[k].values()) stop(); roots[k].clear(); } };
    });
  });
  // Saving starts once the first copy is on its way (the effects above run first).
  queueMicrotask(() => setTimeout(() => { post({ t: 'save', ...saveMode() }); savingOn = true; }, 0));
}

/** A graph of the last build ("edit:<key>" for a game conversation after the mod's edits): fetched from the worker
 *  when the build has a newer one; until then the one fetched before (or nothing). */
export function graphOf(key: string): FlowGraph | undefined {
  const v = build.out?.graphs[key];
  if (v === undefined) return undefined;
  const have = graphs.have[key];
  if ((!have || have.v !== v) && asked.get(key) !== v) { asked.set(key, v); post({ t: 'graph', key, v }); }
  return have?.g ?? undefined;
}

function ask<T>(m: { t: 'files' } | { t: 'zip'; name: string; prefix: string } | { t: 'names'; mod: Mod }): Promise<T> {
  const req = ++reqs;
  return new Promise<T>((res, rej) => {
    waiting.set(req, (r: any) => (r.error ? rej(new Error(r.error)) : res(m.t === 'zip' ? r.blob : m.t === 'names' ? r.names : r.files)));
    post({ ...m, req } as ToWorker);
  });
}
/** The mod folder's files, as the worker writes them from its copy (after the changes sent so far). */
export const modFilesNow = () => ask<Record<string, string | Uint8Array> | null>({ t: 'files' });
/** The names of the files a project about to be opened builds to, or null when it can't be built here. */
export const fileNamesOf = (mod: Mod) => ask<string[] | null>({ t: 'names', mod: withoutFiles(mod) }).catch(() => null);
/** The mod folder as a zip, under the folder `prefix`. */
export const modZipNow = (prefix: string) => ask<Blob | null>({ t: 'zip', name: '', prefix });

/**
 * Applies another tab's edits (batch `n`, from the worker). What the page then sends the worker, between begin and end,
 * is their echo, not edits of this tab: the page's own changes waiting to be sent go first.
 */
function applyRemote(n: number, ops: PageOp[]) {
  flushSync();
  // (another tab's edits are not this tab's to undo: the history follows them without making steps)
  histQuiet(() => { applyRemoteNow(n, ops); flushSync(); });
}
function applyRemoteNow(n: number, ops: PageOp[]) {
  post({ t: 'begin', n });
  const mod = app.mod as unknown as Record<string, any>;
  // the conversation open now, to follow it should its place change
  const parts = route.path.split('/').filter(Boolean);
  const openConv = parts[0] === 'write' && /^\d+$/.test(parts[1] ?? '') ? mod.conversations[Number(parts[1])] : undefined;
  const made = new Map<string, number>();
  const byUid = (key: ListKey) => new Map<number, object>((mod[key] as object[]).map(el => [uid(el), el]));
  const els: Partial<Record<ListKey, Map<number, object>>> = {};
  for (const op of ops) {
    if (op.order) continue;
    if (op.root.startsWith('t:')) { applyOp(mod, { ...op, path: [op.root.slice(2), ...op.path] }); continue; }
    const key = op.key!;
    if (op.uid !== undefined) {
      const el = (els[key] ??= byUid(key)).get(op.uid);
      if (el) applyOp(el, op);
    } else if (op.gid && !made.has(op.gid)) {
      // a part new in the other tab
      const list = mod[key] as object[];
      list.push(op.v as object);
      const el = list[list.length - 1], u = uid(el);
      made.set(op.gid, u);
      tabIds.of.set(el, op.gid);
      els[key]?.set(u, el);
      post({ t: 'bind', key, uid: u, gid: op.gid });
    }
  }
  for (const op of ops) {
    if (!op.order) continue;
    const key = op.key!, list = mod[key] as object[];
    const have = byUid(key);
    const remote = op.order.map(x => (typeof x === 'number' ? x : made.get(x))).filter((u): u is number => u !== undefined && have.has(u));
    const local = list.map(uid);
    // the order it should have; parts of this tab's it doesn't know yet stay after the one before them
    const next = withExtras(remote, local, new Set(op.removed ?? []));
    if (next.length !== local.length || next.some((u, i) => u !== local[i])) list.splice(0, list.length, ...next.map(u => have.get(u)!));
  }
  if (openConv) {
    const i = mod.conversations.indexOf(openConv);
    if (i >= 0 && String(i) !== parts[1]) goNow(`/write/${i}${parts.length > 2 ? '/' + parts.slice(2).join('/') : ''}`, true);
  }
  flushSync();
  post({ t: 'end', n });
  // two tabs that added at the same moment may have made the same name: renamed the same way in every tab (an edit of
  // this tab's, sent as any other)
  renameCollisions(app.mod, el => tabIds.of.get(el));
}

/**
 * Writes what the worker hasn't saved yet to this page's journal in localStorage, synchronously (lib/journal.ts): a
 * reload or a closing tab tears the page down before an IndexedDB save lands, and the next load lays the journal over
 * the saved project. Returns whether there was anything to keep.
 */
function writeJournal(): boolean {
  if (!worker) return false;
  flushSync();   // edits made just now, not sent yet
  if (saved >= sent || saveMode().local) return false;
  // A project just given (opened, or started) isn't saved yet at all: there is nothing to lay the edits over.
  if (givenAt > saved) return true;
  const mod = app.mod as unknown as Record<string, any>;
  const j: Journal = { v: 1, proj: tabIds.proj, clock: tabIds.clock, at: Date.now(), lists: {} };
  if (topAt > saved) {
    j.top = {};
    for (const k of Object.keys(mod)) if (!(LISTS as readonly string[]).includes(k) && !(WHOLE as readonly string[]).includes(k)) j.top[k] = $state.snapshot(mod[k]);
  }
  if (varsAt > saved) j.variables = $state.snapshot(mod.variables) as unknown[];
  // the pictures' names and sizes; their files are kept as they are uploaded (keepUploaded)
  if (imagesAt > saved) j.images = (mod.images ?? []).map((i: Record<string, unknown>) => ({ ...$state.snapshot(i) as object, data: '' }));
  // the music and sounds the same way
  if (audioAt > saved && mod.audio) j.audio = mod.audio.map((a: Record<string, unknown>) => ({ ...$state.snapshot(a) as object, data: '' }));
  for (const key of LISTS) {
    const list: object[] = mod[key] ?? [];
    if (orderAt[key] > saved) { j.lists[key] = { len: list.length, all: list.map(el => $state.snapshot(el)), ids: list.map(el => tabIds.of.get(el) ?? '') }; continue; }
    const els: [number, unknown][] = [];
    list.forEach((el, i) => { if ((changed.get(el) ?? 0) > saved) els.push([i, $state.snapshot(el)]); });
    if (els.length) j.lists[key] = { len: list.length, els };
  }
  try { localStorage.setItem(journalKey, JSON.stringify(j)); journaled = sent; } catch { /* too large, or no localStorage: the save below is all there is */ }
  return true;
}

// Closing, reloading or hiding the tab with a change the worker hasn't saved yet would lose it: keep it in the journal
// at once, and save it from here too (a hidden tab's save lands; a closing one's may not).
addEventListener('pagehide', () => { if (writeJournal()) saveNow(); });
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden' && writeJournal()) saveNow();
  // shown again: catch up with the other tabs (and load another project, if one of them opened one)
  if (document.visibilityState === 'visible') post({ t: 'wake' });
});
