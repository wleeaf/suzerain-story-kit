# MelonLoader, BepInEx and Suzerain Modding Kit mods

Mods made for MelonLoader, BepInEx 6 or the Suzerain Modding Kit (SMK) run with the Story Kit as they are: put them
into `StoryMods` next to your story mods and start the game. Don't install MelonLoader, BepInEx or SMK; the kit stands
in for all three, and runs story mods and these mods side by side.

Tested in the game with the original downloads, all installed together with The Zille War:

| Mod | Made for | What was checked |
| --- | --- | --- |
| Suzerain Unbound 1.9 beta | BepInEx 6, Suzerain 4.0 | its settings file read and written, Read All Reports (F1/F2), the colour-blind palettes, skipped "Are you sure?" popups, the wider zoom |
| More Decree Slots 1.0 | MelonLoader + SMK | the decree panel's slots follow its settings |
| Suzerain Skip Splash 1.0 | MelonLoader | the splash screens are skipped |
| Suzerain Speech Mod 1.0.1 | MelonLoader, Suzerain 3.1 | every conversation line is handed to Windows' speech |
| Early MFI Loan 1.0.1 | SMK, Suzerain 3.1 | the loan decision in turn 3, its effects, kept in the save |
| Better Call Beatrice 1.0.1 | SMK, Suzerain 3.1 | the Rumburg summit and the Queen's call open |
| Investigate Everyone 1.0 | SMK, Suzerain 3.1 | the new answer in the turn 7 meetings, the investigations in turns 8 and 9 |
| Reason About Reforms 1.0.1 | SMK, Suzerain 3.1 | the new lines with Gloria, Albin and Isabel |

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

To switch such a mod off, clear its check box on the main menu's **Mods** page (Story Kit 0.8.0), or move it out of
`StoryMods`. While it is off none of its callbacks, coroutines, Harmony patches or components run. What it already
changed in the game's own objects stays until the game's next start, as its loader has no way to undo that; a mod that is
off when the game starts isn't loaded.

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

## Mods made with the Suzerain Modding Kit

SMK was made for Suzerain 3.1, and its mods add decisions, bills, reports, journal entries and conversations, and
hook the game's conversations. The kit's stand-in for it (`KitLoader/Mods/libs/SuzerainModdingKit.dll`) has SMK 2.4's
whole API, made for 4.0:

- What a mod registers when it starts (its decisions, bills, reports, conversations, conversation hooks) becomes story
  data while the game loads, the same as a story mod's, so it plays like the game's own. 4.0 kept 3.1's conversation
  node ids, so hooks land where their author put them. Something a mod only makes later in play is added then, and
  from the next start as data.
- Variables a mod registers are kept in your save. A 3.1 save's `moddingkit` file is read once.
- SMK's events (a step, a decision shown or finished, a bill signed or vetoed, a turn's end, the journal) fire at the
  same moments in 4.0's turn.

Differences from 3.1: a conditional hook that isn't high priority is taken whenever its condition holds (4.0 has no
link priorities); 3.1 Lua that 4.0 can't run is refused with a line in the log; SMK's debug overlay isn't there.

If the mod's zip has SMK's own `SuzerainModdingKit.dll`, leave it: the kit uses its own and says so in the log. If you
also have the kit's port of the same mod (from its examples), remove one of them: the load report warns about the pair.

## When a mod fails

Every call into a mod is fenced: an error is written to `KitLoader.log` with the mod's name, and the game goes on. A mod
that fails five times, or fails while it is being set up, is switched off for the session and its Harmony patches are
removed. The main menu's label counts the mods that run ("2 other mods") and, on a second line, the ones that don't;
`StoryMods/load-report.json` lists each one under `otherMods` with its file, whether it runs, why not, and what it
refers to that the game doesn't have.

What follows an `await` in a mod runs on the game's main thread, behind the same fence, so an exception in an `async void`
method doesn't close the game (under the original loaders it does). A mod that blocks on a task (`.Result`) still gets
it. A timer's callback, a thread of the mod's own and an `async void` method started inside `Task.Run` can't be fenced.
A BepInEx plugin that needs another plugin (a hard `BepInDependency`) runs only if that one is running.

A Harmony patch that fails to apply is taken back whole, even when the mod catches the error itself: the method keeps
the patches it had, the mod's log says which patch went, and other mods (and the kit) can still patch that method.
On its own, HarmonyX would keep the broken patch in its record of the method, and every later patch of it would fail.

## What can't run

- **BepInEx 5 plugins** (`BaseUnityPlugin`): made for Mono games. Suzerain is an IL2CPP game; it needs BepInEx 6 plugins.
- **BepInEx patchers** (`BepInEx/patchers`) and anything that must change the game's files or hook it before Unity
  starts. These mods start when the first scene is up, as MelonLoader mods do (early enough to skip the splash
  screens: Suzerain Skip Splash and Unbound's SkipSplash work).
- **Parts of a 3.1 mod that use what 4.0 removed** beyond the stand-ins above (other Pixel Crushers types, 3.1
  classes the game no longer has): the mod loads, and those parts fail on their own (see above). Port such a mod: see
  the [porting guide](porting.md).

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
