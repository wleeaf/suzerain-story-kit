<script lang="ts">
  // The shared sections of a conversation (or of the lines an edit adds): parts that several steps continue at
  // ("Continue at"), each written once. Large conversations have many, so they open one at a time.
  import BlockList from './BlockList.svelte';
  import { type Block, type GameLines, type Section, eachBlock, newLine, newSection } from '../lib/model.ts';

  let { sections = $bindable(), lists, game = undefined, label = 'Shared sections', headings = undefined }:
    { sections: Section[]; lists: Block[][]; game?: GameLines; label?: string; headings?: string } = $props();
  let open = $state<Record<string, boolean>>({});

  /** How many "Continue at" steps lead to each section. */
  const uses = $derived.by(() => {
    const m = new Map<string, number>();
    eachBlock([...lists, ...sections.map(s => s.body)], b => { if (b.t === 'goto') m.set(b.to, (m.get(b.to) ?? 0) + 1); });
    return m;
  });
  function add() {
    let n = sections.length + 1;
    while (sections.some(s => s.name === `Section ${n}`)) n++;
    const s = newSection(`Section ${n}`, [newLine()]);
    sections.push(s);
    open[s.id] = true;
  }
  function remove(i: number) {
    const s = sections[i];
    const n = uses.get(s.id) ?? 0;
    if (!confirm(n ? `${n} step${n === 1 ? '' : 's'} continue at “${s.name}”. Delete the section anyway? Those steps will need another section.` : `Delete the section “${s.name}”?`)) return;
    sections.splice(i, 1);
  }
</script>

<section class="secs" aria-label={label}>
  {#if sections.length}
    <p class="hint">Each section is written once; every “Continue at” step that names it goes on here. A section plays to its end, then the conversation ends, unless it ends with a “Continue at” of its own.</p>
  {/if}
  {#each sections as s, si (s.id)}
    {@const n = uses.get(s.id) ?? 0}
    <div class="sec" class:unused={n === 0}>
      <div class="shead">
        <button class="ghost tog" aria-expanded={!!open[s.id]} onclick={() => (open[s.id] = !open[s.id])}>{open[s.id] ? '▾' : '▸'}</button>
        <span class="sno" aria-hidden="true">S{si + 1}</span>
        <input class="sname" bind:value={s.name} aria-label="Name of section {si + 1}" placeholder="Name of the section" />
        <small class="muted">{n === 0 ? 'nothing continues here' : `${n} step${n === 1 ? '' : 's'} continue${n === 1 ? 's' : ''} here`} · {s.body.length} step{s.body.length === 1 ? '' : 's'}</small>
        <button class="ghost small x" title="Delete this section" aria-label="Delete section {si + 1}" onclick={() => remove(si)}>✕</button>
      </div>
      {#if open[s.id]}<div class="sbody"><BlockList bind:blocks={s.body} prefix="S{si + 1}." {sections} {game} {headings} /></div>{/if}
    </div>
  {/each}
  <button class="small addsec" onclick={add}>+ Add a shared section</button>
</section>

<style>
  .secs { display: flex; flex-direction: column; gap: .6rem; margin: 1.2rem 0; }
  .hint { color: var(--muted); font-size: .88rem; margin: 0; }
  .sec { border: 1px solid var(--rule); border-left: 3px solid var(--k-choice); background: color-mix(in srgb, var(--surface) 55%, transparent); }
  .sec.unused { border-left-color: var(--muted); }
  .shead { display: grid; grid-template-columns: auto auto minmax(0, 1fr) auto auto; gap: .5rem; align-items: center; padding: .35rem .5rem; }
  .sno { font: 700 .9rem/1 var(--type); color: var(--k-choice); }
  .sname { font-weight: 700; }
  .tog { padding: .1rem .4rem; }
  .sbody { padding: .2rem .85rem .85rem; }
  .x { color: var(--muted); }
  .addsec { align-self: flex-start; }
</style>
