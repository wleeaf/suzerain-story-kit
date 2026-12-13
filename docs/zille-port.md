# Porting the Zille War to the Story Kit

Milestone 6 rebuilds the Zille War from the kit's standard content types. The 3.1 mod has 114 C# files. It was built with
Suzerain Modding Kit 2.4 and Pixel Crushers, so it does not run on 4.0. The port turns the whole mod into an ordinary kit
project that anyone can open and edit in the editor. The feature numbers (F1–F34) are those of
[zille-inventory.md](zille-inventory.md).

This page covers stage 1:

- the plan;
- the importer, `tools/zille-import/`;
- the first slice, proven in the game.

## The importer

```
node --experimental-strip-types tools/zille-import/import.ts <zille-war repo> <out dir>
     [--index game-index.json] [--dialogue dialogue-index-StoryPack_Rizia.json] [--war war-index.json] [--db31 db31.json]
```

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

**How far the structurer gets on the whole mod.** Run over all 19 of the mod's own conversations (1,778 of the 7,540
nodes; the rest are injected into game conversations, which are edits rather than block trees), with a 2 GB cap:

- 6 conversations come out clean: the road to war, the balcony speech, the council after Konstantium, the homecoming,
  the Turn 8 Smolak call and the victory parade.
- 12 come out with 1 to 47 distinct problems each. Nearly all are gap 5 (an `if` inside an instruction, mostly the
  strength meter's clamps) and a few are gaps 6 (sequences) and conditions comparing with `nil`.
- 1, the War Council (2,230 nodes), does not fit in 2 GB, because of gap 9 below.
- Branches that rejoin away from a common end are copied, once per path. Alvarez's call (369 nodes) copies 290 sections
  and comes out at 14.7 MB of blocks; the treaty (408 nodes) at 2.9 MB.

**Other modules:**

| Module | What it does |
|---|---|
| `structure.ts` | Turns a 3.1 dialogue graph into the kit's block tree. It follows the Pixel Crushers rules: the first valid non-player child, else a menu of the valid player children, else the end. Branches join at post-dominators. A menu that options loop back to becomes a question menu, and an italic option becomes an action option. |
| `lua.ts` | Turns 3.1 Lua into the kit's expressions. `Variable["X"]` becomes `X`, `~=` becomes `!=`, `X = (X or 0) + n` becomes `X += n`, and `PlayLoopedMusic` becomes `PlayMusic`. It reports what it cannot express. |
| `refs.ts` | Measures every reference the mod makes to the game (next section). |
| `scenes.ts` | Finds every scene the mod adds at run time, with its title, place and kind. |
| `board.ts` | Builds the Phase I board. |
| `reports.ts` | Writes the dispatches. |
| `vars.ts` | Infers the memory item types. |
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
| F1 | Declaration and the roads to war | Conversations: the road to war after Konstantium, the balcony speech and the homecoming. Conversation edits: the AN branch, the King's reply flags and the declaration script. Memory items. | Automatic content; hand placement (C# `OnStep` offered the scenes). **Road to war and balcony done in slice 1.** |
| F2 | War state, outcome words, relation lock | Memory items; rules that keep derived flags (auto-run instructions); foreign relation (relation lock) | Hand. The flags were recomputed in C# each step. |
| F3 | Campaign definition: one operation, three phases | War operation with three phases, objectives, a win rule, an ends-early rule and loss counters | Hand. The objective order is chosen at run time. **Phase I done.** |
| F4 | Operation build on the war engine | War operation board: tile setups, supply lines, cities, layouts | Automatic. The mod's planning code runs in the importer. Phases II and III depend on the front, which the game's snapshot carries over (F7). |
| F5 | Custom war map | War map with its picture and 134 tiles (outlines traced from the 3.1 masks, neighbours from `zille_tiles.json`) | Automatic. **Done.** |
| F6 | Garrison and the strength meter | Board layouts, one per strength tier, picked by rules on `ZilleWar.War_Zille_Strength` | Automatic. **Done for Phase I.** |
| F7 | Front carry-over between phases | The game's own resume of a multi-phase operation; Wehlen's landings as war events | Gap: no war event adds enemy units mid-war (small to medium). |
| F8 | The War Council | Conversations | Mostly gap: about 400 sentences are assembled in C# from state at run time, not built with Talk (see big gaps). |
| F9 | Delegating to the General Staff (auto-resolve) | None | Gap (big): a phase cannot be resolved without opening the war map. |
| F10 | After-action dispatch and result reports | Reports (win and lose) | Partial: the dispatch is written for fixed outcomes. Gap (big): text that changes with the phase played. **Two outcomes done for Phase I.** |
| F11 | City capture and loss events | War events (capture) opening decisions with options and effects | Automatic, from the `CityEvents` tables (slice 2). |
| F12 | Supply war levers | Memory items, decisions and conversations, news, auto-run rules | Hand (rules); content automatic |
| F13 | Calls and the call scheduler | Conversations placed per turn with rules; scene order | Hand. Priority-based choice of 0 to 4 calls becomes rules. |
| F14 | Call contents | Conversations | Automatic (Talk) |
| F15 | Foreign attitudes and grudges | Foreign relations, memory items, rules | Hand |
| F16 | Reactions inside other conversations | Game conversation edits | Automatic (articy anchors) |
| F17 | 50 new Royal Decrees | Decrees with approvals, resource lines and lasting changes | Automatic from the C# tables, through the interpreter |
| F18 | About 78 vanilla decree edits | Game edits of decree records (fingerprinted) | Automatic |
| F19 | HUD lines, recompute rows, Overview cards | Resource lines, lasting changes, situations | Hand and automatic |
| F20 | The peace treaty | Conversations, choice panel, conversation edits | Automatic content. Gap check needed: the vanilla negotiation panel. |
| F21 | Endings, consequences, victory scenes | Ending, conversations, memory items, rules | Hand |
| F22 | About 95 news keys | News articles | Automatic where the text is fixed; gap where it is assembled (see big gaps) |
| F23 | About 110 reports on map tokens | Reports | Same as F22 |
| F24 | Vanilla text overrides | Text edits of game records ("while a rule holds") | Automatic |
| F25 | Codex | Codex entries and codex edits | Automatic; the generated history paragraph is a gap |
| F26 | The national map: divided Zille, badges, tokens, isles | Map place statuses, token subtitles, places | Partial. Gap (big): painting part of a region. |
| F27 | Vanilla conversation patches (about 120 conversations) | Game conversation edits | Automatic. Every anchor resolves (table above). |
| F28 | New conversations (about 25) | Conversations | Automatic (structure); placement by hand |
| F29 | War facts | Memory items and auto-run rules | Hand |
| F30 | Scene order within a step | Scene order (after, before, holds the war table, holds the turn's end) | Hand, from the scheduler's tiers |
| F31 | Save and load handling | None needed: kit content is part of the game's own database and saves with it | Dropped |
| F32 | Expression plumbing (Lua exposure, `LuaFix`) | None needed: 4.0 expressions read mod variables directly | Dropped |
| F33 | Diagnostics and self-test | The kit's playtest driver and load report | Dropped |
| F34 | Main menu badge, packaging | `mod.json` name and version | Dropped. The badge is not needed. |

Totals:

| Route | Count | Features |
|---|---:|---|
| Automatic | 12 | F4, F5, F6, F11, F14, F16, F17, F18, F24, F27, F28, plus F22 and F23 where the text is fixed |
| Automatic content, hand-mapped use | 10 | F1, F2, F3, F12, F13, F15, F19, F21, F29, F30 |
| Partly blocked by a gap | 8 | F7, F8, F9, F10, F20, F22/F23 (assembled text), F25, F26 |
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

### Big, blocking a full port

1. **Text built from state.** The War Council (F8), the after-action dispatch (F10), much of the news (F22), reports (F23)
   and the codex history (F25) assemble sentences in C# from the war's state. A kit text is fixed. The kit needs one of:
   - values inside text, such as `{ZilleWar.X}` and number formats;
   - paragraphs chosen by rules inside one news article, report or line.

   Either one ports most of this content automatically, because the interpreter can list the sentence templates and their
   conditions.
2. **Auto-resolve (F9).** There is no way to settle a war phase without the war map: no "resolve" outcome that books
   losses and ownership.
3. **Map painting (F26).** The kit cannot paint part of a national-map region in another colour, or show a front band.
4. **Mid-war enemy units (F7).** No war event lands enemy units on a tile.
5. **Logic in changes.** Instructions have no if/else. For example, the strength meter's clamp `if x < 3 then x = 3`
   cannot be written. Most cases can be rewritten as two guarded rules, but not inside one option's effects.
6. **Links from a mod conversation into a game conversation, and sequences.** The 3.1 mod jumped into vanilla dialogue
   and used Pixel Crushers sequences for camera and sound. The structurer reports both; there is no kit field for either.
7. **Project size.** The editor keeps the project in `localStorage` (pictures go to IndexedDB). The whole mod, about 7,500
   dialogue nodes, may approach the browser's limit. Moving the project into IndexedDB would remove that limit.
8. **The 4096-pixel picture cap.** The Zille map sheet is 11,761 pixels wide. It is scaled to 4,096, which is legible on
   the war table but softer than 3.1.

9. **No shared sections in a conversation.** Blocks form a tree with no "go to", so a branch that rejoins the
   conversation where not every path meets is copied into every path that reaches it. The mod's large calls and the War
   Council rejoin like this everywhere, and the copies multiply. The kit needs a named section in a conversation that
   several places can continue into (as Pixel Crushers links do), or the structurer must split such a conversation into
   sub-conversations, which the kit cannot chain either.

### Smaller, worked around in the port

- 3.1 city flags (`ZilleWar.War_Objective_Captured_<Town>`) become the kit's city flags (`ZilleWar.Unit_City_<Town>_Captured`).
  The importer rewrites every rule that reads them.
- Scheduling done in C# `OnStep` hooks becomes placements and rules. The report lists each one with its source line.

## Slices

| Slice | Content | Status |
|---|---|---|
| 1 | The road to war after Konstantium, the balcony speech, the King's reply at the AN, the Zille war map, Phase I with its garrison tiers and result reports | Done (stage 1) |
| 2 | The AN route (F1 rest): the injected AN branch, the homecoming, war state flags (F2), city capture and loss events (F11) | Next |
| 3 | The War Council (F8) and Phases II and III (F3, F4, F6, F7) | Needs gaps 1 and 9 first (and gap 4 for the landings) |
| 4 | Supply war, calls and attitudes (F12–F15, F30) | The large calls need gap 9 |
| 5 | Decrees and lasting modifiers (F17–F19) | |
| 6 | News, reports, codex and text overrides (F22–F25) | Needs gap 1 for assembled text |
| 7 | The treaty, endings, victory scenes and the national map (F20, F21, F26) | Needs gaps 2 and 3 for full parity |
| 8 | The vanilla conversation patches (F16, F27) | Mostly automatic; can run in parallel with slices 3–7 |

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
