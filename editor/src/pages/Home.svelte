<script lang="ts">
  import { app } from '../lib/state.svelte.ts';
  import { LESSONS } from '../lib/lessons.ts';
  import Scene from '../components/Scene.svelte';
  const ready = $derived(!!app.index);
  const lessonsLeft = $derived(LESSONS.filter(l => !app.lessonsDone.includes(l.id)).length);
</script>

<div class="page home">
  <section class="hero">
    <div>
      <p class="kicker">An unofficial, free fan tool for Suzerain</p>
      <h1>Write your own chapters of Suzerain.</h1>
      <p class="lead">Add new conversations to the game: characters who speak, choices the player makes, and consequences the story remembers. No programming needed, and everything runs in your browser.</p>
      <div class="row">
        {#if ready}
          <a class="btn primary big" href="#/write">Continue writing</a>
          <a class="btn big" href="#/learn">Lessons</a>
        {:else}
          <a class="btn primary big" href="#/setup">Get started</a>
          <a class="btn big" href="#/learn/basics">How it works</a>
        {/if}
      </div>
    </div>
    <Scene lines={[
      { who: 'Hugo Toras', text: '“Romus. A word, if you have a moment.”' },
      { choices: ['“Of course, Uncle.”', '“Not now.”'] },
    ]} />
  </section>

  <h2>Three steps</h2>
  <div class="steps">
    <a class="card stepcard" href="#/setup">
      <span class="n">1</span><h3>Set up</h3>
      <p>Install two small things in the game folder and connect this editor. About ten minutes, once.</p>
      <span class="pill" class:good={ready}>{ready ? '✓ Done' : 'Start here'}</span>
    </a>
    <a class="card stepcard" href="#/learn">
      <span class="n">2</span><h3>Learn</h3>
      <p>Short lessons that build real examples with you, from your first line to choices with consequences.</p>
      <span class="pill">{lessonsLeft === 0 ? '✓ All read' : `${LESSONS.length} lessons`}</span>
    </a>
    <a class="card stepcard" href="#/write">
      <span class="n">3</span><h3>Write and play</h3>
      <p>Write your conversations, try them here, then put them in the game and play them.</p>
      <span class="pill">{app.mod.conversations.length ? `${app.mod.conversations.length} conversation${app.mod.conversations.length === 1 ? '' : 's'}` : 'Your mod'}</span>
    </a>
  </div>

  <h2>Good to know</h2>
  <div class="faq">
    <div><h3>Is it safe for my game?</h3><p>Yes. Mods live in their own folder and nothing in the game’s files is changed. Delete the folder and the game is exactly as before.</p></div>
    <div><h3>Does it share my work?</h3><p>No. Everything stays in this browser and on your computer until you decide to share your mod.</p></div>
    <div><h3>Which version of the game?</h3><p>Suzerain 4.0 or newer, on Steam, with Sordland or Rizia.</p></div>
    <div><h3>Is it official?</h3><p>No. It’s a fan project, not made or endorsed by Torpor Games.</p></div>
  </div>
</div>

<style>
  .home { max-width: 64rem; }
  .hero { display: grid; grid-template-columns: 1.25fr 1fr; gap: 2.5rem; align-items: center; padding: 1.5rem 0 1rem; }
  .kicker { text-transform: uppercase; letter-spacing: .12em; font-size: .78rem; font-weight: 600; color: var(--red); margin: 0 0 .6rem; }
  .hero h1 { font-size: 2.9rem; }
  .steps { display: grid; grid-template-columns: repeat(3, 1fr); gap: 1rem; }
  .stepcard { text-decoration: none; color: var(--ink); display: flex; flex-direction: column; gap: .2rem; transition: transform .12s, border-color .12s; }
  .stepcard:hover { transform: translateY(-2px); border-color: var(--line-2); }
  .stepcard h3 { margin: .2rem 0; font-size: 1.3rem; }
  .stepcard p { color: var(--ink-2); flex: 1; }
  .stepcard .pill { align-self: flex-start; }
  .n { font-family: var(--serif); font-size: 2rem; color: var(--red); line-height: 1; }
  .faq { display: grid; grid-template-columns: 1fr 1fr; gap: 0 2rem; }
  .faq h3 { font-size: 1.05rem; margin-bottom: .2rem; }
  .faq p { color: var(--ink-2); margin-top: 0; }
  @media (max-width: 860px) { .hero, .steps, .faq { grid-template-columns: 1fr; } }
</style>
