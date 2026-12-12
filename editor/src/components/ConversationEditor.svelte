<script lang="ts">
  import BlockList from './BlockList.svelte';
  import ExprInput from './ExprInput.svelte';
  import Typeahead from './Typeahead.svelte';
  import type { Conversation } from '../lib/model.ts';
  import { app } from '../lib/state.svelte.ts';
  import { scheduleOf } from '../lib/gameindex.ts';

  let { conv = $bindable() }: { conv: Conversation } = $props();

  const TYPES = ['Administration', 'Personal', 'ForeignPolicyAndTrade', 'SecurityAndOrder', 'EconomyAndTax', 'PublicServicesAndWelfare', 'InfrastructureAndTransportation'];

  const titles = $derived.by(() => {
    const m = new Map<string, string>();
    for (const [, list] of Object.entries(app.index?.entities ?? {})) for (const e of list) if (e.title) m.set(e.name, e.title);
    return m;
  });
  const tokens = $derived((app.index?.entities.MapTokenData ?? [])
    .filter(t => !t.packs || t.packs.includes(app.mod.pack))
    .map(t => ({ value: t.name, label: t.title ?? t.name, detail: t.path })));
  const slots = $derived.by(() => {
    const s = app.index && scheduleOf(app.index, app.mod.pack);
    const out: { value: string; label: string; detail: string }[] = [];
    s?.Turns.forEach((t, ti) => t.Steps.forEach((st, si) => st.Fragments.forEach(f =>
      out.push({ value: f, label: titles.get(f) ?? f, detail: `Turn ${ti + 1}, step ${si + 1}${t.TransitionTitle ? ' · ' + t.TransitionTitle.replace(/<[^>]+>/g, ' ') : ''}` }))));
    for (const c of app.mod.conversations) if (c !== conv && c.placement?.fragment) out.push({ value: c.key, label: c.title, detail: 'this mod' });
    return out;
  });
  const placedAt = $derived(conv.placement ? slots.find(s => s.value === conv.placement!.fragment)?.detail : '');
</script>

<section class="conv">
  <div class="grid">
    <label>Title <input bind:value={conv.title} class="big" /></label>
    <label>Key <small>(unique name in the game)</small><input bind:value={conv.key} spellcheck="false" /></label>
    <label>Subtitle <input bind:value={conv.subtitle} /></label>
    <label>Kind
      <select bind:value={conv.type}>{#each TYPES as t}<option value={t}>{t.replace(/([a-z])([A-Z])/g, '$1 $2')}</option>{/each}</select>
    </label>
    <label>Map token <small>(where it appears on the map)</small><Typeahead bind:value={conv.token} options={tokens} placeholder="Pick a place or person" /></label>
    <div class="place">
      <span>When</span>
      {#if conv.placement}
        <select bind:value={conv.placement.mode}>
          <option value="with">alongside</option><option value="before">in a new step before</option><option value="after">in a new step after</option>
        </select>
        <Typeahead bind:value={conv.placement.fragment} options={slots} placeholder="A story fragment in the schedule" />
        <button class="small" onclick={() => (conv.placement = null)}>Unplace</button>
        {#if placedAt}<small>{placedAt}</small>{/if}
      {:else}
        <em>not placed in the story yet</em>
        <button class="small" onclick={() => (conv.placement = { mode: 'with', fragment: '' })}>Place it</button>
      {/if}
    </div>
  </div>
  <details>
    <summary>Availability and effects</summary>
    <label>Available only if <ExprInput bind:value={conv.condition} kind="condition" /></label>
    <label>When it starts <ExprInput bind:value={conv.onBegin} kind="instruction" /></label>
    <label>When it ends <ExprInput bind:value={conv.onEnd} kind="instruction" /></label>
  </details>
  <h3>Script</h3>
  <BlockList bind:blocks={conv.body} />
</section>

<style>
  .grid { display: grid; grid-template-columns: 1fr 1fr; gap: .5rem 1rem; }
  label { display: block; font-size: .85rem; color: var(--muted); }
  label input, label select { display: block; width: 100%; margin-top: .2rem; box-sizing: border-box; }
  .big { font-size: 1.15rem; font-family: var(--serif); }
  .place { grid-column: 1 / -1; display: flex; align-items: baseline; gap: .5rem; flex-wrap: wrap; font-size: .9rem; }
  .place :global(.ta) { flex: 1; min-width: 16rem; }
  .place small { color: var(--muted); }
  details { margin: .8rem 0; }
  summary { cursor: pointer; color: var(--muted); }
  h3 { margin: 1.2rem 0 .5rem; font-weight: 600; }
  .small { font-size: .8rem; padding: .2rem .5rem; }
</style>
