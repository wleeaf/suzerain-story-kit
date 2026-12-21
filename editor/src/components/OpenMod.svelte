<script lang="ts">
  // Opens a mod again: its zip as downloaded, its folder (StoryMods/<mod> in the game folder), or the project file
  // inside them. For a writer whose work in this browser is gone, or who works on another computer.
  import { app } from '../lib/state.svelte.ts';
  import { forgetToggles, goNow } from '../lib/write.svelte.ts';
  import { cameWithFiles, canPickFolder, madeFromManifest, modFromPick, noteHandFiles, OpenError } from '../lib/openmod.ts';
  import { openProject } from '../lib/history.svelte.ts';
  import { fileNamesOf } from '../lib/sync.svelte.ts';

  /** `line`: the one-line explanation above the buttons. */
  let { line = true }: { line?: boolean } = $props();
  const folder = canPickFolder();
  let busy = $state(false), error = $state(''), opened = $state('');

  async function open(e: Event) {
    const input = e.target as HTMLInputElement, files = [...(input.files ?? [])];
    input.value = ''; // so the same file can be chosen again
    if (!files.length) return;
    error = ''; opened = ''; busy = true;
    try {
      const m = await modFromPick(files, app.mod.pack);
      if ((app.mod.conversations.length || app.mod.items.length || app.mod.code?.length) && !confirm(`Open “${m.name}”? It replaces the mod you are editing now (Undo brings that one back).`)) return;
      if (cameWithFiles(m)) noteHandFiles(m, await fileNamesOf(m));
      openProject(m); forgetToggles(); goNow('/write');
      opened = `Opened “${m.name}”: ${m.conversations.length} conversation${m.conversations.length === 1 ? '' : 's'}, ${m.items.length} other item${m.items.length === 1 ? '' : 's'}${m.images?.length ? `, ${m.images.length} picture${m.images.length === 1 ? '' : 's'}` : ''}${m.audio?.length ? `, ${m.audio.length} music and sound file${m.audio.length === 1 ? '' : 's'}` : ''}${m.code?.length ? `, ${m.code.length} code file${m.code.length === 1 ? '' : 's'}` : ''}.`
        + (m.codeDlls?.length ? ` Its ${m.codeDlls.length === 1 ? 'library' : `${m.codeDlls.length} libraries`} in code/ (${m.codeDlls.join(', ')}) can’t be carried here: keep ${m.codeDlls.length === 1 ? 'it' : 'them'} in the game folder (see Code).` : '')
        + (madeFromManifest.has(m) ? ' It had no project file, so it opened from its mod.json' + (m.handFiles?.length ? `; the ${m.handFiles.length} file${m.handFiles.length === 1 ? '' : 's'} it has that were written by hand (${m.handFiles.slice(0, 2).join(', ')}${m.handFiles.length > 2 ? ', …' : ''}) stay in the game folder.` : '.')
          : m.handFiles?.length ? ` ${m.handFiles.length === 1 ? 'A file' : `${m.handFiles.length} files`} of its folder ${m.handFiles.length === 1 ? 'isn’t' : 'aren’t'} part of the project (${m.handFiles.slice(0, 2).join(', ')}${m.handFiles.length > 2 ? ', …' : ''}): keep ${m.handFiles.length === 1 ? 'it' : 'them'} in the game folder, the download doesn’t hold ${m.handFiles.length === 1 ? 'it' : 'them'}.` : '');
    } catch (x) {
      error = x instanceof OpenError ? x.message : 'That couldn’t be opened: ' + ((x as Error)?.message ?? x);
    } finally { busy = false; }
  }
</script>

<div class="openmod">
  {#if line}<p class="why">Lost your work in this browser? Open your mod’s zip or its folder from <code>StoryMods</code>.</p>{/if}
  <div class="row">
    <label class="btn" class:disabled={busy}>Open a mod’s zip or project file…<input type="file" accept=".zip,.json,application/zip,application/json" class="vh" onchange={open} disabled={busy} /></label>
    {#if folder}
      <label class="btn" class:disabled={busy}>Open a mod’s folder…<input type="file" webkitdirectory class="vh" onchange={open} disabled={busy} /></label>
    {/if}
  </div>
  {#if !folder}<p class="hint">This browser can’t open a whole folder; open the mod’s zip, or the <code>project.modkit.json</code> in its folder.</p>{/if}
  {#if busy}<p class="hint" role="status">Opening…</p>{/if}
  {#if opened}<p class="ok" role="status">{opened}</p>{/if}
  {#if error}<p class="err" role="alert">{error}</p>{/if}
</div>

<style>
  .openmod { margin: .5rem 0; }
  .why { margin: 0 0 .4rem; }
  .row { display: flex; flex-wrap: wrap; gap: .5rem; }
  .hint { color: var(--muted); font-size: .9em; margin: .35rem 0 0; }
  .ok { color: var(--good); margin: .35rem 0 0; }
  .err { color: var(--bad); margin: .35rem 0 0; }
  .disabled { opacity: .6; pointer-events: none; }
</style>
