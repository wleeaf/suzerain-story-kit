<script lang="ts">
  // A text field that suggests values from a list; free text is allowed.
  export interface Option { value: string; label?: string; detail?: string }
  let { value = $bindable(''), options, placeholder = '', onpick }: {
    value?: string; options: Option[]; placeholder?: string; onpick?: (o: Option) => void;
  } = $props();
  let open = $state(false), active = $state(0), query = $state('');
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

<div class="ta">
  <input {placeholder} value={open ? query : (current?.label ?? value)} title={value}
    onfocus={() => { open = true; query = ''; active = 0; }}
    onblur={() => setTimeout(() => { if (open && query.trim()) settle(); open = false; }, 150)}
    oninput={e => { query = (e.target as HTMLInputElement).value; active = 0; open = true; }}
    onkeydown={key} />
  {#if !open && current?.detail}<div class="hint">{current.detail}</div>{/if}
  {#if open && shown.length}
    <ul>
      {#each shown as o, i (o.value)}
        <li class:active={i === active}>
          <button type="button" onmousedown={() => pick(o)}><b>{o.label ?? o.value}</b>{#if o.label && o.label !== o.value} <code>{o.value}</code>{/if}{#if o.detail}<small>{o.detail}</small>{/if}</button>
        </li>
      {/each}
    </ul>
  {/if}
</div>

<style>
  .ta { position: relative; }
  input { width: 100%; }
  .hint { color: var(--muted); font-size: .78rem; margin: .15rem 0 0 .2rem; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  ul { position: absolute; z-index: 20; left: 0; right: 0; top: 100%; margin: 2px 0 0; padding: 0; list-style: none; max-height: 18rem; overflow: auto;
       background: var(--sheet); border: 1px solid var(--line); border-radius: 6px; box-shadow: var(--shadow); }
  li button { all: unset; display: block; width: 100%; box-sizing: border-box; padding: .35rem .6rem; cursor: pointer; }
  li.active button, li button:hover { background: var(--hover); }
  code { color: var(--muted); font-size: .75rem; margin-left: .4rem; }
  small { display: block; color: var(--muted); }
</style>
