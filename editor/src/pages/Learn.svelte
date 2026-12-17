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
            <span class="n">{i + 1}</span>
            <span class="txt"><b>{l.title}</b><span>{l.summary}</span></span>
            <span class="min">{#if done}<span class="read">Read</span>{:else}{l.minutes} min{/if}</span>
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
  .lessons { list-style: none; padding: 0; margin: 0; border-top: 1px solid var(--line); }
  li { border-bottom: 1px solid var(--line-2); }
  .lesson { display: grid; grid-template-columns: 2.4rem minmax(0, 1fr) auto; gap: .8rem; align-items: baseline; padding: .55rem .4rem; text-decoration: none; color: var(--text); }
  .lesson:hover { background: var(--hover); color: var(--text); }
  .n { text-align: right; color: var(--faint); font-variant-numeric: tabular-nums; }
  .txt { display: flex; flex-direction: column; min-width: 0; }
  .txt b { font-weight: 500; }
  .txt span { color: var(--muted); }
  .min { color: var(--muted); font-size: .93rem; white-space: nowrap; }
  .read { color: var(--good); }
  @media (max-width: 640px) { .lesson { grid-template-columns: 2rem minmax(0, 1fr); } .min { grid-column: 2; } }
</style>
