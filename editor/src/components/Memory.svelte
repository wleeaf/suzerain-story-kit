<script lang="ts">
  import { app } from '../lib/state.svelte.ts';
  import { modSet } from '../lib/model.ts';
  import { renameVariable, usersOfVariable, varProblem } from '../lib/refs.ts';
  import { friendly, storyVariables } from '../lib/vars.svelte.ts';
  import DocHead from './DocHead.svelte';
  const prefix = $derived(modSet(app.mod));
  const short = (name: string) => name.slice(name.indexOf('.') + 1);
  /** The names being typed, by item (a name changes once the writer is done with it, and only to one that can be
   *  used; every rule, change and text that uses it follows then: lib/refs.ts). */
  let drafts: Record<number, string> = $state({});
  const fullName = (i: number, s: string) => `${app.mod.variables[i].name.split('.')[0] || prefix}.${s.replace(/[^A-Za-z0-9_]/g, '')}`;
  function nameDone(i: number) {
    const d = drafts[i];
    if (d === undefined) return;
    if (renameVariable(app.mod, app.mod.variables[i], fullName(i, d))) delete drafts[i];
  }
  function add(type: 'Boolean' | 'Integer') {
    let n = app.mod.variables.length + 1, name = `${prefix}.${type === 'Boolean' ? 'SomethingHappened' : 'Count'}${n}`;
    while (app.mod.variables.some(v => v.name === name)) name = `${prefix}.${type === 'Boolean' ? 'SomethingHappened' : 'Count'}${++n}`;
    app.mod.variables.push({ name, type, value: type === 'Boolean' ? 'False' : '0', description: '' });
  }
  /** Why a memory item's name (or the one being typed) can't be used, if it can't. */
  function nameProblem(i: number): string {
    const v = app.mod.variables[i];
    const p = varProblem(app.mod, v, drafts[i] === undefined ? v.name : fullName(i, drafts[i]));
    return p && drafts[i] !== undefined ? `${p} It stays “${short(v.name)}” until then.` : p;
  }
  function removeItem(i: number) {
    const name = app.mod.variables[i].name;
    const users = usersOfVariable(app.mod, name);
    const where = users.slice(0, 3).map(u => `“${u.title || u.key}”`).join(', ') + (users.length > 3 ? ` and ${users.length - 3} more` : '');
    if (!confirm(users.length ? `“${friendly(name)}” is used in ${where}. Delete it anyway? Those rules and changes will show as problems.` : `Delete “${friendly(name)}”?`)) return;
    app.mod.variables.splice(i, 1);
    drafts = {};
  }
  let search = $state('');
  const found = $derived(search.trim().length < 2 ? [] :
    storyVariables().filter(v => (v.name + ' ' + v.description).toLowerCase().includes(search.trim().toLowerCase())));
  let limit = $state(80);
  $effect(() => { void search; limit = 80; });
</script>

<section class="mem">
  <DocHead label="Your mod" />
  <h1>Story memory</h1>
  <p class="lead">Things your mod remembers during a campaign. Use them in rules (“only if…”) and change them when the player chooses.</p>

  {#if app.mod.variables.length === 0}
    <div class="callout tip"><b>No memory items yet.</b> Add one when your story needs to remember something, like whether the player trusted Hugo.</div>
  {:else}
    <div class="items">
      {#each app.mod.variables as v, i}
        <div class="item" class:bool={v.type === 'Boolean'}>
          <span class="kind" aria-hidden="true"><small>Item</small>{String(i + 1).padStart(2, '0')}<em>{v.type === 'Boolean' ? 'Y/N' : v.type === 'Integer' ? 'No.' : 'Text'}</em></span>
          <div class="boxes grid">
            <label class="box name"><span>Name</span>
              <input value={drafts[i] ?? short(v.name)} oninput={e => { const t = e.target as HTMLInputElement; const c = t.value.replace(/[^A-Za-z0-9_]/g, ''); if (c !== t.value) t.value = c; drafts[i] = c; }}
                onchange={() => nameDone(i)} spellcheck="false" />
              {#if nameProblem(i)}<small class="bad">{nameProblem(i)}</small>
              {:else}<small>Shown as “{friendly(v.name)}”. Letters and digits, no spaces.</small>{/if}</label>
            <label class="box"><span>Kind</span>
              <select value={v.type} onchange={e => { v.type = (e.target as HTMLSelectElement).value as any; v.value = v.type === 'Boolean' ? 'False' : v.type === 'Integer' ? '0' : ''; }}>
                <option value="Boolean">Yes or no</option><option value="Integer">A number</option><option value="String">Text</option></select></label>
            <label class="box"><span>Starts as</span>
              {#if v.type === 'Boolean'}<select bind:value={v.value}><option value="False">no</option><option value="True">yes</option></select>
              {:else}<!-- kept as text, as the game writes it; an emptied number starts at 0 -->
                <input value={v.value} type={v.type === 'Integer' ? 'number' : 'text'} oninput={e => (v.value = (e.target as HTMLInputElement).value)}
                  onchange={() => { if (v.type === 'Integer' && !String(v.value ?? '').trim()) v.value = '0'; }} />{/if}</label>
            <label class="box note"><span>Note for yourself</span><input bind:value={v.description} placeholder="What it means" /></label>
          </div>
          <button class="ghost small del" onclick={() => removeItem(i)}>Delete</button>
        </div>
      {/each}
    </div>
  {/if}
  <div class="row">
    <button class="primary" onclick={() => add('Boolean')}>+ Add a yes/no item</button>
    <button onclick={() => add('Integer')}>+ Add a number</button>
  </div>

  <h2>The game’s own values</h2>
  <p>Your rules and changes can also use the game’s values, like Authority or Budget. Search to see what exists. Only values from your mod’s story and values shared by every story are listed.</p>
  <label class="search box"><span>Search the game’s index</span><input placeholder="Search, e.g. Budget, Hugo, Decision" bind:value={search} /></label>
  {#if found.length}
    <table>
      <thead><tr><th>Value</th><th>Kind</th><th>Starts as</th></tr></thead>
      <tbody>{#each found.slice(0, limit) as v}<tr><td><b>{friendly(v.name)}</b><br /><code>{v.name}</code>{#if v.description}<br /><small class="muted">{v.description}</small>{/if}</td>
        <td>{v.type === 'Boolean' ? 'yes/no' : v.type === 'Integer' ? 'number' : 'text'}</td><td>{v.value === 'True' ? 'yes' : v.value === 'False' ? 'no' : v.value}</td></tr>{/each}</tbody>
    </table>
    <p class="muted">{found.length > limit ? `Showing ${limit} of ${found.length.toLocaleString('en')} matches.` : `${found.length.toLocaleString('en')} match${found.length === 1 ? '' : 'es'}.`}
      {#if found.length > limit}<button class="small" onclick={() => (limit += 200)}>Show more</button>{/if}</p>
  {:else if search.trim().length >= 2}<p class="muted">Nothing matches “{search}”.</p>{/if}
</section>

<style>
  .mem { max-width: 56rem; margin: 0 auto; }
  .items { display: flex; flex-direction: column; gap: 1rem; margin: 1.4rem 0 1.1rem; }
  .item { position: relative; display: grid; grid-template-columns: 4.2rem 1fr; animation: rise .3s var(--ease) backwards; }
  @keyframes rise { from { opacity: 0; transform: translateY(6px); } }
  .kind { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: .15rem; border: 1px solid var(--rule); border-right: none; background: var(--k-set);
          color: var(--on-fill); font: 800 1.6rem/1 var(--stencil); }
  .bool .kind { background: var(--k-choice); }
  .kind small { font: 700 .82rem/1 var(--caps); opacity: .85; }
  .kind em { font: 700 .82rem/1 var(--caps); font-style: normal; opacity: .9; }
  .grid { grid-template-columns: 1.4fr .9fr .8fr; background: color-mix(in srgb, var(--surface) 35%, transparent); }
  .note { grid-column: 1 / -1; }
  .box small.bad { color: var(--bad); }
  .del { position: absolute; right: .2rem; top: -1.7rem; }
  .del:hover:not(:disabled) { color: var(--bad); background: var(--bad-soft); }
  .item + .item { margin-top: 1rem; }
  .search { margin-top: .6rem; }
  .search input { font-size: 1.05rem; }
  table { margin-top: .9rem; font-size: .92rem; }
  td b { font-family: var(--type); }
  td code { font-size: .78rem; }
  @media (max-width: 700px) { .grid { grid-template-columns: 1fr; } .item { grid-template-columns: 1fr; } .kind { flex-direction: row; gap: .5rem; padding: .3rem; border-right: 1px solid var(--rule); border-bottom: none; font-size: 1.1rem; } }
</style>
