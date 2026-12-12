<script lang="ts">
  import { app, build } from '../lib/state.svelte.ts';
  import { go } from '../lib/router.svelte.ts';
  let { only }: { only?: number } = $props();
  const list = $derived((build.out?.problems ?? []).filter(p => only === undefined || p.conv === only)
    .sort((a, b) => (a.level === b.level ? 0 : a.level === 'error' ? -1 : 1)));
</script>

{#if !app.index}
  <p class="muted small">Connect your game (in <a href="#/setup">Set up</a>) to check your mod.</p>
{:else if !list.length}
  <p class="ok">✓ No problems found.</p>
{:else}
  <ul>
    {#each list as p}
      <li class={p.level}>
        <span class="icon">{p.level === 'error' ? '●' : '▲'}</span>
        <span>
          {#if only === undefined && p.conv !== undefined}
            <a href="#/write/{p.conv}" onclick={() => go(`/write/${p.conv}`)}>{app.mod.conversations[p.conv]?.title || 'A conversation'}</a>:
          {/if}
          {p.text}
        </span>
      </li>
    {/each}
  </ul>
  <p class="legend"><span class="error">● must be fixed</span> <span class="warning">▲ worth a look</span></p>
{/if}

<style>
  ul { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: .45rem; }
  li { display: flex; gap: .5rem; font-size: .9rem; line-height: 1.4; }
  .icon { flex: none; font-size: .75rem; padding-top: .15rem; }
  .error .icon, .legend .error { color: var(--bad); }
  .warning .icon, .legend .warning { color: var(--warn); }
  .ok { color: var(--good); font-weight: 500; margin: 0; }
  .legend { font-size: .78rem; color: var(--muted); margin: .6rem 0 0; display: flex; gap: 1rem; }
  .small { font-size: .9rem; }
</style>
