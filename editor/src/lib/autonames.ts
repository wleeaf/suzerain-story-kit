// Names the editor made that two tabs gave at the same moment (lib/tabsync.ts): both tabs add "New conversation 2", and
// once their lists are merged the mod has two conversations with one internal name. Every tab then renames the same
// ones the same way (the element with the larger id across tabs counts on), so the tabs agree without asking each other.
// Only names the editor made are changed (autoKey); a title only while it is still the editor's own ("New conversation
// 3"). Names the writer typed stay: the compiler reports a name used twice.
import { keyFor, usedKeys, type Mod } from './model.ts';
import { typeById } from './types/index.ts';

/** The editor's own title of a new element of this kind ("New conversation"), and the word its internal name falls
 *  back on. */
function defaults(el: any, isConv: boolean): { title: string; word: string } {
  if (isConv) return { title: 'New conversation', word: 'Conversation' };
  const ty = typeById(el.type);
  return { title: ty?.title.fresh ?? '', word: ty?.keyWord ?? 'Item' };
}
const isDefaultTitle = (t: string, base: string) => !!base && (t === base || (t.startsWith(base + ' ') && /^\d+$/.test(t.slice(base.length + 1))));

/**
 * Renames, in place, the conversations and items whose internal name the editor made and another element also has. Of
 * those sharing a name, the one with the smallest id (`gidOf`) keeps it. Returns how many were renamed.
 */
export function renameCollisions(mod: Mod, gidOf: (el: object) => string | undefined): number {
  const els: { el: any; isConv: boolean; gid: string }[] = [
    ...mod.conversations.map(el => ({ el, isConv: true, gid: gidOf(el) ?? '' })),
    ...mod.items.map(el => ({ el, isConv: false, gid: gidOf(el) ?? '' })),
  ];
  const byKey = new Map<string, typeof els>();
  for (const e of els) { const l = byKey.get(e.el.key); if (l) l.push(e); else byKey.set(e.el.key, [e]); }
  let renamed = 0;
  for (const key of [...byKey.keys()].sort()) {
    const group = byKey.get(key)!;
    if (group.length < 2) continue;
    group.sort((a, b) => (a.gid < b.gid ? -1 : a.gid > b.gid ? 1 : 0));
    for (const { el, isConv } of group.slice(1)) {
      if (el.autoKey === false) continue;
      const d = defaults(el, isConv);
      const used = usedKeys(mod, el);
      const titles = new Set([...mod.conversations, ...mod.items].filter(o => o !== el).map(o => o.title));
      let title = el.title as string;
      if (isDefaultTitle(title, d.title)) {
        let n = 2;
        do title = `${d.title} ${n++}`; while (titles.has(title) || used.has(keyFor(mod, title, d.word)));
      }
      const base = keyFor(mod, title, d.word);
      let k = base, n = 2;
      while (used.has(k)) k = base + n++;
      el.title = title;
      el.key = k;
      renamed++;
    }
  }
  return renamed;
}
