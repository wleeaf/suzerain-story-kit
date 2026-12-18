<script lang="ts">
  // A path or a line to paste, on a line of its own, with a button that copies it. Long text wraps; it is never cut.
  // kind 'path' marks a folder or file, 'command' a line for a terminal.
  let { text, label = 'Copy', kind }: { text: string; label?: string; kind?: 'path' | 'command' } = $props();
  let done = $state(false);
  async function copy() {
    try { await navigator.clipboard.writeText(text); done = true; setTimeout(() => (done = false), 1600); } catch { /* the text can still be selected by hand */ }
  }
</script>
<div class="copy" class:cmd={kind === 'command'}>
  {#if kind}<span class="kind" title={kind === 'command' ? 'Paste into a terminal' : 'A folder or file'} aria-hidden="true">
    {#if kind === 'command'}<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="m5 7 5 5-5 5M12 18h7" /></svg>
    {:else}<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><path d="M3 6.5A1.5 1.5 0 0 1 4.5 5H9l2 2.5h8.5A1.5 1.5 0 0 1 21 9v9.5a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 18.5z" /></svg>{/if}
  </span>{/if}
  <code>{text}</code>
  <button type="button" class="small" onclick={copy} aria-label="{label}: {text}">{done ? 'Copied' : label}</button>
</div>
<style>
  .copy { display: flex; align-items: stretch; margin: .45rem 0 .6rem; border: 1px solid var(--line); border-radius: var(--radius); background: var(--surface-2); max-width: 100%; }
  .kind { flex: none; display: grid; place-items: center; padding: 0 0 0 .6rem; color: var(--muted); }
  code { flex: 1; min-width: 0; display: block; padding: .45rem .7rem; border: none; background: none; font-size: .9rem; line-height: 1.45; white-space: pre-wrap; overflow-wrap: anywhere; user-select: all; }
  button { flex: none; align-self: stretch; border: none; border-left: 1px solid var(--line); border-radius: 0 var(--radius) var(--radius) 0; min-height: 0; }
</style>
