<script lang="ts">
  import NumberInput from './NumberInput.svelte';
  // "New war": a few questions, then the whole war is written for you (lib/warwizard.ts).
  import DocHead from './DocHead.svelte';
  import { app, warNow } from '../lib/state.svelte.ts';
  import { go } from '../lib/router.svelte.ts';
  import { WIN_KINDS, makeWar, planWar, storyTurns, type WinKind } from '../lib/warwizard.ts';
  import { typeById } from '../lib/types/index.ts';
  import { unitLabel } from '../lib/warindex.ts';

  let name = $state('Operation: Iron Gate');
  let enemy = $state('Pales');
  let turns = $state<number[]>([7, 8]);
  let win = $state<WinKind>('cities');
  let cities = $state(2);
  let city = $state('City_Pales');
  let err = $state('');

  const w = $derived(warNow());
  const turnList = $derived(storyTurns(app.index, app.mod.pack));
  const cityList = $derived((w?.unitTypes ?? []).filter(u => u.class === 'City' && u.capturedVariable));
  const plan = $derived.by(() => {
    if (!app.index) return null;
    try { return planWar($state.snapshot(app.mod) as any, app.index, w, { name, enemy, turns, win, cities, city }); } catch { return null; }
  });

  function addPhase() { turns.push(Math.min((turns.at(-1) ?? 6) + 1, Math.max(1, turnList.length))); }
  function create() {
    err = '';
    if (!app.index) { err = 'Connect your game first (Set up).'; return; }
    try {
      const op = makeWar(app.mod, app.index, w, { name, enemy, turns: [...turns], win, cities, city });
      go(`/write/item/${op.id}`);
    } catch (e: any) { err = e.message; }
  }
</script>

<section class="wiz">
  <DocHead label="New war" />
  <h1>Write a war</h1>
  <p class="lead">Answer a few questions and the editor writes the whole war: the operation with its phases on the Pales war map, the reports for winning and losing, a decision that declares the war, and news of how it ended. You can change everything afterwards.</p>

  {#if !app.index}
    <div class="callout warn"><b>Your game isn’t connected yet.</b> <a href="#/setup">Finish setting up</a> first.</div>
  {:else}
    {#if app.mod.pack !== 'StoryPack_Rizia'}
      <div class="callout"><b>This story has no war table of its own.</b> When the war opens, the kit lays out Rizia’s: the Pales war map, with the Rizian army’s units to deploy. It plays the same as in Rizia, whether or not it fits your story.</div>
    {/if}
    <div class="boxes form">
      <label class="box"><span>1. Name of the operation</span><input bind:value={name} placeholder="e.g. Operation: Iron Gate" /><small>Shown on the war map and in the reports.</small></label>
      <label class="box"><span>2. The enemy</span><input bind:value={enemy} placeholder="e.g. Pales" /><small>Who you fight, in the words of your texts.</small></label>
      <div class="box wide"><span>3. Phases</span>
        <ol class="turns">
          {#each turns as _, i}
            <li>Phase {i + 1} comes up in
              <span class="inline">
                <select bind:value={turns[i]} aria-label="Turn of phase {i + 1}">
                  {#each turnList as [n, label]}<option value={n}>{label}</option>{/each}
                </select>
                {#if turns.length > 1}<button class="ghost small" aria-label="Remove phase {i + 1}" onclick={() => turns.splice(i, 1)}>✕</button>{/if}
              </span>
            </li>
          {/each}
        </ol>
        <button class="small" onclick={addPhase}>+ Another phase</button>
        <small>Each phase opens the war map once, for a few war turns. Most wars have two or three.</small>
      </div>
      <div class="box wide"><span>4. What winning means</span>
        <select bind:value={win} aria-label="What winning means">{#each WIN_KINDS as [v, l]}<option value={v}>{l}</option>{/each}</select>
        {#if win === 'cities'}
          <label class="inline">Cities to take <NumberInput min={1} max={8} bind:value={() => cities, v => (cities = v ?? 1)} /></label>
        {:else if win === 'city'}
          {#if cityList.length}
            <label class="inline">City <select bind:value={city}>{#each cityList as c}<option value={c.name}>{unitLabel(w, c.name).replace(/ \(city\)$/, '')}</option>{/each}</select></label>
          {:else}<small class="bad">Connect the war index (Set up) to pick a city.</small>{/if}
        {/if}
        <small>Checked when the operation ends. You can write any rule later.</small>
      </div>
    </div>

    {#if plan}
      <h2 class="part"><span class="pn">Part B</span>What will be written</h2>
      <ul class="plan">
        {#each plan.items as it}<li><b>{typeById(it.type)?.label ?? it.type}</b> · {it.title}</li>{/each}
        {#each plan.variables as v}<li><b>memory item</b> · {v.description}</li>{/each}
        <li><b>war facts</b> · won, over, phases played, cities taken, enemy losses, our losses (for rules and changes)</li>
      </ul>
      {#if plan.problems.length}<div class="callout bad">{plan.problems.join(' ')}</div>{/if}
    {/if}
    {#if err}<div class="callout bad">{err}</div>{/if}
    <div class="row"><button class="primary" onclick={create} disabled={!plan || plan.problems.length > 0}>Write the war</button></div>
  {/if}
</section>

<style>
  /* space between the questions and what will be written */
  h2.part { margin-top: 2rem; }
  .turns { margin: .2rem 0 .4rem; padding-left: 1.2rem; display: flex; flex-direction: column; gap: .3rem; }
  .inline { display: flex; align-items: center; gap: .4rem; margin-top: .4rem; }
  .inline :global(input) { width: 5rem; }
  .inline select { flex: 1; min-width: 0; }
  .plan { margin: 0 0 1rem; padding-left: 1.2rem; }
  .bad { color: var(--bad); }
  .row { margin-top: 1rem; }
</style>
