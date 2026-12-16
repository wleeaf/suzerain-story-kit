<script lang="ts">
  import { app, build, loadIndex } from './lib/state.svelte.ts';
  import { startSync } from './lib/sync.svelte.ts';
  import { route } from './lib/router.svelte.ts';
  import Home from './pages/Home.svelte';
  import Setup from './pages/Setup.svelte';
  import Learn from './pages/Learn.svelte';
  import Lesson from './pages/Lesson.svelte';
  import Write from './pages/Write.svelte';
  import Test from './pages/Test.svelte';
  import Help from './pages/Help.svelte';
  import Seal from './components/Seal.svelte';
  import ProjectNav from './components/ProjectNav.svelte';
  import ThemeSwitch from './components/ThemeSwitch.svelte';

  loadIndex().then(ix => { if (ix && !app.index) app.index = ix; }).catch(() => {});

  // The build worker keeps a copy of the mod, checks and compiles it (the problems list, the preview and the
  // download read it) and saves it, so a change never waits for any of that (lib/sync.svelte.ts).
  startSync();

  const parts = $derived(route.path.split('/').filter(Boolean));
  const section = $derived(parts[0] ?? '');
  const errors = $derived((build.out?.problems ?? []).filter(p => p.level === 'error').length);
  const routeKey = $derived(section === 'learn' ? `learn/${parts[1] ?? ''}` : section);
  const NAV: [string, string, string][] = [
    ['', 'Home', 'What the kit does'],
    ['setup', 'Set up', 'Install the kit, connect the game'],
    ['learn', 'Learn', 'Short lessons'],
    ['write', 'Write', 'Your mod'],
    ['test', 'Test in game', 'Download, install, check'],
    ['help', 'Help', 'How to, words, questions'],
  ];
  // On a narrow screen the sidebar is a menu that opens over the page; a new page closes it.
  let menu = $state(false);
  $effect(() => { void route.path; menu = false; });
</script>

<a class="skip" href="#main" onclick={e => { e.preventDefault(); document.getElementById('main')?.focus(); }}>Skip to the page</a>
<div class="shell" class:menu>
  <aside class="sidebar" aria-label="Navigation">
    <div class="top">
      <a class="brand" href="#/" aria-label="Suzerain Story Kit, home">
        <Seal size={34} />
        <span class="name"><b>Suzerain Story Kit</b><small>Unofficial fan tool</small></span>
      </a>
      <button class="menubtn" aria-expanded={menu} aria-controls="sidebar-body" onclick={() => (menu = !menu)}>{menu ? 'Close' : 'Menu'}</button>
    </div>
    <div class="body" id="sidebar-body">
      <nav class="sections" class:compact={section === 'write'} aria-label="Sections">
        {#each NAV as [k, label, sub]}
          <a href="#/{k}" class:on={section === k} aria-current={section === k ? 'page' : undefined}>
            <span class="l">{label}</span>
            {#if k === 'setup' && !app.index}<span class="todo" title="Not finished">To do</span>{/if}
            {#if k === 'test' && errors}<span class="count" title="{errors} problem{errors === 1 ? '' : 's'} to fix">{errors}</span>{/if}
            <small>{sub}</small>
          </a>
        {/each}
      </nav>
      <a class="status" class:ok={!!app.index} href="#/setup">
        <i aria-hidden="true"></i>{app.index ? `Game connected · ${app.index.gameVersion}` : 'Game not connected'}
      </a>
      {#if section === 'write'}<div class="project"><ProjectNav /></div>{/if}
      <div class="themebox"><ThemeSwitch /></div>
    </div>
  </aside>

  <main class="content" class:wide={section === 'write'} id="main" tabindex="-1">
    {#if app.status}<div class="notice" role="status"><span>{app.status}</span><button class="ghost small" onclick={() => (app.status = '')}>Dismiss</button></div>{/if}
    {#key routeKey}
      {#if section === 'setup'}<Setup />
      {:else if section === 'learn' && parts[1]}<Lesson id={parts[1]} />
      {:else if section === 'learn'}<Learn />
      {:else if section === 'write'}<Write />
      {:else if section === 'test'}<Test />
      {:else if section === 'help'}<Help />
      {:else}<Home />{/if}
    {/key}
    {#if section !== 'write'}
      <footer>
        <p><b>Suzerain Story Kit</b> is an unofficial fan tool. Suzerain is made by Torpor Games; this tool is not made or endorsed by them and includes no game files. Everything runs in your browser.</p>
      </footer>
    {/if}
  </main>
</div>

<style>
  .skip { position: absolute; left: -999rem; top: .5rem; z-index: 100; background: var(--surface); padding: .5rem .8rem; border: 2px solid var(--focus); border-radius: var(--radius); }
  .skip:focus { left: .5rem; }
  .shell { display: grid; grid-template-columns: 16.5rem minmax(0, 1fr); min-height: 100vh; }
  .sidebar { position: sticky; top: 0; height: 100vh; overflow-y: auto; overscroll-behavior: contain; background: var(--bg); border-right: 1px solid var(--line); display: flex; flex-direction: column; }
  .top { display: flex; align-items: center; justify-content: space-between; gap: .5rem; padding: .9rem .9rem .6rem; }
  .brand { display: flex; align-items: center; gap: .6rem; text-decoration: none; color: var(--text); min-width: 0; }
  .brand:hover { color: var(--text); }
  .brand :global(svg) { flex: none; }
  .name { display: flex; flex-direction: column; min-width: 0; }
  .name b { font-size: 1rem; line-height: 1.15; font-weight: 750; letter-spacing: -.01em; }
  .name small { font-size: .75rem; color: var(--muted); }
  .menubtn { display: none; }
  .body { flex: 1; display: flex; flex-direction: column; gap: .6rem; padding: 0 .75rem 1rem; }
  .sections { display: flex; flex-direction: column; gap: .1rem; }
  .sections a { display: grid; grid-template-columns: 1fr auto; align-items: center; column-gap: .4rem; padding: .4rem .6rem; border-radius: var(--radius); color: var(--text); text-decoration: none; }
  .sections a:hover { background: var(--line-2); color: var(--text); }
  .sections a.on { background: var(--surface); box-shadow: inset 3px 0 0 var(--accent), 0 0 0 1px var(--line); }
  .sections .l { font-weight: 650; font-size: .97rem; }
  .sections a.on .l { color: var(--accent-2); }
  .sections small { grid-column: 1 / -1; font-size: .78rem; color: var(--muted); line-height: 1.3; }
  /* in Write, the list of the mod needs the room: one line per section */
  .compact a { padding: .3rem .6rem; }
  .compact small { display: none; }
  .todo { font-size: .72rem; font-weight: 700; color: var(--warn); background: var(--warn-soft); border: 1px solid var(--warn-line); border-radius: 99px; padding: 0 .45rem; }
  .count { font-size: .75rem; font-weight: 700; color: var(--on-fill); background: var(--bad); border-radius: 99px; padding: 0 .45rem; min-width: 1.4rem; text-align: center; }
  .status { display: flex; align-items: center; gap: .5rem; padding: .45rem .6rem; border-radius: var(--radius); font-size: .85rem; font-weight: 600; color: var(--warn); background: var(--warn-soft); border: 1px solid var(--warn-line); text-decoration: none; }
  .status i { width: .55rem; height: .55rem; border-radius: 50%; background: currentColor; flex: none; }
  .status.ok { color: var(--good); background: var(--good-soft); border-color: var(--good-line); }
  .status:hover { text-decoration: underline; }
  .project { border-top: 1px solid var(--line); padding-top: .6rem; }
  .themebox { margin-top: auto; padding-top: .8rem; }

  .content { min-width: 0; background: var(--surface); }
  .content:focus { outline: none; }
  .notice { display: flex; align-items: center; justify-content: space-between; gap: 1rem; margin: .8rem 1.2rem 0; padding: .6rem .8rem; font-size: .9rem; color: var(--warn); background: var(--warn-soft); border: 1px solid var(--warn-line); border-radius: var(--radius); }
  footer { max-width: 54rem; margin: 0 auto; padding: 1.5rem 2.5rem 2.5rem; color: var(--muted); font-size: .85rem; border-top: 1px solid var(--line-2); }
  footer p { margin: 0; }
  footer b { color: var(--text-2); }

  /* narrow screens: the sidebar becomes a bar at the top with a menu */
  @media (max-width: 900px) {
    .shell { grid-template-columns: 1fr; }
    .sidebar { position: sticky; top: 0; z-index: 50; height: auto; max-height: 100vh; border-right: none; border-bottom: 1px solid var(--line); }
    .top { padding: .55rem .8rem; }
    .menubtn { display: inline-flex; }
    .body { display: none; }
    .menu .body { display: flex; }
    .menu .sidebar { height: 100vh; }
    footer { padding: 1.2rem; }
  }
</style>
