// Suggestion lists (Typeahead, ExprInput) open under their field. They are moved to the end of the page and fixed to
// the window, so no scrolling box, side panel or card around the field can clip them. Near the bottom of the window
// they open upward instead, when there is more room above, and their height is capped to the room they have, so no
// row is off-screen: the rest is reached by scrolling the list.

/** Which way a list of `want` pixels opens under or over a field, and how tall it may be. */
export function placeList(field: { top: number; bottom: number }, area: { top: number; bottom: number }, want: number, gap = 12): { up: boolean; max: number } {
  const below = area.bottom - field.bottom - gap, above = field.top - area.top - gap;
  const up = below < want && above > below;
  return { up, max: Math.max(0, Math.floor(Math.min(want, up ? above : below))) };
}

/** Svelte action for a `.dropdown`: moves it to the page's end, places it at its field when it opens, and again when
 *  anything scrolls or the window resizes. A press inside it keeps the focus in the field, so its scrollbar can be
 *  dragged and its rows clicked without the field closing the list. */
export function fitDropdown(el: HTMLElement) {
  const holder = el.parentElement;
  const field = (holder?.querySelector('input, textarea') as HTMLElement | null) ?? holder;
  document.body.appendChild(el);
  const rem = () => parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
  const place = () => {
    if (!field || !field.isConnected) return;
    const r = field.getBoundingClientRect();
    // a list to browse (Typeahead's starting view, a group) may take more of the window than a list of suggestions
    const most = (el.dataset.tall ? 34 : 22) * rem(), gap = 4;
    const { up, max } = placeList(r, { top: 0, bottom: window.innerHeight }, Math.min(el.scrollHeight + 2, most), 8);
    const h = Math.max(max, Math.min(6 * rem(), most));
    const width = Math.min(Math.max(r.width, 16 * rem()), 36 * rem(), window.innerWidth - 16);
    const left = Math.max(8, Math.min(r.left, window.innerWidth - width - 8));
    el.style.maxHeight = `${h}px`;
    el.style.width = `${width}px`;
    el.style.left = `${left}px`;
    if (up) { el.style.top = 'auto'; el.style.bottom = `${window.innerHeight - r.top + gap}px`; }
    else { el.style.bottom = 'auto'; el.style.top = `${r.bottom + gap}px`; }
    el.classList.toggle('up', up);
    el.classList.add('placed');
  };
  place();
  let frame = 0;
  // the list's own scrolling doesn't move it
  const later = (e?: Event) => { if (e?.target instanceof Node && el.contains(e.target)) return; cancelAnimationFrame(frame); frame = requestAnimationFrame(place); };
  const keep = (e: MouseEvent) => e.preventDefault();
  // rows added or removed (typing filters the list) change its height
  const grow = new ResizeObserver(() => later());
  grow.observe(el);
  el.addEventListener('mousedown', keep);
  window.addEventListener('scroll', later, true);
  window.addEventListener('resize', later);
  return { destroy() {
    cancelAnimationFrame(frame); grow.disconnect(); el.removeEventListener('mousedown', keep);
    window.removeEventListener('scroll', later, true); window.removeEventListener('resize', later);
    el.remove();
  } };
}

/** Native selects show their chosen option's full text on hover (a title), kept up to date as it changes: a select
 *  can't wrap, so a long option in a narrow column is still readable. Installed once for the whole page. */
export function selectTitles(doc: Document = document) {
  const set = (e: Event) => {
    const s = e.target;
    if (!(s instanceof HTMLSelectElement) || (s.title && !s.dataset.autoTitle)) return;
    const text = s.selectedOptions[0]?.text.trim() ?? '';
    s.title = text; s.dataset.autoTitle = '1';
  };
  for (const ev of ['pointerover', 'focusin', 'change']) doc.addEventListener(ev, set, true);
}
