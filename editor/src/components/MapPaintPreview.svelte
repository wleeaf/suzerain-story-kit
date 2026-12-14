<script lang="ts">
  // A map paint's preview: its region picture with the parts the writer ticks painted (each starts ticked), the parts
  // not painted shown faint, and the front band along the edge of what is painted. A part that follows war tiles can be
  // tried against a list of tiles held. The game's layer colours are not known here, so the layer's colours show as a
  // tint; in the game the paint takes them.
  import { app } from '../lib/state.svelte.ts';
  import { fromBase64 } from '../lib/images.ts';
  import { hexColour, paintPreview, partNumbers, partsUsed, tileList } from '../lib/mappaint.ts';
  import type { Item } from '../lib/model.ts';

  let { item = $bindable() }: { item: Item } = $props();
  const img = $derived(app.mod.images.find(i => i.name === item.regions));
  let canvas: HTMLCanvasElement | undefined = $state();
  let decoded = $state<{ name: string; w: number; h: number; parts: Uint8Array } | null>(null);
  let off = $state<Record<number, boolean>>({});
  let held = $state('');
  let problem = $state('');
  const used = $derived(decoded ? partsUsed(decoded.parts) : new Map<number, number>());
  const TINT: [number, number, number] = [107, 143, 90];

  // Decode the region picture once per picture (scaled down to at most 640 pixels wide for the preview).
  $effect(() => {
    const im = img;
    if (!im?.data) { decoded = null; return; }
    if (decoded?.name === im.name) return;
    const el = new Image();
    el.onload = () => {
      const s = Math.min(1, 640 / el.width), w = Math.max(1, Math.round(el.width * s)), h = Math.max(1, Math.round(el.height * s));
      const c = document.createElement('canvas'); c.width = w; c.height = h;
      const g = c.getContext('2d')!;
      g.imageSmoothingEnabled = false;
      g.drawImage(el, 0, 0, w, h);
      decoded = { name: im.name, w, h, parts: partNumbers(g.getImageData(0, 0, w, h).data, w, h) };
      problem = '';
    };
    el.onerror = () => { problem = 'The region picture can’t be read.'; };
    el.src = URL.createObjectURL(new Blob([fromBase64(im.data) as BlobPart], { type: 'image/png' }));
  });

  const painted = $derived.by(() => {
    const s = new Set<number>();
    const h = new Set(tileList(held));
    for (const p of item.parts as any[]) {
      const n = Number(p.index);
      if (off[n]) continue;
      const tiles = tileList(p.tiles);
      if (tiles.length > 0 && held.trim() && !tiles.some(t => h.has(t))) continue;
      s.add(n);
    }
    return s;
  });

  $effect(() => {
    if (!canvas || !decoded) return;
    const { w, h, parts } = decoded;
    canvas.width = w; canvas.height = h;
    const fill = item.fill === 'colour' ? hexColour(item.colour) ?? TINT : TINT;
    const bc = hexColour(item.bandColour) ?? [242, 132, 52];
    const scale = img ? w / img.w : 1;
    const band = item.band ? { r: bc[0], g: bc[1], b: bc[2], width: Math.max(1, Math.round((Number(item.bandWidth) || 6) * scale)) } : null;
    const px = paintPreview(parts, w, h, painted, fill, band);
    canvas.getContext('2d')!.putImageData(new ImageData(px as ImageDataArray, w, h), 0, 0);
  });

  const unlisted = $derived([...used.keys()].filter(k => !(item.parts as any[]).some(p => Number(p.index) === k)).sort((a, b) => a - b));
</script>

{#if !img}
  <p class="none">Upload a region picture under “Where it is drawn” to see the paint.</p>
{:else}
  <div class="pv">
    <canvas bind:this={canvas} aria-label="Preview of the map paint"></canvas>
    <div class="side">
      {#if problem}<small class="bad">{problem}</small>{/if}
      <fieldset>
        <legend>Painted in the preview</legend>
        {#each item.parts as p, i (i)}
          {@const n = Number(p.index)}
          <label class="tick"><input type="checkbox" checked={!off[n]} onchange={e => (off[n] = !(e.currentTarget as HTMLInputElement).checked)} />
            {p.name || `Part ${String.fromCharCode(65 + (i % 26))}`} <small>red {n}{used.has(n) ? '' : ' · not in the picture'}</small></label>
        {/each}
      </fieldset>
      <label class="held">War tiles held <input bind:value={held} placeholder="e.g. 1, 4, 5 (empty: ignore)" /></label>
      {#if unlisted.length}<small class="warn">The picture also has red {unlisted.join(', ')}, which no part uses.</small>{/if}
    </div>
  </div>
{/if}

<style>
  .pv { display: flex; gap: .8rem; align-items: flex-start; flex-wrap: wrap; }
  canvas { max-width: min(100%, 640px); border: 1px solid var(--rule); background: repeating-conic-gradient(#e8e2d4 0 25%, #f4efe3 0 50%) 0 0 / 16px 16px; image-rendering: pixelated; }
  .side { display: flex; flex-direction: column; gap: .4rem; min-width: 14rem; flex: 1; }
  fieldset { border: 1px solid var(--rule); padding: .3rem .6rem; margin: 0; }
  legend { font-size: .85em; color: var(--muted); }
  .tick { display: flex; gap: .4rem; align-items: baseline; }
  .tick small, .warn { color: var(--muted); }
  .held { display: flex; flex-direction: column; gap: .2rem; font-size: .9em; }
  .bad { color: var(--bad); font-weight: 600; }
  .none { color: var(--muted); }
</style>
