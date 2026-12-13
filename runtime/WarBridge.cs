using System.Text.Json;
using System.Text.Json.Nodes;
using HarmonyLib;
using Il2Cpp;
using UnityEngine;
using IlList = Il2CppSystem.Collections.Generic;

namespace ModKit.Runtime;

/// <summary>
/// The war bridges: build the game's war board for a mod's operation from its kit file (hook 1), swap in the
/// operation's own war settings while it runs (hook 4), add the mod's objectives (hook 3), and write the war index.
///
/// Hook 1 sits on the first step of <c>WarFlowManager.SetupWarFragmentCoroutine</c> (its MoveNext at state 0): IL2CPP
/// inlines <c>WarOperationManager.Setup</c> into that coroutine, so a patch on Setup itself never runs. There the
/// phase's fragment names its operation; for a mod operation a fresh <c>WarOperationData</c> is built from the kit
/// data on top of the template operation and put in <c>Managers.operations</c>, replacing the one built for an earlier
/// phase. The coroutine then picks it by name, as for the game's own operations, and only after that restores a saved
/// board (<c>WarTokenManager.SetupFromSaveData</c> and friends), so a loaded save finds the operation in place. Saves
/// hold names only (fragment, unit types, tiles, objectives), and the board is rebuilt from the same kit data each
/// time, so nothing of the mod has to be saved by the runtime.
/// </summary>
static class WarBridge
{
    /// <summary>The mod operation now set up (its settings are in force), or null.</summary>
    static string _current;
    /// <summary>The resolved board of the mod operation now set up (its objectives with references filled in).</summary>
    static WarOpSpec _plan;
    static GameObject _holder;
    /// <summary>The game's war settings before a mod operation changed them, to put back.</summary>
    static Dictionary<string, object> _saved;
    static bool _indexWritten;

    static void Log(string s) => Plugin.Log.Msg("War: " + s);
    static void Warn(string s) => Plugin.Log.Warning("War: " + s);

    /// <summary>The first step of setting up a war phase.</summary>
    public static void OnPhaseSetup(WarFragmentData fragment)
    {
        RestoreSettings();
        _current = null; _plan = null;
        var opName = fragment?.WarFragmentProperties?.Operation;
        if (string.IsNullOrEmpty(opName) || !Kit.Operations.TryGetValue(opName, out var spec)) { WarMapBridge.Prepare(null); return; }
        var mgr = Managers.Instance;
        var ops = mgr?.operations;
        if (ops == null) { Warn($"{opName}: the war managers are not there; the operation can't be built."); return; }

        WarOperation template = null;
        WarMapSpec map = null;
        if (spec.Map != null)
        {
            if (!Kit.WarMaps.TryGetValue(spec.Map, out map)) { Warn($"{opName}: the war map {spec.Map} is not loaded; the operation can't be built."); WarMapBridge.Prepare(null); return; }
        }
        else
        {
            foreach (var o in ops) if (o?.warOperationData != null && o.warOperationData.operationNameInDatabase == spec.Template) { template = o; break; }
            if (template == null) Warn($"{opName}: the template operation {spec.Template} is not in the game; building from the mod's data alone.");
        }
        WarMapBridge.Prepare(map);
        try { UnitBridge.OnWarSetup(Config(mgr)); } catch (Exception e) { Warn("mod unit types: " + e.Message); }
        var units = UnitTypes(mgr);
        var problems = new List<string>();
        var plan = WarKit.Resolve(spec, map != null ? WarMapKit.AsTemplate(map) : template != null ? FromGame(template.warOperationData) : null,
            cond => VeinsLuaHelper.IsTrue(cond), new HashSet<string>(units.Keys, StringComparer.Ordinal), problems,
            name => Kit.Objectives.TryGetValue(name, out var o) ? o : null, UnitBridge.ClassOf);
        foreach (var p in problems) Warn($"{spec.Mod}: {opName}: {p}");

        var data = Build(plan, template?.warOperationData, units);
        for (int i = ops.Count - 1; i >= 0; i--)
        {
            var o = ops[i];
            if (o?.warOperationData != null && o.warOperationData.operationNameInDatabase == opName)
            {
                ops.RemoveAt(i);
                if (o.gameObject != null && o.gameObject.transform.parent == Holder().transform) UnityEngine.Object.Destroy(o.gameObject);
            }
        }
        var go = new GameObject("ModKit " + opName);
        go.transform.SetParent(Holder().transform, false);
        // The camera opens the phase over the operation's own object: the template's place on the table (a mod map
        // moves it over its tiles when it is built).
        if (template != null) go.transform.position = template.transform.position;
        // The game's naval blockades name Pales sea tiles: on a mod map there are none unless the operation sets some.
        if (map != null && plan.Settings?.Blockades == null) { plan.Settings ??= new WarSettings(); plan.Settings.Blockades = new(); }
        var wop = go.AddComponent<WarOperation>();
        wop.warOperationData = data;
        ops.Add(wop);
        _current = opName; _plan = plan;
        WarMapBridge.Operation = wop;
        ApplySettings(plan.Settings, mgr);
        Log($"{spec.Mod}: built {opName} on {(map != null ? "the mod war map " + map.Name : spec.Template)}: {plan.Tiles.Count} tiles, {plan.SupplyLines.Count} supply lines, " +
            $"{plan.EnemyUnits.Sum(g => g.Units.Count)} enemy units in {plan.EnemyUnits.Count} layout(s), {plan.Events.Count} event(s), " +
            $"{plan.Objectives.Count} objective(s){(plan.Settings?.Any == true ? ", own settings" : "")}.");
    }

    static GameObject Holder()
    {
        if (_holder == null)
        {
            _holder = new GameObject("ModKit War Operations");
            UnityEngine.Object.DontDestroyOnLoad(_holder);
        }
        return _holder;
    }

    // --- unit types: every one the game's war data references, by asset name ---
    static Dictionary<string, WarUnitTypeData> UnitTypes(Managers mgr)
    {
        var d = new Dictionary<string, WarUnitTypeData>(StringComparer.Ordinal);
        void Add(WarUnitTypeData u) { if (u != null && !string.IsNullOrEmpty(u.name)) d.TryAdd(u.name, u); }
        void AddAll(IlList.List<WarUnitTypeData> l) { if (l != null) foreach (var u in l) Add(u); }
        void AddTokens(IlList.List<ConditionalWarTokenData> gs) { if (gs != null) foreach (var g in gs) if (g?.tokens != null) foreach (var t in g.tokens) Add(t?.unitType); }
        var cfg = Config(mgr);
        if (cfg != null)
        {
            AddAll(cfg.allWarUnitTypeDatas); AddAll(cfg.reinforcementsUnitTypeDatas); AddAll(cfg.resistanceUnitTypeDatas);
            Add(cfg.paratrooperUnitTypeData); Add(cfg.marineUnitTypeData); Add(cfg.airStrikeUnitTypeData); Add(cfg.airSupportUnitTypeData);
        }
        if (mgr?.operations != null)
            foreach (var o in mgr.operations)
            {
                var w = o?.warOperationData;
                if (w == null || Kit.Operations.ContainsKey(w.operationNameInDatabase ?? "")) continue;
                AddTokens(w.enemyTokens); AddTokens(w.enemyTokenOverrides); AddTokens(w.playerCityTokens); AddTokens(w.enemyCityTokens);
                AddTokens(w.playerCityTokenOverrides); AddTokens(w.enemyCityTokenOverrides);
            }
        // The mods' own unit types (kit/UnitType.json).
        try { foreach (var u in UnitBridge.All()) d[u.name] = u; } catch (Exception e) { Warn("mod unit types: " + e.Message); }
        // Unit types a mod names that no operation uses yet: load them as the game does (directory/name).
        try
        {
            string dir = null;
            foreach (var m in Resources.FindObjectsOfTypeAll<WarTokenManager>()) { dir = m.unitTypesDirectory; if (!string.IsNullOrEmpty(dir)) break; }
            if (!string.IsNullOrEmpty(dir))
                foreach (var op in Kit.Operations.Values)
                    foreach (var g in new[] { op.EnemyUnits, op.EnemyUnitOverrides, op.PlayerCities, op.EnemyCities })
                        foreach (var grp in g ?? new())
                            foreach (var u in grp.Units)
                                if (!d.ContainsKey(u.Unit) && !Kit.UnitTypes.ContainsKey(u.Unit))
                                    try { Add(AssetLoader.LoadAsset<WarUnitTypeData>(dir + "/" + u.Unit, FileExtension.ScriptableObject)); } catch { }
        }
        catch (Exception e) { Warn("loading unit types by name failed: " + e.Message); }
        return d;
    }

    static WarConfiguration Config(Managers mgr)
    {
        try { return mgr?.WarFlowManager?.warConfiguration; } catch { return null; }
    }

    // --- game → kit shape (templates and the war index) ---
    static List<string> L(IlList.List<string> l) { var r = new List<string>(); if (l != null) foreach (var s in l) r.Add(s); return r; }

    internal static WarOpSpec FromGame(WarOperationData w)
    {
        static List<TileGroup> Tiles(IlList.List<ConditionalWarTileData> gs)
        {
            var r = new List<TileGroup>();
            if (gs != null) foreach (var g in gs)
            {
                var tg = new TileGroup { When = g?.condition ?? "" };
                if (g?.tiles != null) foreach (var t in g.tiles) if (t != null) tg.Tiles.Add(TileOf(t));
                r.Add(tg);
            }
            return r;
        }
        static List<UnitGroup> Units(IlList.List<ConditionalWarTokenData> gs)
        {
            var r = new List<UnitGroup>();
            if (gs != null) foreach (var g in gs)
            {
                var ug = new UnitGroup { When = g?.condition ?? "" };
                if (g?.tokens != null) foreach (var t in g.tokens)
                    if (t != null) ug.Units.Add(new UnitPlace { Tile = t.startingTileName, Unit = t.unitType != null ? t.unitType.name : "", Side = t.allegiance.ToString() });
                r.Add(ug);
            }
            return r;
        }
        var op = new WarOpSpec
        {
            Operation = w.operationNameInDatabase, Tiles = L(w.includedTileNames),
            SupplyLines = new(), TileSetups = Tiles(w.tileData), TileOverrides = Tiles(w.tileDataOverrides),
            EnemyUnits = Units(w.enemyTokens), EnemyUnitOverrides = Units(w.enemyTokenOverrides),
            PlayerCities = Units(w.playerCityTokens), EnemyCities = Units(w.enemyCityTokens), Events = new(),
        };
        if (w.supplyLines != null) foreach (var s in w.supplyLines) if (s != null) op.SupplyLines.Add(L(s.tileNames));
        if (w.warFlowEvents != null) foreach (var g in w.warFlowEvents) if (g?.events != null) foreach (var e in g.events)
            op.Events.Add(new WarEvent { On = "turn", When = g.condition ?? "", Phase = e.phaseNo, Turn = e.turnNo, Fragment = e.storyFragmentNameInDatabase, Once = e.isOneTimeEvent });
        if (w.tileAllegianceChangeEvents != null) foreach (var g in w.tileAllegianceChangeEvents) if (g?.events != null) foreach (var e in g.events)
            op.Events.Add(new WarEvent { On = "capture", When = g.condition ?? "", Tile = e.tileName, To = e.onAllegianceChangedTo.ToString(), Fragment = e.storyFragmentNameInDatabase, Once = e.isOneTimeEvent });
        if (w.onStartBattleEvents != null) foreach (var g in w.onStartBattleEvents) if (g?.events != null) foreach (var e in g.events)
            op.Events.Add(new WarEvent { On = "battle", When = g.condition ?? "", Tile = e.tileName, TileSide = e.tileAllegiance.ToString(), Attacker = e.attackersAllegiance.ToString(), Fragment = e.storyFragmentNameInDatabase, Once = e.isOneTimeEvent });
        if (w.tileUnitActionEvents != null) foreach (var g in w.tileUnitActionEvents) if (g?.events != null) foreach (var e in g.events)
            op.Events.Add(new WarEvent { On = "unitAction", When = g.condition ?? "", Tile = e.tileName, Side = e.originTokenAllegiance.ToString(), Action = e.tokenActionType.ToString(), Instruction = e.instruction, Once = e.isOneTimeEvent });
        return op;
    }

    static TileSetup TileOf(WarTileData t)
    {
        var flags = new List<string>();
        if (t.isInitialDeploymentTile) flags.Add("deployment");
        if (t.isBorderTile) flags.Add("border");
        if (t.isShoreTile) flags.Add("shore");
        if (t.isAntiAirTile) flags.Add("antiAir");
        if (t.isCoastalArtilleryTile) flags.Add("coastalArtillery");
        if (t.isEnemyAirfield) flags.Add("enemyAirfield");
        if (t.isSupplyLineConnectionBroken) flags.Add("supplyBroken");
        return new TileSetup
        {
            Tile = t.tileName, Type = t.tileType.ToString(), Ground = t.groundType.ToString(), Owner = t.startingAllegiance.ToString(),
            Fort = t.fortLevel, Defence = t.tileDefenceType.ToString(), Flags = flags,
        };
    }

    // --- kit plan → the game's WarOperationData ---
    static WarOperationData Build(WarOpSpec p, WarOperationData template, Dictionary<string, WarUnitTypeData> units)
    {
        // Tile stat changes are not in the kit: keep the template's for each tile.
        var stat = new Dictionary<string, IlList.List<WarTile.WarTileStatChange>>(StringComparer.Ordinal);
        if (template?.tileData != null) foreach (var g in template.tileData) if (g?.tiles != null) foreach (var t in g.tiles)
            if (t?.tileName != null && t.warTileStatChanges != null) stat.TryAdd(t.tileName, t.warTileStatChanges);

        var d = ScriptableObject.CreateInstance<WarOperationData>();
        d.name = p.Operation;
        d.hideFlags = HideFlags.DontUnloadUnusedAsset;
        d.operationNameInDatabase = p.Operation;
        d.includedTileNames = Strs(p.Tiles);
        d.supplyLines = new IlList.List<WarSupplyLine>();
        foreach (var l in p.SupplyLines) d.supplyLines.Add(new WarSupplyLine { tileNames = Strs(l), tiles = new IlList.List<WarTile>() });

        IlList.List<ConditionalWarTileData> TileGroups(List<TileGroup> gs)
        {
            var r = new IlList.List<ConditionalWarTileData>();
            foreach (var g in gs)
            {
                var c = new ConditionalWarTileData { condition = g.When ?? "", tiles = new IlList.List<WarTileData>() };
                foreach (var t in g.Tiles)
                {
                    var f = t.Flags ?? new();
                    c.tiles.Add(new WarTileData
                    {
                        tileName = t.Tile, tileType = Enum.Parse<WarTile.TileType>(t.Type), groundType = Enum.Parse<WarTile.GroundType>(t.Ground),
                        startingAllegiance = Enum.Parse<WarToken.WarAllegiance>(t.Owner), fortLevel = t.Fort ?? 0,
                        tileDefenceType = Enum.Parse<WarTile.TileDefenceType>(t.Defence),
                        isInitialDeploymentTile = f.Contains("deployment"), isBorderTile = f.Contains("border"), isShoreTile = f.Contains("shore"),
                        isAntiAirTile = f.Contains("antiAir"), isCoastalArtilleryTile = f.Contains("coastalArtillery"), isEnemyAirfield = f.Contains("enemyAirfield"),
                        isSupplyLineConnectionBroken = f.Contains("supplyBroken"),
                        warTileStatChanges = stat.TryGetValue(t.Tile, out var sc) ? sc : new IlList.List<WarTile.WarTileStatChange>(),
                    });
                }
                r.Add(c);
            }
            return r;
        }
        IlList.List<ConditionalWarTokenData> UnitGroups(List<UnitGroup> gs)
        {
            var r = new IlList.List<ConditionalWarTokenData>();
            foreach (var g in gs)
            {
                var c = new ConditionalWarTokenData { condition = g.When ?? "", tokens = new IlList.List<WarTokenData>() };
                foreach (var u in g.Units)
                    if (units.TryGetValue(u.Unit, out var ut))
                        c.tokens.Add(new WarTokenData { startingTileName = u.Tile, unitType = ut, allegiance = Enum.Parse<WarToken.WarAllegiance>(u.Side), guid = "", isDeployedWithInstruction = false });
                r.Add(c);
            }
            return r;
        }
        d.tileData = TileGroups(p.TileSetups);
        d.tileDataOverrides = TileGroups(p.TileOverrides);
        d.enemyTokens = UnitGroups(p.EnemyUnits);
        d.enemyTokenOverrides = UnitGroups(p.EnemyUnitOverrides);
        d.playerCityTokens = UnitGroups(p.PlayerCities);
        d.enemyCityTokens = UnitGroups(p.EnemyCities);
        d.playerCityTokenOverrides = new IlList.List<ConditionalWarTokenData>();
        d.enemyCityTokenOverrides = new IlList.List<ConditionalWarTokenData>();

        // Events: the mod's whose rule holds now (WarKit.Resolve), in one group without a rule.
        var flow = new ConditionalWarFlowEvent { condition = "", events = new IlList.List<WarFlowEvent>() };
        var capture = new ConditionalTileAllegianceChangeEvent { condition = "", events = new IlList.List<TileAllegianceChangeEvent>() };
        var battle = new ConditionalWarStartBattleEvent { condition = "", events = new IlList.List<WarStartBattleEvent>() };
        var action = new ConditionalTileUnitActionEvent { condition = "", events = new IlList.List<TileUnitActionEvent>() };
        foreach (var e in p.Events)
            switch (e.On)
            {
                case "turn": flow.events.Add(new WarFlowEvent { phaseNo = e.Phase, turnNo = e.Turn, storyFragmentNameInDatabase = e.Fragment, isOneTimeEvent = e.Once }); break;
                case "capture": capture.events.Add(new TileAllegianceChangeEvent { tileName = e.Tile, onAllegianceChangedTo = Enum.Parse<WarToken.WarAllegiance>(e.To), storyFragmentNameInDatabase = e.Fragment, isOneTimeEvent = e.Once }); break;
                case "battle": battle.events.Add(new WarStartBattleEvent { tileName = e.Tile, tileAllegiance = Enum.Parse<WarToken.WarAllegiance>(e.TileSide), attackersAllegiance = Enum.Parse<WarToken.WarAllegiance>(e.Attacker), storyFragmentNameInDatabase = e.Fragment, isOneTimeEvent = e.Once }); break;
                case "unitAction": action.events.Add(new TileUnitActionEvent { tileName = e.Tile, originTokenAllegiance = Enum.Parse<WarToken.WarAllegiance>(e.Side), tokenActionType = Enum.Parse<WarToken.TokenActionType>(e.Action), instruction = e.Instruction, isOneTimeEvent = e.Once }); break;
            }
        d.warFlowEvents = new IlList.List<ConditionalWarFlowEvent>(); d.warFlowEvents.Add(flow);
        d.tileAllegianceChangeEvents = new IlList.List<ConditionalTileAllegianceChangeEvent>(); d.tileAllegianceChangeEvents.Add(capture);
        d.onStartBattleEvents = new IlList.List<ConditionalWarStartBattleEvent>(); d.onStartBattleEvents.Add(battle);
        d.tileUnitActionEvents = new IlList.List<ConditionalTileUnitActionEvent>(); d.tileUnitActionEvents.Add(action);
        return d;
    }

    static IlList.List<string> Strs(IEnumerable<string> s) { var l = new IlList.List<string>(); foreach (var x in s) l.Add(x); return l; }

    // --- hook 4: per-operation settings ---
    static void ApplySettings(WarSettings s, Managers mgr)
    {
        if (s == null || !s.Any) return;
        var c = Config(mgr);
        if (c == null) { Warn("no war configuration; the operation's own settings are not used."); return; }
        _saved = new()
        {
            ["turn"] = c.phaseWarTurnLimit, ["rt"] = c.enemyReinforcementThreshold, ["rn"] = c.enemyReinforcementNumber, ["pc"] = c.enemyParatrooperChance,
            ["asd"] = c.airStrikeBaseDamage, ["asv"] = c.airSupportBaseValue, ["eac"] = c.startingEnemyAirStrikeChance, ["eai"] = c.enemyAirStrikeChanceIncrease,
            ["mi"] = c.warMapIntroTrackName, ["ml"] = c.warMapLoopTrackName, ["bl"] = c.navalBlockades,
        };
        if (s.TurnLimit is int a) c.phaseWarTurnLimit = a;
        if (s.ReinforcementThreshold is int b) c.enemyReinforcementThreshold = b;
        if (s.ReinforcementCount is int rn) c.enemyReinforcementNumber = rn;
        if (s.ParatrooperChance is int pc) c.enemyParatrooperChance = pc;
        if (s.AirStrikeDamage is int asd) c.airStrikeBaseDamage = asd;
        if (s.AirSupportValue is int asv) c.airSupportBaseValue = asv;
        if (s.EnemyAirStrikeChance is int eac) c.startingEnemyAirStrikeChance = eac;
        if (s.EnemyAirStrikeChanceIncrease is int eai) c.enemyAirStrikeChanceIncrease = eai;
        if (!string.IsNullOrEmpty(s.MusicIntro)) c.warMapIntroTrackName = s.MusicIntro;
        if (!string.IsNullOrEmpty(s.MusicLoop)) c.warMapLoopTrackName = s.MusicLoop;
        if (s.Blockades != null)
        {
            var l = new IlList.List<WarNavalBlockade>();
            foreach (var b2 in s.Blockades)
                l.Add(new WarNavalBlockade { blockadeTriggerTilesNames = Strs(b2.Triggers), blockadedTilesNames = Strs(b2.Blocked) });
            c.navalBlockades = l;
        }
    }

    public static void RestoreSettings()
    {
        if (_saved == null) return;
        var c = Config(Managers.Instance);
        if (c != null)
        {
            c.phaseWarTurnLimit = (int)_saved["turn"]; c.enemyReinforcementThreshold = (int)_saved["rt"]; c.enemyReinforcementNumber = (int)_saved["rn"];
            c.enemyParatrooperChance = (int)_saved["pc"]; c.airStrikeBaseDamage = (int)_saved["asd"]; c.airSupportBaseValue = (int)_saved["asv"];
            c.startingEnemyAirStrikeChance = (int)_saved["eac"]; c.enemyAirStrikeChanceIncrease = (int)_saved["eai"];
            c.warMapIntroTrackName = (string)_saved["mi"]; c.warMapLoopTrackName = (string)_saved["ml"];
            c.navalBlockades = (IlList.List<WarNavalBlockade>)_saved["bl"];
        }
        _saved = null;
    }

    // --- hook 3: objectives ---
    /// <summary>Adds the mod objectives to the war's objective list: every kit/Objective.json objective whose tile is on
    /// the war map now loaded (a change can start any of them), and the objectives written inline in operations.</summary>
    public static void AddObjectives(WarObjectiveManager m)
    {
        var all = m?.allObjectives;
        if (all == null) return;
        var have = new HashSet<string>(StringComparer.Ordinal);
        foreach (var o in all) if (o != null) have.Add(o.name);
        var onMap = new HashSet<string>(StringComparer.Ordinal);
        try { foreach (var t in UnityEngine.Object.FindObjectsOfType<WarTile>()) if (t != null) onMap.Add(TileName(t)); } catch { }
        int added = 0;
        var skipped = new List<string>();
        void Add(ObjectiveSpec x)
        {
            if (have.Contains(x.Name)) return;
            if (onMap.Count > 0 && !onMap.Contains(x.Tile)) { skipped.Add($"{x.Name} (tile {x.Tile})"); return; }
            var o = ScriptableObject.CreateInstance<WarObjectiveData>();
            o.name = x.Name;
            o.hideFlags = HideFlags.DontUnloadUnusedAsset;
            o.objectiveName = x.Title; o.objectiveDescription = x.Description;
            o.objectiveNameLocaId = ""; o.objectiveDescriptionLocaId = "";
            o.objectiveCompletionLogic = WarObjectiveData.WarObjectiveCompletionLogic.PlayerCaptureTile;
            o.tileName = x.Tile; o.onStart = x.OnStart ?? ""; o.onComplete = x.OnComplete ?? "";
            o.state = WarObjectiveData.WarObjectiveState.Inactive;
            all.Add(o);
            have.Add(x.Name);
            added++;
        }
        foreach (var x in Kit.Objectives.Values) Add(x);
        foreach (var op in Kit.Operations.Values)
            foreach (var x in op.Objectives ?? new())
                if (!x.Ref) Add(x);
        if (added > 0 || skipped.Count > 0)
            Log($"objectives: {added} mod objective(s) added{(skipped.Count > 0 ? $"; not on this war map: {string.Join(", ", skipped.Take(8))}" : "")}.");
    }

    /// <summary>After a fresh setup of a mod operation's phase: start the objectives that start with it.</summary>
    public static void StartObjectives()
    {
        if (_current == null || _plan == null) return;
        foreach (var x in _plan.Objectives ?? new())
            if (x.StartWithOperation)
                try { VeinsLuaHelper.RunInstant($"StartObjective(\"{x.Name}\");"); Log($"{_current}: objective {x.Name} started (tile {x.Tile})."); }
                catch (Exception e) { Warn($"{_current}: objective {x.Name} could not start: {e.Message}"); }
    }

    // --- the war index ---
    public static void WriteIndex()
    {
        // On a mod war map the table holds the mod's tiles, not the game's: the index is written from a Pales war.
        if (_indexWritten || WarMapBridge.Active != null) return;
        _indexWritten = true;
        try
        {
            var path = Path.Combine(Plugin.ModsDir, WarIndex.FileName);
            var stamp = $"{Application.version}|runtime {Plugin.Version}|war-index {WarIndex.Format}";
            JsonObject old = null;
            try { if (File.Exists(path)) old = JsonNode.Parse(File.ReadAllText(path)) as JsonObject; } catch { }
            if (old != null && old["stamp"]?.GetValue<string>() == stamp && old["source"]?.GetValue<string>() == "game") return;
            var sw = System.Diagnostics.Stopwatch.StartNew();
            var doc = Collect(stamp, old);
            Files.WriteAtomic(path, doc.ToJsonString(Files.Json));
            Log($"war index written ({doc["map"]?["tiles"]?.AsArray().Count ?? 0} tiles) in {sw.ElapsedMilliseconds} ms: {path}");
        }
        catch (Exception e) { Warn("war index failed: " + e); }
    }

    static JsonObject Collect(string stamp, JsonObject old)
    {
        var mgr = Managers.Instance;
        // Tiles: every WarTile of the loaded war map, in the map's own space.
        var tiles = new List<WarTile>();
        foreach (var t in Resources.FindObjectsOfTypeAll<WarTile>()) if (t != null && t.gameObject.scene.IsValid()) tiles.Add(t);
        Transform root = null;
        if (tiles.Count > 0)
        {
            root = tiles[0].transform.parent;
            for (var x = tiles[0].transform.parent; x != null; x = x.parent) if (x.name.StartsWith("Map_", StringComparison.Ordinal)) { root = x; break; }
        }
        var oldShapes = new Dictionary<string, JsonNode>(StringComparer.Ordinal);
        if (old?["map"]?["tiles"] is JsonArray ot)
            foreach (var t in ot) if (t?["name"]?.GetValue<string>() is string n && t["shape"] is JsonArray sh && sh.Count > 0) oldShapes[n] = JsonNode.Parse(sh.ToJsonString());
        var tileArr = new List<(string name, JsonObject o)>();
        var nameOf = new Dictionary<IntPtr, string>();
        foreach (var t in tiles) nameOf[t.Pointer] = TileName(t);
        foreach (var t in tiles)
        {
            var name = nameOf[t.Pointer];
            var d = t.currentWarTileData;
            var p = root != null ? root.InverseTransformPoint(t.transform.position) : t.transform.localPosition;
            var ls = t.transform.lossyScale; var rs = root != null ? root.lossyScale : Vector3.one;
            double w = rs.x != 0 ? ls.x / rs.x : ls.x, h = rs.y != 0 ? ls.y / rs.y : ls.y;
            var nb = new List<string>();
            if (t.adjacentWarTiles != null) foreach (var a in t.adjacentWarTiles) if (a != null && nameOf.TryGetValue(a.Pointer, out var an)) nb.Add(an);
            nb = nb.Distinct().ToList(); nb.Sort(WarIndex.CompareTiles);
            JsonNode shape = null;
            try { shape = TileShape(t, p.x, p.y, w, h); } catch { }
            if ((shape == null || shape.AsArray().Count == 0) && oldShapes.TryGetValue(name, out var keep)) shape = keep;
            tileArr.Add((name, new JsonObject
            {
                ["name"] = name, ["type"] = d?.tileType.ToString() ?? "Land", ["ground"] = d?.groundType.ToString() ?? "Default",
                ["shore"] = d?.isShoreTile ?? false, ["defence"] = d?.tileDefenceType.ToString() ?? "None",
                ["neighbours"] = new JsonArray(nb.Select(x => (JsonNode)JsonValue.Create(x)).ToArray()),
                ["centre"] = new JsonArray(WarIndex.R4(p.x), WarIndex.R4(p.y)), ["size"] = new JsonArray(WarIndex.R4(w), WarIndex.R4(h)),
                ["shape"] = shape ?? new JsonArray(),
            }));
        }
        tileArr.Sort((a, b) => WarIndex.CompareTiles(a.name, b.name));
        JsonNode bounds = null;
        if (root != null)
        {
            float x0 = float.MaxValue, y0 = float.MaxValue, x1 = float.MinValue, y1 = float.MinValue;
            for (int i = 0; i < root.childCount; i++)
            {
                var c = root.GetChild(i);
                if (!c.name.StartsWith("Pales Map_", StringComparison.Ordinal) && !c.name.StartsWith("Map_", StringComparison.Ordinal)) continue;
                var cp = c.localPosition; var cs = c.localScale;
                x0 = Math.Min(x0, cp.x - cs.x / 2); x1 = Math.Max(x1, cp.x + cs.x / 2); y0 = Math.Min(y0, cp.y - cs.y / 2); y1 = Math.Max(y1, cp.y + cs.y / 2);
            }
            if (x0 < x1) bounds = new JsonArray(WarIndex.R4(x0), WarIndex.R4(y0), WarIndex.R4(x1), WarIndex.R4(y1));
        }
        if (bounds == null && tileArr.Count > 0)
        {
            double X(JsonObject o, int i, int s) => (double)o["centre"][i] + s * (double)o["size"][i] / 2;
            bounds = new JsonArray(WarIndex.R4(tileArr.Min(t => X(t.o, 0, -1))), WarIndex.R4(tileArr.Min(t => X(t.o, 1, -1))),
                WarIndex.R4(tileArr.Max(t => X(t.o, 0, 1))), WarIndex.R4(tileArr.Max(t => X(t.o, 1, 1))));
        }
        var map = tileArr.Count > 0
            ? new JsonObject { ["name"] = root != null ? root.name.Replace("(Clone)", "").Trim() : "Map_Rizia_PalesWar", ["pack"] = "StoryPack_Rizia",
                ["bounds"] = bounds ?? new JsonArray(0, 0, 0, 0), ["tiles"] = new JsonArray(tileArr.Select(t => (JsonNode)t.o).ToArray()) }
            : (old?["map"] != null ? JsonNode.Parse(old["map"].ToJsonString()) : null) ?? new JsonObject { ["name"] = "", ["pack"] = "StoryPack_Rizia", ["bounds"] = new JsonArray(0, 0, 0, 0), ["tiles"] = new JsonArray() };

        var units = UnitTypes(mgr).Values.Where(u => !Kit.UnitTypes.ContainsKey(u.name)).OrderBy(u => u.name, StringComparer.Ordinal).Select(u => (JsonNode)new JsonObject
        {
            ["name"] = u.name, ["title"] = u.unitName, ["class"] = u.unitType.ToString(), ["side"] = u.unitAlignment.ToString(),
            ["organization"] = u.organization, ["attack"] = u.attack, ["defence"] = u.defence, ["landSupport"] = u.landSupport, ["navalSupport"] = u.navalSupport,
            ["trainable"] = u.isTrainable, ["canBlockade"] = u.canBlockade, ["capturedVariable"] = u.isCityCapturedVariableName ?? "", ["totalVariable"] = u.unitTotalCountVariableName ?? "",
        }).ToArray();
        var mine = new HashSet<string>(StringComparer.Ordinal);
        foreach (var kop in Kit.Operations.Values) foreach (var ko in kop.Objectives ?? new()) mine.Add(ko.Name);
        foreach (var ko in Kit.Objectives.Keys) mine.Add(ko);
        var objectives = new List<JsonNode>();
        var om = mgr?.WarObjectiveManager;
        if (om?.allObjectives != null)
            foreach (var o in om.allObjectives)
                if (o != null && !mine.Contains(o.name))
                    objectives.Add(new JsonObject { ["name"] = o.name, ["title"] = o.objectiveName, ["description"] = o.objectiveDescription, ["tile"] = o.tileName, ["onStart"] = o.onStart, ["onComplete"] = o.onComplete });
        objectives.Sort((a, b) => string.CompareOrdinal((string)a["name"], (string)b["name"]));
        var ops = new List<JsonObject>();
        if (mgr?.operations != null)
            foreach (var o in mgr.operations)
                if (o?.warOperationData is WarOperationData w && !Kit.Operations.ContainsKey(w.operationNameInDatabase ?? "") && !ops.Any(x => (string)x["operation"] == w.operationNameInDatabase))
                    ops.Add(WarIndex.OpToJson(FromGame(w)));
        ops.Sort((a, b) => string.CompareOrdinal((string)a["operation"], (string)b["operation"]));
        var settings = new JsonObject();
        var cfg = Config(mgr);
        if (cfg != null)
        {
            var c = cfg;
            // While a mod operation runs, its own settings are in force: write the game's.
            var s = _saved;
            settings["turnLimit"] = s != null ? (int)s["turn"] : c.phaseWarTurnLimit;
            settings["reinforcementThreshold"] = s != null ? (int)s["rt"] : c.enemyReinforcementThreshold;
            settings["reinforcementCount"] = s != null ? (int)s["rn"] : c.enemyReinforcementNumber;
            settings["paratrooperChance"] = s != null ? (int)s["pc"] : c.enemyParatrooperChance;
            settings["airStrikeDamage"] = s != null ? (int)s["asd"] : c.airStrikeBaseDamage;
            settings["airSupportValue"] = s != null ? (int)s["asv"] : c.airSupportBaseValue;
            settings["enemyAirStrikeChance"] = s != null ? (int)s["eac"] : c.startingEnemyAirStrikeChance;
            settings["enemyAirStrikeChanceIncrease"] = s != null ? (int)s["eai"] : c.enemyAirStrikeChanceIncrease;
            settings["musicIntro"] = s != null ? (string)s["mi"] : c.warMapIntroTrackName;
            settings["musicLoop"] = s != null ? (string)s["ml"] : c.warMapLoopTrackName;
            var bl = new JsonArray();
            var blist = s != null ? (IlList.List<WarNavalBlockade>)s["bl"] : c.navalBlockades;
            if (blist != null) foreach (var b in blist)
                if (b != null) bl.Add(new JsonObject { ["triggers"] = new JsonArray(L(b.blockadeTriggerTilesNames).Select(x => (JsonNode)JsonValue.Create(x)).ToArray()), ["blocked"] = new JsonArray(L(b.blockadedTilesNames).Select(x => (JsonNode)JsonValue.Create(x)).ToArray()) });
            settings["blockades"] = bl;
        }
        return new JsonObject
        {
            ["format"] = WarIndex.Format, ["stamp"] = stamp, ["source"] = "game", ["map"] = map,
            ["unitTypes"] = new JsonArray(units), ["objectives"] = new JsonArray(objectives.ToArray()),
            ["operations"] = new JsonArray(ops.Select(o => (JsonNode)o).ToArray()), ["settings"] = settings,
        };
    }

    static string TileName(WarTile t)
    {
        var n = t.gameObject.name;
        if (n.StartsWith("Tile_", StringComparison.Ordinal)) return n.Substring(5);
        return t.currentWarTileData?.tileName ?? n;
    }

    /// <summary>A tile's outline from its mask texture, read back through the GPU (the texture is not CPU-readable).</summary>
    static JsonArray TileShape(WarTile t, double cx, double cy, double w, double h)
    {
        var mr = t.GetComponent<MeshRenderer>();
        Texture tex = null;
        var prop = "_Tile_Texture";
        if (mr?.sharedMaterial != null && mr.sharedMaterial.HasProperty(prop)) tex = mr.sharedMaterial.GetTexture(prop);
        if (tex == null) return new JsonArray();
        int tw = tex.width, th = tex.height;
        var rt = RenderTexture.GetTemporary(tw, th, 0, RenderTextureFormat.ARGB32, RenderTextureReadWrite.Linear);
        var prev = RenderTexture.active;
        try
        {
            Graphics.Blit(tex, rt);
            RenderTexture.active = rt;
            var read = new Texture2D(tw, th, TextureFormat.RGBA32, false, true);
            read.ReadPixels(new Rect(0, 0, tw, th), 0, 0);
            read.Apply(false);
            var px = read.GetPixels32();   // rows from the bottom
            UnityEngine.Object.Destroy(read);
            int s = tw / WarIndex.Grid, sv = th / WarIndex.Grid;
            var grid = WarIndex.Shape((gx, gy) =>
            {
                int x = gx * s + s / 2, top = gy * sv + sv / 2, row = th - 1 - top;
                return px[row * tw + x].a;
            });
            return WarIndex.ShapeToMap(grid, tw, th, cx, cy, w, h);
        }
        finally { RenderTexture.active = prev; RenderTexture.ReleaseTemporary(rt); }
    }
}

[HarmonyPatch(typeof(WarFlowManager._SetupWarFragmentCoroutine_d__65), nameof(WarFlowManager._SetupWarFragmentCoroutine_d__65.MoveNext))]
static class WarPhaseSetup
{
    static void Prefix(WarFlowManager._SetupWarFragmentCoroutine_d__65 __instance)
    {
        try { if (__instance.__1__state == 0) WarBridge.OnPhaseSetup(__instance.warFragmentData); }
        catch (Exception e) { Plugin.Log.Error("War: building the operation failed; the game goes on with what it has. " + e); }
        try { WarMapBridge.BeforeTiles(); }
        catch (Exception e) { Plugin.Log.Error("War map: building the map failed; the game goes on with the Pales map. " + e); }
    }
}

[HarmonyPatch(typeof(WarObjectiveManager), nameof(WarObjectiveManager.Setup))]
static class WarObjectivesFresh
{
    static void Prefix(WarObjectiveManager __instance) { try { WarBridge.AddObjectives(__instance); } catch (Exception e) { Plugin.Log.Error("War: objectives: " + e.Message); } }
    static void Postfix() { try { WarBridge.StartObjectives(); } catch (Exception e) { Plugin.Log.Error("War: objectives: " + e.Message); } }
}

[HarmonyPatch(typeof(WarObjectiveManager), nameof(WarObjectiveManager.SetupFromSaveData))]
static class WarObjectivesSaved
{
    static void Prefix(WarObjectiveManager __instance) { try { WarBridge.AddObjectives(__instance); } catch (Exception e) { Plugin.Log.Error("War: objectives: " + e.Message); } }
}

[HarmonyPatch(typeof(WarTokenManager), nameof(WarTokenManager.Setup))]
static class WarIndexFresh { static void Postfix() => WarBridge.WriteIndex(); }

[HarmonyPatch(typeof(WarTokenManager), nameof(WarTokenManager.SetupFromSaveData))]
static class WarIndexSaved { static void Postfix() => WarBridge.WriteIndex(); }

/// <summary>Leaving the war map puts the game's own war settings back.</summary>
[HarmonyPatch(typeof(MapManager), nameof(MapManager.LoadMap), new[] { typeof(MapConfiguration) })]
static class WarSettingsRestore
{
    static void Postfix(MapManager __instance)
    {
        try { if (__instance.GetCurrentMapType() != MapConfiguration.MapType.War) WarBridge.RestoreSettings(); WarMapBridge.OnMapLoad(__instance.GetCurrentMapType()); }
        catch (Exception e) { Plugin.Log.Error("War: restoring settings: " + e.Message); }
    }
}
