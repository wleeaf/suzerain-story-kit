<script lang="ts">
  import { app } from '../lib/state.svelte.ts';
  import { LESSONS } from '../lib/lessons.ts';
  import Scene from '../components/Scene.svelte';
  const ready = $derived(!!app.index);
  const lessonsLeft = $derived(LESSONS.filter(l => !app.lessonsDone.includes(l.id)).length);
  const convs = $derived(app.mod.conversations.length + app.mod.items.length);
</script>

<div class="page home">
  <section class="hero">
    <div>
      <p class="eyebrow">A free, unofficial fan tool for Suzerain</p>
      <h1>Write your own chapters of Suzerain</h1>
      <p class="lead">Add conversations, news, decrees, decisions and wars to the game: characters who speak, choices the player makes, and consequences the story remembers. No programming, and everything runs in your browser.</p>
      <div class="row cta">
        {#if ready}
          <a class="btn primary big" href="#/write">Continue writing</a>
          <a class="btn big" href="#/learn">Lessons</a>
        {:else}
          <a class="btn primary big" href="#/setup">Get started: set up</a>
          <a class="btn big" href="#/learn/basics">How it works</a>
        {/if}
      </div>
    </div>
    <div class="example" aria-hidden="true">
      <Scene lines={[
        { who: 'Hugo Toras', text: '“Romus. A word, if you have a moment.”' },
        { choices: ['“Of course, Uncle.”', '“Not now.”'] },
      ]} />
    </div>
  </section>

  <h2>Three steps</h2>
  <ol class="steps">
    <li><a href="#/setup">
      <span class="n" aria-hidden="true">1</span><b>Set up</b>
      <span>Install the Suzerain Story Kit in the game folder and connect this editor. About ten minutes, once. Windows, Linux and Steam Deck.</span>
      <span class="pill" class:good={ready}>{ready ? '✓ Done' : 'Start here'}</span></a></li>
    <li><a href="#/learn">
      <span class="n" aria-hidden="true">2</span><b>Learn</b>
      <span>Short lessons that build real examples with you, from your first line to choices with consequences.</span>
      <span class="pill" class:good={lessonsLeft === 0}>{lessonsLeft === 0 ? '✓ All read' : `${LESSONS.length} lessons`}</span></a></li>
    <li><a href="#/write">
      <span class="n" aria-hidden="true">3</span><b>Write and play</b>
      <span>Write your mod, try it here, then download it, put it in the game and play it.</span>
      <span class="pill">{convs ? `${convs} part${convs === 1 ? '' : 's'} written` : 'Your mod'}</span></a></li>
  </ol>

  <h2>Good to know</h2>
  <dl class="faq">
    <div><dt>Is it safe for my game?</dt><dd>Yes. Mods live in their own folder and none of the game’s files are changed. Delete the kit’s files and the game is exactly as before. Saves are never touched.</dd></div>
    <div><dt>Does it share my work?</dt><dd>No. Everything stays in this browser and on your computer until you decide to share your mod.</dd></div>
    <div><dt>What do I need?</dt><dd>Suzerain 4.0 on Steam, on Windows 10 or 11, Linux or Steam Deck. macOS isn’t supported. Mods can add to Sordland, Rizia or The Neutral Lens.</dd></div>
    <div><dt>Is it official?</dt><dd>No. It’s a fan project, not made or endorsed by Torpor Games.</dd></div>
  </dl>
</div>

<style>
  .home { max-width: 62rem; }
  .hero { display: grid; grid-template-columns: minmax(0, 1.3fr) minmax(0, 1fr); gap: 2.5rem; align-items: center; padding: .5rem 0 1rem; }
  h1 { font-size: clamp(2rem, 3.6vw, 2.8rem); line-height: 1.12; margin-bottom: 1rem; }
  .cta { margin-top: 1.4rem; }
  .example :global(.scene) { margin: 0; }
  h2 { margin-top: 2.6rem; }
  .steps { list-style: none; padding: 0; margin: 0; display: grid; grid-template-columns: repeat(3, 1fr); gap: 1rem; }
  .steps a { height: 100%; display: flex; flex-direction: column; gap: .35rem; padding: 1.1rem 1.2rem; border: 1px solid var(--line); border-radius: 10px; color: var(--text); text-decoration: none; }
  .steps a:hover { border-color: var(--accent); background: var(--accent-soft); color: var(--text); }
  .n { display: grid; place-items: center; width: 2rem; height: 2rem; border-radius: 50%; background: var(--accent); color: var(--on-fill); font-weight: 700; margin-bottom: .2rem; }
  .steps b { font-size: 1.15rem; color: var(--accent-2); }
  .steps span:not(.n):not(.pill) { flex: 1; color: var(--text-2); font-size: .95rem; }
  .steps .pill { align-self: flex-start; margin-top: .5rem; }
  .faq { display: grid; grid-template-columns: 1fr 1fr; gap: 1rem 2rem; margin: 0; }
  .faq div { padding: .2rem 0 .8rem; border-bottom: 1px solid var(--line-2); }
  .faq dt { font-weight: 650; margin-bottom: .2rem; }
  .faq dd { margin: 0; color: var(--text-2); }
  @media (max-width: 1000px) { .hero { grid-template-columns: 1fr; } .example { max-width: 30rem; } }
  @media (max-width: 760px) { .steps, .faq { grid-template-columns: 1fr; } }
</style>
