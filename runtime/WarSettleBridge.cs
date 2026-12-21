using HarmonyLib;
using Il2Cpp;
using UnityEngine;
using IlList = Il2CppSystem.Collections.Generic;

namespace ModKit.Runtime;

/// <summary>
/// A phase of a mod's war operation settled without the war map (kit "settle"). When the player opens the phase (the
/// map place's button calls <c>WarFlowManager.SetupWarFragment</c>) and the operation's settle rule holds, the war table
/// never opens. The phase is decided from the strength of both sides (<see cref="WarSettleKit"/>) and booked as the game
/// books a phase fought on the map:
/// - the board: the one the last phase left in the save, or the operation's own board as it would be set up now; tiles
///   change hands by the outcome, units on lost ground are lost, cities change sides (their "captured" items follow);
/// - losses: each kind of unit counted loses its share (from the reserve first, then from the board), the enemy loses
///   its share; the operation's loss counts, the phase's war facts and the settle facts (ratio, outcome, settled) are set;
/// - capture events that make changes run for the tiles that changed hands (scenes they open are not opened);
/// - the phase ends (<c>GameFlowManager.FinishStoryFragment</c>: its ending changes run, as after the map); the board is
///   kept in the save for the next phase, or, when it was the last phase or the operation ends early, the operation is
///   finished: deployed units go back to the reserve, its result is worked out and its win or lose report shown.
/// </summary>
static class WarSettleBridge
{
    static void Log(string s) => Plugin.Log.Msg("War: " + s);
    static void Warn(string s) => Plugin.Log.Warning("War: " + s);

    /// <summary>The last settlement, for the playtest's probes.</summary>
    public static string Last = "";

    static bool Holds(string rule)
    {
        if (string.IsNullOrWhiteSpace(rule)) return true;
        try { return VeinsLuaHelper.IsTrue(rule); } catch (Exception x) { Warn($"the rule {rule} can't be run: {x.Message}"); return false; }
    }
    static int GetInt(string name)
    {
        if (string.IsNullOrEmpty(name)) return 0;
        try { var v = VeinsLuaHelper.GetVariable(name); return v.IsNil ? 0 : (int)Math.Round(v.AsFloat); } catch { return 0; }
    }
    static void Run(string instruction, string what)
    {
        if (string.IsNullOrWhiteSpace(instruction)) return;
        try { VeinsLuaHelper.RunInstant(instruction); } catch (Exception x) { Warn($"{what}: {x.Message}"); }
    }
    static void SetInt(string name, int n) { if (!string.IsNullOrEmpty(name)) Run($"{name} = {n};", name); }
    static void AddInt(string name, int n) { if (!string.IsNullOrEmpty(name) && n != 0) SetInt(name, GetInt(name) + n); }
    /// <summary>The value of an expression in the game's syntax, worked out in a number memory item of the mod.</summary>
    static double Eval(string expr, string scratch, double otherwise)
    {
        if (string.IsNullOrWhiteSpace(expr)) return otherwise;
        if (string.IsNullOrEmpty(scratch)) { Warn("a settle expression has no memory item to be worked out in"); return otherwise; }
        try
        {
            VeinsLuaHelper.RunInstant($"{scratch} = {expr};");
            var v = VeinsLuaHelper.GetVariable(scratch);
            return v.IsNil ? otherwise : v.AsFloat;
        }
        catch (Exception x) { Warn($"the expression {expr} can't be worked out: {x.Message}"); return otherwise; }
    }

    /// <summary>Called before the game sets a war phase up; true when the phase was settled here instead.</summary>
    public static bool TrySettle(WarFragmentData fragment)
    {
        var opName = fragment?.WarFragmentProperties?.Operation;
        if (string.IsNullOrEmpty(opName) || !Kit.Operations.TryGetValue(opName, out var spec) || spec.Settle == null) return false;
        if (!Holds(spec.Settle.When)) return false;
        _booked = false;
        try { Settle(fragment, spec); }
        catch (Exception e)
        {
            // Nothing booked yet: the phase can still be fought on the map. Later than that, it must not be both.
            Plugin.Log.Error($"War: settling {fragment.NameInDatabase} failed{(_booked ? "" : "; it is fought on the map instead")}: {e}");
            return _booked;
        }
        return true;
    }

    /// <summary>The settlement under way has begun to change the game (its result, losses, ground).</summary>
    static bool _booked;

    static OperationData Operation(string name)
    {
        foreach (var o in EntityDataManager.OperationData) if (o?.NameInDatabase == name) return o;
        return null;
    }

    static SaveData ActiveSave()
    {
        var pm = UnityEngine.Object.FindObjectOfType<PersistenceManager>();
        return pm?.activeSaveFile?.saveData;
    }

    static void Settle(WarFragmentData fragment, WarOpSpec spec)
    {
        var s = spec.Settle;
        var mgr = Managers.Instance;
        var op = Operation(spec.Operation) ?? throw new InvalidOperationException($"the game has no operation {spec.Operation}");
        var props = op.OperationProperties;
        var phases = new List<string>();
        foreach (var p in props.Phases) phases.Add(p);
        int phase = phases.IndexOf(fragment.NameInDatabase) + 1;
        int turn = GetInt("RiziaDLCSetup.CurrentTurn");
        if (turn == 0) turn = GameBridge.Instance.Turn;   // another story: the game's own turn count
        WarBridge.Forget();
        try { UnitBridge.OnWarSetup(mgr?.WarFlowManager?.warConfiguration); } catch (Exception e) { Warn("mod unit types: " + e.Message); }
        var units = WarBridge.UnitTypes(mgr);
        var problems = new List<string>();
        var plan = WarBridge.PlanNow(spec, mgr, units, problems, out var map);
        foreach (var p in problems) Warn($"{spec.Mod}: {spec.Operation}: {p}");
        if (plan == null) throw new InvalidOperationException("the operation's board can't be built");

        // --- the board the phase starts from: the last phase's, kept in the save, or a fresh one ---
        var save = ActiveSave();
        var prior = save?.warSaveData;
        bool resume = prior != null && !string.IsNullOrEmpty(prior.warFragmentName) && phases.Contains(prior.warFragmentName) && prior.warTileSaveData != null && prior.warTileSaveData.Count > 0;
        if (!resume && phase > 1)
            Warn($"{spec.Mod}: {spec.Operation}: phase {phase} starts on a fresh board: the save keeps " +
                 (prior == null ? "no board" : $"the board of \"{prior.warFragmentName}\" ({prior.warTileSaveData?.Count ?? 0} tile(s))"));
        var tiles = new Dictionary<string, WarKit.BoardTile>(StringComparer.Ordinal);
        var tokens = new List<Tok>();
        var cityTiles = new HashSet<string>(StringComparer.Ordinal);
        var deployment = new HashSet<string>(StringComparer.Ordinal);
        BuildBoard(plan, map, units, resume ? prior : null, tiles, tokens, deployment);
        foreach (var t in tokens) { t.City = WarKit.ClassOf(t.Unit, UnitBridge.ClassOf) == "City"; if (t.City) cityTiles.Add(t.Tile); }
        var heldBefore = tiles.Values.Where(t => !t.Sea && t.Owner == "Player").Select(t => t.Name).ToHashSet(StringComparer.Ordinal);

        // --- the strength of both sides ---
        var counts = new Dictionary<string, int>(StringComparer.Ordinal);
        double ours = 0;
        foreach (var f in s.Forces)
        {
            if (!Holds(f.When) || !units.TryGetValue(f.Unit, out var u)) continue;
            int n = Math.Max(0, GetInt(u.unitTotalCountVariableName)) + Math.Max(0, GetInt(u.unitDeployedCountVariableName));
            counts[f.Unit] = counts.GetValueOrDefault(f.Unit) + n;
            ours += f.Weight * n;
        }
        double boost = Eval(s.Boost, s.Ratio, 1);
        double enemy = Math.Max(0.01, Eval(s.Enemy, s.Ratio, 1));
        double luck = WarSettleKit.LuckFactor(s.Luck, spec.Operation, phase, turn);
        double ratio = ours * boost / enemy * luck;
        var outcome = WarSettleKit.Pick(ratio, s.Outcomes, Holds);
        _booked = true;
        SetInt(s.Ratio, (int)Math.Round(ratio * 100));
        if (!string.IsNullOrEmpty(s.Outcome)) Run($"Variable[\"{s.Outcome}\"] = \"{outcome?.Name}\"", s.Outcome);
        if (!string.IsNullOrEmpty(s.Settled)) Run($"{s.Settled} = true;", s.Settled);

        // --- the ground ---
        var targets = s.Targets.Where(t => Holds(t.When)).Select(t => t.Tile).ToList();
        var changed = outcome == null ? new() : WarSettleKit.Ground(tiles, targets, outcome, cityTiles);

        // --- losses: units on ground that changed hands, then each side's share ---
        int ourDead = 0, theirDead = 0;
        var lostTokens = new List<Tok>();
        foreach (var (tile, owner) in changed)
            foreach (var t in tokens.Where(t => t.Tile == tile && !t.Gone))
            {
                if (WarKit.ClassOf(t.Unit, UnitBridge.ClassOf) == "City") { t.Side = owner; continue; }
                if (t.Side == owner) continue;
                t.Gone = true;
                if (t.Side == "Player") { lostTokens.Add(t); ourDead++; } else theirDead++;
            }
        foreach (var t in lostTokens) BookDeployedLoss(units, t.Unit, 1);
        // The enemy's units move onto the ground it took, so the next phase's map keeps it (see WarSettleKit.Advance).
        var givenBack = WarSettleKit.Advance(tiles, changed, tokens.Cast<SettleUnit>().ToList(), deployment);
        if (givenBack.Count > 0) Log($"{spec.Operation}: no enemy unit could hold tile(s) {string.Join(", ", givenBack)}, so they stay the player's.");
        var share = outcome == null ? new Dictionary<string, int>() : WarSettleKit.Losses(counts, outcome.LossShare, outcome.AtLeastOne);
        foreach (var (unit, n0) in share)
        {
            int n = n0 - lostTokens.Count(t => t.Unit == unit);   // units lost with their ground count towards the share
            if (n <= 0 || !units.TryGetValue(unit, out var u)) continue;
            int fromReserve = Math.Min(n, Math.Max(0, GetInt(u.unitTotalCountVariableName)));
            if (fromReserve > 0)
            {
                AddInt(u.unitTotalCountVariableName, -fromReserve);
                AddInt(u.unitDeadCountVariableName, fromReserve);
                AddInt(Grand(u.unitTotalCountVariableName, "Total"), -fromReserve);
            }
            int fromBoard = 0;
            foreach (var t in tokens.Where(t => t.Side == "Player" && !t.Gone && t.Unit == unit).Take(n - fromReserve)) { t.Gone = true; fromBoard++; }
            BookDeployedLoss(units, unit, fromBoard);
            ourDead += fromReserve + fromBoard;
        }
        int enemyShare = outcome == null ? 0 : (int)Math.Round(enemy * outcome.EnemyShare / 100.0);
        // The enemy's losses come from units not holding ground it just took (those keep it for the next map).
        var tookNow = changed.Where(c => c.owner == "Enemy").Select(c => c.tile).ToHashSet(StringComparer.Ordinal);
        foreach (var t in tokens.Where(t => t.Side == "Enemy" && !t.Gone && !t.City).OrderBy(t => tookNow.Contains(t.Tile) ? 1 : 0).Take(Math.Max(0, enemyShare - theirDead))) t.Gone = true;
        theirDead = Math.Max(theirDead, enemyShare);
        AddInt(props.TotalPlayerDeadVariable, ourDead);
        AddInt(props.TotalEnemyDeadVariable, theirDead);

        // --- the phase's war facts, as the map keeps them ---
        var heldNow = tiles.Values.Where(t => !t.Sea && t.Owner == "Player").Select(t => t.Name).ToList();
        int deadOursBefore = GetInt(props.TotalPlayerDeadVariable) - ourDead, deadTheirsBefore = GetInt(props.TotalEnemyDeadVariable) - theirDead;
        if (spec.PhaseStart != null) Run($"Variable[\"{spec.PhaseStart}\"] = \"{WarKit.PhaseSnapshot(phase, deadOursBefore, deadTheirsBefore, heldBefore)}\"", spec.PhaseStart);
        var (taken, lost) = WarKit.PhaseGround(heldBefore, heldNow);
        SetInt(spec.TilesHeld, heldNow.Count);
        if (!string.IsNullOrEmpty(spec.HeldTiles)) Run($"Variable[\"{spec.HeldTiles}\"] = \"{WarKit.HeldList(heldNow)}\"", spec.HeldTiles);
        SetInt(spec.TilesTaken, taken);
        SetInt(spec.TilesLost, lost);
        SetInt(spec.PhaseOurLosses, ourDead);
        SetInt(spec.PhaseEnemyLosses, theirDead);

        // --- cities and the changes of capture events ---
        foreach (var (tile, owner) in changed)
        {
            foreach (var t in tokens.Where(t => t.Tile == tile && WarKit.ClassOf(t.Unit, UnitBridge.ClassOf) == "City"))
                if (units.TryGetValue(t.Unit, out var u) && !string.IsNullOrEmpty(u.isCityCapturedVariableName))
                    Run($"{u.isCityCapturedVariableName} = {(owner == "Player" ? "true" : "false")};", u.isCityCapturedVariableName);
            foreach (var e in plan.Events)
                if (e.On == "capture" && e.Tile == tile && e.To == owner && !string.IsNullOrWhiteSpace(e.Instruction))
                    WarBridge.RunCapture(spec.Operation, e, $"tile {tile} settled as the {(owner == "Player" ? "player" : "enemy")}'s");
        }
        if (outcome != null) Run(outcome.Instruction, $"the changes of the outcome {outcome.Name}");

        Last = $"phase {phase}: ours {ours:0.##} x {boost:0.##} vs {enemy:0.##} (luck {luck:0.##}) = {ratio:0.##} -> {outcome?.Name}; " +
               $"tiles [{string.Join(",", changed.Select(c => c.tile + (c.owner == "Player" ? "+" : "-")))}]; dead ours {ourDead}, theirs {theirDead}";
        Log($"{spec.Mod}: {spec.Operation}: {fragment.NameInDatabase} settled without the map ({(resume ? "on the board the last phase left" : "on a fresh board")}): {Last}.");

        // --- the phase ends, as after the map ---
        var gfm = mgr?.gameFlowManager ?? UnityEngine.Object.FindObjectOfType<GameFlowManager>();
        gfm.FinishStoryFragment(fragment, null);
        try { Playtest.NoteSettled(fragment, phase); } catch (Exception e) { Log("playtest: " + e.Message); }
        bool last = phase >= phases.Count;
        bool early = !string.IsNullOrWhiteSpace(props.IsOperationFinishedEarly) && Holds(props.IsOperationFinishedEarly);
        var pm = UnityEngine.Object.FindObjectOfType<PersistenceManager>();
        if (!last && !early)
        {
            // As after a phase fought on the map: the board stays in the save and the operation stays in progress, so the
            // game keeps the save when it loads (WarFlowManager.Setup clears it otherwise) and the next phase resumes it.
            pm?.SetWarSaveData(ToSave(fragment.NameInDatabase, tiles, tokens, units, resume ? prior : null));
            InProgress(mgr, true);
            return;
        }
        // The operation ends: units still on the board go back to the reserve, the board is cleared, the result is worked
        // out and its report shown (as WarFlowManager does after its last phase).
        foreach (var g in tokens.Where(t => t.Side == "Player" && !t.Gone && WarKit.ClassOf(t.Unit, UnitBridge.ClassOf) != "City").GroupBy(t => t.Unit))
            if (units.TryGetValue(g.Key, out var u))
            {
                int n = g.Count();
                AddInt(u.unitDeployedCountVariableName, -n); AddInt(u.unitTotalCountVariableName, n);
                AddInt(Grand(u.unitTotalCountVariableName, "Deployed"), -n); AddInt(Grand(u.unitTotalCountVariableName, "Total"), n);
            }
        pm?.SetWarSaveData(new WarSaveData());
        InProgress(mgr, false);
        props.IsFinished = true;
        ConditionalInstructionData ci = null;
        foreach (var c in EntityDataManager.ConditionalInstructionData) if (c?.NameInDatabase == props.ResultConditionalInstruction) { ci = c; break; }
        if (ci != null) ConditionalInstructionHelper.Evaluate(ci);
        bool won = false;
        try { won = !string.IsNullOrEmpty(props.ResultVariable) && VeinsLuaHelper.GetVariable(props.ResultVariable).AsBool; } catch { }
        var reportName = won ? props.WinReport : props.LoseReport;
        ReportData report = null;
        foreach (var r in EntityDataManager.ReportsData) if (r?.NameInDatabase == reportName) { report = r; break; }
        Log($"{spec.Operation}: the operation ends {(early && !last ? "early " : "")}after a settled phase: {(won ? "won" : "lost")}.");
        if (report != null)
            try { UnityEngine.Object.FindObjectOfType<ReportPanel>()?.SetupWithoutCycling(report); }
            catch (Exception e) { Warn($"the {(won ? "win" : "lose")} report could not be shown: {e.Message}"); }
    }

    /// <summary>The game's "an operation is in progress" item (a memory item named by the war configuration).</summary>
    static void InProgress(Managers mgr, bool on)
    {
        var wf = mgr?.WarFlowManager;
        if (wf == null) return;
        try { wf.IsAnyOperationInProgress = on; } catch (Exception e) { Warn("the operation's in-progress mark: " + e.Message); }
    }

    /// <summary>Units of a kind lost from the board: deployed count down, dead count up.</summary>
    static void BookDeployedLoss(Dictionary<string, WarUnitTypeData> units, string unit, int n)
    {
        if (n <= 0 || !units.TryGetValue(unit, out var u)) return;
        AddInt(u.unitDeployedCountVariableName, -n);
        AddInt(u.unitDeadCountVariableName, n);
        AddInt(Grand(u.unitTotalCountVariableName, "Deployed"), -n);
    }

    /// <summary>The army's grand count next to a unit type's own ("Set.Army_Unit_Tank_Total" → "Set.Army_Unit_GrandTotal_Total"),
    /// or null when the unit type's count is not named that way.</summary>
    static string Grand(string totalVar, string which)
    {
        if (string.IsNullOrEmpty(totalVar)) return null;
        var m = System.Text.RegularExpressions.Regex.Match(totalVar, @"^(\w+)\.Army_Unit_\w+_Total$");
        if (!m.Success) return null;
        var name = $"{m.Groups[1].Value}.Army_Unit_GrandTotal_{which}";
        try { return VeinsLuaHelper.GetVariable(name).IsNil ? null : name; } catch { return null; }
    }

    /// <summary>A token of the board being settled.</summary>
    sealed class Tok : SettleUnit
    {
        public string Unit, Guid;
        public int Organization = -1;
        public float Rotation;
        public WarSaveData.WarTokenSaveData From;
    }

    /// <summary>The board: tiles (owner, sea, neighbours) and tokens, from the save of the last phase or from the plan.</summary>
    static void BuildBoard(WarOpSpec plan, WarMapSpec map, Dictionary<string, WarUnitTypeData> units, WarSaveData prior,
        Dictionary<string, WarKit.BoardTile> tiles, List<Tok> tokens, HashSet<string> deployment)
    {
        // The tiles as the board sets them up now (the first setup whose rule holds, and the first change that holds).
        var setup = plan.TileSetups.FirstOrDefault(g => Holds(g.When)) ?? plan.TileSetups.Last();
        var byTile = new Dictionary<string, TileSetup>(StringComparer.Ordinal);
        foreach (var t in setup.Tiles) byTile[t.Tile] = t.Copy();
        var change = plan.TileOverrides.FirstOrDefault(g => Holds(g.When));
        if (change != null) foreach (var t in change.Tiles) if (byTile.TryGetValue(t.Tile, out var b) && t.Owner != null) b.Owner = t.Owner;
        foreach (var n in plan.Tiles)
        {
            var t = byTile.TryGetValue(n, out var x) ? x : new TileSetup { Tile = n, Type = "Land", Owner = "Player" };
            tiles[n] = new WarKit.BoardTile { Name = n, Owner = t.Owner, Sea = t.Type == "Sea" };
            if (t.Flags != null && t.Flags.Contains("deployment")) deployment.Add(n);
        }
        // Neighbours: the mod's war map, or the game's tiles.
        if (map != null)
        {
            foreach (var mt in map.Tiles) if (tiles.TryGetValue(mt.Name, out var b)) b.Neighbours.AddRange(mt.Neighbours.Where(tiles.ContainsKey));
        }
        else
        {
            var all = Resources.FindObjectsOfTypeAll<WarTile>();
            var names = new Dictionary<IntPtr, string>();
            foreach (var t in all) if (t != null) names[t.Pointer] = WarBridge.TileName(t);
            foreach (var t in all)
            {
                if (t == null || !tiles.TryGetValue(names[t.Pointer], out var b) || t.adjacentWarTiles == null) continue;
                foreach (var a in t.adjacentWarTiles) if (a != null && names.TryGetValue(a.Pointer, out var an) && tiles.ContainsKey(an) && !b.Neighbours.Contains(an)) b.Neighbours.Add(an);
            }
            if (tiles.Values.All(t => t.Neighbours.Count == 0)) Warn($"{plan.Operation}: the game's war tiles are not loaded, so no ground can change hands");
        }

        if (prior != null)
        {
            foreach (var ts in prior.warTileSaveData)
                if (ts != null && tiles.TryGetValue(ts.tileName ?? "", out var b)) b.Owner = ts.allegiance.ToString();
            if (prior.warTokenSaveData != null)
                foreach (var t in prior.warTokenSaveData)
                    if (t != null) tokens.Add(new Tok { Unit = t.unitTypeName, Tile = WarKit.Bare(t.tileName), Side = t.allegiance.ToString(), Guid = t.guid, Organization = t.remainingOrganization, Rotation = t.rotation, From = t });
        }
        else
        {
            void Add(UnitGroup g, string side) { if (g != null) foreach (var u in g.Units) tokens.Add(new Tok { Unit = u.Unit, Tile = u.Tile, Side = u.Side ?? side }); }
            Add(plan.EnemyUnitOverrides.FirstOrDefault(g => Holds(g.When)) ?? plan.EnemyUnits.FirstOrDefault(g => Holds(g.When)), "Enemy");
            Add(plan.PlayerCities.FirstOrDefault(g => Holds(g.When)), "Player");
            Add(plan.EnemyCities.FirstOrDefault(g => Holds(g.When)), "Enemy");
        }
        foreach (var t in tokens) if (tiles.TryGetValue(t.Tile ?? "", out var b) && b.Unit == null) b.Unit = t.Side;
    }

    /// <summary>The board after the settled phase, as the game's war save keeps it, for the next phase to resume.</summary>
    static WarSaveData ToSave(string fragment, Dictionary<string, WarKit.BoardTile> tiles, List<Tok> tokens, Dictionary<string, WarUnitTypeData> units, WarSaveData prior)
    {
        var w = new WarSaveData
        {
            warFragmentName = fragment,
            warTokenSaveData = new IlList.List<WarSaveData.WarTokenSaveData>(),
            warBattleSaveData = new IlList.List<WarSaveData.WarBattleSaveData>(),
            warObjectiveSaveData = prior?.warObjectiveSaveData ?? new IlList.List<WarSaveData.WarObjectiveSaveData>(),
            warTileSaveData = new IlList.List<WarSaveData.WarTileSaveData>(),
            tileAllegianceChangeSaveData = prior?.tileAllegianceChangeSaveData ?? new IlList.List<WarSaveData.TileAllegianceChangeSaveData>(),
            warStartBattleEventSaveData = prior?.warStartBattleEventSaveData ?? new IlList.List<WarSaveData.WarStartBattleEventSaveData>(),
        };
        var old = new Dictionary<string, WarSaveData.WarTileSaveData>(StringComparer.Ordinal);
        if (prior?.warTileSaveData != null) foreach (var t in prior.warTileSaveData) if (t?.tileName != null) old[t.tileName] = t;
        foreach (var b in tiles.Values)
        {
            var ts = old.TryGetValue(b.Name, out var o) ? o : new WarSaveData.WarTileSaveData
            {
                tileName = b.Name,
                fortLevelChanges = new IlList.List<WarSaveData.WarTileSaveData.WarTileFortLevelChange>(),
                coastalArtilleryChanges = new IlList.List<WarSaveData.WarTileSaveData.WarTileCoastalArtilleryChange>(),
                antiAirChanges = new IlList.List<WarSaveData.WarTileSaveData.WarTileAntiAirChange>(),
                enemyAirFieldChanges = new IlList.List<WarSaveData.WarTileSaveData.WarEnemyAirFieldChange>(),
                supplyLineConnectionBrokenChanges = new IlList.List<WarSaveData.WarTileSaveData.WarTileSupplyLineConnectionBrokenChange>(),
            };
            if (Enum.TryParse<WarToken.WarAllegiance>(b.Owner, out var a)) ts.allegiance = a;
            w.warTileSaveData.Add(ts);
        }
        foreach (var t in tokens.Where(t => !t.Gone))
        {
            var ts = t.From ?? new WarSaveData.WarTokenSaveData
            {
                guid = System.Guid.NewGuid().ToString(), unitTypeName = t.Unit, tileName = "Tile_" + t.Tile, rotation = 0,
                remainingOrganization = units.TryGetValue(t.Unit, out var u) ? u.organization : 1, isDeployedWithInstruction = false,
                tokenStatusEffects = new IlList.List<WarToken.WarTokenStatusEffectType>(),
            };
            if (Enum.TryParse<WarToken.WarAllegiance>(t.Side, out var a)) ts.allegiance = a;
            // The game finds a saved token's tile by the tile object's name ("Tile_17"), as it writes them itself.
            ts.tileName = "Tile_" + t.Tile;
            w.warTokenSaveData.Add(ts);
        }
        return w;
    }
}

[HarmonyPatch(typeof(WarFlowManager), nameof(WarFlowManager.SetupWarFragment))]
static class WarPhaseSettle
{
    static bool Prefix(WarFragmentData __0)
    {
        Perf.Mark("war fragment setup");
        using var _ = Perf.Time("War.settle");
        try { SaveImportBridge.BeforeWarPhase(); } catch (Exception e) { Plugin.Log.Warning("Older saves: " + e.Message); }
        try { return !WarSettleBridge.TrySettle(__0); }
        catch (Exception e) { Plugin.Log.Error("War: settle: " + e); return true; }
    }
}
