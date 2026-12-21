<script lang="ts">
  import NumberInput from './NumberInput.svelte';
  // "New war told in decisions": a few questions, then the war is written for you (lib/narrativewar.ts). No war map.
  import DocHead from './DocHead.svelte';
  import { app } from '../lib/state.svelte.ts';
  import { go } from '../lib/router.svelte.ts';
  import { makeNarrativeWar, planNarrativeWar } from '../lib/narrativewar.ts';
  import { storyTurns } from '../lib/warwizard.ts';
  import { typeById } from '../lib/types/index.ts';

  let name = $state('The Border War');
  let enemy = $state('Pales');
  let declare = $state(2);
  let fronts = $state<number[]>([3, 4]);
  let end = $state(5);
  let win = $state(3);
  let err = $state('');

  const turnList = $derived(storyTurns(app.index, app.mod.pack));
  const plan = $derived.by(() => {
    if (!app.index) return null;
    try { return planNarrativeWar($state.snapshot(app.mod) as any, app.index, { name, enemy, declare, fronts, end, win }); } catch { return null; }
  });

  function addFront() { fronts.push(Math.min((fronts.at(-1) ?? declare) + 1, Math.max(1, turnList.length))); }
  function create() {
    err = '';
    if (!app.index) { err = 'Connect your game first (Set up).'; return; }
    try {
      const d = makeNarrativeWar(app.mod, app.index, { name, enemy, declare, fronts: [...fronts], end, win });
      go(`/write/item/${d.id}`);
    } catch (e: any) { err = e.message; }
  }
</script>

<section class="wiz">
  <DocHead label="New war, told in decisions" />
  <h1>Write a war without a war map</h1>
  <p class="lead">Some wars are told, not fought on a board: the player reads news from the front and gives orders in decisions, and a war score decides how it ends. Answer a few questions and the editor writes the decision that declares the war, one decision for each front, a card in the overview while the war lasts, and the decision that ends it in victory or defeat, with news of each. It works in any story. You can change everything afterwards.</p>

  {#if !app.index}
    <div class="callout warn"><b>Your game isn’t connected yet.</b> <a href="#/setup">Finish setting up</a> first.</div>
  {:else}
    <div class="boxes form">
      <label class="box"><span>1. Name of the war</span><input bind:value={name} placeholder="e.g. The Border War" /><small>Used in titles and news.</small></label>
      <label class="box"><span>2. The enemy</span><input bind:value={enemy} placeholder="e.g. Pales" /><small>Who you fight. If a country of the map has this name, it shows as “at war” while the war lasts.</small></label>
      <label class="box"><span>3. War can be declared in</span>
        <select bind:value={declare} aria-label="Turn the war can be declared in">{#each turnList as [n, label]}<option value={n}>{label}</option>{/each}</select>
        <small>A decision to declare the war comes up in this turn.</small></label>
      <div class="box wide"><span>4. Fronts</span>
        <ol class="turns">
          {#each fronts as _, i}
            <li>Front {i + 1} comes up in
              <span class="inline">
                <select bind:value={fronts[i]} aria-label="Turn of front {i + 1}">{#each turnList as [n, label]}<option value={n}>{label}</option>{/each}</select>
                {#if fronts.length > 1}<button class="ghost small" aria-label="Remove front {i + 1}" onclick={() => fronts.splice(i, 1)}>✕</button>{/if}
              </span>
            </li>
          {/each}
        </ol>
        <button class="small" onclick={addFront}>+ Another front</button>
        <small>On each front the player attacks (score +2), holds (+1) or falls back (+0).</small>
      </div>
      <label class="box"><span>5. The war ends in</span>
        <select bind:value={end} aria-label="Turn the war ends in">{#each turnList as [n, label]}<option value={n}>{label}</option>{/each}</select>
        <small>The enemy sends envoys in this turn.</small></label>
      <label class="box"><span>6. Score to win</span><NumberInput min={1} max={40} bind:value={() => win, v => (win = v ?? 1)} /><small>At or above it the war is won; below it, lost.</small></label>
    </div>

    {#if plan}
      <h2 class="part"><span class="pn">Part B</span>What will be written</h2>
      <ul class="plan">
        {#each plan.items as it}<li><b>{typeById(it.type)?.label ?? it.type}</b> · {it.title}</li>{/each}
        {#each plan.variables as v}<li><b>memory item</b> · {v.description}</li>{/each}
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
  .inline { display: flex; align-items: center; gap: .4rem; margin-top: .3rem; }
  .inline select { flex: 1; min-width: 0; }
  .plan { margin: 0 0 1rem; padding-left: 1.2rem; }
  .bad { color: var(--bad); }
  .row { margin-top: 1rem; }
</style>
