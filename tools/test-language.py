#!/usr/bin/env python3
"""Sets the game's language in a test prefix's settings file (playersettings.dat), for tools/run-headless.sh.

    tools/test-language.py <playersettings.dat> <English|Chinese|Japanese|Czech|BrazilianPortuguese>
    tools/test-language.py <playersettings.dat>            prints the language it is set to

The game keeps its settings as JSON, XORed with a fixed key (LocalPlayerSettings), and reads the language from
PrimaryLanguage / CurrentLanguage (LocalizationHelper.Language: 0 English, 1 Chinese, 2 Japanese, 3 Czech,
4 Brazilian Portuguese); SecondaryLanguage -1 is none. Only ever pointed at a test prefix, never the player's own.
A missing file is made with only the language in it (the game fills in the rest at its first start).
"""
import json, os, sys

KEY = b"Moderate Manus Sazon's Reform Struggle"
LANGS = ["English", "Chinese", "Japanese", "Czech", "BrazilianPortuguese"]


def xor(b: bytes) -> bytes:
    return bytes(x ^ KEY[i % len(KEY)] for i, x in enumerate(b))


def setting(i):
    return {"Int": i, "Float": None, "String": None, "Bool": None}


def main():
    if len(sys.argv) not in (2, 3):
        sys.exit(__doc__)
    path = sys.argv[1]
    if "/steamapps/compatdata/" in os.path.realpath(path):
        sys.exit(f"{path} is in a Steam-managed prefix (the player's); only test prefixes are changed")
    data = json.loads(xor(open(path, "rb").read()).decode("utf-8")) if os.path.exists(path) else {}
    if len(sys.argv) == 2:
        i = (data.get("CurrentLanguage") or {}).get("Int") or 0
        print(LANGS[i] if 0 <= i < len(LANGS) else i)
        return
    lang = sys.argv[2]
    if lang not in LANGS:
        sys.exit(f"unknown language {lang}: one of {', '.join(LANGS)}")
    i = LANGS.index(lang)
    data["PrimaryLanguage"] = setting(i)
    data["CurrentLanguage"] = setting(i)
    data["SecondaryLanguage"] = setting(-1)
    os.makedirs(os.path.dirname(os.path.abspath(path)), exist_ok=True)
    with open(path, "wb") as f:
        f.write(xor(json.dumps(data, separators=(",", ":"), ensure_ascii=False).encode("utf-8")))


if __name__ == "__main__":
    main()
