// Following a lesson while writing: the lesson and the step shown in the bar at the top of Write. Kept per browser
// tab (sessionStorage), so a lesson followed in one tab doesn't appear in another.
const KEY = 'modkit.guide';

function load(): { id: string; step: number } {
  try {
    const v = JSON.parse(sessionStorage.getItem(KEY) ?? 'null');
    if (v && typeof v.id === 'string' && Number.isInteger(v.step) && v.step >= 0) return { id: v.id, step: v.step };
  } catch { /* nothing kept */ }
  return { id: '', step: 0 };
}

export const guide = $state(load());

function keep() {
  try { sessionStorage.setItem(KEY, JSON.stringify({ id: guide.id, step: guide.step })); } catch { /* not kept: fine */ }
}
/** Follow a lesson in Write from its first step (or the given one). */
export function follow(id: string, step = 0) { guide.id = id; guide.step = step; keep(); }
export function setStep(step: number) { guide.step = step; keep(); }
export function stopFollowing() { guide.id = ''; guide.step = 0; keep(); }
