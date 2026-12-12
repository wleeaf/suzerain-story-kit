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
  const NAV: [string, string][] = [['setup', 'Set up'], ['learn', 'Learn'], ['write', 'Write'], ['test', 'Test in game'], ['help', 'Help']];
</script>

<header>
  <a class="brand" href="#/"><span class="seal">S</span><span><b>Suzerain Story Kit</b><small>unofficial fan tool</small></span></a>
  <nav>
    {#each NAV as [k, label]}
      <a href="#/{k}" class:on={section === k}>{label}{#if k === 'setup' && !app.index}<i class="dot" title="Not finished"></i>{/if}{#if k === 'test' && errors}<i class="count">{errors}</i>{/if}</a>
    {/each}
  </nav>
  <span class="status" class:ok={!!app.index}>{app.index ? `● Game connected` : '○ Game not connected'}</span>
</header>

{#if section === 'setup'}<Setup />
{:else if section === 'learn' && parts[1]}<Lesson id={parts[1]} />
{:else if section === 'learn'}<Learn />
{:else if section === 'write'}<Write />
{:else if section === 'test'}<Test />
{:else if section === 'help'}<Help />
{:else}<Home />{/if}

<style>
  header { position: sticky; top: 0; z-index: 30; height: 3.6rem; display: flex; align-items: center; gap: 1.5rem; padding: 0 1.2rem;
           background: #fbf8f2ee; backdrop-filter: blur(6px); border-bottom: 1px solid var(--line); }
  .brand { display: flex; align-items: center; gap: .6rem; text-decoration: none; color: var(--ink); }
  .brand b { display: block; font-family: var(--serif); font-size: 1.08rem; line-height: 1.1; }
  .brand small { display: block; font-size: .7rem; color: var(--muted); letter-spacing: .04em; }
  .seal { width: 2.1rem; height: 2.1rem; border-radius: 50%; background: var(--red); color: #fff4e8; display: grid; place-items: center;
          font-family: var(--serif); font-weight: 700; font-size: 1.15rem; box-shadow: inset 0 0 0 2px #ffffff40; }
  nav { display: flex; gap: .2rem; flex: 1; }
  nav a { position: relative; text-decoration: none; color: var(--ink-2); padding: .45rem .75rem; border-radius: 7px; font-weight: 500; font-size: .95rem; }
  nav a:hover { background: var(--hover); color: var(--ink); }
  nav a.on { color: var(--red); background: var(--red-soft); }
  .dot { display: inline-block; width: .45rem; height: .45rem; border-radius: 50%; background: var(--red); margin-left: .35rem; vertical-align: middle; }
  .count { font-style: normal; font-size: .7rem; background: var(--bad); color: #fff; border-radius: 99px; padding: 0 .4rem; margin-left: .35rem; }
  .status { font-size: .82rem; color: var(--muted); white-space: nowrap; }
  .status.ok { color: var(--good); }
  @media (max-width: 860px) { .status, .brand small { display: none; } header { gap: .6rem; } nav a { padding: .4rem .45rem; font-size: .88rem; } }
</style>
