<script lang="ts">
  import { app } from '../lib/state.svelte.ts';
  import type { VarType } from '../lib/model.ts';
  const prefix = $derived(app.mod.id.replace(/[^A-Za-z0-9]+(.)?/g, (_, c) => (c ?? '').toUpperCase()).replace(/^./, c => c.toUpperCase()));
  function add() {
    app.mod.variables.push({ name: `${prefix}.NewFlag${app.mod.variables.length + 1}`, type: 'Boolean', value: 'False', description: '' });
  }
  function setType(i: number, t: VarType) {
    const v = app.mod.variables[i];
    v.type = t;
    v.value = t === 'Boolean' ? 'False' : t === 'Integer' ? '0' : '';
  }
  let search = $state('');
  const found = $derived(search.length < 2 ? [] : (app.index?.variables ?? []).filter(v => v.name.toLowerCase().includes(search.toLowerCase())).slice(0, 60));
</script>

<section>
  <h2>Variables</h2>
  <p class="muted">Your mod's own story state. Names look like <code>{prefix}.Something</code>; they are saved with the player's game.</p>
  <table>
    <thead><tr><th>Name</th><th>Type</th><th>Starts as</th><th>Note</th><th></th></tr></thead>
    <tbody>
      {#each app.mod.variables as v, i}
        <tr>
          <td><input bind:value={v.name} spellcheck="false" class="mono" /></td>
          <td><select value={v.type} onchange={e => setType(i, (e.target as HTMLSelectElement).value as VarType)}>
            <option>Boolean</option><option>Integer</option><option>String</option></select></td>
          <td>{#if v.type === 'Boolean'}<select bind:value={v.value}><option>False</option><option>True</option></select>
              {:else}<input bind:value={v.value} class="mono" />{/if}</td>
          <td><input bind:value={v.description} /></td>
          <td><button onclick={() => app.mod.variables.splice(i, 1)}>✕</button></td>
        </tr>
      {/each}
    </tbody>
  </table>
  <button onclick={add}>+ Variable</button>

  <h3>The game's variables</h3>
  <input placeholder="Search {app.index?.variables.length ?? 0} variables, e.g. Budget" bind:value={search} />
  {#if found.length}
    <table class="game">
      <tbody>{#each found as v}<tr><td class="mono">{v.name}</td><td>{v.type}</td><td class="mono">{v.value}</td><td class="muted">{v.description}</td></tr>{/each}</tbody>
    </table>
  {/if}
</section>

<style>
  table { width: 100%; border-collapse: collapse; margin: .5rem 0; }
  th { text-align: left; font-weight: 500; color: var(--muted); font-size: .8rem; }
  td { padding: .15rem .25rem; }
  td input, td select { width: 100%; box-sizing: border-box; }
  .mono { font-family: var(--mono); font-size: .85rem; }
  .game td { font-size: .85rem; border-bottom: 1px solid var(--line); }
  .muted { color: var(--muted); }
  h3 { margin-top: 2rem; }
</style>
