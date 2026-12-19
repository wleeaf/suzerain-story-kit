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
- Exports a mod folder as a zip with `project.modkit.json` to reopen it,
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

## Wizards

The editor's start screen offers tasks that build a mod from a few plain questions: each is a wizard of 3 to 6 steps
that makes ordinary items (the same ones the forms make, compiled the same way) and then opens the result in the
editor, where everything stays editable. A whole wizard run is one undo step.

| Wizard | What it makes |
| --- | --- |
| Rewrite something in the game | a game text edit (news, report, decision, bill, codex, journal, situation, panel words) |
| Add a new conversation | a conversation with its people, first lines, answers, turn and map place |
| Publish a news article | a news item published on a turn, once something is remembered, or by a change |
| Change a game conversation | a game conversation edit (new words, lines after a line, a new answer, a rule, hidden) |
| Change how a decree, decision or bill works | a decree, decision or bill edit (wording, more changes, a new option) |
| A new character who talks to the player | a character (name, role, colour, portrait) and a conversation with them |
| A new decision whose choices change the numbers | a decision whose options change the story's stats, placed in a turn |
| A new turn with its chapter card | a new turn (or a game turn's new card) and a conversation in its first step |
| Add an option to a game menu or panel | a new answer in a game conversation, decision option or choice panel option |
| Change the economy or the starting numbers | memory starts, a resource line, or a game resource line's amount |
| Remember a choice and react to it later | a yes/no memory item set by the choice, and a news article or conversation that needs it |

They work for Sordland, Rizia and The Neutral Lens, from the game index and the records index, and say so when a story
lacks something. The code is in `editor/src/lib/wizards/` (one module per wizard, with the answers it asks for and a
`make…` function) and `editor/src/components/wizard/`; `editor/tests/wizards*.test.ts` checks that each wizard's mod
compiles to the same files as the forms filled in by hand.
