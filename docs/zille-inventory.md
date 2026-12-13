# The Zille War: feature inventory (input for the kit's content types)

Source: `~/Desktop/Projects/suzerain/zille-war` at commit `829b13b` (mod version 1.5.0, built for Suzerain 3.1.0.1.175 on
MelonLoader 0.7.3 and the Suzerain Modding Kit 2.4, "SMK"). All 114 files in `ZilleWar/*.cs` were read in full (46,851 lines),
together with `README.md`, `docs/*.md`, the map data in `assets/UserData/ZilleWar/map/` and the git history. Written
2026-12-13. Paths below are relative to `zille-war/ZilleWar/` unless they say otherwise.

How to read this. Section 1 describes the mod as a player meets it. Section 2 is a short sketch of how the mod runs on 3.1,
which the entries refer to. Section 3 is the catalogue, one entry per mechanic or content kind. Each entry gives *what it
does*, *how it's built*, *content vs mechanism*, *the abstraction* (the form fields a user would fill in) and *vanilla
reuse*. Sections 4 to 6 cover dependencies, sizes and open questions, and section 7 lists the design risks for the kit.

Terms used throughout:

- **Step / turn**: the game's story schedule (`_GameFlow`: turns, each with numbered steps of story fragments).
- **Fragment**: a story fragment (conversation, decision, bill, war fragment) shown on a map token.
- **Expresso / Lua**: 3.1 had two condition languages. Expresso (articy-style `X == true && ...`) is used on entities: fragment
  conditions, decree `IsEnabled`, conditional instructions. Lua (`Variable["X"] == true`) is used in dialogue nodes. 4.0
  has one articy-style language that the engine converts to MoonSharp Lua (see `veins-notes.md`).
- **Recompute row**: a (condition, instruction) row added to one of vanilla's `ConditionalInstructionData` entries. Vanilla
  recomputes perception, House opinion, living standards, power projection, Wehlen relations and more from scratch after
  every fragment, so any lasting effect on those stats must be a row; a one-off `+= 1` is erased.
- **Outcome**: the war's state, as every module classifies it: Peace (never declared), Ongoing, Liberated, Divided
  (war over, Zille city held), Lost (war over, Zille city not held), with Ceasefire (the King sought it) as a sub-case of
  Divided/Lost and TwoWars (the Pales war at the same time) as a modifier.

---

## 1. Player's-eye overview

**Before the war (Turns 1 to 4).** In any Rizia game the mod adds 22 Royal Decrees (19 economy, trade, welfare, order and
religion decrees, plus 3 military reforms that each add one war action point) and rebalances about 35 vanilla decrees. Peace
games are otherwise vanilla.

**Two roads to war (Turn 4).**

- *At the Alliance of Nations* in Konstantium: when Smolak invokes the Threat Mitigation Protocol to delay Zille's return, and
  the King has accused Wehlen, a new choice "Answer Wehlen with war" appears. It leads to a long scene: the declaration, the
  uproar, Smolak's reply (which throws the King's Turn 3 and 4 choices back at him), the delegations (Alvarez, Hegel, who
  announces a Valgslandian/CSP embargo, Azmal, Reinhart), Saltana in the corridor, a Lespian note (keep or burn), the press, the
  car ride with Laurento, and calls from the Queen Mother and a cable from Queen Beatrice. Back home, family and staff ask why
  they heard it from the podium ("Home from Konstantium").
- *From the balcony*: if he held back at the AN, the evening scene "After Konstantium" with Laurento, Lucita and Hugo offers
  war or peace (a soft reply to Smolak makes war a harder reversal). War leads to a balcony speech built like vanilla's Pales
  war speech: topic and address hubs, an impact score, a crowd that reacts to the last line, and a declaration line.
- Choosing peace keeps the game vanilla (apart from the decrees).

**Mobilization.** The next step brings a press package: three stories in each of the three papers (Royal Herald, Geopolitico,
Voice of Rizia), ten home reports on city tokens and fourteen foreign reports on country tokens, each varying with how and where
the war was declared, the press answer, Lespia's stance, Rumburg's oil embargo, Su Omina and more. Wehlen turns At War on the
map; Valgsland turns hostile; the embargo appears as a HUD budget line.

**Operation Northern Crown: one operation, three phases.** Phase I on Turn 4 (aim: Zille city and its harbor), Phase II on
Turn 5 (Auremina and its gold mines), Phase III on Turn 6 (the ports of Isor and Nanta). The order is fixed; a phase that misses
its aim is a setback and the next phase goes for the same aim. Each turn of the war:

1. **Phone calls** come in before the council: Queen Beatrice (Rumburg's oil embargo, a war credit, BFF raids, Bludish
   fighters, with a patience meter that runs out), Prime Minister Alvarez (the price of closing the Strait of Kreleck: gas, a
   Caleqabiz lease or an escort fee; the Meftiem vote; later invoices), and up to two of Hegel (a cable, then an escalating
   call), Smolak (a ceasefire offer), Saltana (an unmarked fighter squadron) and the consulate files (proof that Lespia was
   behind the Zille bombing, found once Zille city is taken).
2. **The War Council** ("Briefing on the Liberation of Zille", later "Phase II Briefing"): the generals report the last phase
   city by city, assess the plan, and the King chooses to push, hold a month (only before the last phase) or seek a ceasefire.
   The intelligence read-out gives the garrison's strength tier and the reinforcements landed across the strait. One rotating
   matter (morale, supply, reinforcements, rest), a briefing hub of questions, the objective, and the war plan: chosen once at
   the first council from six approaches unlocked by the units the King has (direct, feint, armored thrust, landing, airborne,
   mountaineers), then adapted per objective. Naval orders for the strait (strait, coast, home, submarines), a surprise
   (the Bludish massacre, Lespian cameras, a defector), recalling the Aureus squadron, an artillery barrage, and command:
   direct it on the war map or delegate to the General Staff.
3. **The war table**: a new Zille war map, the size of the Pales one (99 land tiles, 35 sea tiles, 12 towns), fought tile by
   tile with the game's own war engine. The army stays where it stood between phases; Wehlen lands reinforcements between
   phases; mountains slow everyone but mountaineers; Wehlen's garrison size and makeup follow a hidden strength meter that the
   supply war lowers. Capturing or losing a city pops a decision with two options (16 events in all).
   If delegated, the phase is resolved off the map by a formula and filed as a General Staff dispatch.
4. **After the phase**: a generated after-action report (the operation's result report), three papers' coverage, a serial
   war correspondent (Mark Farus), home and foreign reports.

**Supply war.** Six levers lower Wehlen's hidden strength: Rumburg's oil embargo, BFF raids, the Royal Navy on the strait,
submarine patrols, Lespia closing the strait (plus one-off intel, gifts and defectors). Each has a cost: budget, energy, ships,
authority, standing with Valgsland or Sordland, or a per-turn HUD line. Refusing Smolak, defying Hegel or Lespian fuel for the
Wehzek convoys raise it.

**The home front.** Sixteen wartime decrees (reserves, censorship, merchant fleet, fuel rationing, deserter safe conduct, protect
or intern Wehzeks, war loan, seize Wehzek assets, war footing, a Zillean Legion, price controls...). About 30 HUD lines (war
spending, occupation, weariness, two fronts, Lespian fees, Rumburg repayment, embargo) and 8 Overview situation cards.
Family, ministers and rivals react in vanilla scenes from Turn 4 to the epilogue (about 120 vanilla conversations touched).

**Endings.** The war ends after Phase III, early when every objective is taken, by a ceasefire (accepted from Smolak or sought at
the council), or by force at Turn 6 step 6:

- **Liberated** (all of Zille): +6 public opinion, +5 power projection, Zille returns through vanilla's return pipeline, a
  victory parade in Zille the turn after the treaty.
- **Divided** (armistice with Zille city held): +2 opinion, a quieter homecoming in Zille city, a divided Zille on the national map.
- **Lost**: -3 opinion, occupied Rizian border towns may stay occupied.

**Peace talks** open the turn after the war ends, on the game's own negotiation panel: the Treaty of Kreleck after a victory
(10 pages of terms: renunciation, reparations, Auremina gold, a disarmed strait, the isles of Rotsla and Wals...), the Mave
Nortus Treaty after an armistice, the Terms of Wraclawitz after a defeat. Leverage comes from the outcome, Rumburg, Valgsland,
the Pales war, decrees and threats (a landing, Derdian missiles, Rumburgian nerve agent). Smolak refuses a draft below zero
leverage: trim terms, threaten, or walk away. The signed treaty moves towns, sets per-turn reparations and oil, and feeds
Turns 8 to 10, the end-of-game summary (Zille War statistics), the epilogue (the "Restorer" title) and the credits.

**Foreign reactions.** Valgsland is hostile through the war and votes for sanctions; Lespia keeps books (a broken Meftiem promise
or refused offers bring lax strait patrols or Lespian fuel for Wehlen); Rumburg's patience runs out; Arcasia, United Contana,
Derdia, Morella, Pales, Sordland and others issue statements; the Turn 8 AN session holds a computed roll-call vote; the Turn 6
House election counts the war. The national map shows occupied towns, a divided Zille in Brenas or Crown colours, the front line
badge, and the returned isles.

Note: `docs/campaign-design.md` (v2) describes an earlier plan (entry on Turns 8 to 9, a player-chosen objective order, up to
four operations). The code implements Turn 4 entry, a fixed order and three phases; the code is authoritative here.

---

## 2. How the mod runs on 3.1 (the machinery the entries refer to)

- **Init** (`Core.cs:14-58`): about 30 module `Register()` calls, each isolated in try/catch. Conversation injections must be
  registered here (SMK applies them lazily when a conversation opens).
- **Per step** (`WarFlow.cs:32-111`), on SMK's `Events.OnEvaluateStep` (a postfix of `GameFlowManager.EvaluateCurrentStep`):
  news reinstall, war flags, decrees, vanilla edits, Lua lint, turn modules, world systems, sweeps, audits, strategic map,
  finish, news order; then war state, operation reports, war end, victory parade, mobilization, supply calls, War Council,
  scheduler flush. Several modules also hook `Events.OnEvaluateStep` directly.
- **Prefixes on `EvaluateCurrentStep`** do what must happen before the game decides the step is over: `Scheduler.Flush` and
  `WarCouncil.TryOpenWarTable` (`Scheduler.cs:275`), the Turn 4 scenes (`DeclarationSpeech.cs:662`), `Vanilla.ApplyEntities`
  (`Vanilla.cs:848`), new-game reset (`NewGameReset.cs:76`).
- **Content is added at runtime** into `EntityDataManager` lists (decrees, news, reports, codex, HUD lines, situations,
  policies, paged decision panels, operations, war fragments, token status effects) and re-added after every entity reload
  (`EntityReload.cs`). Fragments are added to the running step with `GameState.AddCustomStoryFragment`, not placed in the
  schedule. Vanilla entities are edited in memory every step, with originals cached and restored.
- **Dialogue** is written in C# through an in-house builder (`Talk.cs`) over SMK's `ConversationInjection`, addressed by
  conversation title plus Pixel Crushers integer entry ids.
- **State** lives in about 600 registered `ZilleWar.*` variables (SMK saves them in `moddingkit/<save>.json`, outside the game
  save), with lists encoded as strings (`"P:1,2|E:40"`, `"Harbor:won;Ports:lost"`).

---

## 3. Feature catalogue

Each entry: **What** (player view), **Built** (files, APIs, patches, variables), **Content / mechanism**, **Abstraction**
(form fields), **Vanilla reuse**.

### F1. War declaration and the roads to war

**What.** Two routes on Turn 4 (section 1): a branch injected into the vanilla AN session, and an evening decision scene plus a
balcony speech. Both run the same declaration script. A homecoming scene follows the AN route.

**Built.**
- `AnDeclaration.cs` (486): one `ConversationInjection` on `Rizia/Turn 4/FPnT_ANSouthMerkopa`. The war choice is gated
  (`HookMode.ConditionGated`) off three vanilla entries (`:22-25`, articy ids `0x0100005200014325` etc.); about 90 nodes; rejoins
  vanilla at `[815]` (`:441`). `DeclarationScript(how)` (`:55-62`) sets `ZilleWar.War_Declared`, `War_DeclaredTurn=4`,
  `War_Active`, `War_DeclaredHow` ("an"/"speech"), Wehlen relation flags `RiziaDLC.CountryRelation_Wehlen_*`, calls Lua
  `UpdateCountryRelationship("Rizia_Country_Wehlen","AtWar")`, plus `EarlyBookkeeping.DeclarationLua`. Choice variables:
  `AN_PressStatement`, `AN_LespianNote`, `AN_RumburgCable`, `AN_AlvarezStance`, `AN_LaurentoCar`. Lines are conditioned on about
  15 vanilla flags (the King's Turn 3/4 choices, Pales gas deals, MITZ stance, envoys). Music via Lua `PlayLoopedMusic`, sound via
  `PlaySoundEffect`. Sets the three vanilla AN news flags directly (`:420-423`).
- `AnDiagnostics.cs` (143): appends Lua to 7 vanilla entries to record the King's reply (`ZilleWar.AN_Reply`: understood, private,
  benefit, alvarez, accused, heldback); checks at panel open that the injected node is linked.
- `DeclarationSpeech.cs` (677): fragments `ZilleWar.Pre_EarlyCouncil_T4_RoadToWar` and `..._BalconySpeech`, offered from a
  Harmony prefix on `GameFlowManager.EvaluateCurrentStep` (`:126-165`, `:662-677`) so they play in Turn 4 step 6, before the
  winery. Soft vs hard reply classification. Speech: impact counter `ZilleWar.T4_WarSpeech_Impact`, "struck" flag, topic hub
  (at least 2), address hub (at least 1), conclusion tiers at 7/5/3, battle cries; 67 lines, 67 choices.
- `AnHomecoming.cs` (129): fragment `ZilleWar.Pre_EarlyCouncil_T4_Homecoming`; skipped on the balcony route or once the vanilla
  winery is done.
- `EarlyBookkeeping.cs` (361): `DeclarationLua` ends what the declaration ends in vanilla bookkeeping (Wehlen trade deal,
  Intermerkopum, envoys, the 1927 agreement), guarded by `E_DeclarationBookkept`; also the Su Omina funding decision rewrites.

**Content / mechanism.** About 85% content (two long scenes and one branch), 15% mechanism (offer timing, the declare action,
reply recording).

**Abstraction.**
- *WarTrigger*: war id; one or more *entry routes*, each = {type: inject-into-vanilla-conversation (target, anchors, condition) |
  new scene (turn, step window, after/before fragments, condition)}; route id recorded in a variable; on-declare effects
  (relation to AtWar, flags, vanilla bookkeeping script); "peace keeps vanilla" switch.
- *Speech* (a first-class type; vanilla's Turn 6 Pales speech has the same shape): impact variable; topic hubs {label, once,
  condition, choices {text, impact delta, effects}}, minimum topics; address hubs; tiered conclusion by impact thresholds; crowd
  reaction by last-choice "struck" flag or threshold; closing action (e.g. declare).
- *RecordChoice*: in vanilla conversation C at node N, set variable V to value X.

**Vanilla reuse.** Injects into vanilla AN scene; copies vanilla speech structure (c372-374); uses vanilla relation function and
music/sound commands.

### F2. War state, outcome vocabulary and the relation lock

**What.** Wehlen stays At War on the map for the whole war; everything else in the game asks "is there a war, and how did it
end?".

**Built.**
- `WarFlags.cs` (87): bool flags `War_Declared`, `War_Active`, `War_Over`, `War_Zille_Liberated`, `War_Zille_Defeated`,
  `War_Zille_Ceasefire`, `ZilleCity_Held`, `TwoWars`, `<Town>_Occupied` (Mave Nortus, Dapalle, Balle, Jales); recomputed by
  `Sync()` each step; nil seeded to false through raw Lua; Expresso (`X()`) and Lua (`L()`) string builders. Clears
  `RiziaDLC.Situation_Diplomacy_AN_ThreatMitigationProtocol` once declared.
- `WarFlow.AtWar` (`WarFlow.cs:30`): declared and not liberated, defeated or ceasefire.
- `WarState.cs` (152): inserts an at-war row first and last in vanilla's `Relations_Wehlen` conditional instruction
  (`:62-95`); Harmony prefix on `TokenInformationPanel.UpdateCountryRelationship` forces "AtWar" for Wehlen while active
  (`:99-111`); resets the mirror on load (patch on `PersistenceManager.LoadSaveFile/LoadLastCheckpoint/CreateNewCampaign`).
- `LateState.cs` (722): after the war, applies the outcome to vanilla (`ZilleReturn_Success`, `ZilleOwnership_*`, map change,
  referendum flags, ZLLA, Wehlen power clamped to -6/-3, a second Harmony prefix on `UpdateCountryRelationship` keeping Wehlen
  Hostile/Unfriendly), writes `Late_OutcomeApplied`, the summary rows and the Restorer title.
- Five parallel classifier vocabularies exist: `WarFlags`, `SweepEarlyKit` (strings active/won/defeated/ceasefire/divided),
  `LateKit` (`LK.Ongoing/Lib/Part/Lost/Ceasefire/BorderTreaty`), `AuditT6`/`AuditT45`, `EarlyT7` (`Act/Lib/Part/Lost/Two/
  KingCf/ZilleOnly`), plus `Front.Kind` per phase (F11).

**Content / mechanism.** Almost all mechanism; the content is which vanilla flags an outcome sets.

**Abstraction.**
- *War outcome state* provided by the runtime for every war: `Peace | Ongoing | Liberated | Divided | Lost`, sub-flags
  `Ceasefire`, `ByTreaty(kind)`, modifiers `ConcurrentWith(otherWar)`, plus per-place "held/occupied" flags; available to every
  condition as named predicates (e.g. `war.zille.outcome == Divided`), with a picker in the editor.
- *Relation lock*: country, relation while active, relation floor after the war (by outcome), release condition.
- *OutcomeApplication*: per outcome, vanilla variables to set once when the war ends (e.g. the return pipeline flags).

**Vanilla reuse.** Vanilla country-relation system and its recompute entry; vanilla Zille return pipeline variables.

### F3. War / campaign definition: operation, phases, objectives

**What.** One operation ("Operation Northern Crown") in three phases tied to turns; fixed objective order; win, setback,
liberation, armistice, defeat and force-end rules; casualties per phase.

**Built.** `ZilleCampaign.cs` (532):
- Objectives (`:48-56`): Harbor (Zille), Wall (Auremina), Ports (Isor, Nanta), each {codename, target, aim text, towns[]};
  `Sequence` Harbor, Wall, Ports (`:82`). `PhaseForTurn(turn) = clamp(turn-3, 1, 3)` (`:66`). `MaxOperations = 4`.
- State variables (`:25-36`): `State_Owners` ("P:tiles held in Zille|E:Rizian tiles Wehlen holds"), `State_OperationsDone`,
  `State_CurrentOperation` ("k:Objective:phase"), `State_History` ("Harbor:won;..."), `State_OwnersAtStart`, `State_Phase`,
  `State_PhaseDone`; per offensive k: `Operation{k}_Won`, `_Partial`, `_Gained`, `_Lost`, `_Aim`, `_Gains`, `_Losses`,
  `_TotalEnemy_Dead`, `_TotalPlayer_Dead`, `_Staff`, `State_Phase{k}`, `State_Report{k}`; captured flags
  `War_Objective_Captured_<City>`; `War_Zille_Strength` (F6).
- `OnPhaseEnded` (`:407-531`): reads tile allegiance from `WarTileManager.allTiles` (or the auto-resolve result), books the
  phase, decides final/liberated (all objectives or Zille cleared; remaining garrisons, including those on Rizian soil,
  surrender), writes history, computes the after-action report (F11), opinion (F21), news (F23). Idempotent per phase.
- `ForceEnd` (`:231-239`), called by `WarFlow.cs:44-48` at Turn 6 step 6 or Turn 7: liberated if every city held, otherwise
  armistice on the line.
- `CedeTown` (`:319-336`): the treaty moves a town across the line.

**Content / mechanism.** Content: objective names, aims, towns, order, turn mapping, phase titles (about 40 lines). The rest
(about 90%) is a generic campaign state machine.

**Abstraction.** *War*: id, name, enemy country (token), region, owner variables; *Operation*: codename, title, phases[] {index,
turn (or turn window), title template}; *Objective*: id, codename, display target, aim text, towns[], order; rules: miss = retry
same objective | skip | lose; end conditions {all objectives, region cleared, last phase, own army gone, forced end at turn/step};
end classification {liberated if..., divided if <place> held, else lost}; liberation side effect (remaining enemy garrisons
surrender); casualty bookkeeping per phase; history. The runtime exposes the per-phase records to conditions and text.

**Vanilla reuse.** Modelled on vanilla Operation_1 "Golden Shield" (phases as war fragments of one operation); casualty variables
fed by the engine (`TotalEnemyDeadVariable`, `TotalPlayerDeadVariable`).

### F4. Operation build on the vanilla war engine

**What.** The war table opens with the Zille map, Wehlen's garrison, cities, front, deployment zone and supply lines built from
the actual state of the war.

**Built.** `ZilleOperation.cs` (844), `UnitTypes.cs` (112):
- `BuildNext` (`:58-186`) clones vanilla `Operation_1` (story `OperationData`), `WarFragment_1_1` (`WarFragmentData`) and the
  war-layer `WarOperation` as templates. Registers `OperationData` `Operation_Zille` (phases `WarFragment_Zille_1..3`, or a single
  `Operation_Zille_R<phase>` when set up fresh), with `IsOperationFinishedEarly` as an expresso over the captured flags and army
  totals (`:136`), empty `OperationStartCondition` (vanilla's needs 8 land units, `:133`), result/report/casualty variables. Adds
  to `EntityDataManager.operationData/OperationData/AllWarFragmentsData/warFragmentData/WarFragmentsData`. Hard-coded ids
  `0x5A111E...`.
- `BuildWarOperation` (`:188-344`): a new `WarOperationData` ScriptableObject: every tile as `WarTileData` (type, ground,
  starting allegiance from saved ownership, fort level, defence type, anti-air and coastal artillery tiles, deployment, border,
  shore), enemy tokens (garrison F6 and fleet), city tokens (cloned city unit types named per town, carrying the captured-flag
  variable, `UnitTypes.City`), supply lines, tile-allegiance events for every city (F12). Empty override/event lists. Added to
  `Managers.Instance.operations` on a `DontDestroyOnLoad` GameObject.
- `Plan` (`:485-659`): front (max 5), wall, deployment (all player land plus adjacent sea), supply lines (BFS from the rear through
  the nearest held city to each enemy city), airborne drop zone, landing waters.
- Council orders reshape the map: barrage removes wall forts and anti-air at the target; armor breaches the wall on the main road;
  mountaineers breach mountain wall tiles; coast silences coastal batteries and removes a ship; landing adds sea deployment
  tiles; airborne holds a drop zone (`:197-243`).
- Injection: `WarProbe.InjectWarFragment` adds the fragment to `GameFlowManager.currentStep.Fragments`, calls
  `EvaluateStoryFragment`, `EnableToken("Rizia_Event_Zille")` (the vanilla Zille event token).
- Unit types: picked from the vanilla operation and `WarConfiguration` (Infantry, Tank, Militia, ship `NavalUnit_MilitaryShip`,
  city templates) by name (`UnitTypes.cs:17-68`).

**Content / mechanism.** Mechanism (about 95%); content is the town list, which approach changes what, and numbers (front 5).

**Abstraction.** *OperationSetup*: template operation (or "none, build from map"); map (F5); owner state source (fresh from
region / carried over); deployment rule (held land + adjacent sea); front size; supply-line rule; city tokens {town, tile,
captured variable}; enemy unit types by role (infantry, armor, militia, ship); finish-early condition; start condition;
per-order modifiers {order id → map effect: remove forts on target, breach tiles, extra deployment tiles, drop zone, remove
batteries}. The engine-facing part should be a runtime service: "build a WarOperation from a declarative operation and the
current front".

**Vanilla reuse.** Full reuse of the vanilla war engine (tiles, tokens, turns, action points, supply, objectives, deployment
panel, result reports). Only the data is new.

### F5. The custom war map

**What.** A new map of Zille (six 4096-pixel panels), 134 tiles with neighbours, towns, mountains, forts, shores; the Pales table's
own props and blockades hidden.

**Built.**
- Data: `assets/UserData/ZilleWar/map/zille_tiles.json` (tiles {name, type Land/Sea, region zille/rizia/sea, neighbors[], shore,
  border, mountain, fort, town, defence City/Fort/KeyLocation, quad_center_uv, quad_size_uv, centroid_uv}; towns {name, side, role
  city/town/fort, capital, tile, uv}); `map_01..06.png`; `tiles/<name>.png` masks (134); `tiles_v1_map.json`,
  `tiles_v2_map.json` (old-to-new tile maps for save migration). About 15 MB. Produced by `tools/mapgen/` (21 scripts).
- `ZilleData.cs` (245): loads the spec; loads panels compressed to DXT5 (`:158-191`), tile masks CPU-readable for picking; frees
  the panels when the war is over; tile-set migration of saved fronts (`:72-155`, `ZilleWar.State_TileSet`,
  `State_SnapshotStale`).
- `ZilleMapSwap.cs` (444): Harmony on `WarFlowManager.SetupWarFragment` (remember the fragment), and on the compiler-generated
  coroutines `WarTileManager._SetupCoroutine_d__61.MoveNext` and `WarFlowManager._SetupWarFragmentCoroutine_d__65.MoveNext`
  (IL2CPP inlines the wrappers). On the loaded `Map_Rizia_PalesWar` prefab: swaps panel textures, destroys the 133 Pales tiles and
  instantiates ours from a template tile (position and scale from UVs, mask texture, adjacency), disables vanilla naval blockades
  (they name Pales sea tiles), hides a table prop (headphones). Also patches `MapManager.LoadMap` (restore props, close the
  operation), `WarFlowManager._FinishOperationCoroutine_d__111.MoveNext` and `_EndWarFragmentButtonClickCoroutine_d__110.MoveNext`
  (book the phase, F3). `WidenBounds` exists but is unused.
- `OwnershipCheck.cs` (110): postfix on `WarTileManager.SetupReinforcementTiles` sets every tile's allegiance from saved ownership
  and re-applies mountain ground type (lost when a map is rebuilt from a save).
- `Trace.cs` (101): 13 manual prefixes on war-setup methods. Load-bearing: patching `WarSupplyLineManager.SetupSupplyLines`
  makes Il2CppInterop's trampoline swallow the exception it throws on the Zille map, which would otherwise abort setup.

**Content / mechanism.** Content: the art and tile JSON (pure data). Mechanism: everything in the three files (about 650 lines).

**Abstraction.** *WarMap*: id; base map to borrow (prefab) or own; panels[6] images; tiles[] {name, type, region, neighbours,
shore, border, mountain, fort, town, defence type, quad rect, centroid, mask image}; towns[] {name, side, role, capital, tile};
hidden props[]; vanilla blockades on/off; camera bounds; migration maps from earlier tile sets. The kit needs a map editor or
importer (the mapgen pipeline) and a runtime loader that validates references (supply lines, blockades, objectives).

**Vanilla reuse.** Borrows the vanilla Pales war map prefab and tile template; everything else is replaced.

### F6. Enemy garrison and the strength meter

**What.** Wehlen's garrison is bigger, more regular and better armored when its supply is good; it meets the offensive at the front
with armor right behind and a second line toward the objective.

**Built.** `ZilleCampaign.Strength` (3..10, default 8; `ZilleWar.War_Zille_Strength`), tiers Strong (8+), Default (6-7),
Strained (4-5), Starved (3) (`ZilleCampaign.cs:164-181`). `EnemyShips` from tier, navy and Lespia levers and fleet orders
(`:187-198`). `Garrison.Build` (`ZilleOperation.cs:717-843`): full strength 20 at Default, scaled by tier size (1.2/1.05/0.85/0.65)
and share of Zille still held; militia share by tier (0.2 to 0.65); tanks 6/5/4/3 by tier, -1 on a direct assault; +1 for a feint;
+strait reinforcements; -2 for a barrage; placement in four passes (front line, armor behind, second line, rest), with approach
modifiers (feint draws armor away, mountaineers leave hill posts empty, airborne pulls men off the objective). About 25 places in
dialogue Lua move the meter (`Talk.Weaken`, `SupplyWar.Strengthen`), each copying the clamp.

**Content / mechanism.** Content: the numbers (tier thresholds, sizes, shares, modifiers: about 30 tunables). Placement algorithm:
mechanism.

**Abstraction.** *EnemyForce*: strength meter {name, min, max, start, hidden}; tiers[] {name, threshold, size factor, militia share,
armor count, ships}; base size; scaling by territory held; per-order modifiers; placement rules (front first, armor behind toward
objective, second line); "change strength by n" as a standard effect (with the clamp applied once).

**Vanilla reuse.** Vanilla unit types; vanilla had fixed Balanced/Northern/Southern deployments instead.

### F7. Front carry-over between phases

**What.** Each phase opens on the front where the last one ended, with the King's army in place and damaged units still damaged;
Wehlen lands reinforcements near its ports; no partisan "resistance" spawns behind Rizian lines.

**Built.**
- `WarSaveSlot.cs` (168): the game keeps one war snapshot (`SaveData.warSaveData`) and resumes the next phase of the same
  operation from it. Phase I gets an empty slot (a leftover Pales snapshot is set aside and restored later); the Zille snapshot is
  cleared at war end and after a delegated phase; `RiziaDLCSetup.IsAnyOperationInProgress` kept consistent; `FinishOperation()` on
  the story operation.
- `PhaseResume.cs` (223): prefix/postfix on `WarTokenManager.SetupFromSaveData`: city tokens (custom unit types the game can't
  load by name) are taken out and recreated with `CreateWarTokenOperationStart`; reinforcements = orders' strait reinforcements +
  refill by tier (Strong 2, Default 1), landed on free Wehzek tiles out of contact, nearest the first enemy-held port of Nanta,
  Isor, Zille; first unit a tank when Strong; `State_ReinforcementsLanded`, `_LandedAt`.
- `ArmyCarry.cs` (172): at phase end records every surviving Rizian unit (type, tile, organization) in `State_PlayerArmy`;
  postfix on `WarDeploymentPanel.Show` redeploys them through the panel after 30 frames (`DeployToken`), restoring reduced
  organization.
- `NoResistance.cs` (43): prefixes on `WarFlowManager.SpawnResistance`, `WarTokenManager.SpawnEnemyResistanceTokenAroundCity`,
  `SpawnEnemyResistanceToken` return false on the Zille map.
- Fresh setup fallback when no snapshot exists (old saves, delegated phase).

**Content / mechanism.** About 100% mechanism; tunables: refill per tier, port priority, unit type.

**Abstraction.** On *War*: phases resume map {yes/no}; army carry-over {yes/no}; between-phase enemy reinforcements {count
expression, landing anchors[] in priority, constraint "no contact", unit rules}; resistance spawns {on/off, unit type}. The
runtime implements snapshot isolation between wars that share a base map.

**Vanilla reuse.** Vanilla phase resume and snapshot; vanilla deployment panel.

### F8. The War Council

**What.** The monthly briefing before each phase (section 1, step 2). About 400 authored sentences expanding to over 1,000
conditional nodes.

**Built.** `WarCouncil.cs` (2740) and `SupplyWarRoom.cs` (453, naval orders and surprises built into the council):
- Offer (`:310-339`): `GameState.AddCustomConversation` + `AddCustomStoryFragment(new CustomConversationFragment(
  "ZilleWar.Pre_Council_T{turn}", Rizia, RiziaCityPorteDrazon, title, "Council Chambers, Palas Rezna", SecurityAndOrder,
  "ZilleWar/Council/War"))`.
- Sections (`:726-738`): arrival (route, last phase on the map per subset of cities), salute, politics (first council, Turn 5
  Royal Council, Phase III armistice warning), result report (about 40 variants), assessment (about 30), push/hold/ceasefire with
  generals' objection after a setback (`:1225-1342`), intelligence (tier, landed reinforcements, embargo/BFF, one surprise),
  rotating matter (`n % 3`), briefing hub with asked-once flags (`:1432-1508`; army composition grids over every subset of special
  units, enemy HQ, routes, the sea, Smolak, the dead from 0 to 30, the armistice line), objective (about 30), war plan chosen once
  (`:2190-2294`), carry-on and adaptation (about 30), fleet/navy/barrage (`:2434-2488`), command (`:2495-2531`), closing.
- `Prepare` (`:382-478`): about 45 `ZilleWar.Council_*` variables computed from the campaign for Lua to branch on (last result,
  aim, extra/lost cities, ground delta, loss tier, setback cause, HQ, wall broken, held/left/occupied lists, next aim, landed port,
  plan form and adapt reason, matter); recomputed when the conversation opens (`OnOpened`, via a `ConversationPanel.Setup` patch).
- Orders model (`:128-202`): `Approach {Direct, Feint, Landing, Armor, Airborne, Mountain}` with unit gates (feint 12+ land
  divisions, armor 3+ tanks, landing 1 marine + 2 ships, airborne 1 paratrooper, mountain 1 mountaineer); `Orders(Approach,
  Bombard, Delegated, FleetRecalled, FleetSplit, Navy, SubsOut, Reinforcements, Plan, Adapt)`; `Form(plan, objective)` adapts
  (armor in hills → direct; spent units → direct; landing on inland Auremina → feint); standing orders lapse.
- Choices write `ZilleWar.Plan_*`, `Council_*`, hold (+1 strength), ceasefire (`War_Zille_Ceasefire`, -1 Authority after refusing
  Smolak), recall the Aureus squadron (-1 Authority, `RiziaDLC.Diplomacy_Pales_Military_BlockDrillship=false`, Pales and Lespia
  negotiating power +1), barrage (-500 `Resources_Military_Equipment`), strait patrol (-1 ship per council), subs (every second
  patrol -1 sub).
- Speakers with fallbacks: Lucita → Carlos when absent; Laurento → Carlos (`:600-611`); Taddeus/Titus by council seat.
- War table opening (F28): only after every `ZilleWar.Pre_*` fragment is played.

**Content / mechanism.** About 78% content / 22% mechanism. About 60% of the size is combinatorial expansion over city subsets and
counts that placeholders would remove.

**Abstraction.**
- *WarCouncil* (per war): location token, title template per phase, cadence (each war turn before the operation), speakers with
  fallback chains, enabled/ordered sections [arrival, politics, result, assessment, decision, intel, matter, briefing hub,
  objective, plan, fleet, barrage, command, closing], each section a *TextVariantList* bound to war facts (F29).
- *CouncilDecision*: push | hold (only before last phase, effect) | ceasefire (cost, sets ceasefire) | command (direct / delegate).
- *WarPlan option*: id, label, unit requirement expression, officers' reasoning for can/can't, confirmation line, adaptation rules
  (objective → fallback plan, reason text), map/garrison modifiers (F4, F6), auto-resolve fit (F10).
- *StandingOrder* (naval): options[] {id, prerequisite, per-meeting cost, map effect, keep/change wording}, lapse conditions.
- *CouncilEvent* (surprise): condition, at most one per meeting, speaker with fallback, choices with effects, follow-up chain.
- *BriefingHub*: questions[] {phase filter, asked once, answer variants (condition, speaker, text)}.

**Vanilla reuse.** Copies the structure of vanilla c357 (Pales eruption briefing) and c412 (next steps); vanilla conversation UI.

### F9. Command delegation: the General Staff auto-resolve

**What.** If the King delegates, no war map opens; the phase is resolved at once and filed as a dispatch report on the Zille token.

**Built.** `AutoResolve.cs` (508): drops the map snapshot, returns deployed units (`RiziaDLC.Army_Unit_*_Deployed` → `_Total`);
strength = weighted land units (tanks 1.5, Golden Guard 1.3, paratroopers/mountaineers 1.2, militia 0.5, marines only on coastal
aims) × plan fit (approach × objective × units) + navy and standing (`Situation_Diplomacy_PowerProjection_*`) modifiers; enemy =
garrison model (F6); ratio vs 1.0 (1.15 for two cities) → Decisive, Won, Partial, Advance, Held, Repulsed, Routed (`:144-205`);
front moved by BFS rings (`:325-401`); losses by vanilla's table, `Total/n` per type (`:431-489`); then `OnPhaseEnded(after)`
and `NewsWire.Report("Operation{k}_StaffDispatch")`.

**Content / mechanism.** About 5% content (25 tunables), 95% mechanism.

**Abstraction.** *AutoResolveModel* (per war): unit weights, plan-fit table, navy and standing modifiers, enemy size model (shared
with F6), result thresholds, territory change per result (rings, fallback depth, city loss), loss divisor and enemy kill % per
result, report token. Runtime provides path and ring search over the map.

**Vanilla reuse.** Mirrors vanilla's skipped-control auto-resolve (`War_Control_Skipped`) and loss table; formula custom.

### F10. Phase booking, after-action report and operation result reports

**What.** At each phase end, a General Staff dispatch in third person (with Carlos quoted) that becomes the operation's result
report, and feeds the councils, papers and calls.

**Built.**
- `AfterAction.cs` (1061): `Compute` (`:33-87`) diffs ownership at phase start vs end (tiles and cities taken, retaken, lost,
  enemy cities left, dead); `Classify` (`:90-114`) aim taken/missed/lost, won, partial, extra; `FullReport` (`:198-259`)
  assembles paragraphs whose order differs by phase: opening (about 20 branches, including tries at the same objective), front
  sentence (tile-gain tiers), plan sentence (6 approaches × won/lost × phase), navy, landed reinforcements, cities, losses (men =
  units × 850 + deterministic jitter), event notes told once, garrison tier, next aim. About 150 sentence templates. `Retell(k)`
  rewrites dispatches from older builds.
- `ZilleReports.cs` (178): clones vanilla `Operation_1_Result_Won/Lost` `ReportData` into won/lost/phase reports on the Zille
  token, sets descriptions in place, re-registers after a load (`Restore`).
- `WorldSystems.cs` `Front` (`:185-454`): per-phase records read back for every other module; `Kind` = Won | WonLoss | Partial |
  Other | Mixed | Missed | Lost; `Subsets`, `LHeld`, `LWehzekExactly`, `HeldWords`; `Backfill` for old saves.

**Content / mechanism.** About 70% text, 30% logic; the diff/classify logic is fully generic.

**Abstraction.** *PhaseReportTemplate*: paragraph order per phase index; slot libraries of (condition, text) with placeholders
`{phase_name} {aim} {taken} {missed} {extra} {retaken} {own_lost} {tiles_gained_tier} {our_dead} {their_dead} {rear_town}
{next_aim} {tries_ordinal} {plan} {landed_n} {landed_at}`; outcome classes; per-plan, per-order, per-tier sentence tables; an
event-note registry (flag → sentence, told once). *Report* targets: won/lost/phase. The runtime computes the diff and class.

**Vanilla reuse.** Vanilla operation result reports (cloned) and report UI.

### F11. City capture and loss events

**What.** When a city changes hands on the map, a decision with two options (16 events, 32 options), each with resource effects,
a story flag, and news or reports.

**Built.** `CityEvents.cs` (403): 4 Zille cities captured (each with an "again" description), 4 Zille cities lost, 4 Rizian
towns lost, 4 retaken; names `ZW_Decision_War_<City>_Captured/_Lost`; flags `ZilleWar.Event_*` (12); effects through
`Lua.Run` on `RiziaDLC.Resources_*`, `Country_PublicOpinion`, `Diplomacy_<X>_NegotiatingPower`, strength -1. `WarEvents.cs`
(155): registers `DecisionData` cloned from `OP1_Decision_War_Played_FortAlesCaptured` (no options), then on SMK
`Events.OnDecisionShow` calls `DecisionManager.AddOption(text)` and on `Events.OnDecisionFinished` matches the chosen option by
its text to a C# effect. Triggers are vanilla `TileAllegianceChangeEvent`s built into the operation (`ZilleOperation.cs:361-387`,
`isOneTimeEvent`).

**Content / mechanism.** About 90% content.

**Abstraction.** *TileEvent*: war, tile or town, trigger (captured by player | lost to enemy; first time | again), title, body (with
an "again" variant), options[] {label, cost label, condition, effects, flag, news[], reports[]}. Effects declarative (the C#
closures and text matching go away).

**Vanilla reuse.** Vanilla tile-allegiance events and war decision panel (like `OP1_Decision_War_Played_*`).

### F12. Supply war: levers on the enemy's strength

**What.** Six levers, plus one-off intel, gifts and defectors, lower Wehlen's strength at a price; some acts raise it.

**Built.** `SupplyWar.cs` (1041): `Lever {Embargo, BffRaids, BffFighters, RoyalNavy, Submarines, Lespia}`, counters
`ZilleWar.Lever_<L>`; news per pull once or up to 3 times (`ReportNewLevers`, `:848-866`, persistent `LeverReported_<L>`);
per-turn upkeep (`NewTurn`, `:524-545`: Lespia closed strait -1 strength per turn unless thin, Rumburg dossier, credit debt);
`StraitReinforcements` (`SupplyWarRoom.cs:30-39`, 0 to 2 extra enemy units); embargo already in force at the declaration -1 once.
Costs use vanilla variables and HUD modifiers: `Energy_Modifier_RumburgEnergyExport`, `Budget_Modifier_RumburgTrade`,
`Army_Unit_Ship_Total`, `Army_Unit_Submarine_Total`, `Army_Unit_Mercenary_Total`, `Diplomacy_<X>_NegotiatingPower`; and mod HUD
lines (F19). About 140 registered variables; `EnsureNumbers` seeds nil numbers before any dialogue arithmetic.

**Content / mechanism.** About 60% content (prices, effects, thresholds), 40% mechanism (counters, per-turn upkeep, news-per-use).

**Abstraction.** *SupplyLever*: id, label, where offered (call / council / scene), prerequisite, cost (resources, units, per-turn
modifier with duration), effect on enemy strength (±n), map effect (reinforcement delta), relation deltas, max uses, per-use news
(1st / 2nd / 3rd), flags. Plus the strength meter of F6.

**Vanilla reuse.** Vanilla army and resource variables, vanilla Rumburg trade modifiers and situations.

### F13. Phone calls and the call scheduler

**What.** Each war turn, before the council, 0 to 4 calls on the map: Beatrice every turn until she says no, Alvarez if he has
something to say, up to two "other voices" in priority order (consulate, Smolak, Hegel call, Hegel cable, Saltana).

**Built.** `SupplyWar.Offer` (`:554-613`), `AddCall` (`:824-843`): `CustomConversationFragment("ZilleWar.Pre_Call_<Who>_T<turn>",
Rizia, RiziaCityPorteDrazon | RiziaCityMonqiz, title, subtitle, ForeignPolicyAndTrade | SecurityAndOrder, conversation)`; once per
turn (`VarLastOfferTurn`); excluded turns (Turn 5 for Hegel and Saltana, who already call in vanilla); late same-step calls
(`LateAlvarez`); the post-war `ZilleWar.Late_AlvarezRent`. Call context snapshot `PrepareCallState` (`:622-655`):
`Call_Fought, Call_LastPhase, Call_LastWon, Call_LastAim, Call_LossTier, Call_Held, Call_Kind (won/wonLoss/partial/other/mixed/
missed/lost), Call_Gain, Call_Loss, Call_Missed...`; every call opens with an outcome opener generated per place × kind (about
30-40 variants each). `SupplyWar.Dlg` (`:920-1036`) is a call-specific wrapper over Talk (12 "asked this call" flags, speaker
fallback).

**Content / mechanism.** About 10% content in the scheduler (readiness predicates); the call contents are F14.

**Abstraction.** *PhoneCall*: caller, conversation, map token, title, subtitle, type, turn window, readiness condition, slot
(always | pooled with a cap of N per turn, priority), once vs repeating, excluded turns, blocks the war table until played; plus
*OutcomeOpener* templates (per outcome kind, per place, with `{city}`).

**Vanilla reuse.** Vanilla telephone conversation type and token placement.

### F14. Call contents: patron, vendor, ladder, ceasefire, arms sale, discovery

**What and built.**
- *Patron: Queen Beatrice* (`SupplyBeatrice.cs`, 429; about 117 lines, 36 options): patience meter `Rumburg_Patience` seeded from
  standing, export deal and the T4 cable answer, -1 per favour, per two-war turn, for the dossier; "last favour" warning at 0, then a
  refusal call (finish alone / insult / ask an end date). Favours: embargo (two price variants, refusal memory), war credit (+6
  Budget now, -2 per turn for 4 turns via a HUD line), BFF raids, Bludish fighters; promises remembered across calls.
- *Vendor: Prime Minister Alvarez* (`SupplyAlvarez.cs`, 786; about 164 lines, 50 options): the strait sold for gas now or later
  (-6 Energy, +2 Budget per turn), a 50-year Caleqabiz lease (-2 Authority, -1 Authority and +1 rent per turn), or an escort fee
  (-3 or -4 per turn); a "dear" surcharge for a grudge or the Aureus blockade with a reason variable and an automatic re-price call
  when the reason lapses; the Meftiem vote with a reward (destroyer or convoy intel); invoices after purchase (one topic per call);
  the Ramiro confrontation (recall, compensation, send the fleet away); refusal handling.
- *Escalation ladder: Hegel* (`SupplyVoices.cs`): cable (guarantee / defy / promise the MITZ vote / stall) then a call if Rizia
  escalated (yield: subs grounded; refuse: Valgslandian ports closed, -1 Budget per turn until the war ends).
- *Ceasefire offer: Smolak*: after the first phase, a second only if refused and strength ≤4; terms voiced while still open (Rico
  extradition, Bludish ban, Wehzek rights); accept full (-2 Authority) or reduced (-1); counter (rights only, works if strength
  ≤6); accepting ends the war (`War_Zille_Ceasefire`); refusing +1 Authority, a power projection row, +1 strength if ≥5.
- *Arms sale: Saltana*: an unmarked squadron for 1/2/3 Budget by the King's MITZ stance; +1 fighter, -1 strength.
- *Discovery: the consulate files*: offered once Zille city is held; publish (Lespia -3, Lespia withdraws, +1 strength), confront
  (Alvarez call), leverage (unlocks options with Alvarez), bury; `Ramiro_Choice` read by many later scenes.

**Content / mechanism.** About 75 to 80% content.

**Abstraction.**
- *PatronCall*: caller; patience meter {seed formula, modifiers[]}; favours[] {ask text, prerequisite, price, effects, patience
  cost, refusal reply, re-ask reply}; refusal call branches; promises[] {text, check, kept/broken lines}.
- *VendorCall*: products[] {pitch, price tiers [condition, cost label, effects, per-turn contract]}, surcharges[] {reason condition,
  delta, lift call}, after-purchase topics[] {condition, once}; *Contract*: per-turn modifier, end condition.
- *EscalationLadder*: stages[] {trigger, conversation, answers → next stage or terminal effects}.
- *CeasefireOffer*: demands[] {variable, voiced-while-open condition}, accept tiers by enemy strength, counter, refuse effects,
  ends-war flag.
- *Loan*: amount, repayment per turn, turns, HUD label.
- *DiscoveryItem*: found-when, choices that set a story flag others read.

**Vanilla reuse.** Vanilla characters, telephone scene type, `Diplomacy_<X>_NegotiatingPower`, Rumburg trade situations.

### F15. Foreign attitudes, grudges and lasting relation effects

**What.** Valgsland drops at the declaration and stays Unfriendly or worse; Lespia keeps a grievance (broken Meftiem promise, or
warned and nothing bought) with lax patrols, fuel for Wehlen and a vote for sanctions; Rumburg's patience; statements at the Turn 8
AN roll call (`LateT8.cs`, a computed vote feeding sanctions).

**Built.** `SupplyGrudges.cs` (134, `:79-133`): Valgsland -4 once then a ceiling of -1 every step until the CSP Caleqabiz policy or
a peace treaty (exempt for `RiziaDLC.Trait_CommieKing`); `Lespia_Grievance` recomputed each step, cleared by the Settle Lespia
decree; effects gated on "voiced" (the player hears it first). Foreign standing is always `RiziaDLC.Diplomacy_<Country>_
NegotiatingPower` (never `CountryRelation_*` directly).

**Content / mechanism.** About 40% content, 60% mechanism.

**Abstraction.** *ForeignAttitude*: country, standing variable, one-time shift on a trigger, floor and ceiling while a condition
holds, release condition, exemptions. *Grudge*: holder, trigger condition, clear condition, one-time cost, per-turn consequence
(after it has been voiced), flag for dialogue.

**Vanilla reuse.** Vanilla negotiating-power variables, which vanilla's relation rules turn into map relations.

### F16. Reactions inside other conversations

**What.** Characters bring up the war's choices in later scenes: the lease, internees, the Legion's families at the treaty table,
the broken Isor guarantee with Hegel, how the King governs liberated Zille, Beatrice on the end date, Carlos after a court-martial
or inquiry, Leona per occupied town, Estela on a recognized Wehzek Zille.

**Built.** `ReactionsForeign.cs` (585): nodes `RF_*` placed in another module's Talk prefix, which links to them by name (an
"extension point" contract); targets include mod calls, `ZilleTreaty.Conv`, vanilla `Rizia/Turn 8/FPnT_AlvarezVisit`,
`Rizia/Turn 9/Hegel Side Convo`, `Rizia/Turn 7/FPnT_RumburgMeeting`. `ReactionsHome.cs` (309): the Carlos audience fragment
(skipped beside a Pales war table), House Azaro/Sazon rows, Leona's 15 subset lines, Caleqabiz fixes. `EarlyT7Diplomacy.cs` (560):
77 `Talk.Variant` rewrites across 9 Turn 7 diplomacy scenes, plus gameplay (the BFF split, the "fat bill" promise, two-war priority,
the gold first refusal).

**Content / mechanism.** About 85 to 90% content.

**Abstraction.** *Reaction*: speaker, host conversation, anchor (named extension point or vanilla node), trigger condition, once
flag, lines, choices with effects, follow-up news. *ExtensionPoint*: a named slot a conversation exposes for other content.
*Audience*: speaker, trigger, delay, exclusions (e.g. not beside a war table).

**Vanilla reuse.** Vanilla conversations as hosts.

### F17. New Royal Decrees

**What.** 50 new decrees (5 of them repeals) in the vanilla Royal Decrees panel: 16 wartime, 12 post-war (by outcome), 19 in every
game, 3 action-point reforms. Each has councilor approvals, HUD lines, Overview policy cards, and news.

**Built.** `WarDecrees.cs` (1485) is the shared runtime (`:22-1137`); content in `WarDecrees.cs` (`:107-374`, effects
`:1205-1484`), `WarDecreesPostWar.cs` (619), `RoyalDecrees.cs` (560), `ActionPointDecrees.cs` (133), `RoyalDecreesHouses.cs`
(59).
- Record (`:48-53`): key, category, panel path, title, cost text, description, `Enabled` (expresso), `Enact` (expresso), errors[]
  (message, condition), approvals int[13] in vanilla councilor order, `Enacted` (C# effect), optional `Open` (C# gate exposed as
  `ZilleWar.DecOpen_<key>`), `Leverage`, `Rows`.
- Entities cloned from vanilla `Economy_Taxes_WarProfitsTax` (`DecreeData`) and 13 `DecreeApprovalData` from
  `DecreeApproval_HugoToras_WarProfitsTax` per decree (650 approval entities); ids `0x5A12` + FNV hash.
- Enactment (`Detect`, `:887-922`): when `IsEnacted` flips, set `ZilleWar.Decree_<key>` and `_Turn`, run the C# effect once, then
  force `IsEnacted` from the saved variable (vanilla restores `IsEnacted` by entity name before mod entities exist).
- `Compute` (`:924-983`): HUD line values, card flags, open gates, total treaty leverage (`Decree_TreatyLeverage`). `Tick` per new
  turn for resources without a HUD stat (+500 equipment for War Footing). Recompute rows (`AddRow`, `:459-469`, `:1007-1055`) for
  House opinions, perception, living standards, power projection, growth, Su Omina power etc. Adjusters (`:472-494`): a decree
  modifies another lasting modifier's value. First-enabled notification. Aftermath once-effects after the war.
- Projects: Montaklar resorts, harbor rebuild, the 3 AP reforms (2 turns, then completion effects and card); the AP reforms add +1
  `RiziaDLC.War_ActionPoints` (the `WarConfiguration` action-points variable).

**Content / mechanism.** About 80% content (the ~600-line runtime is generic).

**Abstraction.** *Decree*: id, title, description, category, panel subfolder, cost text (or generated from effects), availability
condition, open-while predicate, error rows[] (message, condition), enact effects, councilor approvals [(character, value,
condition)], counters to increment, standing effects[] (target stat, amount, while condition, default "while enacted"), per-turn
HUD lines[] (resource, amount, duration: while enacted | N turns from enactment | while condition, label), Overview policy card
(category, title, text, shown-while), repealed-by, mutually exclusive with[], treaty leverage, news on enact[] (paper, title, text,
condition), project (N turns, completion effects, completion card), aftermath triggers (condition, once, effects, news). Must work
without a war.

**Vanilla reuse.** Vanilla decree panel, approval UI, HUD lines, policy cards, councilor approvals.

### F18. Vanilla decree edits

**What.** About 78 vanilla decrees changed: war-only (arms sales closed, war-profits tax opened, building blocked in occupied
towns, levy rules) and in every game (energy trade at world prices, arms sales closed during the Pales war or under export
controls, cost texts matching scripts, a dead decree opened, approvals conditional on energy).

**Built.** `VanillaDecrees.cs` (761): `Edit` registry by name (title, description, append, cost, EnabledOr/And, EnactAppend,
errors, condition replace), originals cached, recomposed every step, war-only edits reverted when not declared; watchers (a vanilla
flag turning true fires news once); 13 vanilla news rewrites with a censorship latch. `VanillaDecreesAll.cs` (621): adds computed
cost and enact, enabled replace, indexed error conditions, approval condition rewrites on 14 `DecreeApprovalData`, approval
swaps; never reverted; 2 dialogue gates, 2 news text fixes.

**Content / mechanism.** About 50/50.

**Abstraction.** *VanillaDecreePatch*: target decree; scope (all games | war declared); title/description replace or append; cost
text (static or formula); enabled: replace / OR / AND[]; enact append; error rows insert / replace / indexed; approval overrides
(character, [(value, condition)]) and swaps; watcher effects on enactment. The kit needs a reversible field-compose layer
(original → all-games edits → conditional edits).

**Vanilla reuse.** Edits vanilla decree entities.

### F19. Lasting modifiers: HUD lines, recompute rows, Overview cards, embargo

**What.** Per-turn budget/energy/authority lines on the HUD ("-2 per turn from War Expenditure in Zille"), Overview situation
cards that describe the war, and lasting effects on stats the game recomputes.

**Built.**
- `WorldModifiers.cs` (851): 30 HUD lines cloned from `Rizia_Budget_Modifier_WarExpenditures` into `HUDPeriodicStatModifierData`
  and added to `HUDStatData.Modifiers` (19 Budget, 5 Energy, 7 Authority), each {name, stat, value variable, condition,
  description with `{0}`}. 13 External values (set by other modules, with `_Turns` countdowns) and 18 Computed values recalculated
  every step from war state (war spending, occupation, reconstruction, weariness by war turn, two fronts, humiliation...). 8
  situation cards (cloned from `Diplomacy_Pales_War`) and 1 policy card, 4 card texts rewritten from the map state. 58 recompute
  rows (40 fixed, 18 field-army power-projection bracket corrections). 5 vanilla Wehlen trade lines gated off in war games.
- `WorldEmbargo.cs` (191): re-purposes vanilla `Rizia_Budget_Modifier_EastTradeReduced` (ORs a war condition into its condition,
  swaps its description, sets the value variable to -2 or -1 when eased), news per stage (announced, eased, tightened, lifted).
- `SupplyModifiers.cs` (78): one more HUD line (Valgslandian port closures).
- `RoyalDecreesHouses.cs`: 13 House rows; `VictoryParade`, `ReactionsHome`, `ReactionsPress`, `ZilleTreaty`: further rows.

**Content / mechanism.** About 55% content, 45% mechanism.

**Abstraction.**
- *LastingModifier* (HUD): label (with `{0}`), resource, amount (constant | formula | set by an event), start condition, end
  condition, duration in turns, adjusters[].
- *StandingEffect* (recompute row): target recompute bucket, condition, instruction (e.g. House Sazon +1 while X). This must be a
  first-class kit type: in 3.1 any lasting stat change that isn't one gets erased.
- *SituationCard*: category, severity, title, text template with live tokens, shown-while.
- *VanillaLineGate*: target line, extra condition.
- *Embargo*: imposer, target, line (reuse vanilla or new), start/end conditions, value per state, HUD text per state, exclusions,
  news per transition.

**Vanilla reuse.** Vanilla HUD modifier, Overview card and recompute systems; one vanilla line re-purposed.

### F20. The peace treaty

**What.** The turn after the war ends (from step 9), talks with Smolak on the Wehlen token, in a place that depends on the outcome
(a Kreleck ferry, a Mave Nortus schoolhouse, Wraclawitz), then the vanilla negotiation panel, a refusal loop, and a signing ceremony
with every clause read aloud and reacted to.

**Built.** `ZilleTreaty.cs` (1475):
- Scheduling (`:495-538`): `ZilleWar.Late_SmolakT8` fragment, re-added until the talks are held.
- Pre-draft hub: assert victory, show the Lespian files, threaten (invasion, Derdian missiles, Rumburgian nerve agent; mocked if
  the Pales war is busy), each once with leverage and side effects.
- Panels (`:318-431`): 3 `PagedDecisionPanelData` cloned from vanilla `Panel_WehlenNegotiationPromises`, 19
  `MultipleChoicePageData`, 75 `MultipleChoiceOptionData` (each: title with leverage, condition, `PanelBarIncrement`, instruction
  setting `ZilleWar.Treaty_T_<key>`); a leverage bar on `ZilleWar.Treaty_Leverage`; opened with Lua `ShowPagedDecisionsPanel`.
- Opening leverage (`:673-688`): base by outcome (won 11, armistice 0, lost -4), modifiers (sought ceasefire, Rumburg friendly,
  Valgsland hostile, Pales war busy), doubled when won, plus decree leverage. Tally recounted from chosen terms after the panel (the
  vanilla bar drifts).
- Verdict: signs at ≥0; below, the King trims demands (38 trim rules with refund and milder fallback on the same page), threatens,
  or walks away.
- Signing (`:1432-1473`): kind (renounced, border, accord, recognized, terms, none), per-turn modifiers (reparations, oil, strait,
  trade, with turns), one-off resources, vanilla flags (Rico extradition, Bludish ban, Wehzek rights), map cessions through
  `ZilleCampaign.CedeTown`, rows, power projection, news per kind and threat.

**Content / mechanism.** About 75% content (panel data ~170 lines, dialogue ~530, news ~160), 25% mechanism.

**Abstraction.** *Treaty*: name; counterpart; trigger (turn and step after the war ends, condition); location and scene per
outcome; opening leverage {base per outcome, modifiers[] (condition, ±n), multiplier, decree contributions}; pre-draft actions[]
(once, condition, ±n, effects); threats[] (condition, leverage per outcome, standing penalty, effects, mocked-if); pages[] (title,
subtitle, min/max picks, options[] (key, title, leverage, condition)); clause effects per option (one-off resources, per-turn
modifiers with duration, flags, map cessions); clause read-aloud text and reactions; refusal rule (threshold) with trim order
[(clause, refund, fallback)]; signed-kind classification rules; relation and peace outcome; news per kind.

**Vanilla reuse.** Vanilla paged-decision negotiation panel and leverage bar.

### F21. Endings, outcome consequences and the victory scenes

**What.** Public opinion (+6/+2/-3, -1 after a sought ceasefire, ±1 per phase), the Turn 6 House election counts the war, power
projection (+5 liberated, +3 Kreleck, -2 divided, -5 lost), Wehlen stays hostile, the vanilla return pipeline after a liberation,
a victory parade in Zille or a homecoming in Zille city, Turn 8-10 consequences (F27), the end-of-game summary with Zille War
statistics, the "Restorer" epilogue title, a credits line.

**Built.** `VictoryParade.cs` (247): `OnWarEnded` (opinion, `Victory_EndTurn`), `OnPhaseResult`, `Vanilla.AppendScript("Rizia/Turn
6/Calculations", 1, ...)` changing `RiziaDLCIsolated.Turn06_VotingCalc_RNC/RPP`, a House Sazon row, the parade/homecoming
(`CustomConversationFragment` on `Rizia_City_Zille`, Personal type; square naming menu; speech). `WarFlow.cs:66-75` publishes the
war-end package (F23) and clamps Wehlen's negotiating power. `LateState.cs` (`:471-648`): rows in `Rizia_SummarySegment_2` (3
outcome rows, 8 fact rows rebuilt each step from runtime numbers) and a `CompassTitleCondition` in `Rizia_Compass_Title`.
`CreditsLine.cs` (49): prefix on `CreditsPanel.CreateCreditsText` adds CSV rows. Power projection rows in `WorldModifiers`.

**Content / mechanism.** About 70% content.

**Abstraction.** *WarOutcomeEffects*: per outcome class {opinion delta, power projection, relation floor, vanilla flags, calc
hooks (conversation, node, script)}, per-phase deltas. *PostWarScene*: outcome condition, delay, turn window, prerequisite (treaty
signed), token, title per outcome. *SummaryRow*: segment, condition, text template with runtime numbers. *EpilogueTitle*:
condition, title. *CreditsEntry*.

**Vanilla reuse.** Vanilla election calculation, return pipeline, summary segments, compass titles, credits panel.

### F22. News articles

**What.** About 95 distinct news keys in the three papers (many multiplied per phase, lever use or outcome): the declaration package,
phase coverage (Herald, Geopolitico, Voice, and the Mark Farus serial column), supply-lever news, call-consequence news, a war
calendar (editorials, home front, abroad, two-wars, post-war), the war-end package, policy reactions, decree news.

**Built.**
- `NewsWire.cs` (2571): `Publish(key, paper, title, text)` (`:104-264`) clones a vanilla item of that paper (`Newspaper_RoyalHerald`,
  `SharedNewspaper_Geopolitico`, `Newspaper_VoiceOfRizia`), `TurnNo=-1`, `IsEnabledVariable="ZilleWar.News_<key>_<paper>"`, adds to
  `EntityDataManager.newsData/NewsData`, runs Lua `EnableNews`. No per-article image. Archive in `ZilleWar.News_Archive` (JSON:
  name, paper, title, text, turn, index) replayed after a load (`Reinstall`, `:132-191`); text frozen at publish. `Batch` publishes
  so the first story leads its paper. `PhaseNews` state model (`:801-876`) and grammar helpers (`Join`, plurals, `Nth`, `Places`).
- `NewsOrder.cs` (292): priority by key (declaration 100, end/treaty 90, operation 80, city 75, other mod 60, vanilla 40, minor 20),
  tiers, "editions" per step in `ZilleWar.News_Editions`; Harmony postfixes on `NewsPanel.SortNewsByIndex` and
  `NewsPanel.AssignNewsArticleIndex`; only the mod's stories of the turn are reordered.
- `SupplyNews.cs` (685, 30 keys published the step after a call, re-checking `AtWar`), `WorldVoices.cs` (670, about 30 calendar
  items by war turn and minimum step; note two hidden effects: the defector lowers strength, the bonds report spends budget),
  `ReactionsPress.cs` (259, policy stories with perception windows as recompute rows over 2 turns).

**Content / mechanism.** About 85 to 95% content in the content files; NewsWire core, NewsOrder: 100% mechanism.

**Abstraction.** *NewsArticle*: id, paper, headline, body (paragraphs), image, trigger (event | turn/step window + condition),
once scope (playthrough | per turn | per n-th occurrence), tier (major/normal/minor), batch/edition group, variants[] (condition,
headline, body), placeholders, effects on publish (explicit, so hidden effects become visible), text latch (frozen at publish |
live). *PressPackage*: event, articles[], reports[], published as one batch. *SerialColumn*: byline, recurring character,
installment order. *PerceptionWindow*: stat, delta, duration, cancel condition. The runtime provides paper templates, enabling,
archive and ordering.

**Vanilla reuse.** Vanilla papers, news panel, notification.

### F23. Reports on map tokens

**What.** About 110 report call sites: home reports on city tokens, foreign reports on country and faction tokens, General Staff
dispatches, statements after the war.

**Built.** `NewsWire.Report(key, token, title, text)` (`:267-289`): `GameState.AddCustomReport(new CustomReportData(name, Rizia,
token, title, text))`, skipped if it already exists this turn; the Zille event token swaps to `Rizia_City_Zille` after a return.
Tokens: `SuzerainTokenName.RiziaCity*`, `RiziaCountry*`, raw `Rizia_Faction_Event_GRACE/ATO/CSP`, `Rizia_Country_Agnolia/
Galmland`. Reports are not archived like news (open question 1).

**Content / mechanism.** About 95% content.

**Abstraction.** *Report*: key, token (city | country | faction | event, with a swap rule), title, body, trigger, condition, once,
variants.

**Vanilla reuse.** Vanilla token reports.

### F24. Vanilla text overrides: news, reports, codex, decisions, situations, journal

**What.** Vanilla items that assume peace with Wehlen are hidden, rewritten or extended, with the version the King saw that turn
kept in the archive.

**Built.**
- Hides: `Vanilla.HideNews/HideReport(name, Func<bool>)` (`Vanilla.cs:143-185`): swaps `IsEnabledVariable` to a never-true
  `ZilleWar.Never_<key>` while hidden, restores after (about 26 news, 40 reports; plus 23 news and 2 reports in `WorldPress.cs`).
- Rewrites: `WorldText.cs` (244) overwrites title/description in both entity lists, originals cached, `RestoreAll` (Sordland games
  share Wehlen, Smolak and Beatrice codex entries, so `WorldSystems.cs:41-47` restores in Sordland). `WorldPress.cs` (218): 6
  in-place rewrites. `PalesIncidentPress.cs` (149): 16 Pales news items get a closing paragraph in 4 variants.
- Latched press: `SweepEarlyKit.News/Report/AppendNews/AppendReport` (`SweepEarlyKit.cs:157-219`): when the item becomes enabled
  the war state is latched in `ZilleWar.SE_L_<name>`, the text is built from it (about 43 items).
- Decision text: three engines (`SweepEarlyKit.Decision`, first non-null; `SweepMiddle.Text` with `Append`/`Replace` phrase or
  append fallback; `SLK.Decision/Append`), about 73 rules on about 50 decisions; option texts by position guarded by option count;
  one option condition widened by exact string match.
- Entity texts: `SweepLateKit` `TextEdit` (Decree, Policy, Situation, Status, Decision, Append), about 83 call sites; journal
  descriptions; summary.

**Content / mechanism.** About 70 to 75% content.

**Abstraction.** *TextOverride*: entity type (news, report, codex, decision, decision option, decree, policy, situation, token
status, journal), name, field (title, description, subtitle, cost, option id), mode (hide | replace | append paragraph | insert before
cost tag | replace phrase with fallback), ordered variants (condition or outcome → text, first match wins), latch (live | frozen at
enable), restore when no variant matches. Address options by id, never position.

**Vanilla reuse.** Edits vanilla entities.

### F25. Codex

**What.** 5 new codex entries (the Zille War, the Strait of Kreleck, the Bludish Freedom Front, Auremina, Isor) and 22 vanilla
entries amended by outcome and treaty; the war's history paragraph generated from the phase records.

**Built.** `WorldCodex.cs` (637): new `CodexEntryData` cloned from `History_ImportantEvents_ZilleAgreement`, `IsEnabledVariable
"ZilleWar.Codex_<name>"`, Lua `EnableCodexEntry`; body recomputed every step; vanilla entries appended (most) or sentence-replaced
(4, fragile); `ZilleWarText` builds the history (opening, plan, allies, one sentence per phase, two wars, ending).

**Content / mechanism.** About 80% content.

**Abstraction.** *CodexEntry*: id, title, topic, category, image, keywords, unlock trigger, sections[] {condition, text}.
*CodexAmendment*: target, mode (append | replace sentence with anchor), variants by outcome or treaty. Runtime option: a generated
"history of the war" block from phase records.

**Vanilla reuse.** Vanilla codex.

### F26. The national map: divided Zille, badges, tokens, isles

**What.** While Rizia holds part of Zille, the part it holds is painted in Brenas or Crown colours with an orange front band; occupied
Rizian cities get "Under Occupation"; the Zille event token shows "Front Line" or "Divided Territory"; Zille city's token appears
under military or civil administration; the isles of Rotsla and Wals turn Rizian after the Treaty of Kreleck (national and world
map).

**Built.** `StrategicMap.cs` (631): clones vanilla `MapLayer_Zille_Brenas` into a new layer whose texture is composed at runtime from
art (`art/build/strategic/*.png`: Brenas and own-state Zille layers, a tile index image, isles art) and the held tiles; Harmony
postfix on `MapLayerManager.Setup`; two new `TokenStatusEffectData` cloned from `Rizia_City_UnderOccupation`; badges applied with
Lua `AddTokenStatusImmediately/RemoveTokenStatusImmediately`, tracked in `ZilleWar.Map_Badges`; `EnableToken/DisableToken/
UpdateCitySubtitle("Rizia_City_Zille", ...)`. Full liberation uses vanilla's `MapChange_Zille`.

**Content / mechanism.** Content: art, badge texts, colours; mechanism: about 90% of the code.

**Abstraction.** *MapLayerVariant*: base layer, region tiles index image, colour source per state, condition. *TokenStatus*: id,
title, subtitle, image, colour. *TokenStatusRule*: token, status, while condition. *TokenRule*: token enabled-while, subtitle
variants.

**Vanilla reuse.** Vanilla map layers, token statuses, tokens.

### F27. Vanilla conversation patches (the largest body of content)

**What.** About 120 distinct vanilla conversations react to the war from Turn 4 to the epilogue, in every outcome and per city
subset: replaced lines, inserted branches, new choices, widened Pales-war lines, hidden options, appended scripts, gated scenes,
4 replacement conversations (Turn 5 council instead of Smolak's state visit, Turn 8 Smolak meeting, Turn 9 Smolak call instead of
the referendum, Vina's scene about Manus).

**Built.** `Vanilla.cs` (877), `EarlyT4..T7*.cs`, `LateT8..T10.cs`, `LateKit.cs`, `LateState.cs`, `Finish*.cs`, `Sweep*.cs` (17
files), `Audit*.cs` (6), `MenuFixes.cs`, `EarlyT7Diplomacy.cs`. Operation kinds and counts (across all these files):

| Operation | Helper | Approx. uses |
|---|---|---|
| Replace a line or choice under a condition (hide vanilla, add ours from the same parents) | `Talk.Variant` (`Talk.cs:349`) | ~280 call sites |
| Replace per outcome with fallback to vanilla for outcomes without text | `LK.Swap` (`LateKit.cs:56`) with `S(Ongoing, Lib, Part, Lost, PartBorder)` | ~140 call sites (~70 more via `ForDivided` subsets) |
| Insert a branch taken before the vanilla continuation, rejoining it | `Talk.Line/Logic` with `hooks: From(ids)`, `next "#id"` | ~230 call sites |
| Add a player choice to a vanilla menu (Normal priority; raised where the parent continues to a line) | `Talk.Choice`, `Vanilla.RaiseChoicesOverLines` | ~200 |
| Widen a vanilla Pales-only branch to also fire in a Zille war | `EarlyT7.Widen` (`EarlyT7.cs:68`) | ~60 |
| Hide a vanilla node under a condition (AND into `conditionsString`) | `Vanilla.Require` (`Vanilla.cs:203`) | ~50 explicit, plus one per replace |
| Append Lua to a vanilla node | `Vanilla.AppendScript` (`Vanilla.cs:211`) | ~25 |
| Gate a vanilla fragment (conversation, decision, bill) | `Vanilla.Gate` (`Vanilla.cs:112`) | ~15 |
| Gate rows of a conditional instruction by substring | `Vanilla.GateInstruction` | ~15 |
| Speaker by council seat | `LK.Councilor` | ~22 |
| Lines per city subset with plural agreement | `Front.Subsets`, `SweepEarlyKit.ForDivided` | dozens of loops |
| New conversation scheduled into a step | `AddCustomStoryFragment` + `Talk.AtStart` | 4 here, ~20 mod-wide |
| Decision option added at show time, matched by text | `Events.OnDecisionShow/OnDecisionFinished` | 1 (plus F11) |

Addressing: conversation title (`"Rizia/Turn 6/P_Cemetary"`) plus Pixel Crushers integer entry id (about 500 `#id` references and
400 anchors/parents, no text check); nodes are applied lazily when a conversation opens, by a Harmony prefix on
`ConversationPanel.Setup` that also re-injects into linked conversations through SMK internals (`Vanilla.cs:681-845`). Priority
semantics (ConditionGated High for branches, Normal for choices) are Pixel Crushers link priorities.

**Content / mechanism.** About 75 to 80% content. Machinery: `Vanilla.cs`, `Talk.cs`, `LateKit.cs`, kits, about 1,900 lines.

**Abstraction.** Patch operations, all with common fields {target conversation, anchor node (id plus a speaker/text fingerprint
checked at load), condition (with an outcome picker), effects, order}:
- *ReplaceNode*: anchor; parents (default: all incoming, derived from the graph); cases[] {condition or outcome, speaker or role,
  text, menu text, cost label, effects, next (default anchor's next)}; hide vanilla only for listed cases.
- *InsertBranch*: after node(s), condition, subgraph, rejoin target, precedence over vanilla continuation.
- *AddChoice*: menu node, text, menu text, cost label, condition, once, effects, next.
- *WidenBranch*: existing condition node, extra OR condition.
- *HideNode*: anchor, condition.
- *AppendEffect*: anchor, script, condition.
- *GateFragment*, *GateInstructionRow* (match by row id, not substring), *AddInstructionRow*.
- *AddScene*: id, turn/step window or condition, token, title, subtitle, type, once, conversation.
- *TemplatedLine*: placeholders `{held} {wehzek} {is/are}` and an enumerator over place subsets, replacing the loops.
- *RoleSpeaker*: "security councilor" resolved by seat flags.

**Vanilla reuse.** Everything targets vanilla conversations; the kit must compile these to Veins graph edits (section 7).

### F28. New conversations and the dialogue builder

**What.** About 25 new conversations (councils, calls, scenes, treaty, parade, speech) written in vanilla style.

**Built.** `Talk.cs` (391): `Line` (speaker, text, next, condition, script, sequence, conversant), `Choice` (quoted text spoken by
`Player_Romus`, action text by `Player_Romus_Italic`, cost shown in the menu only), `Logic` (empty node spoken by vanilla's technical
speaker "Paskal Beniwoll", first valid child wins; moves `PlaySceneMusic` from Lua to the sequencer), `End`, `Variant`, `From`,
`After`, `AtStart`; next syntax `"Name"`, `"#123"`, `"#123@Conv"`, `"=Full.Name"`; long replies split at sentence ends at about 160
to 180 characters (`SplitSpeech`, `:161-238`) and short same-speaker chains merged (`MergeShortLines`, `:122-153`); custom sequences
end with `WaitForMessage(Continue)`; duplicate names logged; every condition and script goes through `LuaFix.Rewrite` and
`LuaLint.Record`. Conversants added with Lua `AddConversant`; music `PlayLoopedMusic`; sounds `PlaySoundEffect`; rich presence.

**Content / mechanism.** Builder: mechanism; the conversations: content.

**Abstraction.** *Conversation*: title (container path), nodes[] {id, kind line/choice/logic/end, speaker, text, menu text, cost
label, condition, effects, next[]}, start node, conversants, music. Editor services: automatic line splitting to native length,
duplicate and dangling-link checks, condition compilation, preview.

**Vanilla reuse.** Vanilla characters, conversation UI and music.

### F29. War facts for text and conditions

**What.** Not a player feature: the derived state every writer branches on.

**Built.** At least five separate computations: `WarCouncil.Prepare` (~45 `Council_*` variables), `SupplyWar.PrepareCallState`
(`Call_*`), `NewsWire.PhaseNews`, `AfterAction.Classify`, `WorldSystems.Front` (`Kind`, `Held`, `Subsets`, Lua builders),
`EarlyT7` latches (`E7_ZilleCityEverTaken`), plus grammar helpers (lists, plurals, ordinals, "tries").

**Abstraction.** A runtime-provided, read-only *war context* per war: outcome, phase index, last phase kind (Won, WonLoss, Partial,
Other, Mixed, Missed, Lost), aim, taken/missed/extra/retaken/lost places, held/occupied lists, loss tier, casualties, enemy tier,
landed reinforcements, plan and orders, ever-taken latches; exposed as condition predicates and as text placeholders with list
joining and plural agreement.

### F30. Scene ordering within a step

**What.** The mod's scenes appear in a sensible order: after the step's vanilla scenes, calls in a set order, Smolak last (accepting
his ceasefire ends the war), then the War Council, then the war table; the end-turn button never appears while a mod scene waits.

**Built.** `Scheduler.cs` (324): tiers by name prefix (`Pre_EarlyCouncil_`, `Pre_Call_Consulate_` 0; Beatrice, Alvarez, Saltana 1;
WarRoom, Hegel 2; Smolak 3; `Pre_Council_` 4; `Late_` 1); a Harmony prefix on SMK's own `GameState.AddCustomStoryFragment` queues
a fragment while a lower tier or a vanilla fragment of the step is pending; flushed on `EvaluateCurrentStep` (prefix) and
`OnStoryFragmentStart` (postfix); `JustDone` from `SetStoryFragmentAsDone`; per-turn `Pre_` items dropped next turn.
`WarCouncil.PrePending` holds the war table until every `ZilleWar.Pre_*` fragment is played. `ContinueGuard.cs` (133): prefix on
`ContinueButtonPanel.Show` and a last-priority postfix on `EvaluateCurrentStep` hide the end-turn button while mod scenes wait.

**Content / mechanism.** 100% mechanism (the tier table is a little content).

**Abstraction.** On every scene: *order group* (after vanilla | before X | after Y | tier n) and *blocks* (e.g. "blocks the war
table", "blocks end of step"). In 4.0 static placement through `$steps` covers most of it; the dynamic part (scenes that become
available mid-step and must still precede the war table) needs a runtime rule.

### F31. Save and load handling

**What.** The mod's state follows the game through new games, loads, checkpoints and older saves; its scenes survive a save.

**Built.**
- `NewGameReset.cs` (289): SMK reloads a stale `moddingkit/active.json` on a new campaign, so every `ZilleWar.*` variable is cleared
  on the first step of a new game and `active.json` deleted; pre-Turn 4 saves claiming a war are cleared; checkpoints snapshot and
  restore mod variables (`CreateCheckpoint`, `ClearCheckpoint`, `LoadLastCheckpoint`, `LoadSaveFile` patches); reflection into SMK's
  `Variables.RegisteredVariables` and `SaveManager`.
- `FragmentKeeper.cs` (193): every added conversation fragment recorded in `ZilleWar.Pending_Fragments` with turn and step, struck
  off when opened (prefix on `ConversationPanel.Setup`), put back after a load, carried over when the load skipped past its step.
- `EntityReload.cs` (32): postfixes on `EntityDataManager.Initialize/InitializeAllEntities` re-add all runtime entities.
- News archive (F22), report restore (`ZilleReports.Restore`), decree enactment restore (F17), war snapshot isolation (F7),
  tile-set migration (F5), front backfill for older builds (`Front.Backfill`, `AfterAction.Retell`).
- `StableHash.cs` (16): deterministic entity ids (FNV).

**Content / mechanism.** 100% mechanism.

**Abstraction.** None for writers. The kit must provide: mod variable sets saved in the game save (listed in the story pack's
`VariableSets`), defaults on a new game, a per-mod save schema version with migration hooks, deterministic ids, entity data merged
before parsing (no runtime re-add), statically placed or reliably re-offered scenes.

### F32. Expression plumbing

**What.** Not visible. Makes conditions work.

**Built.** `Vanilla.Expose` (`Vanilla.cs:63-106`, ~48 uses) injects mod variables into 3.1's `LuaConverter` (postfixes on
`InitializeVariables`/`RefreshVariables`) so expresso can read them nil-safe; `LuaFix.cs` (87) rewrites `not (E)` to `((E) ~= true)`
(a crash in 3.1's Lua); `LuaLint.cs` (101) compiles every recorded Lua and expresso string once per session; `EnsureNumbers` and
`WarFlags.Sync` seed nil variables.

**Abstraction.** Kit: one expression language, typed variable declarations with defaults (no nil), merge-time compilation of every
condition and instruction with the source item named in the report.

### F33. Diagnostics, self-test and developer tools

**What.** Developer-only.

**Built.** `SelfTest.cs` (346, armed by `UserData/ZilleWar/selftest.flag`: converter, nil safety, Lua, linked conversations, vanilla
edit targets, injection reachability, conversation dump, then quit); `tools/dialogue_walk.py` (replays a conversation from a real
save offline); `Trace.cs` (war setup trace, also load-bearing, F5); `WarDebug.cs` (297) and `WarProbe.cs` (327): dev keys F6 to F12
gated by `devkeys.flag` (take the objective, last round, state dump with screenshot and UI probe, load war map, inject the Pales
war, direct setup, next operation, strength cycling, campaign reset); `Audit.cs` (module runner with isolation); `AnDiagnostics`
(F1).

**Abstraction.** Kit runtime: headless self-test mode with a report (merged items present, links resolve, nodes reachable, patched
vanilla nodes still exist, expressions compile); dev mode with a registry of mod-declared actions plus built-in ones (state dump,
start fragment, set variable, jump to step, war: win objective / last round); merged-dialogue export and a walker/preview.

### F34. Presentation and packaging

**What.** "THE ZILLE WAR / Wleeaf Edition" under the logo in the game's font and gold, the mod version beside the game version, a
credits line; release zips with MelonLoader, .NET, SMK and uninstallers.

**Built.** `MainMenuBadge.cs` (217, postfixes on `MainMenuPanel.Start/SetupContinueButton`, TextMeshPro built at runtime; version
hard-coded at `:20` and in `tools/release/package.sh`); `MenuFixes.cs` (29, actually content: 5 vanilla option hides);
`CreditsLine.cs`; `tools/release/`.

**Abstraction.** *Manifest*: name, version (single source), author; optional *TitleBlock* (lines, colour role, font role); credits
entries; the kit owns packaging and installation.

---

## 4. Cross-cutting dependencies

### 4.1 Timeline

| When | What runs |
|---|---|
| Turns 1-3 | Royal and AP decrees (F17), vanilla decree edits (F18). Pre-Turn 4 saves claiming a war are cleared (F31). |
| Turn 4, AN session | AN route (F1); `AN_Reply` recorded. |
| Turn 4, step 6 | Homecoming or road-to-war decision and balcony speech, before the winery (F1). |
| Turn 4, next steps | Mobilization package (F22-23), calls (F13), War Council (F8), war table Phase I (F4-F7) or auto-resolve (F9). |
| Turn 5 | Calls, council, Phase II; Turn 5 vanilla scenes patched or replaced (Smolak visit → council). |
| Turn 6 | Phase III is the first scene; election counts the war; force end at step 6. |
| Turn after war end, step 9+ | Treaty (F20); then parade/homecoming (F21). |
| Turns 7-10 | Post-war decrees, lasting modifiers, outcome-aware vanilla patches, AN roll call (Turn 8), Smolak call (Turn 9), Manus's fate. |
| Epilogue | Summary rows, Restorer title, endings lines, credits. |

### 4.2 Step pipeline order (3.1)

1. Prefixes on `GameFlowManager.EvaluateCurrentStep`: new-game reset (Priority.First), `Vanilla.ApplyEntities`, `Scheduler.Flush`
   + `WarCouncil.TryOpenWarTable`, Turn 4 scene offers.
2. SMK `Events.OnEvaluateStep` (postfix): `Core` (tile migration, panel release), `WarFlow` pipeline (news reinstall → war flags →
   decrees → vanilla edits → lint → turn modules → world (modifiers → codex → press → voices → embargo) → sweeps → audits →
   strategic map → finish → news order; war state; reports; war end; parade; mobilization; supply; council; scheduler), plus
   `SupplyWar`, `FragmentKeeper`, `AnDiagnostics` and others on their own subscriptions.
3. `ContinueGuard` postfix (Priority.Last).
4. Conversation open (`ConversationPanel.Setup` prefix): SMK injection, linked re-injection, hides, priority raises,
   `FragmentKeeper.Played`, `WarCouncil.OnOpened` (recompute facts).

Order dependencies the code documents: `EnsureNumbers` before any dialogue arithmetic; `WarFlags.Sync` before modules read flags;
the council after every other `Pre_` fragment; Smolak's call after Hegel's; the treaty after the turn's Derdian talks and Rumburg
meeting; the parade after the treaty; `NewsOrder.Apply` last; vanilla decree edits before the decree runtime reads them; `RoyalDecrees`
Su Omina row appended last to override.

### 4.3 Shared state hubs

| State | Written by | Read by |
|---|---|---|
| `War_Declared`, `War_DeclaredHow`, `War_DeclaredTurn` | F1 | everything |
| `War_Active`, `War_Over`, `War_Zille_Liberated/Defeated/Ceasefire`, `ZilleCity_Held`, `TwoWars`, `<Town>_Occupied` | F2, F3, F13/F14 (ceasefire), F8 (ceasefire) | everything |
| `State_Owners`, `War_Objective_Captured_<City>` | F3, F9, F20 (cessions) | F4, F6, F10, F26, F27, press |
| per-phase `Operation{k}_*`, `State_History` | F3, F9 | F8, F10, F13, F22, F25, F29 |
| `War_Zille_Strength` | F6 levers, F8 hold, F11, F12, F14, F17 deserters, F22 defector | F4, F6, F7, F8, F9, F14 (ceasefire tiers) |
| `Plan_*` orders | F8 | F4, F6, F7, F9, F10, F16 |
| `Lever_*`, `Lespia_*`, `Rumburg_*`, `Valgsland_*`, `Smolak_*`, `Ramiro_Choice` | F12, F14, F15 | F8, F19, F20, F22, F27 |
| `Decree_<key>`, `Decree_TreatyLeverage` | F17 | F18, F19, F20, F22, F27 |
| `Treaty_*`, `Mod_Treaty*` | F20 | F19, F21, F25, F26, F27 |
| `RiziaDLC.Diplomacy_<X>_NegotiatingPower` | F1, F11, F12, F14, F15, F20 | vanilla relation rules |
| `RiziaDLC.Resources_*`, `Army_Unit_*`, `Country_PublicOpinion` | many | vanilla, F8, F9 |
| `RiziaDLC.Pales_War` | vanilla | TwoWars logic, F8, F17, F19, F20, F27 |

The Pales war shares the army, the war map prefab, the war snapshot slot and many news/report flags; running both wars at once is
allowed with penalties (TwoWars HUD line, Rumburg patience, treaty leverage, "two wars" lines everywhere).

---

## 5. Size table

Lines from `wc -l`; content share is the reading agents' and my estimate of the share that is data a writer would fill in.

| Feature | Files | Lines | Content / mechanism |
|---|---|---|---|
| F2-F3 war state, campaign, flow | ZilleCampaign, ZilleOperation, ZilleData, UnitTypes, WarState, WarFlags, WarFlow | 2,096 | 10 / 90 |
| F5, F7 war map and carry-over | ZilleMapSwap, StrategicMap*, ArmyCarry, PhaseResume, OwnershipCheck, NoResistance, WarSaveSlot | 1,791 | 5 / 95 (+15 MB map data) |
| F1 declaration | AnDeclaration, DeclarationSpeech, AnDiagnostics, AnHomecoming, EarlyBookkeeping | 1,796 | 80 / 20 |
| F8 War Council | WarCouncil, SupplyWarRoom | 3,193 | 75 / 25 |
| F9 auto-resolve | AutoResolve | 508 | 5 / 95 |
| F10 after-action, reports | AfterAction, ZilleReports | 1,239 | 60 / 40 |
| F11 city events | WarEvents, CityEvents | 558 | 70 / 30 |
| F12-F14 supply war and calls | SupplyWar, SupplyAlvarez, SupplyBeatrice, SupplyVoices, SupplyGrudges, SupplyModifiers | 2,951 | 70 / 30 |
| F15-F16 reactions | ReactionsForeign, ReactionsHome, EarlyT7Diplomacy | 1,454 | 85 / 15 |
| F17 new decrees | WarDecrees, WarDecreesPostWar, RoyalDecrees, RoyalDecreesHouses, ActionPointDecrees | 2,856 | 80 / 20 |
| F18 vanilla decree edits | VanillaDecrees, VanillaDecreesAll | 1,382 | 50 / 50 |
| F20 treaty | ZilleTreaty | 1,475 | 75 / 25 |
| F19 lasting modifiers, embargo | WorldModifiers, WorldEmbargo | 1,042 | 55 / 45 |
| F22 news | NewsWire, NewsOrder, SupplyNews, WorldVoices, ReactionsPress | 4,477 | 80 / 20 |
| F24-F25 press overrides, codex | WorldPress, PalesIncidentPress, WorldText, WorldCodex | 1,248 | 75 / 25 |
| F29 shared classifiers | WorldSystems | 455 | 0 / 100 |
| F21 victory | VictoryParade | 247 | 70 / 30 |
| F27 vanilla conversation patches | Vanilla, VanillaEarly/Late, EarlyT4-T7, EarlyT7Home, LateKit, LateState, LateT8-T10, Finish*, CreditsLine, MenuFixes | 8,483 | 75 / 25 |
| F27 sweeps | Sweep* (17 files) | 5,008 | 76 / 24 |
| F27 audits | Audit* (6 files) | 1,535 | 95 / 5 |
| F28, F32 dialogue builder, Lua | Talk, LuaFix, LuaLint | 579 | 0 / 100 |
| F30 scheduling | Scheduler, FragmentKeeper, ContinueGuard | 650 | 5 / 95 |
| F31 saves | NewGameReset, EntityReload, StableHash | 337 | 0 / 100 |
| F33-F34 dev tools, presentation | SelfTest, Trace, WarDebug, WarProbe, MainMenuBadge, Polyfills, Core | 1,491 | 5 / 95 |
| **Total** | **114 files** | **46,851** | **≈ 65 / 35** |

\* StrategicMap (F26) is counted with the map group.

Content counts: about 25 new conversations and ~120 vanilla conversations patched; ~1,000 replace/insert/choice operations
before expansion; 50 new decrees, ~78 vanilla decrees edited, 650 approval entities; 31 HUD lines, 9 Overview cards, ~120
recompute rows; ~95 news keys, ~110 report sites, 23 news and ~42 reports hidden, ~90 vanilla texts rewritten or appended; 5 new
and 22 amended codex entries; 16 city events; 3 treaty panels with 19 pages and 75 clauses; 6 levers; 8 call conversations; 134 map
tiles.

---

## 6. Open questions

Behaviour that couldn't be settled from the code:

1. **Custom reports across loads.** News is archived and replayed; reports from `AddCustomReport` are only de-duplicated within the
   turn. Whether SMK saves them is not in this repo.
2. **HUD lines at turn change.** Per-turn lines are assumed to apply through vanilla's modifier totals; `WarDecrees.Tick` exists for
   resources without a HUD stat, which suggests only HUD-stat resources apply automatically. Not verified.
3. **Recompute entry names and order.** Rows target entries such as `HouseOpinions_DecreesSeven`, `HouseOpinions_DialoguesTwelve`,
   `SuOmina_Power`, `Diplomacy_GlobalPerceptionMisc`; whether all exist, and in what order rows run, was not checked against data
   (Royal Decrees relies on "appended last overrides").
4. **The treaty bar.** Leverage is recounted after the panel because vanilla's bar and variable drift; the cause is not documented.
5. **City event "again" text** is computed at phase setup, not when the event fires, so a city lost and retaken inside one phase keeps
   the old text. Whether that is intended is unclear.
6. **Phase numbering after a hold.** Phases are tied to turns (`PhaseForTurn = turn - 3`), while the aim is the first objective
   not yet taken. So a hold on Turn 4 means no "Phase I" is ever fought, and Turn 5 fights "Phase II" against the Harbor aim. I
   didn't trace whether every title, report and council text reads correctly in that case. The kit's War type has to choose:
   phases bound to turns, or phases counted by offensives.
7. **Same-turn ceasefire timing.** The council's "Truce" branch handles a ceasefire accepted by phone earlier the same turn; the exact
   ordering guarantee is in the scheduler tiers, not tested here.
8. **Conflicting edits.** Several modules edit the same vanilla node (e.g. EarlyT6 and SweepEarlyReligion on ReligionBriefing [741]);
   there is no documented precedence rule.
9. **Unused machinery.** `SweepLateKit`'s option and decree condition operations, `ZilleMapSwap.WidenBounds`,
   `WarProbe.SetupDebugWar`, the legacy `WarRoom` call and `sweep-partial/` are unused or dead.
10. **Hidden effects in news code.** The defector report lowers strength (`WorldVoices`), the bonds report spends budget; the House
    vote change and score nudges sit in "sweeps". These are mechanics filed as text.

Questions for 4.0 (from the reading; answers decide the kit's design):

11. Is the war layer (`WarOperationData`, `WarTileData`, `WarConfiguration`, unit types, the war map prefab) still ScriptableObjects and
    prefabs in 4.0 (`veins-notes.md` open question 8)? `OperationData`, `WarFragmentData` and `MapTokenData` are JSON entities.
12. Does Veins recompute stats every fragment like 3.1 (so *StandingEffect* rows remain the only lasting effect)? Do the
    conditional instruction entities keep their names?
13. How do conditions, hiding and choice ordering work in Veins graphs (condition nodes with two pins, choices behind hubs sorted by
    canvas position)? Every 3.1 priority trick must become a graph rewrite.
14. Is there a stable mapping from 3.1 entry ids to 4.0 hex ids, and did vanilla text or structure change in 4.0?
15. Does MoonSharp still fail on `A and not (B)`?
16. Do checkpoints save the mod's variable sets?
17. Is news/report text re-evaluated when the archive is reopened (decides whether "latched" text is a kit feature)?
18. What are 4.0's equivalents of `AddCustomReport`, `DecisionManager.AddOption`, `ShowPagedDecisionsPanel`, `EnableNews`,
    `EnableCodexEntry`, `AddTokenStatusImmediately`, and are they in the 147 exported Lua functions?

---

## 7. Design risks for the kit

1. **The war engine is not data.** The mod's core (F4 to F7, F9) builds `WarOperationData` ScriptableObjects at runtime, hijacks the
   Pales map prefab, and patches seven war-engine methods, including IL2CPP coroutine `MoveNext`s whose generated names
   (`_SetupCoroutine_d__61`) change between builds. A JSON-only kit can't express a new war unless the runtime ships a war-map and
   operation loader of its own. This is the biggest single piece of kit runtime work, and it must be re-checked against 4.0's code.
2. **Vanilla patches are anchored on 3.1 ids and Pixel Crushers semantics.** About 1,000 patch operations use integer entry ids,
   hand-copied parent lists and link priorities. In Veins every one becomes a graph rewrite (condition node + rewiring), and every id
   needs a crosswalk by speaker, text and position. Patch operations need fingerprints and a drift report from the start, or game
   updates will silently strand content.
3. **Lasting effects need a first-class type.** Over 120 recompute rows exist because vanilla recomputes many stats; if the kit only
   offers one-off effects, writers will produce effects that vanish.
4. **Combinatorial content.** Much of the size is per-subset and per-count expansion. Without placeholders, list joining, plurals and a
   built-in war context (F29), writers will rebuild those loops by hand in forms, which is unworkable.
5. **Dynamic scheduling.** Many scenes are offered mid-step from code and ordered by tiers relative to vanilla scenes and the war table.
   Static `$steps` placement covers fixed scenes; the kit still needs ordering groups and "blocks X" flags evaluated at run time.
6. **Five outcome vocabularies and three text-rewrite engines** with slightly different rules (first non-null, first true, append only
   if no rewrite) must collapse into one outcome enum and one TextOverride rule, or the rebuild will not behave like the original.
7. **Mechanics hidden in content** (strength changes in news, budget in reports, vote shifts in sweeps, C# closures on decree enactment
   and city events) must become explicit effect fields, or the rebuild will miss them.
8. **Persistence differences.** 3.1 re-applied in-memory edits every step; 4.0's save stores `entityUpdates` (field changes). Runtime
   text swaps could leak into saves unless variants are modelled as data evaluated at display time.
