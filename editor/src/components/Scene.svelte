<script lang="ts">
  // A small mock-up of the game's conversation panel, for lessons: a strip of telex paper pasted onto the page.
  import type { SceneLine } from '../lib/lessons.ts';
  let { lines }: { lines: SceneLine[] } = $props();
</script>
<div class="scene" aria-label="How it looks in the game">
  <div class="telex torn">
    <div class="tx-head" aria-hidden="true"><span>ZCZC SK 0412</span><span>In the game</span></div>
    {#each lines as l}
      {#if 'who' in l}
        <div class="tx-line">{#if l.who !== 'Narrator'}<div class="tx-who">{l.who}:</div>{/if}<div class="tx-text" class:tx-narr={l.who === 'Narrator'}>{l.text}</div></div>
      {:else if 'choices' in l}
        <ol class="tx-ballot">{#each l.choices as c, i}<li class:picked={l.picked === i} class:faded={l.picked !== undefined && l.picked !== i}>{c}</li>{/each}</ol>
      {:else}
        <div class="tx-note">{l.note}</div>
      {/if}
    {/each}
  </div>
</div>
<style>
  .scene { position: relative; max-width: 30rem; margin: 1.6rem 0 1.8rem; filter: drop-shadow(0 2px 1px #0000002e) drop-shadow(0 8px 10px #0000001f); }
  .telex { padding-top: 1.3rem; padding-bottom: 1.1rem; }
</style>
