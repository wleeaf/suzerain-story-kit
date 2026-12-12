# Story Kit editor

A client-side editor for Suzerain story mods. It runs entirely in the browser: no server, no uploads.

- Reads `StoryMods/.kit/game-index.json`, which the runtime writes from the player's own game.
- Edits conversations (lines, choices, branches, variable changes), variables, and where a conversation sits in the turn schedule.
- Checks the mod as you type and plays a conversation with the game's flow rules.
- Exports a mod folder (zip, or straight into `StoryMods/` in Chromium browsers) with `project.modkit.json` to reopen it.

```
npm install
npm run dev        # http://localhost:5173
npm run build      # static site in dist/
node --experimental-strip-types tests/core.test.ts <game-index.json> [out dir]
```

`src/lib` holds the parts that do not need a browser: `model.ts` (what a writer edits), `compile.ts` (into the game's
database records), `expr.ts` (the expression language), `preview.ts` (the flow runner).
