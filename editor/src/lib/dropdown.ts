// Suggestion lists (Typeahead, ExprInput) open under their field. Near the bottom of the window they open upward
// instead, when there is more room above, and their height is capped to the room they have, so no row is off-screen.

/** The part of the window a list can use: below the sticky masthead, inside every scrolling box around the field. */
function room(el: HTMLElement): { top: number; bottom: number } {
  let top = document.querySelector('.edge')?.getBoundingClientRect().bottom ?? 0, bottom = window.innerHeight;
  for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
    const o = getComputedStyle(p).overflowY;
    if (o === 'auto' || o === 'scroll' || o === 'hidden') {
      const r = p.getBoundingClientRect();
      top = Math.max(top, r.top); bottom = Math.min(bottom, r.bottom);
    }
  }
  return { top, bottom };
}

/** Which way a list of `want` pixels opens under or over a field, and how tall it may be. */
export function placeList(field: { top: number; bottom: number }, area: { top: number; bottom: number }, want: number, gap = 12): { up: boolean; max: number } {
  const below = area.bottom - field.bottom - gap, above = field.top - area.top - gap;
  const up = below < want && above > below;
  return { up, max: Math.max(0, Math.floor(Math.min(want, up ? above : below))) };
}

/** Svelte action for a `.dropdown`: places it when it opens, and again when the page scrolls or the window resizes. */
export function fitDropdown(el: HTMLElement) {
  const rem = () => parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
  const place = () => {
    const field = (el.offsetParent as HTMLElement | null) ?? el.parentElement;
    if (!field) return;
    const most = 19 * rem();
    // scrollHeight is the whole list, whatever its cap
    const { up, max } = placeList(field.getBoundingClientRect(), room(field), Math.min(el.scrollHeight + 2, most));
    el.classList.toggle('up', up);
    // never smaller than about three rows: then the list may cover the masthead rather than be unusable
    el.style.maxHeight = `${Math.max(max, Math.min(6 * rem(), most))}px`;
  };
  place();
  let frame = 0;
  // the list's own scrolling doesn't move it
  const later = (e?: Event) => { if (e?.target instanceof Node && el.contains(e.target)) return; cancelAnimationFrame(frame); frame = requestAnimationFrame(place); };
  window.addEventListener('scroll', later, true);
  window.addEventListener('resize', later);
  return { destroy() { cancelAnimationFrame(frame); window.removeEventListener('scroll', later, true); window.removeEventListener('resize', later); } };
}
