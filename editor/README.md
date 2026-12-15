# Story Kit editor

A client-side editor for Suzerain story mods. It runs entirely in the browser: no server, no uploads.

- Guides a new writer through setup (the Suzerain Story Kit: KitLoader and the runtime, then connecting the game), lessons (first a
  step-by-step path through a whole small mod, from naming it to seeing it in the game, then one per kind of content)
  with examples they can add and play, followed beside the editor in a bar at the top of Write (`src/lib/guide.svelte.ts`), writing, and testing in the game.
- Reads `StoryMods/game-index.json`, which the runtime writes from the player's own game.
- Edits conversations (lines, choices, branches, variable changes), variables, and where a conversation sits in the turn schedule.
- Changes the game's own conversations, texts and decrees, from the dialogue indexes the runtime writes
  (`dialogue-index-<story>.json`): the game's script is shown read-only, the writer picks a line and an action, and
  the edits are checked and played on the game's graph with the same engine the runtime uses (`src/lib/edits.ts`).
- Starts a new writer on a simple first screen (name the mod, add a first conversation) until the mod has something in
  it, then "What do you want to make?" on the Write overview; Help has "How do I…" answers.
- Pickers instead of game IDs: the turn and the stats at the top of the screen come first in every value list,
  "Decree signed: …" in rules (it adds a memory item and a game decree edit that sets it, `src/lib/signed.ts`), events
  found by turn ("turn 3"), and a game line found by its words across all conversations of the story.
- Checks the mod as you type and plays a conversation with the game's flow rules.
- Exports a mod folder (zip, or straight into `StoryMods/` in Chromium browsers) with `project.modkit.json` to reopen it,
  from the Write overview or Test in game, which also lists where to find each part of the mod in the game.

```
npm install
npm run dev        # http://localhost:5173
npm run build      # static site in dist/
npm test           # the tests that need no game files; the ones that compile against the game's index are skipped, with a note
node --experimental-strip-types tests/core.test.ts <game-index.json> [out dir]   # all of them (the index: <game>/StoryMods/game-index.json)
MODKIT_DX=<dialogue-index-StoryPack_Rizia.json> npm test -- <game-index.json>   # also compile the sample of every edit
node --experimental-strip-types tests/export-sample.ts <game-index.json> <out dir> [dialogue index]   # with an index: the edits sample
```

Pages are in `src/pages` (hash routes: `#/setup`, `#/learn/<id>`, `#/write/<n>`, `#/test`, `#/help`). Lessons are data
in `src/lib/lessons.ts`; their text names buttons in the editor, so keep both in step when renaming a label.
`npm run dev` and `npm run build` copy the Suzerain Story Kit release zip (`dist/Suzerain-Story-Kit-*.zip` from
`release/build.sh`, or `$STORY_KIT_ZIP`) into `public/downloads/` for the setup page.

`src/lib` holds the parts that do not need a browser: `model.ts` (what a writer edits), `compile.ts` (into the game's
database records), `expr.ts` (the expression language), `preview.ts` (the flow runners: the kit's and the game's), `rules.ts` (the row editors' view of conditions and changes),
`dialogue.ts` (the dialogue index), `edits.ts` (game conversation edits), `script.ts` (a graph as a readable script),
`fingerprint.ts`.

Checking, compiling and saving run in a Web Worker, so a big project (the Zille War is 76 MB, 1,560 items) never stops
the page. `src/lib/sync.svelte.ts` gives each conversation and item an effect of its own that copies only that one
when it changes and sends it to `src/lib/build.worker.ts`; the worker keeps the project in `src/lib/builder.ts`
(frozen parts, so the texts and results worked out from an unchanged part are kept), compiles it a moment after the
last change, saves it in IndexedDB and sends back the problems (`build.out`). Graphs for the preview and the mod's
files for a download are asked for when needed. `compile.ts` and `expr.ts` keep parsed rules and per-rule checks by
their text, so a project compiles again in about 2 s instead of 40.
