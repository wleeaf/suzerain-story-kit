Story mods for the Suzerain Story Kit go here, one folder per mod, each with its
own mod.json (for example StoryMods\zille-war\mod.json). Extracting a story
mod's zip into the game folder puts it in the right place.

Mods made for MelonLoader or BepInEx 6 go here too, as they come: unzip each
into a folder of its own, or drop its DLL in. The kit runs them itself; don't
install MelonLoader or BepInEx.

The kit writes a few files of its own here (game-index.json,
dialogue-index-*.json, war-index.json, load-report.json). They describe your
copy of the game and are rebuilt when needed. load-report.json says what each
story mod loaded, and what it skipped and why.
