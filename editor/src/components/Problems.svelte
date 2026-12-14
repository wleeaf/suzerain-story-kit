<script lang="ts">
  // The problems list, as an errata slip stapled to the page. Its stamp says whether the mod passes.
  import { app, build } from '../lib/state.svelte.ts';
  import { go } from '../lib/router.svelte.ts';
  import Stamp from './Stamp.svelte';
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
  <div class="errata" class:compact class:clear={!list.length}>
    <span class="staple" aria-hidden="true"></span>
    <div class="eh" aria-hidden="true"><span>Errata slip</span><span>{list.length ? `${list.length} item${list.length === 1 ? '' : 's'}` : 'Nil'}</span></div>
    {#key `${errors}-${list.length}`}
      <span class="verdict" class:inflow={list.length > 0}>
        {#if errors}<Stamp text="Returned for correction" tone="red" rot={-4} size={compact ? .66 : .95} />
        {:else if list.length}<Stamp text="Received" tone="violet" rot={-5} size={compact ? .7 : .95} date />
        {:else}<Stamp text="Approved" tone="green" rot={-7} size={compact ? .8 : 1.05} />{/if}
      </span>
    {/key}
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
  .errata {
    position: relative; background: #fffdf4 var(--grain); color: var(--text); padding: .6rem 1rem .85rem; margin: .4rem 0 .6rem;
    box-shadow: 0 1px 2px #0000002e, 0 8px 16px -10px #0000004d; transform: rotate(-.25deg);
    border-top: 3px solid var(--bad);
  }
  .errata.clear { border-top-color: var(--good); }
  .staple { position: absolute; left: 1.2rem; top: -.55rem; width: 1.6rem; height: .32rem; border-radius: 2px; background: linear-gradient(#e9ece8, #8d938e); box-shadow: 0 1px 1px #0005; rotate: -4deg; }
  .eh { display: flex; justify-content: space-between; gap: 1rem; font: 700 .7rem/1 var(--caps); letter-spacing: .18em; text-transform: uppercase; color: var(--form); padding: .2rem 0 .5rem; border-bottom: 1px solid var(--rule-2); margin-bottom: .6rem; padding-right: 0; }
  .verdict { position: absolute; right: .9rem; top: 1.75rem; pointer-events: none; z-index: 1; }
  /* with problems listed, the stamp gets a line of its own under the heading, so it never covers their text */
  .verdict.inflow { position: static; display: flex; justify-content: flex-end; margin: -.3rem .1rem .15rem; }
  ol { list-style: none; margin: 0; padding: 0; counter-reset: e; }
  li { counter-increment: e; display: flex; gap: .55rem; font-size: .92rem; line-height: 1.45; padding: .45rem .2rem; border-bottom: 1px dashed var(--rule-2); animation: rise .3s var(--ease) backwards; }
  @keyframes rise { from { opacity: 0; transform: translateY(4px); } }
  li::before { content: counter(e) "."; flex: none; width: 1.4rem; font: 700 .9rem/1.6 var(--type); color: var(--typed); }
  .icon { flex: none; font-size: .7rem; padding-top: .22rem; }
  .error .icon, .legend .error { color: var(--bad); }
  .warning .icon, .legend .warning { color: var(--warn); }
  li a { font-weight: 700; }
  .ok { display: flex; align-items: center; gap: .55rem; color: var(--good); font: 700 1rem/1.3 var(--type); margin: .2rem 0 .1rem; min-height: 2.4rem; padding-right: 8rem; }
  .tick { display: grid; place-items: center; width: 1.3rem; height: 1.3rem; border: 1.5px solid var(--good); font-size: .8rem; }
  .legend { font: 600 .74rem/1 var(--caps); letter-spacing: .1em; text-transform: uppercase; color: var(--muted); margin: .7rem 0 0; display: flex; gap: 1rem; flex-wrap: wrap; }
  .small { font-size: .9rem; }
  .compact { padding: .5rem .8rem .7rem; }
  .compact .verdict:not(.inflow) { top: 1.6rem; right: .6rem; }
  .compact li { font-size: .86rem; }
  .compact .ok { padding-right: 6rem; font-size: .92rem; }
  @media (max-width: 560px) { .verdict:not(.inflow) { top: 1.9rem; } }
</style>
