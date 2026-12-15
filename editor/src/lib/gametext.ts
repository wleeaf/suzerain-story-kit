// A long text as the game prints it, for the previews (news articles, reports, versions of a text).
//
// The game fills in every {Set.Name} with the memory item's value (lib/textvariants.ts), then TextMeshPro prints the
// result: each "\n" is a line break (so "\n\n" leaves an empty line between paragraphs), spaces are kept, and rich
// text tags such as <b>, <i>, <u>, <s> and <color=#a33> style the words. A tag TextMeshPro doesn't know is printed as
// it is written. Only the tags that change how words look are shown here; layout tags (<align>, <size>, <font>, …)
// are left out of the preview, and the text between them stays.

import { runsOn } from './textvariants.ts';

/** How a run of words looks. */
export interface Look { b?: boolean; i?: boolean; u?: boolean; s?: boolean; sup?: boolean; sub?: boolean; mark?: boolean; color?: string; caps?: 'upper' | 'lower' | 'small' }
/** A run of the printed text: words, or a memory value the game fills in ({Set.Name}, or {Set.Name:N0} in a text the editor fills in). */
export type Run = { k: 'text'; text: string; look: Look } | { k: 'value'; name: string; format: string; look: Look };

const COLORS: Record<string, string> = { black: '#000000', blue: '#0000ff', green: '#00ff00', orange: '#ffa500', purple: '#a020f0', red: '#ff0000', white: '#ffffff', yellow: '#ffff00' };
/** The tags that style words, as TextMeshPro reads them. */
const STYLE: Record<string, keyof Look> = { b: 'b', i: 'i', u: 'u', s: 's', sup: 'sup', sub: 'sub', mark: 'mark' };
const CAPS: Record<string, Look['caps']> = { uppercase: 'upper', allcaps: 'upper', lowercase: 'lower', smallcaps: 'small' };
/** Tags TextMeshPro knows that change only the layout or the font: the preview leaves them out. */
const LAYOUT = new Set(['align', 'alpha', 'cspace', 'font', 'font-weight', 'indent', 'line-height', 'line-indent', 'link', 'margin', 'margin-left',
  'margin-right', 'mspace', 'nobr', 'page', 'pos', 'rotate', 'size', 'space', 'style', 'voffset', 'width', 'gradient', 'material']);

/** A colour of a <color> tag as CSS, or '' when TextMeshPro wouldn't read it. */
function colorOf(v: string): string {
  const c = v.replace(/^["']|["']$/g, '').trim().toLowerCase();
  if (/^#([0-9a-f]{3}|[0-9a-f]{4}|[0-9a-f]{6}|[0-9a-f]{8})$/.test(c)) return c;
  return COLORS[c] ?? '';
}

/** The runs of a text, in order. */
export function gameText(raw: string): Run[] {
  const text = (raw ?? '').replace(/\r\n?/g, '\n');
  const runs: Run[] = [];
  const stack: { tag: string; look: Look }[] = [];
  let look: Look = {};
  let noparse = false;
  const say = (t: string) => {
    if (!t) return;
    const last = runs.at(-1);
    if (last?.k === 'text' && last.look === look) last.text += t; else runs.push({ k: 'text', text: t, look });
  };
  const open = (tag: string, change: Look) => { stack.push({ tag, look }); look = { ...look, ...change }; };
  const close = (tag: string) => {
    const at = stack.findLastIndex(s => s.tag === tag);
    if (at < 0) return;
    look = stack[at].look; stack.length = at;
  };
  // a tag, a {value}, or a line break written as "<br>"
  const re = /<(\/?)([A-Za-z-]+)(?:\s*=\s*("[^"]*"|'[^']*'|[^\s>]*))?\s*>|\{([^{]*?)\}/g;
  let last = 0;
  for (const m of text.matchAll(re)) {
    say(text.slice(last, m.index));
    last = m.index! + m[0].length;
    const [all, slash, rawTag, arg, value] = m;
    if (value !== undefined) {
      if (noparse) { say(all); continue; }
      const p = value.trim(), f = p.match(/:([A-Za-z0-9]*)$/)?.[1];
      runs.push({ k: 'value', name: f !== undefined ? p.slice(0, -f.length - 1) : p, format: f ?? '', look });
      continue;
    }
    const tag = rawTag.toLowerCase();
    if (noparse && !(slash && tag === 'noparse')) { say(all); continue; }
    if (tag === 'noparse') { noparse = !slash; continue; }
    if (tag === 'br' && !slash) { say('\n'); continue; }
    if (STYLE[tag]) { if (slash) close(tag); else open(tag, { [STYLE[tag]]: true }); continue; }
    if (CAPS[tag]) { if (slash) close(tag); else open(tag, { caps: CAPS[tag] }); continue; }
    if (tag === 'color') {
      if (slash) { close(tag); continue; }
      const c = colorOf(arg ?? '');
      if (c) { open(tag, { color: c }); continue; }
    }
    if (LAYOUT.has(tag)) continue;
    say(all); // a tag TextMeshPro doesn't know is printed
  }
  say(text.slice(last));
  return runs;
}

/** A whole number with thousands separators, as the editor's {Set.Name:N0} shows it. */
const n0 = (v: string) => { const n = Math.trunc(Number(v) || 0); return (n < 0 ? '-' : '') + String(Math.abs(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ','); };
/** A whole number in Roman numerals, as the editor's {Set.Name:R} shows it (0, negatives and from 4000 as digits). */
function roman(v: string): string {
  let n = Math.trunc(Number(v) || 0);
  if (n <= 0 || n >= 4000) return String(n);
  let r = '';
  for (const [k, s] of [[1000, 'M'], [900, 'CM'], [500, 'D'], [400, 'CD'], [100, 'C'], [90, 'XC'], [50, 'L'], [40, 'XL'], [10, 'X'], [9, 'IX'], [5, 'V'], [4, 'IV'], [1, 'I']] as [number, string][])
    while (n >= k) { r += s; n -= k; }
  return r;
}
/** A value as a text shows it, in a format ('', N0 or R). */
export function formatValue(v: string, format: string): string {
  return format === 'N0' ? n0(v) : format === 'R' ? roman(v) : v;
}

/** A text made of parts read with each part's first choice (and a group told for each phase told once): one way it
 *  can read in the game. Parts run on with a space, or none before punctuation; a part can start a new paragraph. */
export function firstReading(parts: { para: boolean; choices: { text: string }[]; each?: { para: boolean; parts: { para: boolean; choices: { text: string }[] }[] } }[]): string {
  const paras: string[] = [];
  let cur = '';
  const add = (t: string, para: boolean) => {
    t = t.trim();
    if (para && cur.trim()) { paras.push(cur.trim()); cur = ''; }
    if (!t) return;
    cur = !cur ? t : runsOn(t) ? cur + t : `${cur} ${t}`;
  };
  for (const p of parts) {
    if (p.each) (p.each.parts ?? []).forEach((q, j) => add(q.choices?.[0]?.text ?? '', j === 0 ? p.each!.para || p.para : q.para));
    else add(p.choices?.[0]?.text ?? '', p.para);
  }
  if (cur.trim()) paras.push(cur.trim());
  return paras.join('\n\n');
}
