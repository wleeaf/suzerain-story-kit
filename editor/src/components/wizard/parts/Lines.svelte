<script lang="ts">
  // A few lines of a conversation: who says each one (from the people in it, and the player) and what they say. More
  // lines, choices and branches are written in the editor afterwards.
  import type { LineAnswer } from '../../../lib/wizards/common.ts';

  let { lines = $bindable(), speakers, max = 6 }: { lines: LineAnswer[]; speakers: { value: string; label: string }[]; max?: number } = $props();
  const uid = $props.id();
  function add() {
    // the next line goes to the other side of the last one, as a conversation goes back and forth
    const last = lines.at(-1)?.speaker, next = speakers.find(s => s.value !== last) ?? speakers[0];
    lines = [...lines, { speaker: next?.value ?? '', text: '' }];
  }
</script>

<ol class="lines">
  {#each lines as l, i}
    <li>
      <div class="who">
        <label class="sr" for="{uid}-s{i}">Who says line {i + 1}</label>
        <select id="{uid}-s{i}" bind:value={l.speaker}>{#each speakers as s}<option value={s.value}>{s.label}</option>{/each}</select>
        {#if lines.length > 1}<button class="small ghost" onclick={() => (lines = lines.filter((_, j) => j !== i))} aria-label="Remove line {i + 1}">Remove</button>{/if}
      </div>
      <label class="sr" for="{uid}-t{i}">What they say</label>
      <textarea id="{uid}-t{i}" data-first={i === 0 || undefined} rows="2" bind:value={l.text} placeholder={i === 0 ? 'What they say first' : 'And then'}></textarea>
    </li>
  {/each}
</ol>
{#if lines.length < max}<button class="small" onclick={add}>+ Another line</button>{/if}

<style>
  .lines { list-style: none; margin: 0 0 10px; padding: 0; counter-reset: l; }
  .lines li { counter-increment: l; position: relative; padding: 8px 0 10px 26px; border-bottom: 1px solid var(--line-2); }
  .lines li::before { content: counter(l); position: absolute; left: 2px; top: 13px; color: var(--faint); font-size: .9rem; }
  .who { display: flex; gap: 8px; align-items: center; margin-bottom: 6px; }
  .who select { max-width: 100%; min-width: 0; flex: 0 1 auto; }
  .who button { margin-left: auto; }
  textarea { width: 100%; box-sizing: border-box; }
  .sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
</style>
