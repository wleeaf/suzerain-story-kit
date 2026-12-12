<script lang="ts">
  import { app } from '../lib/state.svelte.ts';
  import { LESSONS } from '../lib/lessons.ts';
  import DocHead from '../components/DocHead.svelte';
  import Stamp from '../components/Stamp.svelte';
  const read = $derived(LESSONS.filter(l => app.lessonsDone.includes(l.id)).length);
</script>
<div class="page">
  <DocHead no="2" label="Register of training circulars" />
  <h1>Lessons</h1>
  <p class="lead">Each lesson teaches one thing in a few minutes. Most end with a <b>Try it</b> button that adds a working example to your mod, so you can play it and change it.</p>
  {#if !app.index}<div class="callout warn"><b>Set up first.</b> The examples need your game connected. <a href="#/setup">Go to Set up</a>.</div>{/if}
  <div class="tally" aria-hidden="true">
    <span class="cap">Circulars read</span>
    <span class="ticks">{#each LESSONS as l}<i class:x={app.lessonsDone.includes(l.id)}></i>{/each}</span>
    <span class="num">{read} / {LESSONS.length}</span>
  </div>
  <div class="reg">
    <div class="th" aria-hidden="true"><span>No.</span><span>Circular</span><span>Time</span><span>Status</span></div>
    <ol class="lessons">
      {#each LESSONS as l, i}
        {@const done = app.lessonsDone.includes(l.id)}
        <li style="--i: {i}">
          <a class="lesson" class:done href="#/learn/{l.id}">
            <span class="n">{i + 1}</span>
            <span class="txt"><b>{l.title}</b><span>{l.summary}</span></span>
            <span class="min">{l.minutes} min</span>
            <span class="st">{#if done}<Stamp text="Completed" rot={-6} size={.74} />{:else}<span class="go" aria-hidden="true">Read →</span>{/if}</span>
          </a>
        </li>
      {/each}
    </ol>
  </div>
</div>
<style>
  .tally { display: flex; align-items: center; gap: .9rem; margin: 1.8rem 0 1rem; flex-wrap: wrap; }
  .cap { font: 700 .74rem/1 var(--caps); letter-spacing: .14em; text-transform: uppercase; color: var(--form); }
  .ticks { display: flex; gap: .25rem; }
  .ticks i { width: 1.15rem; height: 1.15rem; border: 1.5px solid var(--form); background: #ffffffa0; display: grid; place-items: center; font: normal 700 .95rem/1 var(--type); color: var(--typed); }
  .ticks i.x::after { content: "X"; margin-top: .05rem; }
  .num { font: 700 1rem/1 var(--type); color: var(--typed); }
  .reg { border: 1px solid var(--rule); background: #ffffff4d; }
  .th, .lesson { display: grid; grid-template-columns: 3.4rem 1fr 4.6rem 8.4rem; align-items: center; }
  .th { border-bottom: 2px solid var(--form); background: #16625b12; }
  .th span { padding: .45rem .8rem; font: 700 .72rem/1 var(--caps); letter-spacing: .14em; text-transform: uppercase; color: var(--form); }
  .th span + span, .lesson > span + span { border-left: 1px solid var(--rule-2); }
  .lessons { list-style: none; padding: 0; margin: 0; }
  li { animation: rise .4s var(--ease) backwards; animation-delay: calc(var(--i) * 30ms); }
  li + li { border-top: 1px solid var(--rule-2); }
  @keyframes rise { from { opacity: 0; transform: translateY(6px); } }
  .lesson { position: relative; text-decoration: none; color: var(--text); align-items: stretch; transition: background-color .15s; }
  .lesson > span { padding: .85rem .8rem; display: flex; align-items: center; }
  .lesson:hover { background: #ffffffc0; color: var(--text); text-decoration: none; }
  .lesson:hover .txt b { text-decoration: underline; text-decoration-thickness: 1px; text-underline-offset: .2em; }
  .n { justify-content: center; font: 800 1.9rem/1 var(--stencil); color: var(--form-2); }
  .txt { flex-direction: column; align-items: flex-start !important; min-width: 0; }
  .txt b { font: 800 1.35rem/1.1 var(--display); text-transform: uppercase; letter-spacing: .02em; color: var(--form-2); }
  .txt span { color: var(--text-2); font-size: .95rem; margin-top: .2rem; }
  .min { justify-content: center; font: 400 .92rem/1 var(--type); color: var(--typed); white-space: nowrap; }
  .st { justify-content: center; }
  .go { font: 700 .95rem/1 var(--caps); letter-spacing: .06em; text-transform: uppercase; color: var(--form); opacity: .45; transition: opacity .2s, transform .2s var(--ease); }
  .lesson:hover .go, .lesson:focus-visible .go { opacity: 1; transform: translateX(3px); }
  .done .txt b { color: var(--form-3); }
  @media (max-width: 640px) {
    .th { display: none; }
    .lesson { grid-template-columns: 2.6rem 1fr; }
    .min { display: none !important; }
    .st { grid-column: 2; justify-content: flex-start !important; padding-top: 0 !important; border-left: none !important; }
    .st:has(.go) { display: none !important; }
  }
</style>
