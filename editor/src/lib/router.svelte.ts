// Hash routes: #/, #/setup, #/learn, #/learn/<id>, #/write, #/write/<n>, #/write/memory, #/test, #/help
function read() { return location.hash.replace(/^#/, '') || '/'; }
export const route = $state({ path: read() });
/** Asks before the page is left, while something entered on it would be lost (an open wizard sets it): false to stay. */
export const leaving: { ask: (() => boolean) | null } = { ask: null };
/** Whether the page may be left. Once the writer agrees it isn't asked again. */
export function mayLeave(): boolean {
  if (leaving.ask && !leaving.ask()) return false;
  leaving.ask = null;
  return true;
}
addEventListener('hashchange', () => {
  // the browser's Back and Forward too: the address goes back to the page that stays
  if (read() !== route.path && !mayLeave()) { history.pushState(history.state, '', '#' + route.path); return; }
  route.path = read(); scrollTo(0, 0);
});
export function go(path: string) { location.hash = path; }
/** The path's parts, without its query (#/contents?kind=news is "contents"). */
export function parts(): string[] { return route.path.split('?')[0].split('/').filter(Boolean); }
