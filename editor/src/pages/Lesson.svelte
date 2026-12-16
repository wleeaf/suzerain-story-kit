<script lang="ts">
  import { app, markLesson, saveSetup } from '../lib/state.svelte.ts';
  import { LESSONS, md, lessonSteps, type Lesson } from '../lib/lessons.ts';
  import { go } from '../lib/router.svelte.ts';
  import { follow } from '../lib/guide.svelte.ts';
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
  /** Steps the writer can follow beside the editor. */
  const doable = $derived(lesson ? lessonSteps(lesson, app.setup.os).length > 0 : false);
  function followAlong() { if (!lesson) return; follow(lesson.id); go('/write'); }
  const winSteps = $derived(app.setup.os === 'windows');
  function setOs(v: 'windows' | 'linux') { app.setup.os = v; saveSetup(); }
  function finish() { if (lesson) markLesson(lesson.id); go(next ? `/learn/${next.id}` : '/write'); }
</script>

{#if lesson}
<div class="page lesson">
  <div class="top">
    <a class="back" href="#/learn">← All lessons</a>
    <nav class="dots" aria-label="Lessons">{#each LESSONS as l, k}<a href="#/learn/{l.id}" class:on={k === i} class:read={app.lessonsDone.includes(l.id)} title={l.title} aria-label="Lesson {k + 1}: {l.title}" aria-current={k === i ? 'page' : undefined}>{k + 1}</a>{/each}</nav>
  </div>
  <p class="meta">Lesson {i + 1} of {LESSONS.length} · {lesson.minutes} min{#if app.lessonsDone.includes(lesson.id)} · <span class="pill good">Read</span>{/if}</p>
  <h1>{lesson.title}</h1>
  <p class="lead">{lesson.summary}</p>
  {#if doable}
    <div class="follow">
      <button class="primary small" onclick={followAlong}>Follow along in Write</button>
      <a href="#/write" target="_blank" rel="noopener">Open Write in a new tab</a>
      <span class="hint">Write opens with this lesson’s steps in a bar at the top, one at a time.</span>
    </div>
  {/if}

  <div class="text">
  {#each lesson.body as b}
    {#if 'p' in b}<p>{@html md(b.p, app.mod)}</p>
    {:else if 'h' in b}<h2>{b.h}</h2>
    {:else if 'steps' in b}<ol class="steps">{#each b.steps as s}<li>{@html md(s, app.mod)}</li>{/each}</ol>
    {:else if 'list' in b}<ol class="steps">{#each b.list as s}<li>{@html md(s, app.mod)}</li>{/each}</ol>
    {:else if 'platform' in b}
      <div class="plat" role="group" aria-label="My computer runs">
        <span>My computer runs</span>
        <button class:sel={winSteps} aria-pressed={winSteps} onclick={() => setOs('windows')}>Windows</button>
        <button class:sel={!winSteps} aria-pressed={!winSteps} onclick={() => setOs('linux')}>Linux or Steam Deck</button>
      </div>
      <ol class="steps">{#each winSteps ? b.platform.windows : b.platform.linux as s}<li>{@html md(s, app.mod)}</li>{/each}</ol>
    {:else if 'see' in b}<div class="callout good"><b>You should see:</b> {@html md(b.see, app.mod)}</div>
    {:else if 'tip' in b}<div class="callout tip">{@html md(b.tip, app.mod)}</div>
    {:else if 'warn' in b}<div class="callout warn">{@html md(b.warn, app.mod)}</div>
    {:else if 'scene' in b}<div class="pasted"><Scene lines={b.scene} /></div>
    {:else if 'terms' in b}<dl>{#each b.terms as [t, d]}<dt>{@html md(t)}</dt><dd>{@html md(d)}</dd>{/each}</dl>
    {/if}
  {/each}
  </div>

  {#if lesson.tryIt}
    <div class="try">
      <h3>Try it</h3>
      <p>Adds this lesson’s finished example to your mod and opens it in Write. Play it in the panel on the right, then change anything you like.</p>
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
  .lesson { max-width: 50rem; }
  .follow { display: flex; align-items: center; flex-wrap: wrap; gap: .5rem 1rem; margin: 1rem 0 .4rem; padding: .7rem .9rem; border: 1px solid var(--line); border-radius: 8px; background: var(--surface-2); }
  .follow a { font-weight: 600; }
  .follow .hint { flex-basis: 100%; margin: 0; font-size: .88rem; }
  .plat { display: flex; align-items: center; flex-wrap: wrap; gap: .4rem; margin: 1rem 0 .2rem; }
  .plat span { font-weight: 650; margin-right: .3rem; }
  .plat button { min-height: 2.1rem; }
  .plat .sel, .plat .sel:hover:not(:disabled) { background: var(--accent); border-color: var(--accent); color: var(--on-fill); }
  .top { display: flex; justify-content: space-between; align-items: center; gap: 1rem; flex-wrap: wrap; }
  .back { font-weight: 600; }
  .dots { display: flex; flex-wrap: wrap; gap: .25rem; }
  .dots a { width: 1.9rem; height: 1.9rem; display: grid; place-items: center; font-size: .82rem; font-weight: 600; color: var(--text-2); text-decoration: none; border: 1px solid var(--line); border-radius: 50%; }
  .dots a.read { border-color: var(--good); color: var(--good); }
  .dots a.on { background: var(--accent); border-color: var(--accent); color: var(--on-fill); }
  .dots a:hover:not(.on) { background: var(--accent-soft); }
  .meta { font-size: .9rem; color: var(--muted); margin: 1.6rem 0 .3rem; }
  h1 { font-size: clamp(1.8rem, 3vw, 2.3rem); }
  .text { font-size: 1.04rem; max-width: 42rem; }
  .text > :global(p) { line-height: 1.7; }
  .text > :global(h2) { margin-top: 2.2rem; padding-bottom: .3rem; border-bottom: 1px solid var(--line); }
  .steps { padding-left: 1.6rem; margin: 1rem 0 1.3rem; }
  .steps li { margin: .55rem 0; padding-left: .3rem; line-height: 1.6; }
  .steps li::marker { font-weight: 700; color: var(--accent-2); }
  .pasted { margin: 1.4rem 0 1.6rem; }
  .pasted :global(.scene) { margin: 0; }
  dl { display: grid; grid-template-columns: max-content 1fr; margin: 1.1rem 0 1.4rem; border: 1px solid var(--line); border-radius: 8px; overflow: hidden; }
  dt, dd { padding: .6rem .9rem; border-bottom: 1px solid var(--line-2); }
  dt { font-weight: 650; background: var(--surface-2); }
  dd { margin: 0; color: var(--text-2); }
  dt:last-of-type, dd:last-of-type { border-bottom: none; }
  .try { margin: 2.4rem 0 1rem; padding: 1.2rem 1.4rem; border: 1px solid var(--accent-line); border-left: 4px solid var(--accent); border-radius: 8px; background: var(--accent-soft); }
  .try h3 { margin: 0 0 .3rem; font-size: 1.25rem; }
  .try p { max-width: 36rem; }
  .hint { color: var(--muted); font-size: .9rem; }
  .pager { display: flex; justify-content: space-between; align-items: center; gap: 1rem; margin-top: 2.4rem; padding-top: 1.2rem; border-top: 1px solid var(--line); flex-wrap: wrap; }
  .prev { white-space: normal; text-align: left; }
  .pager .primary { white-space: normal; }
  @media (max-width: 640px) { dl { grid-template-columns: 1fr; } dt { border-bottom: none; padding-bottom: 0; } }
</style>
