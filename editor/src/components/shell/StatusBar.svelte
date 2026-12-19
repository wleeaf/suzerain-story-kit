<script lang="ts">
  // The status bar: the game's connection, saving, the mod's problems; on the right, its story and the Story Kit it
  // needs (mod.json "requiresKit", lib/kitversion.ts).
  import { app, build } from '../../lib/state.svelte.ts';
  import { storyName } from '../../lib/gameindex.ts';
  import { FIRST_KIT, KIT_VERSION, oldKit } from '../../lib/kitversion.ts';
  import { saveState } from '../../lib/sync.svelte.ts';
  import { problemCounts, whenText } from '../../lib/workbench.svelte.ts';

  const counts = $derived(problemCounts());
  const need = $derived(build.out?.requires?.version ?? FIRST_KIT);
  const because = $derived(build.out?.requires?.because ?? []);
  const behind = $derived(oldKit(app.index?.stamp));
</script>

<footer class="status" aria-label="Status">
  <a class="game" class:ok={!!app.index} href="#/setup" title={app.index ? 'The editor knows your game’s characters, places and turns' : 'Connect your game under Set up, step 3'}>
    <i aria-hidden="true"></i>{#if app.index}Game connected<span class="gv">{` · ${app.index.gameVersion}`}</span>{:else}Game not connected{/if}</a>
  {#if behind}<a class="upd" href="#/setup?update" onclick={() => { if (location.hash === '#/setup?update') document.getElementById('update')?.scrollIntoView({ block: 'start', behavior: 'smooth' }); }} title={`Your game has Story Kit ${behind}; Story Kit ${KIT_VERSION} is out. Set up shows how to update.`}><span class="long">Story Kit {behind} · update to {KIT_VERSION}</span><span class="short">Update kit</span></a>{/if}
  <span class="save" role="status">{saveState.pending ? 'Saving…' : saveState.at ? `Saved ${whenText(saveState.at)}` : 'Saved in this browser'}</span>
  <a class="probs" class:bad={counts.errors > 0} href="#/write/problems">
    {#if build.error}Can’t check the mod
    {:else if !build.out}Checking…
    {:else if counts.errors || counts.warnings}{counts.errors ? `${counts.errors} problem${counts.errors === 1 ? '' : 's'}` : ''}{counts.errors && counts.warnings ? ' · ' : ''}{counts.warnings ? `${counts.warnings} note${counts.warnings === 1 ? '' : 's'}` : ''}
    {:else}No problems{/if}</a>
  <span class="r">
    <span class="story">{storyName(app.index, app.mod.pack)}</span>
    {#if because.length}
      <span class="kit" title={`Players need the Story Kit ${need} or newer, for its ${because.join(' and ')}`}>Plays on Story Kit {need}+</span>
    {:else}
      <span class="kit" title={`Any Story Kit from ${FIRST_KIT} plays this mod`}>Plays on any Story Kit</span>
    {/if}
  </span>
</footer>

<style>
  .status { font-variant-numeric: tabular-nums; grid-area: status; position: sticky; bottom: 0; z-index: 70; height: var(--statusbar); display: flex; align-items: center; gap: 18px; padding: 0 14px; font-size: .9rem; color: var(--muted); background: var(--bg); border-top: 1px solid var(--line); white-space: nowrap; overflow: hidden; }
  a { color: inherit; text-decoration: none; }
  a:hover { color: var(--text); text-decoration: underline; }
  .game i { display: inline-block; width: 6px; height: 6px; border-radius: 50%; background: var(--warn-mark); margin-right: 6px; vertical-align: 1px; }
  .game.ok i { background: var(--dot-good); }
  .probs.bad { color: var(--bad); font-weight: 500; }
  .upd { color: var(--warn, var(--bad)); font-weight: 500; }
  .upd .short { display: none; }
  .r { margin-left: auto; display: flex; gap: 18px; }
  @media (max-width: 760px) { .save, .story, .upd .long { display: none; } .upd .short { display: inline; } .status { gap: 12px; padding: 0 10px; } }
  @media (max-width: 420px) { .kit, .gv { display: none; } }
</style>
