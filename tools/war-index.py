"""Builds the war index (StoryMods/war-index.json) from the game's own asset bundles, without running the game.

usage: war-index.py <game folder or StandaloneWindows64 bundle folder> <out war-index.json> [stamp]

The runtime writes the same file at the game's start from the same assets (runtime/WarIndexStart.cs) and again from
the running game when a war opens (runtime/WarBridge.cs); this script makes it without the game, for the kit's own
tests and for release/build.sh, which compiles story mods against it (the same game files give the same file; the
runtime's in-war copy holds the tiles' defences as that war set them up). Needs the packages in war-index-requirements.txt (UnityPy). It reads only
the bundles that hold the war (found by scanning each bundle block by block; every size: the Marine unit's bundle is
over 5 MB), about 1.5 GB at the peak, never writes game data anywhere but <out>, and the file it writes is the
player's own: it is not shipped with the kit.

Map coordinates: the war map's own space (the map prefab's root), x to the right, y up, in Unity units. A tile is a
quad (centre and size) whose mask texture gives its shape; the shape is traced on a 128x128 grid of the 512x512 mask
(alpha above half), the largest piece only, then simplified. runtime/WarIndex.cs traces the same way.
"""
import json
import lzma
import os
import struct
import sys

import UnityPy

FORMAT = 1
ENUMS = {
    'tileType': ['Land', 'Sea'], 'groundType': ['Default', 'Mountain'], 'allegiance': ['Player', 'Enemy', 'EmptySea'],
    'defence': ['None', 'DefencePoint', 'FortifiedDefencePoint', 'CitySurroundings', 'City', 'KeyLocation'],
    'unitType': ['LandUnit', 'NavalUnit', 'City', 'AirUnit'], 'alignment': ['RizianArmy', 'HouseToras', 'HouseAzaro', 'HouseSazon'],
    'tokenAction': ['None', 'Move', 'Fortify', 'Swap', 'SupportLandBattleAttackerFromSea', 'SupportLandBattleDefenderFromSea',
                    'SupportAttacker', 'SupportDefender', 'Overrun', 'StartBattle', 'Retreat'],
}
WANT = [b'map_rizia_paleswar', b'palestile', b'waroperationdata', b'warunittypedata', b'warobjectivedata', b'warconfiguration',
        b'landunit_', b'navalunit_', b'airunit_', b'city_', b'objective_']
GRID = 128           # tracing grid per mask side
EPS = 0.75           # simplification tolerance, in grid cells


def enum(kind, v):
    vals = ENUMS[kind]
    return vals[v] if isinstance(v, int) and 0 <= v < len(vals) else str(v)


# --- bundle scan: which bundles hold war assets (one block at a time) ---
def _cstr(f):
    b = b''
    while (c := f.read(1)) not in (b'\0', b''):
        b += c
    return b


def bundle_has(path, pats):
    import lz4.block
    with open(path, 'rb') as f:
        if f.read(8) != b'UnityFS\0':
            return False
        ver = struct.unpack('>I', f.read(4))[0]; _cstr(f); _cstr(f)
        size, csz, usz, flags = struct.unpack('>qIII', f.read(20))
        if ver >= 7:
            f.seek((f.tell() + 15) // 16 * 16)
        if flags & 0x80:
            pos = f.tell(); f.seek(size - csz); raw = f.read(csz); f.seek(pos)
        else:
            raw = f.read(csz)
        comp = flags & 0x3f
        info = raw if comp == 0 else lz4.block.decompress(raw, uncompressed_size=usz) if comp in (2, 3) else lzma.decompress(raw)
        if flags & 0x200:
            f.seek((f.tell() + 15) // 16 * 16)
        n = struct.unpack('>i', info[16:20])[0]
        o, tail = 20, b''
        for _ in range(n):
            u, c, bf = struct.unpack('>IIH', info[o:o + 10]); o += 10
            data = f.read(c); k = bf & 0x3f
            d = data if k == 0 else lz4.block.decompress(data, uncompressed_size=u) if k in (2, 3) else \
                lzma.LZMADecompressor(format=lzma.FORMAT_RAW, filters=[{'id': lzma.FILTER_LZMA1}]).decompress(data[5:])
            low = (tail + d).lower()
            if any(p in low for p in pats):
                return True
            tail = d[-64:]
    return False


def bundle_dir(arg):
    for sub in ('', 'Suzerain_Data/StreamingAssets/aa/StandaloneWindows64', 'StandaloneWindows64'):
        d = os.path.join(arg, sub)
        if os.path.isdir(d) and any(n.endswith('.bundle') for n in os.listdir(d)):
            return d
    sys.exit(f'no asset bundles in {arg}')


# --- tracing (keep in step with runtime/WarIndex.cs) ---
OFF = [(-1, 0), (-1, -1), (0, -1), (1, -1), (1, 0), (1, 1), (0, 1), (-1, 1)]   # W NW N NE E SE S SW (y down)


def largest_piece(fg, n):
    seen = [False] * (n * n)
    best = []
    for start in range(n * n):
        if not fg[start] or seen[start]:
            continue
        seen[start] = True
        stack, piece = [start], []
        while stack:
            p = stack.pop(); piece.append(p)
            x, y = p % n, p // n
            for dx, dy in OFF:
                nx, ny = x + dx, y + dy
                if 0 <= nx < n and 0 <= ny < n:
                    q = ny * n + nx
                    if fg[q] and not seen[q]:
                        seen[q] = True; stack.append(q)
        if len(piece) > len(best):
            best = piece
    keep = [False] * (n * n)
    for p in best:
        keep[p] = True
    return keep


def trace(fg, n):
    """Moore-neighbour boundary of the one piece in fg (row 0 = top); grid points (x, y)."""
    start = next((i for i in range(n * n) if fg[i]), None)
    if start is None:
        return []
    sx, sy = start % n, start // n
    on = lambda x, y: 0 <= x < n and 0 <= y < n and fg[y * n + x]
    pts, cur, back, first = [(sx, sy)], (sx, sy), (sx - 1, sy), None
    for _ in range(4 * n * n):
        k = OFF.index((back[0] - cur[0], back[1] - cur[1]))
        nxt = None
        for i in range(1, 9):
            idx = (k + i) % 8
            nx, ny = cur[0] + OFF[idx][0], cur[1] + OFF[idx][1]
            if on(nx, ny):
                nxt = (nx, ny)
                p = (k + i - 1) % 8
                back = (cur[0] + OFF[p][0], cur[1] + OFF[p][1])
                break
        if nxt is None:
            break
        if cur == (sx, sy):
            if first is None:
                first = nxt
            elif nxt == first:
                break
        cur = nxt
        pts.append(cur)
    if len(pts) > 1 and pts[-1] == pts[0]:
        pts.pop()
    return pts


def simplify(pts, eps):
    """Douglas-Peucker on a closed ring: split at the start and the point farthest from it."""
    if len(pts) < 4:
        return pts
    far = max(range(len(pts)), key=lambda i: (pts[i][0] - pts[0][0]) ** 2 + (pts[i][1] - pts[0][1]) ** 2)

    def dp(a):
        if len(a) < 3:
            return a
        (x1, y1), (x2, y2) = a[0], a[-1]
        dx, dy = x2 - x1, y2 - y1
        L = (dx * dx + dy * dy) ** 0.5
        best, bi = -1.0, 0
        for i in range(1, len(a) - 1):
            px, py = a[i]
            d = abs(dy * px - dx * py + x2 * y1 - y2 * x1) / L if L > 0 else ((px - x1) ** 2 + (py - y1) ** 2) ** 0.5
            if d > best:
                best, bi = d, i
        if best <= eps:
            return [a[0], a[-1]]
        return dp(a[:bi + 1])[:-1] + dp(a[bi:])

    one = dp(pts[:far + 1] + [])
    two = dp(pts[far:] + [pts[0]])
    return one[:-1] + two[:-1]


def mask_shape(alpha_rows, w, h):
    """alpha_rows: callable (gx, gy) -> alpha of the grid cell's centre pixel (row 0 = top). Returns grid points."""
    fg = [alpha_rows(i % GRID, i // GRID) > 127 for i in range(GRID * GRID)]
    return simplify(trace(largest_piece(fg, GRID), GRID), EPS)


def r4(v):
    return round(float(v) + 0.0, 4)


# --- the game's assets ---
def main():
    src, out = sys.argv[1], sys.argv[2]
    stamp = sys.argv[3] if len(sys.argv) > 3 else 'offline'
    d = bundle_dir(src)
    names = sorted(n for n in os.listdir(d) if n.endswith('.bundle'))
    pick = [os.path.join(d, n) for n in names if bundle_has(os.path.join(d, n), WANT)]
    print(f'{len(pick)} of {len(names)} bundles hold war assets', file=sys.stderr)
    env = UnityPy.load(*pick)

    objs = {}
    for o in env.objects:
        objs[(o.assets_file.name.lower(), o.path_id)] = o

    def deref(o, ptr):
        fid, pid = ptr['m_FileID'], ptr['m_PathID']
        if pid == 0:
            return None
        f = o.assets_file
        cab = f.name.lower() if fid == 0 else os.path.basename(f.externals[fid - 1].path).lower()
        return objs.get((cab, pid))

    def script(o):
        try:
            return o.read(check_read=False).m_Script.read().m_ClassName
        except Exception:
            return ''

    by_class = {}
    for o in env.objects:
        if o.type.name == 'MonoBehaviour':
            by_class.setdefault(script(o), []).append(o)

    # unit types
    units = {}
    for o in by_class.get('WarUnitTypeData', []):
        t = o.read_typetree()
        units.setdefault(t['m_Name'], {
            'name': t['m_Name'], 'title': t['unitName'], 'class': enum('unitType', t['unitType']), 'side': enum('alignment', t['unitAlignment']),
            'organization': t['organization'], 'attack': t['attack'], 'defence': t['defence'],
            'landSupport': t['landSupport'], 'navalSupport': t['navalSupport'],
            'trainable': bool(t['isTrainable']), 'canBlockade': bool(t['canBlockade']),
            'capturedVariable': t['isCityCapturedVariableName'], 'totalVariable': t['unitTotalCountVariableName'],
        })

    def unit_name(o, ptr):
        u = deref(o, ptr)
        return u.read_typetree()['m_Name'] if u else ''

    # objectives
    objectives = {}
    for o in by_class.get('WarObjectiveData', []):
        t = o.read_typetree()
        objectives.setdefault(t['m_Name'], {'name': t['m_Name'], 'title': t['objectiveName'], 'description': t['objectiveDescription'],
                                            'tile': t['tileName'], 'onStart': t['onStart'], 'onComplete': t['onComplete']})

    # operations, in the kit's WarOperation shape
    def tile_setup(td):
        flags = [f for f, k in (('deployment', 'isInitialDeploymentTile'), ('border', 'isBorderTile'), ('shore', 'isShoreTile'),
                                ('antiAir', 'isAntiAirTile'), ('coastalArtillery', 'isCoastalArtilleryTile'),
                                ('enemyAirfield', 'isEnemyAirfield'), ('supplyBroken', 'isSupplyLineConnectionBroken')) if td.get(k)]
        return {'tile': td['tileName'], 'type': enum('tileType', td['tileType']), 'ground': enum('groundType', td['groundType']),
                'owner': enum('allegiance', td['startingAllegiance']), 'fort': td['fortLevel'],
                'defence': enum('defence', td['tileDefenceType']), 'flags': flags}

    def unit_groups(o, groups):
        return [{'when': g['condition'], 'units': [{'tile': u['startingTileName'], 'unit': unit_name(o, u['unitType']),
                                                    'side': enum('allegiance', u['allegiance'])} for u in g['tokens']]} for g in groups]

    operations = {}
    for o in by_class.get('WarOperationData', []):
        t = o.read_typetree()
        if t['operationNameInDatabase'] in operations:
            continue
        ev = []
        for g in t['warFlowEvents']:
            ev += [{'on': 'turn', 'when': g['condition'], 'phase': e['phaseNo'], 'turn': e['turnNo'], 'fragment': e['storyFragmentNameInDatabase'],
                    'once': bool(e['isOneTimeEvent'])} for e in g['events']]
        for g in t['tileAllegianceChangeEvents']:
            ev += [{'on': 'capture', 'when': g['condition'], 'tile': e['tileName'], 'to': enum('allegiance', e['onAllegianceChangedTo']),
                    'fragment': e['storyFragmentNameInDatabase'], 'once': bool(e['isOneTimeEvent'])} for e in g['events']]
        for g in t['onStartBattleEvents']:
            ev += [{'on': 'battle', 'when': g['condition'], 'tile': e['tileName'], 'tileSide': enum('allegiance', e['tileAllegiance']),
                    'attacker': enum('allegiance', e['attackersAllegiance']), 'fragment': e['storyFragmentNameInDatabase'],
                    'once': bool(e['isOneTimeEvent'])} for e in g['events']]
        for g in t['tileUnitActionEvents']:
            ev += [{'on': 'unitAction', 'when': g['condition'], 'tile': e['tileName'], 'side': enum('allegiance', e['originTokenAllegiance']),
                    'action': enum('tokenAction', e['tokenActionType']), 'instruction': e['instruction'], 'once': bool(e['isOneTimeEvent'])}
                   for e in g['events']]
        operations[t['operationNameInDatabase']] = {
            'operation': t['operationNameInDatabase'],
            'tiles': list(t['includedTileNames']),
            'supplyLines': [list(s['tileNames']) for s in t['supplyLines']],
            'tileSetups': [{'when': g['condition'], 'tiles': [tile_setup(x) for x in g['tiles']]} for g in t['tileData']],
            'tileOverrides': [{'when': g['condition'], 'tiles': [tile_setup(x) for x in g['tiles']]} for g in t['tileDataOverrides']],
            'enemyUnits': unit_groups(o, t['enemyTokens']), 'enemyUnitOverrides': unit_groups(o, t['enemyTokenOverrides']),
            'playerCities': unit_groups(o, t['playerCityTokens']), 'enemyCities': unit_groups(o, t['enemyCityTokens']),
            'events': ev,
        }

    settings = {}
    for o in by_class.get('WarConfiguration', [])[:1]:
        t = o.read_typetree()
        settings = {
            'turnLimit': t['phaseWarTurnLimit'], 'reinforcementThreshold': t['enemyReinforcementThreshold'],
            'reinforcementCount': t['enemyReinforcementNumber'], 'paratrooperChance': t['enemyParatrooperChance'],
            'airStrikeDamage': t['airStrikeBaseDamage'], 'airSupportValue': t['airSupportBaseValue'],
            'enemyAirStrikeChance': t['startingEnemyAirStrikeChance'], 'enemyAirStrikeChanceIncrease': t['enemyAirStrikeChanceIncrease'],
            'musicIntro': t['warMapIntroTrackName'], 'musicLoop': t['warMapLoopTrackName'],
            'blockades': [{'triggers': list(b['blockadeTriggerTilesNames']), 'blocked': list(b['blockadedTilesNames'])} for b in t['navalBlockades']],
        }

    # the map: tiles under "Tile Map" in the war map prefab, panels "Pales Map_N" for the bounds
    textures = {}
    for o in env.objects:
        if o.type.name == 'Texture2D':
            t = o.read()
            if t.m_Name.startswith('PalesTile_'):
                textures.setdefault(t.m_Name, o)

    def tr(o, ptr):
        x = deref(o, ptr)
        return x.read_typetree() if x else None

    tiles, by_pid, root_name, bounds = [], {}, '', None
    tile_objs = by_class.get('WarTile', [])
    for o in tile_objs:
        t = o.read_typetree()
        go = deref(o, t['m_GameObject'])
        by_pid[(o.assets_file.name.lower(), o.path_id)] = go.read_typetree()['m_Name'].removeprefix('Tile_')
    for o in tile_objs:
        t = o.read_typetree()
        go = deref(o, t['m_GameObject']).read_typetree()
        name = go['m_Name'].removeprefix('Tile_')
        tf = vt = None
        for c in go['m_Component']:
            co = deref(o, c['component'])
            if co is None:
                continue
            if co.type.name == 'Transform':
                tf = co.read_typetree()
            elif co.type.name == 'MonoBehaviour' and script(co) == 'VeinsTextures':
                vt = co.read_typetree()
        # up to the map root: position and scale (the map has no rotation)
        px, py, sx, sy = tf['m_LocalPosition']['x'], tf['m_LocalPosition']['y'], tf['m_LocalScale']['x'], tf['m_LocalScale']['y']
        f = tr(o, tf['m_Father'])
        while f is not None:
            fx, fy, fsx, fsy = f['m_LocalPosition']['x'], f['m_LocalPosition']['y'], f['m_LocalScale']['x'], f['m_LocalScale']['y']
            px, py, sx, sy = fx + fsx * px, fy + fsy * py, sx * fsx, sy * fsy
            root_name = tr(o, f['m_GameObject'])['m_Name'] if f['m_GameObject']['m_PathID'] else root_name
            if not f['m_Father']['m_PathID']:
                # panels for the map bounds: the root's children named "Pales Map_N"
                if bounds is None:
                    xs = []
                    for ch in f['m_Children']:
                        ct = tr(o, ch)
                        cn = tr(o, ct['m_GameObject'])['m_Name'] if ct else ''
                        if cn.startswith('Pales Map_'):
                            cx, cy, csx, csy = ct['m_LocalPosition']['x'], ct['m_LocalPosition']['y'], ct['m_LocalScale']['x'], ct['m_LocalScale']['y']
                            xs.append((cx - csx / 2, cy - csy / 2, cx + csx / 2, cy + csy / 2))
                    if xs:
                        bounds = [min(b[0] for b in xs), min(b[1] for b in xs), max(b[2] for b in xs), max(b[3] for b in xs)]
                break
            f = tr(o, f['m_Father'])
        key = next((s['key'] for s in (vt or {}).get('slots', []) if s['property'] == '_Tile_Texture'), '')
        shape = []
        tex = textures.get(key.split('/')[-1])
        if tex is not None:
            img = tex.read().image.convert('RGBA')
            w, h = img.size
            a = img.getchannel('A').load()
            s = w // GRID
            grid = mask_shape(lambda gx, gy: a[gx * s + s // 2, gy * s + s // 2], w, h)
            for gx, gy in grid:
                u = (gx * s + s // 2 + 0.5) / w
                v = 1 - (gy * s + s // 2 + 0.5) / h
                shape.append([r4(px + (u - 0.5) * sx), r4(py + (v - 0.5) * sy)])
        d = t['currentWarTileData']
        tiles.append({
            'name': name, 'type': enum('tileType', d['tileType']), 'ground': enum('groundType', d['groundType']),
            'shore': bool(d['isShoreTile']), 'defence': enum('defence', d['tileDefenceType']),
            'neighbours': sorted({by_pid.get(((o.assets_file.name.lower() if a['m_FileID'] == 0 else os.path.basename(o.assets_file.externals[a['m_FileID'] - 1].path).lower()), a['m_PathID']), '')
                                  for a in t['adjacentWarTiles']} - {''}, key=tile_key),
            'centre': [r4(px), r4(py)], 'size': [r4(sx), r4(sy)], 'shape': shape,
        })
    tiles.sort(key=lambda x: tile_key(x['name']))
    if bounds is None and tiles:
        bounds = [min(t['centre'][0] - t['size'][0] / 2 for t in tiles), min(t['centre'][1] - t['size'][1] / 2 for t in tiles),
                  max(t['centre'][0] + t['size'][0] / 2 for t in tiles), max(t['centre'][1] + t['size'][1] / 2 for t in tiles)]
    doc = {
        'format': FORMAT, 'stamp': stamp, 'source': 'offline',
        'map': {'name': root_name or 'Map_Rizia_PalesWar', 'pack': 'StoryPack_Rizia', 'bounds': [r4(b) for b in bounds or [0, 0, 0, 0]], 'tiles': tiles},
        'unitTypes': sorted(units.values(), key=lambda u: u['name']),
        'objectives': sorted(objectives.values(), key=lambda u: u['name']),
        'operations': [operations[k] for k in sorted(operations)],
        'settings': settings,
    }
    tmp = out + '.tmp'
    with open(tmp, 'w', encoding='utf-8') as f:
        json.dump(doc, f, ensure_ascii=False, separators=(',', ':'))
    os.replace(tmp, out)
    print(f'{out}: {len(tiles)} tiles ({sum(1 for t in tiles if t["shape"])} with shapes), {len(units)} unit types, '
          f'{len(objectives)} objectives, {len(operations)} operations, {os.path.getsize(out) // 1024} KB', file=sys.stderr)


def tile_key(n):
    """Land tiles 1..100 first, then sea tiles S1..; numbers in order."""
    sea = n.startswith('S')
    num = n[1:] if sea else n
    return (sea, int(num) if num.isdigit() else 10 ** 6, n)


if __name__ == '__main__':
    main()
