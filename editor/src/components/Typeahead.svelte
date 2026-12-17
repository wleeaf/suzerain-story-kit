<script module lang="ts">
  import type { PickOption } from '../lib/pick.ts';
  export type Option = PickOption;
  // Each list's options by value (the first of each), for the label of the value shown: lists are often shared by
  // hundreds of fields and long (the game's values), so it is made once per list.
  const indexes = new WeakMap<Option[], Map<string, Option>>();
  function byValue(options: Option[]): Map<string, Option> {
    let m = indexes.get(options);
    if (!m) { m = new Map(); for (const o of options) if (!m.has(o.value)) m.set(o.value, o); indexes.set(options, m); }
    return m;
  }
  /** Rows drawn at a time; scrolling to the end of the list (or the arrow keys) draws the next ones. Every option is
   *  reachable: a list of 17,000 game values is not drawn at once, but nothing is cut off. */
  const PAGE = 120;
  /** A list longer than this opens on a starting view (the common ones and the groups) instead of every row. */
  const START_MIN = 16;
  /** Groups shown per facet before "more groups". */
  const CHIPS = 12;
  const COMMON_MAX = 40;
  type Row = { i: number } & ({ k: 'opt'; o: Option } | { k: 'grp'; facet: string; name: string; count: number } | { k: 'more'; facet: string; left: number } | { k: 'all' } | { k: 'back' } | { k: 'page'; left: number });
</script>

<script lang="ts">
  // A text field that suggests values from a list. Clicking it opens the list: a long one opens on the commonly used
  // options and its groups to browse (by kind, character, turn, …); typing searches names, internal names,
  // descriptions and groups by plain words. Typing picks an exact or only match; emptying the field (or the clear
  // button) clears it. Nothing is cut short: long names and descriptions wrap, in the list and in the field.
  import { fitDropdown } from '../lib/dropdown.ts';
  import { commonOf, facetsOf, groupsMatching, searchOptions, type Scope } from '../lib/pick.ts';
  let { value = $bindable(''), options, placeholder = '', onpick, id, empty = '' }: {
    value?: string; options: Option[]; placeholder?: string; onpick?: (o: Option) => void; id?: string;
    /** Said when the list has no options at all (why there is nothing to pick yet), instead of "Nothing matches". */
    empty?: string;
  } = $props();
  let open = $state(false), active = $state(0), query = $state(''), typed = $state(false), moved = $state(false), limit = $state(PAGE);
  /** The group browsed, or the whole list asked for; null on the starting view. */
  let scope = $state<Scope | null>(null), whole = $state(false), wide = $state<string[]>([]);
  let input: HTMLInputElement, list: HTMLUListElement | undefined = $state();
  const uid = $props.id();
  const q = $derived(query.trim());
  /** Every option that matches what is typed, in the group browsed: names first, then what only a description or a
   *  group matches ("turn 3" finds the events of turn 3, "decrees passed" a value by its description). */
  const matches = $derived(open ? searchOptions(options, q, scope) : []);
  const facets = $derived(open ? facetsOf(options) : []);
  const commons = $derived(open ? commonOf(options).slice(0, COMMON_MAX) : []);
  const current = $derived(byValue(options).get(value));
  const label = (o: Option) => o.label ?? o.value;
  const start = $derived(open && !q && !scope && !whole && (facets.length > 0 || commons.length > 0) && byValue(options).size > START_MIN);
  const groupHits = $derived(open && q && !scope ? groupsMatching(options, q) : []);

  /** What the open list shows, in order: each row the keys and the mouse can reach has its place `i`. */
  const view = $derived.by(() => {
    const nav: Row[] = [];
    const add = <R extends Row>(r: Omit<R, 'i'>): R => { const x = { ...r, i: nav.length } as R; nav.push(x); return x; };
    type Opt = Extract<Row, { k: 'opt' }>; type Grp = Extract<Row, { k: 'grp' }>;
    if (start) {
      const chosen = current ? add<Opt>({ k: 'opt', o: current }) : undefined;
      // the first way to browse (by kind) comes before the common ones, the others after them: both in sight at once
      const facet = (f: (typeof facets)[number]) => {
        const open = wide.includes(f.name);
        const groups = (open ? f.groups : f.groups.slice(0, CHIPS)).map(g => add<Grp>({ k: 'grp', ...g }));
        const more = !open && f.groups.length > CHIPS ? add<Extract<Row, { k: 'more' }>>({ k: 'more', facet: f.name, left: f.groups.length - CHIPS }) : undefined;
        return { name: f.name, groups, more };
      };
      const first = facets.slice(0, 1).map(facet);
      const common = commons.filter(o => o.value !== value).map(o => add<Opt>({ k: 'opt', o }));
      const browse = [...first, ...facets.slice(1).map(facet)];
      const all = add<Extract<Row, { k: 'all' }>>({ k: 'all' });
      return { nav, chosen, common, browse, first: first.length, all, back: undefined, hits: [] as Grp[], rows: [] as Opt[], page: undefined };
    }
    const back = scope || whole ? add<Extract<Row, { k: 'back' }>>({ k: 'back' }) : undefined;
    const hits = groupHits.map(g => add<Grp>({ k: 'grp', ...g }));
    const rows = matches.slice(0, limit).map(o => add<Opt>({ k: 'opt', o }));
    const page = matches.length > limit ? add<Extract<Row, { k: 'page' }>>({ k: 'page', left: matches.length - limit }) : undefined;
    return { nav, chosen: undefined, common: [] as Opt[], browse: [] as { name: string; groups: Grp[]; more?: Extract<Row, { k: 'more' }> }[], first: 0, all: undefined, back, hits, rows, page };
  });
  // keep the highlighted row inside the list, and in view
  // after typing, the first matching option is highlighted (the groups a search names sit above it), so Enter takes it
  const firstOpt = $derived(view.nav.findIndex(r => r.k === 'opt'));
  const at = $derived(typed && !moved && firstOpt >= 0 ? firstOpt : Math.max(0, Math.min(active, view.nav.length - 1)));
  $effect(() => {
    const el = open ? list?.querySelector<HTMLElement>(`[data-i="${at}"]`) : undefined;
    if (!el || !list) return;
    const head = list.querySelector<HTMLElement>('.count')?.offsetHeight ?? 0;
    const top = el.getBoundingClientRect().top - list.getBoundingClientRect().top + list.scrollTop;
    if (top - head < list.scrollTop) list.scrollTop = top - head;
    else if (top + el.offsetHeight > list.scrollTop + list.clientHeight) list.scrollTop = top + el.offsetHeight - list.clientHeight;
  });
  function reset() { active = 0; limit = PAGE; moved = false; if (list) list.scrollTop = 0; }
  function openList() {
    open = true; query = ''; typed = false; moved = false; scope = null; whole = false; wide = [];
    limit = PAGE; active = 0;
    // a short list starts at the value picked now, drawn and in view
    const all = searchOptions(options, '', null);
    const i = value ? all.findIndex(o => o.value === value) : -1;
    if (byValue(options).size <= START_MIN || !(facetsOf(options).length || commonOf(options).length)) { active = Math.max(0, i); limit = Math.max(PAGE, i + PAGE / 2); }
  }
  function enter(s: Scope | null, all = false) {
    scope = s; whole = all; query = ''; typed = false; if (input) input.value = ''; reset();
    input?.focus();
  }
  /** Typed without picking: take an exact match, or the only match; an emptied field clears the value; otherwise keep the old value. */
  function settle() {
    const t = q.toLowerCase();
    if (!t) { if (value) { value = ''; onpick?.({ value: '' }); } return; }
    const exact = options.find(o => o.value.toLowerCase() === t || (o.label ?? '').toLowerCase() === t);
    const only = matches.length === 1 ? matches[0] : undefined;
    const o = exact ?? only;
    if (o) pick(o);
    query = ''; typed = false;
  }
  /** False once the field is gone: its blur runs a moment later, when its lists can no longer be read. */
  let alive = true;
  $effect(() => () => { alive = false; });
  function pick(o: Option) { value = o.value; query = ''; typed = false; moved = false; open = false; scope = null; whole = false; onpick?.(o); }
  function clear() { if (value) { value = ''; onpick?.({ value: '' }); } query = ''; input?.focus(); }
  function act(r: Row) {
    if (r.k === 'opt') pick(r.o);
    else if (r.k === 'grp') enter({ facet: r.facet, group: r.name });
    else if (r.k === 'more') { wide = [...wide, r.facet]; active = r.i; }
    else if (r.k === 'all') enter(null, true);
    else if (r.k === 'back') enter(null);
    else if (r.k === 'page') limit += PAGE * 4;
  }
  function step(to: number) {
    active = Math.max(0, Math.min(to, view.nav.length - 1));
    if (view.page && active >= view.page.i - 1) limit += PAGE;
    moved = true;
  }
  /** Typing into a closed field (after a pick) starts a new search instead of adding to the name shown. */
  function fresh() { if (!open) { openList(); input.value = ''; } }
  function key(e: KeyboardEvent) {
    if (!open && (e.key === 'ArrowDown' || e.key === 'ArrowUp' || (e.key === 'Enter' && e.altKey))) { openList(); e.preventDefault(); return; }
    if (!open && e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) { fresh(); return; }
    if (!open) return;
    const r = view.nav[at];
    if (e.key === 'ArrowDown') { step(at + 1); e.preventDefault(); }
    else if (e.key === 'ArrowUp') { step(at - 1); e.preventDefault(); }
    else if (e.key === 'PageDown') { step(at + 10); e.preventDefault(); }
    else if (e.key === 'PageUp') { step(at - 10); e.preventDefault(); }
    // Enter picks only what the writer chose: a highlighted row after typing or moving, never the first row by itself
    else if (e.key === 'Enter' && r && (typed || moved)) { act(r); e.preventDefault(); }
    else if (e.key === 'Backspace' && !input.value && (scope || whole)) { enter(null); e.preventDefault(); }
    else if (e.key === 'Escape') {
      e.stopPropagation();
      if (scope || whole) enter(null);
      else { open = false; query = ''; typed = false; }
    }
  }
  function more(e: Event) {
    const ul = e.currentTarget as HTMLElement;
    if (view.page && ul.scrollTop + ul.clientHeight > ul.scrollHeight - 200) limit += PAGE;
  }
  const n = (k: number) => k.toLocaleString('en');
  const tip = (o: Option) => [label(o), o.label && o.label !== o.value ? (o.code ?? o.value) : '', o.detail ?? ''].filter(Boolean).join('\n');
  const facetWord = (f: string) => f === 'Group' ? 'By group' : `By ${f.toLowerCase()}`;
  const total = $derived(open ? byValue(options).size : 0);
  const shownChosen = $derived(!open && !!value);
</script>

{#snippet optRow(r: Extract<Row, { k: 'opt' }>)}
  <li class:active={r.i === at} class:sel={r.o.value === value} role="option" aria-selected={r.o.value === value} id="{uid}-o{r.i}" data-i={r.i}>
    <button type="button" tabindex="-1" title={tip(r.o)} onmousedown={() => pick(r.o)} onmousemove={() => (active = r.i)}>
      <span class="l1"><b>{label(r.o)}</b>{#if r.o.label && r.o.label !== r.o.value}<code>{r.o.code ?? r.o.value}</code>{/if}</span>{#if r.o.detail}<small>{r.o.detail}</small>{/if}
    </button>
  </li>
{/snippet}
{#snippet chip(r: Extract<Row, { k: 'grp' }>, withFacet = false)}
  <button type="button" tabindex="-1" class="chip" class:active={r.i === at} role="option" aria-selected="false" id="{uid}-o{r.i}" data-i={r.i}
    title="Browse {r.facet === 'Group' ? '' : r.facet.toLowerCase() + ': '}{r.name} ({n(r.count)})" onmousedown={() => act(r)} onmousemove={() => (active = r.i)}>
    {#if withFacet && r.facet !== 'Group'}<i>{r.facet}:&nbsp;</i>{/if}{r.name} <span>{n(r.count)}</span>
  </button>
{/snippet}

<div class="ta" class:open={open} class:has={!!value} class:showing={shownChosen}>
  <div class="box">
  {#if shownChosen}<div class="chosen" aria-hidden="true">{current ? label(current) : value}</div>{/if}
  <input bind:this={input} {id} placeholder={open && current ? 'Type to search, or browse the list' : placeholder} value={open ? query : (current ? label(current) : value)}
    title={current ? tip(current) : value || undefined}
    role="combobox" aria-controls="{uid}-list" aria-expanded={open} aria-autocomplete="list" autocomplete="off" spellcheck="false"
    aria-activedescendant={open && view.nav.length ? `${uid}-o${at}` : undefined}
    onfocus={() => { if (!open) openList(); }}
    onmousedown={() => { if (document.activeElement === input && !open) openList(); }}
    onblur={() => setTimeout(() => {
      if (!alive) return;                            // the field is gone (the page changed): nothing to settle
      if (document.activeElement === input) return; // focused again before this ran
      if (open && typed) settle();
      open = false; typed = false; query = ''; scope = null; whole = false;
    }, 120)}
    onpaste={fresh}
    oninput={e => { const t = e.target as HTMLInputElement; if (!open) openList(); query = t.value; typed = true; reset(); }}
    onkeydown={key} />
  {#if value && !open}<button type="button" class="clear" tabindex="-1" aria-label="Clear" title="Clear" onclick={clear}>×</button>{/if}
  <span class="chev" aria-hidden="true"></span>
  </div>
  {#if !open && current?.detail}<div class="hint">{current.detail}</div>{/if}
  {#if open && empty && !options.length}
    <p class="dropdown none" role="status" use:fitDropdown>{empty}</p>
  {:else if open && typed && q && !matches.length && !groupHits.length}
    <p class="dropdown none" role="status" use:fitDropdown>Nothing {scope ? `in ${scope.group} ` : ''}matches “{q}”. Try fewer letters or another word{scope ? ', or press Backspace twice to search everything' : ''}.</p>
  {/if}
  {#if open && view.nav.length}
    <ul class="dropdown" role="listbox" id="{uid}-list" data-tall={start || !!scope || whole || undefined} bind:this={list} use:fitDropdown onscroll={more}>
      {#if start}
        <li class="count" role="presentation">{n(total)} to choose from · type words to search, or browse</li>
        {#if view.chosen}<li class="head" role="presentation">Chosen now</li>{@render optRow(view.chosen)}{/if}
        {#snippet facetRows(f: (typeof view.browse)[number])}
          <li class="head" role="presentation">{facetWord(f.name)}</li>
          <li class="chips" role="group" aria-label={facetWord(f.name)}>
            {#each f.groups as r (r.name)}{@render chip(r)}{/each}
            {#if f.more}<button type="button" tabindex="-1" class="chip more" class:active={f.more.i === at} role="option" aria-selected="false" id="{uid}-o{f.more.i}" data-i={f.more.i}
              onmousedown={() => act(f.more!)} onmousemove={() => (active = f.more!.i)}>{n(f.more.left)} more…</button>{/if}
          </li>
        {/snippet}
        {#each view.browse.slice(0, view.first) as f (f.name)}{@render facetRows(f)}{/each}
        {#if view.common.length}<li class="head" role="presentation">Commonly used</li>{#each view.common as r (r.o.value)}{@render optRow(r)}{/each}{/if}
        {#each view.browse.slice(view.first) as f (f.name)}{@render facetRows(f)}{/each}
        {#if view.all}
          <li class="count end" class:active={view.all.i === at} role="option" aria-selected="false" id="{uid}-o{view.all.i}" data-i={view.all.i}>
            <button type="button" tabindex="-1" onmousedown={() => act(view.all!)} onmousemove={() => (active = view.all!.i)}>Show all {n(total)} in one list</button>
          </li>
        {/if}
      {:else}
        {#if view.back}
          <li class="count crumb" class:active={view.back.i === at} role="option" aria-selected="false" id="{uid}-o{view.back.i}" data-i={view.back.i}>
            <button type="button" tabindex="-1" onmousedown={() => act(view.back!)} onmousemove={() => (active = view.back!.i)}>‹ Back</button>
            <span>{scope ? `${scope.facet === 'Group' ? '' : scope.facet + ' › '}${scope.group}` : 'Everything'} · {q ? `${n(matches.length)} match${matches.length === 1 ? '' : 'es'}` : n(matches.length)}{matches.length > 8 && !q ? ' · type to narrow' : ''}</span>
          </li>
        {:else if matches.length > 8 || groupHits.length}
          <li class="count" role="presentation">{q ? `${n(matches.length)} match${matches.length === 1 ? '' : 'es'}` : `${n(matches.length)} options`}{view.page ? ' · scroll for more, or type to narrow' : q ? '' : ' · type to narrow'}</li>
        {/if}
        {#if view.hits.length}
          <li class="head" role="presentation">Groups</li>
          <li class="chips" role="group" aria-label="Groups">{#each view.hits as r (r.facet + r.name)}{@render chip(r, true)}{/each}</li>
          {#if view.rows.length}<li class="head" role="presentation">Matches</li>{/if}
        {/if}
        {#each view.rows as r (r.o.value)}{@render optRow(r)}{/each}
        {#if view.page}
          <li class="count end" class:active={view.page.i === at} role="option" aria-selected="false" id="{uid}-o{view.page.i}" data-i={view.page.i}>
            <button type="button" tabindex="-1" onmousedown={() => act(view.page!)}>Show more ({n(view.page.left)} left)</button>
          </li>
        {/if}
      {/if}
    </ul>
  {/if}
</div>

<style>
  .ta, .box { position: relative; }
  input { width: 100%; padding-right: 3.6rem; }
  .ta:not(.has) input { padding-right: 2rem; }
  /* The value picked, in full: it wraps onto more lines instead of being cut, over the field (which stays the
     control: it takes the clicks and the focus, its own text hidden). */
  .chosen { position: relative; z-index: 1; pointer-events: none; min-height: 2.4rem; box-sizing: border-box; padding: .45rem 3.6rem .45rem .65rem; border: 1px solid transparent;
            font-size: 1rem; line-height: 1.4; color: var(--text); overflow-wrap: anywhere; }
  .showing input { position: absolute; inset: 0; height: 100%; color: transparent; }
  .chev { position: absolute; z-index: 2; right: .7rem; top: 1.2rem; width: .7rem; height: .5rem; translate: 0 -50%; pointer-events: none; background: var(--tri) center / contain no-repeat; transition: transform .15s; }
  .open .chev { transform: rotate(180deg); }
  .clear { all: unset; position: absolute; z-index: 2; right: 1.75rem; top: 1.2rem; translate: 0 -50%; width: 1.4rem; height: 1.4rem; display: grid; place-items: center; border-radius: 50%;
           cursor: pointer; color: var(--muted); font-size: 1.1rem; line-height: 1; opacity: 0; transition: opacity .12s, background-color .12s; }
  .ta:hover .clear, .ta:focus-within .clear { opacity: 1; }
  .clear:hover { background: var(--line-2); color: var(--text); }
  .hint { color: var(--muted); font-size: .82rem; line-height: 1.35; margin: .2rem 0 0 .1rem; overflow-wrap: anywhere; }
  .none { margin: 0; padding: .6rem .8rem; color: var(--muted); font-size: .92rem; }
  li { border-bottom: 1px solid var(--line-2); }
  li:last-child { border-bottom: none; }
  li > button { all: unset; position: relative; display: block; width: 100%; box-sizing: border-box; padding: .45rem .8rem .45rem .9rem; cursor: pointer; }
  li.active > button { background: var(--accent-soft); box-shadow: inset 3px 0 0 var(--accent); }
  li.sel b::after { content: " ✓"; color: var(--good); font-weight: 700; }
  /* nothing is cut: a long name, internal name or description wraps */
  .l1 { display: flex; flex-wrap: wrap; align-items: baseline; column-gap: .5rem; min-width: 0; }
  b { font-weight: 600; font-size: .95rem; line-height: 1.3; color: var(--text); overflow-wrap: anywhere; }
  code { color: var(--muted); background: transparent; border: none; padding: 0; font-size: .75rem; overflow-wrap: anywhere; }
  small { display: block; color: var(--muted); font-size: .8rem; line-height: 1.35; margin-top: .05rem; overflow-wrap: anywhere; }
  .count { position: sticky; top: -.25rem; z-index: 1; margin-top: -.25rem; padding: .35rem .9rem; font-size: .8rem; color: var(--muted); background: var(--surface-2); border-bottom: 1px solid var(--line); }
  .count.end { position: static; padding: 0; margin: 0; background: none; border: none; }
  .count.end button { all: unset; display: block; width: 100%; box-sizing: border-box; padding: .5rem .9rem; cursor: pointer; color: var(--accent); font-weight: 600; font-size: .88rem; }
  .count.end button:hover, .count.end.active button { background: var(--accent-soft); }
  .crumb { display: flex; align-items: baseline; gap: .6rem; padding: 0 .9rem 0 0; }
  .crumb button { all: unset; cursor: pointer; padding: .4rem .7rem .4rem .9rem; color: var(--accent); font-weight: 700; font-size: .85rem; flex: none; }
  .crumb.active button, .crumb button:hover { background: var(--accent-soft); }
  .crumb span { overflow-wrap: anywhere; color: var(--text-2); font-weight: 600; }
  .head { padding: .5rem .9rem .2rem; font-size: .72rem; font-weight: 700; letter-spacing: .06em; text-transform: uppercase; color: var(--muted); border-bottom: none; }
  .chips { display: flex; flex-wrap: wrap; gap: .3rem .35rem; padding: .2rem .8rem .55rem .9rem; }
  .chip { all: unset; box-sizing: border-box; cursor: pointer; padding: .2rem .55rem; border: 1px solid var(--line); border-radius: 999px; background: var(--surface);
          font-size: .84rem; line-height: 1.3; color: var(--text); overflow-wrap: anywhere; }
  .chip span { color: var(--muted); font-size: .76rem; font-variant-numeric: tabular-nums; margin-left: .15rem; }
  .chip i { font-style: normal; color: var(--muted); }
  .chip:hover, .chip.active { border-color: var(--accent); background: var(--accent-soft); }
  .chip.more { color: var(--accent); font-weight: 600; border-style: dashed; }
</style>
