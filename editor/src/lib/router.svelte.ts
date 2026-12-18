// Hash routes: #/, #/setup, #/learn, #/learn/<id>, #/write, #/write/<n>, #/write/memory, #/test, #/help
function read() { return location.hash.replace(/^#/, '') || '/'; }
export const route = $state({ path: read() });
addEventListener('hashchange', () => { route.path = read(); scrollTo(0, 0); });
export function go(path: string) { location.hash = path; }
/** The path's parts, without its query (#/contents?kind=news is "contents"). */
export function parts(): string[] { return route.path.split('?')[0].split('/').filter(Boolean); }
