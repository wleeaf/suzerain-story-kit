<script lang="ts">
  // Text that types itself out like a teleprinter, after an optional delay. Instant with reduced motion.
  // The full text is laid out from the start (the rest is invisible), so nothing jumps while it types.
  import { ms } from '../lib/motion.ts';
  let { text, delay = 0, speed = 9 }: { text: string; delay?: number; speed?: number } = $props();
  let n = $state(0);
  $effect(() => {
    const full = text.length, per = ms(speed);
    if (!per) { n = full; return; }
    n = 0;
    const t0 = performance.now() + delay;
    let raf = requestAnimationFrame(function tick(t) {
      n = Math.max(0, Math.min(full, Math.floor((t - t0) / per)));
      if (n < full) raf = requestAnimationFrame(tick);
    });
    return () => cancelAnimationFrame(raf);
  });
</script>
<span class="vh">{text}</span><span aria-hidden="true">{text.slice(0, n)}{#if n > 0 && n < text.length}<span class="caret"></span>{/if}<span class="rest">{text.slice(n)}</span></span>
<style>
  .rest { visibility: hidden; }
  .caret { position: relative; }
  .caret::after { content: ""; position: absolute; left: 0; bottom: -.1em; width: .55em; height: 1.1em; background: currentColor; opacity: .55; }
</style>
