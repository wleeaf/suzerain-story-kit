<p align="center">
  <img src="release/nexus/story-kit-page/images/header-2600x744.jpg" alt="Suzerain Story Kit: the loader that plays story mods, and the website that writes them" width="100%">
</p>

<p align="center">
  <a href="https://www.nexusmods.com/suzerain/mods/22?tab=files"><img alt="Latest release" src="https://img.shields.io/github/v/release/wleeaf/suzerain-story-kit?label=release&color=1f6f62"></a>
  <a href="https://www.nexusmods.com/suzerain/mods/22"><img alt="Nexus Mods" src="https://img.shields.io/badge/Nexus%20Mods-download-d98f40"></a>
  <img alt="Suzerain 4.0" src="https://img.shields.io/badge/Suzerain-4.0-3d4a3e">
  <img alt="Windows, Linux, Steam Deck" src="https://img.shields.io/badge/Windows%20%C2%B7%20Linux%20%C2%B7%20Steam%20Deck-555">
  <a href="LICENSE"><img alt="MIT licence" src="https://img.shields.io/badge/licence-MIT-1f6f62"></a>
</p>

Story mods for **Suzerain 4.0**: new conversations, decisions, news, decrees, wars and endings that the game plays as
its own. Players install the kit once; writers make mods in a free website, with no code. When a story needs logic the
editor's rules can't say, a mod can carry C# that the game compiles itself.

## Start here

| I want to… | Go to |
| --- | --- |
| **Play story mods** | **[Suzerain Story Kit on Nexus Mods](https://www.nexusmods.com/suzerain/mods/22)**: the download and the install steps |
| **Make a story mod** | **[storykit.wleeaf.dev](https://storykit.wleeaf.dev)**: the editor, with its Set up page and lessons |
| **Add code to a mod** | **[Code in a story mod](docs/code.md)**, the [examples](examples) and the [template](templates/code-mod) |
| **Play a MelonLoader, BepInEx or SMK mod with the kit** | **[Other loaders' mods](docs/other-mods.md)**: drop it into StoryMods, unchanged |
| **Port a MelonLoader, SMK or BepInEx mod** | **[Porting guide](docs/porting.md)** |
| **Work on the kit** | this repository |

## What's inside

| Path | What it is |
| --- | --- |
| [`runtime/`](runtime) | **ModKit Runtime**: loads each mod in `StoryMods/` into the game's own story database. A mod for [KitLoader](https://github.com/wleeaf/suzerain-kitloader), the kit's loader. |
| [`api/`](api) | **The Story Kit API** (`StoryKit.Api.dll`): what a mod's code calls. Documented in [docs/code.md](docs/code.md). |
| [`editor/`](editor) | **The editor website**: forms, wizards and lessons that write mods. It runs in the browser; nothing is uploaded. |
| [`parts/`](parts) | Code to copy into a mod: chess and draughts for a 3D table ([Tabletop](docs/code.md)). |
| [`examples/`](examples) | Story mods with code: community mods ported to the kit. [`templates/code-mod`](templates/code-mod): a mod to start from. |
| [`tools/`](tools) | The war index, the importer that ported The Zille War, and test helpers. |
| [`release/`](release) | The player zip, its READMEs and the site deploy. |

## Documentation

- [The story mod format](docs/mod-format.md): every file a mod holds, for reading or writing mods by hand
- [Code in a story mod](docs/code.md): the API, how code is compiled and run · [Porting guide](docs/porting.md) · [MelonLoader, BepInEx and SMK mods as they are](docs/other-mods.md)
- [Building, testing and playtests](docs/building.md)
- [The editor](editor/README.md): how it is built, and its wizards
- [Changelog](CHANGELOG.md) · [Release checklist](docs/release.md)

## Licence

MIT ([`LICENSE`](LICENSE)). Story mods made with the kit belong to their authors. The runtime includes NVorbis (MIT);
the website's fonts, IBM Plex Sans and Courier Prime, are under the SIL Open Font License, served from
`editor/public/licenses/`.

<sub>A free fan project, not affiliated with or endorsed by Torpor Games. Suzerain belongs to Torpor Games. This
repository holds no game files and no game data: the kit reads what it needs from the player's own copy of the
game.</sub>
