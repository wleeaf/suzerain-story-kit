// What the Workbench's chrome shares (the top bar, the sidebar, the status bar, the start screen): the download, a new
// mod, the things opened lately, and which of the chrome's pop-ups is open.
import { app, build } from './state.svelte.ts';
import { newMod } from './model.ts';
import { forgetToggles, goNow } from './write.svelte.ts';
import { download } from './exporter.ts';
import { modZipNow } from './sync.svelte.ts';
import { typeById } from './types/index.ts';
import { isNarration } from './kinds.ts';

/** The chrome's pop-ups: the search (Ctrl K), the sidebar as a drawer on a narrow screen, the mod menu, a wizard. */
export const ui = $state({ search: false, drawer: false, modMenu: false, wizard: '' });

const mac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
/** The search's shortcut, as the top bar shows it. */
export const searchKeys = mac ? '⌘K' : 'Ctrl K';

/** The mod's problems, by level, as the build worker found them. */
export function problemCounts() {
  let errors = 0, warnings = 0;
  for (const p of build.out?.problems ?? []) { if (p.level === 'error') errors++; else warnings++; }
  return { errors, warnings };
}

export const downloading = $state({ busy: false });
/** Downloads the mod's zip (asking first when it still has problems marked red). */
export async function downloadMod() {
  if (!build.out || downloading.busy) return;
  const { errors } = problemCounts();
  if (errors && !confirm(`Your mod still has ${errors} problem${errors === 1 ? '' : 's'} marked red. The game may skip those parts. Download anyway?`)) return;
  downloading.busy = true;
  try { const z = await modZipNow(app.mod.id); if (z) download(`${app.mod.id}-${app.mod.version}.zip`, z); }
  catch (e: any) { alert('The zip couldn’t be made: ' + e.message); }
  finally { downloading.busy = false; }
}

/** Replaces the mod with a new, empty one (after asking). */
export function startNewMod() {
  if (!confirm('Start a new, empty mod? The one you are editing now is replaced. Download it first if you want to keep it.')) return;
  app.mod = newMod(app.mod.pack); forgetToggles(); goNow('/write');
  window.scrollTo(0, 0);
}

// --- what was opened lately (the start screen's Recent), kept in this browser ---

const RECENT_KEY = 'storykit.recent';
/** `ref`: "c:<key>" for a conversation, "i:<id>" for any other item. */
interface Seen { ref: string; at: number }
function loadRecent(): Seen[] {
  try {
    const v = JSON.parse(localStorage.getItem(RECENT_KEY) ?? '[]');
    return Array.isArray(v) ? v.filter(x => x && typeof x.ref === 'string' && typeof x.at === 'number').slice(0, 20) : [];
  } catch { return []; }
}
export const recent = $state<{ list: Seen[] }>({ list: loadRecent() });
export function noteRecent(ref: string) {
  if (recent.list[0]?.ref === ref) return;
  recent.list = [{ ref, at: Date.now() }, ...recent.list.filter(x => x.ref !== ref)].slice(0, 20);
  try { localStorage.setItem(RECENT_KEY, JSON.stringify(recent.list)); } catch { /* not kept: fine */ }
}
/** The recent things that are still in the mod, newest first. */
export function recentEntries(n = 6): { href: string; title: string; kind: string; at: number }[] {
  const out: { href: string; title: string; kind: string; at: number }[] = [];
  for (const s of recent.list) {
    if (out.length >= n) break;
    if (s.ref.startsWith('c:')) {
      const i = app.mod.conversations.findIndex(c => c.key === s.ref.slice(2));
      if (i < 0) continue;
      const c = app.mod.conversations[i];
      out.push({ href: `#/write/${i}`, title: c.title || 'Untitled', kind: isNarration(c) ? 'Narration event' : 'Conversation', at: s.at });
    } else if (s.ref.startsWith('i:')) {
      const it = app.mod.items.find(x => x.id === s.ref.slice(2));
      if (!it) continue;
      const ty = typeById(it.type);
      out.push({ href: `#/write/item/${it.id}`, title: it.title || 'Untitled', kind: ty ? ty.label[0].toUpperCase() + ty.label.slice(1) : '', at: s.at });
    }
  }
  return out;
}

/** "14:20" today, "Yesterday", or the date. */
export function whenText(at: number): string {
  const d = new Date(at), now = new Date();
  const day = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diff = Math.round((day(now) - day(d)) / 86400000);
  if (diff === 0) return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  if (diff === 1) return 'Yesterday';
  return d.toLocaleDateString([], { day: 'numeric', month: 'short' });
}

// --- wizards (layer 3, later): the dialog frame is in place; the example wizard is behind a flag ---

/** Whether the wizards are switched on in this browser: localStorage "storykit.wizards" = "1", or ?wizards in the
 *  address. Until the real wizards are built, only the example wizard is behind it. */
export function wizardsOn(): boolean {
  try { return localStorage.getItem('storykit.wizards') === '1' || new URLSearchParams(location.search).has('wizards'); }
  catch { return false; }
}
export const openWizard = (id: string) => { ui.wizard = id; };
export const closeWizard = () => { ui.wizard = ''; };
