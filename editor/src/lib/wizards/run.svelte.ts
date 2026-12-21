// Finishing a wizard on the page: its changes to the project are one undo step, the wizard closes and what it made
// opens in the editor, so the writer can keep going there.
import { app, keepUploaded } from '../state.svelte.ts';
import { histOneStep } from '../history.svelte.ts';
import { closeWizard } from '../workbench.svelte.ts';
import { goNow, toggled } from '../write.svelte.ts';
import { familyOf } from '../types/index.ts';
import type { Mod } from '../model.ts';

/** Runs a wizard's `make` on the project (it returns the route of what to open), as one undo step. */
export function finishWizard(make: (mod: Mod) => string) {
  let to = '';
  const had = new Set(app.mod.images.map(i => i.name));
  histOneStep(() => { to = make(app.mod); });
  // pictures uploaded in the wizard are kept in this browser at once, as an upload in a form is
  for (const img of app.mod.images) if (!had.has(img.name)) void keepUploaded(img.name, img.data);
  closeWizard();
  // the sidebar's family of what was made opens, as "+ New …" opens it
  const id = /^\/write\/item\/(.+)$/.exec(to)?.[1];
  const it = id ? app.mod.items.find(i => i.id === id) : undefined;
  const fam = it ? familyOf(it.type) : undefined;
  if (fam) toggled[fam.id] = true;
  goNow(to || '/write');
  window.scrollTo(0, 0);
}
