<script lang="ts">
  // A small mock-up of the game's conversation panel, for lessons.
  import type { SceneLine } from '../lib/lessons.ts';
  let { lines }: { lines: SceneLine[] } = $props();
</script>
<div class="scene" aria-label="How it looks in the game">
  {#each lines as l}
    {#if 'who' in l}
      <div class="line">{#if l.who !== 'Narrator'}<div class="who">{l.who}:</div>{/if}<div class="text" class:narr={l.who === 'Narrator'}>{l.text}</div></div>
    {:else if 'choices' in l}
      <ol>{#each l.choices as c, i}<li class:picked={l.picked === i} class:faded={l.picked !== undefined && l.picked !== i}>{c}</li>{/each}</ol>
    {:else}
      <div class="note">{l.note}</div>
    {/if}
  {/each}
</div>
<style>
  .scene { background: #0d0d0d; color: #e9e4da; font-family: var(--serif); border-radius: var(--radius); padding: 1rem 1.3rem .4rem; margin: 1rem 0 1.2rem; max-width: 34rem; box-shadow: var(--shadow); }
  .line { margin-bottom: .8rem; }
  .who { color: #d7a75f; text-transform: uppercase; font-size: .8rem; letter-spacing: .04em; }
  .text { padding-left: .7rem; line-height: 1.5; }
  .narr { font-style: italic; color: #cfc8bb; padding-left: 0; }
  ol { color: #8fb8c4; margin: 0 0 .8rem 1rem; padding: 0; line-height: 1.6; }
  .picked { color: #fff; }
  .faded { opacity: .35; }
  .note { font-family: var(--sans); font-size: .75rem; letter-spacing: .06em; text-transform: uppercase; color: #8d877c; border-top: 1px dashed #333; padding-top: .45rem; margin-bottom: .45rem; }
</style>
