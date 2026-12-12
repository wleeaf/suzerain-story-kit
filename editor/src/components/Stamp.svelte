<script lang="ts">
  // A rubber stamp, inked on the page. It marks a real state (received, approved, returned, completed).
  let { text, sub = '', tone = 'red', rot = -6, size = 1, date = false }: {
    text: string; sub?: string; tone?: 'red' | 'violet' | 'green'; rot?: number; size?: number; date?: boolean;
  } = $props();
  const today = new Date().toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }).toUpperCase();
</script>
<span class="stamp stamp-in {tone}" style="--rot: {rot}deg; transform: rotate({rot}deg); font-size: {0.9 * size}rem">
  <span class="t">{text}</span>{#if sub || date}<span class="s">{sub || today}</span>{/if}
</span>
<style>
  .stamp { display: inline-flex; flex-direction: column; align-items: center; gap: .18em; text-align: center; }
  .s { font-family: var(--type); font-weight: 700; font-size: .72em; letter-spacing: .08em; border-top: 1.5px solid currentColor; padding-top: .2em; width: 100%; }
</style>
