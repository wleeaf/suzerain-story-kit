<script lang="ts">
  // A text field that suggests values from a list; free text is allowed.
  export interface Option { value: string; label?: string; detail?: string }
  let { value = $bindable(''), options, placeholder = '', onpick }: {
    value?: string; options: Option[]; placeholder?: string; onpick?: (o: Option) => void;
  } = $props();
  let open = $state(false), active = $state(0), query = $state('');
  const uid = $props.id();
  const shown = $derived.by(() => {
    const q = query.trim().toLowerCase();
    const hit = (o: Option) => !q || o.value.toLowerCase().includes(q) || (o.label ?? '').toLowerCase().includes(q);
    return options.filter(hit).slice(0, 40);
  });
  const current = $derived(options.find(o => o.value === value));
  /** Typed without picking: take an exact match, or the only match; otherwise keep the old value. */
  function settle() {
    const q = query.trim().toLowerCase();
    const exact = options.find(o => o.value.toLowerCase() === q || (o.label ?? '').toLowerCase() === q);
    const only = shown.length === 1 ? shown[0] : undefined;
    const o = exact ?? only;
    if (o) pick(o);
    query = '';
  }
  function pick(o: Option) { value = o.value; query = ''; open = false; onpick?.(o); }
  function key(e: KeyboardEvent) {
    if (!open && (e.key === 'ArrowDown')) { open = true; return; }
    if (e.key === 'ArrowDown') { active = Math.min(active + 1, shown.length - 1); e.preventDefault(); }
    else if (e.key === 'ArrowUp') { active = Math.max(active - 1, 0); e.preventDefault(); }
    else if (e.key === 'Enter' && open && shown[active]) { pick(shown[active]); e.preventDefault(); }
    else if (e.key === 'Escape') open = false;
  }
</script>

<div class="ta" class:open={open && shown.length > 0}>
  <input {placeholder} value={open ? query : (current?.label ?? value)} title={value}
    role="combobox" aria-controls="{uid}-list" aria-expanded={open && shown.length > 0} aria-autocomplete="list"
    onfocus={() => { open = true; query = ''; active = 0; }}
    onblur={() => setTimeout(() => { if (open && query.trim()) settle(); open = false; }, 150)}
    oninput={e => { query = (e.target as HTMLInputElement).value; active = 0; open = true; }}
    onkeydown={key} />
  <span class="chev" aria-hidden="true"></span>
  {#if !open && current?.detail}<div class="hint">{current.detail}</div>{/if}
  {#if open && shown.length}
    <ul class="dropdown" role="listbox" id="{uid}-list">
      {#each shown as o, i (o.value)}
        <li class:active={i === active} class:sel={o.value === value} role="option" aria-selected={i === active}>
          <button type="button" tabindex="-1" onmousedown={() => pick(o)} onmouseenter={() => (active = i)}>
            <span class="l1"><b>{o.label ?? o.value}</b>{#if o.label && o.label !== o.value}<code>{o.value}</code>{/if}</span>{#if o.detail}<small>{o.detail}</small>{/if}
          </button>
        </li>
      {/each}
    </ul>
  {/if}
</div>

<style>
  .ta { position: relative; }
  input { width: 100%; padding-right: 2rem; text-overflow: ellipsis; }
  .chev { position: absolute; right: .75rem; top: 1.12rem; width: .7rem; height: .5rem; translate: 0 -50%; pointer-events: none; background: var(--chev) center / contain no-repeat; transition: transform .2s var(--ease); }
  .open .chev { transform: rotate(180deg); }
  .hint { color: var(--muted); font-size: .76rem; margin: .2rem 0 0 .25rem; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  li { border-radius: 7px; }
  li button { all: unset; position: relative; display: block; width: 100%; box-sizing: border-box; padding: .45rem .7rem .45rem .8rem; cursor: pointer; border-radius: 7px; transition: background-color .1s; }
  li.active button { background: #f3e7cc; }
  li.active button::before { content: ""; position: absolute; left: 0; top: .45rem; bottom: .45rem; width: 3px; border-radius: 3px; background: var(--brass-deep); }
  li.sel b::after { content: " ✓"; color: var(--good); font-weight: 700; }
  .l1 { display: flex; align-items: baseline; gap: .5rem; min-width: 0; }
  b { flex: 0 1 auto; min-width: 0; font-weight: 620; color: var(--ink); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  code { flex: 0 100 auto; min-width: 2.5rem; max-width: 50%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--muted); background: transparent; border: none; padding: 0; font-size: .72rem; }
  small { display: block; color: var(--muted); font-size: .8rem; line-height: 1.35; margin-top: .05rem; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
</style>
