<script lang="ts">
  // An expression field (condition or instruction) with suggestions for variables and functions, and a syntax check.
  import { app } from '../lib/state.svelte.ts';
  import { parse } from '../lib/expr.ts';
  import { storyVariables } from '../lib/vars.svelte.ts';
  import { fitDropdown } from '../lib/dropdown.ts';
  let { value = $bindable(''), kind = 'condition', placeholder = '' }: { value?: string; kind?: 'condition' | 'instruction'; placeholder?: string } = $props();
  let el: HTMLTextAreaElement;
  let word = $state(''), open = $state(false), active = $state(0);

  const vocab = $derived.by(() => {
    const out: { name: string; detail: string; fn?: boolean }[] = [];
    for (const v of app.mod.variables) out.push({ name: v.name, detail: `${v.type} · this mod` });
    for (const v of storyVariables()) out.push({ name: v.name, detail: `${v.type}${v.description ? ' · ' + v.description : ''}` });
    for (const f of app.index?.luaFunctions ?? []) out.push({ name: f.name, detail: `(${f.params.map(p => `${p.name}: ${p.type}`).join(', ')})${f.returns && f.returns !== 'Void' ? ' → ' + f.returns : ''}`, fn: true });
    // a name can come twice (two memory items with one name, or one that shadows a game value); list it once
    const seen = new Set<string>();
    return out.filter(v => !seen.has(v.name) && !!seen.add(v.name));
  });
  // words of the notation itself: never offer to replace them (Tab after "== true" would)
  const KEYWORDS = new Set(['true', 'false', 'nil', 'and', 'or', 'not']);
  const shown = $derived.by(() => {
    if (word.length < 2 || KEYWORDS.has(word.toLowerCase())) return [];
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

<div class="ex" class:bad={!!error}>
  <textarea bind:this={el} bind:value rows={Math.min(6, Math.max(1, value.split('\n').length))} spellcheck="false"
    placeholder={placeholder || (kind === 'condition' ? 'Always' : 'Nothing')}
    oninput={update} onkeydown={key} onclick={update} onblur={() => setTimeout(() => (open = false), 150)}></textarea>
  {#if error}<div class="err">{error}</div>{/if}
  {#if open && shown.length}
    <ul class="dropdown" use:fitDropdown>
      {#each shown as s, i (s.name)}
        <li class:active={i === active}><button type="button" tabindex="-1" onmousedown={() => insert(s.name, s.fn)} onmouseenter={() => (active = i)}><code class:fn={s.fn}>{s.name}{s.fn ? '()' : ''}</code> <small>{s.detail}</small></button></li>
      {/each}
    </ul>
  {/if}
</div>

<style>
  .ex { position: relative; }
  textarea {
    width: 100%; font-family: var(--type); font-size: .92rem; resize: vertical; line-height: 1.6; color: var(--typed);
    background: #fffffff0 repeating-linear-gradient(transparent 0 calc(1.6em - 1px), #6f9fc240 calc(1.6em - 1px) 1.6em); background-position: 0 .48rem;
  }
  .bad textarea { border-color: var(--bad); }
  .err { display: flex; gap: .35rem; align-items: baseline; color: var(--bad); font-size: .84rem; margin-top: .25rem; font-family: var(--type); }
  .err::before { content: "●"; font-size: .6rem; }
  li button { all: unset; position: relative; display: block; width: 100%; box-sizing: border-box; padding: .38rem .8rem .38rem 1rem; cursor: pointer; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  li.active button { background: #f6e04f8c; }
  li.active button::before { content: "▶"; position: absolute; left: .3rem; top: .55rem; font-size: .5rem; color: var(--red); }
  code { background: transparent; border: none; padding: 0; color: var(--typed); font-weight: 700; }
  code.fn { color: var(--k-choice); }
  small { color: var(--muted); }
</style>
