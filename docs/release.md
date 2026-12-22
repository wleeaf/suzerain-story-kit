# Player release

What players download, how it is built, and how it was checked. The first release was the Story Kit 0.1.0 with
The Zille War 2.0.0 as its first story mod; the current one is 0.3.0 with The Zille War 2.0.2. The kit runs on KitLoader only: MelonLoader is retired (2026-12-15) and
nothing is released for it.

## Layout

Two kinds of zip, both extracted straight into the game folder (the folder with `Suzerain.exe`), so the kit and each
story mod ship and update on their own:

```
Suzerain-Story-Kit-<kit version>.zip            the kit: loader, runtime, an empty StoryMods folder
  version.dll                                   KitLoader's proxy (the only file next to Suzerain.exe)
  KitLoader/                                    KitLoader's package (core/, gen/, dotnet/, licenses/, README.txt)
  KitLoader/Mods/ModKit.Runtime.dll             ModKit Runtime
  KitLoader/licenses/ModKit-LICENSE.txt         the kit's MIT licence (modkit LICENSE), next to KitLoader's
  StoryMods/README.txt                          where story mods go
  README - Suzerain Story Kit.txt               install, uninstall, removing MelonLoader / Zille War 3.1 first, disclaimer

Suzerain-The-Zille-War-<mod version>.zip        one story mod
  StoryMods/zille-war/                          mod.json, data/, kit/, images/, project.modkit.json
  README - The Zille War.txt
```

- **One loader variant**: only `version.dll`, with the Proton launch option `WINEDLLOVERRIDES="version=n,b" %command%`
  (the one players of the 3.1 mod already have); a second variant (winhttp.dll) would be one more thing to get wrong.
- **What a story mod zip holds** is exactly what the editor writes into `StoryMods/<id>/`, the editor project
  included, so anyone can open the released mod in the editor.
- **Never shipped**: game files, interop assemblies, and the indexes the runtime writes from the player's game
  (`game-index.json`, `dialogue-index-*.json`, `war-index.json`, `load-report.json`). The Zille War's compiled files
  carry fingerprints and ids of the game's content, never its text (a sample of 3,000 of the game's dialogue lines
  over 80 characters: none appears in the mod's files).
- **Player guides**: `release/README-kit.txt` (Windows, Linux / Steam Deck with the Proton launch option, one
  migration note: "if you have MelonLoader or Zille War 3.1 installed, remove them first", saves, switching off,
  uninstall, licences, the fan-project disclaimer) and `release/README-zille-war.txt` (the Story Kit as a requirement,
  upgrading from 3.1, the story's rights). Nexus page drafts: `release/nexus/`. Plain text with Windows paths, as players read them before extracting.
- **Saves from 3.1** carry over through the mod's "Older saves" item, which reads SuzerainModdingKit's
  `moddingkit/<save>.json` files beside the saves. The guide tells players to keep that folder (the old uninstaller
  said it could go).

## Building

```
release/build.sh            # needs the game closed; writes dist/
```

| input | from |
|---|---|
| KitLoader package | the loader repo's own `tools/package.sh version` (its tree must be clean in what the package is built from) |
| ModKit Runtime | `runtime/` at `KIT_REF` (default HEAD) via `git archive`, against the KitLoader package just built |
| The Zille War | `kit-port/project.modkit.json` at zille-war's `ZILLE_REF` (default `kit-port`), compiled by `release/export-mod.ts` with the editor's compiler (`editor/src/lib` at `KIT_REF`), exactly as the editor writes a mod |
| game index and dialogue index | `INDEX_DIR` (default `<game>/StoryMods`): the runtime writes them at every start with the kit; they pin the game version the mod is compiled for (4.0.0.1.218). Missing: the build stops and says which file and how to get it |
| war index | made by the build from the game's own files with `tools/war-index.py`, in a venv of pinned packages (`tools/war-index-requirements.txt`, set up on first use in `~/.cache/modkit/war-index-venv`). Not the runtime's `war-index.json`: the game writes that only once a Pales war table has opened, and its tiles' defences are that war's |
| interop to compile against | `IL2CPP_DIR`, default `<game>/KitLoader/Interop` (KitLoader generates it at its first start, or `dotnet <game>/KitLoader/core/KitLoader.Core.dll --generate <game>`); missing: the build stops and says so |

Committed sources only (uncommitted editor work never reaches a release). The runtime builds deterministically
(no local paths, no commit hash: see the csproj). Zip entries are sorted, with fixed permissions and the time of the
last commit that changed what is in that zip (`loader/tools/zip_reproducible.py`): the kit zip takes the latest of
KitLoader's package inputs, `runtime/` and the kit's release files; a mod zip takes its project's commit and its
README's. Docs, tests and the editor's UI don't move them, so recording results doesn't change a scanned release.
`dist/<zip>.sha256` lists every file in each zip.

## Before every release

- **GitHub sends players to Nexus.** The install steps live only on the Nexus pages; the zips on GitHub are mirrors. Leave
  install and "extract this zip" steps out of the release notes, and run `release/github-notes.py` after publishing a
  release: it puts the Nexus link at the top of the newest one and marks the others as older versions.
- **Updates are extract-over.** Players update by extracting the new kit zip over the old one (README-kit.txt,
  "Updating"; the editor's Set up notice). Files are replaced, never removed. So never rename or remove a file in
  `KitLoader/Mods`: KitLoader loads every top-level `*.dll` there, and the old one would keep loading beside the new.
  If one has to go, have KitLoader ignore it by name first, in a release before the one that drops it.
- **Bump `KIT_VERSION`** (`editor/src/lib/kitversion.ts`) with `runtime/Plugin.cs` `Version`: the editor tells writers
  whose game index has an older `runtime` stamp to update. Add the release's entry, in plain words, to
  `editor/src/lib/whatsnew.ts`: the Set up notice shows it under "What's new" (a test fails without it).
- **Test the editor in real browsers** before deploying it: Google Chrome and Firefox, the writer's flows end to end
  (Set up, pick the files from the real `StoryMods`, Test in game, download), at 1.35 text scaling and a phone width,
  scrolled to the bottom.

## Release 0.7.0 (2026-12-23)

Mods can move the game's own lines and answers (`move`, [mod-format.md](mod-format.md)); what changed is in
`CHANGELOG.md`. Extracting 0.7.0 over 0.6.3 is a clean update. The Zille War stays at 2.0.4.

Built from modkit 46c8d96, loader b336d42; game index 4.0.0.1.220.

| file | size | sha256 |
|---|---|---|
| Suzerain-Story-Kit-0.7.0.zip | 40,691,674 | 8356a6c5cf0a6d42c6b04d031b5c82eb1cbe5d96a00cd8a7ebb384832f0731cf |
| in the kit: KitLoader/Mods/ModKit.Runtime.dll | | 50ef65699eeebdadadc5a91bac908b31e1f253d53c6b5a80e292d6031e72961f |

VirusTotal (2026-12-22): kit zip 0 / 63, ModKit.Runtime.dll 0 / 68, version.dll 0 / 70 and every other file in the kit 0
detections.

Checks before release: MergeTest `--selftest` 857 passed; the editor suites (with `tests/moves.test.ts`) and `npm run
check` without errors; every script of `editor/tests/e2e` in Google Chrome at 1422 px and Firefox at 390 px, the drag
ones at the other widths too. Random moves of lines and answers in all 362 conversations of the game: about 4,050 tried,
no line lost; the runtime and the editor give the same links for them.

In the game (headless, isolated copy; the player's saves unchanged), from the release zip with The Zille War 2.0.4 and a
test mod with seven moves in Turn01_Start_Coronation: all applied. The scene opens on its second line, then the first; a
line plays in the "Otherwise" of a test that had none; an answer is third in its menu instead of first; a move whose rule
holds is made and one whose rule doesn't isn't.

## Release 0.6.3 and The Zille War 2.0.4 (2026-12-22)

A bug-fix release after a full audit of the kit, the editor and the mod; what changed is in `CHANGELOG.md`, and what
2.0.4 brings back in [zille-port.md](zille-port.md). Extracting 0.6.3 over 0.6.2 is a clean update. The Zille War still
needs only Story Kit 0.3.0 (`requiresKit`).

Built from modkit 8fc28c4, loader b336d42, zille-war 733bbb4; game index 4.0.0.1.220; war index `daf5a28d1c97…`.

| file | size | sha256 |
|---|---|---|
| Suzerain-Story-Kit-0.6.3.zip | 40,687,968 | 438f7e5a7c3bef2f025f1fd8f264705a03c663518728b656bd901f6b76836efc |
| in the kit: KitLoader/Mods/ModKit.Runtime.dll | | 2ae86aa3437a4b55c9795d1260206b7bb004b309a45905d38fb0acf0cf75756f |
| Suzerain-The-Zille-War-2.0.4.zip | 12,684,120 | e5ccb531538a9ac7973d02fa514e1196300d5f26456616f8aceedc165898dc1e |

VirusTotal (2026-12-22): kit zip 0 / 51, ModKit.Runtime.dll 0 / 68, version.dll 0 / 70 and every other file in the kit 0 detections; the mod's
zip 0 / 63.

Checks before release, on main: MergeTest `--selftest` 811 passed; SmkTest 42; ForeignTest 100; CodeTest 99; loader 18;
the 18 editor suites and `npm run check` without errors; `tests/e2e/ui_check.py` and `wizards_check.py` in Google Chrome
and Firefox at 1422 and 390 px. In the game (headless, isolated copies; the player's saves kept `55a2abe296de356e`), all
on the released runtime unless said otherwise:

- The Zille War, turns 4 to 11 from the playtest campaign's saves (an earlier build of 0.6.3): the reworded decisions,
  the crackdown signed with its own button (authority 9 → 6, budget 9 → 7, the destabilisation gone), the restored
  scenes, and a peace game that keeps the game's words.
- A once-only change of a captured tile: runs on the first capture, not when the tile is lost and retaken; goes back with
  Load Last Checkpoint and then runs once more; kept through a save in turn 6 and quiet in Phase III.
- C# mods: values read as written, `await` back on the main thread, an error after an `await` logged, a blocking
  `.Result`; `GameLoaded` and the saved data after a save, a checkpoint and another campaign's save; a failing Harmony
  patch taken back while the kit's own hook on the same method keeps working.
- A campaign saved in the prologue and continued: a mod's turn 1 start runs once, and not again after the next save and
  load.
- A map war in The Neutral Lens, fought and saved: the save holds the war's 99 `RiziaDLC.War_` values and the army's 29,
  and all are the same after loading. The deleted `war-index.json` was written again at start.

Two faults of builds made during the audit were found this way and never shipped: reading `LuaResult.value` closed the
game without a word when a C# mod read a variable, and a mod's turn 1 start was missed when step 1 was over before the
prologue's fade.

## The Zille War 2.0.3 (2026-12-21)

Fixes from players' reports on Nexus (territorial integrity with Zille and Pales won back, the House of Delegates'
lines about Zille, Sordland's bond talks during the war, Hegel after the Zille war and the Heljiland vote, three lost
Turn 4 reports); needs Story Kit 0.6.1 for the war map's cities after Load Last Checkpoint. The war's balance is
2.0.2's: a harder Phase I was tried (anti-air, coastal guns, guard ships) but scripted playtests could not show it fair
on every board, so it waits (variant and scripts kept privately).

Built with `release/build.sh` from modkit v0.6.1 (94a7b5a), loader 296760b and zille-war d01962a; the kit zip that build
makes is byte for byte the released 0.6.1 (`131b7af3…`).

| File | Bytes | sha256 |
|---|---|---|
| Suzerain-The-Zille-War-2.0.3.zip | 12,454,767 | 64f53f98996b050310df3a453d86ccc50443487fd836ba1f1eb0b028aae8c942 |

VirusTotal 0/64. In the game (headless, isolated copy, from the release zips with kit 0.6.1; the player's saves kept
`94e3bc3fe383032a`): the load report names zille-war 2.0.3 with no problems; a war game with Zille liberated and Pales
annexed keeps Territorial Integrity Reclaimed (the same state without the war shows the game's PartiallyRestored); at the
Heljiland vote the King's interruption plays and Valgsland's negotiating power goes −5 → −6; on the war board, after
two Load Last Checkpoint loads, the kit takes the cities' models again (logged for Zille, Nanta, Isor, Auremina and Mave
Nortus) and the screenshots show Nanta's model. Published on GitHub (v2.0.3) and Nexus mods/20 as an update of the 2.0.2
file.

## Release 0.6.2 (2026-12-21)

Map wars in every story: a mod's war on the war map plays in Sordland and The Neutral Lens, the kit laying out Rizia's
war table for them (runtime WarStage); what else changed is in `CHANGELOG.md`. KitLoader is unchanged (0.1.0); only
ModKit.Runtime.dll changes, so extracting over 0.6.1 is a clean update.

Built from modkit c5f23e3, loader 296760b; game index 4.0.0.1.220; war index `daf5a28d1c97…`. The Zille War zip the same
build makes is byte for byte the released 2.0.3 (`64f53f98…`).

| file | size | sha256 |
|---|---|---|
| Suzerain-Story-Kit-0.6.2.zip | 40,675,154 | d9f965f010aa83cf21518edb7b18d7045cd1a95d38a2901c70e956cdcd56c849 |
| in the kit: KitLoader/Mods/ModKit.Runtime.dll | | a7178b876f1140e9bded3474f8e2c7188e5cf19706c267569a9930a3811c36d7 |

VirusTotal (2026-12-21): kit zip 0 / 65 and ModKit.Runtime.dll 0 / 69 (uploaded); every other file 0 detections.

Checks before release, on main: MergeTest `--selftest` 761 passed; SmkTest 36; ForeignTest 83; CodeTest 57; editor
`npm test` 0 failed, `npm run check` 0 errors; the layout, Code page and form e2e suites in Google Chrome and Firefox at
1422 and 390 px; a map war made with the editor in Sordland in both browsers at both widths. In the game (headless,
isolated copy; the player's saves kept `2e75280c5268e035`): from the release zip, a Sordland map war from the
declaration through deployment and four war turns to the report on Sordland's letterhead, the log naming the war table
added; before release, the same in The Neutral Lens, a checkpoint loaded mid-war in Sordland, and a Rizia baseline
with the board, tokens and camera where they were.

## Release 0.6.1 (2026-12-21)

War map fixes for The Zille War 2.0.3, and a collector for translators' interface texts; what changed is in
`CHANGELOG.md`. KitLoader is unchanged (0.1.0). The zip has the same files as 0.6.0 (only ModKit.Runtime.dll changes),
so extracting over 0.6.0 is a clean update.

Built from modkit 920d558, loader 296760b, zille-war 769705e; game index 4.0.0.1.220; war index `daf5a28d1c97…`.

| file | size | sha256 |
|---|---|---|
| Suzerain-Story-Kit-0.6.1.zip | 40,671,534 | 131b7af3c616bba910cd41853668cb0ba24185d376e7147fd1448656c117bf9e |
| in the kit: KitLoader/Mods/ModKit.Runtime.dll | | 1939a5e2fab6f29b5040fd9d6eb0a28d28ef8f4536a41f0a8e92e57de226d943 |

VirusTotal (2026-12-21): kit zip 0 / 65 and ModKit.Runtime.dll 0 / 67 (uploaded); every other file 0 detections.

Checks before release, on main: MergeTest `--selftest` 760 passed; SmkTest 36; ForeignTest 83; CodeTest 57; editor
`npm test` 0 failed, `npm run check` 0 errors; the layout and Code page e2e suites in Google Chrome and Firefox at
1422 px (1.35 scale) and 390 px, all passed, screenshots looked at.

In the game (headless, isolated copy; the player's saves kept `94e3bc3fe383032a`), from the release zips with The
Zille War 2.0.3's build: a scripted Phase I of Operation Northern Crown on the medium board, won ("Zille is in Rizian
hands"); the territorial-integrity, House of Delegates and Heljiland checks of 2.0.3 as on its branch. Earlier, on the
branch: city models present after two Load Last Checkpoint loads (before the fix: shadows only), terrain bonuses of a
mod infantry copy equal to the game's infantry, and the interface-text collector (656 texts on a Sordland turn 3 with a
Turkish test translation, whose letters the game's fonts draw).

## Release 0.6.0 (2026-12-20)

Mods made for MelonLoader, BepInEx 6 and the Suzerain Modding Kit run as they are, from StoryMods: stand-ins for the
three (MIT, written from their public APIs; SMK 2.4's API with its ISC notice), Mono.Cecil retargeting of each mod to
this game's interop names (cached in `StoryMods/.code/foreign`), a Harmony patch guard, patch adapters for 3.1 Pixel
Crushers types, and SMK registrations compiled into story data before the merge; what changed is in `CHANGELOG.md`
and [other-mods.md](other-mods.md). KitLoader is unchanged (0.1.0), and so is `StoryKit.Api.dll`. The zip keeps every
file of 0.5.0 and adds eight (`KitLoader/Mods/libs/StoryKit.Foreign.dll`, `libs/SuzerainModdingKit.dll`,
`libs/compat/{MelonLoader,BepInEx.Core,BepInEx.Unity.IL2CPP,SemanticVersioning,StoryKit.Legacy}.dll`,
`licenses/SuzerainModdingKit-LICENSE.txt`), so extracting over 0.5.0 is a clean update. The Zille War zip is the
released 2.0.2.

Built from modkit 01e1e2e, loader 296760b, zille-war ecfeded; game index 4.0.0.1.220; war index `daf5a28d1c97…`.

| file | size | sha256 |
|---|---|---|
| Suzerain-Story-Kit-0.6.0.zip | 40,660,883 | 6a080a1aa8db9e9f1874a6afd79026f3959925e17bd69246b75393a0470568f0 |
| in the kit: KitLoader/Mods/ModKit.Runtime.dll | 1,070,080 | 1bc731375060c1bcd3f26bd990ce818b808caa5d2e44bf76dac07800f43c31d1 |
| in the kit: KitLoader/Mods/libs/StoryKit.Foreign.dll | 43,520 | 94a7dc1291aa152a4ba066134d8e1a83f22214b8eac86c8ab13e6c3fde767ec3 |
| in the kit: KitLoader/Mods/libs/SuzerainModdingKit.dll | 40,448 | d01294e00d8d7b8a7d84512d331c780513ca5d47c48082345532d155750b6fd9 |
| in the kit: KitLoader/Mods/libs/compat/MelonLoader.dll | 108,032 | 722396bd56c29f443bb4325865dca0075c432397120aec9eb2b382e7eaad4649 |
| in the kit: KitLoader/Mods/libs/compat/BepInEx.Core.dll | 58,368 | 4cd579381170873f55a1f080fe66abfb9938461185ed1fcc9c56d009278d603a |

VirusTotal (2026-12-20): kit zip 0 / 65 (uploaded); ModKit.Runtime.dll, StoryKit.Foreign.dll, the stand-ins
(MelonLoader.dll, BepInEx.Core.dll, SemanticVersioning.dll) 0 / 69 and SuzerainModdingKit.dll 0 / 68 (all uploaded);
BepInEx.Unity.IL2CPP.dll, StoryKit.Legacy.dll and every other DLL in the zip 0 detections (known by hash). The kit
ships no `.exe`.

Checks before release, on main: MergeTest `--selftest` 760 passed; SmkTest 36; ForeignTest 83; CodeTest 57; the
SMK API check (all 91 references of the five SMK mods' DLLs resolve against the facade, and its public surface
matches SMK 2.4's 422 members); editor `npm test` 0 failed, `npm run check` 0 errors; the layout and Code page e2e suites in
Google Chrome and Firefox at 1422 px (1.35 scale) and 390 px, all passed, screenshots looked at (the Set up page's
"Story Kit 0.6.0 is out" and its What's new).

In the game (headless, isolated copies; the player's saves kept `94e3bc3fe383032a`), from the release zips extracted
into the game folder, with the original downloads of eight mods put into StoryMods unchanged (and SMK's own
`SuzerainModdingKit.dll`, which the kit skips), next to The Zille War 2.0.2:
- **Sordland, turn 3:** the menu reads "Suzerain Story Kit 0.6.0 · The Zille War 2.0.2 · 9 other mods"; Unbound's F2
  marked 10 news articles read; Early MFI Loan's decision at Holsord with its two options, the loan taken (budget
  1 → 3, Sollist −4 → −6, the MFI flags); Investigate Everyone 15/15 and Reason About Reforms 12/12 conversation
  edits in the running game; no errors.
- **Rizia, turn 5 → 6:** The Zille War's 75 conversations in the running game; the Speech mod handed all 68 lines of
  Manus and Vina's talk to Windows' speech; no errors.
- **Story mods only** (The Zille War, Early Loan): no other-loader work, Early Loan's decision as before, no errors.
- Per mod, earlier on the branches: Unbound's settings file read and written, the colour-blind palette, F1/F2, skipped
  popups; More Decree Slots' slots from its settings; Better Call Beatrice's summit and the Queen's call; Investigate
  Everyone's turn 8 and 9 investigations; Reason About Reforms' lines with Gloria, Albin and Isabel; a probe SMK mod for
  bills, reports, journal, custom conversations, hooks, events, late fragments, the 3.1 `moddingkit` file and saving.
- Not checked: sound from the Speech mod (headless runs are silent); Windows itself (all runs are under Proton).

## Release 0.5.0 (2026-12-20)

Translations into any language (story, records, menus), right-to-left layout with the kit's own letter joining, mod
fonts, `tools/convert-translation.py`, and textures in `tools/convert-asset-mod.py`; what changed is in
`CHANGELOG.md`. KitLoader is unchanged (0.1.0), and so is `StoryKit.Api.dll`. The zip holds the same files as 0.4.0
(none added or removed), so extracting over 0.4.0 is a clean update. The Zille War zip is the released 2.0.2.

Built from modkit 165773e, loader 296760b, zille-war ecfeded; game index 4.0.0.1.218; war index `cd9a520abf00…`.

| file | size | sha256 |
|---|---|---|
| Suzerain-Story-Kit-0.5.0.zip | 40,459,785 | da68bbe09bb33844eece6af4d4260377d119be18cc6407b6ee847d4639d3d217 |
| in the kit: KitLoader/Mods/ModKit.Runtime.dll | 918,016 | 4dfcdbc124c80a22c4b043e123ef4240b2a9aecb6c46b91653cb8d78f9b76b70 |
| in the kit: KitLoader/Mods/libs/StoryKit.Api.dll | 39,424 | bf5678023aec1318fdadec62258915bbc10334c623cd801626ccc26e94633546 |

VirusTotal (2026-12-20): kit zip 0 / 47 (uploaded; 17 timeouts on the 39 MB zip), ModKit.Runtime.dll 0 / 69,
StoryKit.Api.dll 0 / 69 (both uploaded). The kit ships no `.exe`.

Checks before release, on the translation branch rebased on main: MergeTest `--selftest` 743 passed; CodeTest 57
checks and all six examples compiled against the game; the runtime built with 0 warnings; InteropCheck 1284
references, 0 missing; editor `npm test` 0 failed, `npm run check` 0 errors; the layout and Code page e2e suites in
Google Chrome and Firefox at 1422 px (1.35 scale) and 390 px, all passed, screenshots looked at.

In the game (headless, isolated copies; the player's saves kept `94e3bc3fe383032a`):
- **As a player updates:** the 0.5.0 zip extracted over 0.4.0 with The Zille War 2.0.2, Early Loan and a converted
  Italian translation: ModKit Runtime 0.5.0; the menu, map and panels in Italian; the Zille War menu intact; Early
  Loan's Turn 3 decision gave the loan.
- **Arabic** (a converted pack): story, choices, news, Overview and journal right to left; the player's label "أنت".
- **No translation installed** (unbound, a portrait pack, early-loan): no translation work, no errors, Early Loan as
  before.
- Known limits: map labels drawn from scene textures stay English; an English word in a right-to-left conversation
  label can show reversed (the Arabic packs translate it, so it doesn't show there).

## Release 0.4.0 (2026-12-20)

Code in story mods (the Story Kit API 1, Roslyn in `KitLoader/Mods/libs`), mod settings, pictures that replace the
game's own (portrait packs), and the editor's Code page; what changed is in `CHANGELOG.md`. KitLoader is unchanged
(0.1.0). New files only under `KitLoader/Mods/libs` (Roslyn 4.4, `StoryKit.Api.dll` and its XML docs) and their
licences, so extract-over updates load nothing twice. The Zille War zip is the released 2.0.2 (built again: same bytes).

Built from modkit 0f19794, loader 296760b, zille-war ecfeded; game index 4.0.0.1.218; war index `cd9a520abf00…`.

| file | size | sha256 |
|---|---|---|
| Suzerain-Story-Kit-0.4.0.zip | 40,449,161 | 3b2899cbbea7d2b395e3c1d466fb5d90124daa0b1caba3779f54aa1079b4b29b |
| in the kit: KitLoader/Mods/ModKit.Runtime.dll | 893,952 | 5a0406319fd1a987e91f883c4348a3a3e0a489f0b4efab018a0ba00c713889f1 |
| in the kit: KitLoader/Mods/libs/StoryKit.Api.dll | 39,424 | bf5678023aec1318fdadec62258915bbc10334c623cd801626ccc26e94633546 |

VirusTotal (2026-12-20): kit zip 0 / 53 (uploaded; 13 timeouts on the 39 MB zip), ModKit.Runtime.dll 0 / 68,
StoryKit.Api.dll 0 / 69 (both uploaded); the Roslyn DLLs are Microsoft's, known 0 / 71. The kit ships no `.exe`.

Checks before release, on a clean checkout of 0f19794: MergeTest `--selftest` 697 passed; CodeTest 57 checks and every
example compiled against the game (17 patches fenced in unbound, 2 in more-decree-slots); InteropCheck 1261
references, 0 missing; editor `npm test` 0 failed, `npm run check` 0 errors; the editor's six e2e suites in Google
Chrome and Firefox at 1422 px (1.35 scale) and 390 px, all passed, screenshots looked at.

In the game (headless, isolated copies; the player's saves kept `94e3bc3fe383032a`):
- **As a player updates:** the 0.4.0 zip extracted over a 0.3.0 install with The Zille War 2.0.2: KitLoader loads
  ModKit Runtime 0.4.0; early-loan's code compiled (4.1 s) and its Turn 3 decision opened, "Take" gave the loan with
  the code's effect, the game went on to Turn 4; a converted portrait pack had 366/366 pictures ready.
- **Examples:** early-loan, better-call-beatrice (Rumburg's summit at Turn 9, the Queen's call at Turn 10),
  more-decree-slots (the panel says "up to 6 decrees" with the setting at 6), speech (Wine's partial speech API:
  warnings, still reads), variable-desk (the window over the map, 193 variables for "Budget"), unbound (every feature
  patched, notices on screen), reason-about-reforms (12/12 conversation edits; Gloria, Albin, Isabel recover),
  investigate-everyone (6/6; Turns 7 to 9 through all three investigations).
- **Portrait packs** converted with `tools/convert-asset-mod.py` (Photographic Portraits, Realistic Portraits, Karl
  Greiser's restoration, Suzermoe; the Photographic pack played): the president's layered portrait shows the pack's
  pictures in place, and the log has the replaced character portraits (p_bernard and others) loaded.

## The Zille War 2.0.2 (2026-12-19)

A mod-only release; the kit stays 0.3.0 (the zip on the site is still `601667d6…`). Built with `release/build.sh` from
modkit 001f6de, loader 296760b and zille-war f010f3f; the kit zip that build makes again is not published (its
`README-kit.txt` changed after 0.3.0), and the released one was put back in `dist/`. The editor fixes behind it (the
compiler's order for "before" edits, the importer's pins) went live on the site the same day.

| File | Bytes | sha256 |
|---|---|---|
| Suzerain-The-Zille-War-2.0.2.zip | 12,443,067 | 1a2eb67976d3b668e869dd4925a7842c7006ad00fbbf0f323732b4c97b5ede9e |

Tested headless in an isolated copy of the game on kit 0.1.0: the load report names zille-war 2.0.2 with no problems;
the Turn 5 security meeting plays through Lucita's files, the Palesian lead and the later briefings to the adjourn;
with the Ramiro file spent, Alvarez's Turn 8 visit offers no threat about the bombing. The player's saves kept their
checksum (`94e3bc3fe383032a`). VirusTotal 0/64. Published on GitHub (v2.0.2) and Nexus mods/20 as an update of the
2.0.1 file, which keeps its Story Kit requirement.

## Release 0.3.0 with The Zille War 2.0.1 (2026-12-18)

The first release since 0.1.0 (0.2.0 was never released); what changed is in `CHANGELOG.md`. KitLoader is unchanged:
`version.dll` and every file of `KitLoader/` are byte for byte those of kit 0.1.0 (`247ba7c6…`). Against kit 0.1.0
the zip differs in `KitLoader/Mods/ModKit.Runtime.dll`, the kit README and the new `KitLoader/licenses/NVorbis-LICENSE.txt`.
The Zille War 2.0.1 zip is the one released on 2026-12-18 (built again from this commit: same bytes).

Built from modkit 18c5878, loader 07fed12, zille-war 4756ee6 (kit-port 9b75d77); game index 4.0.0.1.218; war index from
the game's files (`cd9a520abf00…`).

| file | size | sha256 |
|---|---|---|
| Suzerain-Story-Kit-0.3.0.zip | 37,189,160 | 601667d69f2e12f4106bd43f174d9984c7c26676759f5645a93085c838be5a35 |
| Suzerain-The-Zille-War-2.0.1.zip | 12,441,899 | 9c630dfab8170c27751268be2a1848eb88b7440b4737d2b052b9dd95b76f17e4 |
| in the kit: KitLoader/Mods/ModKit.Runtime.dll | 842,752 | 46f3d0c37509f18202f4545cd0941f434db9858971a29ffee2471ee968c52e6b |
| in the kit: version.dll | 66,048 | bf37a82d4bb7836de1b104ae71f88ebaa7201a4c6549414ce425c7ad905de4c1 (unchanged) |

VirusTotal (2026-12-18): kit zip 0 / 65 (uploaded; 2 timeouts), ModKit.Runtime.dll 0 / 69 (uploaded), version.dll 0 / 68
(known), Zille War zip 0 / 64 (uploaded). The kit ships no `.exe`.

Checks before release: editor `npm test` (every suite 0 failed) and `npm run check` (0 errors), MergeTest `--selftest`
683 passed. Headless smoke test (K030) on a reflink copy of the game with the kit files from the zip, The Zille War
2.0.1, The Silent Bell 1.0.1 and a test mod with `"requiresKit": "9.0.0"`: the load report has runtime 0.3.0, both
story mods loaded with no problems, and the test mod refused ("needs Story Kit 9.0.0 or newer … Not loaded"); the main
menu line reads "Suzerain Story Kit 0.3.0 · The Silent Bell 1.0.1 · The Zille War 2.0.1" with "Future Test Mod needs
Story Kit 9.0.0 · update the Story Kit to play it" under it; the playtest campaign's turn 6 Rizia save loaded and the
won war returned Zille to Rizia at turn 7 (ZilleReturn_Success, the map layers, Wehlen hostile with NP -6, kept after a
reload). The player's saves kept their checksum (`94e3bc3fe383032a`). The same Zille War 2.0.1 had passed on the
released kit 0.1.0's runtime (load report clean, the same outcome at turn 7).

## Release 0.1.0 with The Zille War 2.0.0: the war map camera once per phase (2026-12-15)

After each unit deployed, the camera jumped back to the middle tile (player report): the deployment panel is shown
again after every deployment, and the runtime centred the camera on every show. It now centres once per phase.
Details: `docs/zille-port.md`, "After 0.1.0's camera fix". Test runs now run in a Proton prefix of their own, so they
can no longer leak saves into the player's game through Steam Cloud (same section).

Built from modkit f91f04b, zille-war d601226 (adds the fresh-user feedback fixes: menu line in the top-left corner, README points to the website, mod scenes hold the end-turn button, a Music field, the Main menu look type with the Zille War's badge, war-index.json written at the first start, live tab sync, browsable pickers, the news preview, reopening a mod from its zip; before that, on adc1eee: c6fe129, the newspaper lists the turn's newest article on top, the game's
own too; da37b24, map paint pictures kept across map loads; 88dbc4d, war map masks and pictures made in the background,
so starting an operation no longer stalls; the redesigned editor). The Zille War zip now has kit/MainMenuLook.json and needs this runtime or later. Loader 487b880; game index 4.0.0.1.218; war index from the
game's files (`cd9a520abf00…`). Built once for this round; the runtime dll is byte-identical to the one the game agent built from the same commit.

| file | size | sha256 |
|---|---|---|
| Suzerain-Story-Kit-0.1.0.zip | 37,122,134 | d31633add94d9a19043cce8aa4612573c8dda6717d87de591e2d41b1ce63dcb7 |
| Suzerain-The-Zille-War-2.0.0.zip | 12,436,843 | dbb43b9f1aa43d3b4c43c7ac26c0783dad09218f52e32f373364e21f2515c309 |
| in the kit: KitLoader/Mods/ModKit.Runtime.dll | 566,272 | 751a42a135bc63fd6fe9b33c136774607c394f3f8d3f3205fcb704aacaf29319 |
| in the kit: version.dll | 66,048 | 8e11186c95bc254a3b84bb26c57d0ca4c2ce4778f7eabe2abb41cf1fe6a3ae94 (unchanged) |

What changed against the build before: in the kit, ModKit.Runtime.dll only; in the Zille War zip, `kit/MapPaint.json`
and `project.modkit.json`, where the three Kreleck isles paints (`ZilleWar_Paint_IslesBrenas`, `_IslesCrown`,
`_IslesWorld`) have drawn order 1 instead of 0 (the editor had nulled it on opening the project); nothing else in
either zip changed. (Earlier builds of this round were scanned clean too and replaced before release: kit `ba222b1a…9a9d`
(9d36b99), kit `b305f1be…b714` (93d5328/0af5bab; runtime `9cd20780…296f`), kit `5fce6a9b…b227` (816a510; runtime
`d943ddcb…148f`), and the 2.0.0 mod zip `64e110d9…5f8d`.)

VirusTotal (2026-12-15): kit zip 0 / 61 (uploaded; 5 timeouts), ModKit.Runtime.dll 0 / 67 (uploaded; 2 timeouts), Zille War zip
0 / 61 (uploaded; 3 timeouts); loader `docs/av-notes.md`.

In the game (closed), ModKit.Runtime.dll and the Zille War's two changed files were copied over the install; afterwards the game folder matched both zips'
`.sha256` lists. Proof runs, headless on KitLoader in the test prefix (`tools/run-headless.sh`):

| run | runtime | save | result |
|---|---|---|---|
| C | 93d5328 (camera code as released) | playtest campaign, turn 4 (fixture) | first start in the new test prefix: the consent panel declined, then the war. `"recentre": "0.1.0"`: the view jumped after each of 3 deployments (0.25, 0.15, 0.16): FAIL, as meant. As released: 4 deployments, the view stayed each time (moved ≤ 0.002), the keys moved it before each: PASS. Battle turn 1, keys to the front: PASS |
| S2 | 0af5bab | player's 3.1 `ManualSave_28-11-2026_22-23-26` (copy) | loaded with its `moddingkit` carry-over: Authority 5 (+4), Budget 1 (+9), Energy 3 (+0) on the HUD, as in 3.1; at step 7 the same |
| S1 | 0af5bab | player's kit `Autosave_15-12-2026_11-06-44` (copy) | Authority 2 (+8), Budget 5 (+2), Energy 3 (-1) on the HUD, each war line once; phase I played by ending turns (Dapalle lost); turn 5: Authority 5 (+4), Budget 7 (+2), Energy 2: every change accounted for (`docs/zille-port.md`). Camera: the view stayed after 3 deployments; the harness's key and click tests failed on its own pointer (fixed in 816a510/adc1eee) |
| S3 | 816a510 | as S1 | 0.1.0 mode: jumped 3 times: FAIL, as meant; as released: 4 deployments, stayed each time, keys PASS; battle turn 1: PASS; the new click test asked the game's hover with no unit chosen (fixed in adc1eee) |
| S4 | adc1eee (this release) | as S1 | 0.1.0 mode: jumped after each of 3 deployments (0.25, 0.14, 0.15): FAIL, as meant (its click test failed too: the view jumped when a unit was chosen). As released: click test PASS (the game hovers Tile_80 with the pointer on it), 4 deployments, the view stayed each time (moved ≤ 0.003), the keys moved it before each: PASS; battle turn 1, keys to the front: PASS |

In every run the player's save folder had the same sha256 for every file before the run and 60 s after the game
exited (`…005d7caa87783310`), Steam's `remotecache.vdf` for the game was unchanged, and the run's saves stayed in
the test prefix. The game folder was left on KitLoader with this build, without `StoryMods/playtest` or
`.playtest.json`. Evidence: the session's scratch folder `m11/`.

## Release 0.1.0 with The Zille War 2.0.0: war map camera fix and the main-menu line (2026-12-15)

The camera could not move on the war map's deployment (player report; the scroller kept following the middle tile, so
the front tiles were out of reach and the war was blocked), the mod map's camera bounds let the view slide off the
picture, and the main menu now shows the kit and its story mods. Details: `docs/zille-port.md`, "After 2.0.0".

Built from modkit 3b2cd76, loader 2e93c1b, zille-war kit-port a35c6c0; game index 4.0.0.1.218; war index from the
game's files (`cd9a520abf00…`). Built once for this round; the runtime dll is byte-identical to the one the game agent built from the same commit.

| file | size | sha256 |
|---|---|---|
| Suzerain-Story-Kit-0.1.0.zip | 37,097,032 | 63feebcfb698e7f4a435875946511ef038f1b9d7b2d6692a86ca1bf4ed0fab3a |
| Suzerain-The-Zille-War-2.0.0.zip | 12,436,453 | 64e110d991098ac6422fd9a5ea0a17f82ab18c595b4c248d0b557734f1825f8d (unchanged) |
| in the kit: KitLoader/Mods/ModKit.Runtime.dll | 505,856 | df0e1c2bc78ebf618aca7a031558c3954f68fc36e88b4bdfedd58ae5e0f3508a |
| in the kit: version.dll | 66,048 | 8e11186c95bc254a3b84bb26c57d0ca4c2ce4778f7eabe2abb41cf1fe6a3ae94 (unchanged) |

What changed against the build before: ModKit.Runtime.dll and `README - Suzerain Story Kit.txt` (it describes the
menu line); every other file of both zips has the bytes of the build before.

VirusTotal (2026-12-15): kit zip 0 / 66 (uploaded; 1 timeout), ModKit.Runtime.dll 0 / 68 (uploaded), Zille War zip
0 / 65 (known, the same file as before); loader `docs/av-notes.md`.

In the game (closed), the two changed files were copied over the install; afterwards the game folder matched both
zips' `.sha256` lists. Proof runs on KitLoader: see `docs/zille-port.md` (camera checks G, final run R below).

| run | what | result |
|---|---|---|
| R | the release build as installed: the main menu, then the playtest campaign's turn 4 save to Operation Northern Crown's deployment (checks `deploy1-0` with the camera centred as 2.0.0 did, `deploy1-1` as the runtime does now, `turn1-2` on phase 1's first turn) | menu line "Suzerain Story Kit 0.1.0 · The Zille War 2.0.0" under the menu panel, right-aligned with the version line (1280x720 screenshot); 2.0.0's centring: edge, drag and keys move nothing, the front tile never comes into view (FAIL, as players saw); now: wheel, edge 0.225, right-button drag 0.036, D 0.121, front tile Tile_80 in view, Infantry deployed onto it by a click there, "War: deployed 13 unit(s)", phase 1 turn 1; turn 1: edge, drag, keys and zoom PASS, then turn 2; no warning or error in the log; game peak 3.4 GB |

## Release 0.1.0 with The Zille War 2.0.0, KitLoader only (2026-12-15)

MelonLoader retired: the runtime has no MelonLoader build any more, the guides and the editor say the kit needs the
Suzerain Story Kit (KitLoader), with one migration note ("if you have MelonLoader or Zille War 3.1 installed, remove
them first"). The kit's code is MIT-licensed (`LICENSE`, shipped as `KitLoader/licenses/ModKit-LICENSE.txt`); The
Zille War's story text, art and data stay the author's (its README, "Rights"). The Zille War is 2.0.0.

Built from modkit 5aa19f6, loader 9deb41a, zille-war kit-port a35c6c0; game index 4.0.0.1.218; war index from the
game's files (`cd9a520abf00…`); compiled against `<game>/KitLoader/Interop`. Built twice: same bytes (both zips and
both `.sha256` lists).

| file | size | sha256 |
|---|---|---|
| Suzerain-Story-Kit-0.1.0.zip | 37,080,807 | a9c96c1e0f50809960e1ad83a5f4d05eada9cc7fe7b84199426dad46c5aefdb9 |
| Suzerain-The-Zille-War-2.0.0.zip | 12,436,453 | 64e110d991098ac6422fd9a5ea0a17f82ab18c595b4c248d0b557734f1825f8d |
| in the kit: KitLoader/Mods/ModKit.Runtime.dll | 470,016 | 290e8ccee8915befe559c385244a8317ae58a52d418e0e540d2109e834b2dcf3 |
| in the kit: version.dll | 66,048 | 8e11186c95bc254a3b84bb26c57d0ca4c2ce4778f7eabe2abb41cf1fe6a3ae94 |

What changed against the build before: `version.dll` (KitLoader's release epoch moved with its INSTALL.txt, so the
PE timestamp did), ModKit.Runtime.dll (the MelonLoader "already patched" guard removed), `KitLoader/README.txt`,
the kit README, the new licence file; in the mod zip the README, `mod.json` and `project.modkit.json` (version
2.0.0). Every other file has the bytes of the build before.

VirusTotal (2026-12-15, all uploaded): kit zip 0 / 65 (1 timeout), Zille War zip 0 / 65, KitLoader's own package zip
(`cafb085f…64d3`) 0 / 65 (1 timeout), version.dll 0 / 67 (1 timeout), ModKit.Runtime.dll 0 / 69; the other 35 PE
files of the kit (KitLoader.Core/Api/Unity/InteropGen, the Win32Shim and the third-party DLLs) known to VirusTotal,
0 detections each; `dotnet/` unchanged (Microsoft's files). Details: loader `docs/av-notes.md`.

In the game, on KitLoader (MelonLoader's files are out of the game folder): `game-test.sh player-install` would move
the installed KitLoader (with its generated Interop) and StoryMods aside, so the build's files were copied over the
install instead (game closed): version.dll, `KitLoader/README.txt`, `KitLoader/licenses/ModKit-LICENSE.txt`,
`KitLoader/Mods/ModKit.Runtime.dll`, the READMEs and `StoryMods/zille-war`; afterwards the game folder matched both
zips' `.sha256` lists.

| run | what | result |
|---|---|---|
| K1 | headless start (`tools/run-headless.sh`) | load report after 36 s; 15/15 KitLoader milestones; `zille-war 2.0.0`: 38 files, 1484/1484 conversation edits; no warning or error |
| K2 | the zille4 campaign's turn 6 save from Zille War 1.5.0 on 3.1 (Z3s: turn 6 step 2 news and the codex's war entry, then on until the time limit, turn 9) | 3.1 save carried over (438 old values); first 60 transcript lines identical to R3's; all 34 watched values identical to R3's; Royal Herald and the codex entry with its map on screen; no warning or error; game peak 3.3 GB |

## Release 0.1.0, rebuilt after stage 14 (2026-12-15)

Built from modkit 21a74c4, loader 9d359e2 (the same KitLoader package inputs as 04d32d9), zille-war kit-port f8d4afe;
game index 4.0.0.1.218; the war index made by the build from the game's files (`cd9a520abf00…`). Built three times,
the third with an index folder that holds no `war-index.json`: same bytes each time.

| file | size | sha256 |
|---|---|---|
| Suzerain-Story-Kit-0.1.0.zip | 37,080,375 | 1bd50cfdce98652107a0f8a7f9210b61d6d1d39961983f2b16935713f14de059 |
| Suzerain-The-Zille-War-1.5.0-kit.zip | 12,436,143 | d5c96502defd80b7b919f22c43d1988a5e5b5339713268f83564df54e16558cf |
| in the kit: KitLoader/Mods/ModKit.Runtime.dll | 470,528 | 1137f2a427ad5cfba41db95f8eeb5cfd4102482d7c1fe4f19987e082a97ad1e4 |
| in the kit: version.dll | 66,048 | f3f13cdaf4cc15d8e3d9a1c5acf79f8ef376fd40781d78afbc399ff7d2915244 (unchanged) |

Every other file of `KitLoader/` is the one scanned for the first build below. VirusTotal (2026-12-15): kit zip 0 / 67,
Zille War zip 0 / 65, ModKit.Runtime.dll 0 / 69 (all three uploaded), version.dll 0 / 69 (known); loader
`docs/av-notes.md`. What changed is in `docs/zille-port.md`, stage 14; the in-game proof ran on MelonLoader (runs
P1-P3 there), and the paints' four warnings after Phase III are gone.

## Release 0.1.0 (2026-12-14)

Built from modkit e0567a4, loader 04d32d9, zille-war kit-port 223daf0; game index 4.0.0.1.218. Built three times
(twice against MelonLoader's interop set, once against KitLoader's): same bytes each time.

| file | size | sha256 |
|---|---|---|
| Suzerain-Story-Kit-0.1.0.zip | 37,078,256 | 2bc0aed556d676c08ea84ff808cbf5dcfece9d0fb984358792109292e459491b |
| Suzerain-The-Zille-War-1.5.0-kit.zip | 12,071,923 | 0284dab321d4bf9b4d7a703e145acbefa9cbff79ac7cfba37d23fa6bd758983c |
| in the kit: KitLoader/Mods/ModKit.Runtime.dll | 465,408 | 979ce5fe75098e06d3f1b6631e18e32044212d4fa47850853080086fcc9e0b46 |
| in the kit: version.dll | 66,048 | f3f13cdaf4cc15d8e3d9a1c5acf79f8ef376fd40781d78afbc399ff7d2915244 |

The kit's `version.dll` and `KitLoader/` are byte for byte KitLoader's own release zip of loader 04d32d9
(`c19502450a34…d364`). VirusTotal results: loader `docs/av-notes.md`, "Story Kit release 0.1.0".

Two build fixes came out of this release, both so the same source gives the same file whichever interop set it is
compiled against: ModKit.Runtime and KitLoader.Unity are built without a PDB (a PDB records the MVID of every
referenced assembly, and each machine generates its own interop set). The IL is unchanged.

### In-game test, as a player installs it

`loader/tools/game-test.sh player-install <zips>` moves MelonLoader's files (version.dll, MelonLoader, Mods,
Mods_disabled, Plugins, UserData, UserLibs) and the old StoryMods aside, then extracts the two release zips into the
game folder; `rollback` removes the release's files, puts everything back and compares the whole game folder with a
listing taken before (names, sizes, times, sha256 outside Suzerain_Data). Runs headless through
`tools/run-headless.sh` (save snapshots, 6-7 GB cap, started only with 8 GB available, watchdog at 1.5 GB).

| run | release | what | result |
|---|---|---|---|
| R0 | first build | first start on a clean folder | interop made in 30 s, start-up 49.7 s, launch to load report 90 s; 15/15 KitLoader milestones; `zille-war 1.5.0-kit`: 38/38 files merged, 1484/1484 conversation edits; load report: no missing, refused or unchanged item; the indexes written match the ones the mod was compiled from |
| R1 | first build | the zille4 campaign's turn 6 save from Zille War 1.5.0 on 3.1 (playtest Z8: carried over, War Council 3, the calls, Phase III on the war map, news after it) | 3.1 save carried over (438 old values, 102 records shown); same transcript as MelonLoader's Z8 except the map battle's dice (camera positions, which town falls when) |
| R3 | first build | the same 3.1 save: turn 6 step 2 news and the codex's war entry, then on to turn 9 | first 60 lines identical to MelonLoader's Z3; carried-over values identical (war declared, 2 phases, aims, Zille and Nanta held); the Royal Herald's war stories and the codex entry with its map picture on screen; no warning or error in the log |
| R2 | first build | the playtest campaign's turn 5 kit save (P1b: news, codex, a decree) | transcript identical to MelonLoader's G1, all 19 watched values identical |
| R4 | final | first start on a clean folder | 15/15 milestones, 38/38 files, 1484/1484 edits, clean load report |
| R5 | final | P1b | transcript identical to MelonLoader's G1, no warning or error |
| R6 | final | Z8 (3.1 war save, Phase III on the map) | as R1: same story, the battle's dice differ |

Memory: the game played at 2.6-3.3 GB, 3.8 GB peak on a first start (interop generation).
Warnings: only the 4 known map-paint lines after Phase III (`MapLayer_Zille_Brenas` / `MapLayer_Zille_OwnState` not
on the map; the same on MelonLoader) and Il2CppInterop's "no unstripping" on a first start.
Rollback after both rounds: the folder matched its listing, MelonLoader's version.dll `0ce7a4e5…a929` byte for byte.
