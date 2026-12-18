<script lang="ts">
  import { app, markLesson, saveSetup } from '../lib/state.svelte.ts';
  import { LESSONS, md, lessonSteps, type Lesson } from '../lib/lessons.ts';
  import { go } from '../lib/router.svelte.ts';
  import OsIcon from '../components/OsIcon.svelte';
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
    <span class="step">{#if prev}<a href="#/learn/{prev.id}" title={prev.title}>← {i}</a>{/if}<b>{i + 1}</b> of {LESSONS.length}{#if next}<a href="#/learn/{next.id}" title={next.title}>{i + 2} →</a>{/if}</span>
  </div>
  <details class="all">
    <summary>Every lesson</summary>
    <ol class="rows" aria-label="Lessons">
      {#each LESSONS as l, k}
        <li><a href="#/learn/{l.id}" class:on={k === i} aria-current={k === i ? 'page' : undefined}>
          <span class="n">{k + 1}</span><span class="t">{l.title}</span><span class="r">{app.lessonsDone.includes(l.id) ? 'Read' : `${l.minutes} min`}</span></a></li>
      {/each}
    </ol>
  </details>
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
        <button class:sel={winSteps} aria-pressed={winSteps} onclick={() => setOs('windows')}><OsIcon os="windows" />Windows</button>
        <button class:sel={!winSteps} aria-pressed={!winSteps} onclick={() => setOs('linux')}><OsIcon os="linux" />Linux or <OsIcon os="deck" />Steam Deck</button>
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
  .plat button { min-height: 2.1rem; display: inline-flex; align-items: center; gap: .4rem; }
  @media (max-width: 560px) { .plat button { flex: 1 1 100%; justify-content: flex-start; } }
  .text :global(code.line) { display: block; margin: .4rem 0 .5rem; padding: .45rem .7rem; border: 1px solid var(--line); border-radius: var(--radius); background: var(--surface-2); font-size: .9rem; white-space: pre-wrap; overflow-wrap: anywhere; user-select: all; }
  .plat .sel, .plat .sel:hover:not(:disabled) { background: var(--accent); border-color: var(--accent); color: var(--on-fill); }
  .top { display: flex; justify-content: space-between; align-items: center; gap: 1rem; flex-wrap: wrap; }
  .back { font-weight: 500; }
  .back, .step a { text-decoration: none; }
  .step { display: flex; align-items: baseline; gap: .6rem; color: var(--muted); font-variant-numeric: tabular-nums; }
  .step b { color: var(--text); font-weight: 500; }
  .all { margin: .6rem 0 0; border-top: 1px solid var(--line); border-bottom: 1px solid var(--line); }
  .all summary { padding: .4rem 0; color: var(--muted); }
  .all summary:hover { color: var(--text); }
  .rows { list-style: none; margin: 0 0 .5rem; padding: 0; max-height: 22rem; overflow: auto; border-top: 1px solid var(--line-2); }
  .rows a { display: grid; grid-template-columns: 2.4rem minmax(0, 1fr) auto; gap: .6rem; padding: .28rem .4rem; color: var(--text); text-decoration: none; }
  .rows li + li a { border-top: 1px solid var(--line-2); }
  .rows a:hover { background: var(--hover); }
  .rows a.on { background: var(--accent-soft); box-shadow: inset 2px 0 0 var(--accent); }
  .rows .n { text-align: right; color: var(--faint); font-variant-numeric: tabular-nums; }
  .rows .t { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .rows .r { color: var(--muted); font-size: .93rem; }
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
