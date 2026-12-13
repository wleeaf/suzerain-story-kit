// A sample war mod, written the way a writer would: the war wizard, then a few changes on the board, two events, a war
// objective and a shorter phase. For tests/export-sample.ts --war (checked against the game with tests/MergeTest).
import { newMod, type Mod } from '../src/lib/model.ts';
import type { GameIndex } from '../src/lib/gameindex.ts';
import { makeWar } from '../src/lib/warwizard.ts';
import { newItem, typeById } from '../src/lib/types/index.ts';
import { boardTiles, effectiveTile, type WarIndex } from '../src/lib/warindex.ts';
import { newEvent, newObjective } from '../src/lib/types/warop.ts';

export function sampleWar(ix: GameIndex, war: WarIndex): Mod {
  const mod = newMod('StoryPack_Rizia');
  Object.assign(mod, { id: 'iron-gate', name: 'Iron Gate', version: '0.1.0', idSeed: '1A7E', description: 'A sample war on the Pales map.' });
  const op = makeWar(mod, ix, war, { name: 'Operation: Iron Gate', enemy: 'Pales', turns: [7, 8], win: 'cities', cities: 2 });
  const land = boardTiles(war, op.board).filter(t => war.map.tiles.find(x => x.name === t)?.type === 'Land');
  const tiles = land.filter(t => effectiveTile(war, op.board, t).owner === 'Player');
  // Capture events and objectives go on tiles the enemy holds: a tile the player already holds never changes hands.
  const enemy = land.filter(t => effectiveTile(war, op.board, t).owner === 'Enemy');
  const ambush = Object.assign(newItem(mod, typeById('decision')!, 'Ambush at the Pass'), {
    description: 'Scouts report enemy troops waiting in the hills.', options: [{ text: 'Press on.', cond: '', effects: '' }, { text: 'Wait for the tanks.', cond: '', effects: '' }],
    token: op.phases[0].token,
  });
  mod.items.push(ambush);
  op.board.setup[tiles[0]] = { fort: 2 };
  op.board.setup[tiles[1]] = { flags: ['antiAir'] };
  op.events.push({ ...newEvent(), on: 'turn', phase: 1, turn: 3, fragment: ambush.key });
  op.events.push({ ...newEvent(), on: 'capture', tile: enemy[0], to: 'Player', fragment: ambush.key, once: true });
  const pass = Object.assign(newItem(mod, typeById('objective')!, 'Take the pass'), {
    description: 'Open the road through the hills.', tile: enemy[1], onComplete: 'IronGate.PassTaken = true;',
  });
  mod.items.push(pass);
  mod.variables.push({ name: 'IronGate.PassTaken', type: 'Boolean', value: 'False', description: 'The pass objective was completed.' });
  op.objectives.push({ ...newObjective(), objective: pass.key });
  op.turnLimit = 8;
  return mod;
}
