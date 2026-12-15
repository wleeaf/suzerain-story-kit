<script lang="ts">
  // A path or a line to paste, with a button that copies it.
  let { text, label = 'Copy' }: { text: string; label?: string } = $props();
  let done = $state(false);
  async function copy() {
    try { await navigator.clipboard.writeText(text); done = true; setTimeout(() => (done = false), 1600); } catch { /* the text can still be selected by hand */ }
  }
</script>
<div class="copy"><code>{text}</code><button type="button" class="small" onclick={copy} aria-label="{label}: {text}">{done ? 'Copied' : label}</button></div>
<style>
  .copy { display: flex; align-items: stretch; margin: .45rem 0 .6rem; border: 1px solid var(--line); border-radius: var(--radius); background: var(--surface-2); max-width: 100%; }
  code { flex: 1; min-width: 0; display: block; padding: .45rem .7rem; border: none; background: none; font-size: .9rem; overflow-x: auto; white-space: nowrap; overflow-wrap: normal; user-select: all; }
  button { flex: none; border: none; border-left: 1px solid var(--line); border-radius: 0 var(--radius) var(--radius) 0; min-height: 0; }
</style>
