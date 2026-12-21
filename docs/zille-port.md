# Porting the Zille War to the Story Kit

Milestone 6 rebuilds the Zille War from the kit's standard content types. The 3.1 mod has 114 C# files. It was built with
Suzerain Modding Kit 2.4 and Pixel Crushers, so it does not run on 4.0. The port turns the whole mod into an ordinary kit
project that anyone can open and edit in the editor. The feature numbers (F1–F34) are those of
[zille-inventory.md](zille-inventory.md).

This page covers stages 1 to 5:

- the plan;
- the importer, `tools/zille-import/`;
- the first slice, proven in the game;
- the kit gaps closed in stage 2 (shared sections, if/else in changes, text built from state, the project in
  IndexedDB, facts) and the second slice;
- the kit gaps closed in stage 3 (facts that keep texts and numbers, conversations that come up again, landings) and
  the third slice: the War Council and Phases II and III.
- stage 4: the supply war, the calls and the foreign attitudes;
- stage 5: the dispatch that changes with play (texts made of parts, written once; the phase's war facts) and the
  decrees and lasting modifiers.

## The importer

```
node --experimental-strip-types tools/zille-import/import.ts <zille-war repo> <out dir>
     [--index game-index.json] [--dialogue dialogue-index-StoryPack_Rizia.json] [--war war-index.json] [--db31 db31.json]
```

It takes 4 to 7 minutes and about 1 GB of heap; run it under a memory cap (`systemd-run --user --scope -p MemoryMax=2G`).
It prints each stage's time and heap on stderr. With `TRDEBUG=<text>` in the environment it also prints where the translator gave up on each item whose
name holds the text.

The importer writes three things:

- `project.modkit.json`, the file the editor opens;
- `report.json` and `report.md`, which list what was converted, what was mapped by hand, what was not converted, the
  reference measurements and the compile check;
- `map/`, the composed war map picture and its traced tiles.

Its output belongs in `zille-war/kit-port/`, outside the kit repo. The same inputs give the same project byte for byte. Ids
are derived from where a thing sits in the project, never drawn at random, and the map tracing is deterministic.

The importer does not hand-copy the mod's content. It reads the content the way the mod built it.

**`cs.ts` and `interp.ts`** parse a subset of C# and interpret it.

- They parse all 114 files: 168 classes and 3,016 members, with none skipped.
- They run `Core.OnInitializeMelon` with the Suzerain Modding Kit and Talk layers replaced by recorders, so the mod's own
  `Talk.cs` builds every conversation as it did on 3.1.
- Every `Vanilla.*` edit, variable registration and conversation injection is recorded with its file and line.
- Coverage: 187 injections, 7,540 dialogue nodes, 958 variable registrations and 1,462 edits of the game's content.
- Only 37 statements are skipped. All of them are run-time plumbing: game event handlers, Harmony reflection, file paths
  and developer keys.
- The same interpreter runs the mod's planning code to set up war boards (`Plan`, `Garrison`, `DefenceType`) and to write
  the General Staff dispatch (`AfterAction.FullReport`).

**How far the structurer gets on the whole mod.** Run over all 19 of the mod's own conversations (4,008 of the 7,540
nodes, 2,230 of them the War Council's; the rest are injected into game conversations, which are edits rather than
block trees), with a 2 GB cap and no game running, **all 19 fit**: 395 MB resident, 265 MB of heap, 1.5 s.

- A node that two paths reach is written once, as a section, and every path continues at it ("Continue at", gap 9).
  The War Council comes out at 59 sections and 700 KB; Alvarez's call at 26 sections and 126 KB (14.7 MB of copies in
  stage 1); the treaty at 27 sections and 159 KB (2.9 MB).
- 7 conversations come out clean: the road to war, the balcony speech, the council after Konstantium, the homecoming,
  the Turn 8 Smolak call, the treaty and the victory parade.
- The other 12 have 84 problems between them: 72 are Pixel Crushers sequences (`PlaySceneMusic` and camera cues, gap
  6), 5 compare with `nil`, and 7 are notes that a rule reads the strength meter before it is set.
- The `if` inside instructions (gap 5) is gone from the problems: it is written as an "if … then" change.

**Other modules:**

| Module | What it does |
|---|---|
| `structure.ts` | Turns a 3.1 dialogue graph into the kit's block tree. It follows the Pixel Crushers rules: the first valid non-player child, else a menu of the valid player children, else the end. Branches join at post-dominators. A menu that options loop back to becomes a question menu, and an italic option becomes an action option. |
| `lua.ts` | Turns 3.1 Lua into the kit's expressions. `Variable["X"]` becomes `X`, `~=` becomes `!=`, `X = (X or 0) + n` becomes `X += n`, and `PlayLoopedMusic` becomes `PlayMusic`. It reports what it cannot express. |
| `refs.ts` | Measures every reference the mod makes to the game (next section). |
| `scenes.ts` | Finds every scene the mod adds at run time, with its title, place and kind. |
| `board.ts` | Builds the Phase I board. |
| `dispatch.ts` | Reads the after-action dispatch's sentences from the 3.1 methods for every combination they branch on, and writes each phase's report as a text made of parts with the facts its values come from. |
| `vars.ts` | Infers the memory item types. |
| `vanilla.ts` | Ports 3.1's patches to the game's own conversations as game conversation edits, one item per 3.1 conversation, every edit behind the item's "only while the war was declared" rule (slice 8). It checks every edit against the game by compiling them, and lists the ones that don't fit with the reason. |
| `map.py` | Composes the war map picture and traces the tiles. |

The importer needs one private input, `db31.json` (`db31.py`). It is a compact form of the 3.1 game's dialogue database and
is used only to find 3.1 entry ids on 4.0. It holds game text, so it lives in `lab/zille-port/` and never in either repo.
Without it, the importer reports the edits that need it as not converted.

## How 3.1 references map onto 4.0

The 3.1 mod points at the game's content in four ways:

- by dialogue entry id inside a conversation, such as `Rizia/Turn 4/FPnT_ANSouthMerkopa` entry 334;
- by articy id;
- by name, for conversations, variables, characters and records;
- by Lua function.

The 3.1 database carries every entry's articy id, and on 4.0 that id is the node id. So an entry reference goes from the 3.1
entry id to the articy id to the 4.0 node. A node is then edited by its id and fingerprint, as every kit conversation edit
is.

| Reference | Count | Resolve on 4.0 | How |
|---|---:|---:|---|
| Dialogue entries | 1,957 | 100% | 1,951 by articy id with the text unchanged; 1 by articy id with the text changed since 3.1; 5 dialogue pins (3.1 entries that are the start and end pins on 4.0) |
| Articy ids written directly | 5 | 100% | node id |
| Conversations | 104 | 100% | dialogue path, root articy id, or the articy id of a nested container (4.0 renamed some containers) |
| Variables in conditions and scripts | 226 | 100% | by name |
| Speakers | 35 | 100% | by `CharacterData` name; no renames were needed |
| Records the mod gates or hides (fragments, news, reports, instructions) | 105 | 100% | by name |
| Lua functions | 12 | 100% | 11 by name; `PlayLoopedMusic` (24 uses) becomes `PlayMusic(intro, loop)` |
| **All dialogue-level references** | **2,432** | **100%** | |
| Variable names anywhere in the C# | 354 | 98.6% | The 5 misses are string-concatenation prefixes, not variables |
| Record-like names anywhere in the C# | 531 | 88.5% | The 61 misses are the mod's own new `Rizia_*_Modifier_*` records, plus one music asset name |

Neither text fingerprints nor speaker matching was needed as a fallback. A manual list would only be needed if a later game
update moves nodes, and kit edits already report that kind of drift in the load report.

## Feature map

Routes:

- **Automatic**: the importer converts it from the 3.1 source.
- **Hand**: the content converts, but when or how it is used was C# logic and is restated by hand. The report lists each
  case with the 3.1 source line.
- **Gap**: the kit cannot express it yet.
- **Dropped**: 4.0 or the kit makes it unnecessary.

| F | Feature | Becomes in the kit | Route |
|---|---|---|---|
| F1 | Declaration and the roads to war | Conversations: the road to war after Konstantium, the balcony speech and the homecoming. Conversation edits: the AN branch, the King's reply flags and the declaration script. Memory items. | Automatic content; hand placement (C# `OnStep` offered the scenes). **Done: road to war and balcony in slice 1, the AN branch and the homecoming in slice 2.** |
| F2 | War state, outcome words, relation lock | Memory items; a facts item that keeps the derived flags; foreign relation (relation lock) | Hand. The flags were recomputed in C# each step. **Done in slice 2** (outcome words come with Phase III). |
| F3 | Campaign definition: one operation, three phases | War operation with three phases, objectives, a win rule, an ends-early rule and loss counters | Hand. The objective order is chosen at run time: the council's facts pick the first aim not taken. **Done in slice 3.** |
| F4 | Operation build on the war engine | War operation board: tile setups, supply lines, cities, layouts | Automatic. The mod's planning code runs in the importer. Phases II and III depend on the front, which the game's snapshot carries over (F7). |
| F5 | Custom war map | War map with its picture and 134 tiles (outlines traced from the 3.1 masks, neighbours from `zille_tiles.json`) | Automatic. **Done.** |
| F6 | Garrison and the strength meter | Board layouts, one per strength tier, picked by rules on `ZilleWar.War_Zille_Strength` | Automatic. **Done for Phase I.** |
| F7 | Front carry-over between phases | The game's own resume of a multi-phase operation; Wehlen's landings as war events | **Done in slice 3** (landings: gap 4, closed). |
| F8 | The War Council | A conversation that comes up three times, and facts for what it talks about | **Done in slice 3.** Its texts were all written with Talk; the values they branch on are facts. |
| F9 | Delegating to the General Staff (auto-resolve) | War operation: settled without the war map | Automatic content (the 3.1 model's forces, fit and garrison as facts and the operation's settle form); closed in stage 6 |
| F10 | After-action dispatch and result reports | Reports (win and lose) | Partial: the dispatch is written for fixed outcomes. Gap (big): text that changes with the phase played. **Every phase: its aim taken or missed, a version per aim it can have (slice 3).** |
| F11 | City capture and loss events | War events (capture) opening decisions with options and effects | Automatic, from the `CityEvents` tables. **Done in slice 2.** |
| F12 | Supply war levers | Memory items, decisions and conversations, news, auto-run rules | Hand (rules); content automatic. **Levers, their per-turn costs (routines) and what the council and the landings read: done in slice 4.** Lever news and the resource-panel lines come with slices 5 and 6. |
| F13 | Calls and the call scheduler | Conversations placed per turn with rules; scene order | Hand. A routine settles each turn's calls as it begins (Beatrice, Alvarez, at most two other voices); scene orders keep the scheduler's tiers. **Done in slice 4** (Alvarez's post-war call comes with slice 5). |
| F14 | Call contents | Conversations | Automatic (Talk). **Done in slice 4**, with their music. |
| F15 | Foreign attitudes and grudges | Foreign relations, memory items, rules | Hand. **Valgsland and Lespia done in slice 4.** |
| F16 | Reactions inside other conversations | Game conversation edits | Automatic (articy anchors) |
| F17 | 50 new Royal Decrees | Decrees with approvals, resource lines and lasting changes | Automatic from the C# tables, through the interpreter |
| F18 | About 78 vanilla decree edits | Game edits of decree records (fingerprinted) | Automatic |
| F19 | HUD lines, recompute rows, Overview cards | Resource lines, lasting changes, situations | Hand and automatic |
| F20 | The peace treaty | Conversations, choice panel, conversation edits | Automatic content. Gap check needed: the vanilla negotiation panel. |
| F21 | Endings, consequences, victory scenes | Ending, conversations, memory items, rules | Hand |
| F22 | About 95 news keys | News articles | Automatic: a text that changes with the war is a text made of parts, written once when it is published (stage 6). The phase coverage is open (slice 6 in detail) |
| F23 | About 110 reports on map tokens | Reports | Same as F22 |
| F24 | Vanilla text overrides | Text edits of game records ("while a rule holds") | Automatic |
| F25 | Codex | Codex entries and codex edits | Automatic, texts made of parts kept up to date; the entries that tell the phases (the war's history, Auremina, Isor) are open |
| F26 | The national map: divided Zille, badges, tokens, isles | Map place statuses, token subtitles, places | Partial. Gap (big): painting part of a region. |
| F27 | Vanilla conversation patches (about 120 conversations) | Game conversation edits | Automatic. Every anchor resolves (table above). |
| F28 | New conversations (about 25) | Conversations | Automatic (structure); placement by hand |
| F29 | War facts | Memory items and auto-run rules | Hand |
| F30 | Scene order within a step | Scene order (after, before, holds the war table, holds the turn's end) | Hand, from the scheduler's tiers. **Done for the calls and the council in slice 4.** |
| F31 | Save and load handling | None needed: kit content is part of the game's own database and saves with it | Dropped |
| F32 | Expression plumbing (Lua exposure, `LuaFix`) | None needed: 4.0 expressions read mod variables directly | Dropped |
| F33 | Diagnostics and self-test | The kit's playtest driver and load report | Dropped |
| F34 | Main menu badge, packaging | `mod.json` name and version | Dropped. The badge is not needed. |

Totals:

| Route | Count | Features |
|---|---:|---|
| Automatic | 12 | F4, F5, F6, F11, F14, F16, F17, F18, F24, F27, F28, plus F22 and F23 where the text is fixed |
| Automatic content, hand-mapped use | 11 | F1, F2, F3, F9, F12, F13, F15, F19, F21, F29, F30 |
| Partly blocked by a gap | 7 | F7, F8, F10, F20, F22/F23 (the phase coverage), F25 (the phase history), F26 |
| Dropped | 4 | F31, F32, F33, F34 |

## Gaps in the kit

### Fixed in stage 1

- **Action options**: a choice option can now be said by the story's italic player (`Player_Romus_Italic`), in mod
  conversations and in options added to game conversations (`$action`). The 3.1 mod has many action options; the balcony
  speech alone has 14.
- **Item-made memory in rules**: rules now know the memory items a mod's own items make, such as a city's "taken" flag. The
  win rule's yes/no value was shown blank.
- **Placement chains on the test page**: the test page now describes a scene placed after another scene of the mod. It
  used to say "not placed".
- **Outlines off the picture**: an outline past the picture's edge is now an editor error. The runtime drops such a tile;
  the editor used to accept it. `map.py` clamps the tracing.
- **`MergeTest --war-check` on a mod's own map**: it now builds operations on a mod's own war map. It used to check them
  against the Pales map.
- **Long anchors**: long anchor lines in conversation edits wrap.
- **Pales tiles counted twice on a mod map** (runtime). The game's tile manager collects inactive tiles as well and
  switches on every tile whose name the operation includes. A Pales tile named like a mod tile (`Tile_12`) came back as
  a second, invisible tile: an empty front tile, so the war HUD took no input after deployment and the phase never
  started. Hidden Pales tiles are now renamed while a mod map is on the table, and named back for a Pales war. This
  showed up only with this port: earlier test maps didn't share tile names with Pales.
- **The playtest driver says why a war waits** (runtime). After a minute with no player turn, it photographs the board
  and writes the war flow's state, whether the HUD takes input and which front tiles have no unit. It writes the same if
  the deployment panel stays up after "begin".

### Closed in stage 2

- **Gap 9, shared sections in a conversation** (c1eeea7). A conversation can hold sections: blocks written once, with a
  name, that any place in the conversation continues at ("Continue at"). They compile behind a hub, so loops work, and
  the game's node graph keeps them shared instead of copied. The lines an edit adds to a game conversation can have
  sections too, and can continue at a line of the game's conversation (`links`, fingerprinted like anchors). An edit can
  add one option to the menus after several lines (`after` and `also`), as the 3.1 AN branch did on three menus.
  `migrateMod` gives older projects empty section lists. The structurer makes a section of every node two paths reach.
- **Gap 5, if/else in changes** (a2d0306). A change list can hold "if … then … otherwise if … otherwise" rows with their
  own changes. The preview runs them. The compiler writes a list that holds one as MoonSharp Lua (`Variable["…"]`,
  `not`, `~=`, enum members as strings), which the game runs as it is. `lua.ts` translates 3.1 `if` blocks into them.
- **Gap 1, text built from state** (03dd872). A text can show memory values (`{Set.Name}`, checked by the compiler).
  A long text of an item can have versions, each shown while its rule holds. The compiler keeps the text in a memory
  item that a conditional instruction rewrites every step and scene. This covers sentences chosen by rules; it does
  not yet assemble the War Council's 400 sentences, which slice 3 will measure.
- **Gap 7, project size** (8362072). The project is kept in IndexedDB. A project an older editor left in
  `localStorage` moves there: written, read back, then removed. `localStorage` is the fallback where IndexedDB can't be
  opened. The whole mod's 19 conversations with 201 sections come to about 1.5 MB, so size is no longer a limit.
- **Derived flags, for F2** (48de137). A facts item keeps yes/no memory items up to date from rules after every scene
  and step: mirrored, or held at yes or no while a rule holds. It replaces the C# that recomputed the war's flags.
- **Starting a playtest from a save** (runtime). `"load": 4` starts the playtest from the newest turn save of the
  playtest campaign at that turn, as the game's Load page does. `"lose"` makes the enemy take a tile, to test loss
  events.

### Closed in stage 3

- **Gap 1 for the War Council: state as text and numbers.** The council's 2,230 lines branch on about 45 values that
  3.1 computed in C# as the council opened (`WarCouncil.Prepare`): lists of cities ("Zille and Nanta"), the last
  phase's result, its dead, the plan's form. Its texts are already written out for every combination, so the council
  needs the values, not new text. Facts now keep them: **a list of names** (the names whose rule holds, joined "A, B
  and C"), **the first value whose rule holds** (a text or a number, with a fallback) and **a copy** of a sum while a
  rule holds, besides yes/no. Lists and first-that-holds compile to one Lua row each. Versions per paragraph were not
  needed: no sentence of the council is built at run time.
- **Conversations that come up again.** A conversation can have more times ("It comes up again"): each is its own scene
  (title, subtitle, moment, map place, rule) that opens the same lines. The council comes up on turns 4, 5 and 6.
- **Gap 4, landings (F7).** A war operation's events can land units mid-war: units of a side, each with an optional
  rule, at a phase and war turn or once a rule holds, next to the first of a list of tiles the side still holds, each
  on the nearest free tile it holds (out of contact if asked). It happens once (a memory item of its own). The runtime
  lands them after the game's own war events each turn (`WarFlowManager.EvaluateWarFlowEvents`); the placement is
  game-independent and in `MergeTest --selftest`.
- **Facts when a turn begins** (runtime). The game checks repeating conditional instructions when a scene, a step
  or a turn ends, never when one begins, so in a turn's first scene every fact still held last turn's values. The
  council, the first scene of turns 5 and 6, stamped its order with last turn's number, and the phase it ordered never
  came up. The runtime now checks the mod's facts, text versions and other mirrors once the new turn's number is set.
- **Game hooks never installed** (runtime). The landing and tile-count hooks were written but not named in the
  plugin's list, so they never ran. A self-test now checks that every game hook in the runtime is installed.
- **Smaller.** A capture event can make changes without opening a scene; a phase can make changes when it ends (its
  after-action report); the operation counts the land tiles the player holds (a war fact, starting at the board's
  count); changes with an "if" that the runtime runs itself are written as Lua.

### Closed in stage 4

- **Gap 6, music and camera cues.** The game's own 4.0 scenes play music and sound from instruction nodes
  (`PlayMusic("R_X", "R_X_Loop")` 175 times in Rizia, `PlaySoundEffect` 172 times, `LookAt` 13 times), and Sordland's
  from a line's stage directions. A mod's changes now have the same cues as rows: **Play music**, **Play sound**,
  **Stop the music**, **Camera looks at** and **Camera back to the map**. They compile to instruction nodes, as Rizia's
  scenes do. The pickers offer the tracks and sounds the game's scenes play: the game index (format 7) lists them from
  the dialogue indexes, and the compiler warns on a track no scene plays or a camera target that is no place. A
  playtest writes every cue the game plays to the transcript (`♪ Music: R_Negotiations / R_Negotiations_Loop`).
  The 3.1 mod's 72 sequences were all `PlaySceneMusic(<category>)`, most followed by `WaitForMessage(Continue)`. The
  structurer turns the first into a **Play music** change before the line (`S_<category>`, the names Sordland's scenes
  play) and drops the second (every 4.0 line waits for Continue). Over all 19 conversations: 72 cues converted, 70 waits
  dropped, no sequence left. Links from a mod's own conversation into a game conversation are still missing, and no
  conversation of the mod needs one.
- **Routines** (for F12, F15, F29). Changes the game makes by itself, with no scene to carry them: once, the first time
  a rule holds, or once every turn while it holds (as the turn begins, through the runtime's turn-start check). Each is
  a conditional instruction guarded by a memory item of its own: a yes/no, or the turn it last ran.
- **Scene orders with several scenes** (F30). "Opens only after" and "comes before" take lists. A conversation of the
  mod named in an order stands for every time it comes up, and its other times keep its order.

### Closed in stage 5

- **Gap 1, assembled text for the dispatch (F10).** A long text can be made of parts (each its first choice whose rule
  holds, paragraphs closed when a part starts one), kept up to date or written once, the first time a rule holds; numbers
  can be shown with thousands separators (`{Set.Name:N0}`); a war operation keeps four more facts about the phase being
  fought or just ended (land tiles taken and lost, both sides' losses). The editor shows parts in the text's form and
  preview; the compiler checks every part's rules and values. See slice 4b.

### Closed in stage 6

- **Gap 2, auto-resolve (F9).** A war operation can be settled without the war map while a rule holds: the phase the
  player opens is worked out at once from the forces of both sides (each unit type's weight, a boost and luck), the
  outcome is the first whose strength ratio it reaches, and it books losses for both sides, takes tiles toward the
  phase's targets (or loses some), takes or loses cities, and ends the phase as the map does: the phase's war facts, its
  result report, its ending changes and the city flags follow, and a phase fought on the map afterwards clears the
  "settled" fact. Runtime: `WarSettleKit.cs` (the model) and `WarSettleBridge.cs` (the game hook).
- **Hiding a game record while a rule holds** (F22–F25). A game text edit can hide a news article, report, codex entry,
  journal entry, policy or situation: its own "shown" item is turned off while the rule holds and given back when it
  stops holding, if the game had shown it.
- **A game text edit's text can have versions or be made of parts**, kept up to date or written once.

### Closed in stage 7

- **Gap 3, map painting (F26).** A new kit type, the map paint (`kit/MapPaint.json`), paints part of a region of the
  national map while rules hold. It is drawn over one of the game's map layers, in its shape, from a region picture of
  the mod: each part of the region has its own red value. A part is painted while its rule holds and, when it names war
  tiles, while the player holds one of them. A front band can run along the edge of what is painted. The colours come
  from the layer itself, read in the game, so a mod carries only its region picture. The editor has a form with a
  preview (tick parts on and off, try a list of tiles held), compiler checks, a lesson and docs. Runtime:
  `MapPaintKit.cs` (the model, in the self-test) and `MapPaintBridge.cs`.
- **A war operation keeps the land tiles the player holds by name** (a new war fact, `heldTiles`, "1,4,17"). It is kept
  while a phase is fought or settled, and stays as the last phase left it. Map paints read it.
- **A settled phase's ground is carried onto the next phase's war map.** There were three causes. The settlement wrote
  its units to the war save without the `Tile_` prefix the game looks tokens up by, so no unit came back. It didn't mark
  the operation in progress, so the war flow could clear the save. And the game gives every deployment tile with no
  unit on it back to the player when a phase opens. The settlement now writes the game's tile names, keeps the
  operation in progress between phases, and moves the nearest free enemy unit onto each tile it took (a tile no unit
  can reach goes back to the player, as the map would have it). The model is in `WarSettleKit.Advance`, in the
  self-test.
- **The phase facts' NullReferenceException and "tiles held 0" between phases.** The phase facts were counted after the
  game had destroyed the war map's tiles. They are now counted when the end-phase button is pressed, while the board is
  still live, and never from a board that is gone.

### Closed in stage 8

- **Game conversation edits that wait on a rule** ("These edits apply only while"), lines added **before** a game node,
  edits on the game's **conditions** (where they hold or where they don't) and **steps**, "continue at" **several** game
  lines, and the game's own options in a new menu. With these, all of 3.1's patches to the game's conversations fit
  (slice 8).
- **Texts made of parts from sentences chosen by rules** (the translator keeps a joined text as its pieces): the
  treaty's news.

### Closed in stage 9

- **Game scenes and game instructions that wait on a rule** (the "Game scene gate" and "Game instruction gate" forms):
  3.1's `Vanilla.Gate` and `Vanilla.GateInstruction`. The runtime adds the mod's rule to the game record's own with
  `$andRule` while it merges, so a game update to the record's rule is kept. An instruction gate takes the rows whose
  changes mention a text (3.1's "contains"), or every row; the game index (format 8) lists each instruction's rows, so
  the form shows which rows it takes and the compiler catches a text no row mentions.
- **The runtime runs on KitLoader** (see the README's Build section). It also had a MelonLoader build until
  2026-12-15, when MelonLoader was retired; the runs below marked MelonLoader are from before that.

### Closed in stage 10

- **The merge's memory.** The merge works on one UTF-8 copy of each game file and gives each changed file back once,
  and both collectors run after the merge and after the game drops its texts. The game now plays at 2.6 to 2.9 GB and
  loads a save at 3.5 GB (stage 9: 5.1 and 5.8 GB). See "Stage 10".
- **The gates in the game**: three scene gates and two instruction gates seen acting on the war route and following the
  game's rule with the war off.

### Open

6. **Links from a mod's own conversation into a game conversation.** Links from an edit's lines are done (gap 9). The
   music part of this gap is closed (stage 4), and no conversation of the mod needs such a link.
8. **The 4096-pixel picture cap.** The Zille map sheet is 11,761 pixels wide. It is scaled to 4,096, which is legible on
   the war table but softer than 3.1.

### Smaller, worked around in the port

- 3.1 city flags (`ZilleWar.War_Objective_Captured_<Town>`) become the kit's city flags (`ZilleWar.Unit_City_<Town>_Captured`).
  The importer rewrites every rule that reads them.
- Scheduling done in C# `OnStep` hooks becomes placements and rules. The report lists each one with its source line.

## Slices

| Slice | Content | Status |
|---|---|---|
| 1 | The road to war after Konstantium, the balcony speech, the King's reply at the AN, the Zille war map, Phase I with its garrison tiers and result reports | Done (stage 1) |
| 2 | The AN route (F1 rest): the injected AN branch, the homecoming, war state flags (F2), city capture and loss events (F11) | Done (stage 2) |
| 3 | The War Council (F8) and Phases II and III (F3, F4, F6, F7) | Done (stage 3) |
| 4 | Supply war, calls and attitudes (F12–F15, F30) | Done (stage 4) |
| 4b | The dispatch that changes with play (F10, the open part of gap 1) | Done (stage 5) |
| 5 | Decrees and lasting modifiers (F17–F19), Alvarez's call after the war | Done (stage 5) |
| 6 | News, reports, codex and text overrides (F22–F25), and auto-resolve (F9) | Done (stage 6), except the phase coverage and the press 3.1 kept as of the day it ran (see slice 6 in detail) |
| 7 | The treaty, endings, victory scenes and the national map (F20, F21, F26) | Done (stage 7); the treaty's news and the election count in stage 8. Open: the end-of-game rows (see slice 7 in detail) |
| 8 | The vanilla conversation patches (F16, F27) | Done (stage 8): 1,474 edits in 103 items, all automatic. 3.1's scene and instruction gates in stage 9 |

## Slice 1 in detail

The project holds:

- 2 conversations: 165 lines and 99 options, 14 of them actions;
- 1 game conversation edit (7 changes to the AN);
- 8 city unit types;
- 1 war map;
- 2 reports;
- 1 war operation;
- 29 memory items.

**Mapped by hand**, as listed in `report.md`:

- The road to war is placed after `Turn04_FPnT_ANSouthMerkopa`, shown when `!ZilleWar.War_Declared`.
- The balcony speech is placed after the road to war, shown when `ZilleWar.T4_RoadToWar == "war"`. When it ends, it
  enables the Zille event token.
- Phase I is placed after the balcony speech, shown when `ZilleWar.War_Declared`.

**The board** is the one 3.1 built for no War Council orders, a direct assault:

| | Value |
|---|---|
| Tiles | 134 |
| Enemy-held land tiles | 45 |
| Deployment tiles | 63 |
| Front (border) tiles | 46, 47, 80, 84, 85 |
| Forts at level 1 | 9, 12, 22, 26, 30, 34, 39, 40, 45 |
| Forts at level 2 | 52 |
| Supply lines | 3, ending at Zille, Nanta and Isor |

The garrison has four layouts:

| Tier | Infantry | Armor | Militia | Ships |
|---|---:|---:|---:|---:|
| Strong | 15 | 5 | 4 | 3 |
| Default | 11 | 4 | 6 | 3 |
| Strained | 7 | 3 | 7 | 2 |
| Starved | 4 | 3 | 6 | 1 |

**How the operation ends:**

- It is won if Zille is taken.
- Its "ends early" rule (all four Zille cities taken, or the army gone) is the game's `IsOperationFinishedEarly`. The game
  checks it when a phase comes up, so it skips later phases; it does not cut a phase short.
- The win and lose reports are the General Staff's dispatch for two fixed outcomes, written by the mod's own
  `AfterAction.FullReport`.

## Slice 1 in the game

The editor opened the importer's project with no problems. Its zip was installed in `StoryMods/zille-war/` and played
headless by the playtest driver: a new Rizia campaign with the prologue skipped, the AN session played, and then the
slice.

- **Placement.** The road to war came up at turn 4 step 7, right after the AN session. The balcony speech came up at
  step 8 and Phase I at step 9.
- **The road to war.** The question menu worked: each question asked was gone from the next menu. Choosing the
  declaration set `ZilleWar.T4_RoadToWar` to `"war"`, which opened the balcony speech.
- **The balcony.** "Talk about King Valero and the lease" was answered with the line "I spoke my father's name." in
  italics, with no "YOU" label. This is the action option going through the italic player.
- **After the speech.** Memory was `War_Declared` yes, `T4_WarSpeech_Beside` "alone" and `T4_WarSpeech_Impact` 4. The
  AN edit had set `AN_Reply` to "benefit". The relationship with Wehlen changed, and the Zille event token showed on
  the national map.
- **The war map.** The Zille map was laid on the war table: 134 tiles, the cities as city tokens, the 3 supply lines,
  and 17 units deployed on the 63 deployment tiles. The operation started, and the enemy moved each turn.
- **The lost result.** Run 2 took Zille on war turn 3 with the driver's capture shortcut. `Unit_City_Zille_Captured`
  went to yes. The enemy took Zille back by turn 10, and the phase ended at the turn limit with the flag no. The game
  then showed the lost dispatch, "After-Action Report (Zille Holds)". Both dispatches render as the report window.
- **The early-end rule.** Run 3 took all four Zille cities on war turn 3. As the game defines it, the early-end rule
  did not cut the phase short, and the garrison took three of the cities back before the turn limit.
- **The won result.** Run 4 took Zille on the last war turn (10). The phase ended with `Unit_City_Zille_Captured` yes.
  The result rule set `War_Zille_Operation_Won` to yes, and the game itself opened the won dispatch, "After-Action
  Report".

| Run | Length | Result |
|---|---|---|
| 1 | 39 min | Stuck after deployment: the duplicate Pales tiles. Fixed in the runtime. |
| 2 | 22 min | The road to war, the balcony, Phase I, Zille taken then lost, the lost dispatch |
| 3 | 23 min | All four cities taken on turn 3; the early-end rule does not cut a phase short; the lost dispatch |
| 4 | 22 min | Zille taken on the last turn; the result rule sets the won flag; the won dispatch |

## Slice 2 in detail

The importer adds, to the slice 1 project:

- **The AN branch**: one conversation edit of the AN session that adds the option "Answer Wehlen with war." to the
  menu after the King's three Wehlen lines (`after` one line, `also` two more). Its lines come from
  `ZilleWar.AN.Weight` through the structurer, with its shared parts as sections. "Hold back" continues at the game's
  own next line (a link, fingerprinted).
- **The homecoming**: the conversation "Home from Konstantium", in the step of the road to war, shown when the King
  declared at the AN and the war is on.
- **The war's state (F2)**: a facts item keeps five flags: at war, over, Zille held, two wars at once (with Pales), and
  the AN protocol held off while war is declared. A foreign relation keeps Wehlen at war while it lasts. The occupied
  Rizian towns are set and cleared by their own loss and liberation events, since a fact cannot read the war map.
- **City events (F11)**: the interpreter runs `CityEvents.All` with each option's consequences recorded, giving 16
  decisions on the Zille token (4 with a second text), 34 news articles and 7 reports. Option effects keep 3.1's numbers. Weakening the
  garrison is an "if … then" change. An event that reads differently when a city is taken again (`Again`) is run both
  ways; the second text becomes a version shown once one of the city's capture choices was made. A capture and a loss
  event on each of the eight city tiles open them, once per operation, as in 3.1.

Importer result: 3 conversations, 73 items, 57 memory items; 0 compile errors, 9 warnings (the board's
"already holds the tile" notes on loss and capture events, and the balcony's question menu), 0 problems.

## Slice 2 in the game

Opened in the editor (each new item's page and the test page photographed), exported, installed in `StoryMods`, and
played headless from the playtest campaign's Turn 4 save. All checks pass:

| Check | Result |
|---|---|
| The AN option | "Answer Wehlen with war." offered on the menu after the King's line; the declaration, the uproar, Smolak, Hegel, Reinhart, Saltana and the car ride play as written |
| The war's state | after the session: declared "an", at war, not over; Wehlen at war; the AN protocol off |
| Homecoming | opens in the next step; the road to war is skipped |
| Phase I | placed and opened after the homecoming |
| A capture (Nanta) | its decision opens on the war map; "Blow up the piers" runs the Lua "if": strength 8 to 7 |
| A loss (Mave Nortus) | its decision opens; the town's occupied flag is set |
| A return (Zille, after a capture choice) | the decision shows the second text |

Problems found and fixed at their root:

- **The playtest driver read decision options in no fixed order** (`FindObjectsOfType`), so `"picks"` numbers could
  name the wrong option. It now reads them in the order shown.
- **A text version shown mid-scene was stale.** The game runs conditional instructions only after a step or a scene,
  so a decision a war event opens showed the version of the last step. The runtime now runs a text's version
  instruction just before the game fills the text in.
- **The driver could not start from a save** and so replayed three turns per run. `"load"` starts from the
  campaign's turn save, as the game's Load page does.

Runs (each with a 6 GB cap):

| Run | Length | What happened |
|---|---|---|
| 1 | 3 min | The first `"load"` called only `LoadSaveFile`, which does not load the scene; the driver waited in the main menu. Fixed. |
| 2 | 10 min | Loaded; the speech took another path, so the AN option was never offered (preferences, not the mod) |
| 3 | 9 min | Same, one menu further |
| 4 | 10 min | Everything above; the decision option order and the stale text version found |
| 5 | 10 min | Both fixed; every check passes |

## Slice 3 in detail

**What the council's text needs.** The 3.1 War Council is one Talk conversation of 2,230 nodes. The structurer turns it
into 59 sections and about 1,560 lines. Its only problems are 66 music cues with a "continue" pause (gap 6) and one
comparison with nil (now compared with the item's starting value). Nothing in its text is joined at run time: where a
line names cities, 3.1 wrote one line per combination ("Wehlen still holds all four cities", "We hold Zille and
Nanta", ...) and chose between them with rules on about 45 values computed in C# (`WarCouncil.Prepare`). So the gap
was those values, and the general feature that closes it is facts that keep texts and numbers (see "Closed in stage
3"). The importer writes them as one facts item of 64 facts, in the order 3.1 computed them:

| 3.1 value | Kind of fact |
|---|---|
| the turn, the phase, the meetings' kind, the aim (Harbor, Wall, Ports), its name now ("Isor" once Nanta is ours) | copy; first that holds |
| the cities held and left ("Zille and Nanta"), the occupied Rizian towns, the ports left | lists of names |
| the last phase: its aim, result ("won", "partial", "other", "missed"), the cities won and lost, extra cities taken, the ground | first that holds; lists; yes/no per city |
| its dead and the loss tier | copies of the totals minus those at the phase's start; first that holds |
| the old wall broken, Fort Moridia ours | yes/no kept by capture events on the 9 wall tiles and the fort's tile (also run when a phase opens and the game has handed the fort's deployment tile back without events) |
| the war plan's form for the next aim and why it changed (`WarCouncil.Form`) | first that holds, on the unit totals |
| the progress meeting's matter, in rotation | first that holds (`%` on the meetings) |

What the next council compares with (the aim, the cities held, the land tiles held, the dead) is kept by the
council's ending changes when the King gives the order. The standing naval orders lapse in its beginning changes.

**The council's times.** One conversation, "Briefing on the Liberation of Zille", placed right after the balcony speech
(turn 4); then "Operation: Northern Crown - Phase II Briefing" with the Wehlen negotiations (turn 5) and "Phase III
Briefing" with the workers' strike (turn 6). Each is shown while the war is on and a city is left to take.

**The phases.** Phase N comes up in the step after the N-th council, when the council gave the order this turn
(`Council_OrderTurn` is the current turn). Phases II and III resume the board the phase before left, from the game's
own save. Each phase ends with its after-action report: the won one if the aim the council chose was taken, else the
lost one, each with a version for every aim the phase can have (Phase II fights Zille again if it held). The operation
is won when all four cities are taken; liberated and defeated are facts of its result.

**The landings.** Before Phases II and III (war turn 1), Wehzek units land next to the first port Wehlen holds (Nanta,
Isor, Zille), on free ground out of contact: a tank while the garrison is strong, an infantry unit at the default tier
or better, and up to two more by the strait orders (none while the fleet hunts in the strait, one while the Lespian
patrols are thin and the submarines are in, two while nobody watches). Their changes record how many landed and where,
for the next council.

**Not ported in this slice** (all listed in the report): the board changes 3.1 made per phase from the orders (forts,
barrages, breaches, drop zones, landing waters); the Staff fighting a phase (F9); the council's music; the dispatch
that changes with the losses and orders (F10); holding at the first council (the phases are in a fixed order).

Importer result: 4 conversations (the council with two more times), 80 items, 216 memory items; 0 compile errors,
20 warnings (the board's "already holds the tile" notes and two question menus), 0 problems.

### Slice 3 in the game

Run 5 played the whole slice headless from the playtest save of turn 4 (28 min): the three councils, the three
phases, both landings, the reports. The driver ends every war turn and takes the aims itself at war turn 10 ("capture"),
so the enemy moves freely meanwhile.

| Check | Seen |
|---|---|
| The council's text follows the war (turn 4) | All four cities left, Zille first, the strait "wide open", "One fighting ship left" |
| The council's text follows the war (turn 5) | "Zille has fallen", "They punched into Dapalle as well", "Hitting them head-on works", the roll-on to Auremina, "Because you held them back last time" (the guns), no hull left |
| The council's text follows the war (turn 6) | Auremina taken, Dapalle still occupied, "They also unloaded fresh battalions at Nanta right before our last assault" (the landing), the last rung: Isor and Nanta |
| What the council sets is what the phase reads | The order turn is the current turn after each council, so Phases II and III come up in the next step; the aim, cities and tiles held at the order are kept |
| Phase II opens on Phase I's board | Zille stays Rizian (taken in Phase I); the city and fort events go on from where they stood. 126 of 134 tiles kept their owner; the other 8 were empty tiles and one Rizian unit, changed between the phases by the game's own redeployment of five Wehzek units (the kit sets no tile at resume) |
| A landing happens | Phase II, war turn 1: three Wehzek infantry on tiles 17, 38 and 42 next to Nanta (fleet at home: two by the strait, one for the default garrison tier); Phase III: three more on 8, 21 and 23, shown by the game as "Reinforcements!" |
| Phase III opens and a result report shows | Phase III opened after the third council; at its end the game showed "Operation: Northern Crown Successful"; Liberated is set, the war is over |
| Each phase's report | Phase I won (Zille), Phase II won (its Auremina version), Phase III won (Isor and Nanta), and in run 4 Phase II lost and the operation's "Ends Short of Its Objectives" |

Runs (each with a 6 GB cap):

| Run | Length | What happened |
|---|---|---|
| 1 | 15 min | Council 1 and Phase I right; the tiles held stayed 0 and no landing could happen: the landing and tile hooks were never installed. Fixed, with a self-test. The driver then took the ceasefire in council 2 (no preference matched that menu) |
| 2 | 30 min | Council 2 ordered the attack, but Phase II never came: the facts were last turn's in the turn's first scene, so the order carried last turn's number. Fixed in the runtime (facts when a turn begins) |
| 3 | 15 min | Stopped from outside during a machine-wide memory emergency; it showed the turn-start fix working |
| 4 | 31 min | Phases II and III with both landings; the playtest's actions were out of order, so nothing was taken after Phase I. Phase II's lost report showed the version for the next council's aim: fixed in the importer (each phase keeps the aim it fought) |
| 5 | 28 min | Everything above |

Text worth a writer's look (ported as written): the third council's strait lines still say the Wehzeks will be "in
Zille" when Zille is already ours, and its supply line speaks of "that wall" in the phase against the ports.

## Slice 4 in detail

The supply war of the war turns. 3.1 ran it from C# every step (`SupplyWar.OnStep`); here it is kit content:

- **Six calls** (Beatrice, Alvarez, the consulate files, Smolak, Hegel's cable and call, Saltana): conversations
  structured from the 3.1 nodes, each coming up with each council (turn 4 after the balcony speech, turn 5 with the
  Wehlen negotiations, turn 6 with the workers' strike). Their 3.1 music (`PlayLoopedMusic`, `PlaySceneMusic`) plays as
  **Play music** changes.
- **Which calls come up** (`SupplyWar.Offer`): a routine run once every turn, as the turn begins, sets a yes/no per call:
  Beatrice unless Rumburg said no, Alvarez when he has something to say, and at most two of the consulate, Smolak, Hegel
  and Saltana, most urgent first. Each call's rule reads its yes/no (Alvarez also comes the same step when the consulate
  sent the King to confront him, as `LateAlvarez`).
- **The scheduler** (`Scheduler.Tiers`) as scene orders: the consulate first; Beatrice, Alvarez and Saltana after the
  step's own scenes; Hegel after them; Smolak last (his ceasefire can end the war); the council after every call.
- **What the calls read** (`PrepareCallState`): facts from the council's facts (phases fought, the last aim, held, the
  phase's kind, the city won and lost, more than its aim).
- **Routines** for the per-turn and one-time costs: an embargo at the declaration, Beatrice's patience (seeded, the
  priority, the warning, two wars), the gas grudge, the closed strait weakening the garrison each turn, the Wraclawitz
  file, Valgsland's ports reopening, the ceasefire thanks.
- **Foreign attitudes** (F15): Valgsland's standing drops by four at the declaration and stays at -1 or below until the
  CSP base or a peace treaty (a Malenyevist King is spared); Lespia's grievance (broken faith at the Meftiem, or every
  offer refused after Alvarez's warning) costs two standing once, cancels its vote against sanctions and, once Alvarez
  has said it, thins the strait patrols every turn.

**Not ported in this slice** (all in the report): the war room call (3.1 kept it for old saves); Alvarez's call after the
war (slice 5); the lever news, the resource-panel lines and the ceasefire terms kept for the papers (slices 5 and 6);
the guarantee Hegel's call checks, kept by the reactions (a later slice).

Importer result: 10 conversations, 95 items, 324 memory items; 0 compile errors, 22 warnings (the board's notes and four
question menus whose exits all have rules, as in 3.1), 0 problems.

### Slice 4 in the game

Two runs from the playtest save of turn 4, the same choices except at Alvarez's turn-5 call: run A buys the strait
("Keep your hands off Caleqabiz. I'll pay for your fleet."), run B refuses it ("No. Not at that price.").

| Check | Seen |
|---|---|
| The calls come up at the right steps | Turn 4: Beatrice, then the council (Alvarez is not offered: his note was burned at the AN and no war turn has passed). Turn 5: the consulate files, Beatrice and Alvarez, Smolak, then the council. Turn 6: Beatrice, Alvarez and Saltana, Hegel's cable, then the council |
| In the scheduler's order | Turn 5: the consulate (tier 0) came while the Wehlen negotiations were still waiting; Beatrice and Alvarez (tier 1) once those were done; Smolak (tier 3) after them; the council last. Turn 6: tier 1, then Hegel (tier 2), then the council. Two other voices at most (turn 6: Saltana and Hegel) |
| Their music | Every call: `♪ Music: R_Negotiations / R_Negotiations_Loop` and `♪ Sound: PhoneRingPickUp`; the consulate `S_Suspense`; Hegel's cable `S_Diplomacy`; every council `S_Security` (the 3.1 sequences). No missing track in the game's log |
| The supply orders change what the council says | Council 2, run A: "the Lespians stop and search most of the traffic. Most, mind you." Run B: "The strait lies wide open, Your Majesty. Neither Lespia nor our fleet is blocking it." |
| ... and how many units land | Phase II, war turn 1: run A **1** (the strait closed, the garrison down to 6 by the purchase); run B **4** (strait open: two by the strait, the tank and infantry of a strong garrison at 8). Run A: the closed strait cost the garrison one more at the start of turn 6 (6 to 5, `Lespia_StraitTurns` 1) |
| Valgsland hostile in the war | Before the declaration 1; at the declaration -3 (shifted by four, once); then -4 and -5 as vanilla moved it, never above -1. The diplomacy notice "Country Relationship Updated: Democratic Republic of Valgsland" shows |
| Lespia punishes refusals | Run B: the refusal brought Alvarez's warning; the grievance followed at once and cost two standing once (-1 to -3), held through turn 6; refused again on turn 6, Perla fuels the Wehzek ships (garrison 8 to 9). Run A: no grievance, Lespia 0 |
| Beatrice's patience | Seeded once at the declaration: 5 (3, +1 for Rumburg's standing of 6, +1 for the export deal or the AN cable), and not seeded again |

Runs (6 GB cap each): A 25 min, B 24 min. Evidence: the transcripts, probes and screenshots of both runs were kept outside
the repository.

## Slice 4b in detail: the dispatch that changes with play (F10)

**How far text versions carried it.** Every choice the 3.1 dispatch makes (`AfterAction.cs`, about 150 sentences in a
dozen methods) can be said as a rule over the council's facts (cities won and lost on the last phase, the aim, the result,
the orders, the event flags), except five things, which became general kit features:

| What was missing | Kit feature |
|---|---|
| Ground taken and lost in the phase (the council only knew the net tiles held) and each side's losses in the phase | Four more **war facts** of an operation: land tiles taken and lost, both sides' losses, for the phase being fought or just ended, counted against the phase's start (kept in a fifth, text fact) |
| Sentences joined from pieces, each with its own rule, with empty pieces and paragraphs left out | A long text **made of parts**: each part its first choice whose rule holds, a part may start a paragraph. One choice list per sentence instead of one version per combination (the dispatch would need thousands) |
| The dispatch as the phase ended, read later (the next council resets what it compares with) | **Written once**: the text is filled the first time a rule holds and then kept. Its conditional instruction runs after every fact of the mod; if the game shows the text before it has run, the runtime runs the facts and then it |
| Numbers like 1,850 | `{Set.Name:N0}` in a text the mod fills |
| Event notes told once | No feature: a yes/no per note, set when the next phase is ordered |

**The port** (`tools/zille-import/dispatch.ts`). The sentences are not copied by hand: the importer runs each sentence
method of `AfterAction.cs` (or the expression of one sentence inside a method) in the interpreter for every combination
of the things it branches on, with the values it shows replaced by markers. The texts that come out are grouped, and each
text's rule is the combinations that give it, simplified (a thing whose every value gives the same text drops out). A
fact item, "What the General Staff's dispatch tells", holds the values the sentences show (the cities taken, "is" or
"are", the losses in men, the town with the prisoner cages, how many phases running this aim was fought) and a few short
names for long conditions, so the rules stay readable.

Each phase's two reports (won and lost) are made of 27 or 28 parts in 3.1's paragraph order for that phase: the opening
and the front (taken, held, missed; far more ground, modest ground, pushed back), the plan (the Staff's authority, the
barrage, the form the King chose and how the Staff adapted it, running out of strength, the navy, the recalled squadron),
the cities beyond the aim, won back, lost, the landings between phases, the losses (ours, the whole operation's, theirs),
the event notes, and the closing (the garrison's tier and the next aim, or how the war ended). 90, 122 and 109 choices,
read from about 13,000 runs of the 3.1 methods. Each report is written once, when its phase has ended. Each phase's
ending also keeps its losses (`Dispatch_Dead1..3`), which the later dispatches compare with ("the heaviest losses of the
operation").

Checked without the game: the compiled conditional instructions, run in Lua 5.4 with the memory items' starting values,
give for Phase I played two ways (Zille taken on a direct assault, 2 units lost; Zille held against a feint, 5 lost) two
different dispatches: "has reached its objective ... Zille is in Rizian hands. Rizian divisions pushed the front well
forward ... casualties are put at 1,891 men" against "ended without taking Zille ... gained modest ground, ... though the
enemy won some of it back ... Rizian casualties are severe: 4,252 men".

## Slice 5 in detail: decrees and lasting modifiers (F17–F19)

`tools/zille-import/decrees.ts` ports the mod's own decrees, its edits to the game's decrees and the lasting modifiers
of the war, with `csx.ts`, a small translator from the C# parts of the 3.1 tables (an `Enacted` action, a HUD line's
`Func<int>`, a card's `Func<bool>`, a step function) into kit rules and changes: what needs no game state is computed,
what reads the game becomes a rule or a change.

- **F17, the mod's decrees**: 50 decrees (war decrees such as the Brenas reserves, wartime censorship, fuel rationing,
  the war loan, the Zillean legion; decrees for every game such as the general staff course), each with its costs,
  blocks, approvals and papers (86 articles, one per paper, 2 reports). Their lasting effects are kit items, not code:
  HUD lines per turn (resource lines whose amount is read from a fact), Overview cards (36 situations and policies),
  160 lasting changes (the 3.1 recount rows), and 22 routines (watchers for flags the game sets, countdowns, the
  embargo's three stages).
- **F18, edits to the game's decrees**: 78 decree edits, each guarded by the game's fingerprint. The war-only parts
  apply only once the war is declared, so peace games stay vanilla except the Royal Decrees panel.
- **F19, lasting modifiers of the world** (`WorldModifiers.Compute`): the facts "ZilleWar_Facts_World" with the cards,
  policies and lines they show, and a routine that counts down the lines that last a number of turns. Five Wehlen trade
  lines and two game lines are hidden while the war makes them wrong.
- **Alvarez's call after the war** (`AlvarezRent`): a conversation on the first step of turns 5 to 10 once the war is over
  and the surcharge is due.

Kit features this needed (each with an editor field, a compiler check, a test and a row in
[content-types.md](content-types.md)): a resource line whose amount is a memory item; hiding a game HUD line while a rule
holds; a lasting change that holds a value (not only adds); a routine checked every step; in game decree edits, a new
rule, changed blocks (checked against the game's rows), "or if", an appended description, approvals graded by
councillor, and changes on enacting with an if.

**Not ported** (all in the report with the source line): the decree panel's "new decree" notice (needs a runtime hook);
two recount rows that set yes/no values; the texts of three cards that name the towns held; war-only texts and costs of
four game decrees and the cost lines that follow the energy price (a decree's text and cost have no versions yet); the
decree press notes (slice 6); a game scene and a game report gated by a rule (no kit edit for a game record without an
item yet).

Importer result (all slices): 11 conversations, 602 items, 630 memory items; 0 compile errors, 24 warnings, 19 not
converted, 1 problem (`RiziaDLC.Iza_AntiMonarchism` is not recounted by the game, so its row applies and reverses).

## Stage 5 in the game

Two headless runs from the playtest save of turn 4 (6 GB cap each), the same council choices, playing Phase I and II
differently and signing a different decree at the first council. Run A signs "Call Up the Brenas Reserve Divisions"
and takes four tiles with Zille in Phase I; run B signs "Wartime Fuel Rationing", takes one tile and loses another, and
takes Zille only in Phase II. Both let the Wehzek AI play its turns, so both lost ground they did not choose to lose.

| Check | Run A | Run B |
|---|---|---|
| The phase as fought (war facts at the phase's end) | 4 tiles taken, 11 lost, 1 unit lost | 1 taken, 13 lost, 2 units lost |
| The Phase I dispatch, written when the phase ended | "has reached its objective ... Zille is in Rizian hands. Elsewhere on the line, the enemy struck back. Rizian divisions pushed the front well forward, though the enemy won some of it back ... Dapalle has fallen to the enemy. Rizian casualties were light ... In Zille, on the King's order, the Golden Banner was raised ..." and the next aim, Auremina | "Phase I ... has ended without taking Zille ... Zille remains in Wehzek hands ... gained modest ground, less than the General Staff had expected ... The direct assault ... ran directly into prepared Wehzek positions ... casualties are put at 1,891 men ..." and another advance on Zille |
| Kept as written | Shown again at turn 6 after the next council: the same text | The same |
| The Phase II dispatch | "Rizian forces held Auremina ... Zille, taken earlier in the operation, has been lost to a Wehzek counterattack ... Between phases, Wehlen landed a fresh formation at Nanta ... The phase cost 2,578 Rizian soldiers ... One phase remains, and its task is to retake Zille" | "On the second attempt, Zille has fallen ... directed against the objective the opening phase could not take ..." |
| The decree is offered and signable | In the panel, but not valid: the save's budget is 0 and the decree costs 2 (the driver signed it anyway) | "Ready for your signature", Sign button; signed |
| What signing does at once | Authority 15 to 13, budget 0 to -2, manpower 4,450 to 5,200, public opinion -1; House Sazon +1 from the next recount | Authority 15 to 13 |
| HUD line each turn | "(-1) per turn from Brenas Reserve Pay" on Budget at turns 5 and 6 | "+2 per turn from Wartime Fuel Rationing" on Energy at turns 5 and 6 |
| Overview card | "Brenas Reserves Under Arms" enabled under Military at turns 5 and 6 (probe); the screenshot shows the first five entries only, as the list scrolls | "Wartime Fuel Rationing" listed and shown under Economy at turns 4 and 6 |

Found and fixed on the way: the test page warned "The report has no text" on a report made of parts (fixed for reports,
news, codex entries and map statuses); the Overview list scrolls, so the driver now writes the entries a page lists to
the transcript and can select and scroll to one (`"show": "overview:Military/0/Brenas"`). The House Sazon +1 (a row in
the game's recount) held through turn 5; at turn 6 the house stood at 0 again while the row's rule still held, which
looks like the game's own count moving, but this run cannot tell.

Runs: A 25 min, B 24 min. Evidence (transcripts, probes, screenshots, the Lua check) was kept outside the repository.

## Auto-resolve in detail: the General Staff fights the phase (F9)

3.1's council lets the King give the General Staff full authority (`ZilleWar.Plan_Delegated`); its phases are then
fought off the map by `AutoResolve.cs`. The port keeps that council option as written and gives the war operation a
"settled without the war map" rule, `ZilleWar.Plan_Delegated == true`.

- **The model's inputs are facts.** A facts item, "What the General Staff weighs", keeps what `AutoResolve` read
  from the game when the phase began: the plan's fit with the objective (the approach, the navy, the barrage, the
  strait), the Staff's standing, the garrison's size from the tiles still to take, the reinforcements, the tanks and
  the militia. Each is a fact built from the same 3.1 values the council reads.
- **Forces.** The land forces table of `AutoResolve.Land` is read from the source: each unit type with its weight
  (armour 1.5, mountaineers 1.2, the others 1). The paratroopers and marines have no war unit type in the port, so they
  are left out. The boost is fit × standing / 10,000; the enemy's strength is the garrison model of 3.1.
- **Outcomes.** There are nine, in 3.1's order of the strength ratio: decisive (1.55, or 1.4 with the two-city aim),
  won (1.15 or 1.0), partial or advance (0.8), held (0.55), repulsed (0.4) and routed (lose a city). Each books the
  3.1 losses for both sides (fleet losses as `ApplyLosses` did), takes tiles toward the phase's targets (the council's
  objective tile) and ends the phase. The dispatch, the council's facts about the last phase and the war facts read
  the phase as they read one fought on the map. The council also gets a fact for "the Staff ran the last phase", for
  its "your delegation still stands" line.

## Slice 6 in detail: news, reports, codex and text overrides (F22–F25)

The importer's new part, `press.ts`, runs the mod's press code with the translator from slice 5. Where 3.1 printed a
story built from the war's state, the port publishes an article or report whose text is made of parts, written once
when it is published. A name or number 3.1 printed inside a sentence is shown from its memory item.

| 3.1 source | In the port |
|---|---|
| `SupplyNews.cs`: the papers and the embassies on the supply war | 27 of 30 stories, each a routine the step after its call. Dossier and LespiaFuel read the game through a lambda, and SmolakAccepted reads the war map's tiles: not converted |
| `WorldVoices.cs`: the war's calendar | 6 of 7 parts (16 routines). The editorials build a phase record (`new Phase`): not converted |
| `ReactionsPress.cs` | The refugee boats and the occupation, each once, with the two-turn windows of their perception rows |
| `NewsWire.LeverNews`, `SupplyWar.ReportNewLevers` | 12 of 12 lever stories |
| `NewsWire.PublishDeclaration` | One routine, when the war is declared |
| `NewsWire.PublishWarEnd`, `EndStatements` | 2 of 4 endings. "Divided" uses `Math.Min` on a game value and "ceasefire" counts phases: not converted |
| `Vanilla.HideNews`, `HideReport` | 47 articles and 37 reports of the game hidden while the war contradicts them (a new text edit mode, "hide it") |
| `WorldPress.OnStep`, `Rewrite` | 7 game articles rewritten while the war is declared (the AN announcement, Hegel at the AN, the Lespian evidence and others). The intelligence hub story keeps the war's state of the day it ran, as 3.1 did |
| `WorldCodex.NewText` | 2 of 5 new entries (the Strait of Kreleck, the Bludish Freedom Front), unlocked at the declaration. The war's history, Auremina and Isor tell the phases one by one: not converted |
| `WorldCodex.Edit` | 16 of 22 game entries amended while the war is declared. Zille, Nanta and the Rizian Navy replace a sentence of the game's text, and Zille territory tells the phases: not converted |

Not converted, and why:

- **The phase coverage** (`NewsWire.PublishOperationResult`, `OperationReports`: the four papers' and the embassies'
  articles after each phase). They read the phase as the map fought it (`AfterAction`). The port already reads that
  for the dispatch (slice 4b), so the next step is to extend the same reading to the papers.
- **The game's articles 3.1 rewrote with the war's state of the day they ran** (`SweepEarlyKit.News`, `AppendNews`,
  about 43, among them the 16 Pales incident stories). A kit text edit is either kept up to date or written once by a
  rule. Writing these once needs the game's own "shown" item of each record as the rule, which the dialogue index
  doesn't list yet.
- **Decision, decree, policy, situation and journal texts rewritten in a war game** (`SweepEarlyKit.Decision`,
  `SweepMiddle.Text`, `SweepLateKit`). They belong to the vanilla reactions (slice 8).
- **The pictures of the new codex entries.** A kit codex entry shows the mod's own picture, and the game's pictures are
  not copied.

Also in stage 6:

- The editor's plain text box is no longer shown above a text made of parts.
- A fact kept at yes while one rule holds and at no while another holds is no longer reported as "kept by two facts".

### A memory leak in the game's Lua, found by the first run

The first stage 6 run grew to about 21 GB (6 GB of RAM and 15 GB of swap) in 31 minutes; the coordinator stopped it.
Stage 5's runs had already reached 8 to 9 GB. The game evaluates every condition and instruction with MoonSharp's
`Script.DoString`. That call compiles the string into the script's one shared bytecode list and keeps its source
text, and neither is ever freed. Conditional instructions are checked after every step and every story fragment, so
the same strings are compiled again and again. Slice 6's texts that are kept up to date (the codex entries and the
rewritten articles) run an instruction of several kilobytes on every check, which made the growth much faster.

The fix is in the runtime and covers every mod, and the game's own checks as well. `LuaChunkCache` keeps the compiled
chunk of each string and calls it again, which is what `DoString` does after it compiles. Each string is compiled once.
A string that brings its own global table, or one longer than 64 KB (the save's variable dump), still goes through
the game's own path. The cache is cleared when the game makes a new script. Probes now record the process's memory
and the cache's counts.

## Stage 6 in the game

Three headless runs from the playtest save of turn 4. Each signs "Call Up the Brenas Reserve Divisions" at the first
council and gives the General Staff full authority. At the second council each takes the war room back ("Clear the
table. I'll run this phase myself."), so a phase fought on the map follows a settled one. The first run was stopped
at 31 minutes by the memory leak described below. The second (22 minutes) ran to the end of the third council. The
third (15 minutes, after the fix) ran to the opening of Phase II.

| Check | What the run showed |
|---|---|
| The council gives the Staff full authority | "The General Staff has my full authority. Fight this phase as you see fit, and bring me the ledger when it's over." `Plan_Delegated` is yes |
| Phase I settled, no war map | "settled without the map (on a fresh board): ours 11.2 x 0.83 vs 20.19 (luck 1) = 0.46 -> repulsed; tiles [75-,84-,86-]; dead ours 3, theirs 2" |
| Losses and ownership | Tiles held 54 to 51; phase facts: 0 taken, 3 lost, 3 of ours and 2 of theirs lost; the totals of the dead, 3 and 2; "the last phase was settled" yes |
| The dispatch | The Phase I report ("Zille Holds"): "The King had left the conduct of the phase to the General Staff, and the Staff, which fought it under his full authority, will have to answer for the result ... Rizian casualties are put at 2,578 men" |
| The next council | Council 2 opens at turn 5 on the Staff's line: "The General Staff ran the last phase under your seal, Your Majesty. Do we keep the reins for this one ...?" The last result is "missed" |
| A map phase after a settled one | Phase II opens on the war map, and "the last phase was settled" goes back to no. Its dispatch opens "For the second time, Zille has held ... the objective the opening phase had failed to take" |
| Settled again | At council 3 the King delegates again (`Plan_Delegated` yes) |
| Articles rewritten | The Herald's "Zille Waits for Liberation" in place of the game's announcement story (photographed) |
| The war's news | The declaration, GRACE, the markets and the embargo (turn 4); "Smolak's Ceasefire Offer Rejected", "Lespian Navy Closes the Strait of Kreleck", "Valgsland Denounces Lespian Piracy" (turn 5); city stories after Phase II; "Hegel Threatens Rizia over Wehzek Miners" and "A Submarine Fails to Return" (turn 6). Pages photographed |
| Articles hidden | The game's Rumburg articles are not in the turn 4 Geopolitico while the war holds |
| Codex | The Strait of Kreleck and the Bludish Freedom Front, each with its war paragraph (photographed); the game's Wehlen entry opens (the appended paragraph is below the fold) |
| Memory | After the fix: 3.0 to 3.4 GB for the whole run, with no swap. By the turn 5 probe, 24,558 strings had been compiled and 1.1 million runs had come from the cache |

House Sazon's +1 at turn 6 (from stage 5): the decree's row still holds. In stage 5's run A, and in this stage's
second run, the turn 5 gang war decision was answered with "Choke their funding", and the game's recount takes one
point off House Sazon for that (`HouseOpinions_DecisionsFour`). The two cancel. It is the game's own count, not the
port.

Open from these runs:

- **A settled phase's ground is not carried onto the next phase's war map.** Phase II opened with 54 tiles held after
  Phase I's settlement left 51. The settlement writes the board to the game's war save, but the war flow clears that
  save when no operation is in progress (`WarFlowManager.Setup`). Even with the operation marked in progress (tried in
  the third run), the next phase was set up from the operation's own board. A map phase carries its ground some other
  way, which needs to be found.
- `War: phase facts: NullReferenceException` once when a map phase ends (also in stage 5); the phase facts were still
  right.
- The tiles held read 0 between phases after a map phase (also in stage 5).

Runs: 31 min (stopped by the leak), 22 min and 15 min. Evidence (transcripts, probes, screenshots, the game log and a
memory trace) was kept outside the repository.

Closed in stage 7 (see below).

## Slice 7 in detail: the treaty, the war's end, the victory scenes and the national map (F20, F21, F26)

The importer's new part, `late.ts`, ports what 3.1 built from C# after the war.

| 3.1 source | In the port |
|---|---|
| `ZilleTreaty.Panels`, `Install`: three paged panels (Kreleck, Mave Nortus, Wraclawitz) | 3 choice panels, 19 pages, 75 terms. Each option sets its term and moves the "Negotiation Leverage" bar; the conditions (Rico held, Mave Nortus occupied, a city held) are the 3.1 rules with the kit's city flags |
| `ZilleTreaty.RegisterTalk` and the lines `ReactionsForeign` adds to it | One conversation of 408 nodes (27 shared sections, 5 action options): the hub before the draft, the panel the outcome calls for, the recount, the verdict, the trims and threats, the signing read aloud clause by clause. Nothing left out. It opens the port's panels by name |
| `ZilleTreaty.Schedule`: the turn after the war, from step 9, until held | Placed with a scene of step 9 of each turn from 5 to 10, titled per outcome (18 scenes in all), shown while the war is over, no treaty is held and the turn is later than the war's last |
| `ZilleTreaty.OnStep`, `ApplyMap` | Routines: Auremina to Rizia, Mave Nortus freed, Rizia's troops out of the Zille cities after a recognition; the threat made at the table kept for the perception rows |
| `ZilleTreaty.Publish`: the papers on the signing | Not converted: each article joins a list of sentences chosen by the terms (`string.Join` over a filtered array), which the translator can't write as a text yet |
| `VictoryParade.OnWarEnded` | A routine: +6 opinion for a liberation, +2 with Zille city held, -1 after a ceasefire the King sought, -3 for a lost war |
| `VictoryParade.RegisterTalk`, `OnStep` | The parade in Zille (after a liberation) or the homecoming in Zille city (after a divided war): one conversation of 48 nodes, placed in step 10 of turns 5 to 9 and the first step of turns 6 to 9, shown once after the treaty |
| `StrategicMap.ApplyLayer`, `Compose` | Two map paints (Brenas colours, or the Crown's after the Turn 7 administration choice) over the game's Zille layers, from 3.1's district index picture: 45 districts, the four cities' districts following their city flags (a treaty can cede them), the others the land tiles the operation leaves Rizia; the orange Wehzek band, 7 pixels wide |
| `StrategicMap.ApplyIsles` | Three map paints: Rotsla and Wals in the layer's main colour once the Treaty of Kreleck returns them, on the national map (Brenas or the Crown's colours) and on the world map (moved off its small Zille layer, stage 14) |
| `StrategicMap.OnStep`: badges and Zille city's token | Map place statuses: Front Line on the Zille event while the war is fought, Divided Territory after it while Rizia holds a Zille city, Under Occupation on Mave Nortus and Jales while Wehlen holds them. Routines show Zille city's token under military, then civil administration |

Mapped by hand, and why:

- The kit's statuses are records of the mod: Under Occupation has its own line of text in the game's icon and colour.
- Divided Territory reads the four Zille city flags: ground held without a city doesn't show it.
- The Mave Nortus talks keep the subtitle "Schoolhouse on the armistice line" whether or not the town is occupied.

Not converted, for later slices: the war counted in the Turn 6 House of Delegates election (a change to a game
conversation's script, slice 8), the phase-by-phase public opinion, the treaty's news, the end-of-game summary rows and
the compass title (F21), and the credits line.

## Stage 7 in the game

Three runs, headless, with the editor's export of the port installed. Run A played a new campaign from turn 1 to turn
6; run B started from run A's turn 6 save; run C from run B's turn 7 save.

| What | Run | What it showed |
|---|---|---|
| Phase I settled, then Phase II on the map | A | Phase I settled at turn 5 ("repulsed; tiles 75, 84, 86 taken"). Phase II opened with 51 land tiles held, the number the settlement left (stage 6: 54), with Wehzek units standing on 75, 84 and 86 in the screenshot. The held tiles read 51 between the phases (stage 6: 0), and no phase facts error |
| The kept list of tiles held | A | `War_Op_NorthernCrown_HeldTiles` lists the 51 tiles after the settlement, gains 1, 11, 22, 33 and 39 as they are taken in Phase II, and keeps the 32 the phase ends with |
| The national map, painted | A, C | Zille in Brenas colours only where the war tiles held say so, the rest of the region in the game's own colours for land Rizia doesn't hold, and the orange front band along the edge. With the tiles changed by a playtest action, the painted ground and the band followed: five districts round Zille city, two, then nine in the south-west |
| The paint after the war | B | After the ceasefire, the war's end and the unsigned treaty, the paint stays on the ground Rizia holds (the probes). The map place badges (Front Line, Divided Territory, Under Occupation) were not looked at in these runs |
| The treaty | B | The ceasefire the King asked for, then the armistice talks at turn 7 step 9: the hub, the Mave Nortus panel (5 pages, the leverage bar moving with each term), the recount, Smolak's refusal and the King walking away. `Treaty_Kind` "none", the refusal kept |
| The homecoming | B | The turn 7 step 10 scene after a divided war: no parade, the walk to the harbour, the old square's sign back on the wall. `Victory_ParadeOffered` set, the war's-end opinion applied once |

Found and fixed after the first runs:

- The paint's first picture showed the whole layer. The copy of the layer was given its own material before it was
  first switched on, and showing it put the layer's own material back. The paint's material now goes on after the copy
  is shown, and is checked for a few frames after.
- A flat fill took the layer's shape, so a part where the layer draws nothing (an isle the layer leaves to its
  neighbour) was never painted. A flat fill now takes the region picture's shape (in the self-test).

Runs: 21 min (A), 9 min (B), 2 and 2 min (C, before and after the fix). The game used 3 to 4.4 GB while playing; loading
a save peaks higher for a few seconds. Evidence was kept outside the repository.

## Slice 8 in detail: the game's own conversations (F16, F27)

3.1 changed 103 of its conversations, as its dialogue database split them, from C#: lines and options hung off the game's lines (`Talk` injections with
hooks), rules added to the game's lines (`Vanilla.Require`), changes run after them (`Vanilla.AppendScript`), and a line
of the game swapped for its own (`Talk.Variant`, a `Require` and a hook from the same line). The importer's new part,
`vanilla.ts`, ports all of them as game conversation edits: one item per 3.1 conversation, 103 items. They edit 59 of 4.0's
conversations: 4.0 holds several of 3.1's in one (the seven epilogues are one conversation now). The AN declaration's
branch (slice 2) is left out, as are the AN diagnostics and the rules slice 5 already ports with the decrees (the
Turn 4 House of Delegates' two, which the first import wrote twice).

Every item has the war's rule under **These edits apply only while** (`ZilleWar.War_Declared == true`), so a peace
game plays every one of these conversations as the game wrote it (the peace-game rule).

What 3.1 did, and how much of it applies on 4.0:

| 3.1 | Count | In the port | Applies on 4.0 |
|---|---:|---|---:|
| Nodes hung off the game's lines (line hooks: taken instead of the game's line while their rule holds) | 1,791 hooks | 606 "add lines after / before" edits, each an if-chain of the hooks at one place, with shared sections and "continue at" the game's lines | 606 of 606 |
| Options added to the game's menus (option hooks) | 332 hooks | 289 "add an option to the menus after these lines" edits | 289 of 289 |
| A line of the game swapped for 3.1's while a rule holds (`Talk.Variant`) | 129 | "replace the text" with a rule | 129 of 129 |
| Rules added to the game's lines (`Vanilla.Require`) | 986 | 430 "only if" edits (the rest are the swaps above); a rule on a condition of the game becomes lines before it that end the conversation while the rule fails | 430 of 430 |
| Changes after a game line (`Vanilla.AppendScript`) | 20 | "add changes", or a change block before the line | 20 of 20 |
| **Edits** | | **1,474**, 3,412 of 3.1's nodes | **all** |

All 1,474 edits apply automatically: none needed mapping by hand. The importer checks them by compiling them against the
dialogue index; an edit that doesn't fit would be listed in the report with its reason, and none is. The rules in them
have two kinds of notes in the report: 19 compared with `nil` (now compared with the item's starting value) and 10 read
the war strength meter, whose starting value is 8.

A node 3.1 reached from several of the game's lines is written once per place it hangs off (about 1.6 copies each):
the 4.0 edits can't share a section across places.

**New in the kit for this slice** (the form, the compiler, the runtime's ops, a test and the lesson):

- **"These edits apply only while"**: one rule for every edit of a game conversation edit. Added lines and changes wait
  on it; a rule on a line holds only with it; a replaced text and a "continue at" only while it holds. While it
  doesn't, the conversation plays as the game wrote it.
- **Add lines before** a line, a condition or a step of the game. The game's links to it go to the new lines, which go
  on at it.
- **Edits on the game's conditions and steps.** A condition of the game ("Only if …") takes lines and changes after it,
  where it holds or where it doesn't; a step (a change, a hub or a jump) takes lines and changes after or before it. The
  script view makes them clickable.
- **Continue at one of several lines of the game** (the game takes the first whose rule holds), and **a game option in a
  new menu**: a menu of added options can also offer the game's own options at that place.

How 3.1's places became 4.0's: a 3.1 entry is found by its articy id. A 4.0 condition was three 3.1 entries with one
articy id, the condition and its two outcomes, so a hook on the condition becomes "before" it and a hook on an outcome
"after it, where it holds" or "where it doesn't". A conversation's start pin is the first node of its container
("before" it); an end pin is the end of the conversation.

**The Turn 6 election counts the war.** 3.1 added to the House of Delegates tally at the start of its calculation
(`VictoryParade.cs:52`): +3 to the RNC after a liberation, +1 with Zille city held, +2 to the RPP after a lost war
(+1 if the King asked for the ceasefire). A second change (`SweepEarlyT6Home`) moves the middle and lower class votes
the same way. Both are now edits of `Turn06_A_CouncilMeeting`: a change block before the calculation's first condition,
and changes after the class votes, behind the war's rule. The game adds up the tally with `+=` and compares at the end,
so the order is the game's.

**The treaty's news.** 3.1 builds each article from sentences the terms choose: `string.Join(" ", new[] { On("Gold") ?
"…" : null, … }.Where(x => x != null))`, `"…" + (a ? x : y) + repText`, and the places from the map after the treaty. The
translator now keeps such a text as its pieces, and the importer writes each paragraph as a text made of parts, one part
per piece, written once when the article is published. Pieces that meet without a space ("the province" + "; prisoners
…") become one part with a choice per combination. The places are list facts (the Wehzek towns left, the cities Rizia's
troops leave after a recognition). All 5 kinds are converted: 13 articles (12 made of 3 to 28 parts, one plain) and
the 2 threat articles, from 0 in stage 7. The cities Rizia leaves after a recognition are kept per city by the map
routine, which runs before the news, as 3.1 did.

Fixed on the way:

- **A switch case's `when`** (`case "border" when Liberated:`) was dropped by the C# parser, so the border article was
  always the liberated one. The parser keeps it now, and the interpreter and the translator read it.
- **Each phase's result for the game's conversations** (`War_Zille_Operation{1,2,3}_Won` and `_Partial`): 3.1 set them
  when a phase ended, and the game conversation patches read them. The phases' ending changes set them now: won when the
  aim the council chose was taken, partial when a city of the aim was won but not all.
- 11 memory items 3.1 used without registering them (the AN session's votes): they are memory items with a starting value.

Importer result (all slices): 13 conversations, 1,102 items, 902 memory items; 0 compile errors, 22 warnings, 66 not
converted, 1 problem (a decree row of the game's that this game index doesn't recount, as in stage 7).

## Stage 8 in the game

Seven runs, headless, with the port exported into the game by the editor's compiler. Runs D, F, G and H start from the
same turn 6 save of the war route, with the same driver and the same answers; runs E, E2 and E3 from the turn 7 save
after the ceasefire.

- **D**, the war route as saved: Phase II under way.
- **F**, the same, with the war's rule turned off by a playtest action (`War_Declared = false`): a probe of the gate.
- **G**, the same, with the operation set to won and over (a playtest action): the election after a liberation.
- **E**, turn 7: the game's conversations after the ceasefire, then the treaty talks, steered to a signature.
- **E2** and **E3**, turn 7 again: the treaty with more terms ticked (the Mave Nortus clause among them); E3 opens
  Mave Nortus' panel before and after.
- **H**, turn 6: the council meeting alone, after the fix below.

| What | Run | What it showed |
|---|---|---|
| The edits in the game | all | `zille-war → conversation edits: 1486/1486 applied` in every load report (the port's 1,476 and slice 5's 10), no errors in the log. The final import leaves out 2 duplicates (1,484) |
| The war in the game's conversations | D | 27 of the port's lines in three of the game's conversations: 10 at the football match (Titus doubling the gate checks, the minute's silence for the fallen in Zille, the collection boxes for Zille's families, Rusty's call-up papers), 4 at the council meeting (the King's opening quip, Hugo on the RPP reading the casualty lists, Elena's fuel figures), 13 at the religious briefing (the Dastnurist sanctuaries, with a menu of three new answers). The screenshot shows Titus' line under the game's own |
| The gate | F | The same three conversations as the game wrote them: none of the 27 lines, the game's own quip and the game's polio speech. Everything else in the transcript is the same, line for line, apart from the war's own calls, which wait on the same rule |
| The election, the war fought | D, F | RNC 3, RPP 7 in both: the RPP wins the House. 3.1 counted nothing while the war was fought, and neither does the port |
| The election after a liberation | G | RNC 10, RPP 5: the RNC wins. On top of D's tally: +3 for the liberation, and the middle and lower classes each moving one vote from the RPP and two to the RNC, as 3.1 wrote it. Hugo: "The Rizian National Coalition had an excellent showing… Thank Zille for the lion's share", then the liberation lines (screenshot) |
| The war after the ceasefire | E | 19 of the port's lines in turn 7's own conversations: 18 at the House of Delegates (the RPP's excess profits tax on the war industries, the King's answer, Azaro's purse) and an option at the Derdia talks ("Once we reclaim the rest of Zille…") |
| A signed treaty | E | The Mave Nortus talks played through the terms panel (five pages), Smolak's refusal, "Show me which lines are choking you", the cut clauses and the reading. Signed: `Treaty_Signed`, kind `border`, `Treaty_Trimmed`, `Treaty_MapApplied` all true; the Wehzek towns left as a list fact ("Auremina, Isor and Nanta"). Then the homecoming without a parade |
| The treaty's news | E, E2 | The Royal Herald leads with "A Border at Last Through Zille", written from the terms: in E the border and the line through the province; in E2, which kept the Mave Nortus clause, one more sentence, "Wehlen's soldiers also vacate Mave Nortus." (screenshots) |
| The treaty's map change | E2, E3 | With the Mave Nortus clause signed, `MaveNortus_Occupied` turns false and the city's panel loses its "Under Occupation" flag (screenshots before and after, in E3) |
| A swapped option, said | H | The council's opening quip: the button and the King's line are both the port's ("Good day, everyone. Unless it comes off the front…"); in D the King still said the game's line |

Found and fixed after the first runs:

- **Rules written twice.** The Turn 4 House of Delegates' two rules from 3.1's decree file were ported by slice 5 and
  again by slice 8; slice 8 now leaves the decree files' rules to slice 5.
- **A swapped option said the game's line.** 3.1's option (a button with no menu text of its own) showed and said the
  same words; the port replaced only the button. Both are replaced now (run H).

Runs: D 10 min, F 9 min, G 7 min, E 14 min, E2 5 min, E3 5 min, H 4 min. The game used 3 to 3.7 GB while playing; loading a save peaks near 5.9 GB for
a minute. Evidence was kept outside the repository.

## Stage 9: the gates on the game's scenes and instructions

3.1 kept 15 of the game's scenes and parts of 18 of its conditional instructions from running while the war was on
(`Vanilla.Gate` and `Vanilla.GateInstruction`, in EarlyBookkeeping.cs, EarlyT4.cs, EarlyT5.cs, EarlyT7.cs, AuditT6.cs,
LateState.cs, WorldEmbargo.cs, FinishManus.cs and WorldPress.cs). The importer (`tools/zille-import/gates.ts`) reads
them all, the six that 3.1 applied from `LateState.OnStep` included (it runs that method to see them), and writes:

- 14 game scene gates from the 15 scene gates (two gate the same decision, and their rules are joined): the Sordland
  investment and bond purchase, the Wehlen negotiations, the Zille resistance funding (twice), the Wehlen drugs, the
  Zille negotiations, referendum, referendum interference and call with Smolak, the Derdia and Wehlen mediation, the
  Pales reconstruction annex, the east trade penalty and the royal yacht's extra costs;
- 18 game instruction gates from the 18 instruction gates: twelve of the Zille reports and news of
  NarrativeSupport_Zille_Part1, Part2 and Part3, the Pacifist King trait in three turns' late traits, and Manus' fate
  in two instructions (every row).

All 33 of 3.1's gates are converted, with 3.1's rules (city flags rewritten as everywhere else); none is left in "not
converted". Checked offline: the merged database (MergeTest against the game's 4.0 data) has the rule on all 14
scenes and on exactly the rows each of the 18 instruction gates names, and keeps the game's own rule in front of it.
The runs planned for it were stopped for low memory before they started; they ran in stage 10 (below).

## Stage 10: the game's memory, and the gates in the game

### Where the memory went

Stage 9's runs sat at about 5.1 GB while playing, loaded saves at 5.8 GB and twice died at the 6 GB cap during the
merge; stage 6 had reported 3.0 to 3.4 GB. The memory traces of every run since stage 6 show the same shape: 4 to 6 GB
for the first minutes, then a drop of 1 to 2.5 GB at some later moment (a turn's start, or a minute after a save loaded),
when both collectors happened to run. Stage 6's figure was taken after that drop; stage 9's runs were short and never
reached it. So nothing new was leaking. The cost was the merge, which grew with the port (17 s in stage 9, 10 s in
stage 6), and the garbage it left behind:

- Each read of a game text through `VeinsDatabaseManager.jsonByName` copies it out of the game (the dialogue file is
  137 MB of UTF-8, 275 MB as a string), and each write makes a new game string. The merge read and wrote file by file
  and mod by mod: with Zille and the five test mods, `MergeTest --boundary` counts 777 reads (3.9 GB copied out) and 93
  writes (2.2 GB of new game strings: the dialogue file six times). The kit files' checks (the scene orders, mostly) read
  ConversationData 574 times, because the current-text lookup rebuilt its index on every call.
- Afterwards neither collector looked again for a while. The .NET heap stood at 1.6 GB after the merge with about
  0.1 GB of it live (offline), and the game's collector kept the replaced texts, and later its own texts, which the
  game drops once it has parsed them (`DropConsumedJson`).

Checked and not the cause: the Lua chunk cache (11,381 strings compiled in a whole council; a size cap or an LRU would
make it worse, since MoonSharp keeps every compile whether or not the cache does), the game index and dialogue indexes
(not rebuilt while the stamp holds, and not kept), the texts kept up to date (small, short-lived strings), and the
playtest's screenshots and transcript (written as they come). The probes' .NET section stays at 80 to 100 MB of heap
through a whole run.

### The fix (runtime, for every mod)

- **One working copy.** `DatabaseMerger` now works on a `MergeDb`: each game file is read once and kept as UTF-8, every
  mod's files, conversation edits and lookups work on those bytes (`JsonMerge.MergeUtf8`, the edits' commit), and each
  changed file goes back to the game once, at the end. A merge that changes nothing returns the same bytes, and the
  vanilla and current lookups rebuild their index only when the file's bytes are new. The merged database is byte for
  byte the same as before (MergeTest on the stage 8 and stage 9 exports, old and new runtime).
- **Collect at the two moments the garbage is made** (`Memory.cs`): after the merge and after the game drops its texts,
  a full .NET collection that compacts the large object heap, and one of the game's heap. They take 60 to 170 ms.

Offline, same game data and mods (`MergeTest --boundary`):

| | stage 9 | stage 10 |
|---|---|---|
| reads from the game | 777 (3.9 GB copied out) | 35 (407 MB) |
| writes to the game | 93 (2.2 GB of new strings) | 30 (421 MB) |
| .NET allocations during the merge | 10.9 GB | 3.9 GB |
| peak memory of the merge test | 3.7 GB | 2.4 GB |

In the game (MelonLoader, the stage 9 run repeated: the turn 6 save, played to the end of the council):

| | stage 9 (runML) | stage 10 (M1) |
|---|---|---|
| merge | 17.0 s | 8.2 s |
| process at the end of the merge | 5.5 GB (sampled just after; two runs died here at the cap) | 4.0 GB, 2.5 GB after the collection |
| main menu | 5.1 to 5.7 GB | 3.1 to 3.3 GB |
| loading the save (peak) | 5.8 GB | 3.5 GB |
| playing the council | 5.1 to 5.2 GB | 2.6 to 2.9 GB |
| .NET heap (probe) | | 84 to 97 MB (101 MB committed) |

The two gate runs below (turn 5 save) stayed at 2.6 to 2.95 GB while playing, 3.3 GB loading the save.

### KitLoader

The same run on KitLoader (K1, interop already generated): merge 7.7 s, 3.9 GB at its end and 2.4 GB after the
collection, 3.3 GB loading the save, 2.5 to 2.7 GB playing, .NET heap 79 to 91 MB (96 MB committed), 248 assemblies
loaded (MelonLoader: 313). The transcript is line for line MelonLoader's, all 15 milestones pass, and mod images load
(the two-argument `LoadImage`; no `MissingMethodException`). So KitLoader now runs about 0.1 to 0.2 GB below
MelonLoader. Stage 9's extra 0.9 GB was its first start, which generated the interop assemblies in the game process
(455 MB left after the generator unloaded) before the same heavy merge, and the collectors' timing. Il2CppInterop 1.6.0,
tiered compilation and loading the 144 interop assemblies up front show no cost worth changing; the loader is
unchanged. The first start still generates (about 3.6 GB at its peak, once).

### The gates in the game

Two runs from the war route's turn 5 save, to the start of step 4: A as saved, B with `Variable["ZilleWar.War_Declared"]
= false` set at load. The playtest probe now has a "gates" part: for each mod gate, the rule as the game has it and
whether it holds, the game's own part and the mod's part, and for a scene the game's own `IsEnabled`.

| Gate | A: war declared | B: war turned off |
|---|---|---|
| Turn05_FPnT_WehlenNegotiations (scene) | not enabled, never offered | enabled, and the game offers it at step 1 |
| Turn08_FPnT_ZilleNegotiations (scene) | not enabled | enabled |
| Turn9_FPnT_ZilleReferendum (scene; the game's own rule holds) | not enabled | enabled |
| Wehzek citizens report (instruction, step 2) | game part holds, row does not; stays false | set at step 2 |
| Watchtower news (instruction, step 3) | game part holds, row does not; stays false | set at step 3 |

In B the two variables are set at the steps the game's own rows name (2 and 3); the stage 8 run, without gates, had both
set by turn 6. The other gated scenes follow their game rule in B (for the Sordland, Wehlen drugs, Derdia mediation,
Pales annex and royal yacht scenes it is false on this save), and the resistance funding gates
(`War_Zille_Liberated == false`) hold in both.
Turn05_Decision_EastTradeReduced_Penalty can't show its gate on this save: its own rule is false (no trade warning).

Runs: M1 4 min, K1 4 min, A and B 2.5 min each. Evidence (transcripts, probes, logs and memory traces) was kept
outside the repository.

Stage 11 took up the open items (below).

## Stage 11: the last parity items

### New in the kit (forms, checks, compiler, runtime, tests, docs, lessons)

- **Decree wording with versions.** A game decree edit's name, description, cost line and added paragraph can have
  versions by rule (the text-versions block). With the field's own text left empty, the game's text is shown while no
  version holds (`$valueFrom` of the game's field, never copied), so a peace game reads as the game wrote it; an added
  paragraph with versions is added only while one holds. The check warns when the game's own text has `{…}` values and
  versions fall back on it. The importer turns 3.1's war-only texts and its priced cost lines (`CostFn`, per energy
  price) into versions: 5 war-only texts, 16 priced cost lines (2 cost lines it can't express keep the game's).
- **HUD line conditions in the game index** (format 9): each `HUDPeriodicStatModifierData` line has its own `rule`. A
  game line hidden while a rule holds gets the mod's rule as its own when it has none, and is still `(its rule) &&
  !(rule)` when it has one. The form shows the line's rule.
- **`$insert`** (runtime): rows put into one of the game's lists at a position, in order, skipping a row the list has;
  MergeTest case. **Summary or title rows** (new type, form 5S): rows among a summary segment's or the ruler's title
  rows, first or after a number of the game's; the form lists the game's rows (from the index, format 9) and where
  yours go. A segment shows its first row that holds.
- **Credits lines** (new type, form 6C; `kit/Credits.json`, runtime `CreditsKit`/`CreditsBridge`): a heading, names
  and roles at the start or the end of a story's credits; the runtime gives the credits panel a copy of the story's CSV
  with the rows in (quoted where they hold a comma). MergeTest case.
- **Game text edit "from the day the game shows it"** (textedit `when: "shown"`): the text is written once, the first
  time the record's own "shown" item turns yes (read with `$valueFrom` of its `IsEnabledVariable`), only if a rule holds
  that day, and kept as it read then; versions and parts are put together that day, after the facts. An empty result
  keeps the game's text. Decisions have no such item; the check says so. Test and lesson note.
- **Map place statuses on an event place are refused** (check): the game (4.0) shows statuses on cities and countries
  only. A status put on an event place is never put on, silently (seen in the game: `AddTokenStatusImmediately` on the
  Zille event place leaves it bare; the game's own data puts none on an event place). Found in this stage's runs: the
  Front Line badge of stage 7 was on the Zille event place and never showed. Test.
- Playtest: a paged panel's picks can be given page by page (`"3|1||1|2,4"`); the probes now describe the summary
  page (each segment's row that holds, the title), the credits as the game reads them, the statuses on the map places,
  and each decree's notice.

### The port (importer)

| 3.1 | Now |
|---|---|
| War-only decree texts, priced cost lines (`VanillaDecrees`, `VanillaDecreesAll.CostFn`) | versions of the game decree edits' wording (above) |
| `VanillaDecreesAll.FixDecreeNews`: two decree news slips | game text edits, always (Royal Decrees are the part of a peace game the mod changes) |
| `LateState.UpdateSummary`: the war's rows on the summary page | summary rows before the game's on `Rizia_SummarySegment_2`: liberated, all cities back, divided along a new border or the armistice line, lost with or without cities; two list facts name the cities |
| the summary's eight fact rows (casualties, treaty, prisoners …) | left out: a segment shows its first row that holds, and in an ended war one of 3.1's three war rows before them always holds, so 3.1 never showed them |
| "the Restorer" (`LateState`) | a title row after the game's first three, while `ZilleWar.Title_Restorer` |
| `CreditsLine` | credits lines at the head of Rizia's credits |
| `VictoryParade.OnPhaseResult` | a routine: +1 for a phase that took its aim or won a city, -1 for one that lost a city, once per phase, booked when the War Council's facts on the last phase are current |
| `SweepEarlyKit` press (97 articles and reports, the Pales incident stories among them) | 93 game text edits "from the day the game shows them" (109 edits, title and text), reading a fact of the war's state (`ZilleWar.SE_State`: active, won, divided, defeated, ceasefire); a text 3.1 edited in place (`o.Replace`) is read from the game's text in the dialogue index. 4 left: two read a list of the game's values, two compute a value with changes |

Mapped by hand: 3.1 kept an item's state the first step it was enabled in a declared war, so an item shown before the
declaration was rewritten when the war began; the port writes it the day the game first shows it, and an item shown
before the declaration keeps the game's text. 3.1 also re-checked its rule each step; the port checks it that day.

### In the game

Four headless runs (MelonLoader), each from a save of the war route:

| What | Run | Seen |
|---|---|---|
| Summary rows | E11 (turn 11, a lost war) | as saved, segment 2 shows row 5 of 16: "Rizia lost the war for Zille, leaving Wehlen with a tighter grip on the region."; with the war set to liberated, row 0: "After a quarter of a century under Wehzek rule, Rizia took Zille back by force of arms.", on the summary page (screenshot) |
| The Restorer | E11 | with `Title_Restorer` yes, the title's first row that holds is row 3 of 17, "the Restorer" (the game's rows 0-2 don't hold) |
| Credits | E11 | the Rizia CSV the panel reads starts "The Zille War (Wleeaf Edition)", "\"Wleeaf, Taceddin Sancak\"", then Torpor Games; the other stories' rolls unchanged |
| Decree wording versions | T5 (turn 5, war) | the levies decree shows the war paragraph ("With the Kingdom at war, the dukes know …", screenshot); Pharmaceuticals, Timber, War Profits Tax their war paragraphs; Pharmaceuticals its war cost; the energy purchase its line at the day's price ("At Low Global Energy Prices") |
| Papers as they ran | T5, T6 | `Turn05_Montaklar_ArmsExhibitionInLespia` reads the game's text until it is shown (step 3), then the war version; in T6 it was written at turn 6 with the war on, and after a ceasefire was set at turn 7 (`SE_State` "ceasefire") it still reads the war version |
| Under Occupation | T6, B7 | on Mave Nortus, on the map (`IsStatusInToken`) |
| Front Line | B7, B8 | on the Zille event place it never appears (a status added there by hand doesn't either); moved to Zille city's place, it is on the map at the next step while the war is fought |
| Phase opinion | T6 | booked once for the last phase (`Council_OpinionPhase` 0 to 2) and not again |
| Map place statuses | B7 | a status added on an event place by hand is not on it afterwards (the reason for the new check) |

The other treaty kinds and a refused treaty were not run again: the saves of the war's end (turns 7 and 8 of the
playtest campaign, ceasefire and signed treaty) were replaced when T6 played from turn 6 into turn 7 (the game keeps
one turn save per turn of a campaign; the README now says so). Stage 10's signed treaty ("terms") stays the proof of
the treaty in the game. The decree panel's notice was not seen either: no war decree turned available during a run
(the probes report it per decree).

Memory: 2.7 to 3.0 GB playing, peaks 3.5 to 3.6 GB at the merge or loading a save (stage 10: 2.6 to 2.9 GB, 3.5 GB); T7's peak was 3.9 GB, at the merge.
Runs: E11 3 min, T5 2.5 min, T6 4 min, T7 3.5 min, B7 2 min, B8 2 min. Evidence was kept outside the repository.

## Stage 12: text told over the phases

### New in the kit (forms, checks, compiler, tests, docs, lessons)

- **What each phase keeps** (war operation field `keeps`): memory items of the mod (facts about the phase just
  fought) copied once when each phase ends, as `<item>_P1`, `_P2` …, with a kept flag per phase
  (`<Set>.War_<op>_Kept<n>`). One conditional instruction does it (`<op>_Keep`, row n: `phases played == n && kept n ==
  false`), placed after every other one of the mod and before the texts written once, so it copies current facts.
  Checks: a kept item not in memory, an empty row, a group over an operation that keeps nothing (warning).
- **Told for each phase** (a group of parts in a text made of parts): its parts are told once for every phase played,
  in order (or only the first or the last that says something), each phase a sentence or a paragraph. In the group a
  kept item reads as that phase left it and the operation's "phases played" is the phase's number. It compiles to a
  Lua `for` over the phases, with `Variable["X"]` of a kept item read as `Variable["X_P" .. k]`. Form: "+ Add parts told
  for each phase…" in the parts block; the preview shows the group. Check: an unknown operation.
- **`:R`**: a number in Roman numerals (`{…_PhasesPlayed:R}` writes "Phase II").
- **Parts that start with punctuation** run on with no space (", retaking Mave Nortus", "."), so a sentence can be cut
  into parts where its clauses change.
- Tests (the copies and their types, the Keep rows, the order facts < copies < text, the loop run in a real Lua with
  two phases and with a phase not played, punctuation parts, the checks), README, content types, a lesson ("Tell a war
  phase by phase").
- **Saves are protected** in `tools/run-headless.sh`: every save file is copied (reflink) before the game starts and
  put back when the run ends, however it ends; the run's own saves are kept in the snapshot's `made/` folder
  (`~/.local/share/modkit/save-snapshots/`, the newest 10 kept). `KEEP_SAVES=1` leaves them in place. (Replaced
  2026-12-15: Steam Cloud brought the deleted saves back; runs now use a Proton prefix of their own, see "Test runs
  leaked saves into the player's game" below.)

### The port (importer)

| 3.1 | Now |
|---|---|
| `NewsWire.PublishOperationResult`, `OperationReports`: the papers and embassies on each phase (42 pieces, Phases I–III) | all 42: news and reports per variant 3.1 can print, published by one routine per phase once the phase's facts are kept (`Kept_k && phases played == k`); the texts are parts written once, reading the War Council's and the dispatch's facts |
| `WorldVoices.Editorials` and the papers on a divided war's end and on the ceasefire | ported (the calendar 7 of 7, the war's end 4 of 4) |
| Codex "The Zille War", "Auremina", "Isor" (built over the phases with `Enumerable.Range`) | parts with a group told for each phase; all 5 new entries and all 22 amended game entries are now ported |
| `Front.All`, `Front.Phase` (the phases fought, each with its aim, its result, the cities it won and lost) | the operation keeps 33 facts per phase (the aim, the result, the cities gained and lost, 14 lists of names); the translator reads `Front.All.Select(…)` as a group told for each phase |
| Cost lines of removing the base and the increased income tax (`-{n} Budget Per Turn`) | versions of the cost line that show the memory item |

The translator learned what this needed: values of the mod's own classes (fields, getters, methods), patterns with
properties (`{ Won: true } p`), a `return` deep in nested blocks, loops over lists read from the game (unrolled),
counts of up to 8 items compared with a number, choices that hold "nothing", headlines and report titles with values.

### In the game

Five headless runs (MelonLoader) from the playtest campaign's turn saves; every save was put back after each run
(checked against the copies kept from stage 11).

| What | Run | Seen |
|---|---|---|
| A phase kept, and its papers | P1, P1b (turn 5, after Phase I) | on the first step `Kept1` turns yes (`Council_LastAim_P1` "Zille", `LastWon_P1` no), then the routine publishes once: the Royal Herald "Before the Walls of Zille", Mark Farus "Within Sight of the Harbor", Geopolitico "Wehzek Garrison Holds Zille City", the Voice "Zille Was Supposed to Be the Easy Part", each text written from the phase's facts (screenshot) |
| Phase II papers | T1–T3 (turn 7) | "The Army Holds Its Ground Before Zille", "Zille City Holds a Second Time", Farus "The Same Hill", the Voice "The Same River, the Same Graves" (screenshot) |
| The codex history told for each phase | P1, P1b | "The Zille War" ends "Phase I failed to take Zille." (screenshot) |
| Treaty: accord | T1 (Mave Nortus, Rizia keeps its claim) | `Treaty_Kind` "accord", signed, no peace; Geopolitico "Rizia and Wehlen Sign an Accord, but Leave Zille Unsettled" |
| Treaty: recognized | T1 (Wraclawitz, recognition) | "recognized", peace; "Rizia Recognizes Wehzek Zille", "The King Signs for Peace", "The Price of Wraclawitz" |
| Treaty: renounced | T1 (Kreleck, Wehlen renounces) | "renounced", peace, leverage 23; "Wehlen Renounces Zille Forever" (screenshot), "Wehlen Signs the Treaty of Kreleck" |
| Treaty: border | T2 (Kreleck, the border at the strait) | "border", peace; "Wehlen Recognizes Rizia's Border at the Strait" |
| Treaty: terms | T3 (Wraclawitz, Rizia keeps its claim) | "terms", signed, no peace; "Rizia Signs Terms in Wraclawitz but Keeps Its Claim" |
| A refused treaty | T2 (Mave Nortus, leverage -9) | "No. Absolutely not.", then "Then we're done. No treaty.": kind "none", `Treaty_Refused`, nothing published |
| Income tax cost lines | P1b | "Remove Income Tax" shows "-3 Authority / -1 Budget Per Turn" with the income tax line at 1 (screenshot) |

T1 and T2 played three treaties each in one run: after the first, a playtest action set the war's end another way and
cleared the treaty, and `talk` opened the next. 3.1's outcome rules pick the panel (Kreleck after a liberation, Mave
Nortus while Rizia holds Zille city, Wraclawitz otherwise).

Memory: 3.4 to 3.9 GB playing, 4.2 to 4.4 GB at the end of the longer runs. The rise comes in steps when a panel opens
(the newspaper, the codex, a decree: 150 to 350 MB each, partly given back), while the .NET heap grows by about 130 MB
over a run, so it is the game's own panels, not a leak of the kit. MemAvailable never went under 4.8 GB. Runs: P1 2.3
min, T1 8 min, T2 7.7 min, T3 4 min, P1b 2.4 min.

### What still differs from 3.1

Each item, and why:

- **Codex pictures**: the game's codex pictures are not copied; since stage 13 each new entry shows a piece of the
  mod's own war map.
- **3.1 saves**: carried over when loaded (stage 13, “Older saves”), the war board included.
- **Phase facts in saves made before stage 12**: a war saved by an older build has no kept copies of the phases
  already fought; only the phase played after loading is kept, so the codex history and the phase papers start there.
- **The Kreleck isles on the world map**: drawn since stage 14 (a map paint moved off the world map's small Zille
  layer, as 3.1 moved its clone).
- **Front Line and Divided Territory** are on Zille city's place, seen while Rizia holds the city: the game shows no
  statuses on the Zille event place, where 3.1 had them. While Rizia holds no Zille city the map shows neither badge.
- **4 of 97 sweep press items**: two read a list of the game's values (`Gossip_Winery`), two compute a value with
  changes (the ATA and SO supply reports).
- **Sweep press timing**: 3.1 rewrote an item the first step it was enabled in a declared war and re-checked its rule
  each step; the port writes it the day the game first shows it and checks the rule that day, so an item shown before
  the declaration keeps the game's text.
- **Summary**: 3.1's eight fact rows are left out (never shown in 3.1 either, above).
- **Decree costs**: 3.1's fix of which item shows the Nurity state religion article is not ported (a text edit
  changes texts, not that item).
- **The decree panel's notice**: left to the game (it lights it itself), not seen in a run.
- **Shared sections in conversation edits** (about 1.6 copies of a node per edit): not changed. The design: a section
  placed once at item level and linked by id from the other edits (the runtime's fill keeps ids that aren't `$` names);
  a `$next` can't be shared, so the linking edits need their own exits.
- **Gaps 6 and 8**: not taken up (not needed for parity with what players see).
- Older items still listed in the report: the War Council's board between phases, holding the line at the first
  council, the liberation's surrender of the last garrisons, the supply war's lever news and three of its stories, the
  armistice, defeat and refugee cards naming towns, two recount rows, 13 lines that read the war's strength with 3.1's
  default, and about 150 decision, decree, policy and journal texts rewritten in a war game (with the vanilla reactions
  they belong to). The report (`kit-port/report.md`, 49 not converted) has each with its reason.

## Stage 13: memory settled, dead news, 3.1 saves

### Memory, with numbers

The same playtest (P1b: the playtest campaign's turn 5 save, the first step, the news, the codex history, a decree)
run on MelonLoader with the game's RSS sampled every 10 s, then a longer one (T1, turn 7, three treaties):

| Run | Build | Playing | Peak |
|---|---|---|---|
| V1 | vanilla: no story mods, the runtime armed | 2.5–3.4 GB | 3.43 GB |
| C1 | stage 12 as committed (modkit 8e9c0df, kit-port 4880b95) | 3.3–4.6 GB, rising to the end | 4.58 GB |
| S1 | the stage 11 build (kit-port 32c5672) on the same runtime | 2.7–3.4 GB | 3.38 GB |
| F2 | the fixes below | 2.3–3.4 GB | 3.44 GB |
| F3 | the fixes, T1 (stage 12's T1: 3.3–4.3 GB, peak 4.34) | 2.6–3.5 GB | 3.46 GB |
| G1 | the stage 13 import, P1b | 2.4–3.3 GB | 3.35 GB playing (3.68 one sample during the merge, as in every run) |

With the fixes the mod costs what vanilla costs. The transcripts of F3 and stage 12's T1 are the same, line for line.
Stage 12's reading ("the game's own panels") was wrong. The runtime had not changed between stages 11 and 12; the mod
had, in three ways that each cost memory:

- **A long text checked on every step was compiled again each time.** The codex history (154 KB of Lua, its rule
  `true`) ran after every step and scene. Strings over 64 KB went past the runtime's chunk cache to MoonSharp, which
  keeps every compile forever. Fixed in the runtime, for every mod: long strings are cached by a SHA-256 of their text
  (`LuaChunkCache.LongKey`).
- **Texts made of parts repeated their tests.** The translator's rules repeat the whole chain of conditions above each
  part, so one text was 412 KB of Lua and ConditionalInstructionData grew from 1.5 MB to 41.6 MB. Fixed in the
  compiler: a test that several rules of one text share is written once, as a lazy memo (`sharedRules` in expr.ts;
  `m(i)` works a test out the first time a rule asks and keeps it; a group told for each phase forgets its own each
  phase). The file is now 8.1 MB and the longest instruction 61 KB. 322 changed instructions were run old and new over
  25 random states each in a real Lua: no difference, no new error.
- **The load report kept whole copies of the items.** `MergeRecord.Items` held a clone of every item a mod added
  (+170 MB of .NET heap). It now keeps only the fields the load report and the playtest probe read
  (`MergeRecord.Kept`); the heap after the merge went from 236 MB to 43 MB (stage 11: 64 MB).

### Dead news and reports

| What | Why | Fix |
|---|---|---|
| “Refugees on the Road to ” (a blank place) | 3.1's `SafeTown()` returns from inside a `foreach` over the towns; the translator ended the whole method at the first return, so the later towns and the fallback were lost | the translator unrolls a loop over a known list whose body returns into nested blocks, so a return ends only its own branch: the report names Mave Nortus, Dapalle or Balle |
| Choices and branches that can never be taken (1,572 in the report) | a case of a chain repeated the cases above it with a test that contradicts them (`Tries == "3" … && Tries != "3"`) | the importer drops a case that the ones before cover (a three-valued search over the values each memory item can take, `canHold` in expr.ts), and a last case that covers everything becomes the fallback |
| Titles numbered “… After-Action Report 2” (86 news, 61 reports) | `newItem` made repeated titles unique, as for a name in the editor's list; these are what the player reads | the importer keeps the title as 3.1 wrote it |
| 12 Phase III embassy reports never shown | 3.1 builds them after `if (x.Final) return;`, and Phase III is always final | an item no change publishes or shows is left out, and said so in the report |

New kit checks, so the class can't come back unnoticed: a choice of a text part, a version or an `elseif` branch of
changes that is never taken (the ones before cover every case, or its rule can never hold); a title that ends with a
space or has two in a row (“as if a name in it were missing”). The import's warnings went from 34 to 22, with no
dead choice left.

### 3.1 saves

**What happened before**: a 3.1 game loaded with the kit build started from the mod's starting values. Its game save
holds none of the mod's values (SuzerainModdingKit kept them in `moddingkit/<save>.json`), so the zille4 campaign's
turn 6 save (mid-war: Phase I took Zille, Phase II stalled short of Auremina but took Nanta) loaded as a peace game:
`War_Declared` no, no council, no calls, the vanilla Zille resistance decision on turn 7 (run Z0, and Z1 before the
fix below).

**What was built** (a standard kit feature): **Older saves** (`saveimport`, kit file `SaveImport`). It says where an
older version kept its values (the save itself, or SuzerainModdingKit's files), copies the values whose names are the
same, and sets memory items from rows written over the older values (`Old("Set.Name")`, `InList`, `Part`, and
`Shown("Set_News_Name")`, which reads the save's entity updates: was that article published, that report shown). The
copies a war operation keeps of its lists of names are worked out again for each phase played, and the war board kept
in the save gets the new names of the phase scenes and unit types, so the next phase resumes from it. The runtime
carries a save over once, when it is loaded, and never a new game or a save made with this version; the game sets its
variables to their defaults after `LoadSaveFile` returns, so the runtime runs the script again at that moment
(`LuaEngine.SetVariables` / `ApplyVariableDump`) and before the first steps, and runs it as plain Lua
(`LuaEngine.ExecuteRaw`: `RunInstant` takes articy-style statements one by one). Tests: the kit file, which saves are
carried over, the values as Lua, the records shown (MergeTest); the script run in a real Lua over an older save's
values, and the checks (editor tests); a lesson.

The importer fills it for 3.1: every value of the same name (309 of the 438 in the turn 6 save); the phases played and
kept, and each phase's aim, objective, result and cities (from `War_Zille_Operation<k>_*` and `State_History`); the
cities held (`War_Objective_Captured_<city>`, and the Rizian towns from `<town>_Occupied`); the stories printed once
(3.1's `World_Done` list); and every guard that keeps a story from being published twice, turned yes when 3.1 had shown
what it publishes; the war board's `WarFragment_Zille_<k>` and `City_<town>`.

**Tested on the real save** (the zille4 campaign's turn 6 TurnSave from 3.1, its `moddingkit/` file beside it; nothing
constructed), with the playtest driver:

- Z2: the values hold after the game resets its variables. Two phases played and kept; aims Zille and Auremina;
  objectives Harbor and Wall; Phase I won, Phase II not; Zille and Nanta taken, Auremina and Isor not; the Rizian towns
  held. The turn 6 calls and War Council 3 are open. But at step 2 the port published again what 3.1 had already
  printed (21 stories, 39 reports: the declaration's papers, Phase II's, the levers'), because its guards didn't know
  what 3.1 had done.
- Z3, with `Shown()` and the guards: no old story or report comes back. The three reports published at step 2 (home
  front, mothers, occupation) are new on turn 6: 3.1 had not shown them yet. The codex's war entry shows its picture.
- Z4: the calls and War Council 3 read the carried-over facts (“Golden flags now flew over Zille and Nanta, while our
  actual objective sat stubbornly ringed in silver”; “Auremina held against us”). Phase III given to the Staff settled
  on a fresh board, though: the board in the game's active save still had 3.1's names. It had been renamed in the
  save object loaded, which is not the one the war reads later. Now the runtime also renames a board kept under an
  older version's names before each phase is set up, from the loaded specs (an older version's names are never this
  one's, so this needs no memory of the load).
- Z5, the phase on the map: it begins with 81 land tiles held, exactly the 3.1 board's (a fresh board: 54), with
  Nanta's side ours. After 11 war turns the war ends in the armistice (“Armistice Divides Zille”, “The Golden Banner
  Stays Over Zille”), Kept3 set, PhasesPlayed 3.
- Z7, the Staff again: “settled without the map (on the board the last phase left)”, 9 names renamed before the phase.
  It ends in the same armistice.
- Z8, the map again on the final runtime: 9 names renamed before the phase, 81 tiles held, Zille's city token on our
  side. The driver only ends turns, so Wehlen retook Nanta (“Left Behind in Nanta”). The operation “Ends Short of Its
  Objectives”, in an armistice.

### Codex pictures

The five new codex entries (The Zille War, Strait of Kreleck, Bludish Freedom Front, Auremina, Isor) each show a
square piece of the mod's own war map. That map is composed from 3.1's art by `tools/zille-import/map.py`, so it is
shippable. Each piece is toned like the codex's paper (`tools/zille-import/codex.py`, run by the importer when the
pictures are missing). No game file is used.

### Still open

Closed in stage 14, below.

## Stage 14: the gaps left before release

Each fixed at its root, in the kit where it is a class of problem, with a check so it can't come back.

- **The map paints' "not drawn" warnings, and the isles.** In 4.0 the base map, the world map and the war table are
  separate maps (`MapConfiguration.MapType` Base, World, War), each with its own layers; `MapLayerManager.Setup` runs
  for whichever is loaded. The four warnings after Phase III came from the war table, which has none of the national
  map's layers; the paints were drawn again when the national map came back. Now a paint whose layer the map shown
  doesn't have waits, with an info line, and is drawn when a map with it loads (the editor already checks that the
  layer is one of the game's). The world map's Zille layer is a 256 px picture and the Kreleck isles lie just west of
  it, so map paints have an `offset`: the region picture holds the part moved the other way, and the copy is moved
  back along the picture's axes, read from the mesh's UVs (3.1's `ShiftAlongU`, now a kit feature). The new paint
  `ZilleWar_Paint_IslesWorld` uses the mod's own picture `kreleck_isles_world` (3.1's `world_isles_index.png`, where
  its art fills the isles, so the map's own black coast stays drawn). Checked against the game's prefab: the world map
  is a 3 × 2 grid of 0.5-unit quads (4096 px tiles), the Zille layer a 0.02998-unit quad at (0.380, -0.207), so a
  layer pixel is 0.959 tile pixels, twice 3.1's 2048 px tiles with the same layout, and the 3.1 isles box lands on
  Rotsla and Wals. Tests: MergeTest (the offset reads, `LayerShift`, `Shift`), editor (the offset compiles, is checked,
  and the layer's colours on a moved paint are warned about).
- **The turn 7 Phase III paper printed its casualty line twice.** `decrees.ts` built an article's text made of parts
  from `chainOf`, a first-match chain whose last case has the rule `true`. Each paragraph of each case became a part of
  its own, and parts are independent, so the "otherwise" case's paragraphs printed beside the case that held. It uses
  `casesOf` now (each case's rule excludes the ones before). The kit warns when two parts of a text can print the same
  sentence at once (`repeatedChoices`): 2,218 warnings on the stage 13 project, none after.
- **The fourth refugee case printed the first one's text.** 3.1's `SafeTown` fell back to Mave Nortus, an occupied
  town, when all three front towns were taken. It falls back to Iza, as `AfterAction.RearTown` does (on kit-port's
  copy of the 3.1 source). The kit warns when a chain's fallback says word for word what an earlier choice says
  (`fallbackRepeats`): it found exactly the four `SafeTown` texts (the refugees, the volunteers, the defector, the
  army home).
- **The Staff found no reachable target on a resumed board.** On the 3.1 board Auremina (the Wall) is ringed by
  Rizian tiles, so the road to it is the city itself and half of it is nothing. "halfway" now takes half the road to
  the next target that has ground on the way, and when none has, the enemy's front tile nearest the target (and its
  rings). MergeTest has both cases.
- **The playtest's `after` action never fired for a phase the Staff fought.** Actions run in order, and the runs'
  `war 3 1` action before it never came due, since a settled phase never opens the war map. The settle bridge now
  tells the playtest, which passes over that phase's `war` actions with a note (and marks the phase done).
- **The release build read the war index from the local StoryMods.** `release/build.sh` makes it from the game's files
  with `tools/war-index.py` in a venv of pinned packages (`tools/war-index-requirements.txt`). The script skipped
  bundles over 4 MB, and the Marine unit's lives in a 5.1 MB one; without the cap the offline index compiles the mod
  byte for byte as the runtime's does. The game and dialogue indexes stay inputs (the runtime writes them at every
  start); a missing one stops the build with a message.
- **`npm test` with no game index** runs the tests that need none and lists the 33 groups it skipped.

Proof runs (headless, MelonLoader, the zille4 campaign's turn 6 save from 3.1):

| run | what | result |
|---|---|---|
| P1 | Phase III given to the Staff on the board 3.1 left, then turn 7; the treaty's isles set by Lua; the world map | “settled … (on the board the last phase left): advance; tiles [6+,38+,43+]” (Z7: none); “Action at "war 3 1" passed over”, then both `after …Phase3` actions ran; divided Zille drawn after the phase (30 of 45 districts, the band), the isles in Brenas olive on the national map and drawn on the world map (moved -0.25 of the picture, axes from the mesh's UVs); the four papers and the home-front report print no sentence twice (“The Last Lists” 453 characters, R6: 940, its casualty line three times); no warning in the log but Il2CppInterop's own |
| P2 | the three front towns occupied, the refugee report's turn | “Refugees on the Road to Iza”, its text naming Iza (screenshot) |
| P3 | the world map again, with the isles' fill-only picture | Rotsla and Wals in the Zille layer's mint inside the map's black coast (150 px) |


## After 2.0.0: the war map camera, and a line on the main menu

### The camera could not move at the deployment (player report)

On the first war map of 2.0.0 nothing moved the camera: not the keys, a drag, the screen edge or the wheel. The
frontline tiles that must each get a land unit were out of view, so the deployment could not be finished and the war
was blocked. The player's log ends with "War map: the camera opens on tile Tile_85 (deployment)".

**Cause.** `MapScroller.LateUpdate` puts the scroller (the point the camera looks at) on `currentTargetTransform` every
frame while it has one, and then skips all movement; `MapScroller.GoToTarget(t)` sets that target and only
`GoToTarget(null)` clears it. `CameraManager.GoToWarTileCentered(tile)` is `GoToTarget(tile)`, and the game always
follows it with `GoToWarTileCentered(null)`: `WarTileManager.LookAtTile`, `WarTokenManager.MoveCameraToTile`,
`WarFlowManager.SetupWarEventStoryFragment` (tokens: `GoToTokenCentered(token)` then `(null)` in the token cycling;
`GoToWarMapCenter` is `GoToTarget(op)`, `GoToTarget(null)`). 2.0.0's `WarMapCamera.Centre` (a postfix on
`GoToWarMapCenter` and on `WarDeploymentPanel.Show`, which opens a mod map on its middle tile) made only the first
call, so the scroller followed Tile_85 for the rest of the deployment. The bounds were not the cause.

**Fix (runtime).** `WarMapCamera.Centre` centres through `WarTileManager.LookAtTile`, as the game does (both calls),
and if the scroller still follows something afterwards it lets go with a warning. The playtest's `"focus"` on a tile
does the same. While there, the mod map's camera bounds were made to keep the view on the picture: 2.0.0 took the
outer box of the turned picture's corners, so at the edges the view slid off the picture onto the empty table; now
they are the box inside the picture's camera box less the margins the game's own bounds keep inside the Pales sheet
(`WarMapKit.CameraBounds`; MergeTest: the Pales sheet gives the game's bounds back, the Zille picture's bounds lie
inside it, a box smaller than the margins keeps its middle).

**Regression check (playtest).** A `"pan"` action (`"front"`, a tile name, or `true`) runs `PlaytestCamera`: real
input on the game's input devices (delta state events, time-stamped on the input system's clock: the first version
wrote the clock without its offset and the system dropped every event after the device's first native one), so every
gate the game puts on camera input counts. It picks a target (at the deployment the empty deployable front tile
farthest from the middle of the view), then: the wheel in and out, the screen edge towards the target, a drag with the
right button over free map (the game drags with the right button; the left one selects), W/A/S/D held (the game's Move
action has no arrow keys), then the keys until the target is in the middle of the view, the scroller inside its bounds
and the middle of the view on the picture; movement is measured on the point of the table in the middle of the view
(a drag moves the virtual camera, not the scroller), above the camera's own idle sway; at `"deploy P"` (a new action time: phase P's deployment panel is up) it then deploys a
unit onto the target, only if the tile is on screen and a click there lands on it. `"recentre": "2.0.0"` first
centres the camera as 2.0.0 did, to show the check catches the bug; `"recentre": "kit"` as the runtime does now. Each
step is logged with what blocks the camera (scroller target, `IsBlockedByUi` and its parts, UI under the pointer)
and where the input system has the pointer; the result is `playtest/camera-<label>.json`. `"menuOnly": true`
photographs the main menu and stops.

Proof (headless, KitLoader, the playtest campaign's turn 4 save played to Operation Northern Crown's first deployment;
`deploy 1` twice, then `war 1 1`):

| check | what | result |
|---|---|---|
| deploy1-0 | `"recentre": "2.0.0"`: the camera centred as 2.0.0 did | the scroller follows Tile_85; edge scroll, right-button drag and W/A/S held: the view does not move (under 0.001, the idle sway); the front tile Tile_84 never comes into view: FAIL, the player's bug. The wheel still zooms (the zoom is not held by the scroller's target) |
| deploy1-1 | `"recentre": "kit"`: the fixed runtime | wheel 0.200 → 0.100 → 0.201; bottom edge moves the view 0.232; drag 0.041; D held 0.6 s 0.074; the front tile Tile_80 in view (0.38, 0.36); the scroller inside its bounds; Infantry deployed on Tile_80 by a click there: PASS. Then "War: deployed 13 unit(s); begin the operation", phase 1 turn 1 |
| turn1-2 | phase 1, turn 1, all front tiles held: the tile farthest from the middle | zoom, edge 0.233, drag 0.072, keys 0.077, Tile_S5 brought into view at the south-west corner of the bounds: PASS; the run went on to turn 2 |

The camera bounds were [1.299..2.441, 0.042..0.378] (2.0.0: [1.104..2.578, -0.177..0.687]).

### A line on the main menu

Players could not tell whether the kit was installed. The main menu now has one more line, under the menu panel at
the bottom right and right-aligned with the game's version line, in the game's own font, size and colour (a copy of
`MainMenuPanel.versionText`): "Suzerain Story Kit 0.1.0 · The Zille War 2.0.0" (story mods by name and version; more
than two: "· N mods"; none: "· no story mods"). When a story mod failed to load or loaded with problems (the load
report's errors, missing items, condition errors, mod.json problems), a second line in a muted red says so and names
`StoryMods/load-report.json`; if the load report itself could not be written it names `KitLoader.log`. Where there is
no room under the panel (another aspect ratio) it goes just above the version line. The text is made by
`MenuMarkerText` (MergeTest cases), the line by `MenuMarker` (a postfix on `MainMenuPanel.Show`, refreshed when the load
report is written). The kit's README says what the line looks like.

## After 0.1.0's camera fix: the camera once per phase, test runs isolated

### The camera jumped back after every deployment (player report)

With 0.1.0 the camera could move at the deployment, but after each unit deployed it jumped back to the middle tile.

**Cause.** `WarMapCamera.Centre` was a postfix on `WarDeploymentPanel.Show`, and the game shows the panel far more
often than once: `WarDeploymentPanel.Setup` ends with a tail call to `Show` (`jmp WarDeploymentPanel::Show` at the
end of its code; no `Call` to it appears anywhere), and `Setup` runs again after every unit deployed
(`DeployToken`), refunded (`RefundToken`, a token clicked back), on a reset (`ResetDeployment`), from
`TemplateDeployingUnit`, and for reinforcements on a war turn (`WarPlayerActionsPanel`). So every deployment, and
every reinforcement during the battle turns, put the camera back on the middle tile. The other postfix,
`CameraManager.GoToWarMapCenter`, is called only by the phase setup (`WarFlowManager.SetupWarFragmentCoroutine`); the
runtime moves the camera nowhere else.

**Fix (runtime).** The centre is due once per phase: `WarMapBridge.Prepare` (the first step of each phase's setup)
makes it due, and the first `Show` or the game's own `GoToWarMapCenter` does it (`WarMapCamera.Open`). Later shows
leave the camera alone; the game's `GoToWarMapCenter` still centres (it moves the camera itself, at the phase setup
only).

**Regression check (playtest).** At a deployment the camera check now deploys `"deploys"` units (default 3) one after
another: the first onto the target tile it brought into view with the keys, then each onto the empty deployable tile
in view nearest the middle, after moving the camera with the keys (0.5 s, the way with most room; that move must
show). After each deployment it waits 1.5 s and fails if the middle of the view moved more than 0.01 (the idle sway
is about 0.002) or the scroller follows something. `"recentre": "0.1.0"` makes the runtime centre on every panel
show from then on, as 0.1.0 did, to show the check catches it; `"kit"` puts it back.

Two parts of the check measured the harness rather than the game, and were made to do what a player does:

- The click test on the first deployment cast a ray through the tile's transform origin and took the first physics
  hit. The game doesn't pick tiles that way (`WarTileRaycaster.HoverRaycast` takes every hit along the ray, keeps the
  tile whose mask texture is opaque at the hit, and at the deployment enters a tile only if the unit chosen in the
  panel can deploy there), and the origin lies off the tile's surface, so on the player's campaign it named a
  neighbour. Now a unit is chosen in the panel, the pointer goes onto the tile (its drawn middle, then points towards
  its corners, none under UI), and the check asks the game whether it hovers the tile (`WarTile.IsHoveringOverTile`).
- The keys before each deployment were pressed with the pointer where it was left; as the view moved, a tile's status
  icon could come under it (Fort Moridia's fort icon on the player's campaign), and the game ignores the keys while
  the pointer is over UI. The pointer now goes back to a spot of the map with no UI under it before the keys.

### Test runs leaked saves into the player's game

The player clicked Continue and got the playtest campaign ("ModKit Playtest", turn 4: Authority 15, Budget 0,
Energy 13) instead of their own.

**Cause.** `tools/run-headless.sh` ran the game in the player's Proton prefix (`compatdata/1207650`) with
`SteamAppId` set, so Steam treated each run as the game running and its Steam Cloud sync uploaded the saves the run
made (Steam's `remotecache.vdf` lists all 19, synced). The script then put the folder back as it was, deleting them
locally, but Steam does not take a deletion made while the game isn't running as one: at the player's next start it
brought them back from the cloud (restored files have mode rwxr-xr-x). The run had also changed the active save
(`Active_*.json`, what Continue loads), and Steam uploaded that too.

**Fix.** A test run never writes to the player's prefix: `tools/run-headless.sh` and loader `tools/game-test.sh run`
set `STEAM_COMPAT_DATA_PATH` to their own prefix (`TEST_PREFIX`, `~/.local/share/modkit/test-prefix`, made by Proton
with `wineboot -u` on first use and reused; a prefix under `steamapps/compatdata` is refused). Steam syncs the cloud
from the player's prefix, which the run no longer touches. The test prefix's saves are cleared before each run
(`KEEP_SAVES=1` keeps them) and `SEED_SAVES` copies saves in: a path, or a name looked up in
`~/.local/share/modkit/test-fixtures/` (the playtest campaign's turn saves 1-11, copied from the quarantined leaked
saves) and then in the player's folder, read only; a 3.1 save's `moddingkit/<save>.json` comes with it. The save
snapshots are gone (nothing of the player's is written, so there is nothing to put back). Every run checksums the
player's save folder (sha256 of every file) before and after. The playtest has `"loadFile"`: start from a save by its
file name, any campaign. A fresh prefix's first start asks for analytics consent before the main menu (the
first run in the test prefix waited there); the playtest declines it, and while it waits for the menu it says which
panels are showing.

Steam still sees the game run (it has to: the game checks ownership through it) and syncs the cloud when it exits,
but from the player's prefix: in every run here the player's save folder had the same sha256 for every file before
the run and a minute after the game exited, Steam's `remotecache.vdf` for the game did not change, and no
`steam_autocloud.vdf` appeared in the test prefix (Steam doesn't sync it). The game's process does carry the player's
`STEAM_COMPAT_DATA_PATH` in its environment (set inside Proton's launch, not by the scripts: every process up to
Proton's own has the test prefix's), but `WINEPREFIX` is the test
prefix's, and that is where everything is written.

Left for the player: the 19 leaked saves are quarantined, but Steam Cloud still holds them (`remotecache.vdf` lists
them as synced), so Steam may bring them back at the next start, as it did before; and the active save
(`Active_09-05-2025_18-35-01.json`, what Continue loads) still holds the playtest campaign until the player loads
their own save.

### Authority, Budget and Energy after the leak (checked)

The odd stats were the test save's: the Continue the player clicked loaded the playtest campaign's turn 4
(Authority 15, Budget 0, Energy 13; the active save still held it). The player's own zille4 campaign holds:

| save | Authority | Budget | Energy |
|---|---|---|---|
| 3.1 `ManualSave_28-11-2026_22-23-26` (turn 4 step 6, before the war) | 5, +4 a turn | 1, +9 | 3, +0 |
| 3.1 `ManualSave_30-11-2026_19-15-32` (turn 4 step 7, the war declared) | 2, +6 | 4, +4 | 3, -1 |
| kit `Autosave_15-12-2026_11-06-44` (turn 4 step 10, the war declared) | 2, +8 | 5, +2 | 3, -1 |

Worked out as the game does (`HUD.GetActiveStatModifiers`: the sum of the `Variable` of every modifier listed on the
stat whose `Condition` holds; the game's 4.0 definitions with the mod's lines patched in), from each save's
variables and, for the 3.1 saves, the values carried over from `moddingkit/<save>.json`: every total equals the one
the save holds, and each war line counts once (kit save: War Expenditures -2, Disrupted Maritime Trade -1, Rumburgian
War Credit Repayments -2, the embargo -2, Import Duties +1 on the Budget; War Fuel -1 on Energy; Fervor +1 on
Authority). The 3.1 save before the war gives 3.1's own totals with the kit's definitions. The kit save and the 3.1
war save differ because the two games were played differently (in 3.1 the Caleqabiz lease, Authority -1 and Budget
+1, and Rumburgian tutelage, Authority -1; in the kit game Valgsland hostile, shipping -1, and a free-press decree).

In the game (headless, test prefix, copies of the player's saves): the 3.1 save loaded through the kit shows
Authority 5 (+4), Budget 1 (+9), Energy 3 (0) on the HUD, its 3.1 values; the kit autosave shows Authority 2 (+8),
Budget 5 (+2), Energy 3 (-1), each war line once. Nothing in the kit or the 3.1 import changes them.

Played on from the autosave (phase I by ending turns only, so Wehlen took Dapalle), turn 5 opened with Authority 5
(+4), Budget 7 (+2), Energy 2. Budget and Energy moved by their per-turn totals. Authority moved by +3, not +7:
the turn's total is worked out afresh at the turn, and Power Projection's Authority modifier had gone from +1 to -2.
Power Projection (`RiziaDLC.Country_Military_PowerProjection`, 2 → -1) is the game's sum of its `PowerProjection_*`
instructions; worked out from both saves, rows and totals match the saves, and the -3 is the war's: three units lost
(17 left, a band lower: -1), the stockpile from half full to low (the "Rally the reserves" choice and the fighting:
-1), and Dapalle occupied (the mod's war-outcome row: -1). Below 0 the situation is Weak, and Weak's modifier is -2.
The deployed units themselves cost nothing: the mod's rows count them back in (`Army_Unit_GrandTotal_Deployed`).
Also on the turn: the Xina export quotas -1. 2 - 1 + 4 = 5.

## 2.0.1: a won war returns Zille to Rizia (player report)

A player who won the war saw Zille still Wehzek on the national and world maps. The cause was in the port, not in
4.0: 3.1 wrote the war's outcome into the game's own state every step (`LateState.OnStep`: `ApplyOutcome`,
`KeepWehlenHostile`, the Wehlen flags a war makes false, `PublishImperii`, the text swaps of `OverrideTexts`), and the
importer ported none of it. It read only the gates `LateState.Register` set up. So in 2.0.0 nothing ever set
`RiziaDLC.ZilleReturn_Success` or ran the game's `MapChange_Zille` (the instruction that shows the Brenas or Crown
Zille layer, the world map's Rizian Zille and flag, Zille city and Nanta as Rizian cities, and hides the Zille event
place). The divided-Zille paint stops at a liberation, as 3.1's did, so the map fell back to the game's Wehzek Zille.
`Outcome_ZilleDivided` and `Outcome_ZilleLost` were never set either, so the decrees and decree rows that read them
never applied, and none of the game's own branches for a returned Zille (71 of its flow conditions read
`ZilleReturn_Success`) nor the mod's liberated versions of its reports could be reached.

`late.ts` now ports `LateState.OnStep`:

| 3.1 | Now |
|---|---|
| `ApplyOutcome`, liberated | routine `ZilleWar_Routine_Outcome_Liberated` (each step until applied): `ZilleReturn_Success`, who governs Zille (the Turn 7 debate's answer, else the Crown), the Reclaimed Territories line, the AN protocol, the lease and the referendum cleared, `EvaluateConditionalInstruction("MapChange_Zille")` |
| `ApplyOutcome`, the Turn 7 answer after a liberation | routine `ZilleWar_Routine_Outcome_Administration`, before turn 9; it also runs `MapChange_Zille` again, so the layer follows the answer (3.1 left the map as the liberation drew it) |
| `ApplyOutcome`, divided or lost | routines `ZilleWar_Routine_Outcome_Divided`, `_Lost` |
| `KeepWehlenHostile`, `PatchRelationsInstruction` | foreign relations `ZilleWar_Relation_WehlenAfterWar` (Hostile, standing at most -6) and `_WehlenAfterTreaty` (Unfriendly, standing kept between -4 and -1; 3.1 set -3) |
| the Wehlen flags `OnStep` turned off | routine `ZilleWar_Routine_WarKeepsWehlenFlagsOff` |
| `PublishImperii` | the Royal Herald's article and routine `ZilleWar_Routine_ImperiiNews`, translated from the method |
| `OverrideTexts`, `Swaps` | game text edits `ZilleWar_Late_*` (the reunion article, the Nanta festival, the Smolak reef, Operation Sanctuary's camps), read from the list |

All of it is behind `ZilleWar.War_Declared == true`, so a peace game stays the game's own. The routines check every
step, so a 2.0.0 save of a won war is mended at its next step.

In the game (headless, test prefix, KitLoader; the same turn 6 save of the playtest campaign, Phase III on the map with
all four cities taken, probed and photographed at turn 7 step 1):

| | 2.0.0 (the released zip) | 2.0.1 |
|---|---|---|
| `ZilleReturn_Success`, `War_Zille_Liberated` | false, true | true, true |
| national map | Zille in Wehzek colours with its orange border, the Zille event place, no Nanta | Zille in the Crown's colours (the Turn 7 debate not yet held), Zille city and Nanta as Rizian cities |
| world map | the Zille corner beside Iza Wehzek | Zille Rizian |
| Wehlen | `AtWar` still yes, standing 8 | Hostile, standing -6 |
| saved and loaded again | | the same |

Another run of the released 2.0.0 that let the enemy retake the cities in Phase III ended with a lost war; its summary
row ("Rizia lost the war for Zille …") read right, since a lost war needs nothing written into the game's state.

## 2.0.4: what the first import left out

The audit of 2026-12-22 compared every record 1.5.0 writes at run time with the ones 2.0.3 carries. The first port had
dropped, without saying so, whatever its translator could not follow: about 230 stories, reports, texts, routines and
scenes. The import runs again with those cases covered, and three tools keep it honest:

- the report `import.ts` writes counts what it skipped, by source file, so a gap shows;
- `merge.py` puts the new import together with what was written by hand since 2.0.0, so a later import loses nothing;
- `check-state.py` lists story memory that something reads and nothing sets (3,424 items read, 0 never set).

What came with it: the funding decisions of turns 5 and 7 reach the war, the Royal Crackdown on Su Omina clears
`Situation_Order_SuOmina_Destabilizing`, Manus's fate, Smolak's ceasefire papers, Ricardus's promise, and The Council
After Konstantium. Every new edit of the game's text waits on `ZilleWar.War_Declared`, checked offline for all of them.

Still not ported: the status texts of `Rizia_City_IntelHub`, the arms-export option's gate, the envoy tokens' statuses,
`SmolakT8` (unreachable in 1.x), the Nurity article and the Zpana dam fix, situation cards that name towns, and the codex
pictures.
