"""Compacts the Suzerain 3.1 Pixel Crushers dialogue database (a private dump, never shipped) into what the Zille War
importer needs to follow 3.1 references into 4.0: per conversation its title and articy id, per entry its articy id,
speaker, text, menu text, condition and script, and the 3.1 variable names.

usage: db31.py <dialogue_db.json> <out.json>     (needs ~3 GB: run it on workhorse or under a memory cap)
"""
import json
import sys

src, out = sys.argv[1:3]
d = json.load(open(src, encoding="utf-8"))
F = lambda o, k: next((f["value"] for f in o.get("fields", []) if f["title"] == k), "")
actors = {a["id"]: F(a, "Name") for a in d["actors"]}
convs = []
for c in d["conversations"]:
    ents = []
    for e in c["dialogueEntries"]:
        ents.append({
            "id": e["id"], "a": F(e, "Articy Id"), "s": actors.get(int(F(e, "Actor") or -1), ""),
            "t": F(e, "en") or F(e, "Dialogue Text"), "m": F(e, "Menu Text en") or F(e, "Menu Text"),
            "c": e.get("conditionsString", ""), "x": e.get("userScript", ""),
            "o": [l["destinationDialogueID"] for l in e.get("outgoingLinks", []) if l["destinationConversationID"] == c["id"]],
        })
    convs.append({"id": c["id"], "title": F(c, "Title"), "a": F(c, "Articy Id"), "entries": ents})
variables = [F(v, "Name") for v in d.get("variables", [])]
json.dump({"conversations": convs, "variables": variables}, open(out, "w", encoding="utf-8"), ensure_ascii=False, separators=(",", ":"))
print(f"{out}: {len(convs)} conversations, {sum(len(c['entries']) for c in convs)} entries, {len(variables)} variables")
