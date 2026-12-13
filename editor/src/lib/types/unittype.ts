// A new unit type for the war map (Rizia only): a copy of one of the game's unit types (its model and sounds) with its
// own name, description, side, stats, abilities, training costs and pictures, and its own count memory (how many the
// player has, how many died, ...). Compiles to a kit item (kit/UnitType.json); war operations can place it as an enemy
// unit or a city, the player can deploy it and train more.
import { keyBody, modSet, type Item, type Mod } from '../model.ts';
import { flagName, type ContentType, type Source } from './schema.ts';
import { WAR_PACK, getWar, unitLabel, type WarIndex, type WarUnitType } from '../warindex.ts';

export const UNIT_CLASSES: [string, string][] = [['LandUnit', 'Land unit'], ['NavalUnit', 'Ship'], ['City', 'City']];
export const UNIT_SIDES: [string, string][] = [['RizianArmy', 'The army'], ['HouseToras', 'House Toras'], ['HouseAzaro', 'House Azaro'], ['HouseSazon', 'House Sazon']];
const KEEP: [string, string][] = [['', 'As the base unit'], ['yes', 'Yes'], ['no', 'No']];
export const STATS: [string, string, string][] = [
  ['organization', 'Organization', 'Its strength: the damage it takes before it is lost.'],
  ['attack', 'Attack', 'Its strength when it attacks.'],
  ['defence', 'Defence', 'Its strength when it is attacked.'],
  ['landSupport', 'Land support', 'What it adds when it supports a battle on land.'],
  ['navalSupport', 'Naval support', 'What it adds when it supports a battle at sea.'],
];
export const COSTS: [string, string][] = [['manpower', 'Manpower'], ['equipment', 'Equipment'], ['tanks', 'Tanks'], ['trucks', 'Trucks'],
  ['ships', 'Ships'], ['submarines', 'Submarines'], ['bombers', 'Bomber planes'], ['fighters', 'Fighter planes']];
const FLAGS: [string, string, string][] = [
  ['fastMoveOnSupplyLine', 'Moves fast on supply lines', 'It can move further along a supply line in one turn.'],
  ['skipMountainPenalty', 'At home in the mountains', 'Mountains don’t slow it down.'],
  ['mountainCrossingPenalty', 'Weaker attacking into mountains', 'Its attack drops when it attacks a mountain tile.'],
  ['canBlockade', 'Can blockade', 'A ship that can blockade a port.'],
];

/** The game's unit types of a class, to copy from. */
const bases: Source = (_ix, _mod, item) => (getWar()?.unitTypes ?? [])
  .filter(u => !item?.class || u.class === item.class)
  .map(u => ({ value: u.name, label: unitLabel(getWar(), u.name), detail: `${u.class === 'City' ? 'City' : u.class === 'NavalUnit' ? 'Ship' : 'Land unit'} · organization ${u.organization ?? '?'}, attack ${u.attack ?? '?'}, defence ${u.defence ?? '?'}` }));

/** The count memory items of a unit type, by kind. */
export function unitVars(mod: { id: string }, it: { key: string; title: string; class?: string }) {
  const set = modSet(mod), body = keyBody(mod, it.key), t = it.title || 'the unit';
  const v = (k: string) => flagName(set, 'Unit', `${body}_${k}`);
  const out: Record<string, { name: string; type: 'Integer' | 'Boolean'; description: string }> = it.class === 'City'
    ? { captured: { name: v('Captured'), type: 'Boolean', description: `Made by the editor: yes once the player has taken the city “${t}”.` } }
    : {
      total: { name: v('Total'), type: 'Integer', description: `Made by the editor: how many “${t}” units the player has.` },
      dead: { name: v('Dead'), type: 'Integer', description: `Made by the editor: how many “${t}” units were lost.` },
      deployed: { name: v('Deployed'), type: 'Integer', description: `Made by the editor: how many “${t}” units are on the war map.` },
      inTraining: { name: v('InTraining'), type: 'Integer', description: `Made by the editor: how many “${t}” units are in training.` },
      onMission: { name: v('OnMission'), type: 'Integer', description: `Made by the editor: how many “${t}” units are away on a mission.` },
    };
  return out;
}

/** The war index with the mod's own unit types added, so the board and its checks know them. */
export function withModUnits(w: WarIndex | null, mod: Mod): WarIndex | null {
  if (!w) return w;
  const mine = mod.items.filter(i => i.type === 'unittype' && i.key);
  if (!mine.length) return w;
  const units: WarUnitType[] = mine.map(i => {
    const b = w.unitTypes.find(u => u.name === i.base);
    const n = (k: string) => (typeof i[k] === 'number' ? i[k] : (b as any)?.[k]);
    return { name: i.key, title: i.title || i.key, class: i.class, side: i.side || b?.side || 'RizianArmy', organization: n('organization'), attack: n('attack'), defence: n('defence'),
      capturedVariable: i.class === 'City' ? unitVars(mod, i).captured?.name : '', totalVariable: i.class === 'City' ? '' : unitVars(mod, i).total?.name, mine: true } as WarUnitType;
  });
  return { ...w, unitTypes: [...w.unitTypes.filter(u => !units.some(m => m.name === u.name)), ...units] };
}

const yn = (v: string) => (v === 'yes' ? true : v === 'no' ? false : undefined);
const num = (key: string, label: string, hint: string, max = 99) => ({ key, kind: 'number' as const, label, hint, min: 0, max, blank: true, placeholder: 'As the base unit' });

export const unittype: ContentType = {
  id: 'unittype', label: 'unit type', plural: 'Unit types', icon: 'U', formNo: '7U', formName: 'Unit establishment',
  help: 'A new kind of unit for the war map. It starts as a copy of one of the game’s units (its model on the map, its sounds) and you change its name, side, strength, abilities, training costs and pictures. Your war operations can place it as an enemy unit or a city; if the player has some, they can deploy it at the start of a war and train more.',
  title: { label: 'Name of the unit', hint: 'Shown on the war map and in the army panels, e.g. “Royal Guard”.', placeholder: 'e.g. Royal Guard', fresh: 'New unit' },
  keyWord: 'Unit',
  parts: [
    { title: 'What it is', fields: [
      { key: 'class', kind: 'select', options: UNIT_CLASSES, label: 'Kind', hint: 'A land unit, a ship or a city. It decides where it can stand.' },
      { key: 'base', kind: 'pick', source: bases, label: 'Copy of', hint: 'The game’s unit it starts from: its model, sounds and every value you leave empty.', placeholder: 'Pick a game unit, e.g. Infantry' },
      { key: 'side', kind: 'select', options: UNIT_SIDES, label: 'Serves', hint: 'Whose unit it is, as the army panels show it.' },
      { key: 'description', kind: 'longtext', rows: 2, label: 'Description', hint: 'One or two lines in the unit’s details.', placeholder: 'e.g. Volunteers from the palace guard, steady under fire.' },
    ] },
    { title: 'Strength', fields: [
      ...STATS.map(([k, l, h]) => num(k, l, h)),
      ...FLAGS.map(([k, l, h]) => ({ key: k, kind: 'select' as const, options: KEEP, label: l, hint: h, show: (it: Item) => it.class !== 'City' && (k !== 'canBlockade' || it.class === 'NavalUnit') })),
    ] },
    { title: 'The player’s units', fields: [
      { key: 'count', kind: 'number', min: 0, max: 99, label: 'The player starts with', hint: 'How many the player has from the start (0: none until they are trained or a change adds some).', show: it => it.class !== 'City' },
      { key: 'deployable', kind: 'yesno', label: 'Can be deployed', hint: 'Yes: the player can put it on the map at the start of a war.', show: it => it.class !== 'City' },
      { key: 'trainable', kind: 'select', options: KEEP, label: 'Can be trained', hint: 'Yes: the player can train more on the army production panel.', show: it => it.class !== 'City' },
      ...COSTS.map(([k, l]) => ({ ...num(`cost_${k}`, `Training cost: ${l.toLowerCase()}`, `How much ${l.toLowerCase()} one unit costs to train.`, 999), show: (it: Item) => it.class !== 'City' && it.trainable !== 'no' })),
    ] },
    { title: 'Pictures', fields: [
      { key: 'image', kind: 'image', empty: 'As the base unit', label: 'Picture', hint: 'The picture in the unit’s details and on the production panel. Upload a PNG; none keeps the base unit’s.' },
      { key: 'icon', kind: 'image', empty: 'As the base unit', label: 'Icon', hint: 'The small picture on the deployment panel. Upload a square PNG; none keeps the base unit’s.' },
      { key: 'scale', kind: 'number', min: 0, max: 5, blank: true, label: 'Model size', hint: 'The size of its model on the map (1 is normal). Empty: the base unit’s.', placeholder: 'As the base unit' },
    ] },
  ],
  defaults: () => ({
    class: 'LandUnit', base: 'LandUnit_Infantry', side: 'RizianArmy', description: '',
    organization: null, attack: null, defence: null, landSupport: null, navalSupport: null,
    fastMoveOnSupplyLine: '', skipMountainPenalty: '', mountainCrossingPenalty: '', canBlockade: '',
    count: 2, deployable: true, trainable: '', ...Object.fromEntries(COSTS.map(([k]) => [`cost_${k}`, null])),
    image: '', icon: '', scale: null,
  }),
  memory: (it, mod) => Object.entries(unitVars(mod, it)).map(([k, v]) => ({ name: v.name, type: v.type, description: v.description,
    value: v.type === 'Boolean' ? 'False' : k === 'total' ? String(Math.max(0, Math.round(Number(it.count) || 0))) : '0' })),
  summary: it => `${UNIT_CLASSES.find(c => c[0] === it.class)?.[1] ?? it.class} · copy of ${unitLabel(getWar(), it.base)}`,
  check(it, ctx) {
    if (ctx.pack !== WAR_PACK) ctx.err(`Unit types are for the war map, which only the Rizia story has. This mod is for ${ctx.storyName}.`);
    if (!UNIT_CLASSES.some(c => c[0] === it.class)) ctx.err('Pick what kind of unit it is.');
    if (!it.base) ctx.err('Pick the game unit it is a copy of (under “Copy of”).');
    else if (ctx.war) {
      const b = ctx.war.unitTypes.find(u => u.name === it.base && !(u as any).mine);
      if (!b) ctx.err(`“${it.base}” isn’t one of the game’s units. Pick another under “Copy of”.`);
      else if (b.class !== it.class) ctx.err(`It is a ${UNIT_CLASSES.find(c => c[0] === it.class)?.[1].toLowerCase() ?? it.class}, but ${unitLabel(ctx.war, it.base)} is a ${UNIT_CLASSES.find(c => c[0] === b.class)?.[1].toLowerCase() ?? b.class}. A copy keeps its model, so pick a game unit of the same kind.`);
      if (ctx.war.unitTypes.some(u => u.name === it.key && !(u as any).mine)) ctx.err(`The game already has a unit type called “${it.key}”. Change the internal name under Advanced.`);
    } else ctx.warn('The war index isn’t connected, so the unit it copies can’t be checked. Connect it on the Set up page.');
    if (!it.description.trim()) ctx.warn('It has no description. The player sees it in the unit’s details.');
    if (it.class !== 'City' && !(Number(it.count) > 0) && it.trainable !== 'yes' && it.deployable)
      ctx.warn('The player starts with none and can’t train it, so they can only deploy it after a change gives them some.');
  },
  compile(it, ctx) {
    const stats = Object.fromEntries(STATS.map(([k]) => [k, it[k]]).filter(([, v]) => typeof v === 'number' && isFinite(v)).map(([k, v]) => [k, Math.round(v)]));
    const flags = Object.fromEntries(FLAGS.map(([k]) => [k, yn(it[k])]).filter(([k, v]) => v !== undefined && it.class !== 'City' && (k !== 'canBlockade' || it.class === 'NavalUnit')));
    const costs = it.class === 'City' ? {} : Object.fromEntries(COSTS.map(([k]) => [k, it[`cost_${k}`]]).filter(([, v]) => typeof v === 'number' && isFinite(v)).map(([k, v]) => [k, Math.round(v)]));
    const vars = Object.fromEntries(Object.entries(unitVars(ctx.mod, it)).map(([k, v]) => [k, v.name]));
    const trainable = it.class === 'City' ? false : yn(it.trainable);
    ctx.kit('UnitType', {
      name: it.key, base: it.base, class: it.class, side: it.side, title: it.title.trim(), description: it.description.trim(),
      ...(Object.keys(stats).length ? { stats } : {}), ...(Object.keys(flags).length ? { flags } : {}),
      ...(trainable !== undefined ? { trainable } : {}), deployable: it.class !== 'City' && !!it.deployable,
      ...(Object.keys(costs).length ? { costs } : {}), variables: vars,
      ...Object.fromEntries([['image', ctx.image(it.image, 'The picture')], ['icon', ctx.image(it.icon, 'The icon')]].filter(([, v]) => v)),
      ...(typeof it.scale === 'number' && it.scale > 0 ? { scale: it.scale } : {}),
    });
  },
};
