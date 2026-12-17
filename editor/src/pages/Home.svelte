<script lang="ts">
  // The start screen: what do you want to do? A numbered list (press 1–6), with what was opened lately and the mod at
  // a glance beside it. A first-time visitor sees where to begin (Set up) and a few answers under it.
  import { app } from '../lib/state.svelte.ts';
  import { go } from '../lib/router.svelte.ts';
  import { LESSONS } from '../lib/lessons.ts';
  import { storyName } from '../lib/gameindex.ts';
  import { ofStory } from '../lib/types/schema.ts';
  import { typeById } from '../lib/types/index.ts';
  import { addConversation, addItem } from '../lib/write.svelte.ts';
  import { recentEntries, whenText, problemCounts, wizardsOn, openWizard } from '../lib/workbench.svelte.ts';

  interface Start { what: string; how: string; icon: string; run: () => void }
  const item = (id: string) => () => { const ty = typeById(id); if (ty) addItem(ty); };
  /** The story has newspapers (The Neutral Lens has none); without the game index everything is offered. */
  const has = (file: string) => !app.index || ofStory(app.index, file, app.mod.pack).length > 0;
  /** The first of these kinds the editor has (the friendlier decision and bill forms come with layer 2). */
  const firstOf = (...ids: string[]) => ids.find(id => typeById(id)) ?? ids[ids.length - 1];
  const wizards = wizardsOn();
  const STARTS: Start[] = $derived([
    { what: 'Rewrite something in the game', how: 'The text of a news article, report, decision or codex entry the game already has', icon: 'M3 13l.5-2.5L10.5 3.5l2 2-7 7z M9 5l2 2', run: item('textedit') },
    { what: 'Add a new conversation', how: 'People talk, the player answers, the story remembers', icon: 'M2.5 3.5h11v7h-6l-3 2.5v-2.5h-2z', run: () => (wizards ? openWizard('example') : addConversation()) },
    has('NewsCategoryData')
      ? { what: 'Publish a news article', how: 'In one of the story’s newspapers, on a turn or after something happened', icon: 'M2.5 3.5h9v9h-9z M11.5 5.5h2v6a1 1 0 0 1-2 0 M4.5 6h5 M4.5 8.5h5 M4.5 11h3', run: item('news') }
      : { what: 'Add a decision on the map', how: 'A card with a few options, each with its own rule and changes', icon: 'M2.5 4h11v9.5h-11z M2.5 7h11 M5.5 2.5v3 M10.5 2.5v3', run: item('decision') },
    { what: 'Change a game conversation', how: 'Replace a line, or add an answer to one of the game’s menus', icon: 'M2.5 3.5h11v7h-6l-3 2.5v-2.5h-2z M5.5 6h5 M5.5 8h3', run: item('convedit') },
    { what: 'Change how a decree, decision or bill works', how: 'Its wording, cost, rules and what it does', icon: 'M4 2.5h8v11H4z M6 5.5h4 M6 8h4 M6 10.5h2', run: item(firstOf('decisionedit', 'billedit', 'decreeedit')) },
  ]);
  const FULL: Start = { what: 'Open the full editor', how: 'Every kind of content, no guide. For when you know the kit.', icon: 'M2.5 2.5h4.5v4.5H2.5z M9 2.5h4.5v4.5H9z M2.5 9h4.5v4.5H2.5z M9 9h4.5v4.5H9z', run: () => go('/write') };
  const ALL = $derived([...STARTS, FULL]);
  let hl = $state(-1);

  function keys(e: KeyboardEvent) {
    if (e.ctrlKey || e.metaKey || e.altKey || e.defaultPrevented) return;
    const t = e.target as HTMLElement;
    if (t && (t.closest('input, textarea, select, [contenteditable], [role=dialog]'))) return;
    const n = Number(e.key);
    if (n >= 1 && n <= ALL.length) { e.preventDefault(); ALL[n - 1].run(); }
  }

  const recents = $derived(recentEntries(6));
  const counts = $derived(problemCounts());
  const contents = $derived.by(() => {
    const c = app.mod.conversations.length, n = app.mod.items.length;
    if (!c && !n) return 'Nothing yet';
    return [c ? `${c} conversation${c === 1 ? '' : 's'}` : '', n ? `${n} other item${n === 1 ? '' : 's'}` : ''].filter(Boolean).join(', ');
  });
  const lessonsLeft = $derived(LESSONS.filter(l => !app.lessonsDone.includes(l.id)).length);
</script>

<svelte:window onkeydown={keys} />

<div class="start">
  <div class="main">
    <h1>What do you want to do?</h1>
    <p class="sub">Each one opens its form in the editor. Press its number to start.</p>
    {#if !app.index}
      <div class="callout warn"><b>First, set up.</b> The editor needs your game connected to know its characters, places and turns. <a href="#/setup">Set up</a> takes about ten minutes, once.</div>
    {/if}
    <div class="rows">
      {#each STARTS as s, i}
        <button class="srow" class:hl={hl === i} onmouseenter={() => (hl = i)} onmouseleave={() => (hl = -1)} onclick={s.run}>
          <svg class="i" viewBox="0 0 16 16" aria-hidden="true"><path d={s.icon} /></svg><b>{s.what}</b><span>{s.how}</span><kbd aria-hidden="true">{i + 1}</kbd>
        </button>
      {/each}
    </div>
    <div class="rows full">
      <button class="srow" onclick={FULL.run}>
        <svg class="i" viewBox="0 0 16 16" aria-hidden="true"><path d={FULL.icon} /></svg><b>{FULL.what}</b><span>{FULL.how}</span><kbd aria-hidden="true">{ALL.length}</kbd>
      </button>
    </div>

    <h2>Good to know</h2>
    <dl class="faq">
      <dt>Is it safe for my game?</dt><dd>Yes. Mods live in their own folder and none of the game’s files are changed. Delete the kit’s files and the game is exactly as before. Saves are never touched.</dd>
      <dt>Does it share my work?</dt><dd>No. Everything stays in this browser and on your computer until you decide to share your mod.</dd>
      <dt>What do I need?</dt><dd>Suzerain 4.0 on Steam, on Windows 10 or 11, Linux or Steam Deck. macOS isn’t supported. Mods can add to Sordland, Rizia or The Neutral Lens.</dd>
      <dt>Is it official?</dt><dd>No. It’s a fan project, not made or endorsed by Torpor Games.</dd>
    </dl>
  </div>

  <aside class="aside">
    <section>
      <h2>Recent</h2>
      {#if recents.length}
        <ul class="rec">
          {#each recents as r}<li><a href={r.href}><span class="t">{r.title}</span><small>{whenText(r.at)}</small></a></li>{/each}
        </ul>
      {:else}<p class="none">What you open shows here.</p>{/if}
    </section>
    <section>
      <h2>This mod</h2>
      <dl class="mod">
        <dt>Name</dt><dd><a href="#/write">{app.mod.name || 'My mod'}</a></dd>
        <dt>Story</dt><dd>{storyName(app.index, app.mod.pack)}</dd>
        <dt>Contents</dt><dd>{contents}</dd>
        <dt>Problems</dt><dd>{#if counts.errors}<a class="bad" href="#/write/problems">{counts.errors} to fix</a>{:else}None{/if}</dd>
      </dl>
    </section>
    <section>
      <h2>Getting started</h2>
      <ol class="steps">
        <li><a href="#/setup">Set up</a><small class:ok={!!app.index}>{app.index ? 'Done' : 'To do'}</small></li>
        <li><a href="#/learn">Learn</a><small>{lessonsLeft === 0 ? 'All read' : `${LESSONS.length} short lessons`}</small></li>
        <li><a href="#/test">Test in game</a><small>Download, install, check</small></li>
      </ol>
    </section>
  </aside>
</div>

<style>
  .start { display: grid; grid-template-columns: minmax(0, 620px) 300px; gap: 56px; padding: 40px 48px 56px; }
  h1 { font-size: 1.5rem; margin: 0 0 4px; }
  .sub { color: var(--muted); margin: 0 0 22px; }
  .rows { border-top: 1px solid var(--line); }
  .rows.full { margin-top: 18px; }
  .srow { all: unset; box-sizing: border-box; width: 100%; display: grid; grid-template-columns: 22px 1fr auto; align-items: center; gap: 2px 12px; padding: 11px 10px; border-bottom: 1px solid var(--line); cursor: pointer; }
  .srow:hover, .srow.hl, .srow:focus-visible { background: var(--hover); }
  .srow:focus-visible { outline: 2px solid var(--focus); outline-offset: -2px; }
  .i { width: 16px; height: 16px; fill: none; stroke: var(--muted); stroke-width: 1.5; stroke-linecap: round; stroke-linejoin: round; grid-row: 1 / 3; }
  .srow:hover .i, .srow:focus-visible .i { stroke: var(--accent); }
  .srow b { font-weight: 500; font-size: 1.04rem; }
  .srow span { color: var(--muted); grid-column: 2; }
  .srow kbd { grid-row: 1 / 3; grid-column: 3; font-size: .9rem; color: var(--faint); }
  h2 { font-size: .9rem; font-weight: 500; color: var(--muted); margin: 6px 0 8px; }
  .main h2 { margin-top: 40px; }
  .faq { display: grid; grid-template-columns: 11rem 1fr; gap: 0; margin: 0; border-top: 1px solid var(--line); }
  .faq dt, .faq dd { padding: 8px 0; border-bottom: 1px solid var(--line-2); }
  .faq dt { font-weight: 500; padding-right: 12px; }
  .faq dd { margin: 0; color: var(--text-2); }
  .aside section + section { margin-top: 28px; }
  .rec { list-style: none; margin: 0; padding: 0; }
  .rec a { display: flex; justify-content: space-between; gap: 12px; padding: 6px 0; border-bottom: 1px solid var(--line); color: var(--text); text-decoration: none; }
  .rec a:hover .t { text-decoration: underline; }
  .rec .t { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .rec small, .steps small { color: var(--faint); font-size: .9rem; flex: none; }
  .none { color: var(--faint); margin: 0; }
  .mod { display: grid; grid-template-columns: auto 1fr; gap: 6px 16px; margin: 0; }
  .mod dt { color: var(--muted); }
  .mod dd { margin: 0; min-width: 0; overflow-wrap: anywhere; }
  .mod a { color: var(--text); }
  .mod a.bad { color: var(--bad); }
  .steps { list-style: none; margin: 0; padding: 0; counter-reset: s; }
  .steps li { counter-increment: s; display: flex; justify-content: space-between; gap: 12px; padding: 6px 0; border-bottom: 1px solid var(--line); }
  .steps li::before { content: counter(s); color: var(--faint); width: 1.2em; flex: none; }
  .steps a { flex: 1; color: var(--text); text-decoration: none; }
  .steps a:hover { color: var(--accent-2); text-decoration: underline; }
  .steps small.ok { color: var(--good); }
  @media (max-width: 1100px) { .start { grid-template-columns: minmax(0, 1fr); gap: 32px; padding: 28px 28px 48px; } .aside { max-width: 620px; } }
  @media (max-width: 600px) {
    .start { padding: 20px 14px 40px; }
    .srow { padding: 10px 6px; grid-template-columns: 22px 1fr; }
    .srow kbd { display: none; }
    .faq { grid-template-columns: 1fr; }
    .faq dt { border-bottom: none; padding-bottom: 0; }
  }
</style>
