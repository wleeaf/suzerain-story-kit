<script module lang="ts">
  export interface Option { value: string; label?: string; detail?: string; /** shown in small print instead of the value */ code?: string }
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
</script>

<script lang="ts">
  // A text field that suggests values from a list. Clicking it shows the whole list; typing filters it. Typing picks an
  // exact or only match; emptying the field (or the clear button) clears it.
  import { fitDropdown } from '../lib/dropdown.ts';
  let { value = $bindable(''), options, placeholder = '', onpick, id }: {
    value?: string; options: Option[]; placeholder?: string; onpick?: (o: Option) => void; id?: string;
  } = $props();
  let open = $state(false), active = $state(0), query = $state(''), typed = $state(false), moved = $state(false), limit = $state(PAGE);
  let input: HTMLInputElement, list: HTMLUListElement | undefined = $state();
  const uid = $props.id();
  /** Every option that matches what is typed: names first, then what only the line under a name matches ("turn 3"
   *  finds the events of turn 3, "decrees passed" a value by its description). The same value is listed once. */
  const matches = $derived.by(() => {
    const q = query.trim().toLowerCase();
    const seen = new Set<string>();
    if (!q) return options.filter(o => !seen.has(o.value) && !!seen.add(o.value));
    const out = options.filter(o => !seen.has(o.value) && (o.value.toLowerCase().includes(q) || (o.label ?? '').toLowerCase().includes(q)) && !!seen.add(o.value));
    for (const o of options) if (!seen.has(o.value) && (o.detail ?? '').toLowerCase().includes(q)) { seen.add(o.value); out.push(o); }
    return out;
  });
  const shown = $derived(matches.slice(0, limit));
  const current = $derived(byValue(options).get(value));
  // keep the highlighted row inside the list, and in view
  const at = $derived(Math.max(0, Math.min(active, shown.length - 1)));
  $effect(() => {
    const el = open ? list?.querySelector<HTMLElement>(`[data-i="${at}"]`) : undefined;
    if (!el || !list) return;
    const head = list.querySelector<HTMLElement>('.count')?.offsetHeight ?? 0;
    if (el.offsetTop - head < list.scrollTop) list.scrollTop = el.offsetTop - head;
    else if (el.offsetTop + el.offsetHeight > list.scrollTop + list.clientHeight) list.scrollTop = el.offsetTop + el.offsetHeight - list.clientHeight;
  });
  function openList() {
    open = true; query = ''; typed = false; moved = false;
    // start at the value picked now, drawn and in view
    const i = value ? matches.findIndex(o => o.value === value) : -1;
    active = Math.max(0, i);
    limit = Math.max(PAGE, i + PAGE / 2);
  }
  /** Typed without picking: take an exact match, or the only match; an emptied field clears the value; otherwise keep the old value. */
  function settle() {
    const q = query.trim().toLowerCase();
    if (!q) { if (value) { value = ''; onpick?.({ value: '' }); } return; }
    const exact = options.find(o => o.value.toLowerCase() === q || (o.label ?? '').toLowerCase() === q);
    const only = matches.length === 1 ? matches[0] : undefined;
    const o = exact ?? only;
    if (o) pick(o);
    query = ''; typed = false;
  }
  function pick(o: Option) { value = o.value; query = ''; typed = false; moved = false; open = false; onpick?.(o); }
  function clear() { if (value) { value = ''; onpick?.({ value: '' }); } query = ''; input?.focus(); }
  function step(to: number) {
    active = Math.max(0, Math.min(to, matches.length - 1));
    if (active >= limit - 1) limit = active + PAGE;
    moved = true;
  }
  /** Typing into a closed field (after a pick) starts a new search instead of adding to the name shown. */
  function fresh() { if (!open) { openList(); input.value = ''; } }
  function key(e: KeyboardEvent) {
    if (!open && (e.key === 'ArrowDown' || e.key === 'ArrowUp' || (e.key === 'Enter' && e.altKey))) { openList(); e.preventDefault(); return; }
    if (!open && e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) { fresh(); return; }
    if (!open) return;
    if (e.key === 'ArrowDown') { step(at + 1); e.preventDefault(); }
    else if (e.key === 'ArrowUp') { step(at - 1); e.preventDefault(); }
    else if (e.key === 'PageDown') { step(at + 10); e.preventDefault(); }
    else if (e.key === 'PageUp') { step(at - 10); e.preventDefault(); }
    // Enter picks only what the writer chose: a highlighted row after typing or moving, never the first row by itself
    else if (e.key === 'Enter' && (typed || moved) && shown[at]) { pick(shown[at]); e.preventDefault(); }
    else if (e.key === 'Escape') { e.stopPropagation(); open = false; query = ''; typed = false; }
  }
  function more(e: Event) {
    const ul = e.currentTarget as HTMLElement;
    if (limit < matches.length && ul.scrollTop + ul.clientHeight > ul.scrollHeight - 200) limit += PAGE;
  }
  const n = (k: number) => k.toLocaleString('en');
</script>

<div class="ta" class:open={open && shown.length > 0} class:has={!!value}>
  <input bind:this={input} {id} placeholder={open && !query && current ? (current.label ?? current.value) : placeholder} value={open ? query : (current?.label ?? value)} title={value}
    role="combobox" aria-controls="{uid}-list" aria-expanded={open && shown.length > 0} aria-autocomplete="list" autocomplete="off" spellcheck="false"
    aria-activedescendant={open && shown.length ? `${uid}-o${at}` : undefined}
    onfocus={() => { if (!open) openList(); }}
    onmousedown={() => { if (document.activeElement === input && !open) openList(); }}
    onblur={() => setTimeout(() => {
      if (document.activeElement === input) return; // focused again before this ran
      if (open && typed) settle();
      open = false; typed = false; query = '';
    }, 120)}
    onpaste={fresh}
    oninput={e => { const t = e.target as HTMLInputElement; if (!open) openList(); query = t.value; typed = true; active = 0; limit = PAGE; }}
    onkeydown={key} />
  {#if value && !open}<button type="button" class="clear" tabindex="-1" aria-label="Clear" title="Clear" onclick={clear}>×</button>{/if}
  <span class="chev" aria-hidden="true"></span>
  {#if !open && current?.detail}<div class="hint">{current.detail}</div>{/if}
  {#if open && typed && query.trim() && !matches.length}
    <p class="dropdown none" role="status" use:fitDropdown>Nothing matches “{query.trim()}”. Try fewer letters or another word.</p>
  {/if}
  {#if open && shown.length}
    <ul class="dropdown" role="listbox" id="{uid}-list" bind:this={list} use:fitDropdown onscroll={more}>
      {#if matches.length > 8}
        <li class="count" role="presentation">{query.trim() ? `${n(matches.length)} match${matches.length === 1 ? '' : 'es'}` : `${n(matches.length)} options`}{matches.length > shown.length ? ' · scroll for more, or type to narrow' : query.trim() ? '' : ' · type to narrow'}</li>
      {/if}
      {#each shown as o, i (o.value)}
        <li class:active={i === at} class:sel={o.value === value} role="option" aria-selected={o.value === value} id="{uid}-o{i}" data-i={i}>
          <button type="button" tabindex="-1" onmousedown={() => pick(o)} onmousemove={() => (active = i)}>
            <span class="l1"><b>{o.label ?? o.value}</b>{#if o.label && o.label !== o.value}<code>{o.code ?? o.value}</code>{/if}</span>{#if o.detail}<small>{o.detail}</small>{/if}
          </button>
        </li>
      {/each}
      {#if matches.length > shown.length}
        <li class="count end" role="presentation"><button type="button" tabindex="-1" onmousedown={() => (limit += PAGE * 4)}>Show more ({n(matches.length - shown.length)} left)</button></li>
      {/if}
    </ul>
  {/if}
</div>

<style>
  .ta { position: relative; }
  input { width: 100%; padding-right: 3.6rem; text-overflow: ellipsis; }
  .ta:not(.has) input { padding-right: 2rem; }
  .chev { position: absolute; right: .7rem; top: 1.2rem; width: .7rem; height: .5rem; translate: 0 -50%; pointer-events: none; background: var(--tri) center / contain no-repeat; transition: transform .15s; }
  .open .chev { transform: rotate(180deg); }
  .clear { all: unset; position: absolute; right: 1.75rem; top: 1.2rem; translate: 0 -50%; width: 1.4rem; height: 1.4rem; display: grid; place-items: center; border-radius: 50%;
           cursor: pointer; color: var(--muted); font-size: 1.1rem; line-height: 1; opacity: 0; transition: opacity .12s, background-color .12s; }
  .ta:hover .clear, .ta:focus-within .clear { opacity: 1; }
  .clear:hover { background: var(--line-2); color: var(--text); }
  .hint { color: var(--muted); font-size: .82rem; margin: .2rem 0 0 .1rem; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .none { margin: 0; padding: .6rem .8rem; color: var(--muted); font-size: .92rem; }
  li { border-bottom: 1px solid var(--line-2); }
  li:last-child { border-bottom: none; }
  li > button { all: unset; position: relative; display: block; width: 100%; box-sizing: border-box; padding: .45rem .8rem .45rem .9rem; cursor: pointer; }
  li.active > button { background: var(--accent-soft); box-shadow: inset 3px 0 0 var(--accent); }
  li.sel b::after { content: " ✓"; color: var(--good); font-weight: 700; }
  .l1 { display: flex; align-items: baseline; gap: .5rem; min-width: 0; }
  b { flex: 0 1 auto; min-width: 0; font-weight: 600; font-size: .95rem; line-height: 1.3; color: var(--text); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  code { flex: 0 100 auto; min-width: 2.5rem; max-width: 50%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--muted); background: transparent; border: none; padding: 0; font-size: .75rem; }
  small { display: block; color: var(--muted); font-size: .8rem; line-height: 1.35; margin-top: .05rem; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .count { position: sticky; top: -.25rem; z-index: 1; margin-top: -.25rem; padding: .35rem .9rem; font-size: .8rem; color: var(--muted); background: var(--surface-2); border-bottom: 1px solid var(--line); }
  .count.end { position: static; padding: 0; margin: 0; background: none; border: none; }
  .count.end button { all: unset; display: block; width: 100%; box-sizing: border-box; padding: .5rem .9rem; cursor: pointer; color: var(--accent); font-weight: 600; font-size: .88rem; }
  .count.end button:hover { background: var(--accent-soft); }
</style>
