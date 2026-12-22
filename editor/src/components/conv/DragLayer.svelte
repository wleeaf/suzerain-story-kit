<script lang="ts">
  // What a drag in the conversation table shows: the line where the step would go, and its name by the pointer.
  import { drag } from '../../lib/drag.svelte.ts';
</script>

{#if drag.on}
  {#if drag.line}<div class="line" style="left: {drag.line.x}px; top: {drag.line.y - 1}px; width: {drag.line.w}px"></div>{/if}
  <div class="chip" style="left: {Math.min(drag.x + 14, innerWidth - 190)}px; top: {drag.y + 12}px">{drag.label}{#if drag.no}<small class="no">{drag.no[0].toUpperCase() + drag.no.slice(1)}</small>{:else if drag.where}<small>{drag.where}</small>{/if}</div>
{/if}

<style>
  .line { position: fixed; z-index: 90; height: 3px; border-radius: 2px; background: var(--accent); pointer-events: none; }
  .line::before { content: ''; position: absolute; left: -4px; top: -3px; width: 9px; height: 9px; border-radius: 50%; background: var(--accent); }
  .chip { position: fixed; z-index: 91; max-width: 260px; padding: 4px 10px; border: 1px solid var(--accent); border-radius: 6px; background: var(--surface); color: var(--text); font-size: .93rem;
          overflow: hidden; text-overflow: ellipsis; white-space: nowrap; pointer-events: none; }
  .chip small.no { color: var(--bad); white-space: normal; }
  .chip small { display: block; color: var(--muted); font-size: .85rem; }
  :global(html.dragging-step) { overflow-anchor: none; }
  :global(html.dragging-step), :global(html.dragging-step *) { cursor: grabbing !important; user-select: none !important; -webkit-user-select: none !important; }
</style>
