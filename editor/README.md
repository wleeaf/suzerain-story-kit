# Story Kit editor

A client-side editor for Suzerain story mods. It runs entirely in the browser: no server, no uploads.

- Guides a new writer through setup (MelonLoader, the runtime, connecting the game), ten lessons with
  examples they can add and play, writing, and testing in the game.
- Reads `StoryMods/game-index.json`, which the runtime writes from the player's own game.
- Edits conversations (lines, choices, branches, variable changes), variables, and where a conversation sits in the turn schedule.
- Checks the mod as you type and plays a conversation with the game's flow rules.
- Exports a mod folder (zip, or straight into `StoryMods/` in Chromium browsers) with `project.modkit.json` to reopen it.

```
npm install
npm run dev        # http://localhost:5173
npm run build      # static site in dist/
node --experimental-strip-types tests/core.test.ts <game-index.json> [out dir]
```

Pages are in `src/pages` (hash routes: `#/setup`, `#/learn/<id>`, `#/write/<n>`, `#/test`, `#/help`). Lessons are data
in `src/lib/lessons.ts`; their text names buttons in the editor, so keep both in step when renaming a label.
`npm run dev` and `npm run build` copy the built runtime DLL into `public/downloads/` for the setup page.

`src/lib` holds the parts that do not need a browser: `model.ts` (what a writer edits), `compile.ts` (into the game's
database records), `expr.ts` (the expression language), `preview.ts` (the flow runner), `rules.ts` (the row editors' view of conditions and changes).
