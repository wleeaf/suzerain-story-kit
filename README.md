# Suzerain mod kit (working name)

An open modding kit for Suzerain 4.0 and later:

1. **Runtime**: one MelonLoader mod that loads data-only mods from the game's `Mods` folder into the game's own
   data store (Veins), plus Lua for logic. No game files are shipped, and nothing touches the store, ads or purchases.
2. **Mod format**: versioned JSON in the same shape as the game's own entity data, with a validator.
3. **Editor**: a static, client-side website for writing mods, playtesting conversations in the browser, and exporting
   straight into the game's `Mods` folder.

A fan project, not affiliated with Torpor Games.

Status: investigating how 4.0 stores and runs its story. Notes in `docs/veins-notes.md`.
