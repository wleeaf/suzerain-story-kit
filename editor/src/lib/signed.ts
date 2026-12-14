// "Decree signed": a rule can test whether the player signed one of the game's decrees. The game keeps no single value
// for that (each decree sets its own mix of values), so the mod remembers it itself: a yes/no memory item, set to yes
// by a game decree edit whose "also when enacted" change is added for it. Both are ordinary parts of the mod the writer
// can see, change or delete.
import { app, dxFor } from './state.svelte.ts';
import { modSet, type Variable } from './model.ts';
import { recordTitle } from './types/schema.ts';
import { decreeExpects, decreeedit } from './types/decreeedit.ts';
import { newItem } from './types/index.ts';

/** The option value a picker uses for "decree signed" (resolved by signedVariable when picked). */
export const SIGNED = '$signed:';

/** The game's decrees of the mod's story, for the pickers: [name, title]. Empty without the dialogue index. */
export function storyDecrees(): { name: string; title: string }[] {
  const dx = dxFor(app.mod.pack);
  return (dx?.entities ?? []).filter(e => e.file === 'DecreeData').map(e => ({ name: e.name, title: recordTitle(e) }));
}

/** The name of the memory item that remembers the decree `name` was signed. */
export const signedName = (name: string) => `${modSet(app.mod)}.Signed_${name.replace(/\W+/g, '_')}`;

/**
 * The memory item that is yes once the player has signed the game's decree `name`; made, with the decree edit that
 * sets it, the first time it is asked for. Returns the item's name.
 */
export function signedVariable(name: string): string {
  const mod = app.mod;
  const v = signedName(name);
  const title = storyDecrees().find(d => d.name === name)?.title ?? name;
  if (!mod.variables.some(x => x.name === v)) {
    const item: Variable = { name: v, type: 'Boolean', value: 'False', description: `Yes once the player has signed the decree “${title}”. Set by the game decree edit “Remember: ${title}”.` };
    mod.variables.push(item);
  }
  const ref = `DecreeData/${name}`;
  const set = `${v} = true;`;
  const edit = mod.items.find(i => i.type === 'decreeedit' && i.decree === ref);
  if (edit) {
    if (!String(edit.onEnact ?? '').includes(set)) edit.onEnact = `${String(edit.onEnact ?? '').trim()}\n${set}`.trim();
  } else {
    const it = newItem(mod, decreeedit, `Remember: ${title}`);
    it.decree = ref;
    it.expects = decreeExpects(dxFor(mod.pack), ref);
    it.onEnact = set;
    mod.items.push(it);
  }
  return v;
}
