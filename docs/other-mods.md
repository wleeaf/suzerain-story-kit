# MelonLoader and BepInEx mods

Mods made for MelonLoader or BepInEx 6 run with the Story Kit as they are: put them into `StoryMods` next to your
story mods and start the game. Don't install MelonLoader or BepInEx; the kit stands in for both, and runs story mods
and these mods side by side.

## Installing one

Unzip the mod into a folder of its own in `StoryMods`, or drop its DLL in. Any of these work:

```
StoryMods/SuzerainUnbound-v1.9.0-beta.1/SuzerainUnbound/SuzerainUnbound.dll   a BepInEx plugin's zip, unpacked as it comes
StoryMods/SuzerainUnbound-v1.9.0-beta.1/com.onehalf.suzerainunbound.cfg       ...and its settings
StoryMods/SuzerainSpeechMod/Mods/SuzerainSpeechMod.dll                        a MelonLoader mod's zip (Mods/, UserLibs/)
StoryMods/MoreDecreeSlots/MoreDecreeSlots.dll                                 a DLL in a folder
StoryMods/SuzerainSkipSplash.dll                                              a DLL on its own
StoryMods/SomeMod/BepInEx/plugins/SomeMod/SomeMod.dll                         a zip made for the game folder
```

Libraries that come with a mod (DiscordRPC.dll, Newtonsoft.Json.dll, a `UserLibs` folder, native DLLs) stay where the
mod put them. Story mods (folders with a `mod.json`) are not searched for these.

To switch such a mod off, move it out of `StoryMods`.

## What runs

| | |
| --- | --- |
| **MelonLoader 0.6 and 0.7 mods** (`MelonMod`, `MelonPlugin`) | started when the first scene is up, as MelonLoader starts them; every callback: `OnInitializeMelon`, `OnUpdate`, `OnLateUpdate`, `OnFixedUpdate`, `OnGUI`, the scene callbacks, `OnApplicationQuit` |
| **BepInEx 6 IL2CPP plugins** (`BasePlugin`) | `Load()` at the same moment, dependencies and incompatibilities checked, in dependency order |
| **Harmony patches** | as the mod makes them (MelonLoader's automatic `PatchAll`, class by class) |
| **Settings** | BepInEx: the plugin's `.cfg`, read and written in BepInEx's own format, found next to the plugin or in a folder above it (so the `.cfg` that came in the zip is used). MelonLoader: `StoryMods/UserData/MelonPreferences.cfg` |
| **Coroutines, components, injected classes** | `MelonCoroutines`, `StartCoroutine`, `AddComponent`, `RegisterTypeInIl2Cpp`, `ClassInjector` |
| **Logs** | in `KitLoader.log`, under the mod's name |

The kit's stand-ins are written for the kit (MIT licence) from MelonLoader's and BepInEx's public API; they are in
`KitLoader/Mods/libs/compat` and are loaded only when such a mod is in `StoryMods`. A copy of MelonLoader.dll,
BepInEx's DLLs, 0Harmony.dll or the Suzerain Modding Kit that comes inside a mod's folder is never loaded over the
kit's own.

## Mods made for an older game

Mods are built against the names the game's code had on their author's machine. The kit rewrites each mod's DLL to
this game's names (for example `Suzerain.Data` becomes `Il2CppSuzerain.Data`, a class without a namespace becomes
`Il2Cpp.X`) and keeps the rewritten copy in `StoryMods/.code/foreign`, made again only when the mod, the game or the
kit changes. Your mod files are never changed.

When the game no longer has something a mod uses, the log says so before the mod starts, by name:

```
StoryMods/SuzerainSpeechMod/Mods/SuzerainSpeechMod.dll refers to 4 thing(s) this game or kit doesn't have; the parts
that use them will fail (and are fenced):
  type PixelCrushers.DialogueSystem.Subtitle (used by ...)
```

The parts that use them fail on their own; the rest of the mod runs.

**Mods made for Suzerain 3.1's conversations.** 3.1 ran its dialogue on the Pixel Crushers Dialogue System; 4.0 has
its own and no Pixel Crushers. The kit stands in for the Dialogue System types such mods name (`Subtitle`,
`FormattedText`, `CharacterInfo`, `DialogueEntry`, `Conversation`, in `KitLoader/Mods/libs/compat/StoryKit.Legacy.dll`),
and a Harmony patch of a conversation handler's `OnConversationLine(Subtitle subtitle)` gets a `Subtitle` made from
4.0's line:

| 3.1 | made from 4.0 |
| --- | --- |
| `speakerInfo.nameInDatabase` | the speaker's name in the game's data (`Narrator`, `Player_Romus`, `Anton Rayne (R)`), as in 3.1 |
| `speakerInfo.Name`, `speakerInfo.IsPlayer` | the name on screen; whether the player speaks |
| `speakerInfo.id` | a number for the speaker, the same each time (4.0 has no actor numbers) |
| `formattedText.text`, `dialogueEntry.DialogueText` | the line's text |
| `dialogueEntry.conversationID`, `dialogueEntry.id` | the two halves of the node's articy id: the same each time the node is shown, different for each node |

A mod that checks the game for `OnConversationLine(Subtitle)` by reflection finds the 4.0 method. The kit's log says
which patches were given a `Subtitle` this way.

## When a mod fails

Every call into a mod is fenced: an error is written to `KitLoader.log` with the mod's name, and the game goes on. A mod
that fails five times, or fails while it is being set up, is switched off for the session and its Harmony patches are
removed. The main menu's label counts the mods that run ("2 other mods") and, on a second line, the ones that don't;
`StoryMods/load-report.json` lists each one under `otherMods` with its file, whether it runs, why not, and what it
refers to that the game doesn't have.

A Harmony patch that fails to apply is taken back whole, even when the mod catches the error itself: the method keeps
the patches it had, the mod's log says which patch went, and other mods (and the kit) can still patch that method.
On its own, HarmonyX would keep the broken patch in its record of the method, and every later patch of it would fail.

## What can't run

- **BepInEx 5 plugins** (`BaseUnityPlugin`): made for Mono games. Suzerain is an IL2CPP game; it needs BepInEx 6 plugins.
- **BepInEx patchers** (`BepInEx/patchers`) and anything that must change the game's files or hook it before Unity
  starts. These mods start when the first scene is up, as MelonLoader mods do (early enough to skip the splash
  screens: Suzerain Skip Splash and Unbound's SkipSplash work).
- **Mods for Suzerain 3.1** that use its old dialogue system (PixelCrushers), which the game replaced in 4.0: they
  load, and the parts that use it fail (see above). Port them instead: see the [porting guide](porting.md).
- **Mods that need the Suzerain Modding Kit** (SMK) run on the kit's stand-in for it,
  `KitLoader/Mods/libs/compat/SuzerainModdingKit.dll`. Without it they load, and what uses SMK fails (the log names
  it).

## A real MelonLoader or BepInEx in the game folder

If MelonLoader or BepInEx is installed in the game folder too, the same mods could run twice. The log warns about it;
remove them (MelonLoader's folder; BepInEx's `winhttp.dll` and `doorstop_config.ini`).

## For stand-in authors

The stand-ins share `StoryKit.Foreign.dll` (`KitLoader/Mods/libs`) with the runtime:

- **Where a stand-in goes.** A DLL in `KitLoader/Mods/libs/compat` or `KitLoader/Mods/libs` is a stand-in: mods bind to it,
  and a DLL of the same name under StoryMods is never loaded. `SuzerainModdingKit`, the loaders' own names and
  Harmony are never loaded from StoryMods even when the kit's copy is missing. A stand-in that mods reference and that
  carries `[MelonInfo]` or a `BepInPlugin` runs as a mod itself, before the mods.
- **When mods start.** In KitLoader's start-up, when the first scene is active, after the kit's own hooks and before
  the game parses its database: every `OnInitializeMelon` and BepInEx `Load` has run when the runtime merges story mods
  (`MergeBeforeParse`), so what mods register at start can be merged as data.
- **Who is calling.** `ForeignHost.Current` is the mod whose callback is running (`Name`, `Version`, `Where`, `Root`,
  `Folder`, `DataDir()`, its `Fence`); it is set around every lifecycle callback, `Load`, coroutine step, MelonEvents
  handler and MelonLoader's `PatchAll`. Outside those (a mod's Harmony patch that the game calls), use
  `ForeignHost.ContextOf(Assembly.GetCallingAssembly())`.
- **Types the game lost.** `[assembly: StoryKit.Foreign.ForeignTypeMap("Il2CppPixelCrushers.DialogueSystem.DialogueEntry",
  "MyStandIn.Legacy.DialogueEntry")]` on a stand-in points mods' references to the first type at the second (a
  top-level type of the stand-in; nested types follow). Read from the file before any mod is retargeted; changing the
  stand-in makes the cached rewrites again. When two stand-ins map the same name, the one in `libs/compat` wins over
  one in `libs`. The kit's own `StoryKit.Legacy` maps the Pixel Crushers Dialogue System types.
- **Types made from the game's.** `[assembly: StoryKit.Foreign.ForeignAdapter(typeof(Subtitle), "Il2Cpp.DialogueLine",
  nameof(Subtitle.From))]` on a stand-in says how to make the stand-in type from the game type that replaced it
  (`From` is a public static method of the stand-in type taking the game value). A mod's Harmony prefix, postfix or
  finalizer with a parameter of the stand-in type, where the patched method has the game type (by the parameter's name,
  or the only parameter of that type), is given to Harmony as a wrapper with the game's parameter that converts it and
  calls the mod's method; the mod's other parameters (`__instance`, `__result`, ...) are as it wrote them. A
  `[HarmonyPatch]` that lists the stand-in type among its argument types names the game type instead, and a mod's
  `Type.GetMethod(..., Type[] ...)` and `AccessTools.Method`/`DeclaredMethod(..., Type[] ...)` ask again with the game
  type when the stand-in finds nothing (`StoryKit.Foreign.ForeignReflection`). Harmony reports the mod's own method for a wrapped patch
  (`Harmony.GetPatchInfo`), and `harmony.Unpatch(original, itsMethod)` takes the wrapper out;
  `ForeignAdapters.OriginalOf` and `WrappersOf` go between the two.
- **Retargeting** rewrites every type reference of a mod, wherever it appears: member signatures, generic arguments,
  attribute arguments, the parents of the members it calls.
