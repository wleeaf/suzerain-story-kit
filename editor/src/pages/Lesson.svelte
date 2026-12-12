<script lang="ts">
  import { app, markLesson } from '../lib/state.svelte.ts';
  import { LESSONS, md, type Lesson } from '../lib/lessons.ts';
  import { go } from '../lib/router.svelte.ts';
  import Scene from '../components/Scene.svelte';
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
  <a class="back" href="#/learn">← All lessons</a>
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
    <div class="card try">
      <h3>Try it</h3>
      <p>Adds this lesson’s example to your mod and opens it. Press <b>Play</b> on the right to read it, then change anything you like.</p>
      <button class="primary" onclick={tryIt} disabled={!app.index}>{lesson.tryIt.label}</button>
      {#if !app.index}<p class="hint">Connect your game first, in <a href="#/setup">Set up</a>.</p>{/if}
    </div>
  {/if}

  <nav class="pager">
    {#if prev}<a class="btn" href="#/learn/{prev.id}">← {prev.title}</a>{:else}<span></span>{/if}
    <button class="primary" onclick={finish}>{next ? `Next: ${next.title} →` : 'Done: start writing →'}</button>
  </nav>
</div>
{:else}
<div class="page"><p>That lesson doesn’t exist. <a href="#/learn">See all lessons</a>.</p></div>
{/if}

<style>
  .lesson { max-width: 44rem; font-size: 1.05rem; }
  .back { text-decoration: none; font-size: .92rem; }
  .meta { color: var(--muted); font-size: .85rem; margin: 1.2rem 0 .2rem; text-transform: uppercase; letter-spacing: .06em; }
  .steps { padding-left: 1.3rem; }
  .steps li { margin: .45rem 0; padding-left: .2rem; }
  dl { display: grid; grid-template-columns: max-content 1fr; gap: .5rem 1.2rem; margin: 1rem 0; }
  dt { font-weight: 600; }
  dd { margin: 0; color: var(--ink-2); }
  .try { margin: 2rem 0 1rem; border-left: 4px solid var(--red); }
  .try h3 { margin-top: 0; }
  .hint { color: var(--muted); font-size: .9rem; }
  .pager { display: flex; justify-content: space-between; gap: 1rem; margin-top: 2.5rem; padding-top: 1.2rem; border-top: 1px solid var(--line); flex-wrap: wrap; }
  @media (max-width: 640px) { dl { grid-template-columns: 1fr; } }
</style>
