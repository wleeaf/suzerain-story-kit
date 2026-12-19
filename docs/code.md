# Code in a story mod

A story mod can carry C#. Put `.cs` files in the mod's `code/` folder; the Story Kit compiles them when the game
starts and runs them. There is no project to set up, no build step and no separate mods folder: the code lives next to
the mod's data and travels in the same zip.

```
StoryMods/early-loan/
  mod.json
  data/...            what the editor makes: the decision, its options, the variables
  code/Loan.cs        when it shows, what it does
```

Use the editor for the story (conversations, decisions, events, variables) and code for what the story's own rules
can't say: logic across turns, numbers worked out, saved lists, keyboard shortcuts, reading lines as they appear.

The [examples](../examples) are community mods ported to the kit, each showing one way of working.

## The smallest mod with code

`code/Hello.cs`:

```csharp
public class Hello : StoryCode
{
    public override void Start()
    {
        Story.TurnStarted += turn => Log.Info($"Turn {turn} of {Story.Pack}");
    }
}
```

Start the game; the line appears in `KitLoader.log` in the game folder. `System`, `System.Collections.Generic`,
`System.Linq`, `System.Text` and `StoryKit` are always in scope.

## Writing it in a code editor

The Story Kit editor has a Code page: it keeps a mod's `.cs` files with the rest of the project and writes them to
`code/` in the download. It doesn't carry DLLs (keep those in the game folder), and when a mod is opened again from its
folder or zip, the files there win over the project's copy, so code changed in another editor isn't lost.

Any text editor works too: save the file and start the game. For completion as you type and error checks without starting
the game, copy [templates/code-mod](../templates/code-mod) to `StoryMods/<your mod>/` in the game folder and open
that folder in VS Code (with the C# Dev Kit), Visual Studio or Rider. Its `MyMod.csproj` points at the Story Kit API and
the game's code in the game folder; `dotnet build` there checks the code the way the game will compile it. The game
ignores the project file and the `bin/` and `obj/` folders the build makes.

## How it runs

- **Compiled once.** The first start after a change compiles the mod (a few seconds, while the game loads) into
  `StoryMods/.code/<mod>.<hash>.dll`; later starts load that file. A change to a `.cs` file, to the Story Kit or to the
  game compiles it again.
- **Errors are shown.** Code that doesn't compile is listed with its file and line in the load report (main menu) and
  in `KitLoader.log`, like `code/Loan.cs(12,9): CS0103: The name 'debt' does not exist in the current context`. The
  mod's data still loads.
- **Fenced.** Every call into a mod's code is caught. An exception is logged with the mod's name and where it happened;
  after 5, or one in `Start`, the mod's code is switched off for the session. The game and other mods go on.
- **Classes.** Every non-abstract class that derives from `StoryCode` (with a constructor without parameters) is made
  once, in file order, and gets `Start()` when the game has loaded its database, then `Update()` every frame.

## The API

The whole API is in `StoryKit.Api.dll` (in `KitLoader/Mods/libs`, with its documentation as `StoryKit.Api.xml`). It
names things the way the editor and the game's scripts do and holds no game types, so a game update changes the Story
Kit, not your mod. This is API 1: every Story Kit 1.x runs a mod written for it.

### StoryCode

| Member | |
|---|---|
| `Start()` | Once, when the game's database (with every mod's data) is loaded. Subscribe to events here. |
| `Update()` | Every frame from the main menu on. Keep it light. |
| `Mod` | `Id`, `Name`, `Version`, `Folder`, `File("data/notes.txt")` |
| `Log` (a `ModLog`) | `Info`, `Warn`, `Error`: lines in `KitLoader.log`, marked with the mod's id |

### Story: where the player is, and what happens

| Member | |
|---|---|
| `InGame`, `Turn`, `Step`, `Pack`, `IsSordland`, `IsRizia` | Where the story is; `InGame` is false in the main menu. |
| `Enable("Fragment")` | Makes a conversation, decision, bill, narration, report or war fragment available now, as the game's `Enable...` instructions do. Make the fragment in the editor; code decides when. |
| `IsDone("Fragment")`, `IsWaiting("Fragment")` | Whether the player finished it in this game; whether it is available and not done. |
| `NewGame`, `GameLoaded` | A campaign started (variables have their starting values) or a save was loaded. |
| `TurnStarted(turn)`, `TurnEnded(turn)` | A turn began (also turn 1 of a new game; not the turn a save was loaded into) or ended. |
| `StepStarted` | Once per step, before its fragments are offered: the place to `Enable` a fragment or set the variables that gate one. |
| `StepEvaluating` | Before every check of the step (the game checks again after each finished fragment). |
| `FragmentFinished(name)` | The player finished a conversation, decision, bill, ... |
| `DecisionShown(d)`, `DecisionFinished(d)` | `d.Name`, `d.Title`, `d.Options` (`Index`, `Text`, `Condition`, `Instruction`), `d.Chosen`; `d.Is("Name")`, `d.Chose(0)`, `d.Chose("Text")`. Finished comes before the option's own instruction runs. |
| `BillFinished(b)` | `b.Name`, `b.Title`, `b.Signed`. |
| `LineShown(line)` | `line.Speaker` (name in the data), `line.SpeakerName` (as shown), `line.Text` (variables filled in), `line.IsPlayer`, `line.Id`, `line.Kind` (`conversation`, `narration`, `prologue`). |

### Vars: the story's variables

`Vars.Bool`, `Vars.Int`, `Vars.Number`, `Vars.Text` read a variable (with a fallback when there is none);
`Vars.Set(name, value)` writes a bool, number or text; `Vars.Add(name, amount)` adds to a number; `Vars.Has(name)`;
`Vars.Names("BaseGame.")` lists the declared variables that start with a prefix.
They are the game's own variables (`BaseGame.GovernmentBudget`, `RiziaDLC.Resources_Budget`) and the ones the mod
declares in the editor, and they are saved with the game. Only in a game: in the main menu there are none.

### Script: the game's own script language

| Member | |
|---|---|
| `Script.Run("...")` | Runs an instruction, as the editor's instructions run. |
| `Script.Check("...")` | Whether a condition holds now. |
| `Script.Eval("...")` | An expression's value (bool, double, string or null). |
| `Script.Function("MyMod.Name", (double x) => ...)` | A function the editor's conditions and instructions can call: `MyMod.Name(3) > 4`. Up to three typed arguments; `Script.Action` for one without a result. Name it after your mod so two mods never clash. |

### Saved: the mod's own data in the player's save

`Saved.Get("key", fallback)`, `Saved.Set("key", value)`, `Saved.Has`, `Saved.Remove`. Any value System.Text.Json can
write: numbers, texts, lists, dictionaries, classes with public properties or fields. It is kept in the game's save, so
it follows the save: a new game starts empty, loading an older save gives the older data. For a single flag the
editor's rules should see too, declare a variable in the editor and use `Vars`.

### Settings: the player's choices

`Settings.Bool("key", default, "label")`, `Int`, `Number`, `Text`, and `Settings.Set`. Settings are per player, not per
game: `StoryMods/.settings/<mod>.json` lists every setting the mod asked for with its label, and a mod update never
overwrites it.

### Keys

`Keys.Pressed("F8")`, `Keys.Held("LeftCtrl")`, `Keys.Released(...)`, `Keys.Exists(name)`; read them in `Update()`. Key
names are Unity's Input System names (`A`, `F8`, `Space`, `LeftCtrl`, `Digit1`, `Escape`); `Ctrl`, `Shift`, `Alt`,
`Esc` and `1`...`9` work too.

## Past the API

A mod may use the game's own code (the interop assemblies KitLoader makes from the player's game, namespace `Il2Cpp`)
and HarmonyLib to patch it: everything in `KitLoader/Interop` is referenced when a mod compiles. That is the escape
hatch for what the API doesn't cover (the camera, panels the API has no word for): it works, but a game update can
break it, and the fence can't catch an exception thrown inside a Harmony patch. If you need it for something a story
mod would want, tell us: it belongs in the API.

```csharp
public class Decrees : StoryCode
{
    public override void Start() => new HarmonyLib.Harmony(Mod.Id).PatchAll(typeof(Decrees).Assembly);
}
```

## Libraries

DLLs in `code/` are referenced when the mod compiles and loaded with it (a NuGet library the mod needs, say). A DLL in
`code/` may also be the mod's code itself, built elsewhere against `StoryKit.Api.dll`: its `StoryCode` classes run the
same way.

## mod.json

Nothing new is required. `"api": 1` says which API the mod was written for (1 when left out).
