// The build worker: keeps the editor's copy of the project (lib/builder.ts), checks and compiles it a moment after it
// changes, saves it in this browser, and writes the mod's files for a download. The page (lib/sync.svelte.ts) sends
// the changes and the indexes, and asks for graphs and files.
import { Builder, type ModMessage } from './builder.ts';
import { kv, picturesSig } from './idb.ts';
import { warStore } from './warindex.ts';
import { zip } from './zip.ts';
import './types/index.ts';

export type ToWorker =
  | (ModMessage & { n: number })
  | { t: 'ix'; ix: any }
  | { t: 'dx'; files: any[] }
  | { t: 'war'; war: any }
  /** Save from now on: in IndexedDB, or (`local`) by sending the text back for localStorage. */
  | { t: 'save'; local: boolean; pictures: string }
  | { t: 'graph'; key: string; v: number }
  | { t: 'files'; req: number }
  | { t: 'zip'; req: number; name: string; prefix: string };

export type FromWorker =
  | { t: 'result'; n: number; view: import('./builder.ts').BuildView | null; ms: number }
  | { t: 'graph'; key: string; v: number; g: any }
  | { t: 'saved'; n: number }
  | { t: 'saveText'; n: number; text: string }
  | { t: 'saveError'; n: number; message: string }
  | { t: 'files'; req: number; files: Record<string, string | Uint8Array> | null; error?: string }
  | { t: 'zip'; req: number; blob: Blob | null; error?: string }
  | { t: 'error'; message: string };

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
  kv('readwrite', st => st.put(text, 'project'))
    .then(() => { savedN = Math.max(savedN, at); post({ t: 'saved', n: at }); })
    .catch(e => post({ t: 'saveError', n: at, message: e?.message ?? String(e) }));
  const images = mod.images ?? [];
  const sig = picturesSig(images);
  if (sig !== savedPictures && images.every(i => i.data)) {
    savedPictures = sig;
    kv('readwrite', st => st.put(Object.fromEntries(images.map(i => [i.name, i.data])), 'pictures'))
      .catch(e => { savedPictures = ''; post({ t: 'saveError', n: at, message: 'pictures: ' + (e?.message ?? e) }); });
  }
}

self.onmessage = (e: MessageEvent<ToWorker>) => {
  const m = e.data;
  switch (m.t) {
    case 'top': case 'whole': case 'el': case 'list': case 'load':
      b.apply(m); n = m.n; schedule(); break;
    case 'ix': b.ix = m.ix; b.stale(); schedule(0); break;
    case 'dx': for (const f of m.files) b.dx[f.pack] = f; b.stale(); schedule(0); break;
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
