// The war wizard: a whole war from a few answers. It makes the operation with its phases, the win and lose reports,
// a decision that declares the war, and news of the outcome, all wired together through the operation's war facts.
import { type Anchor, type Item, type Mod, modSet, keyBody } from './model.ts';
import { type GameIndex, scheduleOf } from './gameindex.ts';
import { typeById, newItem } from './types/index.ts';
import { ofStory, sources } from './types/schema.ts';
import { roman, warFacts, newPhase } from './types/warop.ts';
import { boardCities, unitOf, unitLabel, type WarIndex } from './warindex.ts';

export type WinKind = 'cities' | 'city' | 'losses';
export interface WarAnswers {
  name: string;
  enemy: string;
  /** The story turn each phase comes up in (1-based), in order. */
  turns: number[];
  win: WinKind;
  /** For 'cities': how many cities must be taken. */
  cities?: number;
  /** For 'city': the city unit type (City_Pales, ...) that must be taken. */
  city?: string;
}
export const WIN_KINDS: [WinKind, string][] = [['cities', 'Take a number of cities'], ['city', 'Take one city'], ['losses', 'Lose fewer units than the enemy']];

/** The turns of the story's schedule, for the wizard's pickers: [turn number, label]. */
export function storyTurns(ix: GameIndex | null, pack: string): [number, string][] {
  const s = ix && scheduleOf(ix, pack);
  // Turn titles carry the game's line breaks ("Chapter II:<br>Between-Seas").
  const plain = (x: string) => x.replace(/<br\s*\/?>/gi, ' ').replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim();
  return (s?.Turns ?? []).map((t, i) => [i + 1, `Turn ${i + 1}${t.TransitionTitle ? ' · ' + plain(t.TransitionTitle) : ''}`]);
}
/** The first fragment of a turn, to place something at the same time. */
function anchorAt(ix: GameIndex, pack: string, turn: number): Anchor | null {
  const t = scheduleOf(ix, pack)?.Turns[turn - 1];
  const f = t?.Steps.find(s => s.Fragments.length)?.Fragments[0];
  return f ? { mode: 'with', fragment: f } : null;
}
/** The map place a war is opened from: the game's own war place when the story has one (Rizia's invasion of Pales);
 *  in the other stories, Pales itself, whose war map the war is fought on. */
function warPlace(ix: GameIndex, mod: Mod): string {
  const places = sources.places(ix, mod).map(p => p.value);
  return places.find(p => /InvasionOfPales/i.test(p)) ?? places.find(p => /Country_Pales$/i.test(p)) ?? places.find(p => /Event.*(War|Pales)/i.test(p))
    ?? places.find(p => /Pales/i.test(p)) ?? places[0] ?? '';
}
/** Where the war is declared: the story's seat of government (Porte Drazon, Lachaven), or the war's own place in a
 *  story without cities on its map (The Neutral Lens). */
function capital(ix: GameIndex, mod: Mod): string {
  const places = sources.places(ix, mod).map(p => p.value);
  return places.find(p => /PorteDrazon/i.test(p)) ?? places.find(p => /City_Lachaven$/i.test(p)) ?? places.find(p => /City/i.test(p)) ?? warPlace(ix, mod);
}

/** What the wizard would make, without changing the mod: the items in order and the memory items. */
export function planWar(mod: Mod, ix: GameIndex, war: WarIndex | null, a: WarAnswers): { items: Item[]; variables: Mod['variables']; problems: string[] } {
  const problems: string[] = [];
  const name = a.name.trim() || 'New war', enemy = a.enemy.trim() || 'the enemy';
  if (!a.turns.length) problems.push('A war needs at least one phase.');
  const scratch: Mod = { ...mod, items: [...mod.items], variables: [...mod.variables] };
  const make = (type: string, title: string, fields: Record<string, any>) => {
    const it = Object.assign(newItem(scratch, typeById(type)!, title), fields);
    scratch.items.push(it);
    return it;
  };
  const place = warPlace(ix, mod);

  const op = make('warop', name, {});
  const facts = warFacts(mod, op);
  const declared = `${modSet(mod)}.War_${keyBody(mod, op.key)}_Declared`;
  const variables: Mod['variables'] = [{ name: declared, type: 'Boolean', value: 'False', description: `Yes once war is declared for “${name}”.` }];

  let rule = '';
  if (a.win === 'cities') {
    // Counted from the enemy's cities on the board, each by the game's "captured" flag. The game's own count
    // (War_CapturedCityCount) also counts Rizia's border cities and is only worked out after each scene, so it
    // can't tell how many cities this war took.
    const n = Math.max(1, Math.round(a.cities ?? 2));
    const flags = war ? [...new Set(boardCities(war, op.board).filter(c => c.side === 'Enemy').map(c => unitOf(war, c.unit)?.capturedVariable ?? '').filter(v => v))] : [];
    if (!war) problems.push('Connect the war index to count the enemy’s cities.');
    else if (flags.length < n) problems.push(`The board has ${flags.length} enemy ${flags.length === 1 ? 'city' : 'cities'} the game keeps track of; the war can’t ask for ${n}.`);
    else rule = combinations(flags, n).map(c => c.map(v => `${v} == true`).join(' && ')).map(t => n > 1 && flags.length > n ? `(${t})` : t).join(' || ');
  } else if (a.win === 'city') {
    const u = war && a.city ? unitOf(war, a.city) : undefined;
    if (!u?.capturedVariable) problems.push(war ? 'Pick the city that must be taken.' : 'Connect the war index to pick a city.');
    else rule = `${u.capturedVariable} == true`;
  } else rule = `${facts.enemyLosses.name} > ${facts.playerLosses.name}`;
  const goal = a.win === 'cities' ? `took ${a.cities ?? 2} cities` : a.win === 'city' ? `took ${a.city && war ? unitLabel(war, a.city).replace(/ \(city\)$/, '') : 'the city'}` : `outfought ${enemy}`;

  const win = make('report', `${name} Succeeds`, {
    text: `The General Staff reports that ${name} has met its goal: our forces ${goal}.`,
    kind: 'Default', token: place, show: 'change',
  });
  const lose = make('report', `${name} Fails`, {
    text: `The General Staff reports that ${name} has failed. ${enemy[0].toUpperCase() + enemy.slice(1)} held, and our forces fell back.`,
    kind: 'Default', token: place, show: 'change',
  });
  const firstTurn = a.turns[0] ?? 1;
  make('decision', `War with ${enemy}`, {
    description: `The General Staff is ready to move against ${enemy}. Once war is declared, ${name} begins.`,
    hubTitle: '', hubDescription: `The generals await your word on ${enemy}.`,
    // The phases sit on the war's map place, which the story may keep hidden until its own war (the Rizia invasion
    // token starts disabled): declaring the war shows it, or the phases could never be opened.
    options: [{ text: 'Declare war.', cond: '', effects: `${declared} = true;${place ? `\nEnableToken("${place}");` : ''}` }, { text: 'Not yet.', cond: '', effects: '' }],
    placement: anchorAt(ix, mod.pack, Math.max(1, firstTurn - 1)), token: capital(ix, mod), condition: '', onEnd: '',
  });
  Object.assign(op, {
    phases: a.turns.map((t, i) => ({
      ...newPhase(), title: `${name} – Phase ${roman(i + 1)}`, subtitle: `Against ${enemy}`,
      placement: anchorAt(ix, mod.pack, t), token: place, condition: `${declared} == true`,
    })),
    resultRule: rule, winReport: win.key, loseReport: lose.key,
  });
  const paper = ofStory(ix, 'NewsCategoryData', mod.pack)[0]?.name;
  if (paper) {
    make('news', `Victory Against ${enemy}`, { text: `${name} has ended in victory.`, newspaper: paper, publish: 'rule', rule: `${facts.won.name} == true` });
    make('news', `Setback Against ${enemy}`, { text: `${name} has ended without the hoped-for success.`, newspaper: paper, publish: 'rule', rule: `${facts.over.name} == true && ${facts.won.name} == false` });
  }
  const items = scratch.items.slice(mod.items.length);
  // The operation is listed first.
  items.sort((x, y) => (x.type === 'warop' ? -1 : 0) - (y.type === 'warop' ? -1 : 0));
  return { items, variables, problems };
}

/** Runs the wizard on the mod: adds what planWar makes. Returns the operation. */
export function makeWar(mod: Mod, ix: GameIndex, war: WarIndex | null, a: WarAnswers): Item {
  const plan = planWar(mod, ix, war, a);
  if (plan.problems.length) throw new Error(plan.problems.join(' '));
  for (const v of plan.variables) if (!mod.variables.some(x => x.name === v.name)) mod.variables.push(v);
  mod.items.push(...plan.items);
  return plan.items.find(i => i.type === 'warop')!;
}

/** Every way to pick k of the list, in order. */
function combinations<T>(list: T[], k: number): T[][] {
  if (k === 0) return [[]];
  return list.flatMap((x, i) => combinations(list.slice(i + 1), k - 1).map(c => [x, ...c]));
}
