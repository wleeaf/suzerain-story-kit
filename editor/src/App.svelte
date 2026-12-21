<script lang="ts">
  // The Workbench: a top bar (the mod, search, undo and redo, Download, Test in game), a sidebar (the pages, the kinds
  // of content the mod has and what was opened lately), the page, and a status bar (the game, saving, problems, the
  // Story Kit the mod needs). The document scrolls; the bars and the sidebar stay where they are. On a narrow screen the sidebar is a drawer.
  import { untrack } from 'svelte';
  import { app, build, loadIndex } from './lib/state.svelte.ts';
  import { startSync } from './lib/sync.svelte.ts';
  import { route, mayLeave } from './lib/router.svelte.ts';
  import { writeParts } from './lib/write.svelte.ts';
  import { ui, closeWizard, noteRecent, downloadMod, downloading, problemCounts } from './lib/workbench.svelte.ts';
  import Home from './pages/Home.svelte';
  import Setup from './pages/Setup.svelte';
  import Learn from './pages/Learn.svelte';
  import Lesson from './pages/Lesson.svelte';
  import Write from './pages/Write.svelte';
  import Test from './pages/Test.svelte';
  import Help from './pages/Help.svelte';
  import Contents from './pages/Contents.svelte';
  import ProjectNav from './components/ProjectNav.svelte';
  import ThemeSwitch from './components/ThemeSwitch.svelte';
  import TopBar from './components/shell/TopBar.svelte';
  import StatusBar from './components/shell/StatusBar.svelte';
  import SearchPalette from './components/shell/SearchPalette.svelte';
  import WizardHost from './components/wizard/WizardHost.svelte';

  loadIndex().then(ix => { if (ix && !app.index) app.index = ix; }).catch(() => {});

  // The build worker keeps a copy of the mod, checks and compiles it (the problems list, the preview and the
  // download read it) and saves it, so a change never waits for any of that (lib/sync.svelte.ts).
  startSync();

  const parts = $derived(route.path.split('?')[0].split('/').filter(Boolean));
  const section = $derived(parts[0] ?? '');
  const errors = $derived(problemCounts().errors);
  /** The page the sidebar marks: an open conversation or item is marked under Recent and its kind, not as "Your mod". */
  const navOn = $derived.by(() => { const w = writeParts(); return section === 'write' && (w.index >= 0 || w.itemId || ['memory', 'audio', 'translations', 'code'].includes(w.sub)) ? '-' : section; });
  const routeKey = $derived(section === 'learn' ? `learn/${parts[1] ?? ''}` : section);
  const NAV: [string, string, string][] = [
    ['', 'Start', 'M2.5 7.5 8 3l5.5 4.5V13h-11z'],
    ['write', 'Your mod', 'M3 2.5h7l3 3v8H3z M10 2.5v3h3'],
    ['setup', 'Set up', 'M8 2.5v2M8 11.5v2M2.5 8h2M11.5 8h2M4.1 4.1l1.4 1.4M10.5 10.5l1.4 1.4M4.1 11.9l1.4-1.4M10.5 5.5l1.4-1.4'],
    ['learn', 'Learn', 'M2.5 4h4.5a1.5 1.5 0 0 1 1 .5 1.5 1.5 0 0 1 1-.5h4.5v8.5H9a1 1 0 0 0-1 1 1 1 0 0 0-1-1H2.5z'],
    ['test', 'Test in game', 'M5 3.5v9l7-4.5z'],
    ['help', 'Help', 'M6.5 6.5a1.5 1.5 0 1 1 2 1.4c-.4.2-.5.5-.5.9v.4M8 11v.2'],
  ];
  // a new page closes the drawer
  $effect(() => { void route.path; ui.drawer = false; });
  // and a wizard left open (a link in the sidebar was followed); only a change of page does it, not the wizard opening
  let shownPath = route.path;
  $effect(() => { const p = route.path; if (p !== shownPath) { shownPath = p; untrack(() => { if (ui.wizard) ui.wizard = ''; }); } });
  // a link followed over an open wizard: asked first when something was entered in it; to the page under it, it closes
  function link(e: MouseEvent) {
    if (!ui.wizard || e.button || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
    const a = (e.target as HTMLElement)?.closest?.('a[href^="#/"]') as HTMLAnchorElement | null;
    if (!a || a.target === '_blank') return;
    if (mayLeave()) closeWizard();
    else { e.preventDefault(); e.stopPropagation(); }
    ui.drawer = false; ui.modMenu = false;
  }
  // Escape closes the sidebar's drawer (a wizard does it itself: it closes what is over it first)
  function esc(e: KeyboardEvent) {
    if (e.key !== 'Escape' || e.defaultPrevented || !ui.drawer || ui.wizard || ui.search) return;
    e.preventDefault();
    ui.drawer = false;
    document.querySelector<HTMLElement>('.drawerbtn')?.focus();
  }
  // what was opened, for the start screen's Recent
  $effect(() => {
    const w = writeParts();
    if (w.index >= 0) { const c = app.mod.conversations[w.index]; if (c) noteRecent('c:' + c.key); }
    else if (w.itemId && app.mod.items.some(i => i.id === w.itemId)) noteRecent('i:' + w.itemId);
  });
</script>

<svelte:window onclickcapture={link} onkeydown={esc} />
<a class="skip" href="#main" onclick={e => { e.preventDefault(); document.getElementById('main')?.focus(); }}>Skip to the page</a>
<div class="shell" class:drawer={ui.drawer}>
  <TopBar />

  <aside class="side" id="sidebar" aria-label="Navigation">
    <nav class="nav" aria-label="Sections">
      {#each NAV as [k, label, d]}
        <a href="#/{k}" class:on={navOn === k} aria-current={navOn === k ? 'page' : undefined}>
          <svg class="i" viewBox="0 0 16 16" aria-hidden="true">{#if k === 'help'}<circle cx="8" cy="8" r="5.5" />{/if}<path {d} /></svg>
          <span class="l">{label}</span>
          {#if k === 'setup' && !app.index}<span class="todo" title="Not finished">To do</span>{/if}
          {#if k === 'test' && errors}<span class="count" title="{errors} problem{errors === 1 ? '' : 's'} to fix">{errors}</span>{/if}
        </a>
      {/each}
    </nav>
    <ProjectNav />
    <div class="narrow-only">
      <div class="acts">
        <button class="small" onclick={downloadMod} disabled={!build.out || downloading.busy}>Download {app.mod.id}-{app.mod.version}.zip</button>
        <a class="btn small primary" href="#/test">Test in game</a>
      </div>
      <ThemeSwitch />
    </div>
    <p class="fan">Unofficial fan tool. Suzerain is made by Torpor Games; this tool is not made or endorsed by them and includes no game files.</p>
  </aside>
  <button class="scrim" aria-label="Close the menu" tabindex="-1" onclick={() => (ui.drawer = false)}></button>

  <main class="content" class:wide={section === 'write'} id="main" tabindex="-1">
    {#if app.status}<div class="notice" role="status"><span>{app.status}</span><button class="ghost small" onclick={() => (app.status = '')}>Dismiss</button></div>{/if}
    <!-- an open wizard is a page of its own here; the page under it stays as it was, hidden, until the wizard closes -->
    {#if ui.wizard}<WizardHost />{/if}
    <div class="routed" hidden={!!ui.wizard}>
    {#key routeKey}
      {#if section === 'setup'}<Setup />
      {:else if section === 'learn' && parts[1]}<Lesson id={parts[1]} />
      {:else if section === 'learn'}<Learn />
      {:else if section === 'write'}<Write />
      {:else if section === 'test'}<Test />
      {:else if section === 'help'}<Help />
      {:else if section === 'contents'}<Contents />
      {:else}<Home />{/if}
    {/key}
    </div>
  </main>

  <StatusBar />
</div>
<SearchPalette />

<style>
  .skip { position: absolute; left: -999rem; top: .5rem; z-index: 100; background: var(--surface); padding: .5rem .8rem; border: 2px solid var(--focus); border-radius: var(--radius); }
  .skip:focus { left: .5rem; }
  .shell {
    display: grid; min-height: 100vh;
    grid-template-columns: 236px minmax(0, 1fr); grid-template-rows: var(--topbar) 1fr var(--statusbar);
    grid-template-areas: "top top" "side main" "status status";
  }
  .side {
    grid-area: side; position: sticky; top: var(--topbar); height: calc(100vh - var(--topbar) - var(--statusbar)); overflow-y: auto; overscroll-behavior: contain;
    background: var(--bg); border-right: 1px solid var(--line); padding: 10px 8px 12px; display: flex; flex-direction: column;
  }
  .i { width: 16px; height: 16px; flex: none; fill: none; stroke: currentColor; stroke-width: 1.5; stroke-linecap: round; stroke-linejoin: round; color: var(--muted); }
  .nav a { display: flex; align-items: center; gap: 9px; height: 28px; padding: 0 8px; border-radius: 5px; color: var(--text-2); text-decoration: none; }
  .nav a:hover { background: var(--hover); color: var(--text); }
  .nav a.on { background: var(--hover); color: var(--text); font-weight: 500; }
  .nav a:focus-visible { outline-offset: -2px; }
  .l { flex: 1; }
  .todo { font-size: .85rem; color: var(--warn); }
  .count { font-size: .85rem; font-weight: 500; color: var(--bad); font-variant-numeric: tabular-nums; }
  .fan { margin: auto 0 0; padding: 18px 8px 0; font-size: .85rem; line-height: 1.4; color: var(--faint); }
  .narrow-only { display: none; }
  .scrim { display: none; }

  .content { grid-area: main; min-width: 0; background: var(--surface); }
  .content:focus { outline: none; }
  .notice { display: flex; align-items: center; justify-content: space-between; gap: 1rem; margin: .8rem 1.2rem 0; padding: .5rem .8rem; color: var(--warn); background: var(--warn-soft); border: 1px solid var(--warn-line); border-radius: var(--radius); }

  /* narrow screens: the sidebar is a drawer over the page, opened from the top bar */
  @media (max-width: 900px) {
    .shell { grid-template-columns: minmax(0, 1fr); grid-template-areas: "top" "main" "status"; }
    .side { position: fixed; top: var(--topbar); left: 0; bottom: 0; z-index: 65; width: min(300px, 86vw); height: auto; transform: translateX(-100%); visibility: hidden; transition: transform .16s var(--ease), visibility .16s; }
    .drawer .side { transform: none; visibility: visible; }
    .drawer .scrim { display: block; position: fixed; inset: var(--topbar) 0 0 0; z-index: 64; padding: 0; min-height: 0; border: none; border-radius: 0; background: var(--shade); }
    .narrow-only { display: flex; flex-direction: column; gap: 12px; margin-top: 16px; padding: 12px 8px 0; border-top: 1px solid var(--line); }
    .acts { display: flex; flex-direction: column; gap: 6px; }
    .acts > * { width: 100%; }
  }
</style>
