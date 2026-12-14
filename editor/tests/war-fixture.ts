// A made-up war index for the tests: the shape of StoryMods/war-index.json, with an invented map (a 4 x 3 grid of
// land with a column of sea), invented cities and one invented operation. No game data.
import type { WarIndex, WarTile } from '../src/lib/warindex.ts';

export function warFixture(): WarIndex {
  const tiles: WarTile[] = [];
  const cols = 4, rows = 3, s = 0.25;
  const name = (c: number, r: number) => c === cols ? `S${r + 1}` : String(r * cols + c + 1);
  for (let r = 0; r < rows; r++) for (let c = 0; c <= cols; c++) {
    const n = name(c, r), cx = c * s + s / 2, cy = -(r * s + s / 2);
    const nb: string[] = [];
    for (const [dc, dr] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const c2 = c + dc, r2 = r + dr;
      if (c2 >= 0 && c2 <= cols && r2 >= 0 && r2 < rows) nb.push(name(c2, r2));
    }
    tiles.push({
      name: n, type: c === cols ? 'Sea' : 'Land', ground: n === '6' ? 'Mountain' : 'Default', shore: c === cols - 1, defence: 'None', neighbours: nb,
      centre: [cx, cy], size: [s, s],
      shape: [[cx - s / 2, cy - s / 2], [cx + s / 2, cy - s / 2], [cx + s / 2, cy + s / 2], [cx - s / 2, cy + s / 2]],
    });
  }
  const t = (tile: string, owner: string, extra: object = {}) => ({ tile, type: tile.startsWith('S') ? 'Sea' : 'Land', ground: 'Default', owner, fort: 0, defence: 'None', flags: [] as string[], ...extra });
  return {
    format: 1, stamp: 'test', source: 'offline',
    map: { name: 'Map_Test', pack: 'StoryPack_Rizia', bounds: [0, -0.75, 1.25, 0], tiles },
    unitTypes: [
      { name: 'LandUnit_Infantry', title: 'Infantry', class: 'LandUnit', side: 'RizianArmy', totalVariable: 'RiziaDLC.Army_Unit_Infantry_Total' },
      { name: 'LandUnit_Armor', title: 'Tank', class: 'LandUnit', side: 'RizianArmy', totalVariable: 'RiziaDLC.Army_Unit_Tank_Total' },
      { name: 'NavalUnit_MilitaryShip', title: 'Warship', class: 'NavalUnit', side: 'RizianArmy' },
      { name: 'AirUnit_Bomber', title: 'Bomber', class: 'AirUnit', side: 'RizianArmy' },
      { name: 'City_Alpha', title: 'Alpha', class: 'City', side: 'RizianArmy', capturedVariable: 'RiziaDLC.War_Objective_Captured_Pales' },
      { name: 'City_Beta', title: 'Beta', class: 'City', side: 'RizianArmy', capturedVariable: '' },
    ],
    objectives: [],
    operations: [{
      operation: 'Operation_1', tiles: ['1', '2', '3', '5', '6', '7', 'S1', 'S2'],
      supplyLines: [['1', '2', '3']],
      tileSetups: [{ when: '', tiles: [t('1', 'Player', { flags: ['deployment'] }), t('2', 'Player'), t('3', 'Enemy', { defence: 'City' }), t('5', 'Player'),
        t('6', 'Enemy', { ground: 'Mountain', fort: 1 }), t('7', 'Enemy'), t('S1', 'EmptySea'), t('S2', 'EmptySea')] },
        { when: 'RiziaDLC.War_CapturedCityCount >= 1', tiles: [t('3', 'Player', { defence: 'City' })] }],
      tileOverrides: [],
      enemyUnits: [{ when: 'RiziaDLC.War_CapturedCityCount >= 1', units: [{ tile: '7', unit: 'LandUnit_Infantry', side: 'Enemy' }] },
        { when: '', units: [{ tile: '6', unit: 'LandUnit_Armor', side: 'Enemy' }, { tile: 'S2', unit: 'NavalUnit_MilitaryShip', side: 'Enemy' }] }],
      enemyUnitOverrides: [],
      playerCities: [{ when: '', units: [{ tile: '1', unit: 'City_Beta', side: 'Player' }] }],
      enemyCities: [{ when: '', units: [{ tile: '3', unit: 'City_Alpha', side: 'Enemy' }] }],
      events: [{ on: 'turn', when: '', phase: 1, turn: 2, fragment: 'Some_Game_Decision', once: true }],
    }],
    settings: { turnLimit: 10, blockades: [] },
  };
}
