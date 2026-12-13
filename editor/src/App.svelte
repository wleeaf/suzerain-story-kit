<script lang="ts">
  import { app, build, scheduleSave, loadIndex, loadPictures, dxFor, warNow } from './lib/state.svelte.ts';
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
  loadPictures().catch(() => {});

  // Save the mod as it changes, and compile it for the problems list, the preview and the download.
  let timer: ReturnType<typeof setTimeout> | undefined;
  // The game index is large: copy it once when it changes, not on every keystroke.
  const ixSnap = $derived(app.index ? $state.snapshot(app.index) as GameIndex : null);
  $effect(() => {
    const snap = $state.snapshot(app.mod) as Mod;
    const ix = ixSnap;
    const dialogue = dxFor(snap.pack);
    const war = warNow();
    scheduleSave();
    clearTimeout(timer);
    timer = setTimeout(() => { build.out = ix ? compile(snap, ix, dialogue, war) : null; }, 200);
  });

  const parts = $derived(route.path.split('/').filter(Boolean));
  const section = $derived(parts[0] ?? '');
  const errors = $derived((build.out?.problems ?? []).filter(p => p.level === 'error').length);
  const routeKey = $derived(section === 'learn' ? `learn/${parts[1] ?? ''}` : section);
  // Each section is a differently tinted copy of the form.
  const NAV: [string, string, string][] = [['setup', 'Set up', 'copy-yellow'], ['learn', 'Learn', 'copy-blue'], ['write', 'Write', 'copy-white'], ['test', 'Test in game', 'copy-pink'], ['help', 'Help', 'copy-green']];
  const copy = $derived(NAV.find(n => n[0] === section)?.[2] ?? 'copy-buff');
</script>

<!-- the ink filter that roughens the edges of rubber stamps -->
<svg class="defs" width="0" height="0" aria-hidden="true" focusable="false">
  <filter id="ink-rough" x="-5%" y="-10%" width="110%" height="120%">
    <feTurbulence type="fractalNoise" baseFrequency=".75" numOctaves="2" seed="7" result="n" />
    <feDisplacementMap in="SourceGraphic" in2="n" scale="2.4" />
  </filter>
</svg>

<div class="app {copy}">
<header class="mast">
  <a class="brand" href="#/" aria-label="Suzerain Story Kit, home">
    <Seal size={40} />
    <span class="name"><b>Suzerain Story Kit</b><small>unofficial fan tool</small></span>
  </a>
  <nav class="tabs" aria-label="Sections">
    {#each NAV as [k, label, tint], i}
      <a href="#/{k}" class="tab {tint}" class:on={section === k} aria-current={section === k ? 'page' : undefined}><span class="n" aria-hidden="true">{i + 1}</span>{label}{#if k === 'setup' && !app.index}<i class="dot" title="Not finished"></i>{/if}{#if k === 'test' && errors}<i class="count">{errors}</i>{/if}</a>
    {/each}
  </nav>
  <span class="status" class:ok={!!app.index}><small aria-hidden="true">Status</small><span class="mark">{app.index ? 'Game connected' : 'Game not connected'}</span></span>
</header>
<div class="edge" aria-hidden="true"></div>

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
    <Seal size={30} />
    <p><span class="imprint" aria-hidden="true">Printed by the Story Kit Printing Office · Not a government publication</span><b>Suzerain Story Kit</b> is an unofficial fan tool. Suzerain is made by Torpor Games; this tool is not made or endorsed by them and includes no game files.</p>
  </footer>
{/if}
</div>

<style>
  .defs { position: absolute; width: 0; height: 0; overflow: hidden; }
  .mast {
    position: sticky; top: 0; z-index: 30; height: var(--bar); display: flex; align-items: flex-end; gap: 1.6rem; padding: 0 1.4rem;
    background: var(--lino), var(--desk-3); box-shadow: 0 1px 0 #ffffff10 inset;
  }
  .brand { align-self: center; display: flex; align-items: center; gap: .7rem; text-decoration: none; color: var(--desk-text); flex: none; padding: .2rem .3rem .2rem 0; }
  .brand:hover { color: #fff; text-decoration: none; }
  .brand :global(svg) { transition: transform .6s var(--ease); filter: drop-shadow(0 2px 2px #0005); }
  .brand:hover :global(svg) { transform: rotate(-24deg); }
  .name b { display: block; font: 800 1.32rem/1 var(--display); text-transform: uppercase; letter-spacing: .03em; }
  .name small { display: block; font: 600 .7rem/1 var(--caps); color: #f8efaf; letter-spacing: .2em; text-transform: uppercase; margin-top: .3rem; }

  /* file divider tabs, each in its copy's colour */
  .tabs { display: flex; align-items: flex-end; gap: .25rem; flex: 1; min-width: 0; height: 100%; padding-top: .5rem; }
  .tab {
    position: relative; display: inline-flex; align-items: center; gap: .5rem; height: 2.55rem; padding: 0 1.05rem 0 .75rem; margin-bottom: -1px;
    background-color: var(--paper); background-image: var(--grain), linear-gradient(#0000 55%, #0000001f);
    color: var(--form-2); text-decoration: none; white-space: nowrap; font: 700 1.04rem/1 var(--caps); letter-spacing: .04em; text-transform: uppercase;
    border-radius: 7px 9px 0 0; clip-path: inset(-4px -4px 0 -4px); transform: translateY(.45rem);
    box-shadow: 0 -1px 0 #ffffff80 inset, 0 0 0 1px #00000026, 0 -3px 8px -3px #0006;
    transition: transform .22s var(--ease), background-image .2s, filter .2s;
    filter: saturate(.85) brightness(.93);
  }
  .tab:hover { transform: translateY(.15rem); filter: none; color: var(--form-2); text-decoration: none; }
  .tab.on { transform: none; height: 2.75rem; filter: none; background-image: var(--grain); z-index: 2; box-shadow: 0 -1px 0 #ffffffa0 inset, 0 0 0 1px #00000026, 0 -4px 10px -4px #0007; }
  .n {
    display: grid; place-items: center; width: 1.35rem; height: 1.35rem; border-radius: 50%; border: 1.5px solid currentColor;
    font: 700 .78rem/1 var(--caps); letter-spacing: 0;
  }
  .tab.on .n { background: var(--form); color: var(--paper); border-color: var(--form); }
  .dot { display: inline-block; width: .5rem; height: .5rem; border-radius: 50%; background: var(--red); box-shadow: 0 0 0 0 #bf2a2488; animation: ping 2.2s infinite; }
  @keyframes ping { 0% { box-shadow: 0 0 0 0 #bf2a2488; } 70%, 100% { box-shadow: 0 0 0 6px #bf2a2400; } }
  .count { font: 700 .74rem/1 var(--type); background: var(--red); color: #fff; padding: .16rem .34rem; border-radius: 1px; }

  /* status, on a small docket tag */
  .status {
    align-self: center; display: inline-flex; align-items: center; gap: .55rem; padding: .3rem .7rem .3rem .55rem; flex: none;
    background: #f3ead0 var(--grain); box-shadow: 0 2px 4px #0004; border-radius: 2px; transform: rotate(1deg);
  }
  .status small { font: 600 .6rem/1 var(--caps); letter-spacing: .18em; text-transform: uppercase; color: var(--form); writing-mode: vertical-rl; transform: rotate(180deg); border-left: 1px solid var(--rule); padding-left: .25rem; }
  .mark {
    font: 800 .82rem/1 var(--caps); letter-spacing: .12em; text-transform: uppercase; color: var(--red); border: 2px solid currentColor; padding: .26rem .45rem .2rem; border-radius: 3px;
    transform: rotate(-3deg); mix-blend-mode: multiply; -webkit-mask: var(--ink-mask) 0 0 / 120px 120px; mask: var(--ink-mask) 0 0 / 120px 120px; filter: url(#ink-rough);
  }
  .ok .mark { color: var(--violet); }

  /* the top edge of the copy that is open */
  .edge { position: sticky; top: var(--bar); z-index: 29; height: 6px; background: var(--paper) var(--grain); box-shadow: 0 1px 0 #0000001f, 0 6px 10px -6px #0006; }

  .main { min-height: calc(100vh - var(--bar) - 6rem); }
  .main.full { min-height: calc(100vh - var(--bar) - 6px); }

  footer { display: flex; align-items: center; justify-content: center; gap: .9rem; padding: .6rem 1.5rem 2.4rem; color: var(--desk-muted); font-size: .84rem; text-align: left; }
  footer p { margin: 0; max-width: 46rem; line-height: 1.5; }
  footer b { color: var(--desk-text); font-weight: 650; }
  .imprint { display: block; font: 600 .68rem/1.4 var(--caps); letter-spacing: .18em; text-transform: uppercase; color: #f8efafcc; }

  @media (max-width: 1060px) { .status { display: none; } .mast { gap: 1rem; } }
  @media (max-width: 860px) {
    .mast { height: auto; flex-wrap: wrap; align-items: flex-end; gap: .1rem .8rem; padding: .55rem .6rem 0; position: relative; }
    .brand { padding-bottom: .3rem; }
    .tabs { flex-basis: 100%; height: auto; overflow-x: auto; scrollbar-width: none; padding-top: .3rem; }
    .tab { height: 2.3rem; padding: 0 .7rem 0 .5rem; font-size: .95rem; gap: .35rem; }
    .tab.on { height: 2.45rem; }
    .edge { position: relative; top: 0; }
  }
  @media (max-width: 520px) { .n { display: none; } .tab { padding: 0 .6rem; } }
</style>
