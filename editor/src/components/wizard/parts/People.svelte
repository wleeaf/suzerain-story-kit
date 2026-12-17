<script lang="ts">
  // Who is in a conversation besides the player: picked from the story's characters (and the mod's own), one at a time,
  // each with a button to take them out again. Their portraits show in the column of people present.
  import Typeahead from '../../Typeahead.svelte';
  import { app } from '../../../lib/state.svelte.ts';
  import { speakerOptions } from '../../../lib/convtable.ts';

  let { people = $bindable(), max = 4 }: { people: string[]; max?: number } = $props();
  const all = $derived(speakerOptions(app.index, app.mod).filter(o => o.label !== 'You (the player character)'));
  const options = $derived(all.filter(o => !people.includes(o.value)));
  const label = (v: string) => all.find(o => o.value === v)?.label ?? v;
  let pick = $state('');
  function add(v: string) { if (v && !people.includes(v) && people.length < max) people = [...people, v]; pick = ''; }
</script>

{#if people.length}
  <ul class="ppl">
    {#each people as p, i}
      <li><span>{label(p)}</span><button class="small" onclick={() => (people = people.filter((_, j) => j !== i))} aria-label="Take {label(p)} out">Take out</button></li>
    {/each}
  </ul>
{/if}
{#if people.length < max}
  <div class="field"><span>{people.length ? 'Someone else?' : 'Who does the player talk to?'}</span>
    <Typeahead bind:value={pick} {options} placeholder={app.index ? 'Search the story’s characters' : 'Connect your game (Set up) to list its characters'} onpick={o => add(o.value)}
      empty="The story’s characters come from your game. Connect it under Set up." />
  </div>
{/if}

<style>
  .ppl { list-style: none; margin: 0 0 12px; padding: 0; border-top: 1px solid var(--line); }
  .ppl li { display: flex; align-items: center; justify-content: space-between; gap: 10px; padding: 6px 2px 6px 8px; border-bottom: 1px solid var(--line); }
</style>
