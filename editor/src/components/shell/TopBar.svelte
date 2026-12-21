<script lang="ts">
  // The top bar: the kit and the mod (its menu: overview, new, open, download), the search (Ctrl K), the theme, undo and
  // redo, Download and Test in game. On a narrow screen a menu button opens the sidebar as a drawer, and the search,
  // undo and redo stay; the rest moves into the drawer.
  import { app, build } from '../../lib/state.svelte.ts';
  import { undo, redo, undoState, undoKeys, redoKeys } from '../../lib/history.svelte.ts';
  import { ui, downloadMod, downloading, startNewMod, searchKeys } from '../../lib/workbench.svelte.ts';
  import ThemeSwitch from '../ThemeSwitch.svelte';
  import OpenMod from '../OpenMod.svelte';

  let menuEl = $state<HTMLDivElement>();
  function outside(e: MouseEvent) { if (ui.modMenu && menuEl && !menuEl.contains(e.target as Node)) ui.modMenu = false; }
  function esc(e: KeyboardEvent) { if (e.key === 'Escape' && ui.modMenu && !e.defaultPrevented) { e.preventDefault(); ui.modMenu = false; } }
</script>

<svelte:window onmousedown={outside} onkeydown={esc} />

<header class="topbar">
  <button class="ib drawerbtn" aria-label={ui.drawer ? 'Close the menu' : 'Open the menu'} aria-expanded={ui.drawer} aria-controls="sidebar" onclick={() => (ui.drawer = !ui.drawer)}>
    <svg class="i" viewBox="0 0 16 16" aria-hidden="true">{#if ui.drawer}<path d="M4 4l8 8M12 4l-8 8" />{:else}<path d="M2.5 4.5h11M2.5 8h11M2.5 11.5h11" />{/if}</svg>
  </button>
  <a class="app" href="#/">Story Kit</a>
  <div class="modwrap" bind:this={menuEl}>
    <button class="mod" aria-haspopup="true" aria-expanded={ui.modMenu} onclick={() => (ui.modMenu = !ui.modMenu)} title="Your mod: overview, new, open, download">
      <span class="sl" aria-hidden="true">/</span><b>{app.mod.name || 'My mod'}</b>
      <svg class="i" viewBox="0 0 16 16" aria-hidden="true"><path d="M5 6.5 8 9.5l3-3" /></svg>
    </button>
    {#if ui.modMenu}
      <div class="menu" role="menu" aria-label="Your mod">
        <a role="menuitem" href="#/write" onclick={() => (ui.modMenu = false)}><b>Overview and settings</b><span>Name, story, problems</span></a>
        <a role="menuitem" href="#/contents" onclick={() => (ui.modMenu = false)}><b>Contents</b><span>Everything in it, to filter, open and add to</span></a>
        <button role="menuitem" onclick={() => { ui.modMenu = false; downloadMod(); }} disabled={!build.out || downloading.busy}>
          <b>Download {app.mod.id}-{app.mod.version}.zip</b><span>Your mod, ready for the game; also your backup</span></button>
        <button role="menuitem" onclick={() => { ui.modMenu = false; startNewMod(); }}><b>Start a new mod</b><span>Replaces this one (download it first)</span></button>
        <div class="open"><span>Open a mod you made before</span><OpenMod line={false} /></div>
      </div>
    {/if}
  </div>

  <button class="find" onclick={() => (ui.search = true)} aria-label="Search ({searchKeys})" aria-keyshortcuts="Control+K">
    <svg class="i" viewBox="0 0 16 16" aria-hidden="true"><circle cx="7" cy="7" r="4.5" /><path d="M10.5 10.5 13.5 13.5" /></svg>
    <span class="ph">Find in your mod</span><kbd>{searchKeys}</kbd>
  </button>

  <div class="r">
    <div class="theme"><ThemeSwitch compact /></div>
    <button class="ib" onclick={undo} disabled={!undoState.canUndo} title="Undo ({undoKeys})" aria-label="Undo" aria-keyshortcuts={undoKeys === '⌘Z' ? 'Meta+Z' : 'Control+Z'}>
      <svg class="i" viewBox="0 0 16 16" aria-hidden="true"><path d="M5.5 3.5 2.5 6.5l3 3M3 6.5h6.5a4 4 0 0 1 0 8H7" /></svg></button>
    <button class="ib" onclick={redo} disabled={!undoState.canRedo} title="Redo ({redoKeys})" aria-label="Redo" aria-keyshortcuts={redoKeys === 'Ctrl+Y' ? 'Control+Y' : 'Meta+Shift+Z'}>
      <svg class="i" viewBox="0 0 16 16" aria-hidden="true"><path d="M10.5 3.5l3 3-3 3M13 6.5H6.5a4 4 0 0 0 0 8H9" /></svg></button>
    <button class="tb ghost dl" onclick={downloadMod} disabled={!build.out || downloading.busy} title={build.out ? `Download ${app.mod.id}-${app.mod.version}.zip` : 'Preparing your mod…'}>{downloading.busy ? 'Preparing…' : 'Download'}</button>
    <a class="tb primary test" href="#/test">
      <svg class="i" viewBox="0 0 16 16" aria-hidden="true"><path d="M5 3.5v9l7-4.5z" /></svg>Test in game</a>
  </div>
</header>

<style>
  .topbar { grid-area: top; position: sticky; top: 0; z-index: 70; height: var(--topbar); display: flex; align-items: center; gap: 12px; padding: 0 10px 0 14px; background: var(--bg); border-bottom: 1px solid var(--line); }
  .i { width: 16px; height: 16px; flex: none; fill: none; stroke: currentColor; stroke-width: 1.5; stroke-linecap: round; stroke-linejoin: round; }
  .app { font-weight: 600; color: var(--text); text-decoration: none; white-space: nowrap; }
  .app:hover { color: var(--text); }
  .modwrap { position: relative; min-width: 0; }
  .mod { all: unset; box-sizing: border-box; display: flex; align-items: center; gap: 5px; max-width: 16rem; padding: 3px 6px; margin-left: -8px; border-radius: 5px; color: var(--muted); cursor: pointer; }
  .mod:hover, .mod[aria-expanded="true"] { background: var(--hover); }
  .mod:focus-visible { outline: 2px solid var(--focus); }
  .mod b { color: var(--text); font-weight: 500; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .menu { position: absolute; left: -8px; top: calc(100% + 6px); z-index: 80; width: 21rem; padding: 4px; background: var(--surface); border: 1px solid var(--line); border-radius: 7px; box-shadow: var(--pop-shadow); }
  .menu > a, .menu > button { all: unset; box-sizing: border-box; display: flex; flex-direction: column; width: 100%; padding: 6px 10px; border-radius: 5px; cursor: pointer; color: var(--text); text-decoration: none; }
  .menu > a:hover, .menu > button:hover:not(:disabled) { background: var(--hover); color: var(--text); }
  .menu > a:focus-visible, .menu > button:focus-visible { outline: 2px solid var(--focus); outline-offset: -2px; }
  .menu > button:disabled { opacity: .5; cursor: default; }
  .menu b { font-weight: 500; }
  .menu span { color: var(--muted); font-size: .93rem; }
  .open { border-top: 1px solid var(--line); margin-top: 4px; padding: 8px 10px 4px; }
  .open > span { display: block; color: var(--muted); font-size: .93rem; margin-bottom: 6px; }
  .open :global(.row) { gap: 6px; }
  .open :global(.btn) { font-size: .93rem; min-height: 1.9rem; padding: .15rem .6rem; }

  .find { margin-left: 18px; width: 340px; min-width: 0; height: 28px; min-height: 0; padding: 0 8px; justify-content: flex-start; gap: 8px; border: 1px solid var(--line); border-radius: 6px; background: var(--surface); color: var(--placeholder); font-weight: 400; }
  .find:hover:not(:disabled) { border-color: var(--field-line); background: var(--surface); color: var(--muted); }
  .find .ph { flex: 1; text-align: left; overflow: hidden; text-overflow: ellipsis; }
  .find kbd { border: none; padding: 0; background: none; font-size: .85rem; color: var(--muted); }
  .r { margin-left: auto; display: flex; align-items: center; gap: 4px; }
  .theme { margin-right: 8px; }
  .ib { width: 28px; height: 28px; min-height: 0; padding: 0; display: grid; place-items: center; border: none; border-radius: 6px; background: transparent; color: var(--muted); }
  .ib:hover:not(:disabled) { background: var(--hover); color: var(--text); }
  .ib:disabled { opacity: .35; }
  .tb { height: 28px; min-height: 0; padding: 0 12px; border-radius: 6px; font-weight: 500; }
  .tb.ghost { color: var(--text-2); }
  a.tb.primary { display: inline-flex; align-items: center; gap: 6px; text-decoration: none; }
  .drawerbtn { display: none; margin-left: -6px; }

  @media (max-width: 1100px) { .find { width: 220px; margin-left: 8px; } .theme { display: none; } }
  @media (max-width: 900px) {
    .drawerbtn { display: grid; }
    .find { width: auto; flex: 1; }
    .find kbd { display: none; }
    button.tb.dl, a.tb.test { display: none; }
    .topbar { gap: 8px; padding: 0 8px 0 10px; }
  }
  @media (max-width: 600px) {
    .modwrap { display: none; }
    .find { margin-left: 4px; }
    .find .ph { font-size: .93rem; }
  }
</style>
