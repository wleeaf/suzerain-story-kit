<script lang="ts">
  // When and where a new scene comes up, in plain words: a turn of the game, near its start, in the middle or near its
  // end, and a place on the map. It says which of the game's scenes it comes up with. The full choice (right before or
  // after a scene, a rule, its order in the step) is in the editor's "When and where".
  import Typeahead from '../../Typeahead.svelte';
  import { app } from '../../../lib/state.svelte.ts';
  import { sources } from '../../../lib/types/schema.ts';
  import { momentOf, turnsOf, TURN_PARTS, type TurnPart } from '../../../lib/wizards/common.ts';
  import { TNL } from '../../../lib/kinds.ts';

  let { turn = $bindable(), part = $bindable(), token = $bindable(), word = 'It', place = true }: {
    turn: number; part: TurnPart; token: string;
    /** what comes up, for the sentence ("The conversation") */
    word?: string;
    /** asks for a place on the map */
    place?: boolean;
  } = $props();
  const uid = $props.id();
  const turns = $derived(turnsOf(app.index, app.mod.pack));
  const places = $derived(sources.places(app.index, app.mod));
  const moment = $derived(turn ? momentOf(app.index, app.mod.pack, turn, part) : null);
  const EXAMPLE: Record<string, string> = { StoryPack_Rizia: 'Porte Drazon', StoryPack_Main: 'Lachaven', [TNL]: 'Old Town' };
</script>

{#if !app.index}
  <div class="callout warn">Your game isn’t connected yet, so the editor doesn’t know the turns and places. <a href="#/setup">Set up</a> connects it; you can also choose these later in the editor.</div>
{:else}
  <label class="field"><span>On which turn?</span>
    <select id="{uid}-turn" bind:value={turn}>
      <option value={0}>Not on a turn yet (choose later)</option>
      {#each turns as t}<option value={t.no}>Turn {t.no}{t.title ? `: ${t.title}` : ''}</option>{/each}
    </select>
  </label>
  {#if turn}
    <div class="field"><span id="{uid}-part">When in the turn?</span>
      <div class="seg" role="radiogroup" aria-labelledby="{uid}-part">
        {#each TURN_PARTS as [v, l]}<button role="radio" aria-checked={part === v} class:on={part === v} onclick={() => (part = v)}>{l}</button>{/each}
      </div>
      {#if moment}<small>{word} comes up together with “{moment.title}” (turn {moment.turn}, step {moment.step}).</small>
      {:else}<small>That turn has no step to join. Pick another turn.</small>{/if}
    </div>
  {/if}
  {#if place}
    <div class="field"><span id="{uid}-place">Where on the map?</span>
      <Typeahead bind:value={token} options={places} placeholder="Pick a place, e.g. {EXAMPLE[app.mod.pack] ?? places[0]?.label ?? 'a city'}" />
      <small>The player clicks it there. {app.mod.pack === 'StoryPack_Rizia' ? 'The palace, Palas Rezna, is in Porte Drazon.' : 'Buildings are in their city.'}</small>
    </div>
  {/if}
{/if}

<style>
  .seg { display: inline-flex; border: 1px solid var(--field-line); border-radius: 6px; overflow: hidden; flex-wrap: wrap; }
  .seg button { border: none; border-radius: 0; min-height: 2rem; background: var(--surface); color: var(--text-2); }
  .seg button + button { border-left: 1px solid var(--field-line); }
  .seg button.on { background: var(--accent-soft); color: var(--text); box-shadow: inset 0 -2px 0 var(--accent); }
</style>
