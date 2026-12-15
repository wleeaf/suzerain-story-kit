// The kit's seal and guilloche, the same geometry as editor/src/components/Seal.svelte (original artwork, no game art).
// Each band is K closed curves r(t) = R + A·sin(n·t + phase), with the phase stepped so they weave.
function band(c, R, A, n, K, steps = 360) {
  const out = [];
  for (let k = 0; k < K; k++) {
    const ph = (k / K) * Math.PI * 2;
    let d = '';
    for (let s = 0; s <= steps; s++) {
      const t = (s / steps) * Math.PI * 2, r = R + A * Math.sin(n * t + ph);
      d += `${s ? 'L' : 'M'}${(c + r * Math.cos(t)).toFixed(2)} ${(c + r * Math.sin(t)).toFixed(2)}`;
    }
    out.push(d + 'Z');
  }
  return out;
}
function star(c, r1, r2, p) {
  let d = '';
  for (let i = 0; i < p * 2; i++) {
    const a = (i / (p * 2)) * Math.PI * 2 - Math.PI / 2, r = i % 2 ? r2 : r1;
    d += `${i ? 'L' : 'M'}${(c + r * Math.cos(a)).toFixed(2)} ${(c + r * Math.sin(a)).toFixed(2)}`;
  }
  return d + 'Z';
}
const paths = (ds, w) => ds.map(d => `<path d="${d}" stroke-width="${w}"/>`).join('');

/** The big seal: guilloche rosette with the ring text. ink: stroke colour; paper: the disc behind it (or 'none'). */
export function bigSeal({ size = 400, ink = '#11645c', paper = 'none', star: starFill = 'none', text = 'STORY KIT PRINTING OFFICE ✦ UNOFFICIAL FAN TOOL ✦ REV. 4.0 ✦' } = {}) {
  const id = 'r' + Math.random().toString(36).slice(2, 8);
  const art = `<circle cx="100" cy="100" r="97" stroke-width="1.6"/><circle cx="100" cy="100" r="93.5" stroke-width=".6"/>
    <circle cx="100" cy="100" r="74.5" stroke-width=".9"/><circle cx="100" cy="100" r="72.5" stroke-width=".4"/>
    ${paths(band(100, 63, 8.5, 18, 12), .45)}${paths(band(100, 41, 7, 12, 9), .45)}
    <circle cx="100" cy="100" r="30" stroke-width=".7"/>${paths(band(100, 22, 3.2, 8, 6), .4)}`;
  return `<svg class="seal" width="${size}" height="${size}" viewBox="0 0 200 200" aria-hidden="true">
    <defs><path id="${id}" d="M100 100m-83 0a83 83 0 1 1 166 0a83 83 0 1 1-166 0"/></defs>
    ${paper !== 'none' ? `<circle cx="100" cy="100" r="99" fill="${paper}"/>` : ''}
    <g fill="none" stroke="${ink}">${art}</g>
    <path d="${star(100, 11, 4.6, 8)}" fill="${starFill}" stroke="${ink}" stroke-width=".8"/>
    <text fill="${ink}" style="font: 700 11.4px 'Libre Franklin'; letter-spacing: 1.55px"><textPath href="#${id}">${text}</textPath></text>
  </svg>`;
}

/** The small seal of the site's sidebar logo: cream disc, teal rings, red star. */
export function smallSeal(size = 40) {
  return `<svg class="seal" width="${size}" height="${size}" viewBox="0 0 40 40" aria-hidden="true">
    <circle cx="20" cy="20" r="19.4" fill="#f3ead0"/>
    <circle cx="20" cy="20" r="18.4" fill="none" stroke="#16625b" stroke-width="1"/>
    <circle cx="20" cy="20" r="17.2" fill="none" stroke="#16625b" stroke-width=".35"/>
    <g fill="none" stroke="#16625b" stroke-width=".38">${paths(band(20, 13.2, 3.4, 10, 7, 200), .38)}</g>
    <path d="${star(20, 6.2, 2.6, 6)}" fill="#bf2a24"/>
  </svg>`;
}

/** A wide guilloche ribbon (a banknote border), for backgrounds: K sine curves across the width. */
export function ribbon({ w = 1920, h = 120, n = 9, K = 7, amp = .42, ink = '#ffffff', width = 1, opacity = .12 } = {}) {
  let out = '';
  for (let k = 0; k < K; k++) {
    const ph = (k / K) * Math.PI * 2;
    let d = '';
    for (let s = 0; s <= 600; s++) {
      const x = (s / 600) * w, y = h / 2 + (h * amp) * Math.sin((s / 600) * Math.PI * 2 * n + ph);
      d += `${s ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`;
    }
    out += `<path d="${d}"/>`;
  }
  return `<svg width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" aria-hidden="true" style="display:block"><g fill="none" stroke="${ink}" stroke-width="${width}" stroke-opacity="${opacity}">${out}</g></svg>`;
}

/** A large rosette for backgrounds (no text), centred in a square of the given size. */
export function rosette({ size = 1200, ink = '#ffffff', opacity = .1, width = .35 } = {}) {
  return `<svg width="${size}" height="${size}" viewBox="0 0 200 200" aria-hidden="true" style="display:block">
    <g fill="none" stroke="${ink}" stroke-opacity="${opacity}" stroke-width="${width}">
      ${paths(band(100, 80, 14, 24, 16, 720), width)}${paths(band(100, 52, 10, 16, 12, 540), width)}${paths(band(100, 28, 5, 10, 8), width)}
      <circle cx="100" cy="100" r="97"/><circle cx="100" cy="100" r="95"/>
    </g></svg>`;
}
