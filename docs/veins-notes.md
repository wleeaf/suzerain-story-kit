# Veins: how Suzerain 4.0 stores and runs its story

Findings from Suzerain 4.0 (Steam build 27229246, Unity 6000.3.27f2, IL2CPP metadata v39), 2026-12-12.
Working copies (never published, they are Torpor's data): `../lab/gamedata-4.0` (the game's JSON, pulled from its
asset bundles) and `../lab/interop/4.0.0` (MelonLoader's generated assemblies; 3.1 copies beside them for diffing).

## What changed from 3.1

- The Pixel Crushers Dialogue System is gone. In its place is Torpor's own runtime, Veins (`Il2CppVeinsRuntime.dll`),
  with MoonSharp as the Lua interpreter (`Il2CppMoonSharp.dll`).
- The game's data classes moved out of Assembly-CSharp into `Il2CppSuzerain.Data.dll` (entity types, `VeinsLuaHelper`,
  `VeinsVariables`, `EntityDataManager`, `StoryPackManager`) and `Il2CppSuzerain.Runtime.dll` (GameFlow, StoryFragments,
  News, Decrees, Tokens, SaveState, ...).
- New in 4.0 besides the engine: a store with passes, tickets and ads, Firebase, analytics. The kit must leave all of it alone.
- MelonLoader 0.7.3 still loads (Unity went 6000.3.9f1 to 6000.3.27f2). The old Suzerain Modding Kit 2.4 is built on
  Pixel Crushers and cannot work on 4.0.

## The data is JSON

Every entity type is a TextAsset `<Type>.json` (`{"items": [...]}`) in the Addressables bundles (names are now hashes;
`StreamingAssets/aa/catalog.bin` maps them). The shape looks like an articy:draft export:

- **Flow graph** (no story pack field; nodes link by id):
  - `FlowDialogueData` (569): a dialogue container, `DisplayName`, `Text` (a designer summary), `Parent`, pins.
  - `FlowDialogueFragmentData` (142,354): one line: `Speaker` (a character id), `Text`, `MenuText`, `StageDirections`,
    `OutputPins[].NextNodeIds`.
  - `FlowConditionData` (29,776): `Expression` in Lua; two output pins (true, false).
  - `FlowInstructionData` (21,276): `Expression` in Lua; one output pin.
  - `FlowHubData`, `FlowJumpData` (`Target`), `FlowConnectorData`, `FlowFragmentData`, `FlowCommentData`.
  - Common node fields: `Id` (0x… hex string), `Parent`, `ZIndex`, `Color`, `Position`, `Size`, `IsStartNode`, `IsExitNode`.
- **Entities** (each has `Id`, `NameInDatabase`, `StoryPacks`, `Path`, `IsWIP`, `Notes` and typed property groups):
  `ConversationData` (324; `ConversationProperties.Dialogue` points at a flow dialogue by path, e.g.
  `Rizia/CouncilRoyalDecrees`; `StoryFragmentProperties` holds the condition and begin/end instructions;
  `AssignedTokenProperties.AssignedToken` is the map token), `CharacterData` (144), `DecisionData`, `DecreeData`,
  `NewsData`, `ReportData`, `PolicyData`, `SituationData`, `MapTokenData`, `WarFragmentData`, `OperationData`, ... (about 80 types).
- **Game flow** `_GameFlow.json`: per story pack, `Turns[].Steps[]` with `Fragments` (names) and `OnStepStartInstruction` (Lua).
- **Variables** `_Variables.json` (17,041): `name` (`BaseGame.Accepted_MediaDeal`), `type`, `enumName`, `value`, `description`.
- **Story packs** `_StoryPacks.json`: `StoryPack_Main` (Sordland), `StoryPack_Rizia`, `StoryPack_Stories_NeutralLens`, and one
  more; each with `VariableSets`, `RootContainer`, `AddressableLabel` and patterns, and store ids. Code also knows
  `StoryPack_Galmland`, which has no data yet.

## How the game loads its database (read from the code, 2026-12-12)

`GameManager.OnSceneLoadedAsync` → `VeinsDatabaseManager.LoadAsync()` (cached in `LoadTask`) → `LoadRuntimeData()` →
`SetInitialStoryPack` → save files, cloud, store, startup managers.

`VeinsDatabaseManager.LoadInternalAsync` (the async body of `LoadAsync`):

1. Clears `jsonByName` (`Dictionary<string,string>`, file name without `.json` → text) and `consumedJsonFileNames`.
2. If `overrideDirectory` is null: loads every Addressables `TextAsset` with the label `database` into `jsonByName`.
   Otherwise reads every `*.json` in `overrideDirectory` instead (a full replacement, not a merge).
3. `ParseFlowNodes()`: `AddFlowNodes<…List>` for FlowDialogue, FlowDialogueFragment, FlowCondition, FlowInstruction,
   FlowFragment, FlowHub, FlowJump, FlowComment, FlowRoll, FlowConnector, FlowFunction, … with `JsonUtility.FromJson`,
   reading the `items` field; each file is marked consumed.
4. `_Variables` and `_Enums` the same way, then `DropConsumedJson()` frees the parsed text. Entity files stay in
   `jsonByName` ("retained for per-scene entity loading").

`LoadRuntimeData()`: about 80 `AddEntities<T>(…, filterWip: true)` calls (`GetJson(typeName)` →
`DataSerializer.DeserializeFromJson`; entities with `IsWIP` are dropped), `_GameFlow` and `_StoryPacks`, then
`VeinsRuntimeManager.LoadFromData(entitiesByType, flowNodes, variables, gameFlows, enums, storyPacks)`, then
`RegisterLuaFunctions()`.

**The override directory** is `Application.persistentDataPath/Database` (on Proton:
`…/compatdata/1207650/pfx/drive_c/users/steamuser/AppData/LocalLow/Torpor Games/Suzerain/Database`). It is switched on by
`PersistenceManager.LoadDatabase`, which the main-menu and escape-menu "Load database" buttons call (the buttons are shown
or hidden by `BuildConfiguration`, likely a developer build only). It replaces the whole database, so it cannot hold a partial mod.

### The injection point

A Harmony prefix on `VeinsDatabaseManager.ParseFlowNodes` runs when `jsonByName` holds the whole database as text and
nothing has been parsed yet. The runtime merges each mod's JSON into those texts there (append items; replace by `Id` or
`NameInDatabase`; add variables, enums, game-flow steps, story packs), and the game then parses everything as its own.
One hook covers flow nodes, variables, enums, entities, the game flow and story packs, and works with both the Addressables path
and the override directory. Because `JsonUtility` ignores unknown fields and leaves missing ones at defaults, mod
files can stay small; the editor should still write full records.

## Saves

`SaveData` = `variables` (a Lua table string from `VeinsRuntimeManager.GetVariablesSaveString`, filtered to the story pack's
variable sets) + `entityUpdates` (`List<EntityUpdate>`: nameInDatabase, field, value) + `warSaveData`, turn, pack, version.
No flow node ids or dialogue position are stored, so a mod can be added to a running campaign (its variables start
at their defaults). A mod's variable set must be listed in its story pack's `VariableSets` (patch `_StoryPacks`) or it
won't be saved.

## Running a conversation

`GameFlow.TryProcessConversation(fragment)` → `ConversationPanel.SetupCoroutine` → `VeinsRuntimeManager.StartDialogue(
ConversationProperties.Dialogue)`. The dialogue key is the container path: the `DisplayName`s from below the flow `root` down
to the `FlowDialogue`, joined by `/` (`Rizia/Turn 1/A_ReligiousCeremony`). `FlowRunner` walks the graph from the start
nodes (`IsStartNode`, else the first by canvas position), runs instructions and stage directions as Lua, gathers player
choices from the fragments behind the next hub (sorted by canvas position, `MenuText` is the button text), and raises
`VeinsEvents` (`OnDialogueLine`, `OnChoicesPresented`, …) that `ConversationHandler` draws. Condition nodes have two pins
(true, false). Jumps have `Target`. A browser preview can follow the same rules.

## Expressions and Lua

Designers write articy-style expressions (`BaseGame.Economy += 2;`, `==`, `&&`, `||`, `!`); `LuaEngine.ConvertExpression`
turns them into MoonSharp Lua. Variables are `Set.Name` (17,041 in 4.0). The game exposes 147 functions to Lua through
`[LuaFunction]` methods on `ILuaFunctionProvider` classes, gathered by `FunctionRegistry`; the full list with signatures
comes from the game itself at run time: `FunctionRegistry.ExportToJson(path)` writes every function with parameter names
and types, and the runtime copies that into the game index (examples: `AddConversant`, `PlayMusic`, `EnableConversation`, `EnableNews`,
`AddTokenStatus`, `EnableCodexEntry`, `EnactDecree`, `UpdateCountryRelationship`, `SpawnWarToken`, `QuestStageIs`). That
list is the editor's autocomplete and its check on call arity. `LuaEngine.RegisterFunction` lets the runtime add functions of its own.

## The turn schedule

`_GameFlow` has one item per story pack (`id`, `StoryPack`, `Turns[]`); a turn has `TransitionTitle` and `Steps[]`; a
step has `Fragments[]` (story fragment `NameInDatabase`s) and `OnStepStartInstruction`. A fragment is offered when its
step comes up and its `StoryFragmentCondition` holds; `EnableConversation`-style functions turn others on later. The
runtime's `$steps` ops edit this list before the game reads it, and the load report says where each one landed.
`$turns` adds a mod's chapters as more steps at the end of a game turn (the game compares `CurrentTurn` with fixed
numbers about a thousand times, so a turn can't be put between two of its own); `ChapterCards` shows a chapter's card
with `FadePanel.Setup(title, sprite, autoHide)` when its first step begins. Saves keep `<Set>Setup.CurrentTurn` and
`CurrentStep` (variables) and the fragments' `IsDone` (entity updates): a save in a chapter loaded without the mod finds
no step there and ends the turn. Slots shown with `AddHUDSlot` are not in the save (no entity update): a save loaded in
a new session shows only the `HUDSlots` of the data.

## What a new campaign asks for (Rizia, seen by the playtest driver)

Story selection (`StorySelectionPanel.SelectStoryPack`, skip-prologue toggle) → name the campaign
(`NewGameConfirmationPanel`) → `ArchetypeSelectionPanel` (each slot asks "Are you sure?" through `ConfirmationPanel`)
→ `SkipProloguePanel` (carousel choices with defaults, `OnConfirmClick`) → the Rizia scene, turn 1 step 1,
`Turn01_Start_Coronation`, which opens `CharacterCustomizationPanel` (`OnRandomize`, `OnFinish`, confirm) and a
`PagedDecisionPanel` (`IsFinishButtonInteractable`, `OnFinish`, confirm). `ConversationHandler.OnResponseClick`
ignores clicks while certain panels are still showing or closing, so a driver has to retry. `OnContinue` restarts a
coroutine, so calling it every frame stalls the conversation.

## Entry points found so far

- `EntityStore.LoadFromJson(string typeName, string json)`, `LoadEntities`, `IndexEntity`, `Get`, `GetById`,
  `GetByNameInDatabase`: the runtime can likely add mod entities through the same call the game uses for its own.
- `VeinsLuaHelper.Run / RunStatements / RunInstant / IsTrue / GetVariable / SetVariable / ResetVariableSetToDefaults`.
- `VeinsVariables.GetVariablesSaveString / ApplyVariables`: how variables go into and out of saves.

## Open questions

Answered above: load order and injection (1), how a conversation runs (2), how dialogue is found (3), saves (4), variable
sets (5). Still open:

6. Text: is there any localisation table, or is the English in the JSON the only text?
7. Assets: portraits and images are Addressables keys (`Portraits/p_adarfo`); a mod adding its own needs a hook where
   `VeinsImageAttribute` fields are resolved, loading PNGs from the mod folder.
8. The war map: `WarOperationData`, `WarTileData` and friends live in Assembly-CSharp, probably as ScriptableObjects
   rather than JSON. A new war (Zille) likely still needs C# on top of the data, so the kit should allow code plugins.
9. New story packs (Borrowed Crown): `_StoryPacks` and `StoryPackDetails` are data, but `StoryPackManager.IsStoryPackEnabled`
   and the store decide what shows. Needs care so a fan pack never touches DLC ownership.
10. ~~Confirm the hook in a real run.~~ Confirmed 2026-12-12 (headless run, runtime 0.1, `examples/hello`): all 8 files
    merged (2.2 s), every item present in the running game, dialogue indexed as both `Hello` and
    `Rizia/ModKit Test/Hello`, the conversation's key resolves, the mod condition compiles in the game's Lua.
    MelonLoader accepted our pre-generated 4.0 assemblies (`Assembly is up to date`), so no regeneration was needed.

## Tools

`tools/re/` (our code, no game code): `addrmap.py` maps method addresses from Cpp2IL dummy DLLs; `sym.py` annotates
Cpp2IL's ISIL dump with method names, string literals, classes, generic methods and static fields; `pe.py` reads
GameAssembly.dll and the metadata. The work dir is `../lab/cpp2il-4.0` (dummy DLLs, `cs/`, `isil/` for the game's
assemblies; the full ISIL dump is 419 MB, kept outside the repo). Example:
`cd ../lab/cpp2il-4.0 && python3 ../../modkit/tools/re/sym.py isil/Assembly-CSharp/PersistenceManager.txt LoadDatabase`
