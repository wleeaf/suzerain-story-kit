#!/usr/bin/env python3
"""Turns an asset-replacement mod for Suzerain (portrait packs and the like: Unity asset bundles that were copied over
the game's own) into a Story Kit story mod whose images/game/ folder replaces the same pictures by name.

    convert-asset-mod.py <pack: a zip, a folder or bundle files...> --out StoryMods/<id> [--game <Suzerain folder>]
                         [--id <id>] [--name "<name>"] [--only p_albin,p_lucita]

Every sprite in the pack's bundles (Unity asset bundles, any Suzerain version) becomes images/game/<sprite name>.png,
and so does every texture that is no sprite's picture (a map, a newspaper's logo texture), as images/game/<texture
name>.png: the runtime answers the game's loads of a picture or a texture by that name. (A texture a scene's material
uses directly, without the game's asset loader, is not loaded by name, and the mod can't replace it.)
A pack made by overwriting whole bundles also holds the game's untouched pictures; with --game, the pictures that are
the same as the game's own (same pixels) are left out, so the mod holds only what the pack changed and never a copy
of the game's art. Use --game whenever the pack overwrote whole bundles.

Needs UnityPy (and Pillow): release/build.sh's venv has them (~/.cache/modkit/war-index-venv), or
`pip install -r tools/war-index-requirements.txt`.
"""
import argparse, hashlib, io, json, os, re, sys, tempfile, zipfile

try:
    import UnityPy
except ImportError:
    sys.exit("UnityPy is needed: pip install -r tools/war-index-requirements.txt (or use ~/.cache/modkit/war-index-venv)")

NAME_OK = re.compile(r"^[A-Za-z0-9_ .()\-]+$")


def bundle_files(paths, tmp):
    """The files of the pack that may be Unity bundles: from zips (unpacked into tmp), folders and plain files."""
    out = []
    for p in paths:
        if os.path.isdir(p):
            for root, _, files in os.walk(p):
                out += [os.path.join(root, f) for f in files]
        elif zipfile.is_zipfile(p):
            d = os.path.join(tmp, f"zip{len(out)}")
            with zipfile.ZipFile(p) as z:
                for info in z.infolist():
                    # never write outside the folder (a zip entry may name ../ paths)
                    target = os.path.realpath(os.path.join(d, info.filename))
                    if not target.startswith(os.path.realpath(d) + os.sep) or info.is_dir():
                        continue
                    os.makedirs(os.path.dirname(target), exist_ok=True)
                    with z.open(info) as src, open(target, "wb") as dst:
                        dst.write(src.read())
                    out.append(target)
        elif os.path.isfile(p):
            out.append(p)
        else:
            sys.exit(f"Not found: {p}")
    return [f for f in out if is_unity_file(f)]


def is_unity_file(path):
    try:
        with open(path, "rb") as f:
            head = f.read(16)
    except OSError:
        return False
    return head.startswith(b"UnityFS") or head.startswith(b"UnityWeb") or head.startswith(b"UnityRaw") or path.endswith((".assets", ".bundle"))


def sprites_in(path, wanted=None):
    """(name, PIL image) of every sprite in a Unity file; only names in `wanted` when given."""
    try:
        env = UnityPy.load(path)
    except Exception as e:
        print(f"  skipped {os.path.basename(path)}: {e}", file=sys.stderr)
        return
    for obj in env.objects:
        if obj.type.name != "Sprite":
            continue
        try:
            name = obj.peek_name() if hasattr(obj, "peek_name") else None
            if wanted is not None and name is not None and name not in wanted:
                continue
            data = obj.read()
            name = data.m_Name
            if wanted is not None and name not in wanted:
                continue
            yield name, full_rect(data)
        except Exception as e:
            print(f"  a sprite in {os.path.basename(path)} can't be read: {e}", file=sys.stderr)


def loadable_texture(name):
    """Whether a texture may be one the game loads by name: not a font's atlas (TextMeshPro's "... SDF Atlas", a
    dynamic font's "Font Texture") nor baked lighting ("Lightmap-0_comp_light"), which only their font or scene use."""
    return not (name.endswith(" Atlas") or name == "Font Texture" or name.startswith("Lightmap-"))


def textures_in(path, wanted=None):
    """(name, PIL image) of every texture in a Unity file that is no sprite's picture there; only names in `wanted`."""
    try:
        env = UnityPy.load(path)
    except Exception as e:
        print(f"  skipped {os.path.basename(path)}: {e}", file=sys.stderr)
        return
    objs = list(env.objects)
    if wanted is not None and not any(o.type.name == "Texture2D" for o in objs):
        return
    used = set()
    for o in objs:
        if o.type.name == "Sprite":
            try:
                used.add(o.read().m_RD.texture.m_PathID)
            except Exception:
                pass
    for o in objs:
        if o.type.name != "Texture2D" or o.path_id in used:
            continue
        try:
            name = o.peek_name() if hasattr(o, "peek_name") else None
            if name is not None and not loadable_texture(name):
                continue
            if wanted is not None and name is not None and name not in wanted:
                continue
            data = o.read()
            if not loadable_texture(data.m_Name) or data.m_Width <= 0 or data.m_Height <= 0:
                continue
            if wanted is not None and data.m_Name not in wanted:
                continue
            yield data.m_Name, data.image
        except Exception as e:
            print(f"  a texture in {os.path.basename(path)} can't be read: {e}", file=sys.stderr)


def full_rect(sprite):
    """The sprite's picture at its full size. A packed sprite keeps only its visible part in the texture (UnityPy gives
    that part); layered pictures (the president's face, hair and suit) line up only at the full size, so the part is put
    back where it was, on a transparent picture of the sprite's own size (offsets count from the bottom left)."""
    from PIL import Image
    img = sprite.image
    w, h = round(sprite.m_Rect.width), round(sprite.m_Rect.height)
    if img.size == (w, h) or w <= 0 or h <= 0:
        return img
    off = sprite.m_RD.textureRectOffset
    x, y = round(off.x), h - round(off.y) - img.size[1]
    full = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    full.paste(img.convert("RGBA"), (x, y))
    return full


def pixels(img):
    return hashlib.sha256(img.convert("RGBA").tobytes() + repr(img.size).encode()).hexdigest()


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("pack", nargs="+")
    ap.add_argument("--out", required=True, help="the story mod folder to write (StoryMods/<id>)")
    ap.add_argument("--game", help="the Suzerain folder: leave out pictures that are the same as the game's")
    ap.add_argument("--id")
    ap.add_argument("--name")
    ap.add_argument("--only", help="comma-separated sprite names to keep")
    a = ap.parse_args()

    mod_id = a.id or os.path.basename(os.path.normpath(a.out))
    if not re.fullmatch(r"[a-z0-9][a-z0-9-]*", mod_id):
        sys.exit(f"The mod id '{mod_id}' must be lowercase letters, digits and '-' (use --id).")
    only = set(a.only.split(",")) if a.only else None

    with tempfile.TemporaryDirectory() as tmp:
        files = bundle_files(a.pack, tmp)
        if not files:
            sys.exit("No Unity bundles or asset files in the pack.")
        print(f"{len(files)} Unity file(s) in the pack")
        found = {}
        for f in files:
            for name, img in sprites_in(f, only):
                if not NAME_OK.match(name or ""):
                    print(f"  left out a sprite named {name!r}: not a name a game picture has", file=sys.stderr)
                    continue
                found.setdefault(name, img)
        textures = {}
        for f in files:
            for name, img in textures_in(f, only):
                if NAME_OK.match(name or "") and name not in found:
                    textures.setdefault(name, img)
        print(f"{len(found)} picture(s) and {len(textures)} texture(s) in the pack")

        if a.game:
            aa = os.path.join(a.game, "Suzerain_Data", "StreamingAssets", "aa", "StandaloneWindows64")
            if not os.path.isdir(aa):
                sys.exit(f"No game bundles in {aa}")
            want, want_tex = set(found), set(textures)
            game, game_tex = {}, {}
            names = sorted(os.listdir(aa))
            for i, b in enumerate(names):
                if i % 200 == 0:
                    print(f"  reading the game's pictures: {i}/{len(names)}", file=sys.stderr)
                if want:
                    for name, img in sprites_in(os.path.join(aa, b), want):
                        game.setdefault(name, pixels(img))
                if want_tex:
                    for name, img in textures_in(os.path.join(aa, b), want_tex):
                        game_tex.setdefault(name, pixels(img))
            same = [n for n, img in found.items() if game.get(n) == pixels(img)]
            unknown = [n for n in found if n not in game]
            for n in same:
                del found[n]
            same_tex = [n for n, img in textures.items() if game_tex.get(n) == pixels(img)]
            for n in same_tex:
                del textures[n]
            # a texture the game doesn't have as a texture of its own name is nothing the mod could replace
            gone = [n for n in textures if n not in game_tex]
            for n in gone:
                del textures[n]
            print(f"{len(same)} the same as the game's (left out); {len(unknown)} the game doesn't have (kept, but nothing shows them)")
            print(f"textures: {len(same_tex)} the same as the game's, {len(gone)} the game doesn't have (left out); {len(textures)} changed")
            if unknown:
                print("  not in the game: " + ", ".join(sorted(unknown)[:30]) + (" ..." if len(unknown) > 30 else ""))

        if not found and not textures:
            sys.exit("Nothing to write: the pack changes no picture.")
        out_images = os.path.join(a.out, "images", "game")
        os.makedirs(out_images, exist_ok=True)
        for name, img in sorted(found.items()):
            img.save(os.path.join(out_images, name + ".png"))
        for name, img in sorted(textures.items()):
            img.save(os.path.join(out_images, name + ".png"))
        found.update(textures)
        manifest = {
            "id": mod_id,
            "name": a.name or mod_id.replace("-", " ").title(),
            "version": "1.0.0",
            "format": 1,
            "requiresKit": "0.4.0",
            "description": f"Replaces {len(found)} of the game's pictures. Converted from an asset mod with the Story Kit's convert-asset-mod.py.",
        }
        mf = os.path.join(a.out, "mod.json")
        if os.path.exists(mf):
            old = json.load(open(mf, encoding="utf-8"))
            manifest.update({k: old[k] for k in ("id", "name", "version", "description") if k in old})
        with open(mf, "w", encoding="utf-8") as f:
            json.dump(manifest, f, indent=1, ensure_ascii=False)
        print(f"Wrote {len(found)} picture(s) to {out_images}")


if __name__ == "__main__":
    main()
