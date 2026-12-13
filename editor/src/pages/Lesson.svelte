<script lang="ts">
  import { app, markLesson } from '../lib/state.svelte.ts';
  import { LESSONS, md, type Lesson } from '../lib/lessons.ts';
  import { go } from '../lib/router.svelte.ts';
  import Scene from '../components/Scene.svelte';
  import DocHead from '../components/DocHead.svelte';
  import Stamp from '../components/Stamp.svelte';
  let { id }: { id: string } = $props();
  const i = $derived(LESSONS.findIndex(l => l.id === id));
  const lesson = $derived<Lesson | undefined>(LESSONS[i]);
  const next = $derived(LESSONS[i + 1]);
  const prev = $derived(LESSONS[i - 1]);
  let added = $state('');
  $effect(() => { void id; added = ''; });

  function tryIt() {
    if (!lesson?.tryIt) return;
    if (app.mod.pack !== 'StoryPack_Rizia') {
      if (!confirm('The examples happen in Rizia, but your mod is set to another story. Switch your mod to Rizia?')) return;
      app.mod.pack = 'StoryPack_Rizia';
    }
    markLesson(lesson.id);
    if (lesson.tryIt.make) {
      const c = lesson.tryIt.make(app.mod);
      app.mod.conversations.push(c);
      added = c.title;
      go(`/write/${app.mod.conversations.length - 1}`);
      return;
    }
    const made = lesson.tryIt.build?.(app.mod) ?? {};
    const convs = made.conversations ?? [], items = made.items ?? [];
    const first = app.mod.conversations.length;
    app.mod.conversations.push(...convs);
    app.mod.items.push(...items);
    added = (items[0] ?? convs[0])?.title ?? '';
    go(items.length ? `/write/item/${items[0].id}` : convs.length ? `/write/${first}` : '/write');
  }
  function finish() { if (lesson) markLesson(lesson.id); go(next ? `/learn/${next.id}` : '/write'); }
</script>

{#if lesson}
<div class="page lesson">
  <DocHead no={`2/${i + 1}`} label={`Training circular no. ${i + 1}`} />
  <div class="top">
    <a class="back" href="#/learn">← All lessons</a>
    <div class="dots" aria-hidden="true">{#each LESSONS as l, k}<a href="#/learn/{l.id}" tabindex="-1" class:on={k === i} class:read={app.lessonsDone.includes(l.id)} title={l.title}>{k + 1}</a>{/each}</div>
  </div>
  <p class="meta">Lesson {i + 1} of {LESSONS.length} · {lesson.minutes} min</p>
  <div class="title">
    <p class="circ" aria-hidden="true">Circular No. {i + 1} —</p>
    <h1>{lesson.title}</h1>
    {#if app.lessonsDone.includes(lesson.id)}<span class="donestamp"><Stamp text="Completed" rot={-8} size={.9} /></span>{/if}
  </div>
  <p class="lead">{lesson.summary}</p>

  <div class="text">
  {#each lesson.body as b}
    {#if 'p' in b}<p>{@html md(b.p)}</p>
    {:else if 'h' in b}<h2>{b.h}</h2>
    {:else if 'steps' in b}<ol class="steps">{#each b.steps as s}<li>{@html md(s)}</li>{/each}</ol>
    {:else if 'tip' in b}<div class="callout tip">{@html md(b.tip)}</div>
    {:else if 'warn' in b}<div class="callout warn">{@html md(b.warn)}</div>
    {:else if 'scene' in b}<div class="pasted"><Scene lines={b.scene} /></div>
    {:else if 'terms' in b}<dl>{#each b.terms as [t, d]}<dt>{@html md(t)}</dt><dd>{@html md(d)}</dd>{/each}</dl>
    {/if}
  {/each}
  </div>

  {#if lesson.tryIt}
    <div class="try">
      <span class="stamp-at" aria-hidden="true"><Stamp text="Example" tone="violet" rot={7} size={.85} /></span>
      <p class="slip" aria-hidden="true">Requisition · one working example</p>
      <h3>Try it</h3>
      <p>Adds this lesson’s example to your mod and opens it. Look at it in the preview on the right, then change anything you like.</p>
      <button class="primary" onclick={tryIt} disabled={!app.index}>{lesson.tryIt.label}</button>
      {#if !app.index}<p class="hint">Connect your game first, in <a href="#/setup">Set up</a>.</p>{/if}
    </div>
  {/if}

  <nav class="pager">
    {#if prev}<a class="btn ghost prev" href="#/learn/{prev.id}">← {prev.title}</a>{:else}<span></span>{/if}
    <button class="primary" onclick={finish}>{next ? `Next: ${next.title} →` : 'Done: start writing →'}</button>
  </nav>
</div>
{:else}
<div class="page"><p>That lesson doesn’t exist. <a href="#/learn">See all lessons</a>.</p></div>
{/if}

<style>
  .lesson { max-width: 52rem; }
  .top { display: flex; justify-content: space-between; align-items: center; gap: 1rem; flex-wrap: wrap; }
  .back { text-decoration: none; font: 700 1rem/1 var(--caps); letter-spacing: .04em; display: inline-flex; padding: .3rem .1rem; transition: transform .2s var(--ease); }
  .back:hover { transform: translateX(-3px); text-decoration: underline; }
  /* a grid that wraps onto a second row when there are more lessons than fit across the sheet */
  .dots { display: flex; flex-wrap: wrap; gap: 0; padding: 0 1px 1px 0; }
  .dots a { width: 1.7rem; height: 1.7rem; display: grid; place-items: center; font: 700 .78rem/1 var(--caps); color: var(--form); text-decoration: none; transition: background-color .15s; }
  .dots a { border: 1px solid var(--rule); margin: 0 -1px -1px 0; }
  .dots a.read { background: #16625b1f; }
  .dots a.on { background: var(--form); color: var(--paper); }
  .dots a:hover:not(.on) { background: #ffffffd0; }
  .meta { font: 700 .74rem/1 var(--caps); color: var(--form); margin: 1.8rem 0 .5rem; text-transform: uppercase; letter-spacing: .16em; }
  .title { position: relative; }
  .circ { font: 700 1.25rem/1 var(--type); color: var(--typed); margin: 0 0 .4rem; }
  h1 { font-size: clamp(2.4rem, 4.6vw, 3.4rem); padding-right: 7rem; }
  .donestamp { position: absolute; right: 0; top: .2rem; }
  .text { font-size: 1.07rem; max-width: 41rem; counter-reset: sec; }
  .text > :global(p) { line-height: 1.7; }
  .text > :global(h2) { counter-increment: sec; display: flex; align-items: baseline; gap: .7rem; font-size: 1.7rem; margin-top: 2.6rem; border-bottom: 1px solid var(--rule); padding-bottom: .35rem; }
  .text > :global(h2)::before { content: "§ " counter(sec); font: 700 1.05rem/1 var(--type); color: var(--typed); letter-spacing: 0; white-space: nowrap; }
  .steps { list-style: none; padding: 0; counter-reset: st; margin: 1rem 0 1.3rem; border: 1px solid var(--rule); background: #ffffff59; }
  .steps li { counter-increment: st; position: relative; padding: .7rem 1rem .7rem 3.4rem; line-height: 1.6; }
  .steps li + li { border-top: 1px solid var(--rule-2); }
  .steps li::before { content: counter(st); position: absolute; left: 0; top: 0; bottom: 0; width: 2.5rem; display: grid; place-items: center; border-right: 1px solid var(--rule-2);
                      font: 800 1.3rem/1 var(--stencil); color: var(--form); }
  .pasted { margin: 1.6rem 0 1.8rem; }
  .pasted :global(.scene) { margin: 0; transform: rotate(-.6deg); }
  dl { display: grid; grid-template-columns: max-content 1fr; margin: 1.1rem 0 1.4rem; border: 1px solid var(--rule); background: #ffffff59; }
  dt, dd { padding: .6rem .9rem; border-bottom: 1px solid var(--rule-2); }
  dt { font-weight: 700; border-right: 1px solid var(--rule-2); }
  dd { margin: 0; color: var(--text-2); }
  dt:last-of-type, dd:last-of-type { border-bottom: none; }

  /* the requisition slip */
  .try { position: relative; margin: 2.8rem -.4rem 1rem; padding: 1.6rem 1.8rem 1.6rem; background: var(--c-white) var(--grain); transform: rotate(.35deg);
         box-shadow: 0 2px 5px #0002, 0 16px 26px -18px #0007; border-top: 2px dashed #16625b70; }
  .slip { position: absolute; left: 1.6rem; top: -.72rem; margin: 0; font: 700 .66rem/1 var(--caps); letter-spacing: .18em; text-transform: uppercase; color: var(--form); background: var(--c-white); padding: .2rem .45rem; }
  .try h3 { margin: .1rem 0 .4rem; font: 800 1.9rem/1 var(--display); text-transform: uppercase; color: var(--form-2); }
  .try p { max-width: 34rem; }
  .stamp-at { position: absolute; right: 1.5rem; top: 1.2rem; }
  .hint { color: var(--muted); font-size: .9rem; }
  .pager { display: flex; justify-content: space-between; align-items: center; gap: 1rem; margin-top: 2.8rem; padding-top: 1.4rem; border-top: 3px double var(--rule); flex-wrap: wrap; }
  .prev { white-space: normal; text-align: left; }
  .pager .primary { white-space: normal; }
  @media (max-width: 640px) {
    dl { grid-template-columns: 1fr; } dt { border-right: none; border-bottom: none; padding-bottom: 0; } .dots { display: none; }
    h1 { padding-right: 0; } .donestamp { position: static; display: block; margin: -.2rem 0 .6rem; }
    .stamp-at { position: static; display: block; margin-bottom: .6rem; }
  }
</style>
