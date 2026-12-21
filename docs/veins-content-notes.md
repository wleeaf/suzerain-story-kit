# Veins content types: wars and other gameplay content

Findings from Suzerain 4.0 (same build as `veins-notes.md`), 2026-12-13. Goal: know which gameplay content the game builds
from its JSON database and which from Unity assets or code, so the kit can offer standard content types with forms.

Evidence comes from the private working copies (never published): the database JSON in `../lab/gamedata-4.0`, the
Cpp2IL C# outlines in `../lab/cpp2il-4.0/cs` and annotated ISIL in `../lab/cpp2il-4.0/isil` (read with
`tools/re/sym.py`), the Lua function list `../lab/cpp2il-4.0/lua_functions.json`, the Addressables catalog
(`StreamingAssets/aa/catalog.bin`, asset names only), and our own 3.x Zille War mod (`../zille-war/ZilleWar/*.cs`),
which already built a war operation at run time. Class names below are in Assembly-CSharp unless marked
`Runtime` (`Suzerain.Runtime.dll`) or `Data` (`Suzerain.Data.dll`). Item counts are for the whole database
(all story packs).

"Data-driven" here means: if a mod adds items through the runtime's merge, the game loads and uses them with no code.

## 0. In one paragraph

The war has two layers. The **story layer** is JSON and fully data-driven: an operation (`OperationData`) lists its
phases (`WarFragmentData`, one story fragment per phase), its start and early-finish conditions, result variable and
win/lose reports. The **tactical layer** (the hex map, units, cities, objectives, supply lines, scripted map events,
AI and balance numbers) is not in the JSON at all. It lives in ScriptableObjects (`WarOperationData`,
`WarUnitTypeData`, `WarObjectiveData`, `WarTileStatEffectsData`, `WarConfiguration`) and in prefabs (the war map with
its `WarTile` objects, the operations container), loaded through Addressables, and only the Rizia scene has the war
managers. So a mod can re-use, re-order or extend the game's existing operations with data alone, but a new
operation, unit type, objective or map region needs a small runtime bridge that builds those ScriptableObjects from
kit JSON. Our 3.x Zille War mod proved that bridge works. Sordland's Rumburg war has no tactical layer: it is told
entirely with conversations, decisions, map tokens, situations and endings, which is the pure-data pattern.

## 1. The war system

### 1.1 What makes up a war

| Piece | Where it lives | Count | Evidence |
|---|---|---|---|
| Operation | JSON `OperationData` | 3 (two Pales operations, one tutorial), all Rizia | `OperationData.json`; `Data` class `OperationData`, `OperationProperties` |
| Phase (war fragment) | JSON `WarFragmentData` | 7 (3 + 3 + tutorial) | `WarFragmentData.json`; `Data` `WarFragmentData : StoryFragmentData` |
| Army production panel | JSON `WarProductionPanelData` | 1 | `WarProductionPanelData.json`; `WarProductionPanel` |
| Win/lose reports | JSON `ReportData` | 5 operation reports | `OperationProperties.WinReport/LoseReport` (LookupField to `ReportData`) |
| Result logic | JSON `ConditionalInstructionData` | about 10 war ones (path "War Op Results Triggered from Code") | `OperationProperties.ResultConditionalInstruction` |
| War-event decisions | JSON `DecisionData` | about 60 `OP1_`/`OP2_` decisions | named by `WarFlowEvent`/tile events inside `WarOperationData` |
| Army, resources, war state | JSON `_Variables` | `RiziaDLC.Army_Unit_<Type>_{Total,Deployed,Dead,InTraining,OnMission}`, `Resources_Military_*`, `War_*`, `RiziaDLCSetup.War_Operation*_Deployment*` | `_Variables.json` |
| Map event token | JSON `MapTokenData` | one event token per war | `AssignedTokenProperties.AssignedToken` |
| Tactical operation setup | ScriptableObject `WarOperationData`, held by a `WarOperation` component | one per operation | `WarOperation`, `WarOperationData`; catalog: an operations container prefab |
| Unit types and cities | ScriptableObject `WarUnitTypeData` | 12 land, 3 naval, 2 air, 7 cities + 1 tutorial city | catalog `LandUnit_*`, `NavalUnit_*`, `AirUnit_*`, `City_*` |
| Objectives | ScriptableObject `WarObjectiveData` | 6 + 1 tutorial | catalog `Objective_*`; loaded by label `war` in `WarObjectiveManager.Awake` |
| Terrain/fort modifiers | ScriptableObject `WarTileStatEffectsData` | 3 (mountain, fort 1, fort 2) | catalog; `WarConfiguration` |
| Balance and wiring | ScriptableObject `WarConfiguration` | 1 | fields listed in 1.5 |
| The map | prefab with `WarTile` objects (`Tile_<id>`), map config with `MapType.War` | one war map (Pales region); our 3.x mod counted 133 tiles | catalog `Map_Rizia_PalesWar`, `MapConfiguration_Rizia_PalesWar`, `Pales Tiles`; `MapConfiguration.MapType` |

Things the brief asked about that do not exist as their own types: fronts, armies, divisions, provinces, morale.
A "front" is the set of tiles an operation includes; an army is the variable counts per unit type; morale is a unit's
`organization` (its hit points) plus narrative meters such as `War_Pales_PublicWarSupport` and `War_Pales_Strength`
that only dialogue reads. Supply is a list of supply-line tile chains (`WarSupplyLine`).

### 1.2 `OperationData` (JSON, 3 items)

Common entity fields (`Id`, `NameInDatabase`, `StoryPacks`, `Path`, `IsWIP`, `Notes`) plus `OperationProperties`:

| Field | Kind | Meaning |
|---|---|---|
| `OperationName` | text | display name of the operation |
| `Phases` | list of `WarFragmentData` names | the phases in order; the phase number is the fragment's index + 1 (`WarFlowManager.SetupWarFragmentCoroutine` logs "Phase number is 0" otherwise) |
| `OperationStartCondition` | Lua condition | checked only for the first phase (`GameFlow.IsFirstPhaseWithUnmetStartCondition`); vanilla uses it to require a minimum number of units |
| `IsOperationFinishedEarly` | Lua condition | checked when a phase comes up (`GameFlow.ShouldFinishOperationEarly`); true ends the operation (`GameFlow.FinishOperation`) |
| `ResultConditionalInstruction` | `ConditionalInstructionData` name | evaluated when the operation finishes (`FinishOperationCoroutine` calls `ConditionalInstructionHelper.Evaluate`) |
| `ResultVariable` | variable name | read after that; true shows `WinReport`, false `LoseReport` (via `ReportPanel.SetupWithoutCycling`) |
| `WinReport`, `LoseReport` | `ReportData` names | the result screens |
| `TotalEnemyDeadVariable`, `TotalPlayerDeadVariable` | variable names | casualty counters the war writes (`WarFlowManager.OperationEnemyDeadVariableCount`) |
| `IsTutorial` | bool | tutorial operation (`WarOperationManager.IsCurrentOperationTutorial`) |
| `IsFinished` | bool | state, saved as an entity update |

The name must equal `WarOperationData.operationNameInDatabase` of a `WarOperation` in `Managers.operations`; that is the
only link between the two layers (`WarOperationManager.Setup` does `FirstOrDefault(o => o.GetOperationData().NameInDatabase == name)`, see the ISIL of `<Setup>b__0`).

### 1.3 `WarFragmentData` (JSON, 7 items)

A story fragment, so it has the same `StoryFragmentProperties` as conversations and decisions
(`StoryFragmentCondition`, `OnStoryFragmentBeginInstruction`, `OnStoryFragmentEndInstruction`, `IsDone`) and
`AssignedTokenProperties.AssignedToken` (the map token it hangs on). Its own `WarFragmentProperties`:
`Operation` (LookupField to `OperationData`), `HubWarFragmentTitle`, `HubWarFragmentSubtitle` (the entry in the
token's hub). War fragments sit in the `_GameFlow` turn schedule like any fragment (Rizia: the tutorial in turn 6,
the six phases spread over turns 7 to 10), and `EnableWarFragment(name)` adds one to the current step.

### 1.4 `WarProductionPanelData` (JSON, 1 item)

`Title`, `Subtitle`, `PanelCondition` (a variable gate). The panel itself (`WarProductionPanel`) is a prefab with its
lists of trainable units and the names of the eight resource stats it charges (`manpowerStatNameInDatabase`,
`equipmentStatNameInDatabase`, `tanks…`, `trucks…`, `ships…`, `submarine…`, `bomber…`, `fighter…`) serialized in it.
Training moves `InTraining` counts into `Total` at turn end (`AddInTrainingUnitToTotalUnitOnTurnEnd`).

### 1.5 The tactical assets (not JSON)

**`WarOperationData`** (ScriptableObject, menu "War/War Operation Data"):
- `operationNameInDatabase`: links to `OperationData`.
- static: `includedTileNames` (which map tiles take part), `supplyLines` (`WarSupplyLine`: an ordered list of tile names).
- conditional, mutually exclusive groups (each a `{condition, items}` list; the first group whose Lua condition holds
  wins): `tileData` (`WarTileData`), `tileAllegianceChangeEvents`, `warFlowEvents`, `onStartBattleEvents`,
  `tileUnitActionEvents`, `enemyTokens`, `playerCityTokens`, `enemyCityTokens` (`WarTokenData`).
- additive overrides: `tileDataOverrides`, `enemyTokenOverrides`, `playerCityTokenOverrides`, `enemyCityTokenOverrides`
  (merged in by `WarOperation.GetTileData` / `GetEnemyTokens` with `FindIndex` + replace).
- The conditions read variables set in dialogue: the deployment plan picked in the war briefing
  (`RiziaDLCSetup.War_Operation1_Deployment_*`) selects which enemy layout is used.

**`WarTileData`**: `tileName`, `tileType` (Land, Sea), `groundType` (Default, Mountain), `startingAllegiance`
(Player, Enemy, EmptySea), `fortLevel`, `isEnemyAirfield`, `tileDefenceType` (None, DefencePoint,
FortifiedDefencePoint, CitySurroundings, City, KeyLocation), `isAntiAirTile`, `isCoastalArtilleryTile`,
`isInitialDeploymentTile`, `isBorderTile`, `isShoreTile`, `isSupplyLineConnectionBroken`, `warTileStatChanges`.
Adjacency is not in the data: it is `WarTile.adjacentWarTiles`, a serialized list of scene references in the map prefab.

**`WarTokenData`**: `startingTileName`, `unitType` (a `WarUnitTypeData` reference), `allegiance`, `guid`,
`isDeployedWithInstruction`.

**`WarUnitTypeData`** (menu "War/War Unit Type"): `unitType` (LandUnit, NavalUnit, City, AirUnit), `unitAlignment`
(RizianArmy, HouseToras, HouseAzaro, HouseSazon), name/description (+ localisation ids), stats `organization`,
`attack`, `defence`, `landSupport`, `navalSupport`, flags `isTrainable`, `fastMoveOnSupplyLine`,
`skipMountainPenalty`, `mountainBattleCrossingAttackPenalty`, `canBlockade`, six variable names
(`unitTotalCount…`, `unitDeadCount…`, `unitDeployedCount…`, `unitInTrainingCount…`, `unitOnMissionCount…`,
`isCityCaptured…`), eight training costs (manpower, equipment, tanks, trucks, ships, submarines, bombers, fighters),
`unitImage` and `deploymentIcon` (image keys), `modelScale`, `shadowScale`, `defaultModel` (mesh + material).
Cities are unit types too (`City_*`), each with its own "captured" variable.

**`WarObjectiveData`** (menu "War/War Objective Data"): name and description (+ loca ids), `objectiveCompletionLogic`
(only `PlayerCaptureTile`), `tileName`, `onStart` and `onComplete` (Lua), `state`. Lua finds objectives by asset name.

**Events** (all carry `isOneTimeEvent` and are saved once fired):
- `WarFlowEvent`: `phaseNo`, `turnNo`, `storyFragmentNameInDatabase`, fires a story fragment at a war turn.
- `TileAllegianceChangeEvent`: `tileName`, `onAllegianceChangedTo`, story fragment.
- `WarStartBattleEvent`: `tileName`, tile and attacker allegiance, story fragment.
- `TileUnitActionEvent`: `tileName`, origin allegiance, `tokenActionType`, Lua `instruction`.
The story fragments are ordinary JSON items (the `OP1_`/`OP2_` decisions), opened mid-war by
`WarFlowManager.SetupWarEventStoryFragment` if their condition holds (`IsStoryFragmentEnabled`).

**`WarConfiguration`** (one asset for the whole game): phase turn limit, hold time; token rules (crossing penalty,
random attack and no-support percentages, fortify and supply defence/heal, coastal artillery damage); the three stat
effect assets; `navalBlockades` (`WarNavalBlockade`: trigger tile names and blockaded tile names); enemy reinforcement
threshold, number, paratrooper chance, spawn wait; player airstrike and air support unit types, damage and values; enemy
airstrike chances; unit type lists (`allWarUnitTypeDatas`, `reinforcementsUnitTypeDatas`, `resistanceUnitTypeDatas`,
paratrooper and marine types); tutorial data; war map music; and the names of the variables the war reads and writes
(operation in progress, captured city count, action points per turn, enemy extra airstrikes, air support and airstrike
cooldowns, enemy resistance chance, tutorial starting decision). All of these point at Rizia variables.

**`WarTileStatEffectsData`**: per unit type attack/defence/land support/naval support modifiers (mountain, fort levels).

### 1.6 The flow, end to end

1. The schedule (`_GameFlow`) or `EnableWarFragment` offers a `WarFragmentData`. `GameFlow.TryProcessWarFragment` (Runtime)
   checks that its token is shown on the map (`Tokens.IsShownOnMap`), then `ValidateAndProcessWarOperation`: on the
   first phase, an unmet `OperationStartCondition` holds it back; a true `IsOperationFinishedEarly` finishes the
   operation instead. Otherwise the fragment is enabled like any other (`EvaluateStoryFragment`).
2. The player opens it from the token's hub. `WarFlowManager.SetupWarFragment` → `SetupWarFragmentCoroutine`: moves the
   camera to the war map (`MapConfiguration`, `CameraManager.GoToWarMapCenter`), hides the normal HUD, shows the war
   HUD and turn panel ("Phase n" or "Operation Start"), plays the configured music.
3. `WarOperationManager.Setup(OperationData)` picks the matching `WarOperation`. `WarTileManager.SetupCoroutine`
   collects every `WarTile` in the loaded map (`FindObjectsOfType<WarTile>`), keeps those whose name (minus `Tile_`)
   is in `includedTileNames`, applies `WarTileData`, events, supply lines (`WarSupplyLineManager.Setup`) and naval
   blockades (`WarNavalBlockadeManager.Setup`).
4. First phase: `WarTokenManager.Setup` spawns city and enemy tokens (unit types loaded by name, see 1.7), then the
   deployment panel lets the player place units (`WarState.InitialDeployment`; counts come from the
   `Army_Unit_*` variables). Later phases restore tokens, battles and objectives from `WarSaveData`
   (`SetupFromSaveData`), so a phase continues where the last one stopped.
5. Turns: the player spends action points (move, attack, support, fortify, swap, overrun, bomb, air support,
   paratroopers, marines; `WarTile.TileActionType`), then `EndWarTurn` → `EnemyTurn` (`EnemyTokenActionEvaluator`),
   battles (`WarBattleManager`), reinforcements, enemy paratroopers and airstrikes. Each turn `EvaluateWarFlowEvents`
   fires due `WarFlowEvent`s; tile captures fire `TileAllegianceChangeEvent`s and objective completion
   (`WarObjectiveManager.OnTileAllegianceChange`).
6. The phase ends with the "end phase" button: `EndWarTurnCoroutine` shows it once the war turn passes
   `phaseWarTurnLimit`, and a listener set up with the phase shows it at the end of a turn with no enemy token left
   (checked in the 4.0 code). The button is `Panels.continueButtonPanel`, the same panel as the main map's end-turn
   button (`IsShowingEndWarFragmentButton` only reads that panel's `isShowing`). The fragment is marked done and its
   `OnStoryFragmentEndInstruction` runs. After the last phase (or when finished early), `FinishOperationCoroutine`
   evaluates `ResultConditionalInstruction`, reads `ResultVariable` and shows the win or lose report.
   `GameFlow.onOperationFinished` fires.

Captured cities: the per-fragment `War_CapturedCityCount` instruction resets `RiziaDLC.War_CapturedCityCount` to 0 and
adds one for each true `War_Objective_Captured_<City>` flag. The flags of Rizia's own border cities (Fort Ales,
Terador) start true, so the count is 2 before any war, and it is only worked out when a story fragment ends (it is 0
in the first scene of a new game; seen in game). "Took N of the enemy's cities" is a rule on the enemy cities' own
flags, not on this count.

Saves: `SaveData.warSaveData` (`WarSaveData`) keeps the fragment name, each token (guid, **unit type name**, **tile
name**, allegiance, organization, rotation, status effects), battles, objective states (by asset name), tile stat
changes and fired events. Everything is keyed by names, which is what makes mod-built content restorable.

### 1.7 Lua functions for the war (from `luaFunctions`)

| Provider | Functions | What they do |
|---|---|---|
| `GameFlowManager` | `EnableWarFragment(name)` | add a war fragment to the current step |
| `WarFlowManager` | `PauseEnemyActions()`, `UnpauseEnemyActions()` | hold the AI (used during mid-war scenes) |
| `WarObjectiveManager` | `StartObjective(name)`, `CompleteObjective(name)` | by `WarObjectiveData` asset name |
| `WarTileManager` | `LookAtTile`, `SetTileCoastalArtillery`, `SetTileAntiAir`, `SetTileEnemyAirfield`, `SetTileFortLevel`, `LockTile`/`UnlockTile`, `ActionLockTile`/`ActionUnlockTile` | tile ids are the numbers after `Tile_` |
| `WarTokenManager` | `SpawnWarToken(unitType, tile, allegiance)`, `MoveWarToken`, `DestroyWarToken`, `DestroyPlayerWarToken`, `DestroyEnemyWarToken`, `RemoveWarTokensOfType(type, allegiance)`, `AddWarTokenStatusEffect`, `AddPlayerWarTokenStatusEffect`, `AddEnemyWarTokenStatusEffect`, `RemoveWarTokenStatusEffect` (names from `WarToken.WarTokenStatusEffectType`), `AddTokenToNavalAttackTargets`, `SpawnEnemyResistanceTokenAroundCity`, `SpawnEnemyReinforcementTokenOnSupplyLine` | `SpawnWarToken` loads the unit type asset by name and parses the allegiance enum (`SpawnWarTokenCoroutine`) |
| `WarSupplyLineManager` | `BreakSupplyLine(tile)`, `RestoreSupplyLine(tile)` | |
| `WarHUDPanel` | `Enable/DisableOperationRestart`, `Enable/DisableOperationEndTurn` | |
| `WarPlayerActionsPanel` | `Enable/DisableWarActionsPanel` | |
| `WarTutorialManager` | `TutorialUIStep(n)` | |

The mid-war decisions use these heavily (in `DecisionData`: tile locks, look-at, status effects, objectives, spawns).
Outside the war, the army is plain variables, so dialogue and decisions change it with ordinary assignments.

### 1.8 Sordland's Rumburg war

There is no `OperationData` or `WarFragmentData` for `StoryPack_Main`, and the war managers on `Managers` are marked
"Rizia Only" (`ShowIf("IsRizia")` on `warFlowManager` … `operations`). The Rumburg war is told with: two turn-10
conversations (war plans, war speech), three mutually exclusive turn-11 ending conversations chosen by their
`StoryFragmentCondition` (won, lost, world war), event and country map tokens, a `Military_War` situation, a border
reinforcement decision and token status/progress effects, `BaseGame.Rumburg_War`/`Ending_*`/`Epilogue_*` variables,
country relation updates and achievements. The catalog also has a Sordland war environment and table prefab (likely a
war-room look switched by state; not checked). This is the template for a "narrative war" content type that needs no
code at all.

### 1.9 Example shapes (anonymised)

```
OperationData item
{ "Id": "0x…", "NameInDatabase": "<OperationId>", "StoryPacks": ["<pack>"], "Path": "<folder>", "IsWIP": false, "Notes": "",
  "OperationProperties": {
    "OperationName": "<text>", "Phases": ["<WarFragmentId>", "<WarFragmentId>", "<WarFragmentId>"],
    "OperationStartCondition": "<lua condition>", "IsOperationFinishedEarly": "<lua condition>",
    "ResultConditionalInstruction": "<ConditionalInstructionId>", "ResultVariable": "<Set.Var>",
    "WinReport": "<ReportId>", "LoseReport": "<ReportId>",
    "TotalEnemyDeadVariable": "<Set.Var>", "TotalPlayerDeadVariable": "<Set.Var>",
    "IsTutorial": false, "IsFinished": false } }

WarFragmentData item
{ …common fields…, "TagsProperties": {"Tags": ""},
  "WarFragmentProperties": { "Operation": "<OperationId>", "HubWarFragmentTitle": "<text>", "HubWarFragmentSubtitle": "<text>" },
  "AssignedTokenProperties": { "AssignedToken": "<MapTokenId>" },
  "StoryFragmentProperties": { "StoryFragmentCondition": "<lua>", "OnStoryFragmentBeginInstruction": "<lua>",
                               "OnStoryFragmentEndInstruction": "<lua>", "IsDone": false } }

WarOperationData (asset, shown as JSON for the kit's own format)
{ "operationNameInDatabase": "<OperationId>", "includedTileNames": ["<tile id>", …],
  "supplyLines": [ {"tileNames": ["<tile id>", …]} ],
  "tileData": [ {"condition": "<lua>", "tiles": [ {"tileName": "<id>", "tileType": "Land|Sea", "groundType": "Default|Mountain",
                 "startingAllegiance": "Player|Enemy|EmptySea", "fortLevel": 0, "tileDefenceType": "<enum>", "isBorderTile": true, … } ] } ],
  "enemyTokens": [ {"condition": "<lua>", "tokens": [ {"startingTileName": "<id>", "unitType": "<UnitTypeAsset>", "allegiance": "Enemy", "guid": "<guid>"} ] } ],
  "warFlowEvents": [ {"condition": "<lua>", "events": [ {"phaseNo": 1, "turnNo": 2, "storyFragmentNameInDatabase": "<DecisionId>", "isOneTimeEvent": true} ] } ],
  "tileAllegianceChangeEvents": […], "onStartBattleEvents": […], "tileUnitActionEvents": […], …overrides… }
```

## 2. Runtime and UI classes

| Area | Classes |
|---|---|
| Schedule and story side | `GameFlow` (Runtime: `TryProcessWarFragment`, `ValidateAndProcessWarOperation`, `IsFirstPhaseWithUnmetStartCondition`, `ShouldFinishOperationEarly`, `FinishOperation`, `EnableWarFragment`, `onOperationFinished`), `GameFlowManager` (Lua provider; `FinishStoryFragmentDuringWarCoroutine`), `EntityDataManager` (`Data`: `WarFragmentsData`, `OperationData`, `WarProductionPanelData` lists) |
| Scene wiring | `Managers` ("Rizia Only": `warFlowManager`, `warTileManager`, `warTokenManager`, `warBattleManager`, `warOperationManager`, `warSupplyLineManager`, `warNavalBlockadeManager`, `warObjectiveManager`, `warTileRaycaster`, `List<WarOperation> operations`), `SceneSettings.mapConfigurations`, `MapManager`, `MapContainer` (loads a map prefab from `MapConfiguration.mapAssetReference`), `MapConfiguration` (`MapType` Base, World, War; bounds; zoom) |
| Turn loop | `WarFlowManager` (`WarState` InitialDeployment, Operation, Reinforcement; action points; enemy turn; reinforcements; air strikes; events; finish), `WarOperationManager`, `WarOperation` |
| Map | `WarTileManager`, `WarTile`, `WarTileRaycaster`, `WarMapInputHandler`, `WarSupplyLineManager`, `WarNavalBlockadeManager` |
| Units and combat | `WarTokenManager` (`unitTypesDirectory`, spawn, AI actions), `WarToken`, `EnemyTokenActionEvaluator`, `EnemyTokenAction`, `NavyAttackTarget`, `WarBattleManager` (`WarBattle`, `WarBattleTurnResult`) |
| Objectives, tutorial | `WarObjectiveManager`, `WarTutorialManager` |
| Panels | `WarHUDPanel`, `WarTurnPanel`, `WarPlayerActionsPanel`, `WarDeploymentPanel`, `WarBattlePanel`, `WarObjectivePanel`, `WarTokenUnitStatsPanel`, `WarTokenCityStatsPanel`, `WarTokenSelectionPanel`, `WarTileStatusEffectsPanel`, `WarTokenStatusEffectsPanel`, `WarInfoTextPanel`, `WarFloatingTextPanel`, `WarActionHoverPanel`, `WarContextualHoverPanel`, `WarProductionPanel` (+ `TemplateProductionUnit`, `TemplateInTrainingUnit`, `TemplateDeploymentUnit`, `TemplateBattle`, `TemplateWarObjective`) |
| Saves | `WarSaveData` and nested save classes |

`SetupCoroutine`/`Setup` wrappers are inlined by IL2CPP; hooks must target the iterator's `MoveNext`
(learned in `../zille-war/ZilleWar/ZilleMapSwap.cs`).

## 3. Data versus code

| Piece | Data-driven? | Why |
|---|---|---|
| New phase (war fragment) for an existing operation | yes | `OperationData.Phases` is a name list; `$patch` + `$append` it and add a `WarFragmentData`. Later phases resume from the saved board, so an extra phase continues the same map (expected, not yet tested). Events keyed to a new `phaseNo` cannot be added without the bridge. |
| Changing an existing operation's conditions, reports, result logic, schedule | yes | all JSON |
| Mid-war story beats on existing triggers | yes | the referenced decisions are JSON; new triggers are not |
| New operation (new `OperationData` name) | no | no `WarOperation` with that name, so `WarOperationManager.Setup` finds nothing and the board cannot be set up |
| New unit type or city | no | `AssetLoader.LoadAsset<WarUnitTypeData>(unitTypesDirectory + "/" + name)` loads an Addressables asset (`SpawnWarTokenCoroutine`, `WarTokenManager.Setup`) |
| Unit counts, resources, training | yes (variables) | but the production panel's unit list and resource stats are serialized in its prefab |
| New objective | no | objectives come from Addressables label `war` (`WarObjectiveManager.Awake`) |
| Map layout, terrain, adjacency, supply lines, blockades | no | `WarTile` objects in the map prefab, adjacency is scene references, lines and blockades are in the assets |
| Balance (turn limit, damage, AI chances) | no | one `WarConfiguration` asset, global |
| New action kinds, unit classes, completion logic | no | C# enums (`TileActionType`, `UnitType`, `WarObjectiveCompletionLogic` has one value) and code |
| A war in Sordland (or another pack) | kit 0.6.2 | the Rizia scene alone has the War object, the tile raycaster and a War map configuration; the kit adds them to another story's scene when a mod war is in it (runtime `WarStage`) |
| A narrative war (Rumburg style) | yes | conversations, decisions, tokens, situations, endings |

### Bridging code the runtime would need (Harmony, smallest first)

All of these build game objects from kit JSON that lives beside the database files (for example
`StoryMods/<mod>/war/*.json`, read by the runtime itself, not merged into Veins), because Veins never sees these types.

1. **Operation registry.** Prefix on `WarOperationManager.Setup(OperationData)`: if no `WarOperation` matches, build one:
   `ScriptableObject.CreateInstance<WarOperationData>()` filled from the kit file (or cloned from a template operation such as
   the first Pales one, with overrides), put it on a new GameObject's `WarOperation` component and add it to
   `Managers.Instance.operations`. Done before in `ZilleOperation.BuildWarOperation`. This alone gives "new operations on
   the existing Pales map", with conditions, events, enemy layouts and supply lines of our own.
2. **Unit types.** Prefix on `AssetLoader.LoadAsset<T>` for paths under `WarTokenManager.unitTypesDirectory`: return a mod
   `WarUnitTypeData` (instantiate a vanilla type of the same class for mesh, material and icons, then set name, stats,
   flags, variable names, costs). Also append it to `WarConfiguration.allWarUnitTypeDatas` and, if trainable, to the
   production panel's list. Because saves store unit type names, this must be active before a save loads.
3. **Objectives.** Postfix where `WarObjectiveManager` receives its loaded list (the `Awake` completion callback) or prefix on
   `Setup`: append mod `WarObjectiveData` instances (asset `name` = the objective id Lua uses).
4. **Per-operation configuration.** When a mod operation starts, apply its overrides to the shared `WarConfiguration`
   (turn limit, naval blockades, reinforcement and air numbers, music) and restore them when it ends.
5. **New map region (the big one).** Hook `WarTileManager`'s setup iterator `MoveNext` before tiles are collected:
   instantiate tile objects from a template tile, set mesh/texture and `adjacentWarTiles`, swap map panel textures and
   widen camera bounds. Done before in `ZilleMapSwap.cs` (133 Pales tiles replaced by our own). For the kit this is an
   advanced content type with an image-based tile editor, or left to code plugins.
6. **Hooks the war shares with other types:** images from the mod folder (`VeinsImage` keys, see `veins-notes.md` open
   question 7) and map token placement (section 4.5).

With 1 to 4, a writer can make "a war, its operations, its phases" on the existing map through forms. With 5, on a new map.

## 4. Other gameplay content types

All of these are entity JSON files, loaded by `LoadRuntimeData` and filtered by `StoryPacks` and `IsWIP`. Story
fragments (conversation, decision, bill, narration, war fragment) must be placed in `_GameFlow` or enabled by Lua,
and their `AssignedToken` must be shown on the map (`Tokens.IsShownOnMap` in each `TryProcess*`). Categorical
fields are strings parsed into C# enums, so their values are fixed (listed per type). References between entities
are marked with `[LookupField("<Type>")]` in `Data` classes, which gives the editor its reference pickers.

### 4.1 Decisions and paged decision panels

- `DecisionData` (487): `DecisionProperties` `Title`, `Description`, `HubTitle`, `HubDescription`, `Options[]`
  (`Text`, `Condition`, `Instruction`) + story fragment and token fields. `StoryFragments.OfferedOptions` filters by
  condition, `StoryFragments.Decide` runs the instruction. Triggered by the schedule, `EnableDecision(name)`,
  `ForceStartDecision(name)`, or war events. Data only: yes. The game's own data never calls `ForceStartDecision` from
  a decision option, and doing so breaks: `DecisionPanel.OnFinishCoroutine` runs the option, then finishes and hides
  the panel's *current* decision, which is by then the forced one (so the answered decision comes back and the forced
  one is done unseen). The runtime (`ForcedDecisions.cs`) holds such a forced decision until the panel is free.
- `PagedDecisionPanelData` (20): `Title`, `Description`, `Pages` (`MultipleChoicePageData` or `CarouselChoicePageData`),
  a bar (`PanelBarVariable`, min, max, text) and a counter (`PanelCounterVariable`, text), `ConversationOnFinish`,
  `PagedDecisionPanelOnFinish`, `PreventFinishOnNoChange`.
  - `MultipleChoicePageData` (41): `Title`, `Subtitle`, `Options`, `MinimumChoiceCount`, `MaximumChoiceCount` (-1 = any).
  - `MultipleChoiceOptionData` (123): `Title`, `Condition`, `Instruction`, `PanelBarIncrement`, `PanelCounterIncrement`.
  - `CarouselChoicePageData` (42) / `CarouselChoiceOptionData` (130): the same with an image and a description.
  Opened by `ShowPagedDecisionsPanel(name)`, a story pack's `PrologueSkip`, a character customisation panel's
  `PagedDecisionPanelOnFinish`, or chained from another panel. `PagedDecisions.Confirm` sets variables and runs
  instructions. Data only: yes.
- Related, also data only: `AssignmentPanelData`/`AssignmentEntryData` (pick entries with a cost against a stat; Neutral
  Lens), `CharacterCustomization*` (Prologue customisation).

### 4.2 Decrees and policies

- `DecreeData` (189): `Title`, `Description`, `CostText` (display only), `IsEnabled` (Lua condition), `IsEnacted`,
  `OnDecreeEnact` (Lua: the real cost and effect), `ErrorValidationDatas[]` (`ErrorCondition`, `ErrorMessage`: blocks
  enacting), `DecreeApprovals` (list of `DecreeApprovalData`), `AssignedDecreePanel`, `DecreeCategoryString` (None,
  Order, Economy, Welfare, Trade, Construction, Religion), `HiddenUntilTurnNo/StepNo`, counsel fields (condition,
  conversation, confirmation text), `IsNotificationActive`. `HiddenUntil` (`DecreeData.IsEnabledInFlow`, checked in
  game): listed once the turn is past `HiddenUntilTurnNo`, or is that turn and the step is past `HiddenUntilStepNo`;
  either one at 0 or below means no wait. So `(2, -1)` does not hide anything; "from turn 2" is `(1, 999)`.
- `DecreeApprovalData` (1665): `DecreeApprovalCharacter` + `DecreeApprovalConditions[]` (`Approval` number, `Condition`):
  how each councillor reacts to one decree. `DecreeApprovalCharacterData` (13): `Character`, `Condition` (is this
  person on the council), `CharacterTitleOverride`.
- Panels: `OneTimeDecreesPanelData` (Sordland: pick up to N, `MaxNumberOfEnactedDecrees`) and
  `ReusableDecreesPanelData` (Rizia: always available behind `PanelCondition`). `Decrees.Listed(panel)` filters decrees by
  `AssignedDecreePanel`; `EnactDecree(name)` / `ShowOneTimeDecreesPanel(name)` from Lua; `ChangeNotifications` flags
  newly available ones. Data only: yes (approvals for a new decree are one item per councillor; the editor should
  generate them).
- `PolicyData` (320) and `SituationData` (530): `Title`, `Description`, `IsEnabledVariable` (shown while the variable is
  true), `IsNotificationActive`, `OverviewCategoryString` (Military, Law, Economy, Welfare, Order, Diplomacy), and for
  situations `SituationSeverityString` (Low, Medium, High). Listed in the overview panel; they have no effect of their
  own, the variables do. Data only: yes.

### 4.3 Bills and laws

- `BillData` (26; 22 Sordland, 4 Rizia): a story fragment with `Title`, `Description`, `HubTitle`, `HubDescription`,
  `SignVariables` and `VetoVariables` (Lua run on sign or veto, `StoryFragments.Sign/Veto`), `IsVetoDisabledCondition`.
  Triggered by the schedule, `EnableBill`, `ForceStartBill`. Data only: yes.
- "Laws" are not a type: they are `PolicyData` entries in the Law category plus variables.

### 4.4 Newspapers and news

- `NewsData` (2809): `Title`, `Description`, `Newspaper` (a `NewsCategoryData`), `IsEnabledVariable`, `TurnNo` and
  `Index` (stamped when enabled), `IsRead`, `IsNotificationActive`. `EnableNews(name)` (`News.Enable`) stamps the turn,
  assigns the index and sets the variable; the panel shows this turn's news per paper (`News.OfThisTurn`).
- Order on the page: `Index` is a counter per newspaper (`News.AssignArticleIndex`: the paper's highest + 1);
  `EntityDataManager.NewsData` is sorted by it, highest first (`OrderByDescending`, ties in database order), and the
  panel lists the turn's articles in that order, so the newest is on top. An article published by its variable only
  (most of the game's: `News_Turn04_V_... = true;` in a decision's end instruction) keeps `Index` -1 until
  `News.SortByIndex` numbers the turn's enabled articles, which the game calls only in
  `NewsPanel.OnNewsCategoryChanged`, after `NewsPanel.Setup` has built the list: such an article showed at the
  bottom. The runtime calls `News.SortByIndex` before `Setup` (runtime/NewsOrder.cs; `Setup` runs after every story
  fragment, through `Panels.UpdatePanels`), so every article is numbered right after the fragment that published it.
- `NewsCategoryData` (8): a newspaper: logo and button image keys, `IsNewspaperDisabledCondition`. The panel builds a
  toggle per newspaper (`NewsPanel.CreateNewsCategoryToggle`). Data only: yes; a new newspaper needs images (reuse
  existing keys, or the image hook).
- Reports (`ReportData`, 2620: `Title`, `Description`, `TurnNo`, `TypeString` Default or Letter, `IsEnabledVariable`,
  token) and journal entries (`JournalEntryData`, 2449) work the same way through `EnableReport`, `AddReport`,
  `EnableJournalEntry`. Data only: yes.

### 4.5 Map tokens and the map

- `MapTokenData` (127): `MapTokenProperties` (`Type` Location, City, Country, Event; `Title`, `Subtitle`,
  `ImagePath`, `SoundEffect`, `IsTokenEnabled`), description, demographics (ethnicity and religion data), status effects
  (`StatusEffects`, `ConditionalStatusEffectGroups`), country details (capital, language, leader, government,
  `Relations`, flag/banner/backdrop/avatar images, colour, `MilitaryStrengthConditions[]` with Weak, Equivalent, Strong,
  Overwhelming) and population/economy (GDP, rank, population).
- **Placement is not data.** A token on the map is a scene `Token` component whose `tokenDataEntityName` names the
  `MapTokenData`; the scene's list is `Managers.tokens`, walked by `TokenManager.SetupAllTokens`. A new `MapTokenData`
  therefore has no place on the map. Existing tokens can be re-texted, toggled (`EnableToken`/`DisableToken`) and reused
  as the `AssignedToken` of new fragments, which covers most mods. Bridge: before `SetupAllTokens`, clone an existing
  `Token` of the same type, set its entity name and a world position from a kit file, add it to `Managers.tokens`.
- `TokenStatusEffectData` (285): `Title`, `Subtitle`, `ImagePath`, `ImageColorString` (Default, GreenPositive,
  OrangeMild, RedNegative, Blue, Maroon, Cyan, Brown), `StartingTurn`/`EndingTurn`, `ProgressPercentage`, Lua on add,
  remove and progress completed, `CodexEntryTitle`. Used by `AddTokenStatus`, `ScheduleProgress`, `UpdateProgress`, ….
  `ConditionalTokenStatusEffectGroupData` (21): `StatusEffectConditions` (status + condition), re-evaluated by
  `Tokens.EvaluateConditionalStatusEffectGroups`. Data only: yes.
- `MapSegmentData` (16): a coloured, textured overlay region (colour, outline, opacity, texture key, tiling, offset,
  rotation, `FocusTokenOnClick`). Regions are found by matching a mask texture's pixel colour
  (`MapOverlayRaycaster.cachedMapSegmentData` keyed by colour), so only existing regions can be restyled or toggled
  (`EnableMapSegment`). `MapLayerData` (27): `Condition` + `AssignedStoryPack`, switching a `MapLayer` object already in
  the map prefab (`MapLayerManager.Setup` finds them in the scene). Both: restyle and re-condition existing ones only.

### 4.6 Resources and the economy

- Resources are integer variables (Rizia: `RiziaDLC.Resources_*` for authority, budget, energy, and the military
  resources). The HUD shows them through `HUDPanelData` (per pack, `HUDSlots` = `HUDStatData` or `HUDTextStatData` names;
  `AddHUDSlot`/`RemoveHUDSlot` at run time).
- `HUDStatData` (15): `Title`, `ImagePath`, `StatVariable`, min/max (`HasMinValue`, `MinValue` as a variable name, same for
  max), `IsStatValueColored`, `Modifiers` (list of `HUDPeriodicStatModifierData`), `ModifiersTotalVariable`.
- `HUDPeriodicStatModifierData` (134): `Variable` (the per-turn amount), `Condition` (active when true), `Description`
  (with a `{0}` slot for the amount). `Hud.AddStatModifiersToStatsOnTurnEnd` sums the active ones into the stat. This is the
  "income and upkeep" mechanic (a decree's "per turn" cost is a modifier switched on by its enact instruction).
- `ConditionalInstructionData`: rows of (`Condition`, `Instruction`), run at each step end (`CheckPerStep`, from
  `GameFlow.EndStep`), at turn end (`CheckPerTurn`), at a set turn and step, per story fragment, or by
  `EvaluateConditionalInstruction(name)`. `IsOneTime` marks the item done the first time it is checked, whether or not
  a row's condition held (`ConditionalInstructionHelper.Evaluate`, checked in game), so "once, when X comes true" needs
  `IsOneTime: false` and a guard variable in the condition (the kit uses the news or report flag the row sets).
- `HUDTextStatData` (2): a value mapped to five words, computed by a `ConditionalInstructionData`. `GraphPanelData` (2):
  a history graph of one variable with a danger threshold. `HUDPortraitStatData` (1): a tiered portrait stat.
- Data only: yes. A new modifier on an existing stat is a new item plus `$append` to that stat's `Modifiers`.

### 4.7 Diplomacy and foreign relations

- A country is a `MapTokenData` of type Country (4.5). Its relation is `CountryDetailsProperties.Relations` (Hostile,
  Unfriendly, Neutral, Friendly, Allied, AtWar), changed by `UpdateCountryRelationship(token, value)` and saved as an
  entity update. Rizia keeps boolean mirrors (`RiziaDLC.CountryRelation_<Country>_<Level>`) and recalculates relations
  each story fragment in `ConditionalInstructionData` items (`Relations_<Country>`, `CheckPerStoryFragment`), from
  numeric "negotiating power" style variables. Other `TokenInformationPanel` functions update GDP rank, population,
  capital, leader, language, government, and city details.
- The player's own country: `CountryDetailsPanelData` (2) with demographics (`CountryDetailsDemographicData`, graph type
  ManualDataValues, TotalEthnicity, TotalReligion, PopulationPerRegion, GDPPerRegion) and status effects
  (`AddPlayerCountryStatus`, `UpdatePlayerCountryGovernment`, `UpdateDemographicsValue`).
- Diplomatic effects are situations and policies in the Diplomacy category, reports (country reports), and decisions.
- Data only: yes, for countries that already have a token (see 4.5 for new ones).

### 4.8 Character relations

- There is no relationship entity. Relations are variables (`<Set>.Relations_<Name>_<Fact>`, mostly booleans, a few
  integer "opinion" values) read by dialogue.
- What the UI shows is data: `CharacterData` (144: name, title, colour, portrait key, `IsPlayer`, `NoCodexEntry`);
  the connections panel (`ConnectionsPanelData` pages: `AdvisorsPageData`, `FactionsPageData`, `CompositionPageData`;
  `ConnectionPositionData` slots, `ConnectionData` people, `FactionData`, `CompositionData` seat charts;
  `AssignConnection`, `AssignComposition`, `IsConnectionAssigned`); the end compass (`CompassData`,
  `CompassCharacterData` grid positions, `CompassTitleData`, `CompassConfigurationData`); character details sections
  (`CharacterDetailsSectionData`, conditional values); decree approvals (4.2).
- Data only: yes. A "relationship" content type in the kit would be a convention: an integer variable per character pair,
  threshold booleans, optional connection-panel entries.

### 4.9 Endings and epilogues

- Endings are ordinary story fragments (mostly conversations) in the last turn, made mutually exclusive by their
  `StoryFragmentCondition` (Sordland turn 11 step 1 has seven). When the schedule runs out, `GameFlow.EvaluateCurrentStep`
  raises `onStoryEnded` → `GameFlowManager.OnStoryEnded` → `EndGameCoroutine` → `GameFlow.EndStory` →
  `PrologueEpiloguePanel.SetupEpilogue`, which plays the pack's `StoryPackConfigurationProperties.EpilogueConversation`
  (a dialogue path; slides come from `PrologueImage(key)` and `AdvanceTimeline()` in its instructions), then
  `SummaryPanel`.
- The summary screen: `SummaryData` (per pack: title, `Segments`), `SummarySegmentData` (`SegmentConditions[]` text +
  condition, `DefaultSegmentText`), plus the compass, character details and `TimelineData`/`TimelineElementData` (year +
  label).
- Data only: yes: new ending fragments, epilogue branches inside the epilogue dialogue (patching the vanilla epilogue
  flow), summary segments via `$append` on `Segments`. New slide images need the image hook.

### 4.10 Achievements

`ConditionalAchievementData` (23, condition only), `achievementsConfig` (store rewards), `CollectionItemData`
(collectibles tied to achievement ids), Lua `UnlockAchievement`/`UnlockSteamAchievement`/`EnableCollectionItem`. The kit
leaves all of these alone and should refuse mod items in these files.

## 5. Things every content form needs

- **Enums are closed.** The string fields listed above only accept the C# enum names; the editor should offer them as
  fixed choices.
- **Images and audio are Addressables keys** (`AssetLoader.IMAGES_ROOT`, `AUDIO_ROOT`). Forms can pick from the keys the
  game already has; mod images need the image hook.
- **State that changes at run time** (`IsDone`, `IsEnacted`, `IsFinished`, relations, token info) is saved as
  `entityUpdates` by `NameInDatabase`, so new items save and load like vanilla ones.
- **Lua and variables:** every condition and instruction is the articy-style expression language; mod variables need
  their variable set listed in the pack's `VariableSets` (see `veins-notes.md`).

## 6. Summary table

| Content type | Data-driven | What the runtime would add | Form: fields a writer fills in |
|---|---|---|---|
| Narrative war (Rumburg style) | yes | nothing | war variable, declaration fragment, outcome fragments with conditions, map event token, situations |
| War operation on the existing map | partly (story layer yes, board no) | operation registry (hook 1), per-operation config (hook 4) | name, phases, start condition, finish-early condition, result variable and logic, win/lose reports, included tiles, tile setup (owner, fort, flags), enemy and city tokens per condition, supply lines |
| War phase | yes (on an existing operation); partly (new events) | operation registry for phase events | operation, hub title/subtitle, map token, condition, end instruction, schedule slot, timed events (turn → fragment) |
| War events (mid-war scenes) | partly | operation registry | trigger (phase+turn, tile captured, battle starts, unit action), tile, condition, one-time, fragment or Lua |
| Unit type / city | no | unit-type loader (hook 2) | base unit, name, description, class, stats, flags, cost, variable names, trainable, icon |
| Objective | no | objective injection (hook 3) | name, description, tile, Lua on start and complete |
| New war map region | no | tile builder (hook 5), images | tile grid image, terrain, adjacency, sea/shore, camera bounds |
| Army production | partly | add mod units to the panel list | (part of the unit form: trainable, costs) |
| Decision | yes | nothing | title, description, hub texts, options (text, condition, effect), token, condition, schedule slot, end instruction |
| Paged decision panel | yes | nothing | title, description, pages (multiple choice or carousel), options, bar and counter, min/max picks, what opens after |
| Decree | yes | nothing (editor generates approvals) | title, description, category, panel, cost text, availability, blocking errors, effect, councillor reactions, hidden-until |
| Policy / situation | yes | nothing | title, description, category, severity, variable that shows it |
| Bill | yes | nothing | title, description, hub texts, sign effect, veto effect, veto-disabled condition, token, schedule slot |
| News article / report / journal | yes | nothing | title, text, newspaper (or report type), variable, enabled by (fragment, Lua) |
| Newspaper | yes (images partly) | image hook for new logos | name, logo and button images, disabled condition |
| Map token (existing place) | yes | nothing | reuse token, title, subtitle, description, status effects |
| Map token (new place) | partly | token placement (clone + position) | type, title, subtitle, image, position, enabled |
| Token status effect | yes | nothing | title, subtitle, icon, colour, turns, progress, Lua on add/remove/complete |
| Map segment / layer | partly (existing only) | mask and prefab editing (out of scope) | restyle: colour, texture, opacity; condition |
| Resource / HUD stat | yes | nothing | title, icon, variable, min/max, colour, per-turn modifiers (variable, condition, description) |
| Diplomacy (country, relations) | yes for existing countries | token placement for new ones | country token, relation thresholds → relation level, details fields, status effects, country reports |
| Character relation | yes (convention) | nothing | characters, opinion variable, thresholds, connection-panel entry |
| Ending / epilogue / summary | yes (images partly) | image hook for slides | ending fragment + condition, epilogue lines and slides, summary segment texts with conditions, timeline entries |
| Achievement | no (left alone) | nothing; refuse mod items | none |

## 7. What the M4 bridges found (Suzerain 4.0)

- **Pictures.** Every picture goes through `AssetLoader.LoadAsset<T>(string key, FileExtension ext)`. It is a generic
  method whose reference-type instantiations share one native body in IL2CPP, so Harmony can't patch it per type; the
  runtime hooks the shared body natively (`AssetHook`, the same hook that serves mod unit types) and answers keys that
  start with `mod:` with a `Sprite` (or `Texture2D`, told apart by the method pointer of the instantiation) built from
  the mod's PNG with `ImageConversion.LoadImage` and `Sprite.Create`, marked `DontUnloadUnusedAsset` and cached. The
  callers (news, newspaper logos and buttons, `TokenInformationPanel.SetupEventImage`, unit panels) never notice.
- **News pictures.** `NewsData` has no picture field; the article template (`TemplateNewsArticle`) has a
  `newsDescriptionContainer` (a `VerticalLayoutGroup` with a `ContentSizeFitter`, about 700 px wide) holding the
  `News Description` text. A postfix on `TemplateNewsArticle.Setup` adds an `Image` with a `LayoutElement` as the
  container's first child, as wide as the text and at most 0.6 times as tall as wide (taller pictures keep their
  aspect and are letterboxed by `preserveAspect`). The panel shows only `News.OfThisTurn`, per newspaper toggle; the
  mod's newspaper gets its own toggle from its `NewsCategoryData` (logo 1600x285, buttons 220x74).
- **New map places.** A place on the map is a scene `Token` whose `tokenDataEntityName` names its `MapTokenData`; the
  list is the serialized `Managers.tokens`. A prefix on `TokenManager.SetupAllTokens` clones the base place's token
  object, renames it, offsets it (`east` is +x, `north` is +z in world units; Havas sits near (0.51, 0.33), its nearest cities 0.05 to 0.1 away) and adds it to
  the list; `Token.Setup` then treats it like the game's own (enable state, selection, the fragments assigned to it,
  `TokenInformationPanel`). Saves keep only `MapTokenData` state by name, so nothing extra is saved.
- **War maps.** The war table is one prefab (`Map_…` root under `MapManager.CurrentlyLoadedMap.mapGameObject`):
  `Pales Map_1…6` picture panels, `PalesReferenceMap`, and `Tile Map` with one `WarTile` per tile. Each tile is a quad
  whose material reads `_Tile_Texture`, a mask: A = coverage, B = 0 inside a band around the tile (255 outside),
  G = 255 minus the inner distance, R the same or 255 (from the 3.1 export tool: at 512 px, dilate 30, erode 24, blur
  10; the quad is centred on the deepest interior point with side 1.55 times its farthest outline point).
  `WarTileRaycaster.HoverRaycast` raycasts all tile colliders and keeps the hit whose mask alpha at the hit UV is set,
  so overlapping quads work as long as the masks are right. `WarTileManager`'s setup coroutine (hooked on its
  `MoveNext`, state 0, as IL2CPP inlines `Setup`) collects `FindObjectsOfType<WarTile>()` (active only): hiding
  `Tile Map` and adding copies of one `WarTile` (named `Tile_<name>`, `adjacentWarTiles` relinked, a mask drawn from the
  outline) replaces the board. The table root (`Map_Rizia_PalesWar`) is turned (90, 8.86, 0) and scaled 0.695; the six
  panels and the tiles are unit quads (the panels 0.666 in the root, the tiles 0.122 under a `Tile Map` scaled 1.265,
  so 0.154 in the root), the sheet spans x -0.5 to 1.5 and y -0.65 to 0.68 in the root. Measure in the root's space
  from mesh bounds, not world boxes (the turn inflates those by about 30%). Pales land tiles have a median size
  (square root of the area) of 0.058 root units; a mod map is drawn so its median land tile is 1.5 times that, capped at
  the sheet. The picture is a copy of `Pales Map_1` with its large texture slots swapped and their tiling reset.
  `SetupWarFragmentCoroutine` ends with `CameraManager.GoToWarMapCenter(operation.transform)`; even for the game's own
  operations the deployment view opens at the west edge of the table, so for a mod map a postfix sends the camera to
  the middle tile the way the game's `WarTileManager.LookAtTile` does it: `GoToWarTileCentered(tile)` makes the map
  scroller follow the tile (`MapScroller.GoToTarget`; while it has a target, its `LateUpdate` puts it on the target and
  skips keys, drag and edge scrolling), and `GoToWarTileCentered(null)` right after lets it go. The game always pairs
  the two calls (`LookAtTile`, `WarTokenManager.MoveCameraToTile`, `SetupWarEventStoryFragment`; tokens:
  `GoToTokenCentered` twice in the token cycling); 2.0.0 made only the first, and the camera stayed on the tile through
  the deployment. The war map's `MapConfiguration.bounds` are what the camera may look at
  (`MapScroller.SetBounds` adds the camera's own offset); the war camera stands 0.82 high looking (0.27, -0.77, 0.58).
  The game's bounds (centre (1.87, 0.21), size (1.10, 0.60)) lie inside the turned Pales sheet with margins of 0.094
  (west), 0.036 (east), 0.005 (near) and 0.096 (far); a mod map keeps the same margins inside its picture's camera box
  (`WarMapKit.CameraBounds`; the outer box of the turned picture's corners lets the view slide off it). Camera input
  gates (`MapScroller.GetMovementType`): a touch, then the right mouse button held with
  `GameManager.IsCurrentInputMouseKeyboard` (drag: `ClickDragMovement` keeps the point pressed under the pointer by
  moving the virtual camera, `SetVirtualCameraDiffPosition`, not the scroller), then the pointer within
  `screenBorderPercentage` of an edge (edge scrolling, not while the camera manager's `IsPausedRendering`), then the Move
  action's axis (`SuzerainControls`: W/A/S/D and the gamepad's right stick, not the arrows); the wheel zooms by the sign
  of `Mouse.scroll.y`. All but
  touch stop while `CameraManager.IsBlockedByUi` (startup, a follow-up transition, a camera-blocking panel showing,
  the pointer over UI, the fade, the save picture, the centre panel hiding).
  The war index is not rewritten while a mod map is on the table.

## 8. Not verified yet

- An extra phase appended to a vanilla operation resuming correctly (expected from `SetupFromSaveData`, untested).
- Whether the war managers and operations are a scene instance of the operations container prefab or placed directly in
  the Rizia scene (both give the same `Managers.operations` list).
- How the Sordland war environment variant is switched on.
- The exact place `WarObjectiveManager` stores the loaded objectives before `Setup` (the `Awake` callback), which decides
  where hook 3 goes.
