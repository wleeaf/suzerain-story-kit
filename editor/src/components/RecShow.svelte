<script lang="ts">
  // Fields of one of the game's records as the game has them, from the records index (types/gamerec.ts), in
  // teleprinter type: what a decision, bill or choice panel edit changes. Shown only; never copied into the mod. When
  // the game changed a field since the edit noted it, says so and offers to take the game's new version.
  import { app, rxFor } from '../lib/state.svelte.ts';
  import { fpValue } from '../lib/fingerprint.ts';
  import { rxRecord, valueAt } from '../lib/records.ts';
  import { ek, plainPath } from '../lib/types/gamerec.ts';
  import { typeById } from '../lib/types/index.ts';
  import type { Item } from '../lib/model.ts';
  import type { RecShowAt } from '../lib/types/schema.ts';

  let { top, at, empty = 'Pick it first.' }: {
    /** the item (the edit itself, also when the record shown is for a row of one of its lists) */ top: Item;
    at: RecShowAt | null; empty?: string;
  } = $props();
  const rx = $derived(rxFor(app.mod.pack));
  const rec = $derived(at ? rxRecord(rx, at.file, at.name) : undefined);
  const show = (v: unknown) => typeof v === 'string' ? v : v == null ? '' : JSON.stringify(v);
  const changed = (p: string) => {
    const was = at && top.expects?.[ek(at.file, at.name, p)];
    return !!rec && !!was && fpValue(valueAt(rec, p) ?? null) !== was;
  };
  const anyChanged = $derived(!!at && at.paths.some(changed));
  const label = (p: string) => { const s = plainPath(p, at?.word, at?.names); return s.charAt(0).toUpperCase() + s.slice(1); };
  function stillFits() { const ty = typeById(top.type); ty?.picked?.(top, '', app.mod.pack); }
</script>

{#if !at}
  <p class="none">{empty}</p>
{:else if !rec}
  <p class="none">{rx ? 'Your game doesn’t have it (any more).' : 'Connect the records index (Set up, step 3) to see it.'}</p>
{:else}
  <div class="orig telex torn">
    {#each at.paths as p}
      {#if valueAt(rec, p) !== undefined}
        <p class="tx-head"><span>{label(p)}</span></p>
        <p class="tx-line" class:empty={!show(valueAt(rec, p)).trim()} class:moved={changed(p)}>{show(valueAt(rec, p)).trim() || '(empty)'}</p>
      {/if}
    {/each}
  </div>
  {#if anyChanged}
    <p class="bad">The game changed this since you wrote your change, so the game will skip that part. Read it again; if your change still fits, <button class="small" onclick={stillFits}>It still fits</button></p>
  {/if}
{/if}

<style>
  .none { margin: .3rem 0; color: var(--muted); font: italic 400 .95rem/1.4 var(--type); }
  .orig { max-height: 16rem; overflow: auto; white-space: pre-wrap; margin: 0; }
  .tx-head { margin-top: .4rem; }
  .empty { color: var(--faint); font-style: italic; }
  .moved { outline: 2px solid var(--bad); outline-offset: 2px; }
  .bad { color: var(--bad); font: 600 .9rem/1.4 var(--body); margin: .4rem 0 0; }
</style>
