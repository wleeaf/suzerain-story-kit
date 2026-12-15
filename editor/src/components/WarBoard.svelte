<script lang="ts">
  // The board of a war operation on the Pales war map, drawn from the war index: click tiles to make them take part,
  // set who holds them, forts and flags, place the enemy's units and cities, and draw supply lines. Changes that only
  // apply under a rule ("variants" for tiles, "layouts" for enemy units) are edited one at a time.
  import RuleEditor from './RuleEditor.svelte';
  import Typeahead from './Typeahead.svelte';
  import { app, warNow } from '../lib/state.svelte.ts';
  import type { Item } from '../lib/model.ts';
  import {
    DEFENCES, FLAGS, boardCities, boardLayouts, boardLines, boardProblems, boardTiles, compareTiles, copyTemplate, effectiveTile,
    newBoard, tileOf, unitLabel, unitOf, knowsGame, type Board, type KitUnit, type TileEdit,
  } from '../lib/warindex.ts';
  import { withModUnits } from '../lib/types/unittype.ts';
  import { MAP_PREFIX, boardWar, mapAspect, modMaps } from '../lib/types/warmap.ts';
  import { imageUrl } from '../lib/images.ts';

  let { item = $bindable() }: { item: Item } = $props();
  const b = $derived(item.board as Board);
  // On a war map of the mod, the board is that map's tiles (and its picture under them).
  // (without the war index, a board on a mod map stands on the map alone: the mod's own unit types are added to it)
  const w = $derived.by(() => { const bw = boardWar(withModUnits(warNow(), app.mod), app.mod, b.template); return bw && !knowsGame(bw) ? withModUnits(bw, app.mod) : bw; });
  const modMap = $derived(b.template.startsWith(MAP_PREFIX) ? app.mod.items.find(i => i.type === 'warmap' && MAP_PREFIX + i.key === b.template) : undefined);
  const mapPic = $derived(modMap ? app.mod.images.find(i => i.name === modMap.picture) : undefined);

  type Mode = 'select' | 'take' | 'owner' | 'fort' | 'units' | 'lines';
  const MODES: [Mode, string, string][] = [
    ['select', 'Select', 'Click a tile to see and change everything about it.'],
    ['take', 'Take part', 'Click a tile to add it to the operation or leave it out.'],
    ['owner', 'Who holds it', 'Click a tile to give it to the other side.'],
    ['fort', 'Fort', 'Click a tile to raise its fort (none, 1, 2, none …).'],
    ['units', 'Units', 'Click a tile to place the unit picked below, or to remove the unit on it.'],
    ['lines', 'Supply lines', 'Click tiles one after another to draw a supply line, then press “Finish the line”.'],
  ];
  let mode = $state<Mode>('select');
  let selected = $state('');
  /** -1: the changes that always apply; otherwise a variant (changes under a rule). */
  let variant = $state(-1);
  let layout = $state(0);
  let unitType = $state('LandUnit_Infantry');
  let citySide = $state('Player');
  let drawing = $state<string[]>([]);
  let note = $state('');

  const tiles = $derived(w ? new Set(boardTiles(w, b)) : new Set<string>());
  const layouts = $derived(w ? boardLayouts(w, b) : []);
  const cities = $derived(w ? boardCities(w, b) : []);
  const lines = $derived(w ? boardLines(w, b) : []);
  const problems = $derived(w ? boardProblems(w, b) : []);
  const ops = $derived((w?.operations ?? []).filter(o => !o.operation.startsWith(MAP_PREFIX)));
  const maps = $derived(modMaps(app.mod));
  // The game's cities stand on the Pales map; on a war map of the mod only its own cities can be placed.
  const units = $derived((w?.unitTypes ?? []).filter(u => u.class === 'LandUnit' || u.class === 'NavalUnit' || (u.class === 'City' && (!modMap || (u as any).mine))));
  $effect(() => { if (units.length && !units.some(u => u.name === unitType)) unitType = units[0].name; });
  const unitsHere = $derived(layouts[layout]?.units ?? []);
  // Fit the view to the tiles (the map's panels reach further than the board).
  const view = $derived.by(() => {
    const ts = w?.map.tiles ?? [];
    if (!ts.length) { const [x0, y0, x1, y1] = w?.map.bounds ?? [0, 0, 1, 1]; return { x: x0, y: -y1, w: x1 - x0, h: y1 - y0 }; }
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const t of ts) for (const [x, y] of t.shape.length ? t.shape : [[t.centre[0] - t.size[0] / 2, t.centre[1] - t.size[1] / 2], [t.centre[0] + t.size[0] / 2, t.centre[1] + t.size[1] / 2]]) {
      x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
    }
    const m = Math.max(x1 - x0, y1 - y0) * 0.02;
    return { x: x0 - m, y: -y1 - m, w: x1 - x0 + 2 * m, h: y1 - y0 + 2 * m };
  });
  const stateOf = (name: string) => w ? effectiveTile(w, b, name, variant) : null;
  const pts = (name: string) => {
    const t = tileOf(w, name)!;
    if (t.shape.length >= 3) return t.shape.map(([x, y]) => `${x},${-y}`).join(' ');
    const [cx, cy] = t.centre, [sw, sh] = t.size;
    return [[cx - sw / 2, cy - sh / 2], [cx + sw / 2, cy - sh / 2], [cx + sw / 2, cy + sh / 2], [cx - sw / 2, cy + sh / 2]].map(([x, y]) => `${x},${-y}`).join(' ');
  };
  const centre = (name: string) => { const t = tileOf(w, name); return t ? [t.centre[0], -t.centre[1]] : [0, 0]; };
  const glyph = (unit: string) => {
    const u = unitOf(w, unit);
    if (u?.class === 'City') return '★';
    const l = unitLabel(w, unit).replace(/^House /, '');
    return l.slice(0, 3);
  };
  const fontSize = $derived(Math.max(view.w, view.h) / 75);

  // ---- writing to the board: lists that are the template's become the writer's own on the first change ----
  function ownTiles(): string[] { if (!b.tiles) b.tiles = [...boardTiles(w, b)]; return b.tiles; }
  function ownLines(): string[][] { if (!b.supplyLines) b.supplyLines = boardLines(w, b).map(l => [...l]); return b.supplyLines; }
  function ownLayouts() { if (!b.layouts) b.layouts = boardLayouts(w, b).map(g => ({ when: g.when, units: g.units.map(u => ({ ...u })) })); return b.layouts; }
  function ownCities(): KitUnit[] { if (!b.cities) b.cities = boardCities(w, b).map(c => ({ ...c })); return b.cities; }
  function edits(): Record<string, TileEdit> { return variant < 0 ? b.setup : b.variants[variant].tiles; }
  function setTile(name: string, change: TileEdit) {
    const e = edits();
    e[name] = { ...(e[name] ?? {}), ...change };
  }

  function toggleTake(name: string) {
    const list = ownTiles();
    const i = list.indexOf(name);
    if (i >= 0) {
      list.splice(i, 1);
      delete b.setup[name];
      for (const v of b.variants) delete v.tiles[name];
      if (b.layouts) for (const g of b.layouts) g.units = g.units.filter(u => u.tile !== name);
      if (b.cities) b.cities = b.cities.filter(c => c.tile !== name);
      if (b.supplyLines) b.supplyLines = b.supplyLines.filter(l => !l.includes(name));
    } else { list.push(name); list.sort(compareTiles); }
  }
  function cycleOwner(name: string) {
    const s = stateOf(name)!;
    const order = s.type === 'Sea' ? ['EmptySea', 'Player', 'Enemy'] : ['Player', 'Enemy'];
    setTile(name, { owner: order[(order.indexOf(s.owner) + 1) % order.length] });
  }
  function cycleFort(name: string) { setTile(name, { fort: ((stateOf(name)!.fort ?? 0) + 1) % 3 }); }
  function placeUnit(name: string) {
    const u = unitOf(w, unitType);
    if (!u) return;
    if (u.class === 'City') {
      const list = ownCities();
      const i = list.findIndex(c => c.tile === name);
      if (i >= 0) list.splice(i, 1); else list.push({ tile: name, unit: unitType, side: citySide });
      return;
    }
    const ls = ownLayouts();
    if (!ls.length) ls.push({ when: '', units: [] });
    const g = ls[Math.min(layout, ls.length - 1)];
    const i = g.units.findIndex(x => x.tile === name);
    if (i >= 0) g.units.splice(i, 1);
    else {
      const sea = stateOf(name)?.type === 'Sea';
      if (sea !== (u.class === 'NavalUnit')) { note = sea ? `${unitLabel(w, unitType)} can’t stand on sea tile ${name}. Pick a ship.` : `${unitLabel(w, unitType)} is a ship; tile ${name} is land.`; return; }
      g.units.push({ tile: name, unit: unitType, side: 'Enemy' });
    }
  }
  function click(name: string) {
    if (!w) return;
    note = '';
    if (mode !== 'take' && mode !== 'select' && !tiles.has(name)) { note = `Tile ${name} doesn’t take part yet. Use “Take part” first.`; selected = name; return; }
    if (mode === 'take') toggleTake(name);
    else if (mode === 'owner') cycleOwner(name);
    else if (mode === 'fort') cycleFort(name);
    else if (mode === 'units') placeUnit(name);
    else if (mode === 'lines') {
      const last = drawing.at(-1);
      if (last === name) drawing = drawing.slice(0, -1);
      else if (last && !(tileOf(w, last)?.neighbours ?? []).includes(name)) note = `Tile ${name} doesn’t touch tile ${last}. A supply line runs through neighbouring tiles.`;
      else drawing = [...drawing, name];
    }
    selected = name;
  }
  function onBoardClick(e: MouseEvent) {
    const name = (e.target as Element | null)?.closest('[data-tile]')?.getAttribute('data-tile');
    if (name) click(name);
  }
  function onKey(e: KeyboardEvent) {
    if (e.key === 'Escape') drawing = [];
    if (e.key === 'Enter' && selected) click(selected);
  }
  function finishLine() {
    if (drawing.length >= 2) ownLines().push([...drawing]);
    drawing = [];
  }
  function copyFirst() {
    if (!w) return;
    const first = modMap ? { operation: b.template } : ops.find(o => o.operation === 'Operation_1') ?? ops[0];
    if (!first) return;
    const changed = b.tiles || b.layouts || b.cities || b.supplyLines || Object.keys(b.setup).length || b.variants.length;
    if (changed && !confirm('Replace this board with a copy of the game’s operation? Your changes to the board are lost.')) return;
    item.board = copyTemplate(w, first.operation);
    variant = -1; layout = 0; selected = '';
  }
  function clearBoard() {
    if (!confirm('Start again from the template? Your changes to the board are lost.')) return;
    item.board = { ...newBoard(), template: b.template };
    variant = -1; layout = 0;
  }
  function addVariant() { b.variants.push({ when: '', tiles: {} }); variant = b.variants.length - 1; }
  function removeVariant() { if (variant < 0) return; b.variants.splice(variant, 1); variant = -1; }
  function addLayout() { const ls = ownLayouts(); ls.push({ when: '', units: [] }); layout = ls.length - 1; }
  function removeLayout() { const ls = ownLayouts(); ls.splice(layout, 1); layout = Math.max(0, layout - 1); }
  function clearTile(name: string) { delete edits()[name]; }
  const sel = $derived(selected && w ? { map: tileOf(w, selected), s: stateOf(selected)!, inOp: tiles.has(selected) } : null);
  const tileOptions = $derived((w?.map.tiles ?? []).map(t => ({ value: t.name, label: `Tile ${t.name}`, detail: t.type === 'Sea' ? 'Sea' : t.ground === 'Mountain' ? 'Mountains' : 'Land' })));
  const here = $derived(!selected ? [] : [...cities.filter(c => c.tile === selected).map(c => `${unitLabel(w, c.unit)}, held by ${c.side === 'Enemy' ? 'the enemy' : 'us'}`),
    ...unitsHere.filter(u => u.tile === selected).map(u => `Enemy ${unitLabel(w, u.unit)}`)]);
  const OWNER_LABEL: Record<string, string> = { Player: 'Us', Enemy: 'The enemy', EmptySea: 'Nobody (open sea)' };
</script>

{#if app.mod.pack !== 'StoryPack_Rizia'}
  <div class="callout bad"><b>Only the Rizia story has a war map.</b> Pick Rizia on the Overview page to set up the board.</div>
{:else if !w}
  <div class="callout warn"><b>The war index isn’t connected.</b> The board is drawn from <code>war-index.json</code>, which the runtime writes next to the game index the first time you open a war in the game (or <code>tools/war-index.py</code> makes it from the game files). Connect it on the <a href="#/setup">Set up</a> page. Until then the operation uses the board of the game’s {b.template.replace('_', ' ')} as it is.</div>
{:else}
{#if !knowsGame(w)}
  <div class="callout warn"><b>The war index isn’t connected.</b> This board is on your own war map, so it is drawn, checked and written out without it. Only the game’s unit types are missing: you can place your own unit types, and units already on the board stay as they are. Connect <code>war-index.json</code> on the <a href="#/setup">Set up</a> page to place the game’s units and check them.</div>
{/if}
<div class="board">
  <div class="bar">
    <label class="from">Starts from
      <select bind:value={b.template} aria-label="The game operation the board starts from">
        <optgroup label="The game’s operations (Pales map)">
          {#each ops as o}<option value={o.operation}>{o.operation.replace(/_/g, ' ')} ({o.tiles?.length ?? 0} tiles)</option>{/each}
        </optgroup>
        {#if maps.length}<optgroup label="Your war maps">
          {#each maps as m}<option value={m.value}>{m.label} ({m.tiles} tiles)</option>{/each}
        </optgroup>{/if}
      </select>
    </label>
    <button class="small" onclick={copyFirst}>{modMap ? 'Copy the map’s tiles to change them' : 'Copy the game’s first Pales operation'}</button>
    <button class="ghost small" onclick={clearBoard}>Start again</button>
    <small class="muted">{b.tiles ? '' : 'Tiles, units and supply lines are the template’s until you change them.'}</small>
  </div>

  <div class="tools" role="toolbar" aria-label="What a click on a tile does">
    {#each MODES as [m, label, hint]}
      <button class="small" class:on={mode === m} aria-pressed={mode === m} title={hint} onclick={() => { mode = m; note = ''; if (m !== 'lines') drawing = []; }}>{label}</button>
    {/each}
  </div>
  <p class="hint">{MODES.find(m => m[0] === mode)?.[2]}</p>

  {#if mode === 'select' || mode === 'owner' || mode === 'fort'}
    <div class="layer">
      <span class="lab">Tile changes</span>
      <select bind:value={variant} aria-label="Which tile changes to edit">
        <option value={-1}>Always</option>
        {#each b.variants as v, i}<option value={i}>Only if rule {i + 1}{v.when ? '' : ' (no rule yet)'}</option>{/each}
      </select>
      <button class="ghost small" onclick={addVariant}>+ Changes under a rule</button>
      {#if variant >= 0}<button class="ghost small x" onclick={removeVariant}>Remove these</button>{/if}
    </div>
    {#if variant >= 0 && b.variants[variant]}
      <div class="rule"><small>These changes apply on top of “Always” while this rule holds (checked when a phase opens; the first rule that holds is used):</small>
        <RuleEditor bind:value={b.variants[variant].when} empty="Pick a rule" /></div>
    {/if}
  {:else if mode === 'units'}
    <div class="layer">
      <span class="lab">Unit</span>
      <select bind:value={unitType} aria-label="Unit to place">
        {#each units as u}<option value={u.name}>{unitLabel(w, u.name)}</option>{/each}
      </select>
      {#if unitOf(w, unitType)?.class === 'City'}
        <select bind:value={citySide} aria-label="Who holds the city"><option value="Player">held by us</option><option value="Enemy">held by the enemy</option></select>
      {:else}
        <span class="lab">in enemy layout</span>
        <select bind:value={layout} aria-label="Enemy layout">
          {#each layouts as g, i}<option value={i}>{i + 1}{g.when ? ' (with a rule)' : layouts.length > 1 ? ' (always)' : ''}</option>{/each}
          {#if !layouts.length}<option value={0}>1</option>{/if}
        </select>
        <button class="ghost small" onclick={addLayout}>+ Another layout</button>
        {#if layouts.length > 1}<button class="ghost small x" onclick={removeLayout}>Remove this layout</button>{/if}
      {/if}
    </div>
    {#if layouts.length > 1 && b.layouts?.[layout]}
      <div class="rule"><small>The game uses the first layout whose rule holds (e.g. the deployment the player chose). Leave the last one without a rule.</small>
        <RuleEditor bind:value={b.layouts[layout].when} empty="Always (if no layout before it holds)" /></div>
    {/if}
  {:else if mode === 'lines'}
    <div class="layer">
      <span class="lab">Drawing</span><span class="draw">{drawing.length ? drawing.join(' → ') : 'click the first tile'}</span>
      <button class="small primary" disabled={drawing.length < 2} onclick={finishLine}>Finish the line</button>
      {#if drawing.length}<button class="ghost small" onclick={() => (drawing = [])}>Cancel</button>{/if}
    </div>
  {/if}
  {#if note}<p class="note" role="status">{note}</p>{/if}

  <div class="map">
    <!-- Keyboard: pick a tile in the field under the map, then Enter here applies the tool to it; Escape stops a line. -->
    <!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
    <svg viewBox="{view.x} {view.y} {view.w} {view.h}" role="application" aria-label="The war map: click a tile" tabindex="0"
      onclick={onBoardClick} onkeydown={onKey}>
      {#if mapPic?.data}<image href={imageUrl(mapPic)} x="0" y="0" width={mapAspect(app.mod, modMap!)} height="1" preserveAspectRatio="none" opacity=".75" />{/if}
      {#each w.map.tiles as t (t.name)}
        {@const s = stateOf(t.name)}
        {@const on = tiles.has(t.name)}
        <polygon data-tile={t.name} points={pts(t.name)}
          class="tile {on ? (s?.owner ?? '').toLowerCase() : 'off'}" class:sea={t.type === 'Sea'} class:sel={selected === t.name}
          class:mount={t.ground === 'Mountain'} class:drawn={drawing.includes(t.name)}>
          <title>Tile {t.name}{on ? ` · ${OWNER_LABEL[s?.owner ?? ''] ?? ''}${s?.fort ? ` · fort ${s.fort}` : ''}` : ' · not taking part'}</title>
        </polygon>
      {/each}
      {#each lines as l, i}
        <polyline class="line" points={l.map(n => centre(n).join(',')).join(' ')}><title>Supply line {i + 1}</title></polyline>
      {/each}
      {#if drawing.length > 1}<polyline class="line drawing" points={drawing.map(n => centre(n).join(',')).join(' ')} />{/if}
      {#each w.map.tiles as t (t.name)}
        {@const s = stateOf(t.name)}
        {#if tiles.has(t.name)}
          {@const [x, y] = centre(t.name)}
          <text class="num" x={x} y={y - fontSize * 0.9} font-size={fontSize * .8}>{t.name}</text>
          {#if s?.fort}<text class="fort" x={x} y={y + fontSize * 1.6} font-size={fontSize}>{'▲'.repeat(s.fort)}</text>{/if}
        {/if}
      {/each}
      {#each cities as c}
        {@const [x, y] = centre(c.tile)}
        <text class="city {c.side === 'Enemy' ? 'enemy' : 'player'}" x={x} y={y + fontSize * .45} font-size={fontSize * 1.5}>★<title>{unitLabel(w, c.unit)}, held by {c.side === 'Enemy' ? 'the enemy' : 'us'}</title></text>
      {/each}
      {#each unitsHere as u}
        {@const [x, y] = centre(u.tile)}
        <g class="unit"><circle cx={x} cy={y} r={fontSize * 1.05} /><text x={x} y={y + fontSize * .35} font-size={fontSize * .85}>{glyph(u.unit)}</text><title>{unitLabel(w, u.unit)}</title></g>
      {/each}
    </svg>
    <div class="legend" aria-hidden="true">
      <span><i class="sw player"></i>Ours</span><span><i class="sw enemy"></i>Enemy</span><span><i class="sw emptysea"></i>Open sea</span>
      <span><i class="sw off"></i>Not taking part</span><span>▲ fort</span><span>★ city</span><span class="lk">— supply line</span>
      <span>{tiles.size} tiles · {unitsHere.length} enemy units{layouts.length > 1 ? ` in layout ${layout + 1}` : ''} · {cities.length} cities · {lines.length} supply lines</span>
    </div>
  </div>

  <div class="inspect">
    <div class="goto"><span class="lab">Tile</span><div class="grow"><Typeahead value={selected} options={tileOptions} placeholder="Pick a tile, or click one" onpick={o => (selected = o.value)} /></div></div>
    {#if sel}
      <h5>Tile {selected} <small>{sel.map?.type === 'Sea' ? 'sea' : sel.map?.ground === 'Mountain' ? 'land, mountains' : 'land'}{sel.map?.neighbours.length ? ` · touches ${sel.map.neighbours.join(', ')}` : ''}</small></h5>
      <label class="chk"><input type="checkbox" checked={sel.inOp} onchange={() => toggleTake(selected)} /> Takes part in the operation</label>
      {#if sel.inOp}
        <div class="grid">
          <label>Held by
            <select value={sel.s.owner} onchange={e => setTile(selected, { owner: (e.target as HTMLSelectElement).value })}>
              {#each sel.map?.type === 'Sea' ? ['EmptySea', 'Player', 'Enemy'] : ['Player', 'Enemy'] as o}<option value={o}>{OWNER_LABEL[o]}</option>{/each}
            </select></label>
          <label>Fort
            <select value={String(sel.s.fort)} onchange={e => setTile(selected, { fort: Number((e.target as HTMLSelectElement).value) })}>
              <option value="0">none</option><option value="1">level 1</option><option value="2">level 2</option>
            </select></label>
          <label>Defence
            <select value={sel.s.defence} onchange={e => setTile(selected, { defence: (e.target as HTMLSelectElement).value })}>
              {#each DEFENCES as [v, l]}<option value={v}>{l}</option>{/each}
            </select></label>
        </div>
        <div class="flags">
          {#each FLAGS as [f, l]}
            <label class="chk"><input type="checkbox" checked={sel.s.flags.includes(f)}
              onchange={e => setTile(selected, { flags: (e.target as HTMLInputElement).checked ? [...sel.s.flags, f] : sel.s.flags.filter(x => x !== f) })} /> {l}</label>
          {/each}
        </div>
        {#if edits()[selected]}<button class="ghost small" onclick={() => clearTile(selected)}>Undo my changes to this tile{variant >= 0 ? ' (under this rule)' : ''}</button>{/if}
        <p class="here">{here.length ? here.join(' · ') : 'No unit or city here.'}</p>
      {/if}
    {:else}
      <p class="muted">Click a tile on the map to see it here.</p>
    {/if}
    {#if lines.length}
      <h5>Supply lines</h5>
      <ol class="lines">
        {#each lines as l, i}<li>{l.join(' → ')} <button class="ghost small x" aria-label="Remove supply line {i + 1}" onclick={() => ownLines().splice(i, 1)}>✕</button></li>{/each}
      </ol>
    {/if}
  </div>

  {#if problems.length}
    <ul class="probs">{#each problems as p}<li class={p.level}>{p.text}</li>{/each}</ul>
  {/if}
</div>
{/if}

<style>
  .board { display: flex; flex-direction: column; gap: .5rem; }
  .bar, .layer, .tools { display: flex; flex-wrap: wrap; align-items: center; gap: .45rem; }
  .from { display: flex; align-items: center; gap: .4rem; font: 700 .78rem/1 var(--caps); letter-spacing: .08em; text-transform: uppercase; color: var(--form); }
  .from select { text-transform: none; letter-spacing: 0; font: inherit; font-family: var(--body); font-weight: 400; }
  .tools button.on { background: var(--form); color: #fff; border-color: var(--form); }
  .lab { font: 700 .74rem/1 var(--caps); letter-spacing: .08em; text-transform: uppercase; color: var(--form); }
  .hint, .note { margin: 0; font-size: .86rem; color: var(--muted); }
  .note { color: var(--bad); font-weight: 600; }
  .rule { border-left: 3px solid var(--form); padding-left: .5rem; }
  .rule small { color: var(--muted); display: block; margin-bottom: .2rem; }
  .draw { font-family: var(--type); }
  .x:hover { color: var(--bad); }
  .map { border: 1px solid var(--rule); background: #dfe9ee; }
  svg { display: block; width: 100%; height: auto; max-height: 34rem; cursor: pointer; }
  svg:focus-visible { outline: 3px solid var(--form); }
  .tile { stroke: #2b3a42; stroke-width: .0016; transition: fill .12s; }
  .tile.off { fill: #c9ced1; fill-opacity: .55; stroke-dasharray: .006 .004; }
  .tile.off.sea { fill: #b8cad4; }
  .tile.player { fill: #6e93c9; }
  .tile.enemy { fill: #c7615a; }
  .tile.emptysea { fill: #9cc3dc; }
  .tile.mount:not(.off) { fill-opacity: .82; }
  .tile:hover { stroke-width: .004; }
  .tile.sel { stroke: #f6e04f; stroke-width: .006; }
  .tile.drawn { stroke: #1b1b1b; stroke-width: .005; }
  .line { fill: none; stroke: #f3c741; stroke-width: .006; stroke-linejoin: round; stroke-linecap: round; pointer-events: none; }
  .line.drawing { stroke: #1b1b1b; stroke-dasharray: .01 .006; }
  text { text-anchor: middle; pointer-events: none; font-family: var(--body); }
  .num { fill: #0b1a22; opacity: .7; }
  .fort { fill: #1d1d1d; }
  .city.player { fill: #0f2f66; } .city.enemy { fill: #5b0c08; }
  .unit circle { fill: #7a1712; stroke: #fff; stroke-width: .002; pointer-events: none; }
  .unit text { fill: #fff; font-weight: 700; }
  .legend { display: flex; flex-wrap: wrap; gap: .3rem .9rem; padding: .35rem .5rem; font-size: .78rem; color: var(--muted); background: #fff8; }
  .sw { display: inline-block; width: .8rem; height: .8rem; margin-right: .25rem; vertical-align: -.1rem; border: 1px solid #2b3a42; }
  .sw.player { background: #6e93c9; } .sw.enemy { background: #c7615a; } .sw.emptysea { background: #9cc3dc; } .sw.off { background: #c9ced1; }
  .lk { color: #b48a10; font-weight: 700; }
  .inspect { border: 1px solid var(--rule); padding: .5rem .6rem; background: #ffffff70; display: flex; flex-direction: column; gap: .4rem; }
  .goto { display: flex; align-items: center; gap: .5rem; }
  .grow { flex: 1; }
  h5 { margin: .2rem 0 0; font: 700 1rem/1.2 var(--type); }
  h5 small { font-weight: 400; color: var(--muted); }
  .grid { display: flex; flex-wrap: wrap; gap: .6rem; }
  .grid label { display: flex; flex-direction: column; gap: .15rem; font-size: .8rem; color: var(--muted); }
  .flags { display: flex; flex-wrap: wrap; gap: .2rem .9rem; }
  .chk { display: flex; align-items: center; gap: .3rem; font-size: .9rem; }
  .here { margin: 0; font-size: .88rem; }
  .lines { margin: 0; padding-left: 1.2rem; font-size: .88rem; }
  .probs { margin: 0; padding-left: 1.1rem; font-size: .88rem; }
  .probs .error { color: var(--bad); } .probs .warning { color: #8a5a00; }
</style>
