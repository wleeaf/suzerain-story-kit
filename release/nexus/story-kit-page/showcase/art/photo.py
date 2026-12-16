#!/usr/bin/env python3
"""Makes new_bell.png, the news article's picture, from a public-domain photograph.

Photo: "Casting the Suffrage 'Liberty Bell' at Troy", Bain News Service, 1910s, glass negative.
Library of Congress, Prints and Photographs Division, George Grantham Bain Collection;
https://lccn.loc.gov/2014698748 ("No known restrictions on publication"); public domain.
Wikimedia Commons copy used here:
https://commons.wikimedia.org/wiki/File:Casting_the_Suffrage_%22Liberty_Bell%22_at_Troy_LCCN2014698748.jpg

Changes: cropped to 16:9 around the casting pit (the banners and the negative's caption are outside the crop),
the foundry's name painted out of its sign, contrast levelled, toned to newsprint, scaled to 960x540 PNG.

Usage: python3 photo.py   (downloads the 1920 px copy from Wikimedia Commons, writes new_bell.png next to it)
"""
import io, os, random, urllib.request
from PIL import Image, ImageFilter, ImageOps

URL = ('https://thumb.wikimedia.org/wikipedia/commons/thumb/3/3a/Casting_the_Suffrage_%22Liberty_Bell%22_at_Troy_LCCN2014698748.jpg/'
       '1920px-Casting_the_Suffrage_%22Liberty_Bell%22_at_Troy_LCCN2014698748.jpg')
here = os.path.dirname(os.path.abspath(__file__))
req = urllib.request.Request(URL, headers={'User-Agent': 'storykit-showcase/1.0'})
im = Image.open(io.BytesIO(urllib.request.urlopen(req).read())).convert('L')
assert im.size == (1920, 1397), im.size
px = im.load()
x0, y0, x1, y1 = 1098, 529, 1394, 573          # the lettering on the foundry's sign
random.seed(1)
for y in range(y0, y1):
    for x in range(x0, x1): px[x, y] = max(0, min(255, 35 + random.randint(-6, 6)))
im.paste(im.crop((x0 - 2, y0 - 2, x1 + 2, y1 + 2)).filter(ImageFilter.GaussianBlur(0.8)), (x0 - 2, y0 - 2))
W = 1140; H = round(W * 9 / 16); x = 705; y = 490
c = ImageOps.autocontrast(im.crop((x, y, x + W, y + H)).resize((960, 540), Image.LANCZOS), cutoff=0.5)
ImageOps.colorize(c, black=(38, 32, 26), white=(236, 226, 204)).save(os.path.join(here, 'new_bell.png'), optimize=True)
print('new_bell.png 960x540')
