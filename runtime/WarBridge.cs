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
///
/// A mod can also rebalance one of the game's own operations (<see cref="WarOpSpec.OverGame"/>): its board is then a
/// copy of the game's own data, with the parts the mod gives replaced and the mod's events added, put in
/// <c>Managers.operations</c> in place of the game's. The game's own is kept aside (<see cref="GameOp"/>), so each phase
/// starts again from it, and other mods' operations built on it as their template still get the game's board.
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
        var mgr = Managers.Instance;
        if (string.IsNullOrEmpty(opName) || !Kit.Operations.TryGetValue(opName, out var spec))
        {
            // The game's own operation, which a mod's unit types can fight in too: the game counts them back into the
            // reserve when it ends only when its war configuration lists them.
            try { UnitBridge.OnWarSetup(Config(mgr)); } catch (Exception e) { Warn("mod unit types: " + e.Message); }
            WarMapBridge.Prepare(null);
            return;
        }
        var ops = mgr?.operations;
        if (ops == null) { Warn($"{opName}: the war managers are not there; the operation can't be built."); return; }

        WarOperationData template = null;
        Vector3 templateAt = default;
        WarMapSpec map = null;
        if (spec.Map != null)
        {
            if (!Kit.WarMaps.TryGetValue(spec.Map, out map)) { Warn($"{opName}: the war map {spec.Map} is not loaded; the operation can't be built."); WarMapBridge.Prepare(null); return; }
        }
        else
        {
            template = GameOp(ops, spec.Template, out templateAt);
            if (template == null && spec.OverGame) { Warn($"{opName}: the game's own operation is not there; the game plays it as it is."); WarMapBridge.Prepare(null); return; }
            if (template == null) Warn($"{opName}: the template operation {spec.Template} is not in the game; building from the mod's data alone.");
        }
        WarMapBridge.Prepare(map);
        var unitsScope = Perf.Time("War.phaseSetup/units");
        try { UnitBridge.OnWarSetup(Config(mgr)); } catch (Exception e) { Warn("mod unit types: " + e.Message); }
        var units = UnitTypes(mgr);
        unitsScope.Dispose();
        var problems = new List<string>();
        var resolveScope = Perf.Time("War.phaseSetup/resolve");
        var plan = WarKit.Resolve(spec, map != null ? WarMapKit.AsTemplate(map) : template != null ? FromGame(template) : null,
            cond => VeinsLuaHelper.IsTrue(cond), new HashSet<string>(units.Keys, StringComparer.Ordinal), problems,
            name => Kit.Objectives.TryGetValue(name, out var o) ? o : null, UnitBridge.ClassOf);
        foreach (var p in problems) Warn($"{spec.Mod}: {opName}: {p}");

        resolveScope.Dispose();
        WarOperationData data;
        List<string> replaced = null;
        using (Perf.Time("War.phaseSetup/data"))
        {
            data = Build(plan, template, units);
            if (spec.OverGame) data = Over(template, data, replaced = WarKit.OverParts(spec));
        }
        for (int i = ops.Count - 1; i >= 0; i--)
        {
            var o = ops[i];
            if (o?.warOperationData != null && o.warOperationData.operationNameInDatabase == opName)
            {
                ops.RemoveAt(i);
                if (Ours(o)) UnityEngine.Object.Destroy(o.gameObject);
            }
        }
        var go = new GameObject("ModKit " + opName);
        go.transform.SetParent(Holder().transform, false);
        // The camera opens the phase over the operation's own object: the template's place on the table (a mod map
        // moves it over its tiles when it is built).
        if (template != null) go.transform.position = templateAt;
        // The game's naval blockades name Pales sea tiles: on a mod map there are none unless the operation sets some.
        if (map != null && plan.Settings?.Blockades == null) { plan.Settings ??= new WarSettings(); plan.Settings.Blockades = new(); }
        var wop = go.AddComponent<WarOperation>();
        wop.warOperationData = data;
        ops.Add(wop);
        _current = opName; _plan = plan;
        // Fought on the map: the war fact "the last phase was settled without the map" says no.
        if (spec.Settle?.Settled != null) try { VeinsLuaHelper.RunInstant($"{spec.Settle.Settled} = false;"); } catch { }
        WarMapBridge.Operation = wop;
        ApplySettings(plan.Settings, mgr);
        if (spec.OverGame)
            Log($"{spec.Mod}: rebalanced the game's {opName}: {(replaced.Count > 0 ? "its own " + string.Join(", ", replaced) : "the game's board")}" +
                $"{(replaced.Contains("enemyUnits") ? $" ({plan.EnemyUnits.Sum(g => g.Units.Count)} enemy units in {plan.EnemyUnits.Count} layout(s))" : "")}, " +
                $"{plan.Events.Count} event(s) added to the game's, {plan.Objectives.Count} objective(s){(plan.Settings?.Any == true ? ", own settings" : "")}.");
        else
            Log($"{spec.Mod}: built {opName} on {(map != null ? "the mod war map " + map.Name : spec.Template)}: {plan.Tiles.Count} tiles, {plan.SupplyLines.Count} supply lines, " +
                $"{plan.EnemyUnits.Sum(g => g.Units.Count)} enemy units in {plan.EnemyUnits.Count} layout(s), {plan.Events.Count} event(s), " +
                $"{plan.Objectives.Count} objective(s){(plan.Settings?.Any == true ? ", own settings" : "")}.");
    }

    /// <summary>An operation's board as it would be set up now (its rules checked), for a phase settled without the map.
    /// <paramref name="map"/> is the mod war map it is fought on, or null for the game's map.</summary>
    internal static WarOpSpec PlanNow(WarOpSpec spec, Managers mgr, Dictionary<string, WarUnitTypeData> units, List<string> problems, out WarMapSpec map)
    {
        map = null;
        WarOperationData template = null;
        if (spec.Map != null) { if (!Kit.WarMaps.TryGetValue(spec.Map, out map)) { problems.Add($"the war map {spec.Map} is not loaded"); return null; } }
        else template = GameOp(mgr?.operations, spec.Template, out _);
        return WarKit.Resolve(spec, map != null ? WarMapKit.AsTemplate(map) : template != null ? FromGame(template) : null,
            cond => VeinsLuaHelper.IsTrue(cond), new HashSet<string>(units.Keys, StringComparer.Ordinal), problems,
            name => Kit.Objectives.TryGetValue(name, out var o) ? o : null, UnitBridge.ClassOf);
    }

    /// <summary>No mod operation is on the table any more (a phase was settled without the map): the phase facts and
    /// landings stop following the old board.</summary>
    internal static void Forget()
    {
        RestoreSettings();
        _current = null; _plan = null;
    }

    /// <summary>The game's own operations by name, as the game made them (their data and their place on the table):
    /// kept when a mod's rebalance takes one's place in <c>Managers.operations</c>.</summary>
    static readonly Dictionary<string, (WarOperationData data, Vector3 at)> _gameOps = new(StringComparer.Ordinal);

    /// <summary>An operation built by the runtime (a mod's, or a game operation rebalanced), not the game's own.</summary>
    static bool Ours(WarOperation o) => _holder != null && o != null && o.gameObject != null && o.gameObject.transform.parent == _holder.transform;

    /// <summary>Whether an operation name is built by a mod from scratch (not the game's, nor one a mod rebalances).</summary>
    internal static bool ModBuilt(string name) => Kit.Operations.TryGetValue(name ?? "", out var s) && !s.OverGame;

    /// <summary>The game's own operation of a name, as the game made it, and its place on the table: the one in
    /// <paramref name="ops"/> the runtime did not build (kept for later), else the one kept when a rebalance replaced it.</summary>
    internal static WarOperationData GameOp(IlList.List<WarOperation> ops, string name, out Vector3 at)
    {
        at = default;
        if (ops != null)
            foreach (var o in ops)
                if (o?.warOperationData != null && o.warOperationData.operationNameInDatabase == name && !Ours(o))
                {
                    // The data is an asset of the war prefab: kept loaded while the runtime holds it.
                    o.warOperationData.hideFlags |= HideFlags.DontUnloadUnusedAsset;
                    _gameOps[name] = (o.warOperationData, o.transform.position);
                    break;
                }
        if (_gameOps.TryGetValue(name ?? "", out var g) && g.data != null) { at = g.at; return g.data; }
        return null;
    }

    /// <summary>A game operation rebalanced: a copy of the game's data (its rules, events and tile changes as they
    /// are), with the parts the mod gives taken from the board built from the mod (<paramref name="built"/>) and the
    /// mod's events added to the game's.</summary>
    static WarOperationData Over(WarOperationData game, WarOperationData built, List<string> parts)
    {
        var d = UnityEngine.Object.Instantiate(game);
        d.name = game.operationNameInDatabase;
        d.hideFlags = HideFlags.DontUnloadUnusedAsset;
        foreach (var p in parts)
            switch (p)
            {
                case "tiles": d.includedTileNames = built.includedTileNames; break;
                case "supplyLines": d.supplyLines = built.supplyLines; break;
                case "tileSetups": d.tileData = built.tileData; break;
                case "tileOverrides": d.tileDataOverrides = built.tileDataOverrides; break;
                case "enemyUnits": d.enemyTokens = built.enemyTokens; break;
                case "enemyUnitOverrides": d.enemyTokenOverrides = built.enemyTokenOverrides; break;
                // A city list replaced: the game's changes to it by rule (which name the game's cities) go with it.
                case "playerCities": d.playerCityTokens = built.playerCityTokens; d.playerCityTokenOverrides = built.playerCityTokenOverrides; break;
                case "enemyCities": d.enemyCityTokens = built.enemyCityTokens; d.enemyCityTokenOverrides = built.enemyCityTokenOverrides; break;
            }
        static void Add<T>(ref IlList.List<T> to, IlList.List<T> from)
        {
            to ??= new IlList.List<T>();
            if (from != null) foreach (var x in from) to.Add(x);
        }
        var wf = d.warFlowEvents; Add(ref wf, built.warFlowEvents); d.warFlowEvents = wf;
        var tc = d.tileAllegianceChangeEvents; Add(ref tc, built.tileAllegianceChangeEvents); d.tileAllegianceChangeEvents = tc;
        var sb = d.onStartBattleEvents; Add(ref sb, built.onStartBattleEvents); d.onStartBattleEvents = sb;
        var ua = d.tileUnitActionEvents; Add(ref ua, built.tileUnitActionEvents); d.tileUnitActionEvents = ua;
        return d;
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
    /// <summary>The unit types the war settings and the game's operations name (not the mods' operations).</summary>
    internal static Dictionary<string, WarUnitTypeData> UnitTypesOf(WarConfiguration cfg, IEnumerable<WarOperationData> operations)
    {
        var d = new Dictionary<string, WarUnitTypeData>(StringComparer.Ordinal);
        void Add(WarUnitTypeData u) { if (u != null && !string.IsNullOrEmpty(u.name)) d.TryAdd(u.name, u); }
        void AddAll(IlList.List<WarUnitTypeData> l) { if (l != null) foreach (var u in l) Add(u); }
        void AddTokens(IlList.List<ConditionalWarTokenData> gs) { if (gs != null) foreach (var g in gs) if (g?.tokens != null) foreach (var t in g.tokens) Add(t?.unitType); }
        if (cfg != null)
        {
            AddAll(cfg.allWarUnitTypeDatas); AddAll(cfg.reinforcementsUnitTypeDatas); AddAll(cfg.resistanceUnitTypeDatas);
            Add(cfg.paratrooperUnitTypeData); Add(cfg.marineUnitTypeData); Add(cfg.airStrikeUnitTypeData); Add(cfg.airSupportUnitTypeData);
        }
        foreach (var w in operations)
        {
            if (w == null || ModBuilt(w.operationNameInDatabase)) continue;
            AddTokens(w.enemyTokens); AddTokens(w.enemyTokenOverrides); AddTokens(w.playerCityTokens); AddTokens(w.enemyCityTokens);
            AddTokens(w.playerCityTokenOverrides); AddTokens(w.enemyCityTokenOverrides);
        }
        return d;
    }

    internal static Dictionary<string, WarUnitTypeData> UnitTypes(Managers mgr)
    {
        var ops = new List<WarOperationData>();
        if (mgr?.operations != null) foreach (var o in mgr.operations) if (o?.warOperationData != null) ops.Add(o.warOperationData);
        // The game's own operations a rebalance has taken the place of.
        foreach (var g in _gameOps.Values) if (g.data != null) ops.Add(g.data);
        var d = UnitTypesOf(Config(mgr), ops);
        void Add(WarUnitTypeData u) { if (u != null && !string.IsNullOrEmpty(u.name)) d.TryAdd(u.name, u); }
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

    internal static WarConfiguration Config(Managers mgr)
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
                case "capture" when e.Fragment == null: break;   // changes only: run by the runtime (WarBridge.OnTileChanged)
                case "land": break;                                // the runtime lands them (WarBridge.OnWarTurn)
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

    // --- landings, the tiles held, changes when a tile changes hands ---

    /// <summary>The tiles of the board now on the table, as a landing sees them.</summary>
    static Dictionary<string, WarKit.BoardTile> Board()
    {
        var d = new Dictionary<string, WarKit.BoardTile>(StringComparer.Ordinal);
        var all = Managers.Instance?.WarTileManager?.allTiles;
        if (all == null) return d;
        var names = new Dictionary<IntPtr, string>();
        foreach (var t in all) if (t != null && t.gameObject.activeInHierarchy && t.currentWarTileData != null) names[t.Pointer] = t.currentWarTileData.tileName;
        foreach (var t in all)
        {
            if (t == null || !names.TryGetValue(t.Pointer, out var n)) continue;
            var tok = t.GetCurrentToken();
            var b = new WarKit.BoardTile { Name = n, Owner = t.GetTileAllegiance().ToString(), Sea = t.GetTileType() == WarTile.TileType.Sea,
                Unit = tok?.allegiance.ToString() };
            if (t.adjacentWarTiles != null) foreach (var a in t.adjacentWarTiles) if (a != null && names.TryGetValue(a.Pointer, out var an)) b.Neighbours.Add(an);
            d[n] = b;
        }
        return d;
    }

    static bool Holds(string rule)
    {
        if (string.IsNullOrWhiteSpace(rule)) return true;
        try { return VeinsLuaHelper.IsTrue(rule); } catch (Exception x) { Warn($"{_current}: the rule {rule} can't be run: {x.Message}"); return false; }
    }
    static bool Flag(string name)
    {
        try { var v = VeinsLuaHelper.GetVariable(name); return v != null && v.AsBool; } catch { return false; }
    }

    /// <summary>The game has evaluated its war events (a phase was set up, or a war turn began): land what is due, and
    /// count the tiles held.</summary>
    public static void OnWarTurn()
    {
        if (_current == null || _plan == null) return;
        var wf = Managers.Instance?.WarFlowManager;
        if (wf == null) return;
        int phase = wf.currentPhaseNo, turn = wf.GetCurrentWarTurn();
        Reopen(phase);
        CountTiles();
        TrackPhase(phase);
        // One look at the board for all landings due now: the game places tokens a frame later (a coroutine), so tiles
        // taken by one landing are marked here for the next.
        Dictionary<string, WarKit.BoardTile> board = null;
        foreach (var e in _plan.Events)
        {
            if (e.On != "land" || e.Phase != phase || turn < e.Turn || Flag(e.Flag) || !Holds(e.When)) continue;
            Land(e, phase, turn, board ??= Board());
        }
    }

    static void Land(WarEvent e, int phase, int turn, Dictionary<string, WarKit.BoardTile> board)
    {
        var tm = Managers.Instance?.WarTokenManager;
        if (tm == null) return;
        var units = e.Units.Where(u => Holds(u.When)).Select(u => u.Unit).ToList();
        var placed = WarKit.PlaceLanding(e, units, board, UnitBridge.ClassOf, out var anchor);
        var done = new List<string>();
        foreach (var (unit, tile) in placed)
        {
            board[tile].Unit = e.Side;
            try { tm.SpawnWarToken(unit, tile, e.Side); done.Add($"{unit} on {tile}"); }
            catch (Exception x) { Warn($"{_current}: landing {unit} on tile {tile} failed: {x.Message}"); }
        }
        // Marked done even when nothing found a tile, so it is told once; the changes say what happened.
        try { VeinsLuaHelper.RunInstant($"{e.Flag} = true;"); } catch (Exception x) { Warn($"{_current}: {e.Flag}: {x.Message}"); }
        if (!string.IsNullOrWhiteSpace(e.Instruction))
            try { VeinsLuaHelper.RunInstant(e.Instruction); } catch (Exception x) { Warn($"{_current}: the changes of a landing failed: {x.Message}"); }
        Log($"{_current}: phase {phase} war turn {turn}: a landing of {e.Side} units near tile {anchor}: {(done.Count > 0 ? string.Join(", ", done) : "no free tile")}" +
            $"{(units.Count > placed.Count ? $" ({units.Count - placed.Count} found no free tile)" : "")}.");
        LastLanding = $"phase {phase} turn {turn} near {anchor}: {string.Join(", ", done)}";
    }
    /// <summary>The last landing, for the playtest's probes.</summary>
    public static string LastLanding = "";

    /// <summary>Counts the land tiles the player holds into the operation's "tiles held" and "held tiles" items, while
    /// the board is on the table (between phases, and once the game has begun leaving the war map, the counts stay as
    /// the board last had them).</summary>
    static void CountTiles()
    {
        if (_plan == null || (_plan.TilesHeld == null && _plan.HeldTiles == null)) return;
        var held = HeldTiles();
        if (held == null) return;
        if (_plan.TilesHeld != null)
            try { VeinsLuaHelper.RunInstant($"{_plan.TilesHeld} = {held.Count};"); } catch (Exception x) { Warn($"{_current}: {_plan.TilesHeld}: {x.Message}"); }
        if (_plan.HeldTiles != null)
            try { VeinsLuaHelper.RunInstant($"Variable[\"{_plan.HeldTiles}\"] = \"{WarKit.HeldList(held)}\""); } catch (Exception x) { Warn($"{_current}: {_plan.HeldTiles}: {x.Message}"); }
    }

    /// <summary>The land tiles the player holds on the board now, or null when no board is on the table: the war map
    /// is not the one shown, or its tiles are switched off or already gone (the game destroys the war map's objects
    /// as it goes back to the national map, before the phase finishes).</summary>
    static List<string> HeldTiles()
    {
        var mm = Managers.Instance?.mapManager;
        try { if (mm == null || mm.GetCurrentMapType() != MapConfiguration.MapType.War) return null; } catch { return null; }
        var all = Managers.Instance?.WarTileManager?.allTiles;
        if (all == null) return null;
        var held = new List<string>();
        int live = 0;
        foreach (var t in all)
        {
            try
            {
                if (t == null || t.WasCollected || t.currentWarTileData == null || !t.gameObject.activeInHierarchy) continue;
                live++;
                if (t.GetTileType() == WarTile.TileType.Land && t.GetTileAllegiance() == WarToken.WarAllegiance.Player) held.Add(t.currentWarTileData.tileName);
            }
            catch { }   // a tile destroyed under us
        }
        return live == 0 ? null : held;
    }

    static string GetText(string name)
    {
        try { return VeinsLuaHelper.GetVariable(name)?.AsString ?? ""; } catch { return ""; }
    }

    static void SetNumber(string name, int n)
    {
        if (name == null) return;
        try { VeinsLuaHelper.RunInstant($"{name} = {n};"); } catch (Exception x) { Warn($"{_current}: {name}: {x.Message}"); }
    }

    /// <summary>
    /// The phase as fought (war facts): the first time the runtime sees a phase's board (its first war turn), it keeps
    /// where the phase began in the operation's "phase start" item: the land tiles the player holds and both sides' losses
    /// so far. From then on, the tiles taken and lost against that board and the losses since are kept up to date: on every
    /// war turn, every tile that changes hands, and as the phase ends (before its changes run). The start is kept in the
    /// save, so a phase loaded half-way is still compared with where it began.
    /// </summary>
    static void TrackPhase(int phase)
    {
        if (_plan?.PhaseStart == null) return;
        var wf = Managers.Instance?.WarFlowManager;
        if (wf == null) return;
        if (!WarKit.ReadSnapshot(GetText(_plan.PhaseStart), out int was, out _, out _, out _) || was != phase)
        {
            var board = HeldTiles();
            if (board == null) return;
            var snap = WarKit.PhaseSnapshot(phase, wf.OperationPlayerDeadVariableCount, wf.OperationEnemyDeadVariableCount, board);
            try { VeinsLuaHelper.RunInstant($"Variable[\"{_plan.PhaseStart}\"] = \"{snap}\""); }
            catch (Exception x) { Warn($"{_current}: {_plan.PhaseStart}: {x.Message}"); return; }
            Log($"{_current}: phase {phase} begins with {board.Count} land tiles held.");
        }
        PhaseFacts();
    }

    /// <summary>
    /// A phase after the first opens (the runtime sees its board for the first time, before it is counted): the game
    /// has handed tiles over without running events (every deployment tile with no unit goes back to the player), so the
    /// changes of capture events run for each land tile whose side differs from the board the last phase left (the
    /// operation's "held tiles", which still holds it). Needs the operation's "phase start" and "held tiles" items.
    /// </summary>
    static void Reopen(int phase)
    {
        if (phase <= 1 || _plan?.PhaseStart == null || string.IsNullOrEmpty(_plan.HeldTiles)) return;
        if (!WarKit.ReadSnapshot(GetText(_plan.PhaseStart), out int was, out _, out _, out _) || was >= phase) return;
        var now = HeldTiles();
        if (now == null) return;
        var before = new HashSet<string>(GetText(_plan.HeldTiles).Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries), StringComparer.Ordinal);
        foreach (var e in WarKit.ReopenChanges(_plan.Events, before, new HashSet<string>(now, StringComparer.Ordinal)))
            RunCapture(_current, e, $"phase {phase} opens with tile {e.Tile} held by {e.To}");
    }

    /// <summary>What saves must keep of the mods' wars, declared as the database is merged (<see cref="WarSaves"/>).</summary>
    public static void DeclareSaved(IDatabaseTexts db)
    {
        var packs = WarSaves.KeepWar(db, Kit.Operations.Values.Where(o => !o.OverGame).Select(o => o.Operation));
        if (packs.Count > 0) Log($"the saves of {string.Join(", ", packs)} keep the war's variables, for the mods' wars there.");
        foreach (var o in Kit.Operations.Values.Where(WarSaves.HasOnce))
            CodeMods.ExtraSlots.Add((OnceVariable(o.Operation), $"The changes of the war operation {o.Operation} that happen once and have run."));
    }

    static string OnceVariable(string operation) => GameBridge.SavedSet + "." + WarSaves.OnceSlot(operation);

    /// <summary>Runs the changes of a capture event, unless it happens only once and has run (kept in the save).</summary>
    internal static void RunCapture(string operation, WarEvent e, string why)
    {
        var ran = e.Once ? GetText(OnceVariable(operation)) : "";
        if (!WarKit.Due(e, ref ran)) return;
        try
        {
            if (e.Once) VeinsLuaHelper.RunInstant($"Variable[\"{OnceVariable(operation)}\"] = \"{ran}\"");
            VeinsLuaHelper.RunInstant(e.Instruction);
            Log($"{operation}: {why}: changes run{(e.Once ? " (once)" : "")}.");
        }
        catch (Exception x) { Warn($"{operation}: the changes when tile {e.Tile} is taken failed: {x.Message}"); }
    }

    /// <summary>Brings the phase's war facts up to date against where it began.</summary>
    static void PhaseFacts()
    {
        if (_plan?.PhaseStart == null) return;
        var wf = Managers.Instance?.WarFlowManager;
        if (wf == null || !WarKit.ReadSnapshot(GetText(_plan.PhaseStart), out _, out int our, out int enemy, out var start)) return;
        SetNumber(_plan.PhaseOurLosses, Math.Max(0, wf.OperationPlayerDeadVariableCount - our));
        SetNumber(_plan.PhaseEnemyLosses, Math.Max(0, wf.OperationEnemyDeadVariableCount - enemy));
        var now = HeldTiles();
        if (now == null) return;   // no board on the table: the ground stays as last counted
        var (taken, lost) = WarKit.PhaseGround(start, now);
        SetNumber(_plan.TilesTaken, taken);
        SetNumber(_plan.TilesLost, lost);
    }

    /// <summary>The player pressed "end the phase": the board is still on the table (the game then goes back to the
    /// national map, which destroys the war map's objects, and finishes the phase later). The ground is counted now.</summary>
    public static void OnPhaseEnding()
    {
        if (_current == null || _plan == null) return;
        CountTiles();
        PhaseFacts();
    }

    /// <summary>A war phase is about to finish (its changes are run next): its war facts as it ends.</summary>
    public static void OnPhaseFinishing(StoryFragmentData fragment)
    {
        if (_current == null || _plan == null) return;
        var w = fragment?.TryCast<WarFragmentData>();
        if (w?.WarFragmentProperties?.Operation != _current) return;
        CountTiles();
        PhaseFacts();
        Log($"{_current}: the phase ends.");
    }

    /// <summary>A tile changed hands in play: count again, and run the changes of the capture events on it.</summary>
    public static void OnTileChanged(WarTile t, WarToken.WarAllegiance before, bool events)
    {
        if (_current == null || _plan == null || t?.currentWarTileData == null) return;
        var now = t.GetTileAllegiance();
        if (now == before || !events) return;
        CountTiles();
        PhaseFacts();
        var name = t.currentWarTileData.tileName;
        foreach (var e in _plan.Events)
            if (e.On == "capture" && e.Instruction != null && e.Tile == name && e.To == now.ToString())
                RunCapture(_current, e, $"tile {name} taken by {now}");
    }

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
        // The tiles on the table, looked up only when there is an objective to add (a scene-wide search of 260 tiles).
        HashSet<string> onMap = null;
        int added = 0;
        var skipped = new List<string>();
        void Add(ObjectiveSpec x)
        {
            if (have.Contains(x.Name)) return;
            if (onMap == null)
            {
                onMap = new HashSet<string>(StringComparer.Ordinal);
                try { foreach (var t in UnityEngine.Object.FindObjectsOfType<WarTile>()) if (t != null) onMap.Add(TileName(t)); } catch { }
            }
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
        var units = UnitTypes(mgr).Values.Where(u => !Kit.UnitTypes.ContainsKey(u.name)).ToList();
        var mine = new HashSet<string>(StringComparer.Ordinal);
        foreach (var kop in Kit.Operations.Values) foreach (var ko in kop.Objectives ?? new()) mine.Add(ko.Name);
        foreach (var ko in Kit.Objectives.Keys) mine.Add(ko);
        var objectives = new List<WarObjectiveData>();
        var om = mgr?.WarObjectiveManager;
        if (om?.allObjectives != null) foreach (var o in om.allObjectives) if (o != null && !mine.Contains(o.name)) objectives.Add(o);
        var ops = new List<WarOperationData>();
        // A game operation a mod rebalanced: the game's own, as the game made it.
        if (mgr?.operations != null) foreach (var o in mgr.operations) if (o?.warOperationData is WarOperationData w)
            ops.Add(Ours(o) && Kit.Operations.TryGetValue(w.operationNameInDatabase ?? "", out var ks) && ks.OverGame ? GameOp(null, w.operationNameInDatabase, out _) ?? w : w);
        // In a story the kit laid the war table out for (WarStage), the game's operations are kept aside, not in the list.
        var listed = new HashSet<string>(ops.Select(w => w.operationNameInDatabase ?? ""), StringComparer.Ordinal);
        foreach (var (name, g) in _gameOps) if (g.data != null && listed.Add(name)) ops.Add(g.data);
        return Compose(stamp, "game", tiles, t => TileTexture(t), old, units, objectives, ops, Config(mgr), _saved);
    }

    /// <summary>The war index from its parts (WriteIndex in a war, WarIndexStart from the game's assets at start):
    /// the war map's tiles (the map root is found from them), a tile's mask texture, the unit types, objectives and
    /// operations of the game, and its war settings (the game's own: <paramref name="saved"/> while a mod operation's are
    /// in force).</summary>
    internal static JsonObject Compose(string stamp, string source, List<WarTile> tiles, Func<WarTile, Texture> texture, JsonObject old,
        IEnumerable<WarUnitTypeData> unitTypes, IEnumerable<WarObjectiveData> objectiveList, IEnumerable<WarOperationData> operations,
        WarConfiguration cfg, Dictionary<string, object> saved, Dictionary<string, JsonArray> shapes = null)
    {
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
            var (p, w, h) = Place(t, root);
            var nb = new List<string>();
            if (t.adjacentWarTiles != null) foreach (var a in t.adjacentWarTiles) if (a != null && nameOf.TryGetValue(a.Pointer, out var an)) nb.Add(an);
            nb = nb.Distinct().ToList(); nb.Sort(WarIndex.CompareTiles);
            JsonNode shape = null;
            if (shapes != null && shapes.TryGetValue(name, out var made)) shape = made;
            else try { var tex = texture(t); if (tex != null) shape = TileShape(tex, p.x, p.y, w, h); } catch { }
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

        var units = unitTypes.Where(u => u != null).GroupBy(u => u.name).Select(g => g.First()).OrderBy(u => u.name, StringComparer.Ordinal).Select(u => (JsonNode)new JsonObject
        {
            ["name"] = u.name, ["title"] = u.unitName, ["class"] = u.unitType.ToString(), ["side"] = u.unitAlignment.ToString(),
            ["organization"] = u.organization, ["attack"] = u.attack, ["defence"] = u.defence, ["landSupport"] = u.landSupport, ["navalSupport"] = u.navalSupport,
            ["trainable"] = u.isTrainable, ["canBlockade"] = u.canBlockade, ["capturedVariable"] = u.isCityCapturedVariableName ?? "", ["totalVariable"] = u.unitTotalCountVariableName ?? "",
        }).ToArray();
        var objectives = new List<JsonNode>();
        foreach (var o in objectiveList)
            if (o != null && !objectives.Any(x => (string)x["name"] == o.name))
                objectives.Add(new JsonObject { ["name"] = o.name, ["title"] = o.objectiveName, ["description"] = o.objectiveDescription, ["tile"] = o.tileName, ["onStart"] = o.onStart, ["onComplete"] = o.onComplete });
        objectives.Sort((a, b) => string.CompareOrdinal((string)a["name"], (string)b["name"]));
        var ops = new List<JsonObject>();
        foreach (var w in operations)
            if (w != null && !ModBuilt(w.operationNameInDatabase) && !ops.Any(x => (string)x["operation"] == w.operationNameInDatabase))
                ops.Add(WarIndex.OpToJson(FromGame(w)));
        ops.Sort((a, b) => string.CompareOrdinal((string)a["operation"], (string)b["operation"]));
        var settings = new JsonObject();
        if (cfg != null)
        {
            var c = cfg;
            // While a mod operation runs, its own settings are in force: write the game's.
            var s = saved;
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
            ["format"] = WarIndex.Format, ["stamp"] = stamp, ["source"] = source, ["map"] = map,
            ["unitTypes"] = new JsonArray(units), ["objectives"] = new JsonArray(objectives.ToArray()),
            ["operations"] = new JsonArray(ops.Select(o => (JsonNode)o).ToArray()), ["settings"] = settings,
        };
    }


    /// <summary>A tile's centre and size in the map root's space.</summary>
    static (Vector3 p, double w, double h) Place(WarTile t, Transform root)
    {
        var p = root != null ? root.InverseTransformPoint(t.transform.position) : t.transform.localPosition;
        var ls = t.transform.lossyScale; var rs = root != null ? root.lossyScale : Vector3.one;
        return (p, rs.x != 0 ? ls.x / rs.x : ls.x, rs.y != 0 ? ls.y / rs.y : ls.y);
    }

    /// <summary>The mask texture on a tile's material (set by the game's VeinsTextures once the map is on the table).</summary>
    static Texture TileTexture(WarTile t)
    {
        var mr = t.GetComponent<MeshRenderer>();
        const string prop = "_Tile_Texture";
        return mr?.sharedMaterial != null && mr.sharedMaterial.HasProperty(prop) ? mr.sharedMaterial.GetTexture(prop) : null;
    }

    internal static string TileName(WarTile t)
    {
        var n = t.gameObject.name;
        if (n.StartsWith("Tile_", StringComparison.Ordinal)) return n.Substring(5);
        return t.currentWarTileData?.tileName ?? n;
    }

    /// <summary>A tile's outline from its mask texture, read back through the GPU (the texture is not CPU-readable).</summary>
    internal static JsonArray TileShape(Texture tex, double cx, double cy, double w, double h)
    {
        var a = MaskAlpha(tex, out int tw, out int th);
        return a == null ? new JsonArray() : ShapeFromAlpha(a, tw, th, cx, cy, w, h);
    }

    /// <summary>The alpha of a mask texture at the centre of each tracing grid cell (row 0 at the top), read back
    /// through the GPU: the main thread's part of a tile's outline. Null without a texture.</summary>
    internal static byte[] MaskAlpha(Texture tex, out int tw, out int th)
    {
        tw = th = 0;
        if (tex == null) return null;
        tw = tex.width; th = tex.height;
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
            const int n = WarIndex.Grid;
            int s = tw / n, sv = th / n;
            var a = new byte[n * n];
            for (int gy = 0; gy < n; gy++)
                for (int gx = 0; gx < n; gx++)
                {
                    int x = gx * s + s / 2, top = gy * sv + sv / 2, row = th - 1 - top;
                    a[gy * n + gx] = px[row * tw + x].a;
                }
            return a;
        }
        finally { RenderTexture.active = prev; RenderTexture.ReleaseTemporary(rt); }
    }

    /// <summary>A tile's outline in the map's space from its grid alphas (<see cref="MaskAlpha"/>); any thread.</summary>
    internal static JsonArray ShapeFromAlpha(byte[] a, int tw, int th, double cx, double cy, double w, double h) =>
        WarIndex.ShapeToMap(WarIndex.Shape((gx, gy) => a[gy * WarIndex.Grid + gx]), tw, th, cx, cy, w, h);

    /// <summary>A tile's centre and size in its map's space (the map root found as <see cref="Compose"/> finds it).</summary>
    internal static (double x, double y, double w, double h) PlaceOf(WarTile t)
    {
        Transform root = t.transform.parent;
        for (var x = t.transform.parent; x != null; x = x.parent) if (x.name.StartsWith("Map_", StringComparison.Ordinal)) { root = x; break; }
        var (p, w, h) = Place(t, root);
        return (p.x, p.y, w, h);
    }
}

[HarmonyPatch(typeof(WarFlowManager._SetupWarFragmentCoroutine_d__65), nameof(WarFlowManager._SetupWarFragmentCoroutine_d__65.MoveNext))]
static class WarPhaseSetup
{
    static void Prefix(WarFlowManager._SetupWarFragmentCoroutine_d__65 __instance)
    {
        if (__instance.__1__state == 0) Perf.Mark("war phase setup");
        using var _ = Perf.Time("War.phaseSetup");
        try { if (__instance.__1__state == 0) WarBridge.OnPhaseSetup(__instance.warFragmentData); }
        catch (Exception e) { Plugin.Log.Error("War: building the operation failed; the game goes on with what it has. " + e); }
        try { WarMapBridge.BeforeTiles(); }
        catch (Exception e) { Plugin.Log.Error("War map: building the map failed; the game goes on with the Pales map. " + e); }
    }
    /// <summary>The game's own setup failed (the trampoline would only say that it did): what failed, and where.</summary>
    static Exception Finalizer(Exception __exception, WarFlowManager._SetupWarFragmentCoroutine_d__65 __instance)
    {
        if (__exception != null) Plugin.Log.Error($"War: the game's war phase setup failed (step {__instance?.__1__state}): {__exception}");
        return __exception;
    }
}

/// <summary>The game has fired the war events due now (a phase set up, a war turn begun): mod landings follow.</summary>
[HarmonyPatch(typeof(WarFlowManager), nameof(WarFlowManager.EvaluateWarFlowEvents))]
static class WarLandings
{
    static void Postfix() { using var _ = Perf.Time("War.landings"); try { WarBridge.OnWarTurn(); } catch (Exception e) { Plugin.Log.Error("War: landings: " + e); } }
}

/// <summary>A tile changing hands in play (with its events): the tiles held, and capture events that make changes.</summary>
/// <summary>A story fragment is finishing: a mod war phase's war facts are brought up to date before its changes run.</summary>
/// <summary>The first step of the "end the phase" coroutine, while the war map is still on the table.</summary>
[HarmonyPatch(typeof(WarFlowManager._EndWarFragmentButtonClickCoroutine_d__110), nameof(WarFlowManager._EndWarFragmentButtonClickCoroutine_d__110.MoveNext))]
static class WarPhaseEnding
{
    static void Prefix(WarFlowManager._EndWarFragmentButtonClickCoroutine_d__110 __instance)
    {
        try { if (__instance.__1__state == 0) WarBridge.OnPhaseEnding(); } catch (Exception e) { Plugin.Log.Error("War: the phase's ground as it ends: " + e.Message); }
    }
}

[HarmonyPatch(typeof(GameFlowManager), nameof(GameFlowManager.FinishStoryFragment))]
static class WarPhaseFinishing
{
    static void Prefix(StoryFragmentData __0) { try { WarBridge.OnPhaseFinishing(__0); } catch (Exception e) { Plugin.Log.Error("War: phase facts: " + e.Message); } }
}

[HarmonyPatch(typeof(WarTile), nameof(WarTile.SetTileAllegiance))]
static class WarTileChanged
{
    static void Prefix(WarTile __instance, out WarToken.WarAllegiance __state) { __state = WarToken.WarAllegiance.EmptySea; try { __state = __instance.GetTileAllegiance(); } catch { } }
    static void Postfix(WarTile __instance, WarToken.WarAllegiance __state, bool executeEvents)
    {
        using var _ = Perf.Time("War.tileChanged");
        try { WarBridge.OnTileChanged(__instance, __state, executeEvents); } catch (Exception e) { Plugin.Log.Error("War: a tile changing hands: " + e.Message); }
    }
}

[HarmonyPatch(typeof(WarObjectiveManager), nameof(WarObjectiveManager.Setup))]
static class WarObjectivesFresh
{
    static void Prefix(WarObjectiveManager __instance) { using var _ = Perf.Time("War.objectives"); try { WarBridge.AddObjectives(__instance); } catch (Exception e) { Plugin.Log.Error("War: objectives: " + e.Message); } }
    static void Postfix() { using var _ = Perf.Time("War.objectives"); try { WarBridge.StartObjectives(); } catch (Exception e) { Plugin.Log.Error("War: objectives: " + e.Message); } }
}

[HarmonyPatch(typeof(WarObjectiveManager), nameof(WarObjectiveManager.SetupFromSaveData))]
static class WarObjectivesSaved
{
    static void Prefix(WarObjectiveManager __instance) { using var _ = Perf.Time("War.objectives"); try { WarBridge.AddObjectives(__instance); } catch (Exception e) { Plugin.Log.Error("War: objectives: " + e.Message); } }
}

[HarmonyPatch(typeof(WarTokenManager), nameof(WarTokenManager.Setup))]
static class WarIndexFresh { static void Postfix() { using var _ = Perf.Time("War.index"); WarBridge.WriteIndex(); } }

[HarmonyPatch(typeof(WarTokenManager), nameof(WarTokenManager.SetupFromSaveData))]
static class WarIndexSaved { static void Postfix() { using var _ = Perf.Time("War.index"); WarBridge.WriteIndex(); } }

/// <summary>Leaving the war map puts the game's own war settings back.</summary>
[HarmonyPatch(typeof(MapManager), nameof(MapManager.LoadMap), new[] { typeof(MapConfiguration) })]
static class WarSettingsRestore
{
    static void Postfix(MapManager __instance)
    {
        Perf.Mark("map loaded");
        using var _ = Perf.Time("War.mapLoad");
        try { if (__instance.GetCurrentMapType() != MapConfiguration.MapType.War) WarBridge.RestoreSettings(); WarMapBridge.OnMapLoad(__instance.GetCurrentMapType()); }
        catch (Exception e) { Plugin.Log.Error("War: restoring settings: " + e.Message); }
    }
}
