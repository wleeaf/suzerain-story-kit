<script lang="ts">
  // A small status badge (received, approved, returned, completed). `rot` and `size` are kept for older callers.
  let { text, sub = '', tone = 'red', date = false }: {
    text: string; sub?: string; tone?: 'red' | 'violet' | 'green'; rot?: number; size?: number; date?: boolean;
  } = $props();
  const today = new Date().toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
</script>
<span class="stamp {tone}"><span class="t">{text}</span>{#if sub || date}<span class="s">{sub || today}</span>{/if}</span>
<style>
  .s { font-weight: 500; font-size: .85em; }
</style>
