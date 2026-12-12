<script lang="ts">
  // An expression field (condition or instruction) with suggestions for variables and functions, and a syntax check.
  import { app } from '../lib/state.svelte.ts';
  import { parse } from '../lib/expr.ts';
  let { value = $bindable(''), kind = 'condition', placeholder = '' }: { value?: string; kind?: 'condition' | 'instruction'; placeholder?: string } = $props();
  let el: HTMLTextAreaElement;
  let word = $state(''), open = $state(false), active = $state(0);

  const vocab = $derived.by(() => {
    const out: { name: string; detail: string; fn?: boolean }[] = [];
    for (const v of app.mod.variables) out.push({ name: v.name, detail: `${v.type} · this mod` });
    for (const v of app.index?.variables ?? []) out.push({ name: v.name, detail: `${v.type}${v.description ? ' · ' + v.description : ''}` });
    for (const f of app.index?.luaFunctions ?? []) out.push({ name: f.name, detail: `(${f.params.map(p => `${p.name}: ${p.type}`).join(', ')})${f.returns && f.returns !== 'Void' ? ' → ' + f.returns : ''}`, fn: true });
    return out;
  });
  const shown = $derived.by(() => {
    if (word.length < 2) return [];
    const q = word.toLowerCase();
    const starts = vocab.filter(v => v.name.toLowerCase().startsWith(q));
    const has = vocab.filter(v => !v.name.toLowerCase().startsWith(q) && v.name.toLowerCase().includes(q));
    return [...starts, ...has].slice(0, 30);
  });
  const error = $derived.by(() => {
    if (!value.trim()) return '';
    try { const s = parse(value); return kind === 'condition' && s.length > 1 ? 'A condition is one expression.' : ''; }
    catch (e: any) { return e.message; }
  });

  function currentWord() {
    const upto = value.slice(0, el.selectionStart);
    const m = /[A-Za-z_][A-Za-z0-9_.]*$/.exec(upto);
    return m ? m[0] : '';
  }
  function update() { word = currentWord(); open = shown.length > 0; active = 0; }
  function insert(name: string, fn?: boolean) {
    const pos = el.selectionStart, start = pos - word.length;
    const text = name + (fn ? '()' : '');
    value = value.slice(0, start) + text + value.slice(pos);
    open = false;
    queueMicrotask(() => { el.focus(); const c = start + text.length - (fn ? 1 : 0); el.setSelectionRange(c, c); });
  }
  function key(e: KeyboardEvent) {
    if (!open || !shown.length) return;
    if (e.key === 'ArrowDown') { active = Math.min(active + 1, shown.length - 1); e.preventDefault(); }
    else if (e.key === 'ArrowUp') { active = Math.max(active - 1, 0); e.preventDefault(); }
    else if (e.key === 'Enter' || e.key === 'Tab') { insert(shown[active].name, shown[active].fn); e.preventDefault(); }
    else if (e.key === 'Escape') open = false;
  }
</script>

<div class="ex">
  <textarea bind:this={el} bind:value rows={Math.min(6, Math.max(1, value.split('\n').length))} spellcheck="false"
    placeholder={placeholder || (kind === 'condition' ? 'Always' : 'Nothing')}
    oninput={update} onkeydown={key} onclick={update} onblur={() => setTimeout(() => (open = false), 150)}></textarea>
  {#if error}<div class="err">{error}</div>{/if}
  {#if open && shown.length}
    <ul>
      {#each shown as s, i (s.name)}
        <li class:active={i === active}><button type="button" onmousedown={() => insert(s.name, s.fn)}><code>{s.name}{s.fn ? '()' : ''}</code> <small>{s.detail}</small></button></li>
      {/each}
    </ul>
  {/if}
</div>

<style>
  .ex { position: relative; }
  textarea { width: 100%; font-family: var(--mono); font-size: .85rem; resize: vertical; }
  .err { color: var(--bad); font-size: .8rem; margin-top: .15rem; }
  ul { position: absolute; z-index: 20; left: 0; right: 0; top: 100%; margin: 2px 0 0; padding: 0; list-style: none; max-height: 16rem; overflow: auto;
       background: var(--panel); border: 1px solid var(--line); border-radius: 6px; box-shadow: 0 8px 24px #0006; }
  li button { all: unset; display: block; width: 100%; box-sizing: border-box; padding: .3rem .6rem; cursor: pointer; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  li.active button, li button:hover { background: var(--hover); }
  small { color: var(--muted); }
</style>
