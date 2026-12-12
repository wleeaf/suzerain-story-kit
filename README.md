# Suzerain mod kit (working name)

An open modding kit for Suzerain 4.0 and later:

1. **Runtime** (`runtime/`): one MelonLoader mod that loads data mods from `<game>/StoryMods` into the game's own
   database (Veins), so the game treats mod content as its own. No game files are shipped, and nothing touches the
   store, ads or purchases.
2. **Mod format**: versioned JSON in the same shape as the game's own database files.
3. **Editor**: a static, client-side website for writing mods, playtesting conversations in the browser, and exporting
   straight into the game's `StoryMods` folder (planned).

A fan project, not affiliated with Torpor Games.

## A mod

```
StoryMods/<mod>/
  mod.json                 {"id": "...", "name": "...", "version": "...", "format": 1}
  data/<File>.json         {"items": [ ... ]}  merged into the game's database file <File>
```

`<File>` is a game database file name: `FlowDialogueFragmentData`, `ConversationData`, `_Variables`, ... Each item is
matched to a game item by key: variables and enums by `name`, flow nodes by `Id`, story packs by `NameInDatabase`,
everything else by `Id` or `NameInDatabase`. A matching item replaces the game's, a new one is added.
`"$patch": true` changes only the fields given; `"$remove": true` deletes the game item.
See `examples/hello` and `docs/veins-notes.md`.

After loading, the runtime writes `StoryMods/load-report.json`: per file, what was added, replaced, patched and
removed, whether everything arrived in the running game, and whether mod conditions compile.

## Build

```
cd runtime && dotnet build -c Release -t:Deploy        # game closed; -p:Il2CppDir=... for other game assemblies
cd tests/MergeTest && dotnet run -- <game json dir> <mod dir> <out dir>   # check a merge without the game
tools/run-headless.sh                                  # run the game with no window until the load report
```
