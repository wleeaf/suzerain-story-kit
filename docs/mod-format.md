# The story mod format

What a story mod is made of, file by file: the mod's data files, the kit files, translations and the edits to
the game's own content. The editor writes all of this for you; this is the reference for reading a mod's files or
writing them by hand.

## A mod

```
StoryMods/<mod>/
  mod.json                 {"id": "...", "name": "...", "version": "...", "format": 1, "requiresKit": "0.5.0"}
  data/<File>.json         {"items": [ ... ]}  merged into the game's database file <File>
  kit/<Type>.json          {"format": 1, "items": [ ... ]}  things the game keeps outside its database (see Kit files)
  images/<name>.png        pictures of the mod, used as "mod:<mod id>/<name>" (see Images)
  lang/<Language>/<name>.png   the game's pictures as that language shows them (see Languages the game doesn't have)
  images/game/<name>.png   replacements for the game's own pictures, by name (see Images)
  audio/<name>.ogg|.wav    music and sounds of the mod, played as "mod:<mod id>/<name>" (see Music and sounds)
  lang/<Language>.json     the mod's texts in another language: one of the game's, or any other (see Translations)
  fonts/*.ttf|otf          fonts for a translation whose letters the game's fonts lack (see Translations)
```

The player switches mods on and off on the main menu's **Mods** page (Story Kit 0.8.0). The choices are in
`StoryMods/.kit-settings.json`, by the mod's id: `{"mods": {"my-mod": false}}`; a MelonLoader or BepInEx mod goes by its
DLL's name, `"dll:SomeMod"`. A mod without a choice there is on, or off when its `mod.json` says `"enabled": false`.
Leaving the page loads the main menu again, and the game's database with the mods that are on when a mod with data was
switched.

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

#### Languages the game doesn't have (Story Kit 0.5.0)

`lang/<Language>.json` may name any language: `Italian.json`, `Arabic.json`, `Brazilian Portuguese.json` (2 to 40
letters, spaces and `-` inside; not `English`). Such a **kit language** is shown whatever the game's Options say: the
player leaves the game in English, and the kit puts in the translation through the same hooks, matched the same way
(each text by its record or line and the fingerprint of its English, so an English that changed shows in English, never
as a translation of something else). One kit language installed is shown; with several, the first by name, and the
player picks with `StoryMods/.kit-settings.json`: `{"language": "Italian"}` (`"English"` turns them off and leaves the
game's own language setting in charge). The load report and the log say which language is shown. Several mods may
translate into the same language; the later mod wins a text, as with the game's languages.

A kit language file may also hold the game's **interface texts** (menus, buttons, labels, messages: texts the game's
code or scenes set, which have no record), and say how the language is written:

```
{"direction": "rtl", "shaping": "kit",
 "texts": [ ... as above ... ],
 "interface": [
   {"source": "Resolution", "text": "Risoluzione"},
   {"expect": "<fingerprint of the English>", "text": "Carica partita"},
   {"match": "^(.+) Billion$", "text": "$1 miliardi"},
   {"match": "^Campaign: (.+)$", "text": "Campagna: $1", "split": true}]}
```

An interface text is matched on its English as TextMeshPro takes it in (`TMP_Text.ParseInputText` for texts set from
code or written in a scene, and `TMP_Text.SetText`): `source` (the English), or `expect` (its fingerprint, for a mod
that doesn't copy the game's text; spaces around the text are kept around the translation), else the first `match`
(a .NET regular expression over the whole text, without the spaces around it; `$1` puts in a group; with `"split":
true` each group is first looked up as an interface text itself). The translation becomes the component's text, so
the game reads it back. Every lookup is remembered, so a text costs one dictionary lookup after its first time. The
log says once a minute while texts change how many were looked at and translated, and the time spent. Measured with
the Arabic translation converted below (674 interface texts and patterns): 3,400 to 5,000 texts looked at in the
first two minutes of a turn (the menu, the map, the news, the Overview, a conversation, the journal), about 50 ms in
all, 10 to 16 µs a text. Texts already on screen when the mods load (the main menu) are looked up once then. Texts the game builds from parts
(`"+{0} per turn"` after the number is put in) are matched as a whole, so they need a `match` pattern. When a whole text isn't found and it has rich text tags or line breaks, each piece between them is looked up
on its own: the game wraps its own words in tags (a speaker label `<uppercase>You</uppercase> :`).

**Values the game's scripts put into sentences.** Some texts have a slot, `{RiziaDLCText.RoyalJet}`, which the game fills
with what a script wrote into that variable, in English ("The Golden Eagle"). `"values"` translates them:

```
"values": [{"variable": "RiziaDLCText.RoyalJet", "source": "The Golden Eagle", "text": "Altın Kartal"}]
```

`source` is the whole value (`expect`, its fingerprint, works too); spaces around it are kept. The variable keeps its
English, since the game's rules compare it; only the text shown changes. This works for the game's four other languages as
well. The same translation is used in every sentence with that slot, so write sentences that need no ending on it. A
value without a translation shows in English.

**Collecting interface texts.** A translator can let the game list its interface texts: with a kit language installed
and an empty file `StoryMods/.interface-texts` (made in the last day), the kit writes every text TextMeshPro is given
that has no interface translation and only English letters to `StoryMods/interface-texts.txt`, once each, one a line
(line breaks as `\n`). Play through the screens to translate (menus, options, the map, the war, the endings); the file
grows across runs. It also lists texts the game builds from parts, which then need a `match` pattern.

**Right to left.** `"direction": "rtl"` (Arabic, Persian, Urdu, Hebrew): TextMeshPro neither joins Arabic letters nor
orders mixed text, but it can lay a text out from the right. For every text with right-to-left letters the kit turns on
the component's right-to-left layout (`isRightToLeftText`), aligns it right where it was aligned left, and sets its
letter spacing to 0 (spacing breaks joined letters); a component that later shows a text without such letters gets its
own settings back. `"shaping"` says who prepares the text for that layout:

- `"kit"` (the default): the translation is written as normal Arabic (U+0600 letters, in reading order). The kit
  joins the letters (Arabic Presentation Forms: initial, medial, final, isolated, and the lam-alef ligatures, the
  Persian letters پ چ ژ ک گ ی too), turns runs of numbers and Latin words round so they read left to right, with a
  sign before a number and a % after it, and mirrors brackets (`runtime/RightToLeft.cs`). Harakat are kept but not
  placed (TextMeshPro has no mark positioning), and the order of mixed text is a simple one, not the full Unicode
  bidi algorithm: a Latin phrase with brackets inside an Arabic sentence may come out in the wrong order.
- `"prepared"`: the texts are already as the layout wants them (Arabic in presentation forms, reading order, runs of
  numbers turned round, brackets mirrored), as packs made for the game's files are; the kit changes nothing in them.

**Capitals.** The game puts many headings in capitals by itself, the English way (`i` → `I`). For Turkish and
Azerbaijani (or any language file with `"capitals": "turkish"`) the kit writes the dotted capital first, so "Ekonomi"
shows as "EKONOMİ"; `"capitals": "latin"` turns that off. Only the translation's own words change: a name that is the
same in English ("LIVIA SUNO") and a text without a translation keep their `I`.

**Names in capitals.** `"names": ["Armadine Industries", "Rizia"]` lists names whose words keep a plain I when a heading is
shown in capitals: "ARMADINE INDUSTRIES ELEKTRONİKTE ÖNCÜ".

**Line spacing.** The game's fonts are spaced for English capitals; accents above and tails below them crowd a heading of
several lines. `"lineHeights": {"Oswald-Bold": 1.2}` makes the lines of one of the game's fonts that much higher while the
language is shown (Oswald-Bold: the newspapers' headlines).

**Fonts.** The game's own fonts fall back to Noto fonts for Arabic, Chinese, Japanese, Korean, Thai, Bengali and
Devanagari (its Noto Sans Arabic has every Arabic presentation form), so most languages need no font. A mod may bring
fonts in `fonts/` (`.ttf` or `.otf`, with the font's licence next to it): the kit makes a TextMeshPro font of each
(drawn as needed) and puts it first among the fallbacks of every font the game draws with, so a letter the game's
font lacks comes from the mod's font before the game's own fallbacks. Use a font whose licence lets you ship it
(the SIL Open Font License does).

Most of the game's own fonts have the letters of Western Europe only: `ğ ı ş İ` and others come from Noto Serif, which
shows beside the game's typefaces. A font file named as one of the game's fonts (`fonts/Lora-Bold SDF.ttf`; the log
names each font as it is first used) is used for that font only, before the others: the same typeface with the
missing letters. A playtest's `texts.txt` lists the letters that came from another font, and texts that don't fit.

**Pictures with words in them** (the names of seas and countries on the maps, a poster) go beside the language file, in
a folder with its name: `lang/Turkish/T_Map_World_01.dds` is shown in place of the game's `T_Map_World_01` while Turkish
is the language, and the game's own otherwise. Names, sizes and kinds are as in `images/game/` (see
[Images](#images)); a language's picture goes before one in `images/game/`, and when two mods bring one, the later mod's
is shown, as with texts. A folder without its `lang/<Language>.json` is ignored with a note in the report.

`tools/convert-translation.py` turns a translation made by overwriting the game's files into such a mod (see
[porting.md](porting.md#translations)).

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
| `insertAfter` | `entry`, `nodes`, optional `to: {"id", "expect"}` | the anchor's outputs go to `entry`; the new nodes end on `$next`, or on `$to` to continue at another line of the same dialogue (also after a last line). With a `to` no node links to as `$to`, `$next` means that line (older editors wrote it so) |
| `addChanges` | `entry`, `nodes` (an instruction) | the same, for a `FlowInstruction` |
| `addOption` | `entry`, `nodes` (one with `"$option": true`), optional `to` | every menu holding the anchor option gains `entry` (an option, or a condition in front of it): the nearest nodes above the anchor that are not conditions, so an option two lines lead to (one menu per path) gets its new sibling on both paths; the load report lists them (`menus`, and "in the menus after …" on the placed line). The new option sits just below the last option of all of them. A speaker that is another story's player is refused. With `"after": true` the anchor is the line the menu follows, and `"also": [{"id", "expect"}]` names more lines whose menus get the same option (there is no `$next` then) |
| `gate` | `entry`, `nodes` (a condition `$anchor` / `$next`) | every link into the anchor (and its start flag, and jumps to it) goes through the condition |
| `hide` | as `gate`, the false pin empty | the same, for an option: it is left out of the menu while the rule holds |
| `replaceText` | `text` and/or `menuText`; or `entry`, `nodes` with a `"$copyOf": "$anchor"` node | changes the line in place, or puts a condition in front choosing between a copy with the new text and the game's line |
| `redirect` | `to: {"id", "expect"}`, optional `entry`, `nodes` | the anchor goes on to another line of the same dialogue (behind a condition if given) |
| `addScene` | `entry` (a `FlowFragment`, or a condition whose first way leads to it), `nodes`, optional `to` | a container with its own start node after the anchor; it goes on to `$next` or `$to`, or ends the conversation |
| `setCode` (0.3.0) | `expression`, `mode` (`set`, `append`, `and`, `or`), optional `only`; or `"field": "StageDirections"` with `mode` `set`, `append` or `remove` | the anchor, a game instruction or condition, gets new Lua in place: set (`""` removes an instruction's changes; `"true"` lets a condition always through), added after an instruction's own, or combined with a condition's rule; with `only` (a rule), the runtime writes the game's code and the new one side by side behind it. With `field`, a line's (or option's) stage directions change instead: replaced, calls added after its own, or one call taken out (`expression` names it; whitespace outside quotes doesn't matter). Stage directions are a list of calls the game converts one by one, not Lua, so they take no `only`: the editor puts a copy of the line with the new calls behind a condition (`replaceText` with `$copyOf`) |
| `relink` (0.3.0) | a jump: `from` (its target now), `to`; any other node: `pin`, `from` and/or `to`; optional `only` (a rule) and `entry` (an id for the condition it needs) | a jump goes to another node of the same conversation; otherwise on that pin the link to `from` goes to `to`, or `to` is added, or `from` is removed (a pin other than a condition's is never left empty). With `only`, a condition (`entry`) holds the change while the rule does: on a retarget it leads to `to` or `from`; a link or an unlink only when the node added or taken out is an answer of a menu (a condition with an empty pin hides an option, but would stop a line); a jump only when `to` and `from` share a parent (the condition takes the jump's place) |
| `move` (0.7.0) | `to: {"id", "expect"}`, `place` (`after`, the default, or `before`), `ids` (three ids of the mod's own), optional `pin`, `only` (a rule) | the anchor plays somewhere else in its conversation. A line, an instruction or a box: what led to it goes on at what followed it, and it goes after `to` (on its output `pin`: a condition's 0 or 1), or before it on every way that leads there; it may go into another part of the conversation. An answer of a menu: it goes beside the answer `to`, into every menu that lists that one, keeps what follows it, and gets a canvas position between its new neighbours. With `only`, a line is at its new place only while the rule holds (not an answer, and not into another part). `ids` are for the nodes a link alone can't replace: a hub or condition where the anchor was, and with `only` the conditions around its new place. It is refused where the conversation would stop (the only answer of a menu), where the line it goes before is one of several ways on, and after a jump or an end |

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

The editor writes a mod's `relink` ops first, then its `move` ops, then the others: the others are made at the game's
lines wherever they now are, so lines added after a moved line go with it.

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
that are wrong are skipped one by one and reported. Kit types so far: `WarOperation`, `Objective`, `UnitType`, `WarMap`, `NewsPicture`, `MapPlace`, `MapPaint`, `SceneOrder`, `Credits`, `SaveImport`, `MainMenuLook`, `Scene3D`; pictures go in `images/`.

### WarOperation (format 1)

The board of an operation on the game's Pales war map (Rizia's; from kit 0.6.2 also in Sordland and The Neutral Lens, which borrow Rizia's war table). The operation itself (`OperationData`: phases,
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
  `once` (default true) lets an event happen the first time only; for a capture event's `instruction` the runtime keeps
  what has run in the save, in `StoryKit_Saved.War_<operation>`.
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

**Replacing the game's pictures.** A PNG in `images/game/` replaces the game's own picture of the same name, wherever
the game loads it by path: `images/game/p_albin.png` replaces `Portraits/p_albin` (Albin Clavin's portrait), the name
being the last part of the path (the game's data names the path, as `CharacterData`'s `PortraitImagePath`). The big
pictures on the game's 3D surfaces, such as its maps (`T_Map_Sordland_01` to `_04`, `T_Map_World_01` to `_06`), are
replaced the same way. Nothing else is needed: no data file names it. When two mods replace the same picture, the one loaded first is used and the
other's load report says so. Pictures the game doesn't load through its asset loader (some interface art built into
its scenes) can't be replaced this way. A replacement may also be a `.dds` file
(DXT1/BC1, or DXT5/BC3 with transparency; sides in multiples of 4), which the graphics card takes as it is: better for a
map, whose pieces are 4096x4096. Give it the size and colours of the original. If it holds the whole row of mipmaps, down
to 1x1, those are used too, which keeps fine lines calm on a map seen from afar. This is what portrait packs become: [tools/convert-asset-mod.py](../tools/convert-asset-mod.py)
turns an asset-bundle portrait mod into such a folder.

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

In a kit language, the rows show their translation where the language file's `interface` has their text; names stay.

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

### Scene3D (format 1)

A 3D scene a conversation can play: a `.glb` file from Blender (or any 3D program that exports glTF 2.0) in the mod's
`scenes/` folder, and what clicking its objects does. No code is needed.

```
{"format": 1, "items": [{
  "name": "study", "model": "study.glb", "result": "MyMod.Study",
  "ambient": "#26282f", "brightness": 1, "camera": "Camera",          all three optional
  "start": [{"say": "The desk is as he left it."}],
  "clicks": [
    {"object": "drawer", "label": "The middle drawer", "then": "stop", "do": [{"play": "Open drawer"}, {"say": "It gives."}]},
    {"object": "lamp", "label": "The lamp", "then": "cycle", "do": [[{"hide": "lamp light"}], [{"show": "lamp light"}]]},
    {"object": "letter", "label": "A letter", "do": [{"end": "found"}]}]}]}
```

- `object` is the object's name in the 3D file, exactly. A part without a click of its own answers for the object it is
  parented to. `label` is shown while the pointer is on it.
- `do` is a list of steps, or a list of such lists, one for each click in turn. After the last: `then` is `repeat` (the
  default), `cycle` or `stop` (no longer clickable).
- Steps: `say` a line at the bottom, `play` a movement of the file (it stays where it ends), `show`, `hide` or `toggle` an
  object or light, `set` a story variable (`{"set": "MyMod.Seen", "to": true}`), `end` the scene with a word.
- `"code": true` when the mod's C# runs the scene ([code.md](code.md), Scenes); `clicks` may then be left out.
- The word goes into the `result` variable, a text the mod declares in `data/_Variables.json`.

A conversation plays it with a step that waits, followed by ordinary conditions on the result:

```
{"$type": "FlowRoll", "Id": "0x…1", "RollType": "StoryKit.Scene3D", "DisplayName": "study",
 "OutputPins": [{"NextNodeIds": ["0x…2"]}, {"NextNodeIds": ["$next"]}]}
{"$type": "FlowCondition", "Id": "0x…2", "Expression": "MyMod.Study == \"found\"", "OutputPins": […]}
```

The first output follows the scene; the second is taken when it can't be shown, so the conversation never hangs. A save
holds no place inside a conversation: loading one starts the conversation again, and the scene with it. The escape menu
opens over a scene as usual.

**From Blender:** File, Export, glTF 2.0, format *glTF Binary*, with Cameras and Punctual Lights ticked under Include, and
Compression off. Lit so, the scene looks in the game as in Blender's render with the *Standard* view. What carries over:
objects and parents, names, one camera, point, spot and sun lights, object movements (each action by its name), models on
bones (an armature, up to four bones for each point), and
Principled BSDF materials with a colour, roughness, metal, normal and alpha, as values or PNG or JPEG pictures. What
doesn't: area lights, the world's background (use `ambient`), shape keys, procedural textures (bake them), and a
material that glows and is lit at once (a glowing one shows its glow alone). What a file asks for that isn't read is in
the game's log; a name that isn't in the file is in the load report.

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
