// The build worker: keeps the editor's copy of the project (lib/builder.ts), checks and compiles it a moment after it
// changes, saves it in this browser, and writes the mod's files for a download. The page (lib/sync.svelte.ts) sends
// the changes and the indexes, and asks for graphs and files.
import { Builder, LISTS, type ListKey, type ModMessage } from './builder.ts';
import { kv, picturesSig, saveProject, type SavedIds, type SavedMeta } from './idb.ts';
import { savedFiles } from './audio.ts';
import type { Mod } from './model.ts';
import { TabSync, diff, elRoot, getAt, LIST_ROOT, loadGid, newTabId, syncChannel, type Op, type ListChange } from './tabsync.ts';
import { warStore } from './warindex.ts';
import { rxFiles } from './records.ts';
import { zip } from './zip.ts';
import './types/index.ts';

export type ToWorker =
  | (ModMessage & { n: number })
  | { t: 'ix'; ix: any }
  | { t: 'dx'; files: any[] }
  /** The records indexes (lib/records.ts), read by the "Game record" type's check. */
  | { t: 'rx'; files: any[] }
  | { t: 'war'; war: any }
  /** Save from now on: in IndexedDB, or (`local`) by sending the text back for localStorage. */
  | { t: 'save'; local: boolean; pictures: string }
  | { t: 'graph'; key: string; v: number }
  | { t: 'files'; req: number }
  | { t: 'zip'; req: number; name: string; prefix: string }
  /** The names of the files a project about to be opened builds to. */
  | { t: 'names'; req: number; mod: Mod }
  /** The page applies another tab's edits (batch `n`): what it sends between begin and end is their echo. */
  | { t: 'begin'; n: number }
  | { t: 'end'; n: number }
  /** A part the page made for another tab's new one, with that one's id. */
  | { t: 'bind'; key: ListKey; uid: number; gid: string }
  /** The tab is shown again: catch up with the others. */
  | { t: 'wake' };

/** An edit of another tab as the page applies it: a part named by its number in the page (`uid`) or, when it is new
 *  here, by its id (`gid`); a list's order in numbers (ids for the new ones). */
export type PageOp = Omit<Op, 'lst'> & { key?: ListKey; uid?: number; gid?: string; lst?: ListChange;
  /** For the list of conversations or items: the parts in order (numbers; ids for the new ones), those removed. */
  order?: (number | string)[]; removed?: number[] };

export type FromWorker =
  | { t: 'result'; n: number; view: import('./builder.ts').BuildView | null; ms: number }
  | { t: 'graph'; key: string; v: number; g: any }
  | { t: 'saved'; n: number }
  | { t: 'saveText'; n: number; text: string }
  | { t: 'saveError'; n: number; message: string }
  | { t: 'files'; req: number; files: Record<string, string | Uint8Array> | null; error?: string }
  | { t: 'zip'; req: number; blob: Blob | null; error?: string }
  | { t: 'names'; req: number; names: string[] | null; error?: string }
  | { t: 'error'; message: string }
  /** Another tab's edits to apply (batch `n`). */
  | { t: 'remote'; n: number; ops: PageOp[] }
  /** The id given to a new part of this tab. */
  | { t: 'gid'; key: ListKey; uid: number; gid: string }
  /** The sync clock (for the page's own save on closing). */
  | { t: 'clock'; clock: number }
  /** Another project was opened in another tab: load it. */
  | { t: 'switch' };

const b = new Builder();
const post = (m: FromWorker) => (self as unknown as Worker).postMessage(m);
/** The number of the last change taken; results and saves say which change they are up to. */
let n = 0;
let saving: { local: boolean } | null = null;
let savedN = 0, savedPictures = '';
let timer: ReturnType<typeof setTimeout> | undefined;
let lastVars = '';

function schedule(wait = 120) {
  clearTimeout(timer);
  timer = setTimeout(run, wait);
}
function run() {
  timer = undefined;
  const at = n;
  const t = performance.now();
  let out = null;
  try { out = b.compile(); }
  catch (e: any) { post({ t: 'error', message: e?.message ?? String(e) }); console.error(e); }
  if (out) {
    const view = b.view(out);
    // the memory list is large (a big mod makes thousands of items): sent only when it changed
    const vars = JSON.stringify(view.variables);
    if (vars === lastVars) view.variables = null as any; else lastVars = vars;
    post({ t: 'result', n: at, view, ms: Math.round(performance.now() - t) });
  } else if (!b.ix) post({ t: 'result', n: at, view: null, ms: 0 });
  save();
}

function save() {
  if (!saving || savedN === n) return;
  const mod = b.project();
  if (!mod) return;
  const at = n;
  const text = b.textWithoutPictures(mod);
  if (saving.local) { post({ t: 'saveText', n: at, text }); savedN = at; return; }
  const ids: SavedIds = { conversations: b.orderOf('conversations').map(u => gids.conversations.get(u) ?? ''), items: b.orderOf('items').map(u => gids.items.get(u) ?? '') };
  const meta: SavedMeta = { proj: proj || 'p0', clock: sync.clock };
  const files = savedFiles(mod);
  const sig = picturesSig(files);
  const pictures = sig !== savedPictures && files.every(i => i.data) ? Object.fromEntries(files.map(i => [i.name, i.data])) : null;
  if (pictures) savedPictures = sig;
  const force = forceSave;
  forceSave = false;
  saveProject(text, ids, meta, force, pictures)
    .then(r => {
      savedN = Math.max(savedN, at); post({ t: 'saved', n: at });
      if (r === 'other') { if (pictures) savedPictures = ''; post({ t: 'switch' }); }
      else if (r === 'stale' && pictures) savedPictures = '';
      if (force) bc?.postMessage({ t: 'switch', from: tab, proj });
    })
    .catch(e => { if (pictures) savedPictures = ''; post({ t: 'saveError', n: at, message: e?.message ?? String(e) }); });
}

// --- The sync between tabs (tabsync.ts) ---
const tab = newTabId();
const sync = new TabSync(tab);
// a list as the worker's copy has it (before the change being compared): for its places, the first time
sync.baseOf = (root, path, kf) => {
  if (root.startsWith('L:')) { const key = root.slice(2) as ListKey; return b.orderOf(key).map(u => gidFor(key, u)); }
  const part = root.startsWith('t:') ? (b.wholeOf(root.slice(2)) ?? b.topOf(root.slice(2)))
    : (() => { const key: ListKey = root[0] === 'c' ? 'conversations' : 'items'; const u = uids.get(root.slice(2)); return u === undefined ? undefined : b.elOf(key, u); })();
  const arr = getAt(part, path);
  return Array.isArray(arr) ? arr.map((x: any) => x?.[kf]) : undefined;
};
/** The project open now (its id across tabs), and whether this tab has just opened or started it (saved at once). */
let proj = '';
let forceSave = false;
/** Each part's id across tabs, by its number in the page, and back. */
const gids: Record<ListKey, Map<number, string>> = { conversations: new Map(), items: new Map() };
const uids = new Map<string, number>();
let gidN = 0;
function gidFor(key: ListKey, uid: number): string {
  let g = gids[key].get(uid);
  if (g === undefined) { g = `${tab}.${++gidN}`; gids[key].set(uid, g); uids.set(g, uid); post({ t: 'gid', key, uid, gid: g }); }
  return g;
}
/** What the page sends just after a project is loaded is that project, not an edit. */
let initial = new Set<string>();
let fixes: Op[] = [];
const bc: BroadcastChannel | null = typeof BroadcastChannel === 'function' ? new BroadcastChannel(syncChannel('modkit-sync')) : null;
let seq = 0;
const lastSeq = new Map<string, number>();
let outgoing: Op[] = [];
let outTimer: ReturnType<typeof setTimeout> | undefined;
let clockSent = -1;
function postClock() { if (sync.clock !== clockSent) { clockSent = sync.clock; post({ t: 'clock', clock: sync.clock }); } }
function broadcast(ops: Op[]) {
  if (!ops.length) return;
  outgoing.push(...ops);
  // a new part comes as its list's order and then the part: sent together
  outTimer ??= setTimeout(() => {
    outTimer = undefined;
    if (outgoing.length && bc && proj) bc.postMessage({ t: 'ops', from: tab, proj, seq: ++seq, ops: outgoing });
    outgoing = [];
  }, 15);
  postClock();
}
const hello = () => bc?.postMessage({ t: 'hello', from: tab, proj });

/** Compares what the page sent with the copy, before the copy takes it: this tab's edits go to the others. */
function track(m: ModMessage) {
  if (m.t === 'load') {
    if (m.proj === undefined) return;
    const was = proj;
    proj = m.proj || 'p0';
    if (proj !== was) { sync.reset(); lastSeq.clear(); }
    sync.clock = Math.max(sync.clock, m.clock ?? 0);
    uids.clear();
    for (const key of LISTS) {
      gids[key].clear();
      (m.uids[key] ?? []).forEach((u, i) => { const g = m.gids?.[key]?.[i] || loadGid(proj, key, i); gids[key].set(u, g); uids.set(g, u); });
    }
    initial = new Set(['top', 'whole:variables', 'whole:images', 'whole:audio', 'list:conversations', 'list:items']);
    if (m.fresh) forceSave = true; else hello();
    postClock();
    return;
  }
  if (!proj) return;
  const edits = (root: string, old: unknown, value: unknown) => {
    const d = old === undefined ? [{ path: [], v: value }] : diff(old, value);
    if (!d.length) return;
    if (sync.echoing) { const r = sync.echo(root, old, value, d); broadcast(r.local); fixes.push(...r.fix); }
    else broadcast(sync.local(d.map(e => ({ ...e, root }))));
  };
  if (m.t === 'el') edits(elRoot(m.key, gidFor(m.key, m.uid)), b.elOf(m.key, m.uid), m.value);
  else if (m.t === 'list') {
    const was = b.orderOf(m.key).map(u => gidFor(m.key, u)), now = m.uids.map(u => gidFor(m.key, u));
    if (initial.delete('list:' + m.key)) return;
    // applying another tab's order: this tab's goes back only if its merge kept something that order lacked
    if (sync.echoing) { fixes.push(...sync.echoOrder(LIST_ROOT[m.key], now)); return; }
    if (was.length === now.length && was.every((g, i) => g === now[i])) return;
    const live = new Set(now);
    broadcast(sync.local([{ root: LIST_ROOT[m.key], path: [], lst: { kf: 'id', order: now, removed: was.filter(g => !live.has(g)), add: {} } }]));
  } else if (m.t === 'top') {
    if (initial.delete('top')) return;
    for (const [k, v] of Object.entries(m.value)) if (v !== undefined) edits('t:' + k, b.topOf(k), v);
  } else if (m.t === 'whole') {
    if (initial.delete('whole:' + m.key)) return;
    edits('t:' + m.key, b.wholeOf(m.key), m.value);
  }
}

/** Another tab's edits: those this tab takes go to its page. */
function take(ops: Op[]) {
  const r = sync.remote(ops);
  toPage(r.n, r.ops);
}
function toPage(n: number, ops: Op[]) {
  const out: PageOp[] = [];
  for (const op of ops) {
    if (op.root.startsWith('L:')) {
      // the list of conversations or items: in the page's numbers (ids for parts new there)
      const key = op.root.slice(2) as ListKey, ch = op.lst!;
      out.push({ s: op.s, root: op.root, path: [], key, order: ch.order.map(g => uids.get(g) ?? g),
        removed: ch.removed.map(g => uids.get(g)).filter((u): u is number => u !== undefined) });
      continue;
    }
    if (op.root.startsWith('t:')) { out.push(op as PageOp); continue; }
    const key: ListKey = op.root.startsWith('c:') ? 'conversations' : 'items', gid = op.root.slice(2);
    const uid = uids.get(gid);
    if (uid !== undefined) out.push({ ...op, key, uid } as PageOp);
    else if (!op.path.length) out.push({ ...op, key, gid } as PageOp);   // a part new here (its place: its list's order)
  }
  if (out.length) post({ t: 'remote', n, ops: out });
  postClock();
}

bc?.addEventListener('message', (e: MessageEvent) => {
  const m = e.data;
  if (!m || m.from === tab || !proj) return;
  if (m.t === 'switch') { if (m.proj !== proj) post({ t: 'switch' }); return; }
  if (m.proj !== proj) return;
  if (m.t === 'hello') {
    const ops = sync.recent(), places = sync.placesNow();
    if (ops.length || places.length) bc!.postMessage({ t: 'ops', from: tab, proj, to: m.from, ops, places });
    return;
  }
  if (m.t === 'ops') {
    if (m.to && m.to !== tab) return;
    if (m.seq) {
      // a message of that tab missed (this tab slept): catch up
      const last = lastSeq.get(m.from);
      if (last !== undefined && m.seq > last + 1) hello();
      lastSeq.set(m.from, m.seq);
    }
    // a catch-up: the lists' places as the other tab has them, then the edits of the last minute
    if (m.places?.length) { const f = sync.adoptPlaces(m.places); toPage(sync.fixBatch(f).n, f); }
    take(m.ops);
  }
});

self.onmessage = (e: MessageEvent<ToWorker>) => {
  const m = e.data;
  switch (m.t) {
    case 'top': case 'whole': case 'el': case 'list': case 'load':
      track(m); b.apply(m); n = m.n; schedule(); break;
    case 'begin': sync.echoing = m.n; break;
    case 'end': {
      sync.done(m.n);
      if (fixes.length) { const f = sync.fixBatch(fixes); fixes = []; toPage(f.n, f.ops); }
      break;
    }
    case 'bind': gids[m.key].set(m.uid, m.gid); uids.set(m.gid, m.uid); break;
    case 'wake':
      // another tab may have opened another project meanwhile
      kv<SavedMeta | undefined>('readonly', st => st.get('meta'))
        .then(meta => { if (meta && proj && meta.proj !== proj) post({ t: 'switch' }); else hello(); })
        .catch(() => hello());
      break;
    case 'ix': b.ix = m.ix; b.stale(); schedule(0); break;
    case 'dx': for (const f of m.files) b.dx[f.pack] = f; b.stale(); schedule(0); break;
    case 'rx': for (const f of m.files) rxFiles[f.pack] = f; b.stale(); schedule(0); break;
    case 'war': b.war = m.war; warStore.current = m.war; b.stale(); schedule(0); break;
    case 'save':
      // From now on (the project is loaded): saved once now, as the editor always did on start, then after changes.
      // The pictures' files are saved only when they differ from the ones loaded.
      saving = { local: m.local }; savedPictures = m.pictures; savedN = -1; schedule();
      break;
    case 'graph': {
      // a graph of the last build (built now if a change is waiting)
      if (timer !== undefined) { clearTimeout(timer); run(); }
      const out = b.compile();
      post({ t: 'graph', key: m.key, v: m.v, g: out?.graphs[m.key] ?? null });
      break;
    }
    case 'names':
      try { post({ t: 'names', req: m.req, names: b.namesOf(m.mod) }); }
      catch (x: any) { post({ t: 'names', req: m.req, names: null, error: x?.message ?? String(x) }); }
      break;
    case 'files': case 'zip': {
      if (timer !== undefined) { clearTimeout(timer); run(); }
      try {
        const files = b.files();
        if (m.t === 'files') post({ t: 'files', req: m.req, files });
        else post({ t: 'zip', req: m.req, blob: files ? zip(Object.fromEntries(Object.entries(files).map(([k, v]) => [`${m.prefix}/${k}`, v]))) : null });
      } catch (x: any) {
        if (m.t === 'files') post({ t: 'files', req: m.req, files: null, error: x?.message ?? String(x) });
        else post({ t: 'zip', req: m.req, blob: null, error: x?.message ?? String(x) });
      }
      break;
    }
  }
};
