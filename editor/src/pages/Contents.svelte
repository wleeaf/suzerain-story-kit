<script lang="ts">
  // Contents: every conversation and item of the mod in one dense table (name, kind, when or where, problems), with a
  // filter (words and a kind), sorting by any column, the keyboard (/ to filter, ↑ ↓ to move, Enter to open, Delete to
  // delete) and "New" for every kind. The filter is kept in the address (#/contents?kind=news&q=bridge), so the
  // sidebar's kinds open it filtered. A mod like the Zille War has about 1,600 items: the rows are built once per
  // change of the mod, the filter only picks and sorts them, and the table draws the first few hundred.
  import { untrack, tick } from 'svelte';
  import { app, build } from '../lib/state.svelte.ts';
  import { route } from '../lib/router.svelte.ts';
  import { FAMILIES, typeById, type ContentType } from '../lib/types/index.ts';
  import { addItem, addConversation, removeItem, removeConversation } from '../lib/write.svelte.ts';
  import { hasNarration } from '../lib/kinds.ts';
  import { openWizard } from '../lib/workbench.svelte.ts';
  import { WIZARDS } from '../lib/wizards/index.ts';
  import { CONVERSATIONS, contentRows, contentsHref, filterRows, kindLabel, kindsOf, type Row, type SortKey } from '../lib/contents.ts';

  const params = () => new URLSearchParams(route.path.split('?')[1] ?? '');
  const sortOf = (p: URLSearchParams) => { const s = p.get('sort') ?? ''; const k = s.replace(/-$/, '') as SortKey; return { sort: (['order', 'name', 'kind', 'where', 'problems'].includes(k) ? k : 'order') as SortKey, desc: s.endsWith('-') }; };
  const p0 = params();
  let kind = $state(p0.get('kind') ?? '');
  let text = $state(p0.get('q') ?? '');
  let only = $state(p0.get('problems') === '1');
  let sort = $state<SortKey>(sortOf(p0).sort);
  let desc = $state(sortOf(p0).desc);
  // the address changed from outside (a kind in the sidebar): the filter follows it
  $effect(() => {
    const p = params();
    untrack(() => {
      const k = p.get('kind') ?? '', t = p.get('q') ?? '', o = p.get('problems') === '1', s = sortOf(p);
      if (k !== kind) kind = k;
      if (t !== text) text = t;
      if (o !== only) only = o;
      if (s.sort !== sort) sort = s.sort;
      if (s.desc !== desc) desc = s.desc;
    });
  });
  // and the address follows the filter, without a new history entry for each letter typed
  $effect(() => {
    const path = contentsHref(kind, text, sort, desc, only);
    untrack(() => { if (route.path !== path) { history.replaceState(history.state, '', '#' + path); route.path = path; } });
  });

  const rows = $derived(contentRows(app.mod, app.index, build.out?.problems ?? []));
  const kinds = $derived(kindsOf(rows));
  const shown = $derived(filterRows(rows, kind, text, only, sort, desc));
  const STEP = 300;
  let limit = $state(STEP);
  $effect(() => { void kind; void text; void only; untrack(() => (limit = STEP)); });
  const drawn = $derived(shown.slice(0, limit));
  const total = $derived(rows.length);
  // a kind the mod no longer has (its last item deleted) stays in the select until it is changed
  const kindMissing = $derived(!!kind && !kinds.some(k => k.kind === kind));

  function sortBy(k: SortKey) {
    if (sort === k) { if (desc || k === 'order') { sort = 'order'; desc = false; } else desc = true; }
    else { sort = k; desc = false; }
  }
  const aria = (k: SortKey) => (sort === k ? (desc ? 'descending' : 'ascending') : 'none');

  // --- the keyboard ---
  let box = $state<HTMLInputElement>();
  let list = $state<HTMLDivElement>();
  function rowsEls() { return [...(list?.querySelectorAll<HTMLAnchorElement>('a.r') ?? [])]; }
  function focusRow(i: number) { const els = rowsEls(); els[Math.max(0, Math.min(els.length - 1, i))]?.focus(); }
  function filterKey(e: KeyboardEvent) {
    if (e.key === 'ArrowDown') { e.preventDefault(); focusRow(0); }
    else if (e.key === 'Enter' && shown.length) { e.preventDefault(); location.hash = shown[0].href; }
    else if (e.key === 'Escape' && text) { e.preventDefault(); text = ''; }
  }
  function rowKey(e: KeyboardEvent, i: number, r: Row) {
    if (e.key === 'ArrowDown') { e.preventDefault(); focusRow(i + 1); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); if (i === 0) box?.focus(); else focusRow(i - 1); }
    else if (e.key === 'Home') { e.preventDefault(); focusRow(0); }
    else if (e.key === 'End') { e.preventDefault(); focusRow(drawn.length - 1); }
    else if (e.key === 'Delete') { e.preventDefault(); remove(r).then(() => focusRow(i)); }
  }
  function pageKey(e: KeyboardEvent) {
    if (e.key === 'Escape' && menu) { menu = false; menuBox?.querySelector<HTMLButtonElement>('[aria-haspopup]')?.focus(); return; }
    if (e.key !== '/' || e.ctrlKey || e.metaKey || e.altKey) return;
    const t = e.target as HTMLElement;
    if (t?.closest('input, textarea, select, [contenteditable], [role=dialog]')) return;
    e.preventDefault(); box?.focus(); box?.select();
  }
  async function remove(r: Row) {
    if (r.ref.startsWith('c:')) removeConversation(Number(r.ref.slice(2)));
    else removeItem(r.ref.slice(2));
    await tick();
  }

  // --- New ---
  let menu = $state(false);
  let menuBox = $state<HTMLDivElement>();
  function closeMenu(e: MouseEvent) { if (menu && menuBox && !menuBox.contains(e.target as Node)) menu = false; }
  // the menu closes with Escape and when the address changes (a kind picked in the sidebar)
  $effect(() => { void route.path; untrack(() => (menu = false)); });
  /** The families in three columns of about the same height, after the column of conversations and wizards. */
  const MENU_COLS = [['story', 'map'], ['government', 'press', 'war'], ['gameedits', 'advanced']]
    .map(c => c.map(id => FAMILIES.find(f => f.id === id)!).filter(Boolean));
  MENU_COLS[2].push(...FAMILIES.filter(f => !MENU_COLS.flat().includes(f)));
  const newOf = (ty: ContentType) => { menu = false; addItem(ty); };
  const kindType = $derived(kind && kind !== CONVERSATIONS ? typeById(kind) : undefined);
  const narration = $derived(hasNarration(app.mod.pack));
</script>

<svelte:window onkeydown={pageKey} onclick={closeMenu} />

<div class="contents">
  <header class="head">
    <h1>Contents <span class="count">{total}</span></h1>
    <div class="news" bind:this={menuBox}>
      {#if kind === CONVERSATIONS}<button class="small" onclick={() => addConversation()}>+ New conversation</button>
      {:else if kindType}<button class="small" onclick={() => newOf(kindType)}>+ New {kindType.label}</button>{/if}
      <button class="small primary" aria-haspopup="menu" aria-expanded={menu} onclick={() => (menu = !menu)}>New…</button>
      {#if menu}
        <div class="menu" role="menu" aria-label="New">
          <div class="mcol wiz">
            <p class="mh">Conversations</p>
            <button role="menuitem" onclick={() => { menu = false; addConversation(); }}>Conversation</button>
            {#if narration}<button role="menuitem" onclick={() => { menu = false; addConversation(true); }}>Narration event</button>{/if}
            <p class="mh">Step by step</p>
            {#each WIZARDS as w (w.id)}<button role="menuitem" disabled={!!w.missing?.(app.index, app.mod.pack)} title={w.missing?.(app.index, app.mod.pack) ?? w.how} onclick={() => { menu = false; openWizard(w.id); }}>{w.what}</button>{/each}
            <a role="menuitem" href="#/write/war" onclick={() => (menu = false)}>A war with its map</a>
            <a role="menuitem" href="#/write/narrativewar" onclick={() => (menu = false)}>A war told in decisions</a>
          </div>
          {#each MENU_COLS as col}
            <div class="mcol">
              {#each col as f (f.id)}
                <p class="mh">{f.name}</p>
                {#each f.types as t (t)}{@const ty = typeById(t)}{#if ty}<button role="menuitem" onclick={() => newOf(ty)}>{ty.label[0].toUpperCase() + ty.label.slice(1)}</button>{/if}{/each}
              {/each}
            </div>
          {/each}
        </div>
      {/if}
    </div>
  </header>

  {#if total === 0}
    <div class="empty">
      <p><b>Nothing in your mod yet.</b> The quickest way to begin is the <a href="#/">start screen</a>: each task there asks a few plain questions, then makes it for you.</p>
      <ul>
        {#each WIZARDS.filter(w => w.group === 'start') as w (w.id)}<li><button class="link" onclick={() => openWizard(w.id)}>{w.what}</button></li>{/each}
      </ul>
      <p>Or click <b>New…</b> above for any kind of content, or follow <a href="#/learn/first">the first lesson</a>.</p>
    </div>
  {:else}
    <div class="bar">
      <label class="filter"><span class="vh">Filter</span>
        <input bind:this={box} type="search" bind:value={text} onkeydown={filterKey} placeholder="Filter by name, kind or turn  ( / )" autocomplete="off" /></label>
      <label class="kindsel"><span class="vh">Kind</span>
        <select bind:value={kind}>
          <option value="">Every kind ({total})</option>
          {#each kinds as k (k.kind)}<option value={k.kind}>{k.label} ({k.count})</option>{/each}
          {#if kindMissing}<option value={kind}>{kindLabel(kind, true)} (0)</option>{/if}
        </select></label>
      <label class="chk"><input type="checkbox" bind:checked={only} /> With problems</label>
      <span class="tally" role="status">{shown.length === total ? `${total} things` : `${shown.length} of ${total}`}</span>
    </div>

    <div class="tbl" role="table" aria-label="Contents" aria-rowcount={shown.length + 1}>
      <div class="th" role="row">
        <span class="c-n" role="columnheader">#</span>
        <button class="c-t" role="columnheader" aria-sort={aria('name')} onclick={() => sortBy('name')}>Name<i class="ar" class:on={sort === 'name'} class:up={desc}></i></button>
        <button class="c-k" role="columnheader" aria-sort={aria('kind')} onclick={() => sortBy('kind')}>Kind<i class="ar" class:on={sort === 'kind'} class:up={desc}></i></button>
        <button class="c-w" role="columnheader" aria-sort={aria('where')} onclick={() => sortBy('where')}>When or what<i class="ar" class:on={sort === 'where'} class:up={desc}></i></button>
        <button class="c-p" role="columnheader" aria-sort={aria('problems')} onclick={() => sortBy('problems')}>Problems<i class="ar" class:on={sort === 'problems'} class:up={desc}></i></button>
      </div>
      <div class="body" bind:this={list}>
        {#each drawn as r, i (r.ref)}
          <div class="tr" role="row">
            <a class="r" href={r.href} onkeydown={e => rowKey(e, i, r)}>
              <span class="c-n" role="cell">{r.order + 1}</span>
              <span class="c-t" role="cell">{r.title}</span>
              <span class="c-k" role="cell">{r.kindLabel}</span>
              <span class="c-w" role="cell">{r.where}</span>
              <span class="c-p" role="cell">{#if r.errors}<b class="bad">{r.errors} to fix</b>{/if}{#if r.warnings}<span class="note">{r.warnings} note{r.warnings === 1 ? '' : 's'}</span>{/if}</span>
            </a>
            <button class="x" tabindex="-1" title="Delete" aria-label="Delete {r.title}" onclick={() => remove(r)}>×</button>
          </div>
        {:else}
          <p class="none">Nothing matches. <button class="link" onclick={() => { text = ''; kind = ''; only = false; }}>Show everything</button></p>
        {/each}
      </div>
    </div>
    {#if shown.length > limit}<p class="more"><button class="small" onclick={() => (limit = shown.length)}>Show all {shown.length}</button> <span>The first {limit} are shown.</span></p>{/if}
    <p class="keys"><kbd>/</kbd> filter · <kbd>↑</kbd> <kbd>↓</kbd> move · <kbd>Enter</kbd> open · <kbd>Delete</kbd> delete · click a column to sort</p>
  {/if}
</div>

<style>
  .contents { padding: 20px 24px 48px; max-width: 80rem; }
  .head { display: flex; align-items: center; justify-content: space-between; gap: 12px; margin-bottom: 12px; }
  h1 { margin: 0; font-size: 1.4rem; font-weight: 600; }
  .count { color: var(--faint); font-weight: 400; font-variant-numeric: tabular-nums; }
  .news { position: relative; display: flex; gap: 6px; }
  .menu { position: absolute; right: 0; top: calc(100% + 4px); z-index: 30; display: grid; grid-template-columns: minmax(14rem, 1.3fr) repeat(3, minmax(10rem, 1fr)); gap: 0 14px; width: min(60rem, calc(100vw - 32px));
          max-height: calc(100vh - var(--topbar) - var(--statusbar) - 64px); overflow: auto; padding: 10px 12px; background: var(--surface); border: 1px solid var(--line); border-radius: 6px; box-shadow: var(--pop-shadow); }
  .mcol { display: flex; flex-direction: column; min-width: 0; }
  .mh { margin: 6px 0 2px; padding: 0 6px; color: var(--muted); font-size: .88rem; font-weight: 500; }
  .menu button, .menu a { all: unset; box-sizing: border-box; cursor: pointer; padding: 3px 6px; border-radius: 4px; color: var(--text); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .menu button:hover:not(:disabled), .menu a:hover, .menu button:focus-visible, .menu a:focus-visible { background: var(--hover); }
  .menu button:disabled { color: var(--faint); cursor: default; }
  .mcol.wiz button, .mcol.wiz a { white-space: normal; line-height: 1.3; padding-top: 4px; padding-bottom: 4px; }

  .bar { position: sticky; top: var(--topbar); z-index: 5; display: flex; flex-wrap: wrap; align-items: center; gap: 8px 12px; padding: 8px 0; background: var(--surface); }
  .filter { flex: 1 1 18rem; }
  .filter input { width: 100%; }
  .kindsel select { max-width: 18rem; }
  .chk { display: flex; align-items: center; gap: 6px; color: var(--text-2); cursor: pointer; }
  .tally { margin-left: auto; color: var(--muted); font-variant-numeric: tabular-nums; }

  .tbl { border-top: 1px solid var(--line); }
  .th, .r { display: grid; grid-template-columns: 3.2rem minmax(0, 2.2fr) minmax(0, 1fr) minmax(0, 1.6fr) 7.5rem; gap: 0 12px; align-items: baseline; }
  .th { position: sticky; top: calc(var(--topbar) + 50px); z-index: 4; background: var(--surface); border-bottom: 1px solid var(--line); padding: 0 28px 0 0; }
  .th > * { padding: 5px 0; color: var(--muted); font-size: .9rem; font-weight: 500; }
  .th button { all: unset; cursor: pointer; display: flex; align-items: center; gap: 4px; }
  .th button:hover { color: var(--text); }
  .th button:focus-visible { outline: 2px solid var(--focus); outline-offset: 1px; }
  .ar { width: 8px; height: 8px; background: var(--tri) center / contain no-repeat; opacity: 0; }
  .ar.on { opacity: 1; }
  .ar.up { transform: rotate(180deg); }
  .c-n { text-align: right; color: var(--faint); font-variant-numeric: tabular-nums; }
  .th .c-n { text-align: right; }
  .tr { position: relative; display: flex; align-items: stretch; border-bottom: 1px solid var(--line-2); }
  .tr:hover { background: var(--hover); }
  .r { flex: 1; min-width: 0; padding: 4px 0; color: var(--text); text-decoration: none; }
  .r:focus-visible { outline: 2px solid var(--focus); outline-offset: -2px; background: var(--accent-soft); }
  .r .c-t { font-weight: 500; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .r .c-k { color: var(--text-2); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .r .c-w { color: var(--muted); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .c-p { display: flex; gap: 8px; white-space: nowrap; font-size: .93rem; }
  .bad { color: var(--bad); font-weight: 500; }
  .note { color: var(--warn); }
  .x { all: unset; flex: none; width: 28px; display: grid; place-items: center; color: var(--muted); cursor: pointer; opacity: 0; font-size: 1.07rem; }
  .tr:hover .x { opacity: 1; }
  .x:hover { color: var(--bad); background: var(--bad-soft); }
  .none { margin: 14px 0; color: var(--muted); }
  .more { display: flex; align-items: center; gap: 10px; color: var(--muted); }
  .keys { margin: 14px 0 0; color: var(--faint); font-size: .9rem; }
  @media (hover: none), (max-width: 700px) { .keys { display: none; } }
  kbd { font: inherit; font-size: .85rem; padding: 0 4px; border: 1px solid var(--line); border-radius: 3px; color: var(--muted); }
  .link { all: unset; cursor: pointer; color: var(--link); text-decoration: underline; }
  .empty { max-width: 44rem; border-top: 1px solid var(--line); padding-top: 12px; }
  .empty ul { margin: 6px 0 12px; padding-left: 1.2rem; }
  .empty li { margin: 3px 0; }

  @media (max-width: 1000px) { .menu { grid-template-columns: repeat(2, minmax(10rem, 1fr)); } }
  @media (max-width: 700px) {
    .contents { padding: 14px 12px 40px; }
    .th { display: none; }
    .r { grid-template-columns: 2.4rem minmax(0, 1fr) auto; grid-template-areas: "n t p" "n k k" "n w w"; padding: 6px 0; }
    .r .c-n { grid-area: n; } .r .c-t { grid-area: t; white-space: normal; } .r .c-k { grid-area: k; font-size: .93rem; } .r .c-w { grid-area: w; font-size: .93rem; } .r .c-p { grid-area: p; }
    .x { opacity: 1; }
    .menu { grid-template-columns: minmax(0, 1fr); right: -4px; }
    .kindsel { flex: 1 1 100%; } .kindsel select { max-width: none; width: 100%; }
    .tally { margin-left: 0; }
  }
</style>
