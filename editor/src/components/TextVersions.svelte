<script lang="ts">
  // Other versions of a long text, each shown while its rule holds (the first that holds wins), and memory values
  // inside the text ({Set.Name}), which the game fills in when it shows it.
  import RuleEditor from './RuleEditor.svelte';
  import VarPicker from './VarPicker.svelte';
  import { newVariant, type TextVariant } from '../lib/textvariants.ts';

  let { item = $bindable(), key, label }: { item: any; key: string; label: string } = $props();
  const list = $derived<TextVariant[]>(item.variants?.[key] ?? []);
  let inserting = $state('');
  function add() { item.variants ??= {}; (item.variants[key] ??= []).push(newVariant()); }
  function remove(i: number) { item.variants[key].splice(i, 1); if (!item.variants[key].length) delete item.variants[key]; }
  function insert(v: string) { if (v) item[key] = `${item[key] ?? ''}{${v}}`; inserting = ''; }
</script>

<div class="tv">
  {#each list as v, i (v.id)}
    <div class="ver">
      <div class="vhead"><span class="lab">Version {i + 1}, shown while</span>
        <button class="ghost small x" title="Remove this version" onclick={() => remove(i)}>✕</button></div>
      <RuleEditor bind:value={v.rule} empty="Pick a rule" />
      <textarea rows="3" bind:value={v.text} aria-label="Version {i + 1} of {label}" placeholder="The text while the rule holds"></textarea>
    </div>
  {/each}
  <div class="row">
    <button class="ghost small" onclick={add} title="A text shown instead of this one while a rule holds">+ Another version, shown while…</button>
    <div class="ins"><VarPicker bind:value={() => inserting, v => insert(v)} placeholder="Show a memory value in the text…" /></div>
  </div>
  {#if list.length}<small class="muted">The game shows the first version whose rule holds, else the text above.</small>{/if}
</div>

<style>
  .tv { display: flex; flex-direction: column; gap: .4rem; margin-top: .4rem; }
  .ver { display: flex; flex-direction: column; gap: .3rem; border-left: 3px solid var(--rule-2); padding: .3rem 0 .3rem .7rem; }
  .vhead { display: flex; justify-content: space-between; align-items: center; }
  .lab { font: 700 .75rem/1.2 var(--caps); letter-spacing: .08em; text-transform: uppercase; color: var(--muted); }
  .row { display: flex; gap: .5rem; align-items: center; flex-wrap: wrap; }
  .ins { flex: 1; min-width: 14rem; }
  .x { padding: .4rem .5rem; color: var(--muted); }
</style>
