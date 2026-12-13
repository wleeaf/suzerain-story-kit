"""Draws the sample mods' pictures (our own art, made from simple shapes and a free font), so the samples never need
the game's. Run: python3 make-art.py  (needs Pillow). Writes the PNGs next to this file."""
import math
import os
import random

from PIL import Image, ImageDraw, ImageFilter, ImageFont

HERE = os.path.dirname(os.path.abspath(__file__))
INK = (34, 24, 20, 255)
PAPER = (236, 226, 204, 255)


def font(size, bold=True):
    for p in ['/usr/share/fonts/liberation-serif-fonts/LiberationSerif-Bold.ttf', '/usr/share/fonts/liberation-serif/LiberationSerif-Bold.ttf',
              '/usr/share/fonts/dejavu-serif-fonts/DejaVuSerif-Bold.ttf', '/usr/share/fonts/truetype/dejavu/DejaVuSerif-Bold.ttf']:
        if os.path.exists(p):
            return ImageFont.truetype(p, size)
    return ImageFont.load_default(size)


def save(img, name):
    img.save(os.path.join(HERE, name + '.png'), optimize=True)


def centred(d, box, text, f, fill):
    l, t, r, b = d.textbbox((0, 0), text, font=f)
    x0, y0, x1, y1 = box
    d.text(((x0 + x1 - (r - l)) / 2 - l, (y0 + y1 - (b - t)) / 2 - t), text, font=f, fill=fill)


def bridge(d, x0, y0, w, h, fill, hole=(0, 0, 0, 0)):
    """A three-arch stone bridge."""
    deck = y0 + h * 0.35
    d.rectangle([x0, deck - h * 0.08, x0 + w, deck], fill=fill)
    for i in range(3):
        ax = x0 + w * (0.05 + 0.31 * i)
        aw = w * 0.28
        d.rectangle([ax - w * 0.02, deck, ax + aw + w * 0.02, y0 + h], fill=fill)
        d.pieslice([ax, deck + h * 0.12, ax + aw, deck + h * 0.12 + aw * 0.9], 180, 360, fill=hole)
        d.rectangle([ax, deck + h * 0.12 + aw * 0.45, ax + aw, y0 + h], fill=hole)


# --- a newspaper: The Havas Courier (logo 1600x285, buttons 220x74) ---
logo = Image.new('RGBA', (1600, 285), (0, 0, 0, 0))
d = ImageDraw.Draw(logo)
centred(d, (0, 10, 1600, 200), 'The Havas Courier', font(150), INK)
d.rectangle([60, 212, 1540, 218], fill=INK)
d.rectangle([60, 226, 1540, 229], fill=INK)
centred(d, (0, 236, 1600, 282), 'EVERY BRIDGE, EVERY RIVER, EVERY WEEK', font(30), INK)
for cx in (95, 1505):
    d.ellipse([cx - 52, 40, cx + 52, 144], outline=INK, width=8)
    bridge(d, cx - 36, 70, 72, 48, INK)
save(logo, 'havas_courier_logo')
for sel in (False, True):
    b = Image.new('RGBA', (220, 74), (0, 0, 0, 0))
    d = ImageDraw.Draw(b)
    d.rounded_rectangle([2, 2, 217, 71], radius=14, fill=(46, 58, 72, 255) if sel else PAPER, outline=INK, width=3)
    centred(d, (0, 0, 220, 74), 'Havas Courier', font(30), (240, 232, 214, 255) if sel else INK)
    save(b, 'havas_courier_button' + ('_selected' if sel else ''))

# --- a map place picture: the old bridge at Havas (1024x1024) ---
random.seed(7)
pic = Image.new('RGBA', (1024, 1024), (0, 0, 0, 255))
d = ImageDraw.Draw(pic)
for y in range(1024):   # evening sky to river
    t = y / 1023
    sky = (int(238 - 90 * t), int(196 - 80 * t), int(140 - 20 * t), 255) if y < 600 else (int(60 + 30 * math.sin(y / 9)), int(92 + 10 * math.sin(y / 7)), 118, 255)
    d.line([(0, y), (1024, y)], fill=sky)
d.ellipse([700, 120, 860, 280], fill=(255, 236, 190, 255))
for i in range(5):   # hills
    base = 560 + i * 12
    pts = [(0, 1024)] + [(x, base - 60 * math.sin(x / (140 + 30 * i) + i) - 40 * i) for x in range(0, 1025, 32)] + [(1024, 1024)]
    d.polygon(pts, fill=(70 - 10 * i, 84 - 8 * i, 70 - 6 * i, 255))
d.rectangle([0, 600, 1024, 1024], fill=(54, 82, 104, 255))
for i in range(160):   # ripples
    x, y = random.randint(0, 1000), random.randint(610, 1010)
    d.line([(x, y), (x + random.randint(10, 40), y)], fill=(120, 150, 170, 255), width=2)
bridge(d, 90, 430, 844, 300, (88, 72, 60, 255), (36, 56, 72, 255))
d.rectangle([90, 520, 934, 536], fill=(64, 52, 44, 255))
pic = pic.filter(ImageFilter.SMOOTH)
save(pic.convert('RGB'), 'havas_bridge')

# --- a unit: the Royal Guard (picture 512x512, deployment icon 128x128) ---
for name, size in (('royal_guard', 512), ('royal_guard_icon', 128)):
    u = Image.new('RGBA', (size, size), (0, 0, 0, 0))
    d = ImageDraw.Draw(u)
    s = size / 512
    d.ellipse([16 * s, 16 * s, 496 * s, 496 * s], fill=(40, 52, 88, 255), outline=(214, 182, 96, 255), width=max(2, int(14 * s)))
    shield = [(256, 96), (392, 140), (380, 300), (256, 420), (132, 300), (120, 140)]
    d.polygon([(x * s, y * s) for x, y in shield], fill=(214, 182, 96, 255))
    d.polygon([(x * s, y * s) for x, y in [(256, 128), (360, 162), (350, 292), (256, 384), (162, 292), (152, 162)]], fill=(120, 26, 30, 255))
    for k in range(3):   # crown
        x = (206 + 50 * k) * s
        d.polygon([(x - 18 * s, 250 * s), (x, 196 * s), (x + 18 * s, 250 * s)], fill=(214, 182, 96, 255))
    d.rectangle([186 * s, 250 * s, 326 * s, 280 * s], fill=(214, 182, 96, 255))
    save(u, name)
print('drawn into', HERE)


# --- a war map: the Iron Gate valley (1536x1024), with its tile outlines in valley_map.json ---
# A 4 by 3 grid of tiles whose inner corners are moved a little, so the tiles look drawn by hand and neighbouring tiles
# share their corners exactly. The sea fills the west column's lower two tiles, hills rise in the north-east, and a
# river runs down the middle.
import json
W, H = 1536, 1024
COLS, ROWS = 4, 3
rnd = random.Random(7)
grid = [[(i / COLS + (rnd.uniform(-0.035, 0.035) if 0 < i < COLS else 0), j / ROWS + (rnd.uniform(-0.05, 0.05) if 0 < j < ROWS else 0))
         for i in range(COLS + 1)] for j in range(ROWS + 1)]
grid = [[(round(x, 4), round(y, 4)) for x, y in row] for row in grid]
names = {}
tiles = []
for j in range(ROWS):
    for i in range(COLS):
        n = f'V{j * COLS + i + 1}'
        shape = [grid[j][i], grid[j][i + 1], grid[j + 1][i + 1], grid[j + 1][i]]
        kind = 'Sea' if i == 0 and j > 0 else 'Land'
        ground = 'Mountain' if j == 0 and i >= 2 else 'Default'
        tiles.append({'name': n, 'type': kind, 'ground': ground, 'shape': [list(p) for p in shape]})
with open(os.path.join(HERE, 'valley_map.json'), 'w') as f:
    json.dump({'picture': 'valley_map', 'tiles': tiles}, f, indent=1)

land, sea, hill, river = (178, 168, 120), (92, 128, 150), (128, 110, 86), (104, 140, 160)
m = Image.new('RGB', (W, H), land)
d = ImageDraw.Draw(m)
# Fields: soft patches of colour.
for _ in range(260):
    x, y, r = rnd.uniform(0, W), rnd.uniform(0, H), rnd.uniform(20, 70)
    g = rnd.randint(-14, 14)
    d.ellipse([x - r, y - r * 0.6, x + r, y + r * 0.6], fill=(land[0] + g, land[1] + g, land[2] + g // 2))
for t in tiles:
    px = [(x * W, y * H) for x, y in t['shape']]
    if t['type'] == 'Sea':
        d.polygon(px, fill=sea)
    elif t['ground'] == 'Mountain':
        d.polygon(px, fill=(160, 146, 112))
        cx, cy = sum(p[0] for p in px) / 4, sum(p[1] for p in px) / 4
        for k in range(7):
            mx, my = cx + rnd.uniform(-110, 110), cy + rnd.uniform(-80, 90)
            s = rnd.uniform(45, 75)
            d.polygon([(mx - s, my + s * 0.6), (mx, my - s * 0.8), (mx + s, my + s * 0.6)], fill=hill, outline=INK[:3])
            d.polygon([(mx - s * 0.22, my - s * 0.45), (mx, my - s * 0.8), (mx + s * 0.22, my - s * 0.45)], fill=(236, 232, 222))
m = m.filter(ImageFilter.GaussianBlur(1.2))
d = ImageDraw.Draw(m)
# The river, from the hills to the sea.
pts = [(0.56 * W, 0.0), (0.53 * W, 0.2 * H), (0.58 * W, 0.42 * H), (0.47 * W, 0.62 * H), (0.36 * W, 0.78 * H), (0.22 * W, 0.86 * H)]
d.line(pts, fill=river, width=18, joint='curve')
# Roads and towns.
road = (110, 84, 60)
d.line([(0.3 * W, 0.2 * H), (0.62 * W, 0.18 * H), (0.88 * W, 0.5 * H), (0.62 * W, 0.84 * H)], fill=road, width=6, joint='curve')
for x, y, label in [(0.33 * W, 0.18 * H, 'Kessel'), (0.87 * W, 0.52 * H, 'Ostgard'), (0.62 * W, 0.86 * H, 'Brunn')]:
    d.rectangle([x - 16, y - 16, x + 16, y + 16], fill=(150, 70, 52), outline=INK[:3], width=3)
    d.text((x + 24, y - 18), label, font=font(30), fill=INK[:3])
d.rectangle([0, 0, W - 1, H - 1], outline=INK[:3], width=6)
save(m, 'valley_map')

# --- an epilogue slide: the bridge at dusk, years later (1600x900, the screen's shape) ---
random.seed(11)
W2, H2 = 1600, 900
s = Image.new('RGB', (W2, H2))
d = ImageDraw.Draw(s)
for y in range(H2):
    t = y / (H2 - 1)
    col = (int(70 + 120 * (1 - t)), int(52 + 70 * (1 - t)), int(80 + 40 * (1 - t))) if y < 520 else (40, 58, 76)
    d.line([(0, y), (W2, y)], fill=col)
d.ellipse([1180, 250, 1300, 370], fill=(250, 200, 150))
for i in range(4):
    base = 500 + i * 10
    pts = [(0, H2)] + [(x, base - 50 * math.sin(x / (180 + 40 * i) + i) - 30 * i) for x in range(0, W2 + 1, 40)] + [(W2, H2)]
    d.polygon(pts, fill=(50 - 8 * i, 58 - 8 * i, 60 - 6 * i))
d.rectangle([0, 520, W2, H2], fill=(40, 58, 76))
for i in range(220):
    x, y = random.randint(0, W2 - 40), random.randint(530, H2 - 10)
    d.line([(x, y), (x + random.randint(10, 50), y)], fill=(110, 120, 140), width=2)
bridge(d, 260, 330, 1080, 330, (52, 44, 40), (40, 58, 76))
for i in range(9):   # lamps on the deck
    x = 300 + i * 125
    d.ellipse([x - 7, 380, x + 7, 394], fill=(255, 220, 140))
save(s.filter(ImageFilter.SMOOTH), 'havas_dusk')

# --- a codex picture: the seal of the Havas treaty (512x512) ---
c = Image.new('RGBA', (512, 512), PAPER)
d = ImageDraw.Draw(c)
d.ellipse([56, 56, 456, 456], fill=(150, 40, 36, 255), outline=INK, width=8)
d.ellipse([110, 110, 402, 402], outline=(236, 200, 180, 255), width=6)
bridge(d, 150, 190, 212, 120, (236, 200, 180, 255), (150, 40, 36, 255))
centred(d, (0, 300, 512, 380), 'HAVAS', font(52), (236, 200, 180, 255))
save(c.convert('RGB'), 'treaty_seal')
