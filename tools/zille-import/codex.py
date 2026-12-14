#!/usr/bin/env python3
"""Pictures for the Zille War's own codex entries: square pieces of the mod's war map (zille-map.png, which map.py
composes from the 3.1 mod's own map sheet), toned like the codex's paper. No game picture is used.

  codex.py <map dir>

Writes <map dir>/codex_<name>.png, 512 px square, for each entry below.
"""
import os
import sys

from PIL import Image, ImageOps

SIZE = 512
# name: (centre x, centre y, side), in fractions of the map's width (x, side) and height (y)
PIECES = {
    'zillewar': (0.300, 0.470, 0.380),   # the Zille region: Isor, Nanta, Auremina, Zille city
    'kreleck': (0.140, 0.260, 0.230),    # the strait between Wehlen and Isor
    'bff': (0.090, 0.150, 0.180),        # Wehlen's coast across the strait (the Front's country)
    'auremina': (0.308, 0.557, 0.150),
    'isor': (0.200, 0.330, 0.150),
}
DARK, LIGHT = (62, 52, 40), (236, 226, 204)   # ink and paper


def piece(pic, cx, cy, side):
    w, h = pic.size
    s = int(side * w)
    x0 = min(max(0, int(cx * w - s / 2)), w - s)
    y0 = min(max(0, int(cy * h - s / 2)), h - s)
    sq = pic.crop((x0, y0, x0 + s, y0 + s)).resize((SIZE, SIZE), Image.LANCZOS)
    return ImageOps.colorize(ImageOps.grayscale(sq), DARK, LIGHT)


def main():
    d = sys.argv[1]
    pic = Image.open(os.path.join(d, 'zille-map.png')).convert('RGB')
    for name, (cx, cy, side) in PIECES.items():
        piece(pic, cx, cy, side).save(os.path.join(d, f'codex_{name}.png'), optimize=True)


if __name__ == '__main__':
    main()
