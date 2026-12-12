<script lang="ts">
  import { app } from '../lib/state.svelte.ts';
  import { modSet } from '../lib/model.ts';
  import { friendly } from '../lib/vars.svelte.ts';
  const prefix = $derived(modSet(app.mod));
  const short = (name: string) => name.slice(name.indexOf('.') + 1);
  function setShort(i: number, s: string) {
    const v = app.mod.variables[i];
    v.name = `${v.name.split('.')[0] || prefix}.${s.replace(/[^A-Za-z0-9_]/g, '')}`;
  }
  function add(type: 'Boolean' | 'Integer') {
    let n = app.mod.variables.length + 1, name = `${prefix}.${type === 'Boolean' ? 'SomethingHappened' : 'Count'}${n}`;
    while (app.mod.variables.some(v => v.name === name)) name = `${prefix}.${type === 'Boolean' ? 'SomethingHappened' : 'Count'}${++n}`;
    app.mod.variables.push({ name, type, value: type === 'Boolean' ? 'False' : '0', description: '' });
  }
  let search = $state('');
  const found = $derived(search.trim().length < 2 ? [] :
    (app.index?.variables ?? []).filter(v => (v.name + ' ' + v.description).toLowerCase().includes(search.toLowerCase())).slice(0, 80));
</script>

<section class="mem">
  <h1>Story memory</h1>
  <p class="lead">Things your mod remembers during a campaign. Use them in rules (“only if…”) and change them when the player chooses.</p>

  {#if app.mod.variables.length === 0}
    <div class="callout tip"><b>No memory items yet.</b> Add one when your story needs to remember something, like whether the player trusted Hugo.</div>
  {:else}
    <div class="items">
      {#each app.mod.variables as v, i}
        <div class="item card">
          <label class="field name"><span>Name</span>
            <input value={short(v.name)} oninput={e => setShort(i, (e.target as HTMLInputElement).value)} spellcheck="false" />
            <small>Shown as “{friendly(v.name)}”. Letters and digits, no spaces.</small></label>
          <label class="field"><span>Kind</span>
            <select value={v.type} onchange={e => { v.type = (e.target as HTMLSelectElement).value as any; v.value = v.type === 'Boolean' ? 'False' : v.type === 'Integer' ? '0' : ''; }}>
              <option value="Boolean">Yes or no</option><option value="Integer">A number</option><option value="String">Text</option></select></label>
          <label class="field"><span>Starts as</span>
            {#if v.type === 'Boolean'}<select bind:value={v.value}><option value="False">no</option><option value="True">yes</option></select>
            {:else}<input bind:value={v.value} type={v.type === 'Integer' ? 'number' : 'text'} />{/if}</label>
          <label class="field note"><span>Note for yourself</span><input bind:value={v.description} placeholder="What it means" /></label>
          <button class="ghost small del" onclick={() => app.mod.variables.splice(i, 1)}>Delete</button>
        </div>
      {/each}
    </div>
  {/if}
  <div class="row">
    <button class="primary" onclick={() => add('Boolean')}>+ Add a yes/no item</button>
    <button onclick={() => add('Integer')}>+ Add a number</button>
  </div>

  <h2>The game’s own values</h2>
  <p>Your rules and changes can also use the game’s values, like Authority or Budget. Search to see what exists.</p>
  <input placeholder="Search, e.g. Budget, Hugo, Decision" bind:value={search} />
  {#if found.length}
    <table>
      <thead><tr><th>Value</th><th>Kind</th><th>Starts as</th></tr></thead>
      <tbody>{#each found as v}<tr><td><b>{friendly(v.name)}</b><br /><code>{v.name}</code>{#if v.description}<br /><small class="muted">{v.description}</small>{/if}</td>
        <td>{v.type === 'Boolean' ? 'yes/no' : v.type === 'Integer' ? 'number' : 'text'}</td><td>{v.value === 'True' ? 'yes' : v.value === 'False' ? 'no' : v.value}</td></tr>{/each}</tbody>
    </table>
  {:else if search.trim().length >= 2}<p class="muted">Nothing matches “{search}”.</p>{/if}
</section>

<style>
  .mem { max-width: 54rem; }
  .items { display: flex; flex-direction: column; gap: .7rem; margin: 1rem 0; }
  .item { display: grid; grid-template-columns: 1.4fr .9fr .8fr; gap: 0 .8rem; position: relative; padding-top: 1rem; }
  .note { grid-column: 1 / -1; margin-bottom: 0; }
  .del { position: absolute; right: .5rem; top: .4rem; }
  table { width: 100%; border-collapse: collapse; margin-top: .8rem; font-size: .9rem; }
  th { text-align: left; color: var(--muted); font-weight: 500; padding: .3rem; border-bottom: 1px solid var(--line-2); }
  td { padding: .45rem .3rem; border-bottom: 1px solid var(--line); vertical-align: top; }
  td code { font-size: .75rem; }
</style>
