<script lang="ts">
  // What an option changes, as rows: a number of the story (the top bar's first, then any other), goes up by, goes down
  // by or becomes, and the amount. A row left without a number or an amount is left out. Anything else (a yes/no the
  // story remembers, an action) is added in the editor afterwards.
  import VarPicker from '../../VarPicker.svelte';
  import NumberInput from '../../NumberInput.svelte';
  import type { StatRow } from '../../../lib/wizards/common.ts';

  let { rows = $bindable(), max = 6 }: { rows: StatRow[]; max?: number } = $props();
  const uid = $props.id();
  const add = () => (rows = [...rows, { v: '', op: 'add', val: '1' }]);
</script>

{#if rows.length}
  <ul class="stats">
    {#each rows as r, i}
      <li>
        <div class="v"><VarPicker bind:value={r.v} type="Integer" placeholder="Which number, e.g. Budget" /></div>
        <select aria-label="How it changes" bind:value={r.op}><option value="add">goes up by</option><option value="sub">goes down by</option><option value="set">becomes</option></select>
        <span class="n"><NumberInput label="By how much" bind:value={() => (r.val === '' ? null : Number(r.val)), v => (r.val = v == null ? '' : String(v))} blank /></span>
        <button class="small ghost" onclick={() => (rows = rows.filter((_, j) => j !== i))} aria-label="Remove this change">Remove</button>
      </li>
    {/each}
  </ul>
{:else}
  <p class="none" id="{uid}-none">Nothing changes yet.</p>
{/if}
{#if rows.length < max}<button class="small" onclick={add}>+ {rows.length ? 'Another change' : 'Change a number'}</button>{/if}

<style>
  .stats { list-style: none; margin: 0 0 10px; padding: 0; border-top: 1px solid var(--line); }
  .stats li { display: flex; flex-wrap: wrap; gap: 6px 8px; align-items: flex-start; padding: 8px 0; border-bottom: 1px solid var(--line-2); }
  .v { flex: 1 1 100%; min-width: 0; }
  .stats li > button { margin-left: auto; }
  .stats select { width: auto; flex: 0 0 auto; }
  .n :global(input) { width: 5.5rem; }
  .none { color: var(--muted); margin: 0 0 10px; }
</style>
