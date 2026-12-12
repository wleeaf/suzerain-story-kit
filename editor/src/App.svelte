<script lang="ts">
  import { app, build, scheduleSave, loadIndex } from './lib/state.svelte.ts';
  import { route } from './lib/router.svelte.ts';
  import { compile } from './lib/compile.ts';
  import type { Mod } from './lib/model.ts';
  import type { GameIndex } from './lib/gameindex.ts';
  import Home from './pages/Home.svelte';
  import Setup from './pages/Setup.svelte';
  import Learn from './pages/Learn.svelte';
  import Lesson from './pages/Lesson.svelte';
  import Write from './pages/Write.svelte';
  import Test from './pages/Test.svelte';
  import Help from './pages/Help.svelte';
  import Seal from './components/Seal.svelte';

  loadIndex().then(ix => { if (ix && !app.index) app.index = ix; }).catch(() => {});

  // Save the mod as it changes, and compile it for the problems list, the preview and the download.
  let timer: ReturnType<typeof setTimeout> | undefined;
  $effect(() => {
    const snap = $state.snapshot(app.mod) as Mod;
    const ix = app.index;
    scheduleSave();
    clearTimeout(timer);
    timer = setTimeout(() => { build.out = ix ? compile(snap, $state.snapshot(ix) as GameIndex) : null; }, 200);
  });

  const parts = $derived(route.path.split('/').filter(Boolean));
  const section = $derived(parts[0] ?? '');
  const errors = $derived((build.out?.problems ?? []).filter(p => p.level === 'error').length);
  const routeKey = $derived(section === 'learn' ? `learn/${parts[1] ?? ''}` : section);
  const NAV: [string, string][] = [['setup', 'Set up'], ['learn', 'Learn'], ['write', 'Write'], ['test', 'Test in game'], ['help', 'Help']];
</script>

<header class="bar">
  <a class="brand" href="#/" aria-label="Suzerain Story Kit, home">
    <Seal />
    <span class="name"><b>Suzerain Story Kit</b><small>unofficial fan tool</small></span>
  </a>
  <nav aria-label="Sections">
    {#each NAV as [k, label]}
      <a href="#/{k}" class:on={section === k} aria-current={section === k ? 'page' : undefined}>{label}{#if k === 'setup' && !app.index}<i class="dot" title="Not finished"></i>{/if}{#if k === 'test' && errors}<i class="count">{errors}</i>{/if}</a>
    {/each}
  </nav>
  <span class="status" class:ok={!!app.index}><i class="lamp" aria-hidden="true"></i>{app.index ? 'Game connected' : 'Game not connected'}</span>
</header>

<div class="main" class:full={section === 'write'}>
  {#key routeKey}
    <div class="route">
      {#if section === 'setup'}<Setup />
      {:else if section === 'learn' && parts[1]}<Lesson id={parts[1]} />
      {:else if section === 'learn'}<Learn />
      {:else if section === 'write'}<Write />
      {:else if section === 'test'}<Test />
      {:else if section === 'help'}<Help />
      {:else}<Home />{/if}
    </div>
  {/key}
</div>

{#if section !== 'write'}
  <footer>
    <Seal size={22} />
    <p><b>Suzerain Story Kit</b> is an unofficial fan tool. Suzerain is made by Torpor Games; this tool is not made or endorsed by them and includes no game files.</p>
  </footer>
{/if}

<style>
  .bar {
    position: sticky; top: 0; z-index: 30; height: var(--bar); display: flex; align-items: center; gap: 1.6rem; padding: 0 1.4rem;
    background: linear-gradient(180deg, #1b2029f2, #12161cf0); backdrop-filter: blur(10px) saturate(1.2); -webkit-backdrop-filter: blur(10px);
    border-bottom: 1px solid #c9a45c3a; box-shadow: 0 1px 0 #00000080, 0 12px 30px -18px #000;
  }
  .bar::after { content: ""; position: absolute; left: 0; right: 0; bottom: -1px; height: 1px; background: linear-gradient(90deg, transparent, #e6c78466 30%, #e6c78466 70%, transparent); pointer-events: none; }
  .brand { display: flex; align-items: center; gap: .7rem; text-decoration: none; color: var(--desk-text); flex: none; border-radius: 10px; }
  .brand:hover { color: #fff; text-decoration: none; }
  .brand :global(svg) { transition: transform .5s var(--ease); }
  .brand:hover :global(svg) { transform: rotate(-12deg); }
  .name b { display: block; font-family: var(--display); font-weight: 600; font-size: 1.12rem; line-height: 1.1; letter-spacing: -.005em; }
  .name small { display: block; font-family: var(--mono); font-size: .62rem; color: var(--brass); letter-spacing: .16em; text-transform: uppercase; margin-top: .15rem; }
  nav { display: flex; gap: .15rem; flex: 1; min-width: 0; }
  nav a {
    position: relative; text-decoration: none; color: #cfc6b4; padding: .5rem .8rem; border-radius: 8px; font-weight: 520; font-size: .94rem;
    white-space: nowrap; transition: color .15s, background-color .15s;
  }
  nav a::after {
    content: ""; position: absolute; left: .8rem; right: .8rem; bottom: -.12rem; height: 2px; border-radius: 2px;
    background: linear-gradient(90deg, var(--brass-deep), var(--brass-2), var(--brass-deep)); transform: scaleX(0); transition: transform .28s var(--ease);
  }
  nav a:hover { color: #fff; background: #ffffff0d; text-decoration: none; }
  nav a.on { color: var(--brass-2); }
  nav a.on::after { transform: scaleX(1); }
  .dot { display: inline-block; width: .45rem; height: .45rem; border-radius: 50%; background: #e0574a; margin-left: .4rem; vertical-align: .15em; box-shadow: 0 0 0 0 #e0574a88; animation: ping 2.2s infinite; }
  @keyframes ping { 0% { box-shadow: 0 0 0 0 #e0574a88; } 70%, 100% { box-shadow: 0 0 0 7px #e0574a00; } }
  .count { font-style: normal; font-family: var(--mono); font-size: .68rem; font-weight: 600; background: #c13a2c; color: #fff; border-radius: 99px; padding: .02rem .42rem; margin-left: .4rem; vertical-align: .1em; }
  .status {
    display: inline-flex; align-items: center; gap: .5rem; font-size: .8rem; color: var(--desk-muted); white-space: nowrap;
    border: 1px solid var(--desk-line); background: #ffffff08; border-radius: 99px; padding: .3rem .8rem .3rem .65rem;
  }
  .status.ok { color: #b9dcc1; border-color: #3a5a45; }
  .lamp { width: .55rem; height: .55rem; border-radius: 50%; background: #5d5850; box-shadow: inset 0 1px 1px #0006; }
  .ok .lamp { background: #6fd394; box-shadow: 0 0 8px 1px #6fd39499, inset 0 -1px 1px #0003; }

  .main { min-height: calc(100vh - var(--bar) - 5rem); }
  .main.full { min-height: calc(100vh - var(--bar)); }

  footer { display: flex; align-items: center; justify-content: center; gap: .8rem; padding: 1.4rem 1.5rem 2.2rem; color: var(--desk-muted); font-size: .8rem; text-align: left; }
  footer p { margin: 0; max-width: 46rem; }
  footer b { color: var(--desk-text); font-weight: 600; }

  @media (max-width: 1000px) { .status { display: none; } }
  @media (max-width: 760px) {
    .bar { height: auto; flex-wrap: wrap; gap: .2rem .8rem; padding: .55rem .8rem .3rem; }
    nav { flex-basis: 100%; overflow-x: auto; scrollbar-width: none; margin: 0 -.4rem; }
    nav a { padding: .45rem .6rem; font-size: .88rem; }
  }
</style>
