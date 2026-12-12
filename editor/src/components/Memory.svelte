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
  <p class="eyebrow">Your mod</p>
  <h1>Story memory</h1>
  <p class="lead">Things your mod remembers during a campaign. Use them in rules (“only if…”) and change them when the player chooses.</p>

  {#if app.mod.variables.length === 0}
    <div class="callout tip"><b>No memory items yet.</b> Add one when your story needs to remember something, like whether the player trusted Hugo.</div>
  {:else}
    <div class="items">
      {#each app.mod.variables as v, i}
        <div class="item card" class:bool={v.type === 'Boolean'}>
          <span class="kind" aria-hidden="true">{v.type === 'Boolean' ? 'Y/N' : v.type === 'Integer' ? '#' : 'Aa'}</span>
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
  <div class="search"><input placeholder="Search, e.g. Budget, Hugo, Decision" bind:value={search} /></div>
  {#if found.length}
    <table>
      <thead><tr><th>Value</th><th>Kind</th><th>Starts as</th></tr></thead>
      <tbody>{#each found as v}<tr><td><b>{friendly(v.name)}</b><br /><code>{v.name}</code>{#if v.description}<br /><small class="muted">{v.description}</small>{/if}</td>
        <td>{v.type === 'Boolean' ? 'yes/no' : v.type === 'Integer' ? 'number' : 'text'}</td><td>{v.value === 'True' ? 'yes' : v.value === 'False' ? 'no' : v.value}</td></tr>{/each}</tbody>
    </table>
  {:else if search.trim().length >= 2}<p class="muted">Nothing matches “{search}”.</p>{/if}
</section>

<style>
  .mem { max-width: 54rem; margin: 0 auto; }
  .eyebrow { font-family: var(--mono); font-size: .7rem; font-weight: 600; letter-spacing: .18em; text-transform: uppercase; color: var(--red); margin: .4rem 0 .3rem; }
  .items { display: flex; flex-direction: column; gap: .75rem; margin: 1.3rem 0 1rem; }
  .item { display: grid; grid-template-columns: 1.4fr .9fr .8fr; gap: 0 .9rem; position: relative; padding: 1.1rem 1.3rem .3rem 4.2rem; border-left: 4px solid var(--good); animation: rise .3s var(--ease) backwards; }
  .item.bool { border-left-color: var(--navy); }
  @keyframes rise { from { opacity: 0; transform: translateY(6px); } }
  .kind { position: absolute; left: 1rem; top: 1.15rem; width: 2.2rem; height: 2.2rem; border-radius: 8px; display: grid; place-items: center;
          font-family: var(--mono); font-size: .72rem; font-weight: 600; background: var(--good-soft); color: var(--good); border: 1px solid #bcd8c2; }
  .bool .kind { background: var(--navy-soft); color: var(--navy); border-color: #c3d2e0; }
  .note { grid-column: 1 / -1; margin-bottom: .9rem; }
  .del { position: absolute; right: .6rem; top: .5rem; }
  .del:hover:not(:disabled) { color: var(--bad); background: var(--bad-soft); }
  .search { position: relative; margin-top: .4rem; }
  .search::before { content: ""; position: absolute; left: .85rem; top: 50%; translate: 0 -50%; width: 1rem; height: 1rem; pointer-events: none;
    background: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 20 20'%3E%3Ccircle cx='8.5' cy='8.5' r='5.5' fill='none' stroke='%237c7262' stroke-width='1.8'/%3E%3Cpath d='m13 13 4 4' stroke='%237c7262' stroke-width='1.8' stroke-linecap='round'/%3E%3C/svg%3E") center / contain no-repeat; }
  .search input { padding-left: 2.4rem; font-size: 1rem; }
  table { margin-top: .9rem; font-size: .9rem; }
  td code { font-size: .74rem; }
  @media (max-width: 700px) { .item { grid-template-columns: 1fr; padding-left: 1.2rem; padding-top: 3.6rem; } }
</style>
