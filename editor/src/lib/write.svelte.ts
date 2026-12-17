// What the Write workspace and its list in the sidebar share: which groups of the list are open, and the actions that
// add, open and delete conversations and items.
import { app } from './state.svelte.ts';
import { route, go } from './router.svelte.ts';
import { newConversation, keyFor, usedKeys } from './model.ts';
import { familyOf, newItem, type ContentType } from './types/index.ts';
import { NARRATION, defaultKind } from './kinds.ts';

/** Which families of the list the writer opened or closed, kept while the page is open (until another mod opens). */
export const toggled: Record<string, boolean> = $state({});
export const forgetToggles = () => { for (const k of Object.keys(toggled)) delete toggled[k]; };

/** Whether the preview and problems panel is shown next to a form (the writer can hide it for a wider form). */
export const panel = $state({ open: (() => { try { return localStorage.getItem('storykit.panel') !== 'closed'; } catch { return true; } })() });
export function setPanel(open: boolean) {
  panel.open = open;
  try { localStorage.setItem('storykit.panel', open ? 'open' : 'closed'); } catch { /* private mode */ }
}

/** The part of #/write/… that is open: '' (overview), a conversation's number, 'item', 'memory', 'war', 'narrativewar'. */
export function writeParts() {
  const p = route.path.split('/').filter(Boolean);
  const sub = p[0] === 'write' ? p[1] ?? '' : '';
  return { sub, itemId: sub === 'item' ? p[2] ?? '' : '', index: /^\d+$/.test(sub) ? Number(sub) : -1 };
}

/** Change the route now, so the editor never shows a conversation under another one's number, even for a moment. */
export function goNow(path: string, replace = false) {
  if (replace) history.replaceState(history.state, '', '#' + path); else go(path);
  route.path = path;
}

/** After a new item or conversation opens, the cursor goes to its first box (its title), for keyboard users too; the
 *  title it was given is selected, so typing replaces it. */
export function focusForm() {
  setTimeout(() => {
    const el = document.getElementById('write-main')?.querySelector<HTMLInputElement | HTMLTextAreaElement>('input:not([type=search]):not([type=file]), textarea');
    el?.focus({ preventScroll: true }); el?.select();
  }, 60);
}

export function addItem(ty: ContentType) {
  const it = newItem(app.mod, ty);
  const f = familyOf(ty.id); if (f) toggled[f.id] = true;
  app.mod.items.push(it);
  go(`/write/item/${it.id}`);
  focusForm();
}

/** A new conversation of the story's usual kind; with `narration`, a narration event (The Neutral Lens). */
export function addConversation(narration = false) {
  const c = newConversation(keyFor(app.mod, narration ? 'New narration event' : 'New conversation'), narration ? NARRATION : defaultKind(app.mod.pack));
  const base = c.title;
  let n = 2;
  while (app.mod.conversations.some(o => o.title === c.title) || usedKeys(app.mod).has(c.key)) { c.title = `${base} ${n}`; c.key = keyFor(app.mod, c.title); n++; }
  app.mod.conversations.push(c);
  toggled.story = true;
  go(`/write/${app.mod.conversations.length - 1}`);
  focusForm();
}

export function removeItem(id: string) {
  const it = app.mod.items.find(i => i.id === id);
  if (!it || !confirm(`Delete “${it.title || 'Untitled'}”? This can’t be undone.`)) return;
  app.mod.items.splice(app.mod.items.indexOf(it), 1);
  if (writeParts().itemId === id) goNow('/write');
}

export function removeConversation(i: number) {
  if (!confirm(`Delete “${app.mod.conversations[i].title || 'Untitled'}”? This can’t be undone.`)) return;
  const open = writeParts().index;
  app.mod.conversations.splice(i, 1);
  // the open conversation stays open, one number up if it came after the deleted one
  if (open === i) goNow('/write');
  else if (open > i) goNow(`/write/${open - 1}`, true);
}
