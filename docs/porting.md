# Porting a MelonLoader, SMK or BepInEx mod

The Story Kit runs on its own loader (KitLoader), so mods made for MelonLoader, the Suzerain Modding Kit (SMK) or
BepInEx don't run on it as they are. Most of them port in an hour or two: the story goes into data (made in the
editor), the logic into a few lines of code against the [Story Kit API](code.md), and Harmony patches stay as they are.
The [examples](../examples) are ports of community mods, each next to what it replaced.

Note that SMK and the mods built on it were made for Suzerain 3.1, whose dialogue system the game replaced in 4.0:
their conversation and decision code can't be carried over line for line, but what it does can be rebuilt.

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

The pack's sprites become `images/game/<name>.png` (see Images in the [mod format](mod-format.md)); `--game` leaves out
every picture that is the same as the game's own, so the mod holds only what the pack changed. Pictures the game
draws from its scenes rather than loading by name (some interface art) can't be replaced this way; the converter
can't tell, so check the converted pack in the game.

## When the API has no word for it

Use the game's code directly (see "Past the API" in [code.md](code.md)), as [more-decree-slots](../examples/more-decree-slots)
does. The kit fences Harmony patches as it compiles them (an exception in one counts as the mod's error and lets the
game's code run), so they need no `try`/`catch`. A game update can break such code; the API's calls are kept working by the kit. If a story mod would
often need it, open an issue: it belongs in the API.

## What can't be ported

- **Anything that must run before the game's database loads**, such as skipping the splash screen: mod code starts
  after the database is loaded, when the splash is already over.
- **Mods that replace the loader**, such as other mod loaders or MelonLoader plugins.
