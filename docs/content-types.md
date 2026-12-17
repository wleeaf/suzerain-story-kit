# Standard content types: design

Goal: everything a story mod needs, wars included, is a **standard content type**: a documented format, a form in the
editor, a compiler that turns it into game data, and a load-report check. The Zille War is then rebuilt only from these
types, so any writer can make a mod of the same size without code.

Inputs: `zille-inventory.md` (what the Zille War is made of, F1 to F34) and `veins-content-notes.md` (how Suzerain 4.0
stores the same things).

## 1. Two layers

**Story types** compile to the game's own database records. The runtime merges them like conversations today and needs
no code for them. This covers nearly everything except the war board.

**Kit types** describe things the game keeps in Unity assets rather than its database (the war board, unit types,
objectives, new map places, images). The editor writes them to `StoryMods/<mod>/kit/<Type>.json`, and the runtime
builds the game objects from them through small Harmony bridges. Their format is ours, documented here, and versioned.

```
StoryMods/<mod>/
  mod.json
  data/<GameFile>.json        story types, compiled (what exists today)
  kit/<KitType>.json          kit types: WarOperation, UnitType, Objective, WarMap, MapPlace
  images/<key>.png            mod images, referenced as "mod:<mod>/<key>"
  project.modkit.json         the writer's project (all types, in editor form)
```

## 2. Building blocks every type uses

These exist once in the editor and the compiler and every form reuses them:

| Block | What the writer sees | Compiles to |
|---|---|---|
| Rule | rows "Budget is at least 2", game tests ("Holds a position", "Map place has a status", "Keepsake is in the collection" …: game functions that give a value, compared with yes, no or a number), or code | a condition string |
| Changes | rows "Budget goes down by 2", action rows (among them the cues "Play music", "Play sound", "Stop the music", "Camera looks at", "Camera back to the map", picked from the tracks the game's own scenes play), a row for every other game function the editor offers (`lib/luafns.ts`: "Joins the conversation", "Put someone in a position", "Add a status to a map place", "Start conversation at once" … by plain name, the rest through "Call another game function"), each value with a picker of its kind (a character, a map place, a status, a decree, a number, yes or no …), and "if *rule* then *changes* otherwise *changes*" rows; or code. The twelve functions that are empty in 4.0 (AddNews, AddReport, AddJournalEntry, FocusToken, WaitForMessage, WaitforMessage, the five Open…Panel, End) are never offered, and warn when typed; a value of the wrong type or a name neither the game nor the mod has is an error. A step made only of portrait rows (joins, leaves, a title, a name, a portrait part) just before a line runs in that line's stage directions, since the game runs the instructions after a line while that line shows | an instruction string; one with an "if" is written whole as Lua (`if Variable["Set.Name"] > 3 then … end`), which the game runs as it is |
| Lasting change | "Every turn: Budget −1 while *rule*" (a resource line), or "House Azaro +2 while *rule*", or "military spending held at −5 while *rule*" (a number the game recounts) | `HUDPeriodicStatModifierData` appended to the stat; for a number the game recounts, a row `$append`ed to the recount's last bucket (raised or lowered by, or set to, the amount); otherwise an apply/reverse `ConditionalInstructionData` (see 7) |
| Text | plain text with `{Set.Name}` values (`{Set.Name:N0}` writes a number with thousands separators), and other versions of a long text, each "shown while *rule*"; or a long text made of parts: each part its first choice whose rule holds (a part with none left out), joined with a space (a choice that starts with punctuation, “,” “.” “;”, runs on with none), a part may start a new paragraph (an empty paragraph is left out), kept up to date or written once, the first time a rule holds, and then kept as written | values: left for the game, which fills them in when it shows the text. Versions: the field reads one memory item of the mod (`{Set.Text_<item>_<field>}`), which a conditional instruction rewrites every step and scene (and the runtime runs again just before the game fills in a text that reads it, so a decision opened mid-war shows the version that holds then), in Lua, with the first version whose rule holds and its values filled in (the game fills in values in one pass, so a value inside a value would stay as written). Parts: the same memory item, filled by one Lua function that adds each part's choice and closes paragraphs; written once adds a yes/no memory item (`…_Written`) set with it, and its conditional instruction comes after every other one of the mod, so the facts it reads are current; if it has not fired when the game fills in the text, the runtime runs the mod's facts once and then it. `:N0` is done in Lua, so it works only in a text the mod fills (versions, parts). **Told for each phase**: a group of parts told once for every phase of a war operation that was played (or only the first or last one it says something about), each phase a sentence or a paragraph; in it, what the operation keeps for each phase reads as that phase left it and its “phases played” is the phase's number (`{…_PhasesPlayed:R}`: Roman numerals) | a Lua `for` over the operation's phases, each phase only if its kept flag is yes, with `Variable["X"]` of a kept item read as `Variable["X_P" .. k]` and "phases played" as `k`; a text kept up to date with such a group is put together after the copies are made |
| When and where | turn and step, or next to a game event, or "opened by" another item; map place | `$steps`, `AssignedToken` |
| Memory | yes/no, number and text items of the mod | `_Variables` + the pack's `VariableSets` |
| Picker | any game or mod item of a given type, by readable name | the item's `NameInDatabase` |

Closed game vocabularies (decree categories, severities, colours, relation levels, unit classes) are fixed choices in the
forms, never free text.

## 3. The catalogue

Each type lists: the form (what a writer fills in), what it compiles to, and where it is used in the Zille War.

### Story types (no runtime code)

| Type | Form | Compiles to | Zille War |
|---|---|---|---|
| Conversation | exists today; "it comes up again" adds more times the same lines come up, each with its own title, subtitle, moment, map place and rule; **music**: the usual track of the game's conversations of its kind (new conversations; Rizia: Administration R_ByThePeople, Personal R_Sunrise, Security and order R_GridlockLight, Foreign policy R_Negotiations, the others R_UpInTheAir; Sordland and Neutral Lens have their own), a track the game's scenes play, silence, or none of its own, the map's music going on under it (conversations saved before the field; the game stops a conversation's music when it ends) | dialogue, fragments (one `ConversationData` per time, all opening the same dialogue), flow; the music is the dialogue's first node, an instruction `PlayMusic("R_Sunrise", "R_Sunrise_Loop");` (or `StopMusic();`), as 112 of Rizia's 113 conversations start theirs | F1, F8, F13-14, F28 |
| Decision | title, description, hub texts, options (text, rule, changes), when and where, changes when it opens and after any option | `DecisionData` | F11 city events, mid-war choices |
| Choice panel | title, pages (pick one or several, or carousel), options with rule and changes, bar and counter, what opens after | `PagedDecisionPanelData` + pages + options | F20 peace treaty |
| Decree | title, description, category, decree panel, cost text, available if, blocked if (+ message), when enacted, councillor reactions (one row per councillor), hidden until turn; counsel before it is enacted (a rule, a message and a conversation: while the rule holds, signing it shows the message and plays the conversation instead, which enacts the decree with "Enact decree" if the player goes ahead, as Rizia's Grand Vizier does; the game's `RiziaDLC.DecreeCounsel_DecreeNameInDatabase` holds the decree's name meanwhile) | `DecreeData` (`DecreeCounselCondition`, `DecreeCounselConfirmationText`, `DecreeCounselConversation`) + generated `DecreeApprovalData` | F17 |
| Game decree edit | pick a game decree, then change fields (or add a paragraph to its description), "also available if" (or) and "only available if" (and), add reasons it is blocked, add reactions (or reactions graded by rules: +2 while *rule*, −1 while *rule*), add effects (an effect with an "if" runs as a conditional instruction of the mod's own); its name, description, cost line and added paragraph can have versions by rule, and with its own text left empty the game's text shows while no version holds | `$patch` on `DecreeData` (`$prependText`/`$appendText` on its rule, description and effects) + `DecreeApprovalData` | F18 |
| Game decision edit | pick a game decision (any story, from the records index), then change its words (or add a paragraph), an option's text, rule (instead, "also only shown if", "also shown if") and changes (instead or "also when chosen"), take options out, add new options, "also only comes up if", changes when it opens (added or instead) and after any option; title and description can have versions | records block (`recordedit` compiler): `$patch`/`$expect` on `DecisionData`, `$set` through `Options` with the option's fingerprint expected, `$removeFrom` by fingerprint, `$append` | |
| Game bill edit | pick a game bill, then its words, "also when signed/vetoed" or instead, the veto lock ("also no veto while", "only while also", instead), when it comes up and opens | records block: `$patch`/`$expect`, `$appendText`, `$andRule` on `BillData` | |
| Game routine edit | pick a game routine (conditional instruction; the form says when the game checks it, or that it runs only when called), then for a row: a new rule, "also only runs if", "also runs if", new changes or "also does"; take rows out; add rows | records block: `$set` through `ConditionalInstructions` with the row's fingerprint expected (Story Kit 0.3.0), `$andRule`, `$appendText`, `$removeFrom` by fingerprint, `$append` | |
| Game character edit | pick one of the story's people, then a new name, role, colour (#RRGGBB) or portrait (one of yours, or another of the game's) | records block: `$patch`/`$expect` on `CharacterData` | |
| Game map place edit | pick a map place, then a new name, subtitle, picture or description (or a paragraph added), statuses shown while a rule holds, conditional status groups taken off | records block: `$patch`/`$expect` on `MapTokenData`, a new `ConditionalTokenStatusEffectGroupData` appended to its `ConditionalStatusEffectGroups`, `$removeFrom` (Story Kit 0.3.0) | |
| Game choice panel edit | pick a game choice panel and one of its pages, then change an option (text, description, rule, changes, bar and counter moves), take one off the page, or add new ones (one row: a copy of one of the page's options, put on the page); warns when the page or option is shared | records block: `$patch`/`$expect` on the option records, `$clone` of a page option + `$append` to the page's `Options`, `$removeFrom` by name | |
| Policy / Situation | title, description, overview category, severity, shown while (memory item) | `PolicyData` / `SituationData` | F19 overview cards |
| Bill | title, description, hub texts, on sign, on veto, veto blocked if | `BillData` | |
| Journal entry | text, "listed under turn", written by a change ("Add journal entry") or once a rule holds (the journal lists an entry only under its turn, so the turn is required), the memory item that shows it (made by the editor unless picked) | `$clone` of one of the story's `JournalEntryData` (Story Kit 0.3.0) + a conditional instruction for the rule | |
| News article | title, text, newspaper, published when (rule or "by a change"); it goes on top of its paper, above what that paper printed earlier in the turn (the game's order: newest first; nothing to set) | `NewsData` (+ a variable to enable it; published with `EnableNews`, which numbers it) | F22 |
| Newspaper | name, logo (game image or mod image) | `NewsCategoryData` | |
| Report / Letter | title, text, kind, map place, shown when | `ReportData` | F10, F23 |
| Codex entry | title, topic (decides the category), picture, text, keywords, unlocked from the start / by a change / by a rule | `CodexEntryData` with its own `IsEnabledVariable`; game entries are changed by game text edits | F25 |
| Map place status | title, subtitle, icon, colour, from/to turn, progress, on add/remove | `TokenStatusEffectData` (on a city or country: the game shows none on an event place) | F26 badges |
| Resource and HUD line | stat, per-turn amount (a fixed number, or the value of a number memory item kept by facts), active while, description; or one of the game's lines hidden while a rule holds (the game index says whether the line has a rule of its own; one without gets the mod's rule as its own); or one of the game's lines with another amount (fixed, or a number memory item) and, if wanted, another reason | `HUDPeriodicStatModifierData` + `$append`; a hidden game line is a `$patch` of its rule: `(<its rule>) && !(<rule>)`; another amount is a records block `$patch`/`$expect` of its `Variable` (to a memory item of the mod's) and `Description` | F19 |
| Character | name, title, colour, portrait (278×278), in the compass or not (where, -10..10) | `CharacterData` (the portrait a mod image through the image hook; `NoCodexEntry` unless a codex entry of the mod is about them), `CompassCharacterData` `$append`ed to the story's compass group; the editor lists mod characters with the game's wherever it picks a speaker or a conversant (Story Kit 0.3.0) | |
| New turn (chapter) / chapter card | a new turn after game turn N or after another chapter, its card (title, subtitle, picture), changes at its start, its steps; or a game turn's card changed (title kept or rewritten, subtitle, picture). Scenes are placed in a chapter's step | `_GameFlow` `$turns` (README), placements `$steps` with `"turn": "<chapter>"`; the runtime shows the card (`FadePanel.Setup`) when the chapter's first step begins (Story Kit 0.3.0) | |
| Top-bar stat | an amount (start, lowest, highest, icon, coloured), a word for a level (five words, -2..2), or a meter by the portrait with tiers (each from a value, with changes); shown from the start or by `AddHUDSlot` (kept in saves: the runtime sets the stat's `_OnTopBar` memory item as slots are added and removed, and puts the slots back from it when a save is loaded) | `HUDStatData` / `HUDTextStatData` (+ the `ConditionalInstructionData` that keeps the level in -2..2) / `HUDPortraitStatData` (one a story: the bottom-left panel shows the first of the story's); a slot `$append`ed to the story's `HUDPanelData`; memory items for the value, max, min, total, tier and tier starts, and whether it is on the top bar (Story Kit 0.3.0) | |
| Graph | the number it draws (a memory item), text, side label, danger line, a point every turn or only on change, shown always or while a rule holds | `GraphPanelData` + its history (`"v,v"`) and danger memory items; the navigation panel makes its toggle (Story Kit 0.3.0) | |
| Reminder panel | title, second line, heading, picture at the foot, there while a rule holds; rows (heading, text, shown while) | `ReminderPanelData` + one `ReminderPanelSegmentData` a row (Story Kit 0.3.0) | |
| Assignment panel | title, text, paid from (a number memory item), its name, floor, at most N; entries (name, text, picture, cost, refund, once, offered while, changes when chosen / dropped); opened by `ShowAssignmentPanel` | `AssignmentPanelData` + `AssignmentEntryData` + a chosen flag an entry and the floor (Story Kit 0.3.0) | |
| Keepsake | name, picture, group, text; given by `EnableCollectionItem` | `CollectionItemData` (the story's details record, unlocked flag and date memory items); the Collections page's 3D view shows it as a card with its picture, cut out when the picture has a clear background (runtime KeepsakeCard: the game has no model for it) (Story Kit 0.3.0) | |
| Codex topic / tooltip | a heading under one of the four codex categories (codex entries pick it as their topic); a word of the prologue and epilogue texts and its note | `CodexTopicData` (the entry's category follows the topic); `TooltipData` (Story Kit 0.3.0) | |
| Facts | memory items kept up to date, in order: yes/no ("yes while *rule*, no otherwise", or held at yes/no while *rule*); a text listing the names whose rule holds ("Isor, Nanta and Zille"); the first text or number whose rule holds, else a fallback; a copy of a sum while a rule holds | one `ConditionalInstructionData` checked every step and scene (lists and first-that-holds compile to one Lua row each). The game never checks these when a turn begins, so the runtime checks the mod's ones then (after the turn number is set): a fact read by the turn's first scene is current | F2 war state flags, F8 council state |
| Routine | runs once, the first time a rule holds, once every turn while it holds, or after every scene and step while it holds (its changes set values, or end the rule); changes | one `ConditionalInstructionData` checked every step and scene (and by the runtime when a turn begins), guarded by a memory item of its own (a yes/no, or the turn it last ran; none for every check) | the supply war's per-turn costs (the strait, the war debt), F15 grudges |
| Foreign relation | country, rule → relation level, lasting floor/ceiling while a rule holds | per-fragment `ConditionalInstructionData` | F15 |
| Ending | title, conversation, condition, epilogue lines and slides, summary rows | ending fragment, epilogue patch, `SummarySegmentData` | F21 |
| Summary or title rows | one of the summary page's segments, or the ruler's title on the compass page; where the rows go among the game's (first, or after a number of them; the form lists the game's rows and the place); rows of text, each with its rule (a segment shows its first row that holds); or a new segment of its own, at a place among the summary's segments, with a line shown when no row holds | `$patch` with `$insert` on `SummarySegmentData` / `CompassTitleData`; a new segment is a `SummarySegmentData` + `$insert` (or `$append`) into `SummaryData`'s `Segments` | F21 summary rows, "the Restorer" |
| Story panels | one switch per panel of the game's for the story: newspapers, journal, codex, overview, government panel, relations with other countries, country details (as the game has it, on or off); warns when a panel turned on has nothing to show (no newspaper, no government panel) | records block: `$patch`/`$expect` on the story's `StoryPackDetails` `FeatureFlagProperties`, one per switch | TNL |
| Cabinet member | name, a line under it, picture (yours or a game portrait), party and emblem, a game post held from the start | records block: `$clone` of a `ConnectionData`; a post held from the start is a `$patch`/`$expect` of its `AssignedConnection`. The mod's people are offered by "Put someone in a position" | |
| Government post | name, page of the government panel and place on it, held by (one of the mod's people or the game's, or vacant), hidden while vacant | records block: `$clone` of one of the page's `ConnectionPositionData` + `$insert` (or `$append`) into the page's `Positions` | |
| Help panel | title, pages (heading, picture 2048×1024, text); opened by "Open tutorial panel" | records block: `$clone` of the game's `TutorialPanelData` and `TutorialPageData` (Rizia's, which the database holds for every story) | |
| Credits lines | lines (a heading, a name or a role), at the start or the end of the story's credits | `kit/Credits.json`; the runtime puts them in the credits CSV the game reads | the credits line |
| Older saves | where an older version of the mod kept its values (the save, or SuzerainModdingKit's `moddingkit/<save>.json`); copy the values whose names are the same; rows setting a memory item from the older values (`Old("Set.Name")`, `InList`, `Part`); older names of phase scenes and unit types in the war board kept in the save | `kit/SaveImport.json` (the Lua run once on such a save, the names) and a yes/no “Imported_…”; the runtime carries a save over when it loads one, never a new game or a save made with this version | 3.1 saves in the Zille port |
| Narrative war | name, enemy, declaration turn, front turns, end turn, score to win (a wizard) | a bundle of the types above: declaring decision, front decisions moving a score, a situation, an ending decision, victory and peace news, the enemy country's relation | Sordland-style wars |
| Game conversation edit | pick a game conversation, then: add lines after or before a line, a condition or a step (after a condition: where it holds or where it doesn't), add an option to a menu (beside one of its answers: every menu that lists that answer gets it, so an answer reached on two paths gets the option on both; or to the menus after one or more lines you pick), show a line only if, replace text, add changes; added lines can share sections, continue at one or more lines of the game, and offer the game's own options in their menus; every edit of the item can wait on one rule ("these edits apply only while"), so the game's conversation plays as written while it doesn't hold. From Story Kit 0.3.0 every node is an anchor (instructions, conditions, hubs, links, jumps, parts): change, add to or remove the game's own changes, change or combine ("also only if", "or if") or remove a condition, make a jump go elsewhere, change, add or remove a hub's ways on, skip or gate a part, change, add to or take out a line's stage directions (who joins, music, sounds); a changed link or jump can also hold only while a rule does; the prologue is offered like the epilogue | graph rewrite ops in `data/`, applied by the runtime (to build, see 5) | F16, F24, F27 (1,476 edits in the Zille port) |
| Game scene gate | pick a game scene (a conversation, decision, bill, narration or war phase of the story; the picker says when the schedule brings it up) and a rule: the scene comes up only while the rule holds as well as its own | `$patch` with `$andRule` on `StoryFragmentProperties.StoryFragmentCondition`: `(its rule) && (rule)`, the game's rule never copied | 3.1's `Vanilla.Gate` (15) |
| Game instruction gate | pick a game conditional instruction, optionally "only the rows that mention" a text (the report or value a row sets; the form lists the rows, marking the ones taken), and a rule: those rows run only while the rule holds as well as their own | `$patch` with `$andRule` on `ConditionalInstructionProperties.ConditionalInstructions.*.Condition` (`where` the row's `Instruction` contains the text) | 3.1's `Vanilla.GateInstruction` (18) |
| Change to a game turn | pick a game turn, then what to change: the changes when it begins, the changes when one of its steps begins, or the rule it needs (a turn whose rule fails ends the story there: the epilogue plays); add to or replace the game's changes, or replace the rule, or make it "also only if" or "or if"; optionally only while a rule holds (the game's own code otherwise). The form shows the game's code from the game index | a `$steps` "code" op (`stepStart`, `turnStart`, `turnCondition`) with the fingerprint of the game's code (Story Kit 0.3.0) | |
| Game memory start | pick one of the story's memory items, then the value a new game starts it at (yes or no, a whole number, a text) | a `_Variables` patch by name with `$expect` on the game's value | |
| Narration event (The Neutral Lens) | a conversation of the kind "Narration event": title, subtitle, a heading (place and second line, `Place\|Second line` on every line not the player's that has none of its own), lines told by the Narrator, the player's choices; the form says the panel has no portraits, so the lines read as prose | `NarrationData` (no `TypeString`) opening the dialogue, under `NarrationEvents`; the heading is each line's `MenuText`, as in the game's 32 | TNL |
| Conversation kinds (The Neutral Lens) | Work, Personal, Broadcast (the game's own TypeStrings there: 44, 11, 5), so the map icon and colour come out right; other stories keep the base game's kinds | `ConversationProperties.TypeString` | TNL |
| Game text edit | pick a news item, report, decision, bill (for good only, from the records index), situation or codex entry and rewrite or append, optionally only if a rule holds; the new text can have versions or be made of parts (kept up to date or written once); or written the day the game first shows the record and kept as it read that day (a newspaper keeps the day it ran), only if a rule holds that day; or hide the record while a rule holds (its own "shown" item is turned off and given back when the rule stops holding). Also, for good only (no rule, versions or hiding: the game reads them straight from its records): the texts of the game's panels, map and top bar (assignment panels and desks such as TNL's Send Correspondents, paged choice panels and their pages and options such as TNL's Prologue Choices, graph panels such as TV Ratings, the top bar's rating words such as Weak / Stable / Growing and its amounts, a conversation's or narration event's title on the map, map places, tooltips, timeline entries), listed in the dialogue index from its format 9 | `$patch` or text variants; a hide is a conditional instruction on the record's `IsEnabledVariable` (read with `$valueFrom`) | F24, TNL |

### Kit types (runtime bridges)

| Type | Form | Bridge | Zille War |
|---|---|---|---|
| War operation | name, story, phases (title, subtitle, map place, when), what each phase keeps (memory items copied as each phase left them: `Item_P1`, `Item_P2`, …, after the mod's facts are checked, with a kept flag per phase), start rule, ends early if, result rule and variable, win and lose report, tiles taking part, tile setup per rule (owner, fort, flags), enemy and city units per rule, supply lines, events (at phase and turn, on capture → scene and/or changes, on battle, on unit action → changes, landings → units of a side put mid-war near the first listed tile it holds, at a turn or once a rule holds), changes when a phase ends, settings (turn limit, reinforcements, air), settled without the war map (a rule; our forces as weighted unit types, a multiplier, the enemy's strength, luck; aims per rule; outcomes by the ratio reached, each moving the ground (all aims, the nearest, half the road, none, falling back), with loss shares for both sides and its own changes) | operation registry and per-operation settings on `WarOperationManager.Setup`; landings after the game's own war events each turn (`WarFlowManager.EvaluateWarFlowEvents`); the tiles held counted on `WarTile.SetTileAllegiance`; when a phase after the first opens, the changes of capture events run for each land tile whose side differs from the held tiles the last phase left (the game hands every deployment tile with no unit back to the player without running events; scenes are not opened); each phase's start kept when its first turn begins (tiles held, both sides' dead), and the phase's facts (land tiles taken and lost, both sides' losses) counted on every tile change and on `GameFlowManager.FinishStoryFragment` before the phase's ending changes run; a settled phase is taken on `WarFlowManager.SetupWarFragment` before the map opens: the ratio and outcome are war facts, the front, the reserves and the dead change, and the phase ends through `GameFlowManager.FinishStoryFragment`, its front written to the game's war save for the next phase | F3, F4, F6, F7, F9, F10 |
| Game war rebalance | pick one of Rizia's operations (Operation 1, 2 or the tutorial), then war settings (turns per phase, enemy reinforcements, paratroopers, air strikes) and tiles set up otherwise (held by, fort, defence); everything left as the game's stays so | a `kit/WarOperation.json` item named after the game's operation, built over the game's own board (Story Kit 0.3.0) | |
| Unit type / city | based on a game unit, name, description, class, side, stats, flags, training costs, trainable, icon | asset loader hook + production list | F6 garrison, F14 arms |
| Objective | name, description, tile, on start, on complete | objective injection | F3 |
| War map | map image panels, tiles (shape mask, terrain, neighbours, sea or shore, fort), camera bounds | tile builder on the war map setup | F5 (134 tiles) |
| New map place | type, title, image, position on the national map | clones a token object and places it | F26 isles |
| Map paint | the game's map layer it is drawn over, a region picture (each part of the region in its own red value), the fill (the layer's colours, its main colour, or a colour), what happens outside the parts, a rule, the war operation it follows, parts (red value, rule, war tiles), a front band (colour, width, rule), drawing order | clones the layer's object on `MapLayerManager.Setup`, reads the layer's picture on the GPU, composes the parts and the band (`MapPaintKit.Compose`), and redraws when a scene ends or a turn begins and the painted parts change | F26 divided Zille, the Kreleck isles |
| Main menu look | a logo picture in place of SUZERAIN (a PNG; the editor warns when it is smaller than the logo's place, of a very different shape, or has no transparent parts), a title between gold rules and a line beneath it; a preview of the menu's band to scale | `kit/MainMenuLook.json`, put on the menu's maroon band whenever the menu shows (`MainMenuLook`): the logo moved up only as far as the block needs, all in the band's units; the last mod in load order wins and its load report says whose look it replaced | 3.1's main menu badge |
| Image | an uploaded PNG | image key hook (`mod:` keys) | gallery, slides, logos |

The **war wizard** in the editor creates a whole war in one go: the operation, its phases, reports, result variables,
the declaration decision and the outcome endings. Then the writer edits each part in its own form.

## 4. Zille War coverage

Every feature in `zille-inventory.md` maps to a type above, except the ones the kit should provide as runtime
features, the same for every mod:

| Zille feature | Becomes |
|---|---|
| F2 war state, outcome vocabulary | War operation result variables + Facts for the derived flags (at war, over, two wars, occupied towns) |
| F7 carry-over between phases | built into the war operation bridge (the game already resumes from its save) |
| F9 auto-resolve | done: the war operation's "settled without the war map" (forces with weights, the enemy's strength, outcomes by ratio that move the ground and book losses) |
| F12 supply levers | Decision or Decree + a number memory item the operation's rules read |
| F13 call scheduler | Conversation + "when and where" with ordering groups (5) |
| F19 lasting modifiers | the Lasting change block |
| F29 war facts | built-in memory items every war operation writes (won, over, phases played, cities taken, losses, land tiles held; for the phase being fought or just ended: land tiles taken, land tiles lost, both sides' losses) |
| Gap 4 landings | "Units land" events of the war operation |
| F30 scene ordering | ordering groups in "when and where" (5) |
| F31 saves | runtime; mod state lives in variables and entity updates the game already saves |
| F32 expression plumbing | the editor compiler (already checks against the game's Lua rules) |
| F33 diagnostics | the load report + playtest driver |
| F26 the national map in a war | Map paint (parts that follow the operation's “land tiles we hold” or a rule, and a front band), map place statuses, routines for tokens |

## 5. Runtime work, in order

1. **Kit file loader**: read `kit/*.json` per mod, report problems in the load report like data files.
2. **Game conversation edits**: ops anchored by node `Id` plus a fingerprint of the node's text and speaker, applied
   after the merge. Drift (the anchor changed in a game update) is reported, never applied blind.
3. **War operation registry** and per-operation settings; then **unit types**, **objectives**; then the **war map**.
4. **Images** and **new map places**.
5. **Ordering groups**: within a step, mod scenes can say "before/after this game scene" and "blocks the war table
   until done".
6. **The end of the turn**: no scene of a mod lets the turn end while it waits, as the game does for its own. The
   game (checked in 4.0) ends a step, and on a turn's last step shows the end-turn button
   (`GameFlowManager.ShowEndTurnButton`), only once every enabled story fragment of the step is done: `GameFlow`
   counts enabled and done fragments when it evaluates the step. No fragment has a required or optional flag of its
   own (`StoryFragmentProperties` has none); reports are never counted. A mod's fragments placed in the schedule are
   counted like the game's (seen in a headless playtest: with two mod conversations in turn 1's last step, the
   button came up only after both). For the ones the count misses (one enabled by a change after the button came
   up), the runtime keeps the same rule: while any fragment a mod adds is enabled and not done, on the main map at the
   last step, the button is kept back (`ContinueButtonPanel.Show`, the panel the end-turn button is; the game does not
   always go through `ShowEndTurnButton` as a method) or hidden again after the step is evaluated, and `EndTurn` is
   refused; when the last is done, the button comes back (`SceneOrderBridge`). The older per-scene "blocksTurnEnd" (a
   checkbox, until 0.1.0) is still read and changes nothing; the editor reads it as no.

## 6. Editor work, in order

1. A **content type framework**: each type is a schema (fields, kinds, defaults, help text) + a compiler function. Forms,
   the sidebar, search, problems and the project file come from the schema, so adding a type is small.
2. Story types in batches: Decision, Decree, News, Report, Situation/Policy, Bill, Resource line, Map place status,
   then Choice panel, Ending, Foreign relation, Codex.
3. Game edits: decree edit, text edit, conversation edit. The conversation edit needs to show the player's own game
   conversations; the runtime exports a local `dialogue-index.json` with their outline and text on the player's machine
   (never shipped, like `game-index.json`).
4. War: wizard, operation form with a tile picker on the war map (tile names and outlines exported by the runtime into
   the game index), unit type, objective, then the war map editor.
5. A lesson per type.

## 7. To verify in the game before building on it

- Whether 4.0 recomputes stats each fragment like 3.1 did (decides how Lasting change compiles). **Answered: yes, for
  some numbers.** Rizia has eight `Calculation_*` conditional instructions that set a value to a fixed base and then
  evaluate "bucket" conditional instructions that add its causes: the three house opinions after every fragment
  (`Calculation_Relations_Houses`: Azaro −3, Sazon −6, Toras 0, then 24 buckets), power projection after every fragment,
  and the economy, global perception, living standards and sectarian opinions every step. A plain `+=` to such a value
  is gone at the next recount. In a headless playtest (turn 1), House Azaro went 4 → 11 with a hand-made `+= 7`, and
  was back to 4 after the next fragment; Wehlen's negotiating power (never recounted) went 4 → 7 and stayed 7. The game index (format 6) records each
  conditional instruction's `every`, `resets` and `calls`, so a Lasting change of a recounted value compiles to one more
  row of the recount's last bucket, counted at every recount while its rule holds; any other value is changed once
  when the rule becomes true and changed back when it stops.
- Whether report and news text is evaluated when shown (decides how text variants compile). Read from the code: yes,
  `ToVariableFormatted` in each template; game text edits rely on it (see the README). Still to see on screen.
- Codex records in 4.0 (`CodexEntryData`; game text edits cover them). **Answered:** `CodexEntryData` with a `Topic`
  (`CodexTopicData`, shared by every story) and a `Category` (`CodexCategoryData`, the topic's prefix), listed while
  its `IsEnabledVariable` is true; `EnableCodexEntry(name)` unlocks one.
- An extra phase on a game operation resuming the board.
- Where `WarObjectiveManager` keeps loaded objectives. Read from the code: a private `allObjectives` list filled in
  `Awake` from the "war" label; the runtime adds kit objectives to it before `Setup` and `SetupFromSaveData`.
- That a built `WarOperation` with kit data runs end to end (first in-game proof of the war layer). Note:
  `WarOperationManager.Setup` is inlined into `WarFlowManager.SetupWarFragmentCoroutine`, so the bridge sits on the
  coroutine's first step instead.
- Player units other than cities placed by a mod (the game only places player cities; the rest is deployed by the
  player).

## 8. Milestones

1. Content type framework + Decision, Decree, News, Report, Situation, Resource line (story types, no runtime code).
2. Game edits: decree, text, conversation (runtime op engine + dialogue index).
3. War operation on the existing Pales map (registry, settings, events), war wizard.
4. Unit types, objectives, war map, images, new map places.
5. Remaining story types, ordering groups, lessons.
6. The Zille War rebuilt from the types, compared against the 3.1 version feature by feature.
