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
</script>

<script lang="ts">
  // A text field that suggests values from a list. Typing picks an exact or only match; emptying the field clears it.
  import { fitDropdown } from '../lib/dropdown.ts';
  let { value = $bindable(''), options, placeholder = '', onpick }: {
    value?: string; options: Option[]; placeholder?: string; onpick?: (o: Option) => void;
  } = $props();
  let open = $state(false), active = $state(0), query = $state(''), typed = $state(false);
  let input: HTMLInputElement, list: HTMLUListElement | undefined = $state();
  const uid = $props.id();
  const shown = $derived.by(() => {
    const q = query.trim().toLowerCase();
    const hit = (o: Option) => !q || o.value.toLowerCase().includes(q) || (o.label ?? '').toLowerCase().includes(q);
    // the same value can be listed twice (a game event in two steps); show it once
    const seen = new Set<string>();
    const out = options.filter(o => hit(o) && !seen.has(o.value) && !!seen.add(o.value)).slice(0, 40);
    // Then what only the line under a name matches ("turn 3" finds the events of turn 3, "decrees passed" a value by its
    // description), after the names that match.
    if (q && out.length < 40) for (const o of options) {
      if (out.length >= 40) break;
      if (!seen.has(o.value) && (o.detail ?? '').toLowerCase().includes(q)) { seen.add(o.value); out.push(o); }
    }
    return out;
  });
  const current = $derived(byValue(options).get(value));
  // keep the highlighted row inside the list, and in view
  const at = $derived(Math.max(0, Math.min(active, shown.length - 1)));
  $effect(() => {
    const el = open ? list?.children[at] as HTMLElement | undefined : undefined;
    if (!el || !list) return;
    if (el.offsetTop < list.scrollTop) list.scrollTop = el.offsetTop;
    else if (el.offsetTop + el.offsetHeight > list.scrollTop + list.clientHeight) list.scrollTop = el.offsetTop + el.offsetHeight - list.clientHeight;
  });
  /** Typed without picking: take an exact match, or the only match; an emptied field clears the value; otherwise keep the old value. */
  function settle() {
    const q = query.trim().toLowerCase();
    if (!q) { if (value) { value = ''; onpick?.({ value: '' }); } return; }
    const exact = options.find(o => o.value.toLowerCase() === q || (o.label ?? '').toLowerCase() === q);
    const only = shown.length === 1 ? shown[0] : undefined;
    const o = exact ?? only;
    if (o) pick(o);
    query = '';
  }
  function pick(o: Option) { value = o.value; query = ''; typed = false; open = false; onpick?.(o); }
  function key(e: KeyboardEvent) {
    if (!open && (e.key === 'ArrowDown')) { open = true; return; }
    if (e.key === 'ArrowDown') { active = Math.min(at + 1, shown.length - 1); e.preventDefault(); }
    else if (e.key === 'ArrowUp') { active = Math.max(at - 1, 0); e.preventDefault(); }
    else if (e.key === 'Enter' && open && shown[at]) { pick(shown[at]); e.preventDefault(); }
    else if (e.key === 'Escape') { open = false; query = ''; typed = false; }
  }
</script>

<div class="ta" class:open={open && shown.length > 0}>
  <input bind:this={input} {placeholder} value={open ? query : (current?.label ?? value)} title={value}
    role="combobox" aria-controls="{uid}-list" aria-expanded={open && shown.length > 0} aria-autocomplete="list"
    onfocus={() => { open = true; query = ''; typed = false; active = 0; }}
    onblur={() => setTimeout(() => {
      if (document.activeElement === input) return; // focused again before this ran
      if (open && typed) settle();
      open = false; typed = false;
    }, 150)}
    oninput={e => { query = (e.target as HTMLInputElement).value; typed = true; active = 0; open = true; }}
    onkeydown={key} />
  <span class="chev" aria-hidden="true"></span>
  {#if !open && current?.detail}<div class="hint">{current.detail}</div>{/if}
  {#if open && typed && query.trim() && !shown.length}
    <p class="dropdown none" role="status" use:fitDropdown>Nothing matches “{query.trim()}”. Try fewer letters or another word.</p>
  {/if}
  {#if open && shown.length}
    <ul class="dropdown" role="listbox" id="{uid}-list" bind:this={list} use:fitDropdown>
      {#each shown as o, i (o.value)}
        <li class:active={i === at} class:sel={o.value === value} role="option" aria-selected={i === at}>
          <button type="button" tabindex="-1" onmousedown={() => pick(o)} onmouseenter={() => (active = i)}>
            <span class="l1"><b>{o.label ?? o.value}</b>{#if o.label && o.label !== o.value}<code>{o.code ?? o.value}</code>{/if}</span>{#if o.detail}<small>{o.detail}</small>{/if}
          </button>
        </li>
      {/each}
    </ul>
  {/if}
</div>

<style>
  .ta { position: relative; }
  .none { margin: 0; padding: .55rem .8rem; color: var(--muted); font: italic 400 .92rem/1.35 var(--type); }
  input { width: 100%; padding-right: 1.9rem; text-overflow: ellipsis; }
  .chev { position: absolute; right: .7rem; top: 1.1rem; width: .6rem; height: .45rem; translate: 0 -50%; pointer-events: none; background: var(--tri) center / contain no-repeat; transition: transform .2s var(--ease); }
  .open .chev { transform: rotate(180deg); }
  .hint { color: var(--muted); font-size: .8rem; margin: .15rem 0 0 .15rem; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  li button { all: unset; position: relative; display: block; width: 100%; box-sizing: border-box; padding: .42rem .8rem .42rem 1rem; cursor: pointer; transition: background-color .1s; }
  li.active button { background: #f6e04f8c; }
  li.active button::before { content: "▶"; position: absolute; left: .3rem; top: .55rem; font-size: .5rem; color: var(--red); }
  li.sel b::after { content: " ✓"; color: var(--good); font-weight: 700; }
  .l1 { display: flex; align-items: baseline; gap: .5rem; min-width: 0; }
  b { flex: 0 1 auto; min-width: 0; font: 700 .98rem/1.3 var(--type); color: var(--typed); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  code { flex: 0 100 auto; min-width: 2.5rem; max-width: 50%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--muted); background: transparent; border: none; padding: 0; font-size: .74rem; }
  small { display: block; color: var(--muted); font-size: .8rem; line-height: 1.35; margin-top: .05rem; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
</style>
