# Suzerain Story Kit

An open modding kit for Suzerain 4.0 and later.

| I want to… | Go to |
| --- | --- |
| **Play story mods** (install or update the kit) | **[Suzerain Story Kit on Nexus Mods](https://www.nexusmods.com/suzerain/mods/22)**: the download and the install steps for Windows, Linux and Steam Deck |
| **Make a story mod** | **[storykit.wleeaf.dev](https://storykit.wleeaf.dev)**, the editor: its Set up page connects it to your game, and its lessons start from nothing |
| Read or build the code | this repository (below) |

This repository is for the code. It has no install guide of its own, so the steps never drift apart; the same zip is
attached to each [release](https://github.com/wleeaf/suzerain-story-kit/releases) as a mirror.

1. **Runtime** (`runtime/`): one code mod for [KitLoader](https://github.com/wleeaf/suzerain-kitloader) (our own loader; the two ship together as the Suzerain Story Kit), that loads data mods from `<game>/StoryMods` into the game's own
   database (Veins), so the game treats mod content as its own. No game files are shipped, and nothing touches the
   store, ads or purchases.
2. **Mod format**: versioned JSON in the same shape as the game's own database files.
3. **Editor** (`editor/`): a static, client-side website for writing mods, playing conversations in the browser, and
   downloading the mod as a zip to extract into the game's `StoryMods` folder.

A fan project, not affiliated with or endorsed by Torpor Games. Suzerain, its story, art and data belong to Torpor
Games. This repository holds no game files and no game data: the runtime and the editor read what they need from the
player's own copy of the game.

Also here: `tools/` (the war index, the importer that ports [The Zille War](https://github.com/wleeaf/suzerain-the-zille-war)
to the kit, reverse-engineering helpers that hold no game code), `docs/` (notes on how the game stores and runs its
story, and the release log), `release/` (the player zips and the site deploy), `tests/` and `examples/`.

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

## Build from source

You need Node.js 22.6 or newer and the .NET SDK 8 or newer (the projects target net6.0 and roll forward). These steps
need no game:

```
cd editor && npm ci && npm test && npm run build   # the editor's tests and the static site (editor/dist); npm run dev for a local server
cd tests/MergeTest && dotnet run -- --selftest      # the runtime's merge, edit and kit-file logic, on made-up data
```

Everything else needs Suzerain 4.0 with KitLoader installed in the game folder: building the runtime (it compiles
against the interop assemblies KitLoader generates from the game; see [Build](#build)), the editor tests that compile
against the game's index, `tools/war-index.py`, `tools/run-headless.sh` and `release/build.sh`.

## A mod

```
StoryMods/<mod>/
  mod.json                 {"id": "...", "name": "...", "version": "...", "format": 1, "requiresKit": "0.2.0"}
  data/<File>.json         {"items": [ ... ]}  merged into the game's database file <File>
  kit/<Type>.json          {"format": 1, "items": [ ... ]}  things the game keeps outside its database (see Kit files)
  images/<name>.png        pictures of the mod, used as "mod:<mod id>/<name>" (see Images)
  audio/<name>.ogg|.wav    music and sounds of the mod, played as "mod:<mod id>/<name>" (see Music and sounds)
  lang/<Language>.json     the mod's texts in one of the game's other languages (see Translations)
```

`<File>` is a game database file name: `FlowDialogueFragmentData`, `ConversationData`, `_Variables`, ... Each item is
matched to a game item by key: variables and enums by `name`, flow nodes by `Id`, story packs by `NameInDatabase`,
everything else by `Id` or `NameInDatabase`. A matching item replaces the game's, a new one is added. A new item may
not reuse a name the game (or an earlier mod) already uses under another key; it is refused and reported. Items that
are not objects or lack a key are skipped one by one.
`"$patch": true` changes only the fields given; `"$remove": true` deletes the game item. Inside a patch,
`"$append": {"Field": [...]}` adds to a list without dropping what other mods added (used for a story pack's
`VariableSets`). `$append` also works inside a property group, e.g.
`{"NameInDatabase": "Rizia_HUDStat_Budget", "$patch": true, "HUDStatProperties": {"$append": {"Modifiers": ["MyLine"]}}}`
adds a resource line to a stat. On `_GameFlow` items `"$steps"` places story fragments in the turn schedule:

```
{"StoryPack": "StoryPack_Rizia", "$patch": true, "$steps": [
  {"add": ["MyConversation"], "with": "Turn01_A_TorasPoliticalOverview"},     same step as that fragment
  {"add": ["Other"], "after": "Turn02_..."},                                   a new step after it ("before" too)
  {"add": ["Third"], "turn": 3, "step": 2}, {"add": ["Fourth"], "turn": 3, "newStep": 1},
  {"remove": ["Turn05_..."]}]}
```

Each op names at most one anchor (`with`, `before` or `after`); adding `turn` to an anchor limits the search to that
turn. `turn`, `step` and `newStep` always count the game's own steps (as `game-index.json` shows them), however many
steps this or earlier mods have inserted. `remove` takes fragments out of their step but never deletes a step.

`"code"` ops of `$steps` (Story Kit 0.3.0) change the game's own code of a turn or step:

```
{"StoryPack": "StoryPack_Rizia", "$patch": true, "$steps": [
  {"code": "stepStart", "turn": 3, "step": 2, "mode": "append", "expression": "RiziaDLC.Resources_Budget += 1;"},
  {"code": "turnStart", "turn": 3, "mode": "set", "expression": "", "expect": "<fingerprint of the game's>"},
  {"code": "turnCondition", "turn": 9, "mode": "or", "expression": "MyMod.Skip == false", "expect": "…",
   "only": "MyMod.Rebel == true"},
  {"code": "stepStart", "with": "Turn04_A_X", "mode": "append", "expression": "…"}]}
```

`code` is `stepStart` (a step's `OnStepStartInstruction`), `turnStart` (a turn's `OnTurnStartInstruction`) or
`turnCondition` (the turn's `Condition`: when it fails as play reaches the turn, `GameFlow.GetTurn` gives no turn and the
story ends there with the epilogue, seen in the game; Rizia's turn 11 needs `RiziaDLC.SkipToEpilogue == false`). The
step is `turn` + `step` (the game's own steps, or a chapter's) or the step holding the fragment `with`; `before`, `after` and `newStep` are refused, and a
chapter has no `turnStart` or `turnCondition` (its `onStart` is its own). `mode`: `append` (after the game's changes)
or `set` for changes; `set`, `and` (`(game's) && (new)`) or `or` for a rule. `expect` (required except for `append`) is
`Fingerprint.Text` of the game's own code: when it no longer fits (a game update) the op is left out and the load
report says so. A second mod changing the same code goes on top of the first, and the report names it. `only` (a rule)
keeps the game's code while it fails: `(only) && (new) || !(only) && (game's)` for a rule, an `if` for changes. A new
game begins in turn 1 step 1 without running that step's `OnStepStartInstruction` (the game runs a step's start when
play moves into it, `GameFlow.EndStep`, or into a new turn, `GameFlow.AdvanceTurn`; the end of the prologue runs only
turn 1's `OnTurnStartInstruction`). So the runtime keeps the mods' part of turn 1 step 1's start (the field as it would
be had the game's own code been empty, or all of a step a mod put first) and runs it once in a new game, just before
turn 1's start, the order later turns have; the game's own code there stays unrun, as in the game. A loaded save runs
nothing.

**Starting values.** A game memory item's starting value is a `_Variables` patch by name, guarded like any patch:
`{"name": "RiziaDLC.Resources_Energy", "$patch": true, "$expect": {"value": "<Fingerprint.Text of the game's>"}, "value": "15"}`.
The game reads `_Variables` when a story starts, so a new game starts at the new value; a loaded save keeps its own.

`"$turns"` (Story Kit 0.3.0) adds a mod's own **chapters** and changes chapter cards:

```
{"StoryPack": "StoryPack_Rizia", "$patch": true, "$turns": [
  {"newTurn": "MyMod_Strike", "after": 1, "title": "Three Weeks Later<br>The Strike", "image": "mod:my-mod/strike",
   "onStart": "RiziaDLC.Resources_Budget += 1;", "steps": 2},
  {"card": 2, "title": "The Golden Kingdom<br>Changed by a mod"}],
 "$steps": [{"add": ["MyConversation"], "turn": "MyMod_Strike", "step": 1}]}
```

The game compares its turn number with fixed numbers about a thousand times (conditions, `TurnNo` fields, the
per-step updates), so a chapter is not a turn the game counts: its steps come at the end of game turn `after` (after
that turn's own steps and any chapter added there before it; `"after": "OtherChapter"` puts it right after that one),
and when the first of them begins the chapter's card is shown (title, `<br>` and a subtitle, and a picture: a game
image path or a mod image; the game's card picture without one), and `onStart` runs. In `$steps`, `"turn"` may name a
chapter: `step` and `newStep` then count the chapter's own steps, and anchors (`with`, `before`, `after`) on a
fragment in a chapter keep the new step in it. `{"card": N | "Chapter", "title"?, "image"?}` changes the card of a
game turn or of a chapter; when two mods change the same card the later one wins and the load report says so. Two
chapters with the same name are refused. A save made during a chapter is a save of turn `after`, at a step past the
game's own (`CurrentStep`): loaded with the mod, it continues in the chapter; loaded without it (seen in 4.0 with a
Rizia save at turn 1 step 9 of 8), the game finds nothing at that step, ends the turn and goes on with the next one,
showing its own card. The chapter's card is shown when its first step begins, not again when a save made in it is
loaded.

Mods load in a fixed order (folder name, case-insensitive). A mod loads whole or not at all: if one of its files is
broken, none of its files are merged, and the report says why. A folder nested twice (`StoryMods/x/x/mod.json`) and
two mods with the same id are reported.

`requiresKit` (optional) is the lowest Story Kit the mod needs; the editor works it out from what the mod uses
(`editor/src/lib/kitversion.ts`). A Story Kit older than that (0.2.0 on; 0.1.0 doesn't read the field) leaves the mod
out, says so in the load report, and the main menu's line tells the player to update the Story Kit. A mod without the
field needs nothing.

See `examples/hello` and `docs/veins-notes.md`.

### Translations

The game lets a player pick Chinese, Japanese, Czech or Brazilian Portuguese (Options → Language). Every text it shows
goes through its translation table, keyed by the text's record or flow node `Id` and where the text is in it
(`0x0100006900001431.DecisionProperties.DecisionName`, `0x01000052000029B7.Text`); when the table has the key, the
translation is shown, otherwise the English in the database. (In 4.0 the PC game loads no translation table at all, so
for now every player reads English; the language setting changes nothing on its own.)

Two things the Story Kit does about it (Story Kit 0.3.0):

- **No stale translations.** A game text a mod changes is never shown in the game's old translation of it: when the
  game starts in another language, the runtime notes which records and lines the mods changed (their texts compared
  with the game's own), and for those it shows the mod's English unless a mod translates the new text. Texts the mods
  left as they were keep the game's translation. A mod's own records and lines have ids of their own, which no game
  translation has, so they show the mod's English.
- **A mod's own translations.** `lang/<Language>.json` (`Chinese`, `Japanese`, `Czech`, `BrazilianPortuguese`):

```
{"texts": [
  {"id": "0xB6B6...", "field": "Text", "expect": "<fingerprint of the English>", "text": "晚上好，陛下。"},
  {"file": "DecisionData", "name": "Turn01_Decision_CoronationCelebrations", "field": "DecisionProperties.Title",
   "source": "MOD DECISION: Coronation Party", "text": "模组决定：加冕派对"}]}
```

Each text names its record or line by `id` (or by `file` and `name` for a game record), the `field` it translates (as
the editor writes it; only its `Id` is compared, so any field name works), and the English it translates: `source`, or
`expect`, its fingerprint (`editor/src/lib/fingerprint.ts`, `fpText`). The translation is shown only while the English
the game would show is that text, so a mod that rewrites the text later (or another mod that changes it again) never
shows a translation of words that are no longer there. When two mods translate the same text the later one wins. A
broken entry is reported and skipped; a lang file that is not JSON is a warning, and the mod still loads.

The editor's Translations page (under Story memory) lists the texts of the mod a player reads, with a box for each
language; the compile writes `lang/` from it, and warns about translations of English the mod no longer has.

Not covered yet: texts made of parts or versions (they are built while the story runs), texts that change only while
a rule holds, `$appendText` additions to a game text, and texts in kit files (war operations, map places, ...).

### Changing the game's own content

A mod never copies the game's text. Each change to a game record or line carries a **fingerprint** of what it was
written against, and the runtime skips (and reports) a change whose target has since changed.

Fingerprint: FNV-1a 32-bit over UTF-8, as 8 lowercase hex digits. Text is normalised first (CRLF to LF, then spaces,
tabs and newlines trimmed at both ends). A record field's fingerprint is that of its text; a field that is not text
(a number, list or object) is fingerprinted as compact JSON with keys sorted. A flow node's fingerprint is that of
`type ␟ speaker ␟ text ␟ menuText ␟ expression` (each part normalised, `␟` = U+001F, type without the `Data` suffix,
e.g. `FlowDialogueFragment`). `runtime/FlowData.cs`, `tools/dialogue-index.py` and `editor/src/lib/fingerprint.ts`
compute the same values.

**Records** (news, reports, decisions, situations, policies, journal entries, codex entries, decrees, decree reactions):

```
{"NameInDatabase": "News_X", "$patch": true,
 "$expect": {"NewsProperties.Description": "1a2b3c4d"},          field path -> fingerprint of the game's value
 "NewsProperties": {"Title": "A new title"},
 "$appendText": {"NewsProperties.Description": "\n\nMore text."}, adds to a text field ("$prependText" puts it before)
 "SummarySegmentProperties": {"$insert": {"SegmentConditions": {"at": 0, "values": [ ... ]}}}}   rows put at a place in a list
 "DecreeProperties": {"$append": {"ErrorValidationDatas": [ ... ]}}}
```

`$insert` puts rows into one of the game's lists at a position (counted in the list as it stands when the mod is
merged; past the end, they go last), in order, and skips a row the list already has; `$append` puts them at the end.
If any `$expect` field differs from the game's value, the whole item is skipped and the report lists it under
`notChanged` with the field. If the game's value matches but an earlier mod changed it, the item is applied and the
report notes it. Paths are dotted and may index lists (`Group.List.0.Field`). A `_Variables` item may take its
starting value from a game field instead of copying it: `{"name": "M.Text_X", "type": "String", "value": "",
"$valueFrom": {"file": "NewsData", "name": "News_X", "field": "NewsProperties.Description", "expect": "1a2b3c4d"}}`.

**Any record of any database file** (Story Kit 0.3.0; the editor's Game record writes these). Besides the above:

```
{"NameInDatabase": "Turn01_Decision_X", "$patch": true,
 "$expect": {"DecisionProperties.Options.0": "5e6f7a8b", "DecisionProperties.Options.0.Instruction": "9c0d1e2f"},
 "$set": {"DecisionProperties.Options.0.Instruction": "Set.A = true;"}}     a field anywhere, list elements by place
{"NameInDatabase": "Panel", "$patch": true,
 "$removeFrom": {"AssignmentPanelProperties.Entries": {"values": ["Desk_B"]},             takes out the first match
                 "DecisionProperties.Options": {"fingerprints": ["5e6f7a8b"]}}}           an element by its fingerprint
{"NameInDatabase": "Turn01_Decision_X", "$patch": true,
 "$append": {"DecisionProperties.Options.1.Tags": ["t"]}}                   $append/$insert take dotted paths too
{"Id": "0x…", "NameInDatabase": "MyMod_Desk", "StoryPacks": ["StoryPack_Stories_NeutralLens"],
 "$clone": "CorrespondentAssignmentEntry_Agnolia",                         a new record: the template's fields, then
 "AssignmentEntryProperties": {"Title": "Nordic Desk"}}                     the item's own fields and operators over them
```

A path through a list picks an element by its place, so the editor also expects the element's fingerprint. If an
earlier mod (or this one) added to or took from that list so another element is at the place now, the change is left
out and reported, even when the list kept its length. `$clone` takes the template as this file has it (earlier mods'
changes included), drops its key fields, checks `$expect` against the game's template, and runs `$set`, `$append`,
`$insert`, `$removeFrom`, `$andRule`, `$appendText`/`$prependText` on the copy.

The editor's friendlier forms (game decision, bill and choice panel edits, journal entries) write nothing else: each
compiles to these operators through the Game record's own compiler, with the fingerprints noted when the record was
picked. A journal entry is a `$clone` of one of the story's own entries; a new option of a choice panel page is a
`$clone` of one of that page's options plus an `$append` of its name to the page's `Options`.
The second set (game routine, character and map place edits, a game line's amount, story panels, cabinet members and
government posts, help panels, a summary segment of its own) works the same way: a cabinet member, a post and a help
panel are `$clone`s of the game's own records; a post is put on its page with `$insert`; story panels are `$patch`es
of the story's `StoryPackDetails` with the game's value expected.

At game start the runtime also writes `StoryMods/records-<story>.json`, private to the player like the dialogue
index: every record of every database file but the flow files, with every field and its kind (text, rule, changes,
memory item, reference to a file, list, enum with its values, …), the kinds read from the game's own field attributes
where it has them. A record shared by several stories (no `StoryPacks`) is in each story's file. Connect them under
Set up in the editor.

**Rules that wait on the mod's rule** (game scene gates, game instruction gates). `"$andRule": {"Group.Field":
"rule"}` turns one of the game's rules into `(its rule) && (rule)`, or `(rule)` where the game has none, so the
game's rule is never copied and several mods' rules add up. A `*` in the path stands for every element of a list, and
`{"rule": "…", "where": {"Field": "text"}}` keeps only the elements whose field contains the text:

```
{"NameInDatabase": "Turn05_FPnT_WehlenNegotiations", "$patch": true,                  a scene of the game
 "$andRule": {"StoryFragmentProperties.StoryFragmentCondition": "ZilleWar.War_Declared == false"}}
{"NameInDatabase": "NarrativeSupport_Zille_Part1", "$patch": true,                    rows of a conditional instruction
 "$andRule": {"ConditionalInstructionProperties.ConditionalInstructions.*.Condition":
   {"rule": "ZilleWar.War_Declared == false", "where": {"Instruction": "Reports_Turn06_Zille_ATAFlyerCampaign"}}}}
```

A path that reaches nothing (a scene or row a game update removed) is reported, and that rule is not added. A scene
whose rule fails when its step comes is passed by, as the game passes any; a row held back is not run later.

**Text that depends on a rule.** The game's news, reports, journal, codex, decisions and decree cards replace
`{Set.Variable}` with the variable's value when they are shown (`ToVariableFormatted`); the game's own Rizia text
changes this way through `RiziaDLCText` variables set by instructions. Text edits do the same: the field becomes (or
gains) `{Mod.Text_X}`, and a repeating conditional instruction (checked every step and after every fragment) sets
`Text_X` to the mod's text while the rule holds and to the game's text (`$valueFrom`) otherwise.

**Game conversations**: `data/_ConversationEdits.json`, applied after every mod's data files are merged and before
the game reads them, in load order, inside the mod's all-or-nothing load:

```
{"items": [{"id": "My_Edit/1", "op": "insertAfter", "conversation": "Turn04_X",
            "anchor": "0x0100...", "expect": "1a2b3c4d", "entry": "0xMOD1", "nodes": [ ...flow nodes... ]}]}
```

`anchor` is the `Id` of a game node in that conversation's dialogue, `expect` its fingerprint. New nodes are written
as the game's flow nodes (`$type` `FlowDialogueFragment`, `FlowCondition`, `FlowInstruction`, `FlowFragment`, ...;
fields left out are filled in) with ids of the mod's own, and may use these placeholders in `NextNodeIds`:
`$next` (where the anchor went), `$anchor`, `$to`. `Speaker: "$player"` is the story's player character.

| op | fields | what it does to the graph |
|---|---|---|
| `insertAfter` | `entry`, `nodes` | the anchor's outputs go to `entry`; the new nodes end on `$next` |
| `addChanges` | `entry`, `nodes` (an instruction) | the same, for a `FlowInstruction` |
| `addOption` | `entry`, `nodes` (one with `"$option": true`), optional `to` | every menu holding the anchor option gains `entry` (an option, or a condition in front of it): the nearest nodes above the anchor that are not conditions, so an option two lines lead to (one menu per path) gets its new sibling on both paths; the load report lists them (`menus`, and "in the menus after …" on the placed line). The new option sits just below the last option of all of them. A speaker that is another story's player is refused. With `"after": true` the anchor is the line the menu follows, and `"also": [{"id", "expect"}]` names more lines whose menus get the same option (there is no `$next` then) |
| `gate` | `entry`, `nodes` (a condition `$anchor` / `$next`) | every link into the anchor (and its start flag, and jumps to it) goes through the condition |
| `hide` | as `gate`, the false pin empty | the same, for an option: it is left out of the menu while the rule holds |
| `replaceText` | `text` and/or `menuText`; or `entry`, `nodes` with a `"$copyOf": "$anchor"` node | changes the line in place, or puts a condition in front choosing between a copy with the new text and the game's line |
| `redirect` | `to: {"id", "expect"}`, optional `entry`, `nodes` | the anchor goes on to another line of the same dialogue (behind a condition if given) |
| `addScene` | `entry` (a `FlowFragment`), `nodes` | a container with its own start node after the anchor; it goes on to `$next`, or ends the conversation |
| `setCode` (0.3.0) | `expression`, `mode` (`set`, `append`, `and`, `or`), optional `only`; or `"field": "StageDirections"` with `mode` `set`, `append` or `remove` | the anchor, a game instruction or condition, gets new Lua in place: set (`""` removes an instruction's changes; `"true"` lets a condition always through), added after an instruction's own, or combined with a condition's rule; with `only` (a rule), the runtime writes the game's code and the new one side by side behind it. With `field`, a line's (or option's) stage directions change instead: replaced, calls added after its own, or one call taken out (`expression` names it; whitespace outside quotes doesn't matter). Stage directions are a list of calls the game converts one by one, not Lua, so they take no `only`: the editor puts a copy of the line with the new calls behind a condition (`replaceText` with `$copyOf`) |
| `relink` (0.3.0) | a jump: `from` (its target now), `to`; any other node: `pin`, `from` and/or `to`; optional `only` (a rule) and `entry` (an id for the condition it needs) | a jump goes to another node of the same conversation; otherwise on that pin the link to `from` goes to `to`, or `to` is added, or `from` is removed (a pin other than a condition's is never left empty). With `only`, a condition (`entry`) holds the change while the rule does: on a retarget it leads to `to` or `from`; a link or an unlink only when the node added or taken out is an answer of a menu (a condition with an empty pin hides an option, but would stop a line); a jump only when `to` and `from` share a parent (the condition takes the jump's place) |

Any op may link its new nodes to lines of the game beside the anchor by their ids, listed with their fingerprints in
`"links": [{"id", "expect"}]` and checked like `to`. The editor writes this for a "Continue at" a game line inside the
lines an edit adds.

An op is applied whole or not at all. It is skipped, with the reason in the report's `edits`, when the conversation or
anchor is missing, the anchor is not in that conversation, a fingerprint differs (an earlier mod's change is named),
an id is taken, or a node is malformed. Two mods editing one anchor both apply, in load order, and the report says
which mod's edit came after which (`alsoEditedBy`). A later edit of the same mod still fits a line it rewrote itself.

**Fingerprints and stage directions.** From dialogue index format 11, a line's fingerprint also covers its stage
directions (`StageDirections`, appended when it has any), so an edit notices when the game changes who joins, the
music or the sounds of a line. A line without stage directions keeps its old fingerprint, and an `expect` written
against an older index (without them) still fits, except on a `StageDirections` change, which needs the new form.

**Dialogue index.** With the game index the runtime writes `StoryMods/dialogue-index-<pack>.json` per story
(`game-index.json` lists them under `dialogueIndexes`): every conversation, its dialogue graph in a compact form, and
the title and text fields of the records above, so the editor can show the game's script and records without
shipping them. The files are stamped like the game index and written atomically. `tools/dialogue-index.py <game json
dir> <out dir> [stamp]` and `MergeTest --dialogue-index` build the same files from extracted game data.

Any node of the conversation may be the anchor: a line, an instruction, a condition, a hub, a connector, a jump, or a
fragment inside it (`replaceText` only a line; nothing can go after a jump). Story Kit 0.3.0 adds `setCode` and
`relink`, and the prologue below.

**The prologue.** From dialogue index format 10 (Story Kit 0.3.0), each story's prologue
(`StoryPackConfigurationProperties.PrologueConversation`) is listed like the epilogue, as a conversation named
`$prologue:<pack>` (kind `prologue`), and `_ConversationEdits` ops may name it. Its slides are `PrologueImage("…")`
instructions (a game picture such as `Prologue/pe_city`, a mod picture as `mod:<id>/<name>`, or `""` for none) and
its timeline steps `AdvanceTimeline()` instructions: `setCode` changes them, `addChanges` adds more.

**The epilogue.** A story's epilogue (`StoryPackConfigurationProperties.EpilogueConversation` of its story pack
details) is not a story fragment, so it has no conversation record of its own. The dialogue index lists it as a
conversation named `$epilogue:<pack>` (kind `epilogue`), and `_ConversationEdits` ops may name it as their
`conversation`. The editor's endings add their epilogue lines this way: an `insertAfter` on the epilogue's start node
with a condition in front (the ending's rule), or a `redirect` to its `End()` node to replace the game's epilogue.
The epilogue screen has no Continue button: a line with no response after it is passed at once (during the loading
screen, for the first ones), so every epilogue line the editor writes is followed by a one-option menu. A narrator
line's `MenuText` is its heading, `year|place` ("1958|Porte Drazon").

**Choice panels.** `PagedDecisionPanelOnFinish` names the next panel to open, not changes; `ConversationOnFinish`
names a conversation to play. Changes happen only through the options' `Instruction`s, when the player finishes.

After loading, the runtime writes `StoryMods/load-report.json`: per file, what was added, replaced, patched and
removed, whether everything arrived in the running game, whether mod conditions compile, whether conversations point at
real dialogues, and where schedule changes landed (`placed`, `notPlaced`, `problems`). It and the game index are
written to a temporary file first and then moved, so a reader never sees half a file.

It also writes `StoryMods/game-index.json` from the game as the player has it, before any mod is merged:
characters, map tokens, every entity's name and title, variables, enums, story packs, the turn schedule and the Lua
functions with their parameters. The editor reads this file, so the kit never has to ship game data. It is rewritten
when the game or the runtime changes. Format 6 adds a map place's `kind`, a status's `image` and `color`, a codex
entry's `topic` and `category`, a story pack's `epilogue`, a summary's `segments`, and for every conditional
instruction how it recounts: `every` (`once`, `fragment`, `step`, `turn`), `resets` (values it sets to a fixed number)
and `calls` (the conditional instructions it evaluates), so the editor can tell which numbers the game works out again
and again (the house opinions, the economy, ...). Format 8 adds each conditional instruction's `rows` (`c`, its rule,
and `i`, its changes), which the game instruction gate's form lists. `tools/upgrade-index.py` adds these fields to an
older index offline.

## Kit files

Some things a story needs live in Unity assets, not in the game's database: the war board, above all. A mod describes
them in `kit/<Type>.json`, and the runtime builds the game objects from it. A kit file is versioned (`"format": 1`;
a newer format, an unknown type or a file that is not JSON leaves the whole mod out, like a broken data file). Items
that are wrong are skipped one by one and reported. Kit types so far: `WarOperation`, `Objective`, `UnitType`, `WarMap`, `NewsPicture`, `MapPlace`, `MapPaint`, `SceneOrder`, `Credits`, `SaveImport`, `MainMenuLook`; pictures go in `images/`.

### WarOperation (format 1)

The board of an operation on the game's Pales war map (Rizia story). The operation itself (`OperationData`: phases,
start rule, result, reports, casualty variables) and its phases (`WarFragmentData`) are ordinary data files; the kit
item only describes the board, keyed by the same operation name.

```
{"format": 1, "items": [{
  "operation": "MyWar_Op",                 the OperationData's NameInDatabase (one of the game's own: a rebalance, below)
  "template": "Operation_1",               a game operation whose board the rest starts from (default Operation_1)
  "map": "MyWar_Valley",                   or: a war map of a mod (kit/WarMap.json), fought on in place of Pales
  "tiles": ["1", "2", "S1", ...],          tiles taking part (names as in the war index); omitted: the template's
  "supplyLines": [["1", "2", "3"], ...],   omitted: the template's
  "tileSetups": [{"when": "", "tiles": [{"tile": "2", "owner": "Enemy", "fort": 2, "defence": "City",
                  "type": "Land", "ground": "Mountain", "flags": ["border", "antiAir"]}]}],
  "tileOverrides": [{"when": "Rule", "tiles": [...]}],           applied on top while their rule holds (all that hold)
  "enemyUnits": [{"when": "Rule", "units": [{"tile": "3", "unit": "LandUnit_Infantry", "side": "Enemy"}]}],
  "enemyUnitOverrides": [...], "playerCities": [...], "enemyCities": [...],
  "events": [
    {"on": "turn", "phase": 1, "turn": 3, "fragment": "MyWar_Call"},
    {"on": "capture", "tile": "12", "to": "Player", "fragment": "MyWar_Taken", "once": true},
    {"on": "battle", "tile": "12", "tileSide": "Enemy", "attacker": "Player", "fragment": "..."},
    {"on": "unitAction", "tile": "4", "side": "Player", "action": "Fortify", "instruction": "MyWar.Dug = true;"}],
  "objectives": ["MyWar_Obj_Port", {"name": "MyWar_Obj_Bridge", "startWithOperation": false}],
                                            objectives of kit/Objective.json this operation starts (a name alone: started)
  "settings": {"turnLimit": 8, "reinforcementThreshold": 10, "reinforcementCount": 3, "paratrooperChance": 20,
               "airStrikeDamage": 3, "airSupportValue": 3, "enemyAirStrikeChance": 10, "enemyAirStrikeChanceIncrease": 5,
               "musicIntro": "Music/...", "musicLoop": "Music/...", "blockades": [{"triggers": ["S3"], "blocked": ["S4"]}]}
}]}
```

- Every list the mod leaves out is the template's. A tile setup gives only what changes: each tile is completed from
  the template's own setup of that tile (or land, default ground, held by the player). Tile setup groups are the
  game's: the first whose rule holds is used (an empty rule always holds). Unit groups the same; override groups add up.
- `owner`: `Player`, `Enemy`, `EmptySea`. `defence`: `None`, `DefencePoint`, `FortifiedDefencePoint`,
  `CitySurroundings`, `City`, `KeyLocation`. `flags`: `deployment`, `border`, `shore`, `antiAir`, `coastalArtillery`,
  `enemyAirfield`, `supplyBroken`. `unit` is a unit type's asset name (`LandUnit_Infantry`, `NavalUnit_Submarine`,
  `City_Pales`, ...: the war index lists them). `action` is one of the game's token actions (`Move`, `Fortify`, ...).
- Events are the mod's only (never the template's). An event's `when` is checked when the phase is set up.
- War facts (memory items of the mod the runtime writes, each optional): `tilesHeld` (land tiles the player holds),
  and for the phase being fought or just ended `tilesTaken`, `tilesLost` (land tiles won and lost against the phase's
  start), `phaseOurLosses`, `phaseEnemyLosses` (units lost by each side since the phase began); `phaseStart` (a text
  item) keeps that start (`phase|our dead|enemy dead|tiles held`), written when a phase's first turn begins. They are
  counted on every tile change and again on `GameFlowManager.FinishStoryFragment`, before the phase's ending changes
  and per-fragment conditional instructions run, so a report written when the phase ends reads the phase as fought.
- Checked when the phase opens: tiles not on the map, units on tiles not taking part, land units on sea or ships on
  land, unknown unit types, objectives off the board. Each is left out and written to the log.

**A game operation rebalanced** (Story Kit 0.3.0). An item named after one of the game's own operations
(`Operation_1`, `Operation_2`, `Operation_Tutorial`) needs no `OperationData` or phases of its own: it changes the
game's operation over its own board. The template is the operation itself; `map` (the operation stays on the Pales
map) is refused and `settle` left out (the game's story follows the fight). Every list it gives replaces the game's
(a tile setup is still completed tile by tile from the game's); with its own `tiles`, the whole board is its own
(the game's lists name tiles it may have left out). What it leaves out stays the game's exactly, rules and tile
changes included: the game's unit layouts and their overrides, its tile overrides (a stronger border fort by rule
still applies on top of a fort the mod sets), its city lists. Its `events` are added to the game's own, its
`objectives` start with it, its `settings` hold while it runs. The first mod to name a game operation keeps it; a
second is refused ("already rebalanced by"). Other mods' operations built on that operation as their template still
start from the game's board, not the rebalanced one.

**How it runs.** When a war phase opens (`WarFlowManager.SetupWarFragmentCoroutine`, first step; the game inlines
`WarOperationManager.Setup` there), the runtime builds a fresh `WarOperationData` for the phase's operation from the
kit item and the template, and puts it among the game's operations. The coroutine then picks it by name like any
other, and only after that restores a saved board, so loading a save mid-war works: saves keep names (fragment, tiles,
unit types, objectives) and the board is rebuilt from the same kit data every time. For a game operation rebalanced,
the board is a copy of the game's own `WarOperationData` with the mod's parts in place, and the game's own is kept
aside, so each phase starts again from it and the war index still lists the game's. The operation's `settings` replace
the game's war settings while its phases run and are put back at the next other phase or when the war map is left
(`MapManager.LoadMap`). The turn counter at the top of the war map (`WarTurnPanel`, a fixed row of ten dots in the
game) follows the turn limit in force: copies of its last dot for more turns, its last ones hidden for fewer, spread
over the row's own width. Objectives are added to `WarObjectiveManager`'s list (`Setup`, `SetupFromSaveData`); one with
`startWithOperation` is started when a phase is set up fresh (otherwise use the Lua `StartObjective("name")`).
An objective written inline (`{"name", "title", "description", "tile", "onStart", "onComplete", "startWithOperation"}`,
the shape before `kit/Objective.json`) is still read.

### Objective (format 1)

A war objective: a tile the player is asked to take, with changes when it starts and when it is done.

```
{"format": 1, "items": [{
  "name": "MyWar_Obj_Port",                the objective's name (StartObjective("MyWar_Obj_Port") starts it)
  "title": "Take the port",                shown in the war map's list of objectives
  "description": "It feeds the city.",
  "tile": "12",                            done when the player takes this tile
  "onStart": "", "onComplete": "MyWar.Port = true;"   instructions run when it starts and when it is done
}]}
```

Every objective whose tile is on the war map being set up is added to the game's objective list (so a change can start
it in any war); an operation's `objectives` start theirs when a phase opens. An objective on a tile the player already
holds never completes (the tile never changes hands): the editor warns about it. The first mod to define a name keeps
it.

### UnitType (format 1)

A new unit type: a copy of one of the game's unit types (its model, sounds and every value left out) with its own
values. War operations place it by name like a game unit (`enemyUnits`, `playerCities`, `enemyCities`).

```
{"format": 1, "items": [{
  "name": "MyWar_RoyalGuard",              the asset name the board and saves use
  "base": "LandUnit_Infantry",             the game unit type it is copied from (the war index lists them)
  "class": "LandUnit",                     LandUnit, NavalUnit, City (must be the base's)
  "side": "HouseToras",                    RizianArmy, HouseToras, HouseAzaro, HouseSazon
  "title": "Royal Guard", "description": "Picked men.",
  "stats": {"organization": 4, "attack": 4, "defence": 3, "landSupport": 2, "navalSupport": 0},
  "flags": {"fastMoveOnSupplyLine": false, "skipMountainPenalty": true, "mountainCrossingPenalty": false, "canBlockade": false},
  "trainable": true, "deployable": true,     on the production panel; on the deployment panel (never for cities)
  "costs": {"manpower": 2, "equipment": 1, "tanks": 0, "trucks": 0, "ships": 0, "submarines": 0, "bombers": 0, "fighters": 0},
  "variables": {"total": "MyWar.Guard_Total", "dead": "...", "deployed": "...", "inTraining": "...", "onMission": "...",
                "captured": "MyWar.Fort_Taken"},   the count variables (Integer; captured: Boolean, for cities)
  "image": "mod:my-war/guard", "icon": "mod:my-war/guard_icon",   pictures (see Images); omitted: the base's
  "scale": 1.2                             the model's size; omitted: the base's
}]}
```

Anything left out is the base's: a unit type without its own `variables` counts with the base's (the player's
infantry), which is rarely wanted; the editor makes a set for each unit type. **How it runs.** A unit type is made the
first time something asks for it (`Object.Instantiate` of the base's `WarUnitTypeData`, then the kit's values) and kept
for the session. The board of a mod operation is built with it; the deployment panel (`WarDeploymentPanel.Setup`) lists
the deployable ones, the production panel (`WarProductionPanel.Setup`, and its end-of-turn training step) the trainable
ones, and the war configuration's list of all unit types includes them. A saved war names its units, and the game
loads each by name through `AssetLoader.LoadAsset<WarUnitTypeData>`; the runtime hooks that loader natively (it is a
generic method IL2CPP shares between types, which Harmony can't patch) and answers with the mod's unit type.

### Images

A PNG in the mod's `images/` folder is the picture `mod:<mod id>/<name>` (the file name without `.png`; letters,
digits, `_` and `-`; at most 4096 pixels a side and 16 MB). Any image field of the game's data can name one where it
would name a game image key: a news article's picture (`NewsPicture`), a newspaper's logo and buttons
(`NewsCategoryData`), a map place's picture (`MapTokenData` `ImagePath`), a unit type's picture and icon, a war map.
Other files in `images/` are ignored with a note in the report; a mod may hold only pictures.

**How it runs.** The game loads every picture through one generic method, `AssetLoader.LoadAsset<T>(key, extension)`,
which IL2CPP shares between all `T`; the runtime hooks that shared body natively and, for a key that starts with `mod:`,
answers with a `Sprite` (or `Texture2D`) made from the PNG (`ImageConversion.LoadImage`, kept for the session). Other
keys go to the game as before. The report lists `kit/images` with the pictures found; the log says
`Images: mod:x/y loaded (WxH).` the first time each is shown.

### Music and sounds

An Ogg Vorbis (`.ogg`) or PCM WAV (`.wav`, 8, 16, 24 or 32-bit, or 32-bit float) file in the mod's `audio/` folder is
the track or sound `mod:<mod id>/<name>` (the file name without its extension; letters, digits, `_` and `-`; mono or
stereo; at most 64 MB and 20 minutes). Needs Story Kit 0.3.0. Every place the game takes a track or sound name can
name one:

```
PlayMusic("mod:my-mod/theme", "mod:my-mod/theme_Loop");     in any instruction or a line's stage directions
PlaySoundEffect("mod:my-mod/bell");
PlayCustomMapMusic("mod:my-mod/theme");
kit/WarOperation.json  "settings": {"musicIntro": "mod:my-mod/war", "musicLoop": "mod:my-mod/war_Loop"}
```

Music plays as the game's own does: the first name (the intro) once, then the second (the loop) over and over. A
track's loop part is the file named like it with `_Loop` (`theme.ogg` and `theme_Loop.ogg`); when a mod has no such
file, asking for `theme_Loop` gives `theme`, so a track without a loop part loops whole. Other files in `audio/` are
ignored with a note in the report.

**How it runs.** The game loads every track and sound by name through `AudioManager.LoadClip` (the scenes' calls) and
`AssetLoader.LoadAudioClip` (LoadClip's own loader, and the war map's music); the runtime patches both, and a name with
`mod:` in it gets the mod's clip, anything else goes on to the game. The game's Unity build has no audio decoder a mod
can use, so the runtime decodes the file itself (Ogg with NVorbis, MIT, compiled into the runtime from
`runtime/ThirdParty/NVorbis`; WAV with its own reader). The clip is made the first time it is asked for, as long as the
whole track, with its first 3 seconds decoded at once (a few milliseconds); the rest is decoded on a background thread
and put into the clip a little each frame (at most 3 ms of a frame), far ahead of where it plays. Each clip is kept for
the session. The report lists `kit/audio` with each file's channels, rate and length, a file that can't be read, and
every `mod:` name a mod's data or kit files play that no loaded mod has (it stays silent). The log says
`Audio: mod:x/y given to the game (… s, … channel(s), … Hz …)` when it is first played and `… decoded whole in the
background (…; its last second peaks at …)` when it is all in.

In the editor, **Music and sounds** (under the mod's other pages) uploads the files, plays them, and shows the name the
game plays each by; the music and sound pickers of a change ("Play music", "Play sound", "Play map music"), a
conversation's music and a war's map music list them first. The editor keeps the files in the browser with the
project, writes them to `audio/` and reads them back when the mod is opened again. It refuses MP3, Opus, FLAC and
compressed WAV (the runtime can't play them), and warns about files over 10 MB.

### NewsPicture (format 1)

The game's news articles have no picture of their own (only the newspaper's logo). A news picture adds one:

```
{"format": 1, "items": [{"name": "MyMod_BridgeOpens", "image": "mod:my-mod/bridge"}]}
```

`name` is a `NewsData` item (the mod's or the game's). When the article is drawn (`TemplateNewsArticle.Setup`), the
runtime puts the picture at the top of its text block, as wide as the text and at most 0.6 times as tall as wide; the
layout group of the article grows with it.

### MapPlace (format 1)

A new place on the national map. The place itself is a `MapTokenData` item (title, subtitle, type, picture,
description, `IsTokenEnabled`); the map only shows places that have a token object in the scene, so the kit says where:

```
{"format": 1, "items": [{"name": "MyMod_OldBridge", "base": "Rizia_City_Havas", "east": 0.04, "north": -0.03, "kind": "Event"}]}
```

The runtime copies the token object of `base` (a place of the game, whose look the new one takes) before the map's
tokens are set up (`TokenManager.SetupAllTokens`), names it after `name` and moves it `east` and `north` map units from
the base (up to 5; neighbouring cities are about 0.05 to 0.1 apart). `kind` (optional: `City`, `Country`, `Event` or
`Location`) is the kind of place the game takes the copy for; it names the button of the place's panel ("Open Event
Information"). Without it the copy keeps its base's kind, so a copy of a city says "Open City Information". Everything else is the game's own: the place shows while its `MapTokenData` is enabled
(`EnableToken`/`DisableToken`), fragments assigned to it (`AssignedToken`) are listed when it is clicked, and its status
effects work like any place's.

### MapPaint (format 1)

Part of a region of the national (or world) map painted in another colour while rules hold, with a front band:

```
{"format": 1, "items": [{
  "name": "MyMod_NorthHeld",
  "layer": "MapLayer_Zille_Brenas",        the game's map layer (MapLayerData) it is drawn over, in its shape
  "regions": "mod:my-mod/north_parts",     a picture of the mod: each part of the region in its own red value (1-255)
  "fill": "layer",                         "layer" (its own colours), "average" (its main colour, flat) or "#rrggbb"
  "outside": "clear",                      pixels in no part: "clear" or "layer" (drawn as the layer has them)
  "when": "MyMod.War_Declared == true",    the whole paint shows while this holds and a part is painted
  "heldTiles": "MyMod.Op_HeldTiles",       a war operation's "land tiles we hold" (a text: "3,17,42")
  "parts": [{"name": "North", "index": 1, "when": "", "tiles": ["3", "4"]}],
  "band": {"colour": "#f28434", "width": 6, "when": ""},
  "order": 0,
  "offset": {"x": 0, "y": 0}}]}            optional: the paint drawn moved by this many pixels of the region picture
```

A part is painted while its `when` holds and, when it names `tiles`, while the player holds one of them (by the
operation's `heldTiles` list, which the runtime keeps from the board while a phase is fought or settled and leaves as
the last phase left it). The band is drawn on the region's pixels that are not painted, within `width` pixels of
painted ones. The region picture is stretched to the layer's picture; a clear pixel belongs to no part.

The runtime copies the layer's object on `MapLayerManager.Setup` (one copy per paint, drawn a hair above the layers),
reads the layer's picture on the GPU (the game's art is never read from disk or written out), composes the paint
(`MapPaintKit.Compose`), and shows it while its rule holds. It checks again when a scene ends and when a turn begins,
and recomposes only when the painted parts or the band change. A flat fill takes the region picture's shape, so it can
paint where the layer draws nothing (an isle the layer leaves to its neighbour); the layer's own colours keep the
layer's shape. Problems (no such picture, a part with no number, war tiles with no `heldTiles`) are reported at load.

A region can reach past the layer's picture (the Kreleck isles lie just west of the world map's small Zille layer):
draw the part in the region picture moved the other way, inside its frame, and give the move as `offset` (right and
up, in the region picture's pixels; negative: left and down). The copy is moved by as much along the picture's axes
(read from the mesh's UVs, else its bounds), and a `"layer"` fill reads the layer's colours where the copy lands. A map
shown without the paint's layer (the war table has none of the national map's layers) leaves the paint waiting, with a
line in the log, until a map with it is shown again.

### SceneOrder (format 1)

The order of scenes within a step. A step opens all its story fragments at once and the player picks the order;
a scene order holds some of them back:

```
{"format": 1, "items": [
  {"name": "MyMod_FirstCall", "before": ["Turn01_A_TorasPoliticalOverview"]},
  {"name": "MyMod_SecondCall", "after": ["MyMod_FirstCall"]},
  {"name": "MyMod_Briefing", "blocksWar": true}]}
```

`name` is a story fragment (conversation, decision, bill, narration or war fragment) of any mod or of the game.
While it is enabled and not done: every fragment in its `before` list waits; it waits itself while any fragment of
its `after` list is enabled and not done; with `blocksWar` the war fragments of the step wait. (The end-turn button
waits for every fragment a mod adds, with or without an order: while one is enabled and not done, the button stays
hidden and ending the turn is refused. The older `blocksTurnEnd` is still read and changes nothing.) A waiting fragment is taken out of the game's list of
enabled fragments (`GameFlow.EnabledNotDoneStoryFragments`) each time the step is evaluated, so it is not on the map and
does not count as open; it comes back as soon as nothing holds it. When every enabled fragment would wait (orders in
a circle), the first one is let through. Orders naming fragments that don't exist are dropped and reported.

### Credits (format 1)

Lines of the mod in a story's credits (the roll after the ending, and **Credits** in the main menu):

```
{"format": 1, "items": [
  {"name": "MyMod_Credits", "pack": "StoryPack_Rizia", "at": "start",
   "rows": [{"text": "The Bridge (a story mod)", "type": "primary-group-title"}, {"text": "Ada Lovell", "type": "primary-name"}]}]}
```

The game reads a story's credits from a CSV of `Text,Type` rows; the runtime gives it a copy with the mods' rows in,
after the header row (`at: "start"`) or after the last row (`"end"`), each mod in load order. A row's type is one the
game styles: `primary-group-title` (a heading), `primary-name` or `primary-role`. A row with a comma is quoted for the
game's reader. A row of another type, a row over several lines or a story that doesn't exist is reported at load.

### MainMenuLook (format 1)

How the main menu shows the mod (the editor's **Main menu look**):

```
{"format": 1, "items": [
  {"name": "MyMod_MainMenuLook", "logo": "mod:mymod/logo", "title": "THE BRIDGE", "subtitle": "A story mod", "rules": true}]}
```

On the maroon band at the top of the main menu: `logo`, a picture of the mod (`images/<name>.png`), in place of the
SUZERAIN logo, its aspect kept inside the logo's place (402×78 in the menu's units, pixels at 1920×1080; the game's own
logo picture is 650×126, and a PNG with a transparent background of about that size fits best); `title`, in the
menu header's font and the game's gold, between two fine gold rules (`rules`, on unless `false`), and `subtitle` in
italics beneath it, at the bottom of the band, at most 40 and 60 characters on one line (a long one is made smaller to
fit). Every field is optional; one with none is reported. The logo moves up only as far as the title block needs, and
becomes smaller only if it can't fit; the rest of the menu is left as it is. Placed in the band's own units whenever
the menu shows or changes page, so the game's canvas scaling keeps it right at any resolution; the log says where, and
that it is clear of the Story Kit's line in the top-left corner. The menu has one logo: when several mods have a look,
the last mod in load order wins, and the load report of that mod says whose look it replaces.

### SaveImport (format 1)

What a mod makes of a save of an older version of itself (the editor's **Older saves**):

```
{"format": 1, "items": [
  {"name": "MyMod_SaveImport_V1", "pack": "StoryPack_Rizia", "set": "MyMod", "from": "save",
   "done": "MyMod.Imported_SaveImport_V1", "prelude": "local function Old(n) return __old[n] end ...",
   "script": "do local ok, v = pcall(function() return Old(\"MyMod.OldName\") end) ... end ...",
   "names": {"MyMod_Op_Phase2_Old": "MyMod_Op_Phase2"}}]}
```

When the game loads a save of the story `pack`, the runtime reads the older values of the value set `set`, once:
from the save's own variables (`from: "save"`; only a save that holds values of the set but not the yes/no `done`), or
from the file SuzerainModdingKit kept next to the save, `moddingkit/<save file>` (`active.json` for the active save;
`from: "moddingkit"`; only a save that holds no value of the set). It runs `prelude` and `script` as one Lua block with
the older values in the local table `__old` (yes/no, numbers and texts; lists and objects are left out); the editor
writes the script so that it copies the values whose names are the same, sets each row from the older values, works
out the copies a war operation keeps of its lists for each phase played, and sets `done`. `names` renames phase scenes
and unit types in the war board kept in the save, so the game resumes the next phase from it. A new campaign is never
carried over (SuzerainModdingKit's `active.json` may be left from another game), nor an active save whose
`active.json` was written more than 10 minutes apart from it. The script runs once more before the first step is
evaluated (it sets values from the older ones only, so a second run changes nothing). The log says which saves were
carried over and how many values were read.

### WarMap (format 1)

A war map of the mod: a picture with tiles drawn on it, fought on instead of the Pales map by any `WarOperation` that
names it in `"map"` (in place of `"template"`).

```
{"format": 1, "items": [{
  "name": "MyWar_Valley",
  "image": "mod:my-war/valley",            the picture (see Images); a wide one suits the war table
  "camera": [0.1, 0.1, 0.9, 0.9],           where the camera may go: left, top, right, bottom, fractions of the picture
  "tiles": [{
    "name": "V1", "type": "Land",           Land or Sea
    "ground": "Default",                    Default or Mountain
    "shore": true, "fort": 0, "defence": "None",
    "shape": [[0, 0], [0.25, 0], [0.24, 0.31], [0, 0.33]],   the outline, [x, y] fractions of the picture (y down)
    "centre": [0.12, 0.15],                 where its unit stands; omitted: the deepest point inside
    "neighbours": ["V2", "V5"]               the tiles a unit can move to (made two-way)
  }]
}]}
```

The map is the operation's template: its tiles take part, each set up from its own values (land is the player's, sea
empty), and the operation's `tileSetups`, units, cities and supply lines change it like they change a game operation.

**How it runs.** The game has one war table, the Pales map prefab: six picture panels and a `Tile Map` of tile objects
the tile manager collects (active ones only) when a phase is set up. For an operation on a mod map, just before that
the runtime hides the Pales panels and tiles, lays the mod's picture in the middle of the table (a copy of a panel,
its texture swapped), makes a tile object for each mod tile from a copy of one of the game's (shader, collider and token
anchor), draws the tile's mask texture from its outline the way the game's are encoded, links the neighbours, sets the
camera bounds from `camera`, and opens the camera on the middle tile. The picture is drawn at a size that makes its land
tiles about 1.5 times the size of a Pales tile (the units, labels and zoom are made for those), never larger than the
Pales sheet: a map of 12 tiles is a small board in the middle of the table, a map of 100 fills it. A Pales operation on the same table puts everything back. The log says
`War map: <mod>: <map> laid on the war table: …`.

In the editor, a **war map** is drawn on its uploaded picture: click the corners of each tile (corners snap to those of
the tiles already drawn, so borders are shared), set each tile's kind, ground, fort, defence and shore, and let
"Work out neighbours" link the tiles whose outlines share a border (corners alone don't count); neighbours can be
changed by hand. A war operation picks the map under its board, "Starts from".

### War index

`StoryMods/war-index.json` lists what the editor needs to draw the board: every tile of the Pales map (type, ground,
shore, defence, neighbours, centre, size and outline in map space), the unit types, the objectives, the game's
operations in the kit format above (to copy from), and the war settings. The runtime writes it at the game's first start
with the kit, next to the game index (and again when the game or the runtime changes): once the menu is up it loads the
Pales war map and war prefabs and the War folder's unit types and objectives through the game's Addressables, reads
them without putting anything in the scene, and releases them (`"source": "assets"`; about a second in the background,
some 0.5 s of it on the main thread spread over frames, the longest about 30 ms). The first time a war board is set up
in the game it writes the file once more from the running war (`"source": "game"`), which differs only in the tiles'
defences, as that war set them up. `tools/war-index.py <game folder> <out>` derives the same file offline from the
game's asset bundles (the packages in `tools/war-index-requirements.txt`), without the game; its tile outlines are traced
the same way (`WarIndex.Shape`, checked in the self-test), though a few points of a few tiles differ by a pixel of the
mask, as the runtime reads the masks back through the GPU. A mod compiles the same from any of them (the release build
uses the offline one). None is shipped: it is the player's own game.

In the editor, a **war operation** is written like any other item (phases with "when and where", the board on the
map, events, how it ends), and **New war** in the Write sidebar writes a whole war from a few answers: the operation,
its phases, the win and lose reports, a decision that declares the war, and news of the outcome. Each operation keeps
**war facts** the rules and changes can use by name: won, over, phases played, cities taken in the last phase, enemy
losses, our losses and the land tiles we hold. Its events can open scenes over the map, make changes when a tile
changes hands, or land units mid-war (`"on": "land"`: a side, units each with an optional rule, the tiles to land
near in order, at a phase and turn or once a rule holds; the runtime puts each unit on the nearest free tile its side
holds, out of contact if asked, and sets the landing's own yes/no memory item so it happens once). A phase can make
changes when it ends.

**What each phase keeps**: memory items of the mod (facts about the phase just fought) copied when each phase ends, after
the mod's facts are checked, into `Item_P1`, `Item_P2`, … with a yes/no per phase (`<Set>.War_<operation>_Kept<n>`) saying
it was played. A text made of parts can then have a group of parts **told for each phase** played (or only the first or
last one it says something about): in it, a kept item reads as that phase left it, and the operation's "phases played"
is the phase's number (`{Set.War_X_PhasesPlayed:R}` writes it in Roman numerals). A codex history tells every phase in
its own sentence this way, and a paper on the third phase can name the second's copy in a rule. It is all ordinary
game data: one conditional instruction copies the items, and the text's Lua loops over the phases.

A **conversation** can come up more than once: each further time is its own scene (title, subtitle, moment, map
place, rule) opening the same lines. **Facts** keep yes/no items, and also texts (a list of the names whose rule
holds, joined "A, B and C"; the first value whose rule holds) and numbers (the first that holds; a copy of a sum). A
**routine** makes changes with no scene to carry them: once, the first time its rule holds, or once every turn (as the
turn begins) while it holds. Changes can also play **music and sounds** and move the **camera**, as the game's own
scenes do (`PlayMusic("R_Crisis", "R_Crisis_Loop")`, `PlaySoundEffect`, `StopMusic`, `LookAt`): the editor offers the
tracks the game's scenes play (game index format 7), and a playtest writes each cue to the transcript. A scene's
**order** can name several scenes it waits for or comes before; naming a conversation of the mod names every time it
comes up, and further times keep the first time's order.

## Playtest

`StoryMods/.playtest.json` (read once, then deleted) makes the runtime play a new campaign by itself. A flag file
older than one hour is ignored and deleted, and the playtest hooks are only installed when a run is armed:

```
{"pack": "StoryPack_Rizia", "target": "MyConversation, Other", "maxMinutes": 15, "seed": 0, "campaign": "ModKit Playtest"}
```

It answers setup screens with defaults, opens story fragments (targets first), picks responses by seed, and stops when
every target is done. The transcript and screenshots go to `StoryMods/playtest/`. With `tools/run-headless.sh` this
runs with no window. `picks` choose decision options (`"Decision": "regex"` or a number), bills (`"Bill": "sign"` or
`"veto"`) and the options ticked on each page of a choice panel (`"Panel": "1,3"`, or page by page: `"Panel": "3|1||2,4"`); every page of a panel and every
bill is photographed. `"load": 4` starts from the newest turn save of the playtest campaign at turn 4 instead of a new campaign (only
saves of that campaign name are loaded), which keeps a run on a late scene short; `"loadFile": "TurnSave_….json"` starts from that save file, whatever its campaign.

`tools/run-headless.sh` never lets a run touch the player's saves: the game runs in a Proton prefix of its own
(`TEST_PREFIX`, default `~/.local/share/modkit/test-prefix`, made by Proton on first use and reused), so every save a
run makes lands there, where Steam Cloud doesn't look. (Runs in the player's own prefix had Steam Cloud upload their
saves; deleted locally, they came back at the player's next start, and Continue loaded a test save.) The test prefix's
save folder starts each run empty (`KEEP_SAVES=1` keeps the previous run's saves, for a run that continues from them)
and holds only what `SEED_SAVES` puts in: a space-separated list of save files, each a path or a file name looked up
in `~/.local/share/modkit/test-fixtures/` (the playtest campaign's turn saves) and then in the player's save folder,
which is only ever read; a 3.1 save's `moddingkit/<save>.json` comes with it. The run checksums the player's save
folder before and after and says whether it is unchanged:

```
SEED_SAVES=TurnSave_14-12-2026_00-55-11.json tools/run-headless.sh 'Playtest finished' 1500   # with "load": 4
SEED_SAVES=TurnSave_01-12-2026_18-16-48.json tools/run-headless.sh 'Playtest finished' 1500   # a 3.1 save, carried over
```

`GAME_LANG=Chinese` (or `Japanese`, `Czech`, `BrazilianPortuguese`) runs the game in that language: the run sets it in
the test prefix's `playersettings.dat` (`tools/test-language.py`, which refuses the player's own prefix) and sets it
back to English afterwards. For research, a file `StoryMods/.localisation-keys` (made in the last hour) makes the
runtime write every text the game localizes to `StoryMods/localisation-keys.txt`; its lines `Language<TAB>key<TAB>text`
put texts into the game's own translation table (which the PC game doesn't ship), and a line `nofix` shows the game's
choice as it would be without the Story Kit's stale-translation fix. A war action `"lose": ["46"]` makes the
enemy take a tile, as `"capture"` makes the player take one. `"pan": "front"` checks the war map camera with real keyboard and mouse input (zoom, screen edge, drag, keys, the view on
the map); at a deployment it then deploys `"deploys"` units one after another (default 3), moving the camera with
the keys between them, and fails if the view moves after a deployment. `"show": "overview:Military/0/Brenas"` opens an Overview page, writes the entries it lists to the transcript, and selects and scrolls to the one whose title holds the text. An action `{"end": true}` ends the story as after the last turn: the epilogue (every line
photographed) and the summary (both pages photographed), and the run stops there. The full list of options is at the
top of `runtime/Playtest.cs`.

## Build

The runtime is a KitLoader mod: `runtime/Host/LoaderHost.cs` (`LoaderEntry : KitMod`) forwards KitLoader's callbacks
(start, first frame, every frame), and the rest of the kit talks to the loader only through `runtime/Host/IKitHost.cs`
(name, log, game folder, Harmony, native hooks). MelonLoader is not supported (retired 2026-12-15).

Building needs KitLoader in the game folder (the Suzerain Story Kit, or `loader/tools/game-test.sh install`): its
libraries (`KitLoader/core`, or `-p:KitLoaderDir=<package>/KitLoader/core`) and the interop assemblies it generates
from the game at its first start (`KitLoader/Interop`, or `-p:Il2CppDir=...`). Before the game has been started with
KitLoader, generate them with `dotnet <game>/KitLoader/core/KitLoader.Core.dll --generate <game>`; the build stops
with that advice when they are missing. `tools/InteropCheck` checks that a build calls only members KitLoader's set has.

```
cd runtime && dotnet build -c Release -t:Deploy        # game closed; into KitLoader/Mods/ (bin/Release/net6.0/ModKit.Runtime.dll)
dotnet run --project tools/InteropCheck -- runtime/bin/Release/net6.0/ModKit.Runtime.dll <game>/KitLoader/Interop
cd tests/MergeTest && dotnet run -- <game json dir> <mod dir> <out dir>   # check a merge without the game
cd tests/MergeTest && dotnet run -- --boundary <game json dir> <StoryMods dir> <out dir>
                                                       # ... and what it costs the game: texts copied out and back, memory
cd tests/MergeTest && dotnet run -- --selftest                            # merge and edit cases on made-up data
cd tests/MergeTest && dotnet run -- --dialogue-index <game json dir> <out dir> [stamp]
cd tests/MergeTest && dotnet run -- --war-check <war-index.json> <mod>/kit/WarOperation.json   # build a mod's war boards offline
tools/war-index.py <game folder> <out>                 # the war index from the game files (packages: tools/war-index-requirements.txt)
tools/run-headless.sh                                  # run the game (on KitLoader, in its own test prefix) with no window until the load report
cd editor && npm install && npm run dev                # the editor; npm run build for the static site
```

## Licence

The kit's code is MIT-licensed (`LICENSE`): the runtime, the editor, the tools and the release scripts. The Story Kit
zip carries it as `KitLoader/licenses/ModKit-LICENSE.txt`, next to KitLoader's own. Story mods made with the kit are
their authors' and come with their own terms; The Zille War's story text, art and data are its author's (free to
play, not licensed for reuse). The runtime includes NVorbis (MIT, Andrew Ward; `runtime/ThirdParty/NVorbis/LICENSE`).
The editor website bundles two fonts under the SIL Open Font License 1.1: IBM Plex Sans (Copyright 2019 IBM Corp.) and
Courier Prime (Copyright 2015 The Courier Prime Project Authors). Their licences are served with the site from
`editor/public/licenses/`.
