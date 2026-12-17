<script lang="ts">
  // One question with a few answers, each a row with a line under it: the answer picked is marked. An answer the story
  // can't have says why and can't be picked.
  let { value = $bindable(), options, label }: {
    value: string;
    options: { value: string; label: string; hint?: string; off?: string | null }[];
    /** what the question is, for screen readers */
    label: string;
  } = $props();
</script>

<div class="choose" role="radiogroup" aria-label={label}>
  {#each options as o}
    <button class="opt" class:on={value === o.value} role="radio" aria-checked={value === o.value} disabled={!!o.off} onclick={() => (value = o.value)}>
      <i aria-hidden="true"></i><b>{o.label}</b>{#if o.off || o.hint}<span>{o.off ?? o.hint}</span>{/if}
    </button>
  {/each}
</div>

<style>
  .choose { display: grid; gap: 0; border-top: 1px solid var(--line); margin: 0 0 14px; }
  .opt { all: unset; box-sizing: border-box; display: grid; grid-template-columns: 18px 1fr; gap: 1px 10px; align-items: center; padding: 9px 8px; border-bottom: 1px solid var(--line); cursor: pointer; }
  .opt:hover:not(:disabled) { background: var(--hover); }
  .opt:focus-visible { outline: 2px solid var(--focus); outline-offset: -2px; }
  .opt:disabled { cursor: not-allowed; opacity: .55; }
  .opt i { width: 14px; height: 14px; border-radius: 50%; border: 1px solid var(--field-line); grid-row: 1 / 3; align-self: start; margin-top: 3px; }
  .opt.on i { border: 4px solid var(--accent); width: 8px; height: 8px; }
  .opt b { font-weight: 500; }
  .opt.on b { color: var(--text); }
  .opt span { grid-column: 2; color: var(--muted); font-size: .93rem; line-height: 1.4; }
</style>
