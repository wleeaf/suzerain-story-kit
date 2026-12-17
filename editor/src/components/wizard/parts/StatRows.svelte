<script lang="ts">
  // Changes to the story's numbers as rows: [the number] [goes up by / goes down by / becomes] [amount]. The top bar's
  // numbers come first in the picker. Rows left without a number or an amount are left out (lib/wizards/common.ts
  // changesOf).
  import VarPicker from '../../VarPicker.svelte';
  import type { StatRow } from '../../../lib/wizards/common.ts';

  let { rows = $bindable(), max = 6 }: { rows: StatRow[]; max?: number } = $props();
  const uid = $props.id();
  const add = () => (rows = [...rows, { v: '', op: 'add', val: '1' }]);
</script>

{#if rows.length}
  <ul class="stats">
    {#each rows as r, i}
      <li>
        <div class="v"><VarPicker bind:value={r.v} type="Integer" placeholder="Pick a number, e.g. Budget" /></div>
        <select aria-label="How it changes" bind:value={r.op}>
          <option value="add">goes up by</option><option value="sub">goes down by</option><option value="set">becomes</option>
        </select>
        <input id="{uid}-a{i}" aria-label="By how much" type="number" step="1" bind:value={r.val} />
        <button class="small ghost" onclick={() => (rows = rows.filter((_, j) => j !== i))} aria-label="Remove this change">Remove</button>
      </li>
    {/each}
  </ul>
{:else}
  <p class="none">Nothing changes yet.</p>
{/if}
{#if rows.length < max}<button class="small" onclick={add}>+ {rows.length ? 'Another number' : 'Change a number'}</button>{/if}

<style>
  .stats { list-style: none; margin: 0 0 10px; padding: 0; border-top: 1px solid var(--line); }
  .stats li { display: grid; grid-template-columns: minmax(0, 1fr) auto 5rem auto; gap: 8px; align-items: center; padding: 8px 0; border-bottom: 1px solid var(--line-2); }
  .v { min-width: 0; }
  .none { color: var(--muted); margin: 0 0 10px; }
  @media (max-width: 600px) {
    .stats li { grid-template-columns: minmax(0, 1fr) 5rem; }
    .v { grid-column: 1 / -1; }
    .stats li button { grid-column: 1 / -1; justify-self: start; }
  }
</style>
