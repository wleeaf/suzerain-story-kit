<script lang="ts">
  // A small mock-up of the game's conversation panel, for lessons.
  import type { SceneLine } from '../lib/lessons.ts';
  let { lines }: { lines: SceneLine[] } = $props();
</script>
<div class="scene" aria-label="How it looks in the game">
  <div class="cap" aria-hidden="true"><i></i><i></i><i></i><span>In the game</span></div>
  <div class="body">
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
</div>
<style>
  .scene {
    position: relative; max-width: 34rem; margin: 1.3rem 0 1.5rem; border-radius: 12px; overflow: hidden; color: #ebe4d6; font-family: var(--serif);
    background: radial-gradient(ellipse 120% 90% at 30% 0%, #23262c, #0c0d10 70%);
    box-shadow: 0 0 0 1px #000, 0 0 0 4px #2a2620, 0 0 0 5px #c9a45c55, 0 24px 40px -18px #000000c0;
  }
  .scene::after { content: ""; position: absolute; inset: 0; pointer-events: none; background: linear-gradient(180deg, #ffffff07, transparent 30%); }
  .cap { display: flex; align-items: center; gap: .3rem; padding: .45rem .8rem; border-bottom: 1px solid #ffffff12; background: #ffffff06; }
  .cap i { width: .4rem; height: .4rem; border-radius: 50%; background: #3b3a37; }
  .cap span { margin-left: auto; font-family: var(--mono); font-size: .6rem; letter-spacing: .18em; text-transform: uppercase; color: #8a8273; }
  .body { padding: 1.05rem 1.35rem .5rem; }
  .line { margin-bottom: .85rem; }
  .who { color: #dcae62; text-transform: uppercase; font-family: var(--sans); font-weight: 650; font-size: .74rem; letter-spacing: .1em; margin-bottom: .15rem; }
  .text { padding-left: .75rem; line-height: 1.55; font-size: 1.05rem; }
  .narr { font-style: italic; color: #cbc3b4; padding-left: 0; }
  ol { color: #93bfcb; margin: 0 0 .85rem 1.1rem; padding: 0; line-height: 1.7; }
  li::marker { color: #6d8e98; font-family: var(--sans); font-size: .85em; }
  .picked { color: #fff; }
  .faded { opacity: .35; }
  .note { font-family: var(--mono); font-size: .66rem; letter-spacing: .14em; text-transform: uppercase; color: #8d877c; border-top: 1px dashed #3a3a3a; padding-top: .5rem; margin-bottom: .55rem; }
</style>
