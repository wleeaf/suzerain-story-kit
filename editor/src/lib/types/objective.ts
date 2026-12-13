// A war objective: a tile the player is asked to take on the war map, with changes when it starts and when it is
// done. Compiles to a kit item (kit/Objective.json); the runtime adds it to the war's objectives whenever a war map that
// has its tile is set up. A war operation lists the objectives it starts with it; any change can start one with
// "Start war objective" (StartObjective).
import { type Item } from '../model.ts';
import { type ContentType } from './schema.ts';
import { WAR_PACK, tileOf } from '../warindex.ts';
import { tiles } from './warop.ts';

/** The war operations of the mod that start an objective with them. */
export function objectiveUsers(mod: { items: Item[] }, key: string): Item[] {
  return mod.items.filter(i => i.type === 'warop' && (i.objectives ?? []).some((o: any) => o?.objective === key));
}

export const objective: ContentType = {
  id: 'objective', label: 'war objective', plural: 'War objectives', icon: 'O', formNo: '7O', formName: 'Objective order',
  help: 'A war objective asks the player to take one tile on the war map. It is listed on the map while it runs, and it is done when the player takes the tile. A war operation can start it when a phase opens (under the operation’s Objectives), or any change can start it with “Start war objective”.',
  title: { label: 'Objective', hint: 'Shown in the list of objectives on the war map, e.g. “Take the port of Arces”.', placeholder: 'e.g. Take the port of Arces', fresh: 'New objective' },
  keyWord: 'Objective',
  parts: [
    { title: 'The objective', fields: [
      { key: 'description', kind: 'text', label: 'Description', hint: 'One line under the objective.', placeholder: 'e.g. The port feeds the city; without it Arces starves.' },
      { key: 'tile', kind: 'pick', source: tiles, label: 'Tile to take', hint: 'It is done when the player takes this tile. Pick an enemy tile: a tile the player already holds never changes hands.', placeholder: 'Pick a tile, e.g. 24' },
    ] },
    { title: 'What it changes', fields: [
      { key: 'onStart', kind: 'changes', label: 'When it starts', hint: 'What changes when the objective is started.', empty: 'Nothing changes' },
      { key: 'onComplete', kind: 'changes', label: 'When it is done', hint: 'What changes when the player takes the tile.', empty: 'Nothing changes' },
    ] },
  ],
  defaults: () => ({ description: '', tile: '', onStart: '', onComplete: '' }),
  summary: (it, _ix, mod) => {
    const n = objectiveUsers(mod, it.key).length;
    return `${it.tile ? `tile ${it.tile}` : 'no tile'}${n ? ` · started by ${n} operation${n === 1 ? '' : 's'}` : ''}`;
  },
  check(it, ctx) {
    if (ctx.pack !== WAR_PACK) ctx.err(`War objectives are on the war table of the Rizia story. This mod is for ${ctx.storyName}.`);
    if (!it.tile) ctx.err('It has no tile. Pick the tile the player has to take.');
    else if (ctx.war && !tileOf(ctx.war, it.tile) && !ctx.mod.items.some(m => m.type === 'warmap' && (m.tiles ?? []).some((t: any) => t.name === it.tile)))
      ctx.err(`Tile ${it.tile} isn’t on the Pales war map or on a war map of your mod. Pick another.`);
    if (ctx.war?.objectives.some(o => o.name === it.key)) ctx.err(`The game already has an objective called “${it.key}”. Change the internal name under Advanced.`);
    ctx.checkExpr('The change when it starts', it.onStart, 'instruction');
    ctx.checkExpr('The change when it is done', it.onComplete, 'instruction');
    if (!objectiveUsers(ctx.mod, it.key).length && !ctx.opened.has(it.key))
      ctx.warn('No war operation starts it, and no change does, so it never shows. Add it to an operation’s Objectives, or start it from a change.');
  },
  compile(it, ctx) {
    ctx.kit('Objective', {
      name: it.key, title: it.title.trim(), description: it.description.trim(), tile: it.tile,
      onStart: it.onStart.trim(), onComplete: it.onComplete.trim(),
    });
  },
};
