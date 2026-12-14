// Map paint pictures for the editor's preview: the same rules as the runtime's MapPaintKit.Compose (the parts painted,
// the band on the region's pixels not painted within its width of painted ones), worked out on the region picture.
// The game's layer colours are not known here, so a "layer" fill shows as a plain tint.

export interface PaintBandSpec { r: number; g: number; b: number; width: number }

/** "#a1b2c3" -> [161, 178, 195], or null. */
export function hexColour(s: string): [number, number, number] | null {
  const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec((s ?? '').trim());
  return m ? [parseInt(m[1], 16), parseInt(m[2], 16), parseInt(m[3], 16)] : null;
}

/** The part number of each pixel of a region picture (its red value; clear pixels belong to no part). */
export function partNumbers(rgba: Uint8ClampedArray | Uint8Array, w: number, h: number): Uint8Array {
  const o = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) o[i] = rgba[i * 4 + 3] < 128 ? 0 : rgba[i * 4];
  return o;
}

/** The part numbers a region picture uses, with their pixel counts. */
export function partsUsed(parts: Uint8Array): Map<number, number> {
  const m = new Map<number, number>();
  for (const k of parts) if (k) m.set(k, (m.get(k) ?? 0) + 1);
  return m;
}

/** Pixels within r of a set pixel (a square), as two running sums. */
export function dilate(m: Uint8Array, w: number, h: number, r: number): Uint8Array {
  const row = new Uint8Array(m.length);
  for (let y = 0; y < h; y++) {
    let run = 0; const o = y * w;
    for (let x = 0; x < Math.min(r, w); x++) if (m[o + x]) run++;
    for (let x = 0; x < w; x++) {
      if (x + r < w && m[o + x + r]) run++;
      if (x - r - 1 >= 0 && m[o + x - r - 1]) run--;
      row[o + x] = run > 0 ? 1 : 0;
    }
  }
  const out = new Uint8Array(m.length);
  for (let x = 0; x < w; x++) {
    let run = 0;
    for (let y = 0; y < Math.min(r, h); y++) if (row[y * w + x]) run++;
    for (let y = 0; y < h; y++) {
      if (y + r < h && row[(y + r) * w + x]) run++;
      if (y - r - 1 >= 0 && row[(y - r - 1) * w + x]) run--;
      out[y * w + x] = run > 0 ? 1 : 0;
    }
  }
  return out;
}

/** The preview picture (RGBA): painted parts in the fill, the parts not painted faint, the band along the edge. */
export function paintPreview(parts: Uint8Array, w: number, h: number, painted: Set<number>, fill: [number, number, number], band: PaintBandSpec | null): Uint8ClampedArray {
  const px = new Uint8ClampedArray(w * h * 4);
  const on = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) {
    const k = parts[i];
    if (!k) continue;
    if (painted.has(k)) { on[i] = 1; px[i * 4] = fill[0]; px[i * 4 + 1] = fill[1]; px[i * 4 + 2] = fill[2]; px[i * 4 + 3] = 255; }
    else { px[i * 4] = 120; px[i * 4 + 1] = 112; px[i * 4 + 2] = 100; px[i * 4 + 3] = 70; }
  }
  if (band && band.width > 0) {
    const near = dilate(on, w, h, band.width);
    for (let i = 0; i < w * h; i++)
      if (parts[i] && !on[i] && near[i]) { px[i * 4] = band.r; px[i * 4 + 1] = band.g; px[i * 4 + 2] = band.b; px[i * 4 + 3] = 255; }
  }
  return px;
}

/** "3, 17,42" -> ["3", "17", "42"]. */
export const tileList = (s: string): string[] => (s ?? '').split(/[\s,]+/).map(t => t.trim()).filter(Boolean);
