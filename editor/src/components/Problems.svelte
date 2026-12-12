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
  <p class="ok"><span class="tick" aria-hidden="true">✓</span>No problems found.</p>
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
  ul { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: .4rem; }
  li { display: flex; gap: .6rem; font-size: .9rem; line-height: 1.45; padding: .55rem .75rem; border-radius: 8px; border: 1px solid; animation: rise .3s var(--ease) backwards; }
  @keyframes rise { from { opacity: 0; transform: translateY(4px); } }
  li.error { background: var(--bad-soft); border-color: #ecc2ba; }
  li.warning { background: var(--warn-soft); border-color: #e9d5a9; }
  .icon { flex: none; font-size: .7rem; padding-top: .18rem; }
  .error .icon, .legend .error { color: var(--bad); }
  .warning .icon, .legend .warning { color: var(--warn); }
  li a { font-weight: 600; }
  .ok { display: flex; align-items: center; gap: .55rem; color: var(--good); font-weight: 600; margin: 0; padding: .55rem .8rem; border-radius: 8px; background: var(--good-soft); border: 1px solid #bcd8c2; }
  .tick { display: grid; place-items: center; width: 1.3rem; height: 1.3rem; border-radius: 50%; background: var(--good); color: #fff; font-size: .75rem; }
  .legend { font-family: var(--mono); font-size: .7rem; letter-spacing: .04em; color: var(--muted); margin: .6rem 0 0; display: flex; gap: 1rem; flex-wrap: wrap; }
  .small { font-size: .9rem; }
</style>
