// The narrative war wizard: a war told through decisions, news and the overview, like the Sordland story's wars, with
// no war map. It writes a decision that declares the war, a decision on each front turn that moves a war score, a
// situation card while the war lasts, the enemy country's relation (at war) when it is on the map, and a last decision
// that ends the war in victory or defeat by the score, with news of each. Every part is an ordinary item.
import { type Anchor, type Item, type Mod, modSet, keyBody, uniqueKey } from './model.ts';
import { type GameIndex, scheduleOf } from './gameindex.ts';
import { typeById, newItem } from './types/index.ts';
import { ofStory, sources } from './types/schema.ts';
import { countries } from './types/relation.ts';

export interface NarrativeWarAnswers {
  name: string;
  enemy: string;
  /** The turn the war can be declared in (1-based). */
  declare: number;
  /** The turns with a front decision, in order. */
  fronts: number[];
  /** The turn the war ends in. */
  end: number;
  /** The war score needed to win. */
  win: number;
}

/** The first fragment of a turn, to place something at the same time. */
function anchorAt(ix: GameIndex, pack: string, turn: number): Anchor | null {
  const t = scheduleOf(ix, pack)?.Turns[turn - 1];
  const f = t?.Steps.find(s => s.Fragments.length)?.Fragments[0];
  return f ? { mode: 'with', fragment: f } : null;
}
function capital(ix: GameIndex, mod: Mod): string {
  const places = sources.places(ix, mod).map(p => p.value);
  return places.find(p => /PorteDrazon|Lespia|Capital/i.test(p)) ?? places.find(p => /City/i.test(p)) ?? places[0] ?? '';
}
const ORD = ['first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth'];

/** What the wizard would make, without changing the mod: the items in order and the memory items. */
export function planNarrativeWar(mod: Mod, ix: GameIndex, a: NarrativeWarAnswers): { items: Item[]; variables: Mod['variables']; problems: string[] } {
  const problems: string[] = [];
  const name = a.name.trim() || 'The War', enemy = a.enemy.trim() || 'the enemy';
  const turns = scheduleOf(ix, mod.pack)?.Turns.length ?? 0;
  if (!turns) problems.push('Your game data has no turn schedule for this story.');
  if (!a.fronts.length) problems.push('A war needs at least one front turn.');
  if (a.fronts.some(t => t < a.declare)) problems.push('Every front turn must come after the war can be declared.');
  if (a.fronts.some(t => t > a.end)) problems.push('Every front turn must come before the war ends.');
  if (a.end < a.declare) problems.push('The war must end after it begins.');
  if (!(a.win >= 1)) problems.push('The score to win must be at least 1.');
  const scratch: Mod = { ...mod, items: [...mod.items], variables: [...mod.variables] };
  const make = (type: string, title: string, fields: Record<string, any>) => {
    const it = Object.assign(newItem(scratch, typeById(type)!, title), fields);
    scratch.items.push(it);
    return it;
  };
  const set = modSet(mod), body = keyBody(mod, uniqueKey(scratch, name, 'War'));
  const v = (k: string) => `${set}.War_${body}_${k}`;
  const atWar = v('AtWar'), score = v('Score'), over = v('Over'), won = v('Won');
  const variables: Mod['variables'] = [
    { name: atWar, type: 'Boolean', value: 'False', description: `Yes while “${name}” is being fought.` },
    { name: score, type: 'Integer', value: '0', description: `The war score of “${name}”: raised by successes at the front.` },
    { name: over, type: 'Boolean', value: 'False', description: `Yes once “${name}” has ended, either way.` },
    { name: won, type: 'Boolean', value: 'False', description: `Yes if “${name}” ended in victory.` },
  ];
  const home = capital(ix, mod);
  const paper = ofStory(ix, 'NewsCategoryData', mod.pack)[0]?.name ?? '';

  const victory = make('news', `Victory over ${enemy}`, {
    text: `${name} is over. After months of fighting, ${enemy} has asked for terms, and the capital celebrates.`, newspaper: paper, publish: 'change', rule: '',
  });
  const defeat = make('news', `Peace with ${enemy}`, {
    text: `${name} is over. The government has accepted terms from ${enemy}, and the soldiers come home.`, newspaper: paper, publish: 'change', rule: '',
  });
  make('decision', `War with ${enemy}`, {
    description: `The generals say the country is ready to fight ${enemy}. Once war is declared, there is no easy way back.`,
    hubTitle: '', hubDescription: `The generals await your word on ${enemy}.`,
    options: [{ text: 'Declare war.', cond: '', effects: `${atWar} = true;` }, { text: 'Not yet.', cond: '', effects: '' }],
    placement: anchorAt(ix, mod.pack, a.declare), token: home, condition: `${over} == false`, onEnd: '',
  });
  make('situation', name, {
    kind: 'situation', description: `The country is at war with ${enemy}. Every decision at the front moves the war score.`,
    category: 'Military', severity: 'High', shownWhile: atWar,
  });
  a.fronts.forEach((t, i) => make('decision', `${name}: the ${ORD[i] ?? `${i + 1}th`} front`, {
    description: `News from the front: the army has met ${enemy}'s forces. The generals ask for orders.`,
    hubTitle: '', hubDescription: 'The generals ask for orders.',
    options: [
      { text: 'Press the attack.', cond: '', effects: `${score} += 2;` },
      { text: 'Hold the line.', cond: '', effects: `${score} += 1;` },
      { text: 'Fall back and save our men.', cond: '', effects: '' },
    ],
    placement: anchorAt(ix, mod.pack, t), token: home, condition: `${atWar} == true && ${over} == false`, onEnd: '',
  }));
  make('decision', `The End of ${name.replace(/^The /, 'the ')}`, {
    description: `${enemy[0].toUpperCase() + enemy.slice(1)} has sent envoys. How the war ends depends on how it went at the front.`,
    hubTitle: '', hubDescription: 'The envoys are waiting.',
    options: [
      { text: 'Dictate the terms of victory.', cond: `${score} >= ${a.win}`, effects: `${won} = true;\n${over} = true;\n${atWar} = false;\nEnableNews("${victory.key}");` },
      // Always open, so the decision can always be finished (a player who is winning may still make peace).
      { text: 'Accept their terms.', cond: '', effects: `${over} = true;\n${atWar} = false;\nEnableNews("${defeat.key}");` },
    ],
    placement: anchorAt(ix, mod.pack, a.end), token: home, condition: `${atWar} == true && ${over} == false`, onEnd: '',
  });
  const country = countries(ix, mod).find(c => c.label?.toLowerCase() === enemy.toLowerCase() || c.value.toLowerCase().endsWith('_' + enemy.toLowerCase()));
  if (country) make('relation', `${name}: relations with ${enemy}`, { country: country.value, levels: [{ rule: `${atWar} == true`, level: 'AtWar' }] });
  if (!paper) problems.push('This story has no newspaper for the war news.');
  if (a.declare > turns || a.end > turns || a.fronts.some(t => t > turns)) problems.push(`The story has only ${turns} turns.`);
  return { items: scratch.items.slice(mod.items.length), variables, problems };
}

/** Runs the wizard on the mod: adds what planNarrativeWar makes. Returns the declaring decision. */
export function makeNarrativeWar(mod: Mod, ix: GameIndex, a: NarrativeWarAnswers): Item {
  const plan = planNarrativeWar(mod, ix, a);
  if (plan.problems.length) throw new Error(plan.problems.join(' '));
  for (const v of plan.variables) if (!mod.variables.some(x => x.name === v.name)) mod.variables.push(v);
  mod.items.push(...plan.items);
  return plan.items.find(i => i.type === 'decision')!;
}
