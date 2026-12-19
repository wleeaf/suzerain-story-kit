# Building, testing and playtests

## Without the game

You need Node.js 22.6 or newer and the .NET SDK 8 or newer (the projects target net6.0 and roll forward). These steps
need no game:

```
cd editor && npm ci && npm test && npm run build   # the editor's tests and the static site (editor/dist); npm run dev for a local server
cd tests/MergeTest && dotnet run -- --selftest      # the runtime's merge, edit and kit-file logic, on made-up data
cd tests/CodeTest && dotnet run -c Release           # mods' code: compile, cache, errors, every API call, the fence
```

With the game: `cd tests/CodeTest && dotnet run -c Release -- examples <game>/KitLoader` compiles every mod in
`examples/` against the game's code, as the game would. The code tests patch with Harmony (as the fence test does) only on .NET 6,
the game's runtime; with a newer one only, that part says it is skipped.

Everything else needs Suzerain 4.0 with KitLoader installed in the game folder: building the runtime (it compiles
against the interop assemblies KitLoader generates from the game; see [The runtime](#the-runtime)), the editor tests that compile
against the game's index, `tools/war-index.py`, `tools/run-headless.sh` and `release/build.sh`.

## The runtime

The runtime is a KitLoader mod: `runtime/Host/LoaderHost.cs` (`LoaderEntry : KitMod`) forwards KitLoader's callbacks
(start, first frame, every frame), and the rest of the kit talks to the loader only through `runtime/Host/IKitHost.cs`
(name, log, game folder, Harmony, native hooks). MelonLoader is not supported (retired 2026-12-15).

Building needs KitLoader in the game folder (the Suzerain Story Kit, or `loader/tools/game-test.sh install`): its
libraries (`KitLoader/core`, or `-p:KitLoaderDir=<package>/KitLoader/core`) and the interop assemblies it generates
from the game at its first start (`KitLoader/Interop`, or `-p:Il2CppDir=...`). Before the game has been started with
KitLoader, generate them with `dotnet <game>/KitLoader/core/KitLoader.Core.dll --generate <game>`; the build stops
with that advice when they are missing. `tools/InteropCheck` checks that a build calls only members KitLoader's set has.

```
cd runtime && dotnet build -c Release -t:Deploy        # game closed; into KitLoader/Mods/ (bin/Release/net6.0/ModKit.Runtime.dll)
dotnet run --project tools/InteropCheck -- runtime/bin/Release/net6.0/ModKit.Runtime.dll <game>/KitLoader/Interop
cd tests/MergeTest && dotnet run -- <game json dir> <mod dir> <out dir>   # check a merge without the game
cd tests/MergeTest && dotnet run -- --boundary <game json dir> <StoryMods dir> <out dir>
                                                       # ... and what it costs the game: texts copied out and back, memory
cd tests/MergeTest && dotnet run -- --selftest                            # merge and edit cases on made-up data
cd tests/MergeTest && dotnet run -- --dialogue-index <game json dir> <out dir> [stamp]
cd tests/MergeTest && dotnet run -- --war-check <war-index.json> <mod>/kit/WarOperation.json   # build a mod's war boards offline
tools/war-index.py <game folder> <out>                 # the war index from the game files (packages: tools/war-index-requirements.txt)
tools/run-headless.sh                                  # run the game (on KitLoader, in its own test prefix) with no window until the load report
cd editor && npm install && npm run dev                # the editor; npm run build for the static site
```

## Playtests

`StoryMods/.playtest.json` (read once, then deleted) makes the runtime play a new campaign by itself. A flag file
older than one hour is ignored and deleted, and the playtest hooks are only installed when a run is armed:

```
{"pack": "StoryPack_Rizia", "target": "MyConversation, Other", "maxMinutes": 15, "seed": 0, "campaign": "ModKit Playtest"}
```

It answers setup screens with defaults, opens story fragments (targets first), picks responses by seed, and stops when
every target is done. The transcript and screenshots go to `StoryMods/playtest/`. With `tools/run-headless.sh` this
runs with no window. `picks` choose decision options (`"Decision": "regex"` or a number), bills (`"Bill": "sign"` or
`"veto"`) and the options ticked on each page of a choice panel (`"Panel": "1,3"`, or page by page: `"Panel": "3|1||2,4"`); every page of a panel and every
bill is photographed. `"load": 4` starts from the newest turn save of the playtest campaign at turn 4 instead of a new campaign (only
saves of that campaign name are loaded), which keeps a run on a late scene short; `"loadFile": "TurnSave_….json"` starts from that save file, whatever its campaign.

`tools/run-headless.sh` never lets a run touch the player's saves: the game runs in a Proton prefix of its own
(`TEST_PREFIX`, default `~/.local/share/modkit/test-prefix`, made by Proton on first use and reused), so every save a
run makes lands there, where Steam Cloud doesn't look. (Runs in the player's own prefix had Steam Cloud upload their
saves; deleted locally, they came back at the player's next start, and Continue loaded a test save.) The test prefix's
save folder starts each run empty (`KEEP_SAVES=1` keeps the previous run's saves, for a run that continues from them)
and holds only what `SEED_SAVES` puts in: a space-separated list of save files, each a path or a file name looked up
in `~/.local/share/modkit/test-fixtures/` (the playtest campaign's turn saves) and then in the player's save folder,
which is only ever read; a 3.1 save's `moddingkit/<save>.json` comes with it. The run checksums the player's save
folder before and after and says whether it is unchanged:

```
SEED_SAVES=TurnSave_14-12-2026_00-55-11.json tools/run-headless.sh 'Playtest finished' 1500   # with "load": 4
SEED_SAVES=TurnSave_01-12-2026_18-16-48.json tools/run-headless.sh 'Playtest finished' 1500   # a 3.1 save, carried over
```

`GAME_LANG=Chinese` (or `Japanese`, `Czech`, `BrazilianPortuguese`) runs the game in that language: the run sets it in
the test prefix's `playersettings.dat` (`tools/test-language.py`, which refuses the player's own prefix) and sets it
back to English afterwards. For research, a file `StoryMods/.localisation-keys` (made in the last hour) makes the
runtime write every text the game localizes to `StoryMods/localisation-keys.txt`; its lines `Language<TAB>key<TAB>text`
put texts into the game's own translation table (which the PC game doesn't ship), and a line `nofix` shows the game's
choice as it would be without the Story Kit's stale-translation fix. A war action `"lose": ["46"]` makes the
enemy take a tile, as `"capture"` makes the player take one. `"pan": "front"` checks the war map camera with real keyboard and mouse input (zoom, screen edge, drag, keys, the view on
the map); at a deployment it then deploys `"deploys"` units one after another (default 3), moving the camera with
the keys between them, and fails if the view moves after a deployment. `"show": "overview:Military/0/Brenas"` opens an Overview page, writes the entries it lists to the transcript, and selects and scrolls to the one whose title holds the text. An action `{"end": true}` ends the story as after the last turn: the epilogue (every line
photographed) and the summary (both pages photographed), and the run stops there. The full list of options is at the
top of `runtime/Playtest.cs`.
