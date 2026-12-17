<script lang="ts">
  // What the game says now (a text, a title, a cost), shown beside the writer's new words. Shown only: never copied
  // into the mod.
  let { label = 'The game says now', text }: { label?: string; text: string } = $props();
  /** The game's texts fill in values as they show ("{RiziaDLCText.King}"): shown as "…". */
  const shown = $derived(text.replace(/\{[A-Za-z_][\w.]*\}/g, '…').trim());
</script>

<div class="game">
  <span>{label}</span>
  <p class:empty={!shown}>{shown || '(empty)'}</p>
</div>

<style>
  .game { margin: 0 0 14px; }
  .game span { display: block; font-size: .93rem; color: var(--muted); margin-bottom: 4px; }
  .game p { margin: 0; padding: 8px 10px; background: var(--surface-2); border: 1px solid var(--line); border-radius: 5px; white-space: pre-wrap; max-height: 9.5rem; overflow: auto; line-height: 1.45; color: var(--text-2); }
  .game p.empty { color: var(--faint); font-style: italic; }
</style>
