#!/usr/bin/env python3
"""The Zille map as a kit war map: one picture and the tiles' outlines.

  map.py <zille-war repo> <out dir>

Reads assets/UserData/ZilleWar/map (map_01..06.png, a 3 by 2 grid of 4096 px panels; tiles/<name>.png, one 384 px
mask per tile whose alpha is the tile; zille_tiles.json) and tools/mapgen/layout.json (the part of the sheet that holds
the map). Writes <out>/zille-map.png (the map part, scaled to 4096 px wide) and <out>/zille-map.json: the tiles with
their outlines in fractions of that picture (y down), as kit/WarMap.json and the editor's war map want them.
Outlines are traced the way tools/war-index.py traces the game's tiles (same functions, copied below).
"""
import json
import os
import sys

from PIL import Image

GRID = 128           # tracing grid per mask side
EPS = 0.75           # simplification tolerance, in grid cells
MAX_W = 4096         # the kit's picture limit

# --- tracing (the same as tools/war-index.py) ---
OFF = [(-1, 0), (-1, -1), (0, -1), (1, -1), (1, 0), (1, 1), (0, 1), (-1, 1)]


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

    one = dp(pts[:far + 1])
    two = dp(pts[far:] + [pts[0]])
    return one[:-1] + two[:-1]


def main():
    repo, out = sys.argv[1], sys.argv[2]
    mdir = os.path.join(repo, 'assets/UserData/ZilleWar/map')
    layout = json.load(open(os.path.join(repo, 'tools/mapgen/layout.json')))
    spec = json.load(open(os.path.join(mdir, 'zille_tiles.json')))
    W, H = spec['map_size_px']
    x0, y0, x1, y1 = layout['content_box']
    cw, ch = x1 - x0, y1 - y0
    os.makedirs(out, exist_ok=True)

    # the picture: the content box of the 3 x 2 sheet, panel by panel (map_01 top left)
    P = 4096
    scale = min(1.0, MAX_W / cw)
    ow, oh = round(cw * scale), round(ch * scale)
    pic = Image.new('RGB', (ow, oh))
    for i in range(6):
        px, py = (i % 3) * P, (i // 3) * P
        bx0, by0, bx1, by1 = max(px, x0), max(py, y0), min(px + P, x1), min(py + P, y1)
        if bx0 >= bx1 or by0 >= by1:
            continue
        panel = Image.open(os.path.join(mdir, f'map_{i + 1:02d}.png')).convert('RGB')
        part = panel.crop((bx0 - px, by0 - py, bx1 - px, by1 - py))
        # place with the scaled box edges, so neighbouring parts meet without seams
        dx0, dy0 = round((bx0 - x0) * scale), round((by0 - y0) * scale)
        dx1, dy1 = round((bx1 - x0) * scale), round((by1 - y0) * scale)
        pic.paste(part.resize((dx1 - dx0, dy1 - dy0), Image.LANCZOS), (dx0, dy0))
        panel.close()
    pic.save(os.path.join(out, 'zille-map.png'), optimize=True)

    # the tiles: each mask is a square of side quad_size_uv centred at quad_center_uv (sheet fractions, v down)
    tiles = []
    for t in spec['tiles']:
        mask = Image.open(os.path.join(mdir, 'tiles', f"{t['name']}.png")).getchannel('A').resize((GRID, GRID), Image.BILINEAR)
        a = mask.load()
        fg = [a[i % GRID, i // GRID] > 127 for i in range(GRID * GRID)]
        ring = simplify(trace(largest_piece(fg, GRID), GRID), EPS)
        cu, cv = t['quad_center_uv']
        su, sv = t['quad_size_uv']
        shape = []
        for gx, gy in ring:
            sx = (cu - su / 2 + (gx + 0.5) / GRID * su) * W
            sy = (cv - sv / 2 + (gy + 0.5) / GRID * sv) * H
            # a tile at the edge of the content box traces up to half a pixel past it: keep the outline on the picture
            shape.append([round(min(1.0, max(0.0, (sx - x0) / cw)), 5), round(min(1.0, max(0.0, (sy - y0) / ch)), 5)])
        cx, cy = t['centroid_uv']
        tiles.append({
            'name': t['name'], 'type': t['type'], 'ground': 'Mountain' if t.get('mountain') else 'Default',
            'shore': bool(t.get('shore')), 'fort': 1 if t.get('fort') else 0, 'defence': t.get('defence') or 'None',
            'shape': shape, 'centre': [round((cx * W - x0) / cw, 5), round((cy * H - y0) / ch, 5)],
            'neighbours': list(t.get('neighbors') or []),
            # kept for the importer, not part of the kit's tile
            'region': t.get('region'), 'border': bool(t.get('border')), 'town': t.get('town'),
        })
    towns = [{**tw, 'pos': [round((tw['uv'][0] * W - x0) / cw, 5), round((tw['uv'][1] * H - y0) / ch, 5)]} for tw in spec['towns']]
    json.dump({'picture': {'file': 'zille-map.png', 'w': ow, 'h': oh}, 'tiles': tiles, 'towns': towns}, open(os.path.join(out, 'zille-map.json'), 'w'), indent=1)
    print(f'{ow}x{oh} picture, {len(tiles)} tiles', file=sys.stderr)


if __name__ == '__main__':
    main()
