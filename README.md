# Suzerain mod kit (working name)

An open modding kit for Suzerain 4.0 and later:

1. **Runtime** (`runtime/`): one MelonLoader mod that loads data mods from `<game>/StoryMods` into the game's own
   database (Veins), so the game treats mod content as its own. No game files are shipped, and nothing touches the
   store, ads or purchases.
2. **Mod format**: versioned JSON in the same shape as the game's own database files.
3. **Editor** (`editor/`): a static, client-side website for writing mods, playing conversations in the browser, and
   exporting straight into the game's `StoryMods` folder.

A fan project, not affiliated with Torpor Games.

## A mod

```
StoryMods/<mod>/
  mod.json                 {"id": "...", "name": "...", "version": "...", "format": 1}
  data/<File>.json         {"items": [ ... ]}  merged into the game's database file <File>
```

`<File>` is a game database file name: `FlowDialogueFragmentData`, `ConversationData`, `_Variables`, ... Each item is
matched to a game item by key: variables and enums by `name`, flow nodes by `Id`, story packs by `NameInDatabase`,
everything else by `Id` or `NameInDatabase`. A matching item replaces the game's, a new one is added. A new item may
not reuse a name the game (or an earlier mod) already uses under another key; it is refused and reported. Items that
are not objects or lack a key are skipped one by one.
`"$patch": true` changes only the fields given; `"$remove": true` deletes the game item. Inside a patch,
`"$append": {"Field": [...]}` adds to a list without dropping what other mods added (used for a story pack's
`VariableSets`). `$append` also works inside a property group, e.g.
`{"NameInDatabase": "Rizia_HUDStat_Budget", "$patch": true, "HUDStatProperties": {"$append": {"Modifiers": ["MyLine"]}}}`
adds a resource line to a stat. On `_GameFlow` items `"$steps"` places story fragments in the turn schedule:

```
{"StoryPack": "StoryPack_Rizia", "$patch": true, "$steps": [
  {"add": ["MyConversation"], "with": "Turn01_A_TorasPoliticalOverview"},     same step as that fragment
  {"add": ["Other"], "after": "Turn02_..."},                                   a new step after it ("before" too)
  {"add": ["Third"], "turn": 3, "step": 2}, {"add": ["Fourth"], "turn": 3, "newStep": 1},
  {"remove": ["Turn05_..."]}]}
```

Each op names at most one anchor (`with`, `before` or `after`); adding `turn` to an anchor limits the search to that
turn. `turn`, `step` and `newStep` always count the game's own steps (as `game-index.json` shows them), however many
steps this or earlier mods have inserted. `remove` takes fragments out of their step but never deletes a step.

Mods load in a fixed order (folder name, case-insensitive). A mod loads whole or not at all: if one of its files is
broken, none of its files are merged, and the report says why. A folder nested twice (`StoryMods/x/x/mod.json`) and
two mods with the same id are reported.

See `examples/hello` and `docs/veins-notes.md`.

After loading, the runtime writes `StoryMods/load-report.json`: per file, what was added, replaced, patched and
removed, whether everything arrived in the running game, whether mod conditions compile, whether conversations point at
real dialogues, and where schedule changes landed (`placed`, `notPlaced`, `problems`). It and the game index are
written to a temporary file first and then moved, so a reader never sees half a file.

It also writes `StoryMods/game-index.json` from the game as the player has it, before any mod is merged:
characters, map tokens, every entity's name and title, variables, enums, story packs, the turn schedule and the Lua
functions with their parameters. The editor reads this file, so the kit never has to ship game data. It is rewritten
when the game or the runtime changes.

## Playtest

`StoryMods/.playtest.json` (read once, then deleted) makes the runtime play a new campaign by itself. A flag file
older than one hour is ignored and deleted, and the playtest hooks are only installed when a run is armed:

```
{"pack": "StoryPack_Rizia", "target": "MyConversation, Other", "maxMinutes": 15, "seed": 0, "campaign": "ModKit Playtest"}
```

It answers setup screens with defaults, opens story fragments (targets first), picks responses by seed, and stops when
every target is done. The transcript and screenshots go to `StoryMods/playtest/`. With `tools/run-headless.sh` this
runs with no window.

## Build

```
cd runtime && dotnet build -c Release -t:Deploy        # game closed; -p:Il2CppDir=... for other game assemblies
cd tests/MergeTest && dotnet run -- <game json dir> <mod dir> <out dir>   # check a merge without the game
tools/run-headless.sh                                  # run the game with no window until the load report
cd editor && npm install && npm run dev                # the editor; npm run build for the static site
```
