#!/usr/bin/env python3
"""Turns a translation of Suzerain made by overwriting the game's files (a translated database bundle, a patched
global-metadata.dat, translated scenes, an XUnity.AutoTranslator text file) into a Story Kit translation mod: a
lang/<Language>.json the kit shows whatever the game's own language setting is (docs/mod-format.md, "Translations").

    convert-translation.py <pack: a folder, .zip or .rar> --out StoryMods/<id> --language Italian --game <Suzerain folder>
        [--english-db <folder of the 4.0 database as <File>.json>]
        [--english31 <a 3.1 database bundle, or its dialogue database as JSON>] [--english31-records <folder of 3.1 <File>.json>]
        [--id <id>] [--name "<name>"] [--report <report.json>]

What it reads from the pack, each paired with the English of the player's own game (--game), never copied from it:
  - a 4.0 database bundle (its TextAssets, <File>.json): every text of a record or line, by Id and place, paired with the
    game's English at the same Id and place. Only when the pack's database_version is the game's: a pack made for
    another version could translate an English the game no longer has, so it is refused (--english-db then names the
    English of the pack's version, if you have it).
  - a 3.1 database bundle (the Dialogue System's "Suzerain" database, 3.1 and earlier): the pack has no English of its
    own, so --english31 gives the English of a 3.1 database (and --english31-records the 3.1 records as <File>.json, for
    the record texts). A text is kept only when that 3.1 English is the 4.0 game's English at the same Id and place (and,
    for a line, when the start of the English the 3.1 pack itself shows in its title fits): the rest is left out as
    stale, and counted.
  - global-metadata.dat: the string literals of the game's code that the pack changed (menus, messages), paired with
    the game's own by number (same game build only).
  - asset bundles and data.unity3d that overwrite the game's files of the same name: the texts of TextMeshPro
    components and StaticUIText keys the pack changed, by object, paired with the game's (same game build only).
  - an XUnity.AutoTranslator text file (BepInEx/Translation/<lang>/Text/*.txt): English=translation lines, and its
    r:/sr: regular expressions as patterns.
Pictures (translated maps, logos) are not texts: tools/convert-asset-mod.py turns those into images/game/.

The mod names every game text by the fingerprint of its English ("expect"), never by the English itself (patterns
from format strings and XUnity regexes keep the few English words they match). Right-to-left packs (Arabic, Hebrew,
Persian) are detected from their letters: texts already in Arabic presentation forms are written "shaping":
"prepared" (any text in visual order, made for a left-to-right component, is turned to logical order); plain Arabic
letters get "shaping": "kit".

The packs are other people's work: a converted mod is for your own game. Ask the translator before sharing it.

Needs UnityPy (and lz4): release/build.sh's venv has them (~/.cache/modkit/war-index-venv), or
`pip install -r tools/war-index-requirements.txt`. Run it under a memory cap; the 4.0 dialogue file is large
(about 2.5 GB at the peak): systemd-run --user --scope -p MemoryMax=5G ...
"""
import argparse, gc, importlib.util, json, os, re, shutil, struct, subprocess, sys, tempfile, zipfile
from collections import Counter, defaultdict

try:
    import UnityPy
except ImportError:
    sys.exit("UnityPy is needed: pip install -r tools/war-index-requirements.txt (or use ~/.cache/modkit/war-index-venv)")

HERE = os.path.dirname(os.path.abspath(__file__))
_spec = importlib.util.spec_from_file_location("war_index", os.path.join(HERE, "war-index.py"))
_wi = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(_wi)
bundle_has = _wi.bundle_has


# --- the kit's fingerprint (runtime/FlowData.cs Fingerprint.Text) ---
def norm(s):
    return (s or "").replace("\r\n", "\n").strip(" \t\n\r")


def fp(s):
    h = 2166136261
    for b in norm(s).encode("utf-8"):
        h ^= b
        h = (h * 16777619) & 0xFFFFFFFF
    return "%08x" % h


# --- scripts ---
def is_rtl(c):
    o = ord(c)
    return 0x590 <= o <= 0x8FF or 0xFB1D <= o <= 0xFDFF or 0xFE70 <= o <= 0xFEFF


def has_rtl(s):
    return any(is_rtl(c) for c in s)


def has_presentation(s):
    return any(0xFB50 <= ord(c) <= 0xFDFF or 0xFE70 <= ord(c) <= 0xFEFF for c in s)


# Arabic presentation forms by kind, from the same table as runtime/RightToLeft.cs: isolated, final, initial, medial.
_FORMS = [(0xFE80, 1), (0xFE81, 2), (0xFE83, 2), (0xFE85, 2), (0xFE87, 2), (0xFE89, 4), (0xFE8D, 2), (0xFE8F, 4), (0xFE93, 2),
          (0xFE95, 4), (0xFE99, 4), (0xFE9D, 4), (0xFEA1, 4), (0xFEA5, 4), (0xFEA9, 2), (0xFEAB, 2), (0xFEAD, 2), (0xFEAF, 2),
          (0xFEB1, 4), (0xFEB5, 4), (0xFEB9, 4), (0xFEBD, 4), (0xFEC1, 4), (0xFEC5, 4), (0xFEC9, 4), (0xFECD, 4), (0xFED1, 4),
          (0xFED5, 4), (0xFED9, 4), (0xFEDD, 4), (0xFEE1, 4), (0xFEE5, 4), (0xFEE9, 4), (0xFEED, 2), (0xFEEF, 2), (0xFEF1, 4),
          (0xFEF5, 2), (0xFEF7, 2), (0xFEF9, 2), (0xFEFB, 2)]
INITIAL, FINAL, MEDIAL = set(), set(), set()
for start, n in _FORMS:
    if n >= 2:
        FINAL.add(chr(start + 1))
    if n == 4:
        INITIAL.add(chr(start + 2))
        MEDIAL.add(chr(start + 3))

def visual_order(s):
    """Whether shaped Arabic is stored in visual order (written for a left-to-right component) rather than logical
    order. Read from neighbouring letters: in reading order a letter that joins the next one (an initial or medial
    form) is followed by one joined to it (a medial or final form); in visual order the two come the other way round.
    A word with no joined pair (a single word of letters that don't join) gives no sign either way: logical."""
    logical = visual = 0
    for a, b in zip(s, s[1:]):
        if a in MEDIAL and b in MEDIAL:
            continue
        if a in INITIAL | MEDIAL and b in MEDIAL | FINAL:
            logical += 1
        elif a in MEDIAL | FINAL and b in INITIAL | MEDIAL:
            visual += 1
    return visual > logical


ATOM = re.compile(r"<[A-Za-z/#][^<>\n]*>|\{\d+(?:[,:][^{}]*)?\}|\$\d+")


def to_logical(s):
    """A visual-order text as TextMeshPro's right-to-left layout wants it: the whole text turned round, with tags,
    format items ({0}) and a pattern's groups ($1) kept whole and each tag pair still opening before it closes."""
    toks, pos = [], 0
    for m in ATOM.finditer(s):
        if m.start() > pos:
            toks.append(["t", s[pos:m.start()]])
        toks.append(["a", m.group(0)])
        pos = m.end()
    if pos < len(s):
        toks.append(["t", s[pos:]])
    # pair tags: an opening tag and the closing tag of its name that follows it
    stack = []
    for i, (k, v) in enumerate(toks):
        if k != "a" or not v.startswith("<"):
            continue
        name = re.match(r"</?([A-Za-z#]+)", v)
        name = name.group(1).lower() if name else ""
        if v.startswith("</"):
            for j in range(len(stack) - 1, -1, -1):
                if stack[j][1] == name:
                    oi = stack.pop(j)[0]
                    toks[oi].append(i)
                    toks[i].append(oi)
                    break
        else:
            stack.append((i, name))
    out = []
    for k, v, *pair in reversed(toks):
        if k == "t":
            out.append(v[::-1])
        elif pair:
            other = toks[pair[0]][1]
            out.append(other)  # a closing tag now opens (its pair's text), an opening tag now closes
        else:
            out.append(v)
    return "".join(out)


# --- pack files ---
def unpack(pack, tmp):
    if os.path.isdir(pack):
        return pack
    d = os.path.join(tmp, "pack")
    os.makedirs(d, exist_ok=True)
    if zipfile.is_zipfile(pack):
        with zipfile.ZipFile(pack) as z:
            for info in z.infolist():
                target = os.path.realpath(os.path.join(d, info.filename))
                if info.is_dir() or not target.startswith(os.path.realpath(d) + os.sep):
                    continue
                os.makedirs(os.path.dirname(target), exist_ok=True)
                with z.open(info) as src, open(target, "wb") as dst:
                    shutil.copyfileobj(src, dst)
        return d
    if pack.lower().endswith(".rar"):
        if not shutil.which("unrar"):
            sys.exit("A .rar pack needs unrar (or unpack it yourself and give the folder).")
        # only what can hold texts: bundles, the metadata, data.unity3d, XUnity's texts
        subprocess.run(["unrar", "x", "-o+", "-inul", pack, "Suzerain_Data/*", "BepInEx/Translation/*", d + os.sep], check=True)
        return d
    sys.exit(f"Not a folder, .zip or .rar: {pack}")


def is_unityfs(path):
    try:
        with open(path, "rb") as f:
            return f.read(7) == b"UnityFS"
    except OSError:
        return False


def game_data(game):
    for sub in ("Suzerain_Data", ""):
        d = os.path.join(game, sub)
        if os.path.isdir(os.path.join(d, "StreamingAssets")):
            return d
    sys.exit(f"No Suzerain_Data in {game}")


def text_assets(path):
    env = UnityPy.load(path)
    for o in env.objects:
        if o.type.name == "TextAsset":
            d = o.read()
            s = d.m_Script
            yield d.m_Name, s if isinstance(s, str) else bytes(s).decode("utf-8", "surrogateescape")


def is_database(path):
    """Whether a bundle is the 4.0 database: a TextAsset named FlowDialogueFragmentData (other bundles may name it)."""
    if not bundle_has(path, [b"flowdialoguefragmentdata"]):
        return False
    for o in UnityPy.load(path).objects:
        if o.type.name == "TextAsset":
            try:
                name = o.peek_name()
            except Exception:
                name = o.read().m_Name
            if name == "FlowDialogueFragmentData":
                return True
    return False


def find_game_database(data_dir, prefer=None):
    aa = os.path.join(data_dir, "StreamingAssets", "aa", "StandaloneWindows64")
    if prefer and os.path.exists(os.path.join(aa, prefer)):
        return os.path.join(aa, prefer)
    cands = sorted((os.path.getsize(os.path.join(aa, n)), n) for n in os.listdir(aa) if n.endswith(".bundle"))
    for size, n in reversed(cands):
        if 5_000_000 < size < 80_000_000 and is_database(os.path.join(aa, n)):
            return os.path.join(aa, n)
    sys.exit("The game's database bundle was not found in " + aa)


# --- the database: texts by Id and place ---
SKIP_KEYS = {"Id", "Parent", "NameInDatabase", "Path", "Notes", "Speaker", "IsEnabledVariable", "ImagePath", "Variable",
             "Instruction", "Condition", "Expression", "Dialogue", "TypeString", "Newspaper", "Topic", "Category",
             "AssignedToken", "StoryPacks", "Tags", "Color", "OnStepStartInstruction", "OnTurnStartInstruction"}
IDENT = re.compile(r"^[A-Za-z0-9_./\\:-]+$")
INNER_DOT = re.compile(r"\w\.\w")  # a.b is a name; "Nod." and "...worried." are texts


def leaves(o, path=()):
    if isinstance(o, dict):
        for k, v in o.items():
            if k in SKIP_KEYS:
                continue
            yield from leaves(v, path + (k,))
    elif isinstance(o, list):
        for i, v in enumerate(o):
            yield from leaves(v, path + (i,))
    elif isinstance(o, str):
        yield path, o


def path_str(p):
    return ".".join(str(x) for x in p)


def player_file(name):
    return not name.startswith("_") and (not name.startswith("Flow") or name == "FlowDialogueFragmentData") and \
        name not in ("database_version", "AnalyticsEventData")


def english_texts(item):
    """{place: English} of a record's or line's texts worth translating (not identifiers, not empty)."""
    out = {}
    for p, v in leaves(item):
        if norm(v) and not (IDENT.match(v) and " " not in v and ("_" in v or INNER_DOT.search(v) or v.startswith("0x"))):
            out[p] = v
    return out


# --- 4.0 packs ---
def convert_db40(pack_db, english, stats, texts):
    """english: name → JSON text of the game's database file. Pairs every text the pack changed. Returns whether the
    pack's language is written right to left (by its news texts)."""
    pack_files = dict(text_assets(pack_db))
    rtl_lang = has_rtl(pack_files.get("NewsData", ""))
    if "database_version" in pack_files and "database_version" in english and \
            pack_files["database_version"].strip() != english["database_version"].strip():
        sys.exit(f"The pack's database is version {pack_files['database_version'].strip()}, the game's "
                 f"{english['database_version'].strip()}: its translations may be of English the game no longer has. "
                 "Give the English of the pack's version with --english-db, or use a pack made for this game version.")
    stats["database version"] = pack_files.get("database_version", "?").strip()
    for name in sorted(pack_files):
        if not player_file(name) or name not in english:
            continue
        try:
            tr = json.loads(pack_files[name]).get("items", [])
            en = json.loads(english[name]).get("items", [])
        except Exception as e:
            print(f"  {name}: not read ({e})")
            continue
        by_id = {it.get("Id"): it for it in en if isinstance(it, dict) and it.get("Id")}
        n = 0
        for it in tr:
            if not isinstance(it, dict) or it.get("Id") not in by_id:
                if isinstance(it, dict) and it.get("Id"):
                    stats["texts of records the game doesn't have"] += 1
                continue
            e_texts = english_texts(by_id[it["Id"]])
            for p, t in leaves(it):
                e = e_texts.get(p)
                if e is None or t == e or not norm(t):
                    continue
                if rtl_lang and not has_rtl(t):
                    stats["left in English or Latin letters (not used)"] += 1
                    continue
                texts.append({"id": it["Id"], "field": path_str(p), "expect": fp(e), "text": t})
                n += 1
        stats[f"texts: {name}"] = n
        stats["texts matched"] += n
        del tr, en, by_id
        gc.collect()
    return rtl_lang


# --- 3.1 packs (Dialogue System database) ---
def read_db31(path):
    """A 3.1 dialogue database: from a bundle (its MonoBehaviour "Suzerain") or a JSON dump of it."""
    if is_unityfs(path):
        env = UnityPy.load(path)
        for o in env.objects:
            if o.type.name == "MonoBehaviour":
                t = o.read_typetree()
                if "conversations" in t and "actors" in t:
                    return t
        sys.exit(f"No 3.1 dialogue database in {path}")
    with open(path, encoding="utf-8") as f:
        return json.load(f)


def flat31(db):
    """{articy id: {field: value}} of the actors (records, in 3.1 builds before 2026) and the dialogue entries."""
    actors, entries = {}, {}
    for a in db.get("actors", []):
        f = {x["title"]: x["value"] for x in a.get("fields", [])}
        if f.get("Articy Id"):
            actors[f["Articy Id"]] = f
    for c in db.get("conversations", []):
        for e in c.get("dialogueEntries", []):
            f = {x["title"]: x["value"] for x in e.get("fields", [])}
            if f.get("Articy Id"):
                entries[f["Articy Id"]] = f
    return actors, entries


# 3.1 record field (without " en") → the place of the text in a 4.0 record, when the names differ
ALIAS = {"DecisionName": "Title", "DecisionDescription": "Description", "HubDecisionName": "HubTitle",
         "HubDecisionDescription": "HubDescription", "DecisionOptionText": "Options.Text", "ConversationTitle": "Title",
         "ConversationSubtitle": "Subtitle", "Keyword": "Keywords", "ModifierDescription": "Description",
         "ConnectionName": "Name", "CharacterName": "Name", "CharacterTitle": "Title", "CodexEntryTitle": "Title",
         "SegmentText": "Segments.Text"}


def place_of(field, places):
    """The place among a record's <places> that a 3.1 field names: by its last name (and list index for Field_N)."""
    m = re.match(r"^(.*?)_?(\d+)$", field)
    base, idx = (m.group(1), int(m.group(2)) - 1) if m else (field, None)
    want = ALIAS.get(base, base).split(".")
    hits = []
    for p in places:
        names = [x for x in p if isinstance(x, str)]
        ints = [x for x in p if isinstance(x, int)]
        if len(names) < len(want) or [n.lower() for n in names[-len(want):]] != [w.lower() for w in want]:
            continue
        if idx is not None and (not ints or ints[-1] != idx):
            continue
        if idx is None and ints and len(want) == 1 and isinstance(p[-1], int):
            continue
        hits.append(p)
    return hits[0] if len(hits) == 1 else None


def preview_of(title):
    """The start of a line's English that a 3.1 entry's title shows ('Narrator: "Karl Greiser, head of the..."')."""
    m = re.match(r'^[^:"]{1,60}: "(.*)"$', title or "", re.S)
    if not m:
        return None
    s = m.group(1)
    return s[:-3] if s.endswith("...") else s


def convert_db31(pack_db, english31, english31_records, english, stats, texts):
    print("  reading the pack's 3.1 database ...")
    tr_actors, tr_entries = flat31(read_db31(pack_db))
    gc.collect()
    print("  reading the 3.1 English ...")
    en_actors, en_entries = flat31(read_db31(english31))
    gc.collect()
    rec31 = {}
    if english31_records:
        for n in os.listdir(english31_records):
            if not n.endswith(".json"):
                continue
            try:
                with open(os.path.join(english31_records, n), encoding="utf-8") as f:
                    d = json.load(f)
            except Exception:
                continue
            for it in d.get("items", []) if isinstance(d, dict) else []:
                if isinstance(it, dict) and it.get("Id"):
                    rec31[it["Id"]] = it
    # the game's 4.0 texts by Id
    lines40 = {}
    d = json.loads(english["FlowDialogueFragmentData"])
    for it in d.get("items", []):
        if isinstance(it, dict) and it.get("Id"):
            lines40[it["Id"]] = (it.get("Text") or "", it.get("MenuText") or "")
    del d
    gc.collect()
    recs40 = {}
    for name, js in english.items():
        if not player_file(name) or name.startswith("Flow"):
            continue
        try:
            items = json.loads(js).get("items", [])
        except Exception:
            continue
        for it in items:
            if isinstance(it, dict) and it.get("Id"):
                recs40[it["Id"]] = english_texts(it)

    # lines
    for aid, f in tr_entries.items():
        for tfield, place, efields in (("en", "Text", ("en", "Dialogue Text")), ("Menu Text en", "MenuText", ("Menu Text en", "Menu Text"))):
            t = f.get(tfield)
            if not t or not norm(t):
                continue
            stats["lines in the pack"] += 1
            if aid not in lines40:
                stats["lines: not in 4.0 (cut or rewritten)"] += 1
                continue
            e40 = lines40[aid][0 if place == "Text" else 1]
            e31 = next((en_entries.get(aid, {}).get(k) for k in efields if en_entries.get(aid, {}).get(k)), None)
            if e31 is None:
                stats["lines: no 3.1 English to compare"] += 1
                continue
            if norm(e31) != norm(e40):
                stats["lines: stale (the English changed after 3.1)"] += 1
                continue
            pv = preview_of(f.get("Title")) if place == "Text" else None
            if pv and not norm(e40).startswith(norm(pv)[:20]):
                stats["lines: stale (the pack's own 3.1 English differed)"] += 1
                continue
            if norm(t) == norm(e40):
                stats["lines: left in English"] += 1
                continue
            texts.append({"id": aid, "field": place, "expect": fp(e40), "text": t})
            stats["lines matched"] += 1
    # records
    for aid, f in tr_actors.items():
        for k, t in f.items():
            if not k.endswith(" en") or not norm(t) or k in ("Name en", "Sequence en"):
                continue
            stats["record texts in the pack"] += 1
            if aid not in recs40:
                stats["records: not in 4.0"] += 1
                continue
            r31 = rec31.get(aid)
            if r31 is None:
                stats["records: no 3.1 English to compare"] += 1
                continue
            e31 = english_texts(r31)
            p = place_of(k[:-3], list(e31))
            if p is None or p not in recs40[aid]:
                stats["records: field not found in 4.0"] += 1
                continue
            e40 = recs40[aid][p]
            if norm(e31[p]) != norm(e40):
                stats["records: stale (the English changed after 3.1)"] += 1
                continue
            if norm(t) == norm(e40):
                stats["records: left in English"] += 1
                continue
            texts.append({"id": aid, "field": path_str(p), "expect": fp(e40), "text": t})
            stats["record texts matched"] += 1
    stats["texts matched"] = stats["lines matched"] + stats["record texts matched"]


# --- interface texts ---
def metadata_literals(path):
    with open(path, "rb") as f:
        head = f.read(8 + 6 * 4)
        sanity, version = struct.unpack_from("<Ii", head, 0)
        if sanity != 0xFAB11BAF:
            return None
        if version >= 38:  # (offset, size, count) triples
            off, size, cnt, doff, dsize, _ = struct.unpack_from("<6i", head, 8)
            f.seek(off)
            idx = list(struct.unpack("<%dI" % cnt, f.read(cnt * 4))) + [dsize]
            f.seek(doff)
            data = f.read(dsize)
            return [data[idx[i]:idx[i + 1]].decode("utf-8", "replace") for i in range(cnt)]
        off, size, doff, dsize = struct.unpack_from("<4i", head, 8)
        f.seek(off)
        table = f.read(size)
        f.seek(doff)
        data = f.read(dsize)
        out = []
        for i in range(size // 8):
            ln, di = struct.unpack_from("<Ii", table, i * 8)
            out.append(data[di:di + ln].decode("utf-8", "replace"))
        return out


FORMAT_ITEM = re.compile(r"\{(\d+)(?:[,:][^{}]*)?\}")


def add_ui(ui, patterns, en, tr, stats, what):
    """An interface text; a format string ("{0} Assigned") becomes a pattern."""
    if not norm(en) or not norm(tr) or en == tr:
        return
    if FORMAT_ITEM.search(en):
        parts = FORMAT_ITEM.split(en)
        rx = "".join(re.escape(p) if i % 2 == 0 else "(.*?)" for i, p in enumerate(parts))
        nums = [int(p) for i, p in enumerate(parts) if i % 2 == 1]
        text = FORMAT_ITEM.sub(lambda m: "$" + str(nums.index(int(m.group(1))) + 1) if int(m.group(1)) in nums else m.group(0), tr)
        patterns.append({"match": "^" + rx.strip() + "$", "text": text.strip()})
        stats[f"interface patterns: {what}"] += 1
        return
    key = fp(en)
    if key not in ui:
        ui[key] = tr
        stats[f"interface texts: {what}"] += 1


def scene_texts(pack_file, game_file, rtl_lang, ui, patterns, stats):
    """TextMeshPro texts and StaticUIText keys the pack changed in a file that overwrites the game's of the same name."""
    try:
        a = {o.path_id: o for o in UnityPy.load(game_file).objects if o.type.name == "MonoBehaviour"}
        b = UnityPy.load(pack_file)
    except Exception as e:
        print(f"  {os.path.basename(pack_file)}: not read ({e})")
        return
    for o in b.objects:
        if o.type.name != "MonoBehaviour" or o.path_id not in a:
            continue
        try:
            if o.get_raw_data() == a[o.path_id].get_raw_data():
                continue
            tb, ta = o.read_typetree(), a[o.path_id].read_typetree()
        except Exception:
            # data.unity3d's objects carry no type information: their texts can't be read without the game's code
            stats[f"changed scene objects not read (no type information): {os.path.basename(pack_file)}"] += 1
            continue
        for key in ("m_text", "locaId"):
            en, tr = ta.get(key), tb.get(key)
            if isinstance(en, str) and isinstance(tr, str) and (has_rtl(tr) or not rtl_lang):
                add_ui(ui, patterns, en, tr, stats, "scenes")


XU_ESC = {"n": "\n", "r": "\r", "t": "\t", "=": "=", "\\": "\\", "/": "/"}


def xunity_unescape(s):
    out, i = [], 0
    while i < len(s):
        c = s[i]
        if c == "\\" and i + 1 < len(s) and s[i + 1] in XU_ESC:
            out.append(XU_ESC[s[i + 1]])
            i += 2
            continue
        out.append(c)
        i += 1
    return "".join(out)


def xunity_split(line):
    """'key=value' at the first '=' not escaped."""
    i = 0
    while i < len(line):
        if line[i] == "\\":
            i += 2
            continue
        if line[i] == "=":
            return line[:i], line[i + 1:]
        i += 1
    return None


def xunity(path, ui, patterns, stats):
    with open(path, encoding="utf-8-sig", errors="replace") as f:
        for raw in f:
            line = raw.rstrip("\r\n")
            if not line.strip() or line.startswith("//") or line.startswith("-") or line.startswith("#"):
                continue
            kv = xunity_split(line)
            if not kv:
                continue
            k, v = kv
            m = re.match(r'^(s?r):"?(.*?)"?$', k)
            if m:
                rx = m.group(2).replace("\\=", "=")
                try:
                    re.compile(rx)
                except re.error:
                    stats["XUnity patterns not read"] += 1
                    continue
                patterns.append({"match": "^" + rx.lstrip("^").rstrip("$") + "$", "text": xunity_unescape(v), **({"split": True} if m.group(1) == "sr" else {})})
                stats["interface patterns: XUnity"] += 1
                continue
            en, tr = xunity_unescape(k), xunity_unescape(v)
            if en and tr and en != tr:
                if fp(en) not in ui:
                    stats["interface texts: XUnity"] += 1
                ui[fp(en)] = tr


# --- main ---
def main():
    ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    ap.add_argument("pack")
    ap.add_argument("--out", required=True)
    ap.add_argument("--language", required=True, help="the language's English name: Italian, Arabic, ...")
    ap.add_argument("--game", required=True, help="the Suzerain folder (the English, and the files the pack overwrote)")
    ap.add_argument("--english-db", help="a folder of the game's database as <File>.json, instead of reading it from --game")
    ap.add_argument("--english31", help="3.1 packs: a 3.1 dialogue database (bundle or JSON) with its English")
    ap.add_argument("--english31-records", help="3.1 packs: a folder of 3.1 records as <File>.json")
    ap.add_argument("--id")
    ap.add_argument("--name")
    ap.add_argument("--report")
    args = ap.parse_args()
    if not re.match(r"^[A-Za-z][A-Za-z -]{0,38}[A-Za-z]$", args.language) or args.language.lower() == "english":
        sys.exit("--language: the language's name in letters (Italian, Arabic, Brazilian Portuguese)")
    data_dir = game_data(args.game)
    stats = Counter()
    texts, ui, patterns = [], {}, []
    with tempfile.TemporaryDirectory(prefix="ssk-tr-") as tmp:
        root = unpack(args.pack, tmp)
        files = [os.path.join(r, n) for r, _, ns in os.walk(root) for n in ns]
        bundles = [f for f in files if is_unityfs(f)]
        db40 = [f for f in bundles if 5_000_000 < os.path.getsize(f) < 80_000_000 and is_database(f)]
        db31 = [f for f in bundles if os.path.basename(f).startswith("database_assets_all")]
        print(f"pack: {len(files)} files, {len(bundles)} bundles; 4.0 database: {len(db40)}, 3.1 database: {len(db31)}")

        # The English 4.0 database.
        if args.english_db:
            english = {n[:-5]: open(os.path.join(args.english_db, n), encoding="utf-8").read()
                       for n in os.listdir(args.english_db) if n.endswith(".json") and "__" not in n}
            stats["English from"] = "--english-db"
        else:
            gdb = find_game_database(data_dir, os.path.basename(db40[0]) if db40 else None)
            english = dict(text_assets(gdb))
            stats["English from"] = "the game: " + os.path.basename(gdb)
        rtl_lang = None
        if db40:
            rtl_lang = convert_db40(db40[0], english, stats, texts)
        elif db31:
            if not args.english31:
                sys.exit("A 3.1 pack: give the English of a 3.1 database with --english31 (and --english31-records).")
            convert_db31(db31[0], args.english31, args.english31_records, english, stats, texts)
            rtl_lang = sum(has_rtl(t["text"]) for t in texts[:2000]) > 1000
        del english
        gc.collect()

        # Interface texts.
        meta = [f for f in files if os.path.basename(f) == "global-metadata.dat"]
        if meta:
            gm = os.path.join(data_dir, "il2cpp_data", "Metadata", "global-metadata.dat")
            a, b = metadata_literals(gm), metadata_literals(meta[0])
            if a and b and len(a) == len(b):
                for en, tr in zip(a, b):
                    if en != tr and (not rtl_lang or has_rtl(tr)):
                        add_ui(ui, patterns, en, tr, stats, "code")
            else:
                print("  global-metadata.dat is of another game build; its texts are left out")
                stats["code texts left out (another game build)"] += 1
        for f in bundles + [f for f in files if os.path.basename(f) == "data.unity3d"]:
            if f in db40 or f in db31:
                continue
            rel = os.path.relpath(f, root)
            i = rel.find("Suzerain_Data")
            g = os.path.join(data_dir, rel[i + len("Suzerain_Data") + 1:]) if i >= 0 else None
            if not g or not os.path.exists(g):
                stats["bundles with no game file of the same name (another build)"] += 1
                continue
            scene_texts(f, g, rtl_lang, ui, patterns, stats)
            gc.collect()
        for f in files:
            if f.endswith(".txt") and os.sep + "Text" + os.sep in f and "Translation" in f and not os.path.basename(f).startswith("_"):
                xunity(f, ui, patterns, stats)

    # Right to left: prepared (presentation forms, logical order) or shaped by the kit.
    head = {}
    if rtl_lang:
        prepared = sum(has_presentation(t["text"]) for t in texts[:5000] if has_rtl(t["text"])) > 0
        head = {"direction": "rtl", "shaping": "prepared" if prepared else "kit"}
        if prepared:
            for t in texts:
                if visual_order(t["text"]):
                    t["text"] = to_logical(t["text"])
                    stats["visual-order texts turned to logical order"] += 1
            for k, v in ui.items():
                if visual_order(v):
                    ui[k] = to_logical(v)
                    stats["visual-order texts turned to logical order"] += 1
            for p in patterns:
                if visual_order(p["text"]):
                    p["text"] = to_logical(p["text"])
                    stats["visual-order texts turned to logical order"] += 1

    # one translation per text (the pack may hold the same record twice)
    seen, uniq = set(), []
    for t in texts:
        k = (t["id"], t["expect"])
        if k not in seen:
            seen.add(k)
            uniq.append(t)
    stats["texts written"] = len(uniq)
    stats["interface texts written"] = len(ui)
    stats["interface patterns written"] = len(patterns)

    mod_id = args.id or re.sub(r"[^a-z0-9]+", "-", args.language.lower()) + "-translation"
    os.makedirs(os.path.join(args.out, "lang"), exist_ok=True)
    with open(os.path.join(args.out, "mod.json"), "w", encoding="utf-8") as f:
        json.dump({"id": mod_id, "name": args.name or f"{args.language} translation", "version": "1.0.0", "format": 1, "requiresKit": "0.5.0",
                   "description": f"A translation of Suzerain into {args.language}, converted from {os.path.basename(args.pack)} by "
                                  "tools/convert-translation.py for this player's own game. The translation is its translator's work: "
                                  "ask them before sharing it."}, f, ensure_ascii=False, indent=1)
    with open(os.path.join(args.out, "lang", args.language + ".json"), "w", encoding="utf-8") as f:
        f.write("{")
        for k, v in head.items():
            f.write(json.dumps(k) + ": " + json.dumps(v) + ", ")
        f.write('"texts": [\n')
        f.write(",\n".join(json.dumps(t, ensure_ascii=False) for t in uniq))
        f.write('],\n"interface": [\n')
        rows = [json.dumps({"expect": k, "text": v}, ensure_ascii=False) for k, v in ui.items()] + \
               [json.dumps(p, ensure_ascii=False) for p in patterns]
        f.write(",\n".join(rows))
        f.write("]}\n")
    report = {k: v for k, v in sorted(stats.items())}
    if args.report:
        with open(args.report, "w", encoding="utf-8") as f:
            json.dump(report, f, ensure_ascii=False, indent=1)
    print("\n".join(f"  {k}: {v}" for k, v in report.items()))
    print(f"Wrote {args.out} ({mod_id}).")


if __name__ == "__main__":
    main()
