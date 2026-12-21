<script lang="ts">
  // A field of one of the game's own records as the game has it (from the dialogue index), in teleprinter type: what a
  // game text or decree edit changes. Shown only; never copied into the mod. When the game changed it since the edit
  // was written, says so and offers to accept the new version.
  import { app, dxFor } from '../lib/state.svelte.ts';
  import { fpValue } from '../lib/fingerprint.ts';
  import { gameRecord } from '../lib/types/schema.ts';
  import { fieldLabel, fieldText } from '../lib/types/textedit.ts';
  import type { Item } from '../lib/model.ts';

  let { item = $bindable(), paths }: { item: Item; paths: string[] } = $props();
  const ref = $derived(item.target ?? item.decree ?? '');
  const rec = $derived(gameRecord(dxFor(app.mod.pack), ref));
  const show = (v: unknown) => typeof v === 'string' ? v : v == null ? '' : JSON.stringify(v);
  const LABELS: Record<string, string> = { CostText: 'Cost', IsEnabled: 'Only available if', OnDecreeEnact: 'When enacted' };
  const label = (p: string) => LABELS[p.split('.').at(-1)!] ?? fieldLabel(p);
  const changed = (p: string) => !!rec && !!item.expects?.[p] && fpValue(fieldText(rec.fields, p)) !== item.expects[p];
</script>

{#if !ref}
  <p class="none">Pick it first.</p>
{:else if !rec}
  <p class="none">{dxFor(app.mod.pack) ? 'Your game doesn’t have it (any more).' : 'Connect the dialogue index (Set up, step 3) to see it.'}</p>
{:else}
  <div class="orig telex torn">
    {#each paths.filter(Boolean) as p}
      {#if fieldText(rec.fields, p) !== undefined}
        <p class="tx-head"><span>{label(p)}</span></p>
        <p class="tx-line" class:empty={!show(fieldText(rec.fields, p)).trim()}>{show(fieldText(rec.fields, p)).trim() || '(empty)'}</p>
        {#if changed(p)}
          <p class="bad">The game changed this since you wrote your change. <button class="small" onclick={() => { item.expects = { ...item.expects, [p]: fpValue(fieldText(rec.fields, p)) }; }}>It still fits</button></p>
        {/if}
      {/if}
    {/each}
  </div>
{/if}

<style>
  .none { margin: .3rem 0; color: var(--muted); font: italic 400 .95rem/1.4 var(--type); }
  .orig { max-height: 18rem; overflow: auto; white-space: pre-wrap; margin: 0; }
  .tx-head { margin-top: .4rem; }
  .empty { color: var(--faint); font-style: italic; }
  .bad { color: var(--bad); font: 600 .9rem/1.4 var(--body); }
</style>
