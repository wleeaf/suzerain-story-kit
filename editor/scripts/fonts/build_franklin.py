#!/usr/bin/env python3
"""
Builds the editor's Libre Franklin files (src/fonts/*.woff2) from the upstream variable fonts.

Libre Franklin has no tabular figures: its digits are proportional (a "1" is 438 units wide at the thinnest, a "0" 675)
and it has no `tnum` feature, upstream either (google/fonts, googlefonts/libre-franklin, impallari/Libre-Franklin all
3.000). So numbers that should line up (the status bar, counts, line numbers) wouldn't, whatever the CSS says. This adds
them: ten glyphs zero.tf ... nine.tf, each the digit itself placed in the middle of one shared width (the widest digit's,
at every weight), with their weight variations, and a `tnum` feature that swaps them in. `font-variant-numeric:
tabular-nums` then works as in any font that has them. The rest of the font is as upstream; the subsets keep every
layout feature (kerning, ligatures, fractions, tnum).

Needs fontTools and brotli (python3 -m venv /tmp/ft && /tmp/ft/bin/pip install fonttools brotli), then:
    /tmp/ft/bin/python scripts/fonts/build_franklin.py
It downloads the two upstream files (pinned below) into a cache folder, and writes four woff2 files to src/fonts/.
The licence (SIL OFL 1.1, no Reserved Font Name) allows the change; its text is in public/licenses/LibreFranklin-OFL.txt.
"""
import hashlib, os, sys, tempfile, urllib.request
from fontTools.ttLib import TTFont, newTable
from fontTools.ttLib.tables import otTables as ot
from fontTools.ttLib.tables._g_l_y_f import Glyph, GlyphComponent
from fontTools.ttLib.tables.TupleVariation import TupleVariation
from fontTools.varLib.hvar import add_HVAR
from fontTools import subset

# google/fonts at the commit that last changed ofl/librefranklin (the same files fontsource builds from)
COMMIT = 'e2332cf862ac3145c0ee5f24f04f4c1819b2410b'
SOURCES = {
    'normal': ('LibreFranklin%5Bwght%5D.ttf', '2329f394b10ed1c71107df20fddc11e2bb1b68c1ecbb385f975b36fd64a971f8'),
    'italic': ('LibreFranklin-Italic%5Bwght%5D.ttf', 'b8d2f40203bd4d90fe3e805953d9b79d62a6486db756d984b0d8ef4435b367ba'),
}
# the unicode ranges of the two subsets, as fontsource has them (src/fonts.css says the same)
RANGES = {
    'latin': 'U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD',
    'latin-ext': 'U+0100-02BA,U+02BD-02C5,U+02C7-02CC,U+02CE-02D7,U+02DD-02FF,U+0304,U+0308,U+0329,U+1D00-1DBF,U+1E00-1E9F,U+1EF2-1EFF,U+2020,U+20A0-20AB,U+20AD-20C0,U+2113,U+2C60-2C7F,U+A720-A7FF',
}
DIGITS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine']
HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, '..', '..', 'src', 'fonts')


def fetch(name, sha):
    cache = os.path.join(tempfile.gettempdir(), 'franklin-src-' + COMMIT[:10])
    os.makedirs(cache, exist_ok=True)
    path = os.path.join(cache, name.replace('%5B', '[').replace('%5D', ']'))
    if not os.path.exists(path):
        url = f'https://raw.githubusercontent.com/google/fonts/{COMMIT}/ofl/librefranklin/{name}'
        with urllib.request.urlopen(url) as r, open(path + '.part', 'wb') as f:
            f.write(r.read())
        os.replace(path + '.part', path)
    got = hashlib.sha256(open(path, 'rb').read()).hexdigest()
    if got != sha:
        os.remove(path)
        sys.exit(f'{name}: not the pinned file (sha256 {got})')
    return path


def ranges(spec):
    out = []
    for part in spec.split(','):
        a, _, b = part.strip()[2:].partition('-')
        out.extend(range(int(a, 16), int(b or a, 16) + 1))
    return out


def add_tabular(font):
    """zero.tf ... nine.tf and a tnum feature; see the top of this file."""
    glyf, hmtx, gvar = font['glyf'], font['hmtx'], font['gvar']
    order = list(font.getGlyphOrder())
    if 'zero.tf' in order:
        sys.exit('this font already has zero.tf')

    def adv_delta(var):  # how much a variation moves the advance: the right phantom point less the left one
        c = var.coordinates
        return (c[-3][0] if c[-3] else 0) - (c[-4][0] if c[-4] else 0)

    # the variations, by region; every digit varies on the same ones (checked)
    regions = {}
    for d in DIGITS:
        for v in gvar.variations.get(d, []):
            regions.setdefault(tuple(sorted(v.axes.items())), {})[d] = adv_delta(v)
    for key, per in regions.items():
        if set(per) != set(DIGITS):
            sys.exit(f'the digits vary on different regions ({key}); this script expects them alike')
    width = max(hmtx[d][0] for d in DIGITS)                      # the shared width, at the default
    grow = {key: max(hmtx[d][0] + per[d] for d in DIGITS) - width for key, per in regions.items()}

    new = []
    for d in DIGITS:
        adv = hmtx[d][0]
        g = Glyph()
        g.numberOfContours = -1
        comp = GlyphComponent()
        comp.glyphName, comp.x, comp.y, comp.flags = d, (width - adv) // 2, 0, 0x4  # ROUND_XY_TO_GRID
        g.components = [comp]
        name = d + '.tf'
        glyf[name] = g
        g.recalcBounds(glyf)
        hmtx[name] = (width, g.xMin if hasattr(g, 'xMin') else 0)
        # at each region: the component moves by half of what the width grows more than the digit; the advance grows
        vs = []
        for key, per in regions.items():
            dx = round((grow[key] - per[d]) / 2)
            vs.append(TupleVariation(dict(key), [(dx, 0), (0, 0), (grow[key], 0), (0, 0), (0, 0)]))
        gvar.variations[name] = vs
        new.append(name)
    font.setGlyphOrder(order + new)
    glyf.glyphOrder = order + new
    font['maxp'].numGlyphs = len(order) + len(new)
    if 'post' in font and hasattr(font['post'], 'extraNames'):
        font['post'].formatType = 2.0

    # GDEF: base glyphs
    gdef = font['GDEF'].table
    if gdef.GlyphClassDef:
        for n in new:
            gdef.GlyphClassDef.classDefs[n] = 1

    # GSUB: a single substitution, and a tnum feature in every script and language
    gsub = font['GSUB'].table
    sub = ot.SingleSubst()
    sub.mapping = dict(zip(DIGITS, new))
    sub.Format = 2
    lookup = ot.Lookup()
    lookup.LookupType, lookup.LookupFlag, lookup.SubTable, lookup.SubTableCount = 1, 0, [sub], 1
    gsub.LookupList.Lookup.append(lookup)
    gsub.LookupList.LookupCount = len(gsub.LookupList.Lookup)
    feat = ot.Feature()
    feat.FeatureParams, feat.LookupListIndex, feat.LookupCount = None, [gsub.LookupList.LookupCount - 1], 1
    rec = ot.FeatureRecord()
    rec.FeatureTag, rec.Feature = 'tnum', feat
    gsub.FeatureList.FeatureRecord.append(rec)   # at the end, so FeatureVariations' indices stay right
    gsub.FeatureList.FeatureCount = len(gsub.FeatureList.FeatureRecord)
    index = gsub.FeatureList.FeatureCount - 1
    for srec in gsub.ScriptList.ScriptRecord:
        langs = [srec.Script.DefaultLangSys] + [l.LangSys for l in srec.Script.LangSysRecord]
        for ls in langs:
            if ls is not None:
                ls.FeatureIndex.append(index)
                ls.FeatureCount = len(ls.FeatureIndex)

    # the advance widths' variations again, now with the new glyphs (from gvar's phantom points)
    if 'HVAR' in font:
        del font['HVAR']
    add_HVAR(font)
    return width


def main():
    os.makedirs(OUT, exist_ok=True)
    for style, (name, sha) in SOURCES.items():
        src = fetch(name, sha)
        font = TTFont(src, recalcTimestamp=False)   # the same bytes on every run
        width = add_tabular(font)
        # the family is still Libre Franklin (no Reserved Font Name); say what changed in the version string
        for rec in font['name'].names:
            if rec.nameID == 5:
                rec.string = rec.toUnicode() + '; tabular figures added for the Suzerain Story Kit editor'
        full = os.path.join(tempfile.gettempdir(), f'franklin-{style}-tnum.ttf')
        font.save(full)
        for subset_name, spec in RANGES.items():
            opts = subset.Options()
            opts.flavor = 'woff2'
            opts.layout_features = ['*']
            opts.name_IDs = ['*']
            opts.name_languages = ['*']
            opts.notdef_outline = True
            opts.glyph_names = False
            opts.drop_tables = []
            f = TTFont(full, recalcTimestamp=False)
            s = subset.Subsetter(opts)
            s.populate(unicodes=ranges(spec))
            s.subset(f)
            out = os.path.join(OUT, f'libre-franklin-{subset_name}-{style}.woff2')
            f.flavor = 'woff2'
            f.save(out)
            print(f'{out}: {os.path.getsize(out)} bytes, tabular width {width}')


if __name__ == '__main__':
    main()
