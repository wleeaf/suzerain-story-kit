# Changelog

The Suzerain Story Kit: the kit players install (KitLoader and ModKit Runtime) and the editor at
[storykit.wleeaf.dev](https://storykit.wleeaf.dev). 0.2.0 was never released, so 0.3.0 lists everything since 0.1.0.

## 0.8.0 (not released yet)

### For players

- **Switch mods on and off in the game.** The main menu has a **Mods** page with a check box for every mod: story mods,
  translations, and MelonLoader, BepInEx and Suzerain Modding Kit mods. The changes take effect when you go back: the menu
  loads again, which takes a few seconds, and there is no restart. Your choices are kept for the next time you play.
- **Mods' settings in the game.** What a mod lets you set is on the same page, and in the pause menu under **Mod Options**:
  switches, choices, sliders and keys, mod by mod. A change counts at once, no restart and no file to edit.

### For writers

- **`SwitchedOff()` and `SwitchedOn()`** in `StoryCode` tell your code that the player switched the mod off or on again in
  the main menu. The kit stops and restarts everything it runs for you, Harmony patches and components included.
- **Settings reach the player**: every setting your code asks for with a label is on that page (`Settings`), and
  `Settings.Changed` tells you when one was changed. Numbers can have limits and are sliders then.
- **Sounds and voices in 3D scenes**: `scene.Sound(…)`, and `scene.Say(line, speaker, voice)` speaks a line. They follow
  the player's volume. A scene's time also stands still while the pause menu is open.
- **3D scenes in conversations.** Build a scene in Blender, export it as one `.glb`, and a conversation plays it: what
  clicking its objects does is a short list in `kit/Scene3D.json`, no code needed, and the conversation goes on with how
  it ended ([mod-format.md](docs/mod-format.md), Scene3D).
- **Scenes run by code**, for mods that need more: `Scenes` in the API ([code.md](docs/code.md)).
- **Bones, arms and hands** in scenes: a model bends with its armature, an arm reaches for a place with its elbow bending,
  and a hand picks things up and puts them down. Whoever it belongs to can move and turn, and the arm goes along.
- **Board games on a 3D table**: give the kit a game's rules and it does the pieces, the mouse, the hands that move
  them, taking back and a computer opponent. Pieces can start untidy and be
  straightened by hand. Chess and draughts are ready to copy (`parts/`).
- **One hand, two things**: a hand can take a thing with its other fingers and put what it holds in its place
  (`hand.Exchange`). A board game's captures use it by themselves when the hand can.
- **Hands are alive**: a resting hand's fingers stir and the hand breathes and shifts a little (`hand.Stirs`). Arms never
  lock straight: the farther a hand reaches, the more the body leans along, and the elbow stays clear of the table.
- **Finer shadows** in 3D scenes than the game's own; a light with the custom property `shadows` = 0 casts none.
- **Hands can be heard**: `hand.Did` tells your code when a hand takes, puts down or touches something, so that it can sound.
- **Sounds come right when things happen**: the kit starts them earlier by what the game takes to make them heard, and
  `scene.Sound("door", after: 1)` is heard in exactly a second. `scene.SoundDelay` makes up for wireless headphones.
- **Movements of your own for a hand** (`Reach` with a function): any way through the air, turned and tipped as you like, and
  the next movement goes on from its speed. A handshake made with it is ready to copy (`parts/hands`).
- **Turkish capitals**: headings the game shows in capitals write a Turkish or Azerbaijani translation's `i` as `İ`
  ("EKONOMİ", not "EKONOMI"). Names that are the same in English stay as they are.
- **Translations reach the words scripts put into sentences** (the name of the royal jet, whom you fight in a civil war):
  `"values"` in a language file ([mod-format.md](docs/mod-format.md)).
- **Letters the game's fonts lack, in the same typeface**: a font file named as one of the game's fonts
  (`fonts/Lora-Bold SDF.ttf`) fills in for that font only.
- **Names in capital headings** keep a plain I in Turkish and the like: `"names"` in a language file.
- **Pictures of a language**: a translation can bring the game's pictures with their words translated, the maps too
  (`lang/<Language>/<picture name>.png` or `.dds`). They show only while that language does.
- **The credits in your language**: a translation's interface texts now reach the credits roll.
- **Mods' lines in the credits show** (`Credits`): the game never asked the kit for them, so they were missing from the roll.
- **Map pictures can be replaced**: `images/game/` works for the pictures on the game's maps, and takes `.dds` files.
  A `.dds` file with its mipmaps keeps them.
- **Room between the lines of headings** for languages with accents on capitals: `"lineHeights"` in a language file.
- **Quieter music while a scene is open**: `scene.Music(0.25)`, as a part of how loud the player has it. It comes back when
  the scene ends.
- **A check for things that go through each other** (`tests/SceneTest`): plays a mod's scene without the game and lists
  where arms, hands and what they carry go into a table, a cup or each other, and how far each wrist bends.

## 0.7.0 (2026-12-22)

### For players

- **Mods can move the game's own lines.** A mod that does needs this Story Kit; older ones say so and leave it out.
- **Conversations start where they should.** When a mod's edit cut a link in a part of a conversation with loose lines,
  the kit marked every loose line as a start. It now marks the one the game itself starts at.

### For writers

- **Drag the game's own lines and answers** to a new place in their conversation, in a game conversation edit, or select
  one and use **Move it…**. An answer takes what follows it along; what you added at a line goes with the line. **Back to
  where the game has it** takes the move out. A place that can't work says why while you hold the line over it.
- **What can't move:** the game's tests, hubs and jumps; an answer away from other answers or into another part of
  the conversation; the only answer of a menu; and, while the edits wait on a rule, answers and lines into another part.
- **Drag and drop in your own conversations.** A line, a choice, a test, a change or a single option is dragged to its
  new place: within the script, into or out of an answer or a test (also into an "Otherwise" with nothing in it), into a
  shared section, or from one edit of a game conversation into another. A line shows where it goes; Escape leaves it. On a
  touch screen, drag by the dots beside the row.
- **A new step goes right under the selected row.** The + buttons stand where they add: under the selected row, at the
  top of what follows an answer or a test, under a whole choice, and at the end of the script. Ctrl+V and Ctrl+Enter
  follow the same rule.
- For mods written by hand: the `move` op in `_ConversationEdits.json` ([mod-format.md](docs/mod-format.md)).

## 0.6.3 (2026-12-22)

A bug-fix release: a full read through the kit, its C# support and the editor.

### For players

- **A mod's C# code can no longer close the game** by failing after it waited for something; the error is logged and
  the mod's part stops.
- **Another campaign's data stays out.** What a mod keeps in a save is never read into, or written over, a different
  game after a load or a new game in the same session.
- **Load Last Checkpoint counts as a load** for mods with C# code: what a mod keeps goes back with the game, and it is
  told (`Story.GameLoaded`).
- **War saves.** A war in The Neutral Lens is kept in saves; what a mod does once when a city falls happens once, also
  after loading; mod units come back after one of the game's own wars.
- What a mod does as the first turn begins happens in every new game: also when it is continued from a save made in the
  prologue, and when the first scene is over quickly.
- SMK mods: a letter outside English no longer freezes the loader, line breaks show in texts, and two mods that use the
  same scene are reported.
- BepInEx mods: Windows paths in settings files are kept as written, and a plugin whose required plugin doesn't run
  isn't started.
- Arabic and Persian numbers read the right way round in translated texts.
- Fewer stalls and crashes while the war index and keepsakes load.
- KitLoader tries again when another program (often an antivirus) holds the folder it is replacing.

### For mod makers

- **Decision options can be reworded.** A "game text edit" lists a decision's options beside its text, always or
  while a rule holds.
- **Conversation edits:** a jump follows edits made after it, a line that continues elsewhere can wait on a rule, and
  "Take it out" together with "Add lines after" on one line plays the added lines.
- **"Try it" and the script follow the game's own rules** for menus after answers, boxes with several starts, exits and
  loops, and changes and rules go out so the game reads them as the preview does.
- **Renaming** something follows into new turns, war maps and translations, and leaves alone the words players read.
- Pictures and sounds whose names differ only in capitals get names of their own (Windows keeps one file).
- Files added to a mod's folder by hand are noted when it is opened, so a download doesn't lose them silently.
- Lessons for the six content types that had none.
- A text with versions no longer reruns a counter, a routine or a decree's changes when it is shown.
- C#: what follows an `await` runs on the game's main thread; `Vars.Text` gives text as written (`007`, `1.50`); story
  mods with different versions of a library get the highest; failed Harmony patches are taken back.
- Comments and trailing commas inside an item of a mod's JSON no longer drop the whole file.

## 0.6.2 (2026-12-21)

### For players

- **Map wars in every story.** A mod's war on the war map now plays in Sordland and in The Neutral Lens, not only in
  Rizia. Those stories' scenes have no war table of their own, so when a mod's war is in one, the kit lays out Rizia's
  as the scene starts: the Pales war map, its units and its controls. It plays as in Rizia (deployment, war turns,
  Load Last Checkpoint mid-war, the report at the end); the army to deploy is Rizia's. Rizia, and stories with no mod
  war, are left as they were.
- The war index (war-index.json) kept the game's operations after a war outside Rizia; before, writing it there would
  have left them out for good.

### For mod makers

- The editor's "New war on a map" works in every story; the editor says that a war outside Rizia needs Story Kit 0.6.2.
  Its phases are placed on the Pales country token, and its declaration at Lachaven in Sordland (Pales in The Neutral
  Lens). Rebalancing the game's own operations stays Rizia's.
- The game's war facts (cities taken and the rest) are offered in rules in any story whose mod has a war.
- When the game's own war phase setup fails, the log says what failed and where.
- Game conversations in the editor read in the game's order: a menu's choices together, in the order the game shows
  them, each with its reply, and the conversation going on where they meet again. Lines played in "Try it" can be
  clicked to find them in the list.
- Step-by-step wizards open as a page of their own, not a window over the editor.

## 0.6.1 (2026-12-21)

### For players

- **War maps keep their city models after Load Last Checkpoint.** A mod's own cities on a war map showed only their
  shadows once the game had loaded its scene again in the same session (the escape menu's Load Last Checkpoint, or a
  save loaded after a war): the game had unloaded the models they share with its own cities. They are taken again
  whenever that happens.
- **A mod's own unit types get their base's terrain bonuses.** The game finds its mountain and fort bonuses by the
  exact unit type, so a mod's copy of the infantry (or of any other unit) fought on a mountain or behind a fort as if
  on open ground. Each copy now gets its base's bonuses (checked in a playtest: an infantry copy has +1/+1 on a
  mountain and +0/+5 behind a level-2 fort, as the game's infantry does). The game's city types have no terrain
  bonus, so mod cities are unchanged.

### For mod makers

- Playtest actions `"checkpoint": "make" | "load"` (a checkpoint as a map place's button makes one; the escape menu's
  Load Last Checkpoint) and `"assault": "1,4"` (every war turn spent by a simple greedy driver on taking those cities:
  it gathers units next to a city, attacks it only when the attack and the supports it can afford beat the city's
  defence and its supporters, piles supports into that battle, fights the ships guarding the coast first, and uses an
  air strike or air support when anti-air doesn't stop it. It doesn't drop paratroopers or use supply lines, so it
  takes cities far more slowly than a player; use it to drive a war, not to measure how fast one can be won).
- War probes give each token's model, the battles under way (sides, supporters, totals and this turn's result), the
  war configuration's combat settings, and `cityCover`: for each enemy city its organization, defence (with supply),
  the support its neighbours can give, the ships guarding it, anti-air and coastal artillery, whether the player can
  bomb it and how many tiles next to it take a paratrooper drop, by the game's own checks.
- War playtests are repeatable: the dice are seeded from the run's `"seed"` and the phase when the deployment begins,
  so the same actions give the same war, turn by turn, and a scripted war can be written one turn at a time.
- War orders `"bomb>9"` (an air strike on the enemy unit on tile 9) and `"air>22"` (air support for the player's
  unit on tile 22), checked by the game as its buttons are (bombs left, cooldown, anti-air). The `"assault"` driver
  read the air strike's and air support's cooldown length instead of the turns left, so it never used either; it
  does now, and probes say when each is ready (`playerAir`).
- Playtest action `"place": ["LandUnit_Special_HouseAzaro>80", ...]` at `"deploy P"`: those units are deployed on
  those tiles first, the rest as before.
- **Collecting a translation's interface texts.** With a kit language installed and an empty
  `StoryMods/.interface-texts`, the kit writes every interface text (menus, buttons, labels) that has no translation
  yet to `StoryMods/interface-texts.txt`, once each, so a translator can gather them by playing
  ([mod-format.md](docs/mod-format.md#languages-the-game-doesnt-have-story-kit-050)).
- War probes also give each token's current attack and defence (supply included), `playerActions` (what each of the
  player's units can do now, to which tile: the moves an `"order"` can give), and `terrain` (the mountain and fort
  bonuses the game finds for each mod unit type and for its base).

## 0.6.0 (2026-12-20)

### For players

- **Mods made for MelonLoader, BepInEx 6 and the Suzerain Modding Kit run as they are.** Put a mod's files into
  `StoryMods` next to your story mods and start the game: no MelonLoader or BepInEx to install, and no rewritten
  version needed. The kit stands in for those loaders and for the Suzerain Modding Kit (SMK), and rewrites each mod's
  references to this game's code (the mod's own files are never changed). Tested in the game with the original
  downloads of Suzerain Unbound 1.9, More Decree Slots, Suzerain Skip Splash, Early MFI Loan, Better Call Beatrice,
  Investigate Everyone and Reason About Reforms, next to The Zille War. See [Other mods](docs/other-mods.md).
- **Mods made for Suzerain 3.1 with SMK** play on 4.0: their decisions, conversation edits and variables are turned
  into story data when the game loads, and what they keep is saved in your save.
- **Every such mod is fenced**: an error is logged under the mod's name and the game goes on; a patch that fails is
  taken back whole, so it can't break the kit or other mods. The main menu counts them ("4 other mods"), and
  `StoryMods/load-report.json` says which run and why one doesn't.

### For mod makers

- MelonLoader mods' `MelonPreferences` are in `StoryMods/UserData/MelonPreferences.cfg`; BepInEx plugins use the `.cfg`
  that came with them, in BepInEx's format.
- Stand-ins for other APIs can be added: see "For stand-in authors" in [other-mods.md](docs/other-mods.md).

## 0.5.0 (2026-12-20)

### For players

- **Translations into any language.** A translation mod can now translate the game into a language it doesn't have
  (Italian, Arabic, ...): its story, its records and its menus. Install it and the game shows it, whatever the
  language in Options; with several installed, pick one in `StoryMods/.kit-settings.json` (`{"language": "Italian"}`,
  or `"English"`). A text the game has rewritten since the translation was made shows in English rather than as a
  translation of the old words, and a game update leaves the translation in place.
- **Right-to-left languages.** Arabic (and Persian, Urdu, Hebrew) texts are laid out from the right, with joined
  letters, from the game's own Noto fallback fonts or a font the mod brings.

### For mod makers

- **`lang/<Language>.json` takes any language**, with `"interface"` texts (matched on their English, or its
  fingerprint, or a pattern), `"direction": "rtl"` and `"shaping": "kit" | "prepared"`; a mod's `fonts/` become
  fallback fonts. See [Translations](docs/mod-format.md#translations).
- **`tools/convert-translation.py`** turns a translation that overwrote the game's files (a 4.0 or 3.1 database,
  the code's texts, scenes, XUnity.AutoTranslator files) into such a mod, pairing every text with the player's own
  English and counting what is stale. See [porting.md](docs/porting.md#translations).
- **`tools/convert-asset-mod.py` takes textures too**: a pack's changed textures that are no sprite's picture (a
  translated map, a newspaper's logo) become `images/game/<texture name>.png` alongside its sprites.

## 0.4.0 (2026-12-20)

### For players

- **Mods can carry code.** A story mod can now bring C# in its `code/` folder. The kit compiles it on the first start
  after a change (a few seconds, while the game loads) and keeps the result, so later starts are as quick as before.
  Code that doesn't compile is shown in the load report with its file and line; code that fails while running is
  switched off after a few errors, and the rest of the game and the other mods go on.
- **Settings for mods.** A mod with settings writes them to `StoryMods/.settings/<mod>.json`, with a line saying what
  each one does.
- **Portrait packs as story mods.** A mod can replace the game's own pictures by name (`images/game/p_albin.png`
  replaces Albin Clavin's portrait), so portrait packs no longer overwrite the game's files: they survive game updates
  and are removed by deleting their folder. `tools/convert-asset-mod.py` turns an asset-bundle portrait pack into one.
- **Compatibility.** Mods made for 0.3.0 and 0.1.0 load as before. KitLoader is unchanged (0.1.0). The kit now ships
  Microsoft's C# compiler (Roslyn 4.4, MIT licence) in `KitLoader/Mods/libs`; it still ships no executable files.

### For mod makers

- **The Story Kit API 1** (`StoryKit.Api.dll`, documented in [docs/code.md](docs/code.md)): the story's state and
  events (new game, load, turn, step, finished fragments, decisions, bills, every line shown), the game's variables,
  its script (run, check, evaluate, and new script functions written in C#), saved data kept in the game's own saves,
  settings (switches, numbers, texts, choices and keys, checked by the kit), the keyboard, the game window's focus and
  quitting, and short notices on screen (`Ui.Notice`).
- **Past the API:** the game's own code and HarmonyLib are referenced too, for what the API doesn't cover. The kit
  fences a mod's Harmony patches as it compiles them: a patch that throws is reported once and counts toward the
  mod's error limit, and the game's own code still runs, with no try/catch in the mod.
- **[Examples](examples):** community mods ported to the kit (Early Loan, Better Call Beatrice, More Decree Slots,
  Speech, Suzerain Unbound, and the SMK mods Reason About Reforms and Investigate Everyone, ported with no code as
  game conversation edits), and Variable Desk, a window over the game for browsing and changing the story's variables.
- **[A template](templates/code-mod)** with a project file, for completion and error checks in VS Code, Visual Studio
  or Rider, and a **[porting guide](docs/porting.md)** from MelonLoader, SMK and BepInEx.
- **The editor's Code page** keeps a mod's `.cs` files with the project and writes them into the download, and the
  editor opens a mod that has only a `mod.json` and code. The editor's text face is now Libre Franklin, and redo after
  typing works in every text box.

## 0.3.0 (2026-12-18)

### For players

- **Mods can do much more in the game.** A story mod can now:
  - play its own music and sounds;
  - add chapters after a game turn, with their own chapter cards;
  - bring new characters, keepsakes in the Collections, and stats in the top bar;
  - change the game's own conversations, decrees, decisions, bills, wars and starting numbers.
- **Translations.** A mod's texts show in your game language when the mod brings a translation. A game text that a mod
  changed never falls back to the game's old translation.
- **The Neutral Lens.** Mods can be made for The Neutral Lens as well as Kingdom of Rizia, including its narration and
  its assignment panels.
- **"This mod needs a newer kit".** A mod can say which Story Kit it needs (`requiresKit` in its `mod.json`). An older
  kit (0.3.0 on) leaves that mod out, and the main menu says which version it needs, instead of running the mod
  without the parts it relies on. Kit 0.1.0 doesn't read the field.
- **Fixes:**
  - Top-bar lines added by mods made with 0.1.0's editor now count every turn.
  - Top-bar stats that a mod shows or hides are kept in saves.
  - Mod unit types are tried again in each new game.
  - A mod keepsake shows as a card with its picture in the Collections.
  - The war map's turn counter follows the operation's turn limit.
- **Compatibility.** Mods made for 0.1.0, such as The Zille War 2.0.1, load as before. KitLoader is unchanged (0.1.0),
  and the kit still ships no executable files.

### For modders (the editor)

- **The Workbench.** The editor has a new look and layout:
  - a top bar with the mod menu, search over everything (Ctrl K), undo and redo, Download and Test in game;
  - a Contents page that lists every item in one table;
  - a short sidebar with Recent and Make something;
  - a status bar with the game, saving, problems and the Story Kit the mod needs;
  - light and dark themes.
- **Conversations as a line table.** A conversation, or an edit of one of the game's, is a numbered table of lines with
  an inspector for the selected line, choice or option, and Try it beside it. Every node of a game conversation can be
  edited:
  - its words;
  - its code, and the stage directions of a line;
  - where it leads, including a change that holds only while a rule is true;
  - prologues.
- **Building blocks for everything in the game.** The low-level blocks that everything else is made from:
  - a Game record item that changes, adds to, takes from, removes, or makes a new record from any record of any of
    the game's database files, in every story;
  - every game function as an action row or a game test;
  - every node of every conversation, narration and prologue.
  Characters, relationships, sides, stats, panels and keepsakes are picked from their lists.
- **Forms for the game's own content.** Friendly forms sit over those blocks:
  - decisions, bills, choice panels and journal entries;
  - routines, characters, map places and cabinet posts;
  - decree counsel, story panels, help panels, summary segments and resource lines;
  - a game turn's or step's start, starting values of the game's memory items, and rebalancing the game's own war
    operations.
- **New things to make:**
  - new characters, and new turns with chapter cards;
  - top-bar stats, graphs, reminder and assignment panels, keepsakes, codex topics and tooltips.
- **Wizards** walk through common jobs step by step:
  - a new conversation, or a character who talks to the player;
  - rewriting something in the game;
  - changing a decree, decision or bill;
  - changing the economy or the starting numbers;
  - changing a game conversation, or adding an option to a game menu;
  - publishing a news article;
  - a decision whose choices change the numbers;
  - a new turn with its chapter card;
  - remembering a choice and reacting to it later.
- **Music and sounds.** A page to upload Ogg Vorbis or WAV tracks and listen to them. Every music and sound picker
  lists the mod's tracks next to the game's.
- **Translations.** A page to translate a mod's texts, written into the mod's `lang/` files.
- **Safer editing:**
  - undo and redo across the whole project;
  - renaming something rewrites every reference to it;
  - the last edits and uploads survive a page reload.
- **The Story Kit a mod needs** is worked out from the features it uses and written into `mod.json`.

## 0.1.0 (2026-12-15)

The first release: KitLoader 0.1.0 and ModKit Runtime 0.1.0 for Suzerain 4.0, the editor at storykit.wleeaf.dev, and
The Zille War 2.0.0 as the first story mod.
