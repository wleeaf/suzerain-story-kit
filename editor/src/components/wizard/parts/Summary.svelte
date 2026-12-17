<script lang="ts">
  // The last step of a wizard: what will be added or changed, as label and value rows, and a line on what comes next.
  let { rows, next = '' }: { rows: [string, string][]; next?: string } = $props();
</script>

<dl class="sum">
  {#each rows.filter(([, v]) => v !== '') as [k, v]}<dt>{k}</dt><dd>{v}</dd>{/each}
</dl>
{#if next}<p class="hint">{next}</p>{/if}

<style>
  .sum { display: grid; grid-template-columns: minmax(6rem, auto) 1fr; gap: 7px 16px; margin: 0 0 14px; }
  .sum dt { color: var(--muted); }
  .sum dd { margin: 0; white-space: pre-line; overflow-wrap: anywhere; }
  @media (max-width: 600px) { .sum { grid-template-columns: 1fr; gap: 2px; } .sum dd { margin-bottom: 8px; } }
</style>
