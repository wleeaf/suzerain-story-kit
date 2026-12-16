<script lang="ts">
  import { app } from '../lib/state.svelte.ts';
  import { LESSONS } from '../lib/lessons.ts';
  const read = $derived(LESSONS.filter(l => app.lessonsDone.includes(l.id)).length);
  const PARTS = [
    { title: 'Your first mod, step by step', sub: 'From naming your mod to seeing it in the game. Do these in order.', list: LESSONS.map((l, i) => ({ l, i })).filter(x => x.l.path) },
    { title: 'More things to make', sub: 'Each lesson teaches one thing. Pick what your mod needs.', list: LESSONS.map((l, i) => ({ l, i })).filter(x => !x.l.path) },
  ];
</script>
<div class="page">
  <h1>Lessons</h1>
  <p class="lead">Start with the first part: it walks you through a whole small mod, from naming it to seeing it in the game. Every step says where to click. Most lessons end with a <b>Try it</b> button that adds a finished example to your mod.</p>
  {#if !app.index}<div class="callout warn"><b>Set up first.</b> The examples need your game connected. <a href="#/setup">Go to Set up</a>.</div>{/if}
  <p class="tally"><b>{read} of {LESSONS.length}</b> read</p>
  {#each PARTS as part}
    <h2 class="part">{part.title}</h2>
    <p class="psub">{part.sub}</p>
    <ol class="lessons">
      {#each part.list as { l, i }}
        {@const done = app.lessonsDone.includes(l.id)}
        <li>
          <a class="lesson" class:done href="#/learn/{l.id}">
            <span class="n" aria-hidden="true">{done ? '✓' : i + 1}</span>
            <span class="txt"><b>{l.title}</b><span>{l.summary}</span></span>
            <span class="min">{l.minutes} min{#if done}<span class="pill good">Read</span>{/if}</span>
          </a>
        </li>
      {/each}
    </ol>
  {/each}
</div>
<style>
  h2.part { margin: 2rem 0 .2rem; }
  .psub { margin: 0 0 .8rem; color: var(--muted); }
  .tally { margin: 1.4rem 0 .6rem; color: var(--muted); }
  .lessons { list-style: none; padding: 0; margin: 0; border: 1px solid var(--line); border-radius: 10px; overflow: hidden; }
  li + li { border-top: 1px solid var(--line-2); }
  .lesson { display: grid; grid-template-columns: 2.4rem 1fr auto; gap: 1rem; align-items: center; padding: .85rem 1.1rem; text-decoration: none; color: var(--text); }
  .lesson:hover { background: var(--accent-soft); color: var(--text); }
  .n { display: grid; place-items: center; width: 2.2rem; height: 2.2rem; border-radius: 50%; border: 1.5px solid var(--accent); color: var(--accent-2); font-weight: 700; }
  .done .n { background: var(--good); border-color: var(--good); color: var(--on-fill); }
  .txt { display: flex; flex-direction: column; min-width: 0; }
  .txt b { font-size: 1.05rem; color: var(--accent-2); }
  .txt span { color: var(--text-2); font-size: .93rem; }
  .min { display: flex; flex-direction: column; align-items: flex-end; gap: .25rem; color: var(--muted); font-size: .88rem; white-space: nowrap; }
  @media (max-width: 640px) { .lesson { grid-template-columns: 2.4rem 1fr; } .min { grid-column: 2; align-items: flex-start; flex-direction: row; } }
</style>
