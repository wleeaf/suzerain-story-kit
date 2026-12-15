<script lang="ts">
  // A long text printed as the game prints it (lib/gametext.ts): line breaks and spaces kept, rich text tags applied,
  // and each {memory value} filled in with its starting value, marked so the writer sees it is filled in.
  import { app, build } from '../lib/state.svelte.ts';
  import { friendly } from '../lib/vars.svelte.ts';
  import { gameText, formatValue, type Look } from '../lib/gametext.ts';

  let { text, empty = '(no text)', inline = false }: { text: string; empty?: string; inline?: boolean } = $props();
  const runs = $derived(gameText(text ?? ''));
  /** A memory item by its name: the mod's own (with those the editor makes), then the game's. */
  function memory(name: string) {
    return app.mod.variables.find(v => v.name === name) ?? (build.out?.variables as { name: string; value: string }[] | undefined)?.find(v => v.name === name)
      ?? app.index?.variables.find(v => v.name === name);
  }
  function value(name: string, format: string) {
    const m = memory(name);
    if (!m) return { shown: friendly(name) || name, mark: 'missing', note: `{${name}} is neither in the game nor in your story memory, so the game shows nothing here.` };
    const v = String(m.value ?? '');
    if (!v.trim()) return { shown: friendly(name), mark: 'blank', note: `${name}: empty at the start; the game shows the value it holds when the text is read.` };
    return { shown: formatValue(v, format), mark: '', note: `${name}: ${v} at the start; the game shows the value it holds when the text is read.` };
  }
  const style = (l: Look) => [l.color ? `color:${l.color}` : '', l.caps === 'upper' ? 'text-transform:uppercase' : l.caps === 'lower' ? 'text-transform:lowercase' : l.caps === 'small' ? 'font-variant:small-caps' : ''].filter(Boolean).join(';');
  const cls = (l: Look) => ['b', 'i', 'u', 's', 'sup', 'sub', 'mark'].filter(k => l[k as keyof Look]).join(' ');
</script>

<span class="gt" class:inline>{#if !runs.length || !(text ?? '').trim()}<span class="none">{empty}</span>{:else}{#each runs as r, i (i)}{#if r.k === 'text'}<span class={cls(r.look)} style={style(r.look)}>{r.text}</span>{:else}{@const v = value(r.name, r.format)}<span class="val {v.mark} {cls(r.look)}" style={style(r.look)} title={v.note}>{v.shown}</span>{/if}{/each}{/if}</span>

<style>
  /* TextMeshPro keeps every line break and space of the text */
  .gt { display: block; white-space: pre-wrap; overflow-wrap: anywhere; }
  .gt.inline { display: inline; }
  .b { font-weight: 700; }
  .i { font-style: italic; }
  .u { text-decoration: underline; }
  .s { text-decoration: line-through; }
  .u.s { text-decoration: underline line-through; }
  .sup { vertical-align: super; font-size: .7em; }
  .sub { vertical-align: sub; font-size: .7em; }
  .mark { background: #ffff0040; }
  /* a value the game fills in: shown with its starting value */
  .val { border-bottom: 1.5px dotted currentColor; background: #2f5e9a1a; border-radius: 2px; cursor: help; }
  .val.blank { font-style: italic; opacity: .8; }
  .val.blank::before { content: "‹"; } .val.blank::after { content: "›"; }
  .val.missing { background: #a3352a22; color: #8a2a20; }
  .val.missing::before { content: "‹"; } .val.missing::after { content: "?›"; }
  .none { opacity: .6; font-style: italic; }
</style>
