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
`System.IO`, `System.Linq`, `System.Text`, `System.Threading.Tasks` and `StoryKit` are always in scope.

## Writing it in a code editor

The Story Kit editor has a Code page: it keeps a mod's `.cs` files with the rest of the project and writes them to
`code/` in the download. It doesn't carry DLLs (keep those in the game folder), and when a mod is opened again from its
folder or zip, the files there win over the project's copy, so code changed in another editor isn't lost.

Any text editor works too: save the file and start the game. For completion as you type and error checks without starting
the game, copy [templates/code-mod](../templates/code-mod) to `StoryMods/<your mod>/` in the game folder and open
that folder in VS Code (with the C# Dev Kit), Visual Studio or Rider. Its `MyMod.csproj` points at the Story Kit API and
the game's code in the game folder; `dotnet build` there checks the code the way the game will compile it. The game
ignores the project file and the `bin/` and `obj/` folders the build makes. To keep the project somewhere else, tell
it where the game is: `dotnet build -p:GameDir="<the Suzerain folder>"`.

## How it runs

- **Compiled once.** The first start after a change compiles the mod (a few seconds, while the game loads) into
  `StoryMods/.code/<mod>.<hash>.dll`; later starts load that file. A change to a `.cs` file, to the Story Kit or to the
  game compiles it again.
- **Errors are shown.** Code that doesn't compile is listed with its file and line in the load report (main menu) and
  in `KitLoader.log`, like `code/Loan.cs(12,9): CS0103: The name 'debt' does not exist in the current context`. The
  mod's data still loads.
- **Fenced.** Every call into a mod's code is caught. An exception is logged with the mod's name and where it happened;
  after 5, or one in `Start`, the mod's code is switched off for the session. The game and other mods go on. The mod's
  Harmony patches are fenced too (see [Past the API](#past-the-api)).
- **`await` works.** What follows an `await` runs on the game's main thread, in one of the next frames, so it may use
  the API and the game's code; an exception there, in an `async void` handler too, is caught and counted like any other.
  Three things to know:
  - Await a task rather than block on it (`.Result`, `.Wait()`): blocking stops the game while it lasts, and the rest of
    the awaited method then runs on another thread, where the game's code can't be used.
  - The kit can't catch what runs outside its calls: a `System.Threading.Timer` or `System.Timers.Timer` callback, a
    `Thread` of your own, a `ThreadPool` item, or an `async void` method started inside `Task.Run`. An exception that
    escapes one of those closes the game, as in any .NET program: put a `try`/`catch` around its whole body. For
    something regular, count time in `Update` or loop over `await Task.Delay(...)` instead.
  - An exception in a `Task` that nothing awaits isn't logged. Await it, or make the handler `async void`.
- **Classes.** Every non-abstract class that derives from `StoryCode` (with a constructor without parameters) is made
  once, in file order, and gets `Start()` when the game has loaded its database, then `Update()` every frame.

## The API

The whole API is in `StoryKit.Api.dll` (in `KitLoader/Mods/libs`, with its documentation as `StoryKit.Api.xml`). It
names things the way the editor and the game's scripts do and holds no game types, so a game update changes the Story
Kit, not your mod. This is API 1 (`"api": 1` in `mod.json`): every later Story Kit runs a mod written for it. Code
needs Story Kit 0.4.0 or later, so a code mod's `mod.json` says `"requiresKit": "0.4.0"` (or the version whose
features it uses, such as 0.5.0 for translations).

### StoryCode

| Member | |
|---|---|
| `Start()` | Once, when the game's database (with every mod's data) is loaded. Subscribe to events here. |
| `Update()` | Every frame from the main menu on. Keep it light. |
| `SwitchedOff()` | The player switched the mod off on the main menu's Mods page (Story Kit 0.8.0). See below. |
| `SwitchedOn()` | The player switched it on again in the same session. `Start` isn't called a second time. |
| `Mod` | `Id`, `Name`, `Version`, `Folder`, `File("data/notes.txt")` |
| `Log` (a `ModLog`) | `Info`, `Warn`, `Error`: lines in `KitLoader.log`, marked with the mod's id. Safe from any thread (a background task, a timer, a network callback). |

The player can switch any mod off and on in the main menu. While yours is off the kit calls none of its code: events,
`Update` and the functions it gave the game's scripts wait, its Harmony patches are taken off the game's methods, and
components of its own classes are disabled. All of it goes on where it was when the mod is switched on again. Use
`SwitchedOff` to undo what stays behind by itself: something you added to the screen, a value you changed in the game's
own objects, a timer or thread of your own. `SwitchedOn` is the place to do it again. A mod that is off when the game
starts isn't loaded at all; it gets `Start` when the player switches it on.

### Story: where the player is, and what happens

| Member | |
|---|---|
| `InGame`, `Turn`, `Step`, `Pack`, `IsSordland`, `IsRizia` | Where the story is; `InGame` is false in the main menu. |
| `Enable("Fragment")` | Makes a conversation, decision, bill, narration, report or war fragment available now, as the game's `Enable...` instructions do. Make the fragment in the editor; code decides when. |
| `IsDone("Fragment")`, `IsWaiting("Fragment")` | Whether the player finished it in this game; whether it is available and not done. |
| `NewGame`, `GameLoaded` | A campaign started (variables have their starting values) or a save was loaded (Load Last Checkpoint counts: drop what you keep in memory). |
| `TurnStarted(turn)`, `TurnEnded(turn)` | A turn began (also turn 1 of a new game; not the turn a save was loaded into) or ended. `TurnStarted` comes before the turn's first step is played, with the numbers the top bar shows as the turn opens; in a new game it comes after `NewGame`. |
| `StepStarted` | Once per step, before its fragments are offered: the place to `Enable` a fragment or set the variables that gate one. |
| `StepEvaluating` | Before every check of the step (the game checks again after each finished fragment). |
| `FragmentFinished(name)` | The player finished a conversation, decision, bill, ... |
| `DecisionShown(d)`, `DecisionFinished(d)` | `d.Name`, `d.Title`, `d.Options` (`Index`, `Text`, `Condition`, `Instruction`), `d.Chosen`; `d.Is("Name")`, `d.Chose(0)`, `d.Chose("Text")`. Finished comes before the option's own instruction runs. |
| `BillFinished(b)` | `b.Name`, `b.Title`, `b.Signed`. |
| `LineShown(line)` | `line.Speaker` (name in the data), `line.SpeakerName` (as shown), `line.Text` (variables filled in), `line.IsPlayer`, `line.Id`, `line.Kind` (`conversation`, `narration`, `prologue`), `line.AutoAdvanced` (the game moves past it by itself at once: its Skip Read Text option, for a conversation line read before; a speech or translation mod leaves these out). |

### Vars: the story's variables

`Vars.Bool`, `Vars.Int`, `Vars.Number`, `Vars.Text` read a variable (with a fallback when there is none);
`Vars.Set(name, value)` writes a bool, number or text; `Vars.Add(name, amount)` adds to a number; `Vars.Has(name)`;
`Vars.Names("BaseGame.")` lists the declared variables that start with a prefix; `Vars.Get(name)` gives the raw
value (`bool`, a number or `string`, `null` when there is none).
They are the game's own variables (`BaseGame.GovernmentBudget`, `RiziaDLC.Resources_Budget`) and the ones the mod
declares in the editor, and they are saved with the game. Only in a game: in the main menu there are none.

**Finding a variable.** Every start with the kit writes `StoryMods/game-index.json` from your game; its `variables`
list has each variable's `name`, `type` (Boolean, Integer, Number, String), starting `value` and `description`. Search
it for a word (`Budget`), or list them from code with `Vars.Names("BaseGame.")`, or browse them in a running game with
[Variable Desk](../examples/variable-desk). The ones mods ask for most:

| What | Sordland (`Story.IsSordland`) | Rizia (`Story.IsRizia`) |
|---|---|---|
| The budget (the banknote in the top bar; an `int`, can go below zero) | `BaseGame.GovernmentBudget` | `RiziaDLC.Resources_Budget` |
| Rizia's other top-bar stats (`int`) | | `RiziaDLC.Resources_Authority`, `RiziaDLC.Resources_Energy` |
| The turn | `Story.Turn` | `Story.Turn` |

Names that look alike aren't always the stat: `RiziaDLC.ModifierCountryStat_Budget`, for one, is a yes/no.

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
it follows the save: a new game starts empty (already when `NewGame` runs, before turn 1's `TurnStarted`), loading an
older save gives the older data. `Get` turns the saved value back into the fallback's type (`Saved.Get("count", 0)`
is an `int`). For a single flag the
editor's rules should see too, declare a variable in the editor and use `Vars`.

### Settings: the player's choices

| Member | |
|---|---|
| `Settings.Bool("key", default, "label")`, `Int`, `Number`, `Text` | A yes/no, a whole number, a number, a text. |
| `Settings.Int("volume", 60, 0, 100, "label", step: 5)`, `Settings.Number(…)` | A number between two others: a slider in the menu. |
| `Settings.Choice("mode", "muted", new[] { "off", "unmuted", "muted" }, "label")` | One of a few words: matched in any case, returned as written in the options. `Settings.Choice("mode", Mode.Muted, "label")` does the same with an enum's names. |
| `Settings.Key("stopKey", "F8", "label")` | A key, by the names `Keys` takes; a name the keyboard doesn't have falls back. |
| `Settings.Changed += key => …` | The player changed one of your settings in the menu. Ask for it again to have its new value. |
| `Settings.Set("key", value)` | Changes one (a counter, a remembered choice). The file is written a moment after the last change and when the game closes, so it may change every frame. |

The player changes them in the game: the **Mods** page of the main menu and **Mod Options** in the pause menu list every
setting your code asked for with a label, under your mod's name, and a change counts at once. So ask for all of them in
`Start` (a setting first asked for in the middle of a story isn't on the page before that), give each a short label, and
don't keep the answer in a field: call `Settings` again when you need it, or listen to `Settings.Changed`. A setting
without a label stays off the page. A `Text` is shown there but changed in the file.

Settings are per player, not per game: `StoryMods/.settings/<mod>.json` lists every setting the mod asked for with its
label (and, under `options`, what a choice or a key may be), and a mod update never overwrites it. A value the player
wrote that doesn't fit (a word for a number, a choice that isn't an option, a key that doesn't exist) is not used: the
default is, with a line in the log that names the options. The file is read when the game starts, so change it there only while the game is closed.

### Game: the program around the story

| Member | |
|---|---|
| `Game.Focused` | Whether the game's window is the active one. The window's real state: a mod that patches the game's own focus check (to keep it running in the background) doesn't change it. |
| `Game.FocusChanged(focused)` | The player Alt-Tabbed away (false) or came back (true). |
| `Game.Quitting` | The game is closing: write a file, close a connection. Keep it short. |

### Ui: a word on screen

`Ui.Notice(string text, double seconds = 3)`, as in `Ui.Notice("Marked 3 reports as read.")`, shows a line at the top right for a few seconds (3 by default, 0.5
to 30), over the game; several stack up, newest on top. For a short confirmation of something the player did, such as
a key pressed; the story belongs in the game's own panels. Safe from any thread.

### Scenes: a 3D scene run by code

A scene is a `.glb` file and an entry in `kit/Scene3D.json` ([mod-format.md](mod-format.md), Scene3D); a conversation
plays it. Many scenes need no code. For one that does, say `"code": true` in its entry and take it from there:

```csharp
public class Safe : StoryCode
{
    public override void Start() => Scenes.Opened += scene => { if (scene.Name == "safe") Run(scene); };

    void Run(Scene3D scene)
    {
        int turns = 0; var dial = scene["dial"]; dial.Clickable = true; dial.Label = "The dial";
        scene.Button("Leave it", () => scene.End("left"));
        scene.Clicked += async click =>
        {
            dial.Turn += 30; if (++turns < 4) return;
            dial.Clickable = false; await scene.Play("Open door"); await scene.Wait(1); scene.End("open");
        };
    }
}
```

| Member | |
|---|---|
| `Scenes.Opened(scene)` | A scene is built and about to be shown; the screen is still dark, so set it up here. `Scenes.Current` is the open one, or null. |
| `scene["name"]`, `scene.Find("name")` | An object of the file by its name (`Find` gives null when there is none). |
| `scene.Clicked(click)` | `click.Object`, and `click.At`, the point that was clicked. |
| `scene.Sound("name", volume, pitch)`, `scene.Say(text, speaker, "voice")` | Plays the mod's `audio/name.ogg` (or `.wav`), as loud as the player has sound effects. A line's voice is such a sound; the next line cuts it short. Both answer with the sound: `await sound.Done`, `Playing`, `Stop()`. |
| `scene.Say(text, speaker)`, `scene.Ask(question, options…)`, `scene.Button(text, action)` | A line at the bottom; a question whose awaited answer is the option's number; a button at the right (`Text`, `Visible`, `Remove()`). |
| `scene.Music(volume, seconds)` | The game's music while the scene is open, as a part (0 to 1) of how loud the player has it. It comes back when the scene goes. |
| `scene.Play("Movement")`, `scene.Wait(seconds)` | To `await`. |
| `scene.Pose("Movement", seconds, at)` | Brings what a movement moves to how the movement has it (at its end, or at any point, 0 to 1), from wherever it is now: a hand that closes, a glass that empties. |
| `scene.Disc(at, radius, colour, hole)` | A flat disc or ring that shines by itself, to mark a place. |
| `scene.End("word")` | Ends it; the word goes into the scene's `result` variable. `scene.IsOpen`, `scene.Closed` (a cancellation token for long work of your own). |
| An object | `Place`, `Turn`, `Visible`, `Clickable`, `Label`, `Bright`, `Brightens`, `MoveTo(place, seconds, lift)`, `Copy(name)`, `Remove()`, `Height`; `Follow(other)` goes along with another object as if held by it, `Follow(null)` lets go; `Reach(place, seconds, lift, turn)`, below. |

Places are a `Spot(X, Y, Z)` in metres, with the numbers Blender shows. When a scene goes away early (the player loads a
save), what waits for it with `await` just doesn't go on. When the code that runs a scene fails, the scene closes and the
conversation goes on from the step's second output, so a mistake never leaves the player stuck.

**Arms and hands.** A model on bones (an armature in Blender) bends with them. When an arm has three of them, shoulder,
elbow and wrist, each the parent of the next, and an object that belongs to the wrist, that object can `Reach` a place: the
elbow bends as it should, and the shoulder leans after what is too far. `Hand` does the rest:

```csharp
var hand = new Hand(scene, "grip") { Open = "hand open", Closed = "hand closed", Resting = "hand resting", Rest = new Spot(0.4, -0.5, 0.8) };
hand.Back(now: true);                          // where it waits when the scene opens
await hand.Take(scene["key"]);                 // reaches over and closes on it
await hand.Put(new Spot(0.1, 0, 0.75));        // carries it there and lets go
hand.Back();
```

`Open`, `Closed` and `Resting` are movements of the file, one for each way the fingers can be; a single key frame is
enough, since the kit blends from one to the next. The wrist may turn in them too. When `Closed` is a movement from the
open hand to the closed one, `Closes` says how far the fingers close on each thing, so that they don't sink into a wide one.

`Did` tells you what the hand does, for the sound of it. A sound takes a moment from being started to being heard, so `Did`
comes that much earlier, and a sound you start right there is heard as the thing lands. `place` is where it lands:

```csharp
hand.Did += (thing, did, place) => { if (did == HandDid.Put) scene.Sound("put-down"); };   // also Took and Shifted
```

For everything else that is heard when it is seen, tell `Sound` when: `scene.Sound("cup-down", after: 1.0)` is heard in one
second, however long sound takes (`scene.SoundTakes`). Wireless headphones add a fifth of a second that the game can't know
of; ask the player in your mod's options, and give the answer to `scene.SoundDelay`.

What isn't a straight line, like a wave or a stir, is a way of your own: a function from the time to a place, and how the
hand is turned and tipped there. The next reach goes on from the speed the hand has, so nothing stops in between:

```csharp
_ = grip.Reach(t => new Held(over + new Spot(0.04 * Math.Cos(6 * t), 0.04 * Math.Sin(6 * t), 0)), seconds: 3, joins: 0.5);   // stirs; gets there in half a second
```

Two people who shake hands are ready to copy: `parts/hands/Handshake.cs` says what it needs.

A hand can change one thing for another in one movement, the way a chess player captures: it brings what it holds, takes the
other with the fingers that are free, and puts its own down there. `await hand.Exchange(taken, place)` does that; then it
holds `taken`, for you to `Put` somewhere. It needs `Second` (an object of the wrist where those fingers hold), `SecondClosed`
(a movement of only those fingers, from ready to closed) and `FirstOpen` (one of only the others, letting go). With `Tucks`,
a movement of the bone `Second` belongs to, what it took is turned away into the palm meanwhile. A `Table` captures like that
as soon as its hand can (`CanExchange`).

A hand that lies dead still looks like a prop. `Stirs` names movements of single parts, a finger each, from how it lies (their
start) to as far as it stirs (their end): while the hand rests, each goes a little way along its own and back, now and then
farther, and the whole hand breathes and shifts a few millimetres. `hand.Still()` stops that for movements of your own, and
`hand.Back()` lets it live again.

Lights: a point light's shadows cost as much as six spots', so everybody's get coarser. Give a light that only fills the dark
the custom property `shadows` = 0 in Blender (and tick *Custom Properties* in the export). A few spots close together, each
with a part of the light, make shadows whose edges get softer the farther they fall.

A hand should lie on the table, not in it, and that is hard to see from one side. `tests/SceneTest` plays your scene's code
on your file without the game and lists what goes into what, how deep and when; its `Program.cs` says how to run it.

Whoever the arm belongs to can walk about: give the object above the shoulder (the armature) a new `Place` or `Turn` and
the arm goes along, while the hand stays where it reached until you send it elsewhere. An object that belongs to the wrist
can be a tool as well as a grip: put one at the tip of a spout, let it `Reach` over a cup, and the tip stays there while a
`Pose` tips the pot.

### Tabletop: board games

`using StoryKit.Tabletop;` A `TableGame` is the rules of a game for two sides: its places, the piece on each, whose turn
it is, the legal moves, making one and taking it back, and how it ended. From that alone:

- `Table` puts it in a scene. It copies the file's objects as pieces, lets the player pick one up and shows where it can
  go, moves the pieces for both sides, stands what was taken beside the board, and takes moves back.
- `Opponent` plays it, by looking ahead. Give the game a `Score()` (who stands better) and it plays with sense; `Depth`,
  `Seconds` and `Looseness` say how well.

```csharp
var table = new Table(scene, new Chess(), Chess.Squares(scene["a1"].Place, scene["h8"].Place)) { Board = "board" };
table.Players[1] = Chess.Player(3);            // the other side; null is the player at the screen
table.Moved += move => { if (move.Taken != null) scene.Say("\"I needed that.\"", "Your opponent"); };
var end = await table.Play();
scene.End(end.Winner == 0 ? "won" : end.Winner == 1 ? "lost" : "draw");
```

Give a side a hand and it moves its pieces with it, and takes them back with it: `table.Hands[0] = hand;`. What is taken
leaves the board first, and a piece is lifted only over what stands in its way.

Before the game, `table.Untidy()` sets the pieces out as if they had been put back in a hurry, and
`await table.Straighten(hand, places, stop)` has a hand touch each into the middle of its place, in your order; whatever
is left when `stop` is cancelled slides there by itself. (`hand.Nudge(thing, place)` is that touch for anything else.)
How long an opponent takes at least is `table.LeastThinking`; set it anew each time `Thinking` begins and no two moves
take equally long.

Two games are ready to copy into a mod's `code/` folder: [chess](../parts/chess/Chess.cs) and
[draughts](../parts/draughts/Draughts.cs). Each says at the top which objects its 3D file needs. For another game, write
its rules the same way; draughts is the shorter one to start from.

### Keys

`Keys.Pressed("F8")`, `Keys.Held("LeftCtrl")`, `Keys.Released(...)`, `Keys.Exists(name)`; read them in `Update()`. Key
names are Unity's Input System names (`A`, `F8`, `Space`, `LeftCtrl`, `Digit1`, `Escape`); `Ctrl`, `Shift`, `Alt`,
`Esc` and `1`...`9` work too. Read the key from `Settings.Key` so a player can move it if it clashes with another mod;
the game itself uses Escape, the mouse and W/A/S/D (moving the map).

## Past the API

A mod may use the game's own code (the interop assemblies KitLoader makes from the player's game, namespace `Il2Cpp`)
and HarmonyLib to patch it: everything in `KitLoader/Interop` is referenced when a mod compiles. That is the escape
hatch for what the API doesn't cover (the camera, panels the API has no word for): it works, but a game update can
break it. If you need it for something a story mod would want, tell us: it belongs in the API.

```csharp
public class Decrees : StoryCode
{
    public override void Start() => new HarmonyLib.Harmony(Mod.Id).PatchAll(typeof(Decrees).Assembly);
}
```

**Patches are fenced.** The game, not the kit, calls a Harmony patch, so the kit puts the fence into the patch itself:
when it compiles a mod, it wraps the body of every patch method in a `try`/`catch`. An exception in a patch is then
counted like any other of the mod's errors (after 5 the mod's code is switched off), and the log names the patch the
first time it fails. A `bool` prefix that throws returns `true`, so the game's own code runs; a `void` patch just
returns. Once the mod's code is switched off, its patches step aside. No `try`/`catch` is needed in a patch.

The fence finds `Prefix`, `Postfix` and `Finalizer` by name in a `[HarmonyPatch]` class, and any method marked
`[HarmonyPrefix]`, `[HarmonyPostfix]` or `[HarmonyFinalizer]`: mark a method you patch with by hand
(`harmony.Patch(target, prefix: new HarmonyMethod(...))`) so it is fenced too. Other shapes (a postfix that passes a
result through, a finalizer that returns an exception) are left as written. Compile errors always name your own
lines. The load log says how many patches were fenced.

**One feature's patches at a time.** `PatchAll` applies every patch class in the mod. To apply a feature's patches only
when its setting is on, and to keep one that no longer fits the game from taking the others down, apply them class by
class:

```csharp
var harmony = new HarmonyLib.Harmony(Mod.Id);
if (Settings.Bool("zoom", true, "Zoom out further"))
{
    try { harmony.CreateClassProcessor(typeof(ZoomPatch)).Patch(); }
    catch (Exception e) { Log.Warn($"Zoom: left out, the game changed ({e.Message})."); }
}
```

## Libraries

DLLs in `code/` are referenced when the mod compiles and loaded with it (a NuGet library the mod needs, say). A DLL in
`code/` may also be the mod's code itself, built elsewhere against `StoryKit.Api.dll`: its `StoryCode` classes run the
same way. The game holds one version of a library: when two mods bring different ones, the highest is loaded for both.

## mod.json

Nothing new is required. `"api": 1` says which API the mod was written for (1 when left out).
