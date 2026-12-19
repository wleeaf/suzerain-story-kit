<script lang="ts">
  // The problems list: what must be fixed (red) and what is worth a look (amber).
  import { app, build } from '../lib/state.svelte.ts';
  import { go } from '../lib/router.svelte.ts';
  import { openCode } from './CodeFiles.svelte';
  // `only`: a conversation's number; `item`: an item's id. Without either, every problem of the mod.
  let { only, item, compact = false }: { only?: number; item?: string; compact?: boolean } = $props();
  const whole = $derived(only === undefined && item === undefined);
  const list = $derived((build.out?.problems ?? []).filter(p => whole || (only !== undefined && p.conv === only) || (item !== undefined && p.item === item))
    .sort((a, b) => (a.level === b.level ? 0 : a.level === 'error' ? -1 : 1)));
  const errors = $derived(list.filter(p => p.level === 'error').length);
</script>

{#if !app.index}
  <p class="muted small">Connect your game (in <a href="#/setup">Set up</a>) to check your mod.</p>
{:else}
  <div class="errata" class:compact class:clear={!list.length} class:has-errors={errors > 0}>
    <div class="eh"><b>{errors ? `${errors} to fix` : list.length ? 'Nothing blocks your mod' : 'No problems'}</b>{#if list.length - errors}<span>{list.length - errors} worth a look</span>{/if}</div>
    {#if !list.length}
      <p class="ok"><span class="tick" aria-hidden="true">✓</span>No problems found.</p>
    {:else}
      <ol>
        {#each list as p}
          <li class={p.level}>
            <span class="icon">{p.level === 'error' ? '●' : '▲'}</span>
            <span>
              {#if whole && p.conv !== undefined}
                <a href="#/write/{p.conv}" onclick={() => go(`/write/${p.conv}`)}>{app.mod.conversations[p.conv]?.title || 'A conversation'}</a>:
              {:else if whole && p.code !== undefined}
                <a href="#/write/code" onclick={() => openCode(p.code!)}>{p.code ? `code/${p.code}` : 'Code'}</a>:
              {:else if whole && p.item !== undefined}
                <a href="#/write/item/{p.item}" onclick={() => go(`/write/item/${p.item}`)}>{app.mod.items.find(i => i.id === p.item)?.title || 'An item'}</a>:
              {/if}
              {p.text}
            </span>
          </li>
        {/each}
      </ol>
      <p class="legend"><span class="error">● must be fixed</span> <span class="warning">▲ worth a look</span></p>
    {/if}
  </div>
{/if}

<style>
  .errata { position: relative; background: var(--surface); color: var(--text); padding: .7rem 1rem .8rem; margin: .4rem 0 .6rem; border: 1px solid var(--line); border-left: 4px solid var(--warn); border-radius: 8px; }
  .errata.has-errors { border-left-color: var(--bad); }
  .errata.clear { border-left-color: var(--good); }
  .eh { display: flex; justify-content: space-between; align-items: baseline; gap: 1rem; flex-wrap: wrap; padding: 0 0 .4rem; }
  .eh b { font-size: .95rem; }
  .has-errors .eh b { color: var(--bad); }
  .eh span { font-size: .85rem; color: var(--warn); font-weight: 600; }
  .clear .eh { display: none; }
  ol { list-style: none; margin: 0; padding: 0; }
  li { display: flex; gap: .55rem; font-size: .92rem; line-height: 1.45; padding: .45rem 0; border-top: 1px solid var(--line-2); }
  .icon { flex: none; font-size: .7rem; padding-top: .22rem; }
  .error .icon, .legend .error { color: var(--bad); }
  .warning .icon, .legend .warning { color: var(--warn); }
  li a { font-weight: 650; }
  .ok { display: flex; align-items: center; gap: .55rem; color: var(--good); font-weight: 650; margin: 0; }
  .tick { display: grid; place-items: center; width: 1.3rem; height: 1.3rem; border-radius: 50%; background: var(--good); color: var(--on-fill); font-size: .75rem; }
  .legend { font-size: .8rem; color: var(--muted); margin: .5rem 0 0; display: flex; gap: 1rem; flex-wrap: wrap; }
  .small { font-size: .9rem; }
  .compact { padding: .6rem .8rem .7rem; }
  .compact li { font-size: .88rem; }
</style>
