<script lang="ts">
  // The note for a mod opened from its mod.json (made without the editor), or with files added by hand beside its
  // project's own: those the editor can't turn back into what it edits (data/ written by hand, and the like). They stay in the game folder; the download doesn't
  // hold them, so the writer is told, not left to find out (Mod.handFiles, lib/openmod.ts).
  import { app } from '../lib/state.svelte.ts';
  import { osPath } from '../lib/paths.ts';
  const list = $derived(app.mod.handFiles ?? []);
  const shown = $derived(list.length > 3 ? `${list.slice(0, 3).join(', ')} and ${list.length - 3} more` : list.join(', '));
  /** Opened with a project of its own: only some of its files are by hand. */
  const some = $derived(app.mod.conversations.length + app.mod.items.length + app.mod.variables.length > 0);
  const data = $derived(list.some(f => f.startsWith('data/')));
</script>

{#if list.length}
  <div class="callout warn hand" role="note">
    <b>{some ? 'Some of this mod’s files aren’t part of its project.' : `This mod’s ${data ? 'data/ was' : 'files were'} written by hand.`}</b> {some ? 'Its folder has' : 'It has'} {list.length === 1 ? 'a file' : `${list.length} files`} the editor can’t turn back
    into what it edits ({shown}){some ? ', added by hand or left from an earlier version' : ''}. {some ? (list.length === 1 ? 'That file stays' : 'Those files stay') : `The editor carries its code; ${list.length === 1 ? 'that file stays' : 'those files stay'}`} in the game folder, in
    <span class="nowrap"><code>{osPath(`StoryMods/${app.mod.id}`)}</code></span>. The zip you download here doesn’t hold {list.length === 1 ? 'it' : 'them'}: put the download in over that folder, not in place of it, and copy {list.length === 1 ? 'it' : 'them'} along when you share the mod.
    <button class="ghost small" onclick={() => delete app.mod.handFiles}>Forget this note</button>
  </div>
{/if}

<style>
  .nowrap { white-space: nowrap; }
  .hand button { margin-left: .3rem; }
</style>
