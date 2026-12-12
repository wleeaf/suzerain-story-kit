<script lang="ts">
  import { app } from '../lib/state.svelte.ts';
  import { LESSONS } from '../lib/lessons.ts';
  import DocHead from '../components/DocHead.svelte';
  const read = $derived(LESSONS.filter(l => app.lessonsDone.includes(l.id)).length);
</script>
<div class="page">
  <DocHead no="03" label="Lessons" />
  <h1>Lessons</h1>
  <p class="lead">Each lesson teaches one thing in a few minutes. Most end with a <b>Try it</b> button that adds a working example to your mod, so you can play it and change it.</p>
  {#if !app.index}<div class="callout warn"><b>Set up first.</b> The examples need your game connected. <a href="#/setup">Go to Set up</a>.</div>{/if}
  <div class="tally" aria-hidden="true">
    <div class="bar"><i style="width: {(read / LESSONS.length) * 100}%"></i></div>
    <span>{read} / {LESSONS.length}</span>
  </div>
  <ol class="lessons">
    {#each LESSONS as l, i}
      {@const done = app.lessonsDone.includes(l.id)}
      <li style="--i: {i}">
        <a class="lesson" class:done href="#/learn/{l.id}">
          <span class="n">{done ? '✓' : i + 1}</span>
          <span class="txt"><b>{l.title}</b><span>{l.summary}</span></span>
          <span class="min">{l.minutes} min</span>
          <span class="go" aria-hidden="true">→</span>
        </a>
      </li>
    {/each}
  </ol>
</div>
<style>
  .tally { display: flex; align-items: center; gap: .8rem; margin: 1.6rem 0 .4rem; font-family: var(--mono); font-size: .72rem; letter-spacing: .1em; color: var(--muted); }
  .bar { flex: 1; height: 5px; border-radius: 99px; background: #e0d4bb; overflow: hidden; }
  .bar i { display: block; height: 100%; border-radius: inherit; background: linear-gradient(90deg, var(--good), #4f9a6a); transition: width .6s var(--ease); }
  .lessons { list-style: none; padding: 0; margin: 1rem 0 0; display: flex; flex-direction: column; gap: .55rem; counter-reset: l; }
  li { animation: rise .45s var(--ease) backwards; animation-delay: calc(var(--i) * 35ms); }
  @keyframes rise { from { opacity: 0; transform: translateY(8px); } }
  .lesson {
    position: relative; display: grid; grid-template-columns: 2.6rem 1fr auto 1.2rem; gap: 1.1rem; align-items: center; text-decoration: none; color: var(--ink);
    padding: .95rem 1.2rem .95rem 1rem; border-radius: 10px; background: #fffcf5; border: 1px solid var(--line); box-shadow: var(--shadow);
    transition: transform .2s var(--ease), box-shadow .2s, border-color .2s, background-color .2s;
  }
  .lesson::before { content: ""; position: absolute; left: -1px; top: 12px; bottom: 12px; width: 3px; border-radius: 0 3px 3px 0; background: var(--red); transform: scaleY(0); transition: transform .25s var(--ease); }
  .lesson:hover { transform: translateX(4px); border-color: var(--line-2); box-shadow: var(--shadow-lift); background: #fffefa; color: var(--ink); text-decoration: none; }
  .lesson:hover::before { transform: scaleY(1); }
  .n { width: 2.5rem; height: 2.5rem; border-radius: 50%; display: grid; place-items: center; font-family: var(--display); font-weight: 600; font-size: 1.1rem;
       background: var(--red-soft); color: var(--red); border: 1.5px solid #e6bcb0; }
  .done .n { background: var(--good); color: #fff; border-color: #1f4f31; transform: rotate(-8deg); }
  .txt { display: flex; flex-direction: column; min-width: 0; }
  .txt b { font-family: var(--display); font-weight: 600; font-size: 1.18rem; line-height: 1.25; }
  .txt span { color: var(--ink-2); font-size: .94rem; }
  .done .txt b { color: var(--ink-2); }
  .min { font-family: var(--mono); font-size: .72rem; letter-spacing: .06em; color: var(--muted); background: var(--sheet-3); border: 1px solid var(--line); border-radius: 4px; padding: .1rem .45rem; white-space: nowrap; }
  .go { color: var(--red); opacity: 0; transform: translateX(-4px); transition: opacity .2s, transform .2s var(--ease); }
  .lesson:hover .go, .lesson:focus-visible .go { opacity: 1; transform: none; }
  @media (max-width: 560px) { .lesson { grid-template-columns: 2.4rem 1fr; } .min, .go { display: none; } }
</style>
