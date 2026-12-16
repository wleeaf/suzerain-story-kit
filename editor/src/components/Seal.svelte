<script module lang="ts">
  // The kit's own seal: a guilloche rosette, computed here (original artwork, no game art).
  // Each band is K closed curves r(t) = R + A·sin(n·t + phase), with the phase stepped so they weave.
  function band(c: number, R: number, A: number, n: number, K: number, steps = 360): string[] {
    const out: string[] = [];
    for (let k = 0; k < K; k++) {
      const ph = (k / K) * Math.PI * 2;
      let d = '';
      for (let s = 0; s <= steps; s++) {
        const t = (s / steps) * Math.PI * 2;
        const r = R + A * Math.sin(n * t + ph);
        d += `${s ? 'L' : 'M'}${(c + r * Math.cos(t)).toFixed(2)} ${(c + r * Math.sin(t)).toFixed(2)}`;
      }
      out.push(d + 'Z');
    }
    return out;
  }
  function star(c: number, r1: number, r2: number, p: number): string {
    let d = '';
    for (let i = 0; i < p * 2; i++) {
      const a = (i / (p * 2)) * Math.PI * 2 - Math.PI / 2, r = i % 2 ? r2 : r1;
      d += `${i ? 'L' : 'M'}${(c + r * Math.cos(a)).toFixed(2)} ${(c + r * Math.sin(a)).toFixed(2)}`;
    }
    return d + 'Z';
  }
  const BIG = { outer: band(100, 63, 8.5, 18, 12), inner: band(100, 41, 7, 12, 9), core: band(100, 22, 3.2, 8, 6), star: star(100, 11, 4.6, 8) };
  const SMALL = { outer: band(20, 13.2, 3.4, 10, 7, 200), star: star(20, 6.2, 2.6, 6) };
</script>

<script lang="ts">
  let { size = 38, big = false }: { size?: number; big?: boolean } = $props();
  const uid = $props.id();
</script>

{#if big}
  <svg class="seal big" width={size} height={size} viewBox="0 0 200 200" aria-hidden="true">
    <defs><path id="{uid}-ring" d="M100 100m-83 0a83 83 0 1 1 166 0a83 83 0 1 1-166 0" /></defs>
    {#snippet art()}
      <circle cx="100" cy="100" r="97" stroke-width="1.6" /><circle cx="100" cy="100" r="93.5" stroke-width=".6" />
      <circle cx="100" cy="100" r="74.5" stroke-width=".9" /><circle cx="100" cy="100" r="72.5" stroke-width=".4" />
      {#each BIG.outer as d}<path {d} stroke-width=".45" />{/each}
      {#each BIG.inner as d}<path {d} stroke-width=".45" />{/each}
      <circle cx="100" cy="100" r="30" stroke-width=".7" />
      {#each BIG.core as d}<path {d} stroke-width=".4" />{/each}
      <path d={BIG.star} stroke-width=".8" />
    {/snippet}
    <g class="emboss" fill="none" stroke-opacity=".75" transform="translate(-.7 -.7)">{@render art()}</g>
    <g fill="none" stroke="currentColor">{@render art()}</g>
    <text class="ringtext" fill="currentColor"><textPath href="#{uid}-ring" startOffset="0">STORY KIT PRINTING OFFICE ✦ UNOFFICIAL FAN TOOL ✦ REV. 4.0 ✦</textPath></text>
  </svg>
{:else}
  <svg class="seal" width={size} height={size} viewBox="0 0 40 40" aria-hidden="true">
    <circle cx="20" cy="20" r="19.4" fill="#f3ead0" />
    <circle cx="20" cy="20" r="18.4" fill="none" stroke="#16625b" stroke-width="1" />
    <circle cx="20" cy="20" r="17.2" fill="none" stroke="#16625b" stroke-width=".35" />
    <g fill="none" stroke="#16625b" stroke-width=".38">{#each SMALL.outer as d}<path {d} />{/each}</g>
    <path d={SMALL.star} fill="#bf2a24" />
  </svg>
{/if}

<style>
  .seal { flex: none; display: block; }
  .big { color: var(--form); }
  .emboss { stroke: var(--surface); }
  .ringtext { font: 700 11.4px var(--caps); letter-spacing: 1.55px; }
</style>
