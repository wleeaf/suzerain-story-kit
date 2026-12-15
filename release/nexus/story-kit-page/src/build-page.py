#!/usr/bin/env python3
"""Builds the page package from its sources: ../preview.html (a local mock-up of the Nexus page), ../fields.txt (every
field to fill in on Nexus, ready to copy) and ../images/contact-sheet.png (all images on one sheet).
Sources: fields.json, gallery.json, sections.json, ../description.bbcode and the rendered images (render.mjs first)."""
import json, os, textwrap
from PIL import Image, ImageDraw, ImageFont

HERE = os.path.dirname(os.path.abspath(__file__))
PAGE = os.path.dirname(HERE)
IMAGES = os.path.join(PAGE, 'images')

fields = json.load(open(os.path.join(HERE, 'fields.json')))
gallery = json.load(open(os.path.join(HERE, 'gallery.json')))
sections = json.load(open(os.path.join(HERE, 'sections.json')))
bbcode = open(os.path.join(PAGE, 'description.bbcode')).read()

# what the {IMG:…} placeholders point at in the preview (on Nexus: the URLs of the images once uploaded)
imgmap = {s['id']: f"images/sections/{s['id']}.png" for s in sections}
imgmap.update({f"gallery-{g['id']}": f"images/gallery/{g['id']}.jpg" for g in gallery})
missing = sorted(set(k for k in __import__('re').findall(r'\{IMG:([a-z0-9-]+)\}', bbcode)) - set(imgmap))
if missing: raise SystemExit(f'description.bbcode names images that do not exist: {missing}')

# ---- preview.html
f = fields
html = open(os.path.join(HERE, 'preview.template.html')).read()
items = [{'src': 'images/main-image-1920x1080.jpg', 'title': 'Main image', 'caption': 'Suzerain Story Kit'}] + \
        [{'src': f"images/gallery/{g['id']}.jpg", 'title': g['title'], 'caption': g['sub']} for g in gallery]
for k, v in {
    '__NAME__': f['name'], '__AUTHOR__': f['author'], '__VERSION__': f['version'], '__CATEGORY__': f['category'],
    '__SIZE__': f['file']['size'], '__FILE__': f['file']['file_name'], '__DATE__': 'on upload',
    '__SUMMARY__': f['summary'], '__NIMG__': str(len(items)),
    '__TAGS__': ''.join(f'<span>{t}</span>' for t in f['tags']),
    '__GALLERY__': json.dumps(items), '__BBCODE__': json.dumps(bbcode), '__IMGMAP__': json.dumps(imgmap),
}.items():
    html = html.replace(k, v)
open(os.path.join(PAGE, 'preview.html'), 'w').write(html)

# ---- fields.txt
def wrap(s, ind='                   '):
    return textwrap.fill(s, 100, initial_indent='', subsequent_indent=ind)
L = []
L += ['NEXUS MODS PAGE: SUZERAIN STORY KIT', '===================================',
      'Every field of the page, ready to copy. Not uploaded. Built from src/fields.json, src/gallery.json and',
      'description.bbcode by src/build-page.py; edit those, then run it again.', '']
L += [f"Name:              {f['name']}", f"Author:            {f['author']}  (TODO: the Nexus account that uploads it)",
      f"Version:           {f['version']}", f"Category:          {f['category']}", '                   ' + wrap(f['category_note']),
      f"Language:          {f['language']}", f"Install method:    {f['install_method']}", f"Adult content:     {f['adult_content']}",
      '', 'Summary (' + str(len(f['summary'])) + ' of 350 characters):', '  ' + wrap(f['summary'], '  '), '',
      'Tags:              ' + ', '.join(f['tags']), '                   ' + wrap(f['tags_note']), '',
      'AI content:        ' + wrap(f['ai_content']), '']
fl = f['file']
L += ['FILE', '----', f"Upload:            {fl['file_name']} (dist/, {fl['bytes']} bytes)", f"File name:         {fl['name']}",
      f"Category:          {fl['category']}", f"Version:           {fl['version']}",
      f"Description ({len(fl['description'])} chars): " + wrap(fl['description']), f"SHA-256:           {fl['sha256']}", '']
ofl = f.get('optional_file')
if ofl:
    L += ['OPTIONAL FILE', '-------------', f"Upload:            {ofl['file_name']} ({ofl['path']}, {ofl['bytes']} bytes)",
          f"File name:         {ofl['name']}", f"Category:          {ofl['category']}", f"Version:           {ofl['version']}",
          f"Description ({len(ofl['description'])} chars): " + wrap(ofl['description']), 'Note:              ' + wrap(ofl['note']), '']
L += ['CHANGELOG', '---------']
for v, lines in f['changelog'].items():
    L += [f'{v}:'] + ['  - ' + wrap(x, '    ') for x in lines]
L += ['', 'REQUIREMENTS', '------------']
for k, v in f['requirements'].items(): L.append(f'{k + ":":19}' + wrap(v))
L += ['', 'PERMISSIONS AND CREDITS', '-----------------------']
for k, v in f['permissions'].items(): L.append(f'{k + ":":25}' + wrap(v, ' ' * 25))
L += ['', 'SOURCE / MIRRORS', '----------------'] + [f'  {u}' for u in f['source']] + [f"  Website: {f['website']}", '']
L += ['VIRUSTOTAL (looked up by hash on 2026-12-16; analysis date 2026-12-15 UTC)', '----------']
for n, h, r in f['virustotal']: L += [f'  {n}: {r}', f'    https://www.virustotal.com/gui/file/{h}']
L += ['', 'IMAGES, IN UPLOAD ORDER (images/)', '---------------------------------',
      '  Header image:  header-2600x744.jpg (header-1300x372.jpg if Nexus asks for the smaller size)',
      '  Main image:    main-image-1920x1080.jpg, set as the primary image (thumbnail). Caption: "Suzerain Story Kit"']
for i, g in enumerate(gallery, 1):
    L += [f"  {i:2}. gallery/{g['id']}.jpg", f"      Title:   {g['title']}", f"      Caption: {g['sub']}"]
L += ['', '  Description images (upload them to the mod\'s gallery too, or to Nexus\'s image share, then replace',
      '  each {IMG:name} in description.bbcode with the image\'s URL):']
for k, v in imgmap.items(): L.append(f'    {{IMG:{k}}}  ->  {v}')
L += ['', 'OTHER PLACEHOLDERS IN THE DESCRIPTION', '-------------------------------------',
      '  {URL:zille-war-nexus}  the Zille War\'s Nexus page (the existing 1.5.0 page, where 2.0.0 goes)',
      '  {URL:sha256-list}      where Suzerain-Story-Kit-0.1.0.sha256 is published (a GitHub release of the kit,',
      '                         or attach it as a second file); or drop that sentence',
      '  {ZIP-SHA256}, {ZIP-VT}  the rebuilt kit zip\'s SHA-256 and VirusTotal result (also in fields.json: file.sha256,',
      '                         file.size, file.bytes, virustotal[0]); version.dll and ModKit.Runtime.dll keep theirs', '']
open(os.path.join(PAGE, 'fields.txt'), 'w').write('\n'.join(L))

# ---- contact sheet
cells = [('Header 2600x744', 'header-2600x744.jpg', 2), ('Main image 1920x1080', 'main-image-1920x1080.jpg', 1)] + \
        [(f"{i:02}  {g['title']}", f"gallery/{g['id']}.jpg", 1) for i, g in enumerate(gallery, 1)]
W = 600; pad = 24; cols = 3
def face(size, bold=False):
    # the website's own typeface, from src/fonts (a variable font: the weight is set by name)
    try:
        import io
        from fontTools.ttLib import TTFont
        t = TTFont(os.path.join(HERE, 'fonts', 'libre-franklin-latin-wght-normal.woff2')); t.flavor = None
        buf = io.BytesIO(); t.save(buf); buf.seek(0)
        f = ImageFont.truetype(buf, size)
        f.set_variation_by_axes([700 if bold else 450]); return f
    except Exception:
        return ImageFont.load_default(size)
font, big = face(19), face(32, True)
rows = []  # (label, image, span)
for label, path, span in cells:
    im = Image.open(os.path.join(IMAGES, path)).convert('RGB')
    w = W * span + pad * (span - 1)
    rows.append((label, im.resize((w, round(im.height * w / im.width)), Image.LANCZOS), span))
# lay out: header spans 2, then fill
x = y = 0; placed = []; rowh = 0; col = 0
for label, im, span in rows:
    if col + span > cols: col = 0; y += rowh + 50; rowh = 0
    placed.append((label, im, pad + col * (W + pad), y)); rowh = max(rowh, im.height); col += span
sec_y = y + rowh + 50
sec = [Image.open(os.path.join(IMAGES, 'sections', s['id'] + '.png')).convert('RGBA') for s in sections]
sw = (W * cols + pad * (cols - 1) - pad) // 2
sec = [s.resize((sw, round(s.height * sw / s.width)), Image.LANCZOS) for s in sec]
H = 90 + sec_y + 40 + ((len(sec) + 1) // 2) * (sec[0].height + 16) + 30
sheet = Image.new('RGB', (W * cols + pad * (cols + 1), H), '#101113')
d = ImageDraw.Draw(sheet)
d.text((pad, 24), 'Suzerain Story Kit: Nexus page images', fill='#ffffff', font=big)
for label, im, px, py in placed:
    sheet.paste(im, (px, 90 + py + 26)); d.text((px, 90 + py), label, fill='#d7d9dc', font=font)
d.text((pad, 90 + sec_y), 'Description section headers (images/sections, 1800x220 PNG)', fill='#d7d9dc', font=font)
for i, s in enumerate(sec):
    px = pad + (i % 2) * (sw + pad); py = 90 + sec_y + 30 + (i // 2) * (s.height + 16)
    sheet.paste(s, (px, py), s)
sheet.save(os.path.join(IMAGES, 'contact-sheet.png'), optimize=True)
print('preview.html, fields.txt, images/contact-sheet.png', sheet.size)
