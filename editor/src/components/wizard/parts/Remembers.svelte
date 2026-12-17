<script lang="ts">
  // "Only while the story remembers …": one yes/no the story keeps (a memory item of the mod or one of the game's) and
  // whether it holds or not, written as the rule the forms write. Anything finer is set in the editor afterwards.
  import VarPicker from '../../VarPicker.svelte';
  import { formatCondition, parseCondition } from '../../../lib/rules.ts';

  let { rule = $bindable(), label = 'Only while the story remembers' }: { rule: string; label?: string } = $props();
  const uid = $props.id();
  const now = parseCondition(rule)?.items[0];
  let v = $state(now?.v ?? ''), yes = $state(now?.val !== 'false');
  $effect(() => { rule = v.trim() ? formatCondition({ join: 'and', items: [{ v: v.trim(), op: 'is', val: yes ? 'true' : 'false' }] }) : ''; });
</script>

<div class="field"><span id="{uid}-l">{label}</span>
  <div class="rem" role="group" aria-labelledby="{uid}-l">
    <div class="v"><VarPicker bind:value={v} type="Boolean" placeholder="Something the story remembers, e.g. Met the general" /></div>
    <select aria-label="Whether it happened" bind:value={yes}><option value={true}>happened</option><option value={false}>didn’t happen</option></select>
  </div>
</div>

<style>
  .rem { display: flex; flex-wrap: wrap; gap: 6px 8px; align-items: flex-start; }
  .v { flex: 1 1 16rem; min-width: 0; }
  .rem select { width: auto; flex: 0 0 auto; }
</style>
