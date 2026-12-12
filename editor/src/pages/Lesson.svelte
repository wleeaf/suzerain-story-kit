<script lang="ts">
  import { app, markLesson } from '../lib/state.svelte.ts';
  import { LESSONS, md, type Lesson } from '../lib/lessons.ts';
  import { go } from '../lib/router.svelte.ts';
  import Scene from '../components/Scene.svelte';
  import DocHead from '../components/DocHead.svelte';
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
    const c = lesson.tryIt.make(app.mod);
    app.mod.conversations.push(c);
    added = c.title;
    markLesson(lesson.id);
    go(`/write/${app.mod.conversations.length - 1}`);
  }
  function finish() { if (lesson) markLesson(lesson.id); go(next ? `/learn/${next.id}` : '/write'); }
</script>

{#if lesson}
<div class="page lesson">
  <DocHead no={`03.${String(i + 1).padStart(2, '0')}`} label="Lesson" />
  <div class="top">
    <a class="back" href="#/learn">← All lessons</a>
    <div class="dots" aria-hidden="true">{#each LESSONS as l, k}<a href="#/learn/{l.id}" tabindex="-1" class:on={k === i} class:read={app.lessonsDone.includes(l.id)} title={l.title}></a>{/each}</div>
  </div>
  <p class="meta">Lesson {i + 1} of {LESSONS.length} · {lesson.minutes} min</p>
  <h1>{lesson.title}</h1>
  <p class="lead">{lesson.summary}</p>

  {#each lesson.body as b}
    {#if 'p' in b}<p>{@html md(b.p)}</p>
    {:else if 'h' in b}<h2>{b.h}</h2>
    {:else if 'steps' in b}<ol class="steps">{#each b.steps as s}<li>{@html md(s)}</li>{/each}</ol>
    {:else if 'tip' in b}<div class="callout tip">{@html md(b.tip)}</div>
    {:else if 'warn' in b}<div class="callout warn">{@html md(b.warn)}</div>
    {:else if 'scene' in b}<Scene lines={b.scene} />
    {:else if 'terms' in b}<dl>{#each b.terms as [t, d]}<dt>{@html md(t)}</dt><dd>{@html md(d)}</dd>{/each}</dl>
    {/if}
  {/each}

  {#if lesson.tryIt}
    <div class="try">
      <span class="stamp" aria-hidden="true">Example</span>
      <h3>Try it</h3>
      <p>Adds this lesson’s example to your mod and opens it. Press <b>Play</b> on the right to read it, then change anything you like.</p>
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
  .lesson { max-width: 48rem; font-size: 1.06rem; }
  .top { display: flex; justify-content: space-between; align-items: center; gap: 1rem; flex-wrap: wrap; }
  .back { text-decoration: none; font-size: .9rem; font-weight: 560; display: inline-flex; padding: .2rem .1rem; transition: transform .2s var(--ease); }
  .back:hover { transform: translateX(-3px); text-decoration: none; }
  .dots { display: flex; gap: .35rem; }
  .dots a { width: .55rem; height: .55rem; border-radius: 50%; background: #dccfb4; transition: transform .2s, background-color .2s; }
  .dots a.read { background: #8fbf9e; }
  .dots a.on { background: var(--red); transform: scale(1.35); }
  .dots a:hover { transform: scale(1.4); }
  .meta { font-family: var(--mono); color: var(--muted); font-size: .72rem; font-weight: 600; margin: 1.6rem 0 .5rem; text-transform: uppercase; letter-spacing: .16em; }
  h1 { font-size: clamp(2.1rem, 4vw, 2.9rem); }
  .lesson > :global(p) { line-height: 1.68; }
  .lesson > :global(h2) { display: flex; align-items: center; gap: .7rem; }
  .lesson > :global(h2)::before { content: "§"; font-weight: 400; color: var(--brass-deep); font-size: .85em; }
  .steps { list-style: none; padding: 0; counter-reset: st; margin: 1rem 0 1.2rem; display: flex; flex-direction: column; gap: .5rem; }
  .steps li { counter-increment: st; position: relative; padding: .65rem .9rem .65rem 3.1rem; background: #fffcf5; border: 1px solid var(--line); border-radius: 9px; line-height: 1.55; }
  .steps li::before { content: counter(st); position: absolute; left: .75rem; top: .62rem; width: 1.6rem; height: 1.6rem; border-radius: 50%; display: grid; place-items: center;
                      background: var(--ink); color: var(--brass-2); font-family: var(--display); font-weight: 600; font-size: .85rem; }
  dl { display: grid; grid-template-columns: max-content 1fr; gap: 0; margin: 1.1rem 0 1.4rem; border: 1px solid var(--line); border-radius: 10px; overflow: hidden; background: #fffcf5; }
  dt, dd { padding: .6rem .95rem; border-bottom: 1px solid var(--line); }
  dt { font-family: var(--display); font-weight: 600; background: var(--sheet-3); border-right: 1px solid var(--line); }
  dd { margin: 0; color: var(--ink-2); }
  dt:last-of-type, dd:last-of-type { border-bottom: none; }
  .try { position: relative; margin: 2.4rem 0 1rem; padding: 1.5rem 1.7rem 1.6rem; border-radius: 12px; overflow: hidden;
         background: linear-gradient(135deg, #1d222a, #12151b); color: var(--desk-text); border: 1px solid #c9a45c55; box-shadow: 0 26px 40px -22px #000b; }
  .try::before { content: ""; position: absolute; inset: 0; background: radial-gradient(ellipse 60% 80% at 100% 0%, #c9a45c22, transparent 60%); pointer-events: none; }
  .try h3 { margin-top: 0; color: #f6efe0; font-size: 1.5rem; }
  .try p { color: #cfc6b3; max-width: 34rem; }
  .try b { color: #fff; }
  .try .stamp { position: absolute; right: 1.4rem; top: 1.3rem; color: var(--brass-2); font-size: .7rem; }
  .try .hint { color: #a59d8c; }
  .try .hint a { color: var(--brass-2); }
  .hint { color: var(--muted); font-size: .9rem; }
  .pager { display: flex; justify-content: space-between; align-items: center; gap: 1rem; margin-top: 2.8rem; padding-top: 1.4rem; border-top: 1px solid var(--line-2); flex-wrap: wrap; }
  .prev { color: var(--ink-2); }
  @media (max-width: 640px) { dl { grid-template-columns: 1fr; } dt { border-right: none; border-bottom: none; padding-bottom: 0; } .dots { display: none; } }
</style>
