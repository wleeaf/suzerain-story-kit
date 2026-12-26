# Porting a MelonLoader, SMK or BepInEx mod

MelonLoader mods, BepInEx 6 plugins and Suzerain Modding Kit mods don't need porting to run: dropped into StoryMods as
they come, they run on the kit's stand-ins for those loaders, including SMK mods made for Suzerain 3.1 (see
[Other loaders' mods](other-mods.md)). Port a mod when it needs what the stand-ins can't give (see that page), or
should become a story mod that the editor can open and change. Most ports take an hour or two: the story goes into data (made in the
editor), the logic into a few lines of code against the [Story Kit API](code.md), and Harmony patches stay as they are.
The [examples](../examples) are ports of community mods, each next to what it replaced.

Note that SMK and the mods built on it were made for Suzerain 3.1, whose dialogue system the game replaced in 4.0:
their conversation and decision code can't be carried over line for line into a story mod, but what it does can be
rebuilt.

## The mod itself

| There | Here |
| --- | --- |
| A DLL in `Mods/` (MelonLoader) or `BepInEx/plugins/` | `.cs` files in `StoryMods/<mod>/code/`, compiled by the game; no build step |
| `MelonMod` / `BaseUnityPlugin` | a class deriving from `StoryCode` |
| `OnInitializeMelon`, `OnLateInitializeMelon`, `Awake` | `Start()`: once, after the game's database is loaded, before the main menu |
| `OnUpdate`, a MonoBehaviour's `Update` | `Update()`: every frame |
| `MelonLogger`, `ManualLogSource` | `Log.Info` / `Warn` / `Error` |
| `MelonPreferences`, BepInEx `ConfigFile.Bind` | `Settings.Bool` / `Int` / `Number` / `Text` (key, default, label): `StoryMods/.settings/<mod>.json` |
| a config entry of an enum, or a key (`ConfigEntry<KeyCode>`) | `Settings.Choice("mode", Mode.Muted, label)`, `Settings.Key("skipKey", "LeftCtrl", label)`: checked by the kit |
| `OnApplicationFocus`, `OnApplicationQuit` | `Game.FocusChanged`, `Game.Focused`, `Game.Quitting` |
| a MonoBehaviour's `OnGUI` for a short message | `Ui.Notice("Done.", seconds)` |
| `[MelonInfo]`, `[BepInPlugin]` | `mod.json`: `id`, `name`, `version`, `description`, `"api": 1`, `"requiresKit": "0.4.0"` |
| Harmony: `HarmonyInstance`, `Harmony.PatchAll` | the same: `new HarmonyLib.Harmony(Mod.Id).PatchAll(typeof(MyMod).Assembly)` in `Start`; the kit fences each patch, so no `try`/`catch` in them |
| `using Il2Cpp;` and the game's types | the same names: the kit's interop uses MelonLoader's naming |
| Input System / `Input.GetKeyDown` | `Keys.Pressed("F8")`, `Keys.Held`, `Keys.Released` |
| A library DLL next to the mod | `code/<library>.dll` |

## SMK

| SMK | Story Kit |
| --- | --- |
| `GameState.CurrentTurnNum`, `CurrentStepNum` | `Story.Turn`, `Story.Step` |
| `GameState.IsCurrentStoryPack(Sordland)` | `Story.IsSordland`, `Story.IsRizia`, `Story.Pack` |
| `Variables.GetBool` / `GetInt` / `GetFloat` / `GetString` | `Vars.Bool` / `Int` / `Number` / `Text` |
| `Variables.Set` | `Vars.Set`, `Vars.Add` |
| `Variables.Register("MyMod.X")` | a variable in the editor (Variables), so the game declares it and saves keep it; or `Saved` for data only code reads |
| `CustomDecisionFragment` + `GameState.AddCustomStoryFragment` | a decision made in the editor, offered from code with `Story.Enable("Name")` (or placed in a turn in the editor) |
| `DecisionManager.AddOption` | the decision's options in data; to add an option to one of the game's decisions, a game decision edit in the editor |
| the decision finished hook, `DecisionOptionInfo` | `Story.DecisionFinished += d => ... d.Is("Name") && d.Chose(0)` |
| `OnEvaluateStep` | `Story.StepEvaluating` (every check) or `Story.StepStarted` (once per step) |
| `AddCustomReport`, `AddCustomJournalEntry` | a report or journal entry made in the editor, enabled from code with `Story.Enable` or by its rule |
| `PatchConversation`, `RegisterConversation` | game conversation edits and new conversations in the editor |
| saved mod data (`moddingkit/<save>.json`) | `Saved.Get` / `Set`: kept in the game's own saves |

### SMK conversation hooks

SMK hooks a game conversation at a node by its articy id. 4.0 keeps the 3.1 articy ids as its node ids, so every
place an SMK mod names is still there, and the editor's game conversation edits reach it by the same id:

| SMK hook | Story Kit game conversation edit |
| --- | --- |
| `HookMode.Override` (drop the node's other links, go to the hooked lines) | "add lines before" the node's jump, or "add lines after" a line, ending in a jump back to the game's own lines (or its failure branch) |
| `HookMode.ConditionGated`, priority High (the hooked lines win while their condition holds) | the same edit with a rule: an option's rule for one answer, or the item's "these edits apply only while" for every edit of it |

[reason-about-reforms](../examples/reason-about-reforms) and [investigate-everyone](../examples/investigate-everyone)
are SMK mods ported this way, with no code. A mod without code has no settings: an SMK mod's switches become items the
player keeps or deletes in the editor, or a few lines of code reading `Settings`.

## Portrait packs and other asset mods

Mods that replace pictures by overwriting the game's asset bundles stop working when the game updates its bundles
(4.0's have new names). Convert them into a story mod that replaces the same pictures by name, so they survive updates
and uninstall by deleting a folder:

```
python3 tools/convert-asset-mod.py <the pack's zip or folder> --out "<game>/StoryMods/<id>" --game "<game>" --name "<name>"
```

The pack's sprites become `images/game/<name>.png` (see Images in the [mod format](mod-format.md)), and so do its
textures that are no sprite's picture (a map, a newspaper's logo), by the texture's name; `--game` leaves out
every picture that is the same as the game's own, and every texture the game has under no such name, so the mod holds
only what the pack changed. Pictures the game
draws from its scenes rather than loading by name (some interface art) can't be replaced this way; the converter
can't tell, so check the converted pack in the game.

**Whose work it is.** A converted pack is still its author's pictures or translation: convert it for your own game,
and share the converted mod only if its author allows it (many packs' pages say they may not be re-uploaded; ask
them, or point players to the original and to these tools).

## When the API has no word for it

Use the game's code directly (see "Past the API" in [code.md](code.md)), as [more-decree-slots](../examples/more-decree-slots)
does. The kit fences Harmony patches as it compiles them (an exception in one counts as the mod's error and lets the
game's code run), so they need no `try`/`catch`. A game update can break such code; the API's calls are kept working by the kit. If a story mod would
often need it, open an issue: it belongs in the API.

## Translations

Community translations usually overwrite the game's files: a translated database bundle, a patched
`global-metadata.dat` (the texts in the game's code), translated scenes, and sometimes XUnity.AutoTranslator text files
under BepInEx. A game update undoes them, and a translation made for an older game shows its old texts for lines the
game has since rewritten. As a Story Kit translation mod ([Translations](mod-format.md#translations)) it is matched text
by text on the English it was made for, so a game update leaves the rest in place and shows a changed text in English.

```
~/.cache/modkit/war-index-venv/bin/python tools/convert-translation.py <pack .zip/.rar/folder> --language Arabic \
    --game <Suzerain folder> --out <Suzerain folder>/StoryMods/arabic-translation --report report.json
```

It reads what the pack changed and pairs each text with the English of your own game, never copying the English into
the mod (it names texts by their English's fingerprint):

| In the pack | Becomes |
| --- | --- |
| The 4.0 database bundle | `texts`: every record and line, by Id and place. Only for a pack made for your game's database version (the tool refuses another, whose English may have changed) |
| A 3.1 database bundle (the Dialogue System's, 3.1 and earlier) | `texts`, given a 3.1 English to compare with (`--english31`, `--english31-records`): a text is kept only when that English is still the 4.0 game's; the rest is counted as stale |
| `global-metadata.dat` | `interface`: the code's texts the pack changed (same game build only); format strings (`{0} Assigned`) become patterns |
| Scene and prefab bundles | `interface`: TextMeshPro texts and StaticUIText keys the pack changed (same game build only). `data.unity3d`'s objects have no type information, so a change there is counted in the report but not read |
| XUnity.AutoTranslator `Text/*.txt` | `interface`: its `English=translation` lines, and its `r:`/`sr:` regexes as patterns |
| Translated pictures | not texts: `tools/convert-asset-mod.py`. Pictures the game loads by name (the newspapers' logos) are replaced; so are the maps with their painted names (Story Kit 0.8.0). For one language only, put them in `lang/<Language>/` |
| A font baked into the game's font asset | not converted (the pack has no font file): put the font's `.ttf` in the mod's `fonts/` |

A right-to-left pack is noticed from its letters: texts already in Arabic presentation forms are written
`"shaping": "prepared"` (a text the pack wrote in visual order, for a component it left left-to-right, is turned to
reading order), plain Arabic letters `"shaping": "kit"`. The report counts every text kept and every text left out,
and why. What two real packs gave:

- **Shyizer Arabic 1.3** (4.0, database version 91): 174,959 texts, 148,755 of the game's 150,466 lines and 174,959
  of its 181,216 record and line texts; 616 interface texts and 58 patterns from the code and the scenes. Its
  pictures through `convert-asset-mod.py`: 23 sprites and 30 textures; the newspapers' Arabic logos show in the game,
  its Arabic maps don't (the map is drawn from the scene's own textures).
- **The Italian translation for 3.1.0 build 137** (BepInEx + XUnity): the pack has no English, so its lines were
  compared through a later 3.1 English. 121,475 lines kept, 1,161 left out as stale (the English changed after 3.1),
  845 left in English by the pack; 19,227 record texts kept, 343 stale, 1,165 in fields 4.0 moved, 206 with no 3.1
  English. It covers 129,644 of the game's 181,216 texts: the rest is new in 4.0. 6,599 interface texts and 20
  patterns from its XUnity file; its translated 3.1 scenes are of another game build and are left out.

The packs are their translators' work: a converted mod is for your own game. Ask the translator before sharing it.

## What can't be ported

- **Anything that must run before the game's database loads**, such as skipping the splash screen: mod code starts
  after the database is loaded, when the splash is already over. (The same mod run unchanged from StoryMods starts
  earlier, with the first scene: see [Other loaders' mods](other-mods.md).)
- **Mods that replace the loader**, such as other mod loaders, BepInEx patchers or MelonLoader plugins that hook the
  game before it starts. MelonLoader plugins that only use the usual callbacks run unchanged from StoryMods.
