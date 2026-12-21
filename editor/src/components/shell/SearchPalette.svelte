<script lang="ts">
  // The search over everything (Ctrl K): the mod's items, the pages, the wizards, "New …", the lessons and the help topics
  // (lib/search.ts). Arrow keys move, Enter opens, Escape closes.
  import { tick } from 'svelte';
  import { app } from '../../lib/state.svelte.ts';
  import { go, mayLeave } from '../../lib/router.svelte.ts';
  import { search, type Hit } from '../../lib/search.ts';
  import { addConversation, addItem } from '../../lib/write.svelte.ts';
  import { typeById } from '../../lib/types/index.ts';
  import { ui, closeWizard, openWizard } from '../../lib/workbench.svelte.ts';

  let query = $state('');
  let active = $state(0);
  let input = $state<HTMLInputElement>();
  let list = $state<HTMLUListElement>();
  const hits = $derived(ui.search ? search(app.mod, query) : []);
  $effect(() => { void query; active = 0; });
  /** What had the cursor when the search opened: it gets it back when the search closes without going anywhere. */
  let back: HTMLElement | null = null;
  $effect(() => { if (ui.search) { query = ''; back = document.activeElement as HTMLElement | null; tick().then(() => input?.focus()); } });

  function close() { ui.search = false; const b = back; back = null; tick().then(() => { if (b?.isConnected && b !== document.body) b.focus({ preventScroll: true }); }); }
  function open(h: Hit) {
    ui.search = false; back = null;
    if (h.href) { if (ui.wizard) { if (!mayLeave()) return; closeWizard(); } go(h.href.slice(1)); return; }
    if (h.run?.startsWith('wizard:')) { openWizard(h.run.slice(7)); return; }
    const what = h.run?.replace(/^new:/, '') ?? '';
    if (what === 'conversation') addConversation();
    else if (what === 'narration') addConversation(true);
    else { const ty = typeById(what); if (ty) addItem(ty); }
  }
  function key(e: KeyboardEvent) {
    if (e.key === 'Escape') { e.preventDefault(); close(); }
    else if (e.key === 'ArrowDown') { e.preventDefault(); active = Math.min(hits.length - 1, active + 1); show(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); active = Math.max(0, active - 1); show(); }
    else if (e.key === 'Enter' && hits[active]) { e.preventDefault(); open(hits[active]); }
  }
  function show() { tick().then(() => list?.querySelector<HTMLElement>('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' })); }
  const uid = $props.id();

  // Ctrl K (Cmd K on a Mac) opens it from anywhere.
  const mac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
  function global(e: KeyboardEvent) {
    if ((mac ? e.metaKey : e.ctrlKey) && !e.altKey && !e.shiftKey && (e.key.toLowerCase() === 'k' || e.code === 'KeyK')) {
      e.preventDefault();
      if (ui.search) close(); else ui.search = true;
    }
  }
</script>

<svelte:window onkeydown={global} />

{#if ui.search}
  <div class="shade" role="presentation" onmousedown={e => { if (e.target === e.currentTarget) close(); }}>
    <div class="pal" role="dialog" aria-modal="true" aria-label="Search">
      <div class="inrow">
        <svg class="i" viewBox="0 0 16 16" aria-hidden="true"><circle cx="7" cy="7" r="4.5" /><path d="M10.5 10.5 13.5 13.5" /></svg>
        <input bind:this={input} bind:value={query} onkeydown={key} placeholder="Find in your mod, pages, lessons and help…" spellcheck="false"
          role="combobox" aria-expanded="true" aria-controls="{uid}-list" aria-activedescendant={hits[active] ? `${uid}-${active}` : undefined} aria-autocomplete="list" />
        <kbd>Esc</kbd>
      </div>
      <ul class="hits" id="{uid}-list" role="listbox" bind:this={list} aria-label="Results">
        {#each hits as h, i}
          {#if i === 0 || hits[i - 1].group !== h.group}<li class="grp" role="presentation">{h.group}</li>{/if}
          <li id="{uid}-{i}" role="option" aria-selected={i === active} class:on={i === active}
            onmousemove={() => (active = i)} onclick={() => open(h)} onkeydown={() => {}}>
            <span class="t">{h.title}</span><span class="d">{h.detail}</span>
          </li>
        {:else}
          <li class="none" role="presentation">Nothing matches “{query.trim()}”.</li>
        {/each}
      </ul>
      <p class="foot"><span><kbd>↑</kbd> <kbd>↓</kbd> move</span><span><kbd>Enter</kbd> open</span><span>Searches the titles and every text of your mod</span></p>
    </div>
  </div>
{/if}

<style>
  .shade { position: fixed; inset: 0; z-index: 900; background: var(--shade); display: flex; justify-content: center; align-items: flex-start; padding: 12vh 1rem 1rem; }
  .pal { width: min(40rem, 100%); max-height: 70vh; display: flex; flex-direction: column; background: var(--surface); border: 1px solid var(--line); border-radius: 8px; box-shadow: var(--pop-shadow); overflow: hidden; }
  .inrow { display: flex; align-items: center; gap: .55rem; padding: 0 .8rem; border-bottom: 1px solid var(--line); }
  .inrow input { border: none; box-shadow: none; padding: .75rem 0; min-height: 0; font-size: 1.07rem; background: transparent; }
  .inrow input:focus { box-shadow: none; }
  .i { width: 16px; height: 16px; flex: none; fill: none; stroke: var(--muted); stroke-width: 1.5; stroke-linecap: round; }
  .hits { list-style: none; margin: 0; padding: .3rem 0; overflow: auto; overscroll-behavior: contain; }
  .grp { padding: .55rem .9rem .2rem; font-size: .88rem; font-weight: 500; color: var(--muted); }
  [role="option"] { display: flex; align-items: baseline; gap: .7rem; padding: .38rem .9rem; cursor: pointer; }
  [role="option"].on { background: var(--accent-soft); box-shadow: inset 2px 0 0 var(--accent); }
  .t { flex: none; max-width: 65%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .d { flex: 1; min-width: 0; color: var(--muted); font-size: .93rem; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .none { padding: .8rem .9rem; color: var(--muted); }
  .foot { display: flex; gap: 1.1rem; margin: 0; padding: .45rem .9rem; border-top: 1px solid var(--line); background: var(--bg); color: var(--muted); font-size: .88rem; }
  .foot span:last-child { margin-left: auto; }
  @media (max-width: 600px) { .shade { padding-top: 3.5rem; } .foot span:last-child { display: none; } }
</style>
