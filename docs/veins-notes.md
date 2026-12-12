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

## Entry points found so far

- `EntityStore.LoadFromJson(string typeName, string json)`, `LoadEntities`, `IndexEntity`, `Get`, `GetById`,
  `GetByNameInDatabase`: the runtime can likely add mod entities through the same call the game uses for its own.
- `VeinsLuaHelper.Run / RunStatements / RunInstant / IsTrue / GetVariable / SetVariable / ResetVariableSetToDefaults`.
- `VeinsVariables.GetVariablesSaveString / ApplyVariables`: how variables go into and out of saves.

## Open questions

1. When and in what order does the game call `LoadFromJson`; can a mod load after it without a reload?
2. How does a conversation run: who walks the flow graph, how are pins and conditions evaluated, how are choices shown?
3. How do flow nodes find their entity (`Parent` chains up to a `FlowDialogue`; `Dialogue` path on the conversation)?
4. Do saves record node ids or positions? (Decides whether mods can be added to or removed from a running game.)
5. Variables: can new variable sets be registered, and do they persist in saves?
6. Text: localisation tables, and how `Text` and `MenuText` are shown.
7. Assets: portraits and images are Addressables paths (`Portraits/p_adarfo`); how can a mod add its own?
