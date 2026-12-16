<script lang="ts">
  // The tiles of a mod war map, drawn on its picture: draw a tile point by point (a click near a corner of another
  // tile snaps to it, so borders are shared), select a tile to set its ground, sea, fort and neighbours, or let the
  // editor work out the neighbours from the outlines. Points are kept as fractions of the picture.
  import { app } from '../lib/state.svelte.ts';
  import { imageUrl } from '../lib/images.ts';
  import { DEFENCES, compareTiles } from '../lib/warindex.ts';
  import { autoNeighbours, mapAspect, newMapTile, type MapTile } from '../lib/types/warmap.ts';
  import type { Item } from '../lib/model.ts';

  let { item = $bindable() }: { item: Item } = $props();
  const tiles = $derived(item.tiles as MapTile[]);
  const img = $derived(app.mod.images.find(i => i.name === item.picture));
  const A = $derived(mapAspect(app.mod, item));

  type Mode = 'select' | 'draw' | 'neighbours' | 'centre';
  const MODES: [Mode, string, string][] = [
    ['select', 'Select', 'Click a tile to see and change it.'],
    ['draw', 'Draw a tile', 'Click the corners of a new tile one after another; a click near a corner of another tile snaps to it. Then press “Finish the tile”.'],
    ['neighbours', 'Neighbours', 'Click tiles to make them neighbours of the selected tile, or to part them.'],
    ['centre', 'Token spot', 'Click inside the selected tile where its unit stands.'],
  ];
  let mode = $state<Mode>('select');
  let selected = $state('');
  let drawing = $state<[number, number][]>([]);
  let note = $state('');
  let svg: SVGSVGElement | undefined = $state();
  const sel = $derived(tiles.find(t => t.name === selected));

  const SNAP = 0.012;
  function point(e: MouseEvent): [number, number] | null {
    if (!svg) return null;
    const pt = svg.createSVGPoint(); pt.x = e.clientX; pt.y = e.clientY;
    const m = svg.getScreenCTM(); if (!m) return null;
    const p = pt.matrixTransform(m.inverse());
    let x = Math.min(1, Math.max(0, p.x / A)), y = Math.min(1, Math.max(0, p.y));
    // Snap to the nearest corner of another tile (or of the tile being drawn), in picture-height units.
    let best = SNAP;
    for (const c of [...tiles.flatMap(t => t.shape), ...drawing]) {
      const d = Math.hypot((c[0] - x) * A, c[1] - y);
      if (d < best) { best = d; x = c[0]; y = c[1]; }
    }
    return [Math.round(x * 1e5) / 1e5, Math.round(y * 1e5) / 1e5];
  }
  const tileAt = (e: MouseEvent) => (e.target as Element)?.closest?.('[data-tile]')?.getAttribute('data-tile') ?? '';

  function onClick(e: MouseEvent) {
    note = '';
    if (mode === 'draw') { const p = point(e); if (p) drawing.push(p); return; }
    const name = tileAt(e);
    if (mode === 'select') { selected = name; return; }
    if (mode === 'centre') {
      if (!sel) { note = 'Select a tile first.'; return; }
      const p = point(e); if (p) sel.centre = p;
      return;
    }
    if (mode === 'neighbours') {
      if (!sel) { selected = name; return; }
      if (!name || name === sel.name) return;
      const other = tiles.find(t => t.name === name)!;
      if (sel.neighbours.includes(name)) { sel.neighbours = sel.neighbours.filter(n => n !== name); other.neighbours = other.neighbours.filter(n => n !== sel.name); }
      else { sel.neighbours = [...sel.neighbours, name].sort(compareTiles); other.neighbours = [...other.neighbours, sel.name].sort(compareTiles); }
    }
  }
  function nextName() {
    let n = tiles.length + 1;
    while (tiles.some(t => t.name === `T${n}`)) n++;
    return `T${n}`;
  }
  function finish() {
    if (drawing.length < 3) { note = 'A tile needs at least three corners.'; return; }
    const t = newMapTile(nextName(), drawing.map(p => [p[0], p[1]] as [number, number]));
    tiles.push(t);
    drawing = []; selected = t.name; note = `Tile ${t.name} drawn. Draw the next, or select it to set it up.`;
  }
  function remove() {
    if (!sel || !confirm(`Delete tile ${sel.name}?`)) return;
    const name = sel.name;
    item.tiles = tiles.filter(t => t.name !== name).map(t => ({ ...t, neighbours: t.neighbours.filter(n => n !== name) }));
    selected = '';
  }
  function rename(v: string) {
    if (!sel) return;
    const to = v.trim();
    if (!/^[A-Za-z0-9_]+$/.test(to)) { note = 'A tile’s name may only use letters, digits and _.'; return; }
    if (tiles.some(t => t.name === to && t !== sel)) { note = `There is already a tile ${to}.`; return; }
    const from = sel.name;
    for (const t of tiles) t.neighbours = t.neighbours.map(n => n === from ? to : n);
    sel.name = to; selected = to;
  }
  function workOut() {
    const nb = autoNeighbours(tiles, A);
    for (const t of tiles) t.neighbours = nb[t.name] ?? [];
    note = `Neighbours worked out: ${tiles.reduce((s, t) => s + t.neighbours.length, 0) / 2} shared borders.`;
  }
  const pts = (s: [number, number][]) => s.map(([x, y]) => `${x * A},${y}`).join(' ');
  const mid = (t: MapTile): [number, number] => t.centre ? [t.centre[0] * A, t.centre[1]]
    : [t.shape.reduce((s, p) => s + p[0], 0) / Math.max(1, t.shape.length) * A, t.shape.reduce((s, p) => s + p[1], 0) / Math.max(1, t.shape.length)];
  const fs = $derived(Math.max(A, 1) / 60);
</script>

<div class="wm">
  {#if !img?.data}
    <div class="callout warn"><b>Upload the map picture first</b> (under “The picture” above). The tiles are drawn on it.</div>
  {/if}
  <div class="tools" role="toolbar" aria-label="What a click on the map does">
    {#each MODES as [m, label, hint]}
      <button class="small" class:on={mode === m} aria-pressed={mode === m} title={hint} onclick={() => { mode = m; note = ''; if (m !== 'draw') drawing = []; }}>{label}</button>
    {/each}
    <button class="ghost small" onclick={workOut} disabled={tiles.length < 2} title="Tiles whose outlines share a border become neighbours">Work out neighbours</button>
  </div>
  <p class="hint">{MODES.find(m => m[0] === mode)?.[2]}</p>
  {#if mode === 'draw'}
    <div class="tools">
      <span class="lab">Corners</span><span>{drawing.length}</span>
      <button class="small primary" disabled={drawing.length < 3} onclick={finish}>Finish the tile</button>
      {#if drawing.length}<button class="ghost small" onclick={() => drawing.pop()}>Undo the last corner</button><button class="ghost small" onclick={() => (drawing = [])}>Cancel</button>{/if}
    </div>
  {/if}
  {#if note}<p class="note" role="status">{note}</p>{/if}

  <div class="map game-look">
    <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions -->
    <svg bind:this={svg} viewBox="0 0 {A} 1" role="img" aria-label="The war map: click to draw or pick tiles" onclick={onClick} class:drawmode={mode === 'draw' || mode === 'centre'}>
      {#if img?.data}<image href={imageUrl(img)} x="0" y="0" width={A} height="1" preserveAspectRatio="none" />{:else}<rect x="0" y="0" width={A} height="1" class="blank" />{/if}
      {#each tiles as t (t.name)}
        <polygon data-tile={t.name} points={pts(t.shape)} class="tile" class:sea={t.type === 'Sea'} class:mount={t.ground === 'Mountain'}
          class:sel={selected === t.name} class:nb={!!sel && sel.neighbours.includes(t.name)}><title>Tile {t.name}</title></polygon>
      {/each}
      {#each tiles as t (t.name)}
        {@const c = mid(t)}
        <text x={c[0]} y={c[1]} font-size={fs}>{t.name}</text>
        {#if t.centre}<circle cx={c[0]} cy={c[1] + fs * 0.6} r={fs * 0.25} class="spot" />{/if}
      {/each}
      {#if drawing.length}
        <polyline points={pts(drawing)} class="drawing" />
        {#each drawing as p}<circle cx={p[0] * A} cy={p[1]} r={fs * 0.22} class="corner" />{/each}
      {/if}
    </svg>
  </div>

  <div class="inspect">
    {#if sel}
      <h5>Tile {sel.name} <small>{sel.neighbours.length ? `next to ${sel.neighbours.join(', ')}` : 'no neighbours yet'}</small></h5>
      <div class="grid">
        <label>Name <input value={sel.name} onchange={e => rename((e.target as HTMLInputElement).value)} /></label>
        <label>Kind <select bind:value={sel.type}><option value="Land">Land</option><option value="Sea">Sea</option></select></label>
        <label>Ground <select bind:value={sel.ground}><option value="Default">Plain</option><option value="Mountain">Mountains</option></select></label>
        <label>Fort <select bind:value={() => String(sel.fort), v => (sel.fort = Number(v))}><option value="0">none</option><option value="1">level 1</option><option value="2">level 2</option></select></label>
        <label>Defence <select bind:value={sel.defence}>{#each DEFENCES as [v, l]}<option value={v}>{l}</option>{/each}</select></label>
        <label class="chk"><input type="checkbox" bind:checked={sel.shore} /> On the shore</label>
      </div>
      <div class="tools">
        {#if sel.centre}<button class="ghost small" onclick={() => (sel.centre = null)}>Token in the middle again</button>{/if}
        <button class="ghost small x" onclick={remove}>Delete this tile</button>
      </div>
    {:else}
      <p class="muted">{tiles.length ? `${tiles.length} tiles. Click one on the map to set it up.` : 'No tiles yet. Choose “Draw a tile” and click the corners of the first.'}</p>
    {/if}
  </div>
</div>

<style>
  .wm { display: flex; flex-direction: column; gap: .5rem; }
  .tools { display: flex; flex-wrap: wrap; align-items: center; gap: .45rem; }
  .tools button.on { background: var(--form); color: var(--on-fill); border-color: var(--form); }
  .lab { font: 700 .82rem/1 var(--caps); color: var(--form); }
  .hint, .note { margin: 0; font-size: .86rem; color: var(--muted); }
  .note { color: var(--form); font-weight: 600; }
  .x:hover { color: var(--bad); }
  .map { border: 1px solid var(--rule); background: #dfe9ee; }
  svg { display: block; width: 100%; height: auto; max-height: 40rem; cursor: pointer; }
  svg.drawmode { cursor: crosshair; }
  .blank { fill: #e8e2d4; }
  .tile { fill: #6e93c9; fill-opacity: .28; stroke: #1d2a31; stroke-width: .0022; }
  .tile.sea { fill: #4f8fb8; }
  .tile.mount { fill: #8a7a5c; }
  .tile:hover { fill-opacity: .42; }
  .tile.nb { fill: #f3c741; fill-opacity: .45; }
  .tile.sel { stroke: #f6e04f; stroke-width: .005; fill-opacity: .5; }
  text { text-anchor: middle; dominant-baseline: middle; pointer-events: none; font-family: var(--body); font-weight: 700; fill: #0b1a22; paint-order: stroke; stroke: #fff; stroke-width: .002; }
  .spot { fill: #7a1712; pointer-events: none; }
  .drawing { fill: none; stroke: #1b1b1b; stroke-width: .003; stroke-dasharray: .01 .006; pointer-events: none; }
  .corner { fill: #f6e04f; stroke: #1b1b1b; stroke-width: .0015; pointer-events: none; }
  .inspect { border: 1px solid var(--rule); padding: .5rem .6rem; background: color-mix(in srgb, var(--surface) 44%, transparent); display: flex; flex-direction: column; gap: .4rem; }
  h5 { margin: .2rem 0 0; font: 700 1rem/1.2 var(--type); }
  h5 small { font-weight: 400; color: var(--muted); }
  .grid { display: flex; flex-wrap: wrap; gap: .6rem; align-items: flex-end; }
  .grid label { display: flex; flex-direction: column; gap: .15rem; font-size: .8rem; color: var(--muted); }
  .grid input:not([type="checkbox"]) { width: 7rem; }
  .chk { flex-direction: row !important; align-items: center; gap: .3rem; font-size: .9rem !important; }
</style>
