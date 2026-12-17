// The starting value of one of the game's own memory items: a patch of its _Variables record by name, with the
// fingerprint of the game's value ("$expect"), so a game update that changes the default leaves the mod's out and the
// load report says so (runtime JsonMerge; nothing new in the runtime). The game reads _Variables when a story starts,
// so the new value is where a new game begins; a loaded save keeps the values it was saved with.
import { fpValue } from '../fingerprint.ts';
import type { GameIndex } from '../gameindex.ts';
import type { ContentType, Source } from './schema.ts';

/** The game's memory items of a story: those in its variable sets. */
export function storyVars(ix: GameIndex | null, pack: string) {
  const sets = new Set(ix?.storypacks.find(p => p.NameInDatabase === pack)?.VariableSets ?? []);
  return (ix?.variables ?? []).filter(v => sets.has(v.name.split('.')[0]));
}
const vars: Source = (ix, mod) => storyVars(ix, mod.pack).map(v => ({ value: v.name, label: v.name, detail: `${v.type === 'Boolean' ? 'yes/no' : v.type === 'Integer' ? 'number' : 'text'}, starts at ${v.type === 'String' ? `“${v.value}”` : v.value || '(nothing)'}${v.description ? ' · ' + v.description : ''}` }));
const gameVar = (ix: GameIndex | null, name: string) => ix?.variables.find(v => v.name === name);

/** The value as the game stores it ("True"/"False", a whole number, a text); null when it isn't one of its type. */
export function storedValue(type: string, raw: string): string | null {
  const v = String(raw ?? '').trim();
  if (type === 'Boolean') return /^(true|yes)$/i.test(v) ? 'True' : /^(false|no)$/i.test(v) ? 'False' : null;
  if (type === 'Integer') return /^-?\d+$/.test(v) ? String(Number(v)) : null;
  return String(raw ?? '');
}

export const varstart: ContentType = {
  id: 'varstart', label: 'game memory start', plural: 'Game memory starts', icon: '₀', formNo: '5V', formName: 'Amendment to the starting record',
  help: 'Start one of the game’s own memory items at another value: a bigger budget, a flag already set, a text of yours. The new value is where a new game begins; a game loaded from a save keeps its own values. Your mod holds only your value: if a game update changes the game’s starting value, the game keeps its own and the load report says so.',
  title: { label: 'Name of the change', hint: 'For you and the load report only.', placeholder: 'e.g. Rizia starts with more energy', fresh: 'Game memory start' },
  keyWord: 'VarStart',
  parts: [
    { title: 'The memory item', fields: [
      { key: 'variable', kind: 'pick', source: vars, label: 'Memory item', hint: 'One of the story’s own memory items, by its name.', placeholder: 'Search, e.g. RiziaDLC.Resources_Energy' },
      { key: 'game', kind: 'preview', label: 'The game starts it at', hint: 'From your game index, not copied into your mod.', empty: 'Pick a memory item.',
        rows: (it, ix) => { const v = gameVar(ix, it.variable); return v ? [{ text: v.type === 'String' ? `“${v.value}”` : v.value || '(nothing)' }] : []; } },
      { key: 'value', kind: 'text', label: 'Start it at', hint: 'Yes/no items: yes or no. Numbers: a whole number. Text items: the text.', placeholder: 'e.g. 15' },
    ] },
  ],
  defaults: () => ({ variable: '', value: '' }),
  summary: it => `${it.variable || 'no memory item picked'}${it.variable ? ` starts at ${it.value || '(nothing)'}` : ''}`,

  check(it, ctx) {
    if (!it.variable) { ctx.err('Pick the memory item.'); return; }
    const v = gameVar(ctx.ix, it.variable);
    if (!v) { ctx.err(`The game has no memory item “${it.variable}”.`); return; }
    if (!storyVars(ctx.ix, ctx.pack).includes(v)) ctx.err(`“${it.variable}” belongs to another story, not ${ctx.storyName}.`);
    const value = storedValue(v.type, it.value);
    if (value === null) ctx.err(v.type === 'Boolean' ? 'A yes/no item starts at yes or no.' : 'A number item starts at a whole number.');
    else if (value === v.value) ctx.warn('That is the value the game starts it at already.');
    if (ctx.mod.items.some(o => o !== it && o.type === 'varstart' && o.variable === it.variable)) ctx.err(`Two of your changes start “${it.variable}”. Keep one.`);
  },

  compile(it, ctx) {
    const v = gameVar(ctx.ix, it.variable);
    const value = v ? storedValue(v.type, it.value) : null;
    if (!v || value === null) return;
    ctx.add('_Variables', { name: v.name, $patch: true, $expect: { value: fpValue(v.value) }, value });
  },
};
