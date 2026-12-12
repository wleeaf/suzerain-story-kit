<script lang="ts">
  import { app } from '../lib/state.svelte.ts';
  import { LESSONS } from '../lib/lessons.ts';
</script>
<div class="page">
  <h1>Lessons</h1>
  <p class="lead">Each lesson teaches one thing in a few minutes. Most end with a <b>Try it</b> button that adds a working example to your mod, so you can play it and change it.</p>
  {#if !app.index}<div class="callout warn"><b>Set up first.</b> The examples need your game connected. <a href="#/setup">Go to Set up</a>.</div>{/if}
  <ol class="lessons">
    {#each LESSONS as l, i}
      <li>
        <a class="card lesson" href="#/learn/{l.id}">
          <span class="n">{app.lessonsDone.includes(l.id) ? '✓' : i + 1}</span>
          <span class="txt"><b>{l.title}</b><span>{l.summary}</span></span>
          <span class="min">{l.minutes} min</span>
        </a>
      </li>
    {/each}
  </ol>
</div>
<style>
  .lessons { list-style: none; padding: 0; display: flex; flex-direction: column; gap: .6rem; margin-top: 1.5rem; }
  .lesson { display: grid; grid-template-columns: 2.4rem 1fr auto; gap: 1rem; align-items: center; text-decoration: none; color: var(--ink); padding: .9rem 1.2rem; }
  .lesson:hover { border-color: var(--line-2); background: #fff; }
  .n { width: 2.2rem; height: 2.2rem; border-radius: 50%; display: grid; place-items: center; background: var(--red-soft); color: var(--red); font-family: var(--serif); font-weight: 700; }
  .txt { display: flex; flex-direction: column; }
  .txt b { font-family: var(--serif); font-size: 1.15rem; }
  .txt span { color: var(--ink-2); font-size: .95rem; }
  .min { color: var(--muted); font-size: .85rem; }
</style>
