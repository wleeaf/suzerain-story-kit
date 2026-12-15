// A map paint (kit/MapPaint.json): part of a region of the national (or world) map painted in another colour while rules hold,
// with a front band along the edge of what is painted. The game draws its regions as map layers (a picture over the base
// map, switched by a rule); a paint is drawn over one of them, in its shape, from a region picture of the mod: each part
// of the region a red value of its own. A part is painted while its rule holds and, when it names war tiles, while the
// player holds one of them (an operation's "land tiles we hold"). The runtime reads the layer's own colours in the game,
// so the mod never holds a copy of the game's art.
import { ofStory, type ContentType, type Source } from './schema.ts';
import { warFacts } from './warop.ts';
import { hexColour, tileList } from '../mappaint.ts';

export const PAINT_FILLS: [string, string][] = [['layer', 'The layer’s own colours'], ['average', 'The layer’s main colour'], ['colour', 'A colour of my own']];
export const PAINT_OUTSIDE: [string, string][] = [['clear', 'Not drawn (the map shows through)'], ['layer', 'Drawn as the layer has it']];

/** The game's map layers of the story. */
export const mapLayers: Source = (ix, mod) => ofStory(ix, 'MapLayerData', mod.pack)
  .map(l => ({ value: l.name, label: l.name.replace(/^MapLayer_/, '').replace(/_/g, ' '), detail: l.path }));
/** The war operations' "land tiles we hold" lists. */
export const heldTileLists: Source = (_ix, mod) => mod.items.filter(i => i.type === 'warop')
  .map(i => ({ value: warFacts(mod, i).heldTiles.name, label: `${i.title || i.key}: the land tiles we hold`, detail: 'Kept by the war operation' }));

export const mappaint: ContentType = {
  id: 'mappaint', label: 'map paint', plural: 'Map paints', icon: 'P', formNo: '4P', formName: 'Survey overprint',
  help: 'A map paint colours part of a region of the national map while rules hold: the part of a province an army holds, a city state carved out, ground lost in a war. It is drawn over one of the game’s map layers, in its shape, from a region picture you make: each part of the region painted in its own shade of red (1, 2, 3, ...). A part can follow a war: it is painted while the player holds one of its war tiles. A band can run along the edge of what is painted, like a front line.',
  title: { label: 'Name of the paint', hint: 'For you; the player never sees it.', placeholder: 'e.g. Divided Zille', fresh: 'New map paint' },
  keyWord: 'Paint',
  parts: [
    { title: 'Where it is drawn', fields: [
      { key: 'layer', kind: 'pick', source: mapLayers, label: 'Over the map layer', hint: 'The game’s layer it is drawn in: the paint takes its shape and, if you like, its colours. Pick the layer that shows the region as you want it painted (for a region won by your country, the layer that shows it as yours).', placeholder: 'Pick a layer, e.g. Zille Brenas' },
      { key: 'regions', kind: 'image', label: 'Region picture', hint: 'A PNG the shape of the layer’s picture (it is stretched to it): each part of the region in its own red value (red 1 for part 1, 2 for part 2, ...), the rest black or clear.', empty: 'No region picture' },
      { key: 'fill', kind: 'select', options: PAINT_FILLS, label: 'Painted in', hint: 'The layer’s own colours keep its look (a province’s colour, its borders and names); its main colour paints the parts flat in it.' },
      { key: 'colour', kind: 'text', swatch: true, label: 'Colour', hint: 'As #rrggbb, e.g. #6b8f5a.', placeholder: '#6b8f5a', show: it => it.fill === 'colour' },
      { key: 'outside', kind: 'select', options: PAINT_OUTSIDE, label: 'Outside the parts', hint: 'What happens to the layer’s pixels that are in no part of the region picture.' },
    ] },
    { title: 'When it is painted', fields: [
      { key: 'when', kind: 'rule', label: 'Shown while', hint: 'The whole paint shows while this holds (and at least one part is painted). Checked after every scene and when a turn begins.', empty: 'Always' },
      { key: 'heldTiles', kind: 'pick', source: heldTileLists, label: 'Follows the war', hint: 'For parts that follow war tiles: the war operation whose ground they follow. It keeps the land tiles the player holds, on the war map and after a phase settled without it, and as the last phase left them.', placeholder: 'No war' },
      { key: 'parts', kind: 'list', label: 'Parts of the region', hint: 'Each part is painted while its rule holds and, when it names war tiles, while the player holds one of them.', addLabel: 'Add a part', itemLabel: 'Part', make: () => ({ name: '', index: 1, when: '', tiles: '' }), fields: [
        { key: 'name', kind: 'text', label: 'Name', hint: 'For you, e.g. Zille city.', placeholder: 'e.g. The north coast' },
        { key: 'index', kind: 'number', min: 1, max: 255, label: 'Red value', hint: 'Its colour in the region picture: red 1 to 255.' },
        { key: 'tiles', kind: 'text', label: 'War tiles', hint: 'Painted while the player holds any of these tiles of the war (by number, e.g. 3, 17). Empty: the rule alone decides.', placeholder: 'e.g. 1, 4, 5' },
        { key: 'when', kind: 'rule', label: 'Painted while', hint: 'Empty: always (or while a war tile is held).', empty: 'Always' },
      ] },
    ] },
    { title: 'Front band', fields: [
      { key: 'band', kind: 'yesno', label: 'Has a front band', hint: 'A band of colour on the region’s pixels that are not painted, along the edge of what is.' },
      { key: 'bandColour', kind: 'text', label: 'Band colour', hint: 'As #rrggbb.', placeholder: '#f28434', show: it => !!it.band },
      { key: 'bandWidth', kind: 'number', min: 1, max: 64, label: 'Band width', hint: 'In pixels of the layer’s picture.', show: it => !!it.band },
      { key: 'bandWhen', kind: 'rule', label: 'Band shown while', hint: 'E.g. while the war goes on. Empty: whenever the paint shows.', empty: 'Always', show: it => !!it.band },
    ] },
    { title: 'Preview', fields: [
      { key: 'preview', kind: 'mappaint', label: 'How it looks', hint: 'The region picture with the parts you tick painted and the band. In the game the layer’s own colours are used.' },
    ] },
    { title: 'Advanced', advanced: true, fields: [
      { key: 'order', kind: 'number', min: -100, max: 100, label: 'Drawn order', hint: 'Among paints over the same layer, a higher number is drawn above.' },
      { key: 'offsetX', kind: 'number', min: -4096, max: 4096, label: 'Moved right by', hint: 'For a part of the region just beyond the layer’s picture (an isle off the edge of a small layer): draw it in the region picture moved the other way, inside the frame, and give the move here, in pixels of the region picture (negative: to the left). The paint is drawn moved by as much. Best with a flat fill.' },
      { key: 'offsetY', kind: 'number', min: -4096, max: 4096, label: 'Moved up by', hint: 'The same, up (negative: down).' },
    ] },
  ],
  defaults: () => ({ layer: '', regions: '', fill: 'layer', colour: '#6b8f5a', outside: 'clear', when: '', heldTiles: '', parts: [], band: false, bandColour: '#f28434', bandWidth: 6, bandWhen: '', order: 0, offsetX: 0, offsetY: 0 }),
  summary: it => `${(it.layer || 'no layer').replace(/^MapLayer_/, '')} · ${it.parts.length} part${it.parts.length === 1 ? '' : 's'}${it.band ? ' · front band' : ''}`,

  check(it, ctx) {
    if (!it.layer) ctx.err('Pick the game’s map layer it is drawn over, under “Where it is drawn”.');
    else if (!mapLayers(ctx.ix, ctx.mod).some(l => l.value === it.layer)) ctx.err(`“${it.layer}” isn’t a map layer of ${ctx.storyName}. Pick another.`);
    if (!it.regions) ctx.err('It has no region picture, so nothing can be painted. Upload one under “Where it is drawn”.');
    if (it.fill === 'colour' && !hexColour(it.colour)) ctx.err(`The colour “${it.colour}” isn’t one like #6b8f5a.`);
    if (it.band && !hexColour(it.bandColour)) ctx.err(`The band colour “${it.bandColour}” isn’t one like #f28434.`);
    if (it.parts.length === 0) ctx.err('It has no parts, so nothing is ever painted. Add one under “When it is painted”.');
    const seen = new Set<number>();
    it.parts.forEach((p: any, i: number) => {
      const n = Number(p.index), name = p.name || `part ${String.fromCharCode(65 + (i % 26))}`;
      if (!(n >= 1 && n <= 255 && Number.isInteger(n))) ctx.err(`The red value of ${name} must be a whole number from 1 to 255.`);
      else if (seen.has(n)) ctx.warn(`Two parts have the red value ${n}; they are painted together.`);
      seen.add(n);
      if (tileList(p.tiles).length > 0 && !it.heldTiles) ctx.err(`${name} follows war tiles, but the paint follows no war. Pick one under “Follows the war”.`);
      ctx.checkExpr(`The rule of ${name}`, p.when, 'condition');
    });
    if (it.heldTiles && !heldTileLists(ctx.ix, ctx.mod).some(o => o.value === it.heldTiles)) ctx.err('The war it follows is no longer in the mod. Pick another under “Follows the war”.');
    ctx.checkExpr('The “shown while” rule', it.when, 'condition');
    if (it.band) ctx.checkExpr('The band’s rule', it.bandWhen, 'condition');
    for (const [k, w] of [['offsetX', 'right'], ['offsetY', 'up']] as const) {
      const n = Number(it[k] ?? 0);
      if (!(Number.isInteger(n) && Math.abs(n) <= 4096)) ctx.err(`“Moved ${w} by” must be a whole number of pixels from -4096 to 4096.`);
    }
    if ((Number(it.offsetX) || Number(it.offsetY)) && it.fill === 'layer')
      ctx.warn('A moved paint in the layer’s own colours shows them as they lie where it is moved to, which beyond the layer’s picture is nothing. A flat fill (its main colour, or a colour) paints the region picture’s shape.');
  },

  compile(it, ctx) {
    const parts = it.parts.map((p: any) => ({ name: p.name || '', index: Math.round(Number(p.index) || 0), when: (p.when ?? '').trim(), tiles: tileList(p.tiles) }));
    ctx.kit('MapPaint', {
      name: it.key, layer: it.layer, regions: ctx.image(it.regions, 'The region picture'),
      fill: it.fill === 'colour' ? (it.colour || '').trim() : it.fill, outside: it.outside, when: (it.when ?? '').trim(),
      ...(it.heldTiles ? { heldTiles: it.heldTiles } : {}), parts,
      ...(it.band ? { band: { colour: (it.bandColour || '#f28434').trim(), width: Math.max(1, Math.round(Number(it.bandWidth) || 6)), when: (it.bandWhen ?? '').trim() } } : {}),
      order: Math.round(Number(it.order) || 0),
      ...(Number(it.offsetX) || Number(it.offsetY) ? { offset: { x: Math.round(Number(it.offsetX) || 0), y: Math.round(Number(it.offsetY) || 0) } } : {}),
    });
  },
};
