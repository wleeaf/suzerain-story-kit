using HarmonyLib;
using Il2Cpp;
using UnityEngine;
using IlList = Il2CppSystem.Collections.Generic;

namespace ModKit.Runtime;

/// <summary>
/// Mod unit types (kit/UnitType.json). Each is a copy of a game unit type (<c>Object.Instantiate</c> of its
/// <c>WarUnitTypeData</c>, so the model, sounds and everything else the kit doesn't set stay the base's) with the mod's
/// name, texts, stats, flags, training costs, pictures and count variables. They are made the first time something
/// asks for them and kept for the session. The game finds them in four ways: a war operation's units and cities name
/// them (WarBridge builds the board with them), a saved war loads them by name (the asset hook answers
/// <c>AssetLoader.LoadAsset&lt;WarUnitTypeData&gt;("&lt;unit types folder&gt;/&lt;name&gt;")</c>), the deployment panel
/// lists the ones the player can deploy, and the production panel the trainable ones.
/// </summary>
static class UnitBridge
{
    static readonly Dictionary<string, WarUnitTypeData> _made = new(StringComparer.Ordinal);
    static readonly UnitTypeAttempts _attempts = new();
    static string _dir;

    static void Log(string s) => Plugin.Log.Msg("Units: " + s);
    static void Warn(string s) => Plugin.Log.Warning("Units: " + s);

    public static void Install()
    {
        AssetHook.Handlers.Add((path, method) =>
        {
            if (Kit.UnitTypes.Count == 0 || method == AssetHook.SpriteMethod || (method == AssetHook.TextureMethod && method != IntPtr.Zero)) return IntPtr.Zero;
            int slash = path.LastIndexOf('/');
            var name = slash >= 0 ? path.Substring(slash + 1) : path;
            if (!Kit.UnitTypes.ContainsKey(name)) return IntPtr.Zero;
            var u = Get(name);
            return u != null ? u.Pointer : IntPtr.Zero;
        });
    }

    /// <summary>The game's unit types folder (WarTokenManager.unitTypesDirectory), once a war manager was seen.</summary>
    static string Dir()
    {
        if (!string.IsNullOrEmpty(_dir)) return _dir;
        try { foreach (var m in Resources.FindObjectsOfTypeAll<WarTokenManager>()) if (!string.IsNullOrEmpty(m.unitTypesDirectory)) { _dir = m.unitTypesDirectory; break; } } catch { }
        return _dir;
    }

    /// <summary>A game unit type by asset name: loaded ones first, then by the game's own loader.</summary>
    internal static WarUnitTypeData GameUnit(string name)
    {
        if (Kit.UnitTypes.ContainsKey(name)) return null;
        try { foreach (var u in Resources.FindObjectsOfTypeAll<WarUnitTypeData>()) if (u != null && u.name == name && !_made.ContainsKey(u.name)) return u; } catch { }
        var dir = Dir();
        if (string.IsNullOrEmpty(dir)) return null;
        try { return AssetLoader.LoadAsset<WarUnitTypeData>(dir + "/" + name, FileExtension.ScriptableObject); } catch { return null; }
    }

    /// <summary>A mod unit type, made on first use; null when its base can't be found.</summary>
    public static WarUnitTypeData Get(string name)
    {
        if (_made.TryGetValue(name, out var have) && have != null) { Refit(name, have); return have; }
        if (!Kit.UnitTypes.TryGetValue(name, out var spec) || !_attempts.ShouldTry(name)) return null;
        var b = GameUnit(spec.Base);
        if (b == null)
        {
            var (say, warn) = _attempts.BaseNotFound(spec, !string.IsNullOrEmpty(Dir()));
            if (say != null) { if (warn) Warn(say); else Log(say); }
            return null;
        }
        var bad = UnitTypeKit.CheckBase(spec, b.unitType.ToString());
        if (bad != null) { Warn(_attempts.Unfit(spec, bad)); return null; }
        var u = UnityEngine.Object.Instantiate(b);
        u.name = spec.Name;
        u.hideFlags = HideFlags.DontUnloadUnusedAsset;
        if (spec.Side != null) u.unitAlignment = Enum.Parse<WarUnitTypeData.UnitAlignment>(spec.Side);
        if (spec.Title != null) { u.unitName = spec.Title; u.unitNameLocaId = ""; }
        if (spec.Description != null) { u.unitDescription = spec.Description; u.unitDescriptionLocaId = ""; }
        if (spec.Organization is int og) u.organization = og;
        if (spec.Attack is int at) u.attack = at;
        if (spec.Defence is int df) u.defence = df;
        if (spec.LandSupport is int ls) u.landSupport = ls;
        if (spec.NavalSupport is int ns) u.navalSupport = ns;
        if (spec.Trainable is bool tr) u.isTrainable = tr;
        if (spec.FastMoveOnSupplyLine is bool f1) u.fastMoveOnSupplyLine = f1;
        if (spec.SkipMountainPenalty is bool f2) u.skipMountainPenalty = f2;
        if (spec.MountainCrossingPenalty is bool f3) u.mountainBattleCrossingAttackPenalty = f3;
        if (spec.CanBlockade is bool f4) u.canBlockade = f4;
        foreach (var (k, v) in spec.Costs)
            switch (k)
            {
                case "manpower": u.trainingManpowerCost = v; break;
                case "equipment": u.trainingEquipmentCost = v; break;
                case "tanks": u.trainingTanksCost = v; break;
                case "trucks": u.trainingTrucksCost = v; break;
                case "ships": u.trainingShipsCost = v; break;
                case "submarines": u.trainingSubmarinesCost = v; break;
                case "bombers": u.trainingBomberPlanesCost = v; break;
                case "fighters": u.trainingFighterPlanesCost = v; break;
            }
        foreach (var (k, v) in spec.Variables)
            switch (k)
            {
                case "total": u.unitTotalCountVariableName = v; break;
                case "dead": u.unitDeadCountVariableName = v; break;
                case "deployed": u.unitDeployedCountVariableName = v; break;
                case "inTraining": u.unitInTrainingCountVariableName = v; break;
                case "onMission": u.unitOnMissionCountVariableName = v; break;
                case "captured": u.isCityCapturedVariableName = v; break;
            }
        if (spec.Image != null) u.unitImage = spec.Image;
        if (spec.Icon != null) u.deploymentIcon = spec.Icon;
        if (spec.Scale is double sc) u.modelScale = (float)sc;
        _made[name] = u;
        _attempts.Made(name);
        Refit(name, u);   // a base found loaded may itself hold a model unloaded with an earlier scene
        Log($"{spec.Mod}: made {name} from {spec.Base} ({u.unitType}, {u.unitAlignment}): organization {u.organization}, attack {u.attack}, defence {u.defence}, " +
            $"trainable {u.isTrainable}, total in {u.unitTotalCountVariableName}.");
        return u;
    }

    /// <summary>
    /// A copy shares its base's model (mesh and material), which belong to the game's unit type asset. When the game
    /// loads its scene again (the escape menu's Load Last Checkpoint, a save loaded after a war in the same session) it
    /// lets go of that asset and the model is unloaded with it, while the copy, kept for the session, lives on: its
    /// tokens then drew nothing but their shadow (Zille War 2.0.2: "only the shadows" of the cities after a checkpoint).
    /// So whenever a copy is asked for, a model that has gone is taken again from the base as the game has it now.
    /// </summary>
    static void Refit(string name, WarUnitTypeData u)
    {
        var m = u.defaultModel;
        if (m.mesh != null && m.material != null) return;
        if (!Kit.UnitTypes.TryGetValue(name, out var spec)) return;
        WarUnitTypeData b = null;
        try { foreach (var x in Resources.FindObjectsOfTypeAll<WarUnitTypeData>()) if (x != null && x.name == spec.Base && !_made.ContainsKey(x.name) && x.defaultModel.mesh != null) { b = x; break; } } catch { }
        var dir = Dir();
        if (b == null && !string.IsNullOrEmpty(dir))
            try { b = AssetLoader.LoadAsset<WarUnitTypeData>(dir + "/" + spec.Base, FileExtension.ScriptableObject); } catch { }
        if (b == null || b.defaultModel.mesh == null) { if (_refitTold.Add(name)) Warn($"{spec.Mod}: {name}: its model went with the game's {spec.Base}, which can't be found again; its tokens show no model."); return; }
        u.defaultModel = b.defaultModel;
        Log($"{spec.Mod}: {name}: its model went with the scene the game left; taken again from {spec.Base} ({b.defaultModel.mesh.name}).");
    }
    static readonly HashSet<string> _refitTold = new(StringComparer.Ordinal);

    /// <summary>Every mod unit type that can be made now.</summary>
    public static List<WarUnitTypeData> All()
    {
        var l = new List<WarUnitTypeData>();
        foreach (var n in Kit.UnitTypes.Keys) { var u = Get(n); if (u != null) l.Add(u); }
        return l;
    }

    /// <summary>A mod unit type's class, for the board checks (null for the game's own).</summary>
    public static string ClassOf(string name)
    {
        if (!Kit.UnitTypes.TryGetValue(name, out var spec)) return null;
        if (spec.Class != null) return spec.Class;
        return Get(name)?.unitType.ToString();
    }

    static void AddTo(IlList.List<WarUnitTypeData> list, Func<UnitTypeSpec, WarUnitTypeData, bool> want, string where)
    {
        if (list == null || Kit.UnitTypes.Count == 0) return;
        var have = new HashSet<string>(StringComparer.Ordinal);
        foreach (var x in list) if (x != null) have.Add(x.name);
        var added = new List<string>();
        foreach (var (n, spec) in Kit.UnitTypes)
        {
            if (have.Contains(n)) continue;
            var u = Get(n);
            if (u == null || !want(spec, u)) continue;
            list.Add(u);
            added.Add(n);
        }
        if (added.Count > 0) Log($"{where}: added {string.Join(", ", added)}.");
    }

    public static void OnDeploymentSetup(WarDeploymentPanel p) =>
        AddTo(p?.availableDeploymentUnits, (s, u) => s.Deployable && u.unitType != WarUnitTypeData.UnitType.City && u.unitType != WarUnitTypeData.UnitType.AirUnit, "deployment panel");

    public static void OnProduction(WarProductionPanel p) =>
        AddTo(p?.availableUnits, (s, u) => u.isTrainable && (u.unitType == WarUnitTypeData.UnitType.LandUnit || u.unitType == WarUnitTypeData.UnitType.NavalUnit), "production panel");

    /// <summary>A game starts or loads: unit types left out in the last one are tried again (its story may have had
    /// no war), and the war unit types folder is looked up again.</summary>
    public static void NewGame() { _attempts.NewGame(); _dir = null; }

    /// <summary>Whether a mod unit type with a count of its own has units deployed.</summary>
    public static bool AnyDeployed()
    {
        foreach (var u in Kit.UnitTypes.Values)
            try { if (u.Variables.TryGetValue("deployed", out var v) && VeinsLuaHelper.GetVariable(v) is { IsNil: false } n && n.AsFloat > 0) return true; } catch { }
        return false;
    }

    /// <summary>When a war is set up: the war configuration's list of every unit type includes the mod's.</summary>
    public static void OnWarSetup(WarConfiguration cfg)
    {
        AddTo(cfg?.allWarUnitTypeDatas, (_, _) => true, "war configuration");
        ShareTerrain(cfg);
    }

    /// <summary>
    /// The war's terrain bonuses (mountains, fort levels 1 and 2) are listed per unit type and found by the unit type
    /// itself, so a copy found none and fought on a mountain or behind a fort like on open ground (a mod's infantry lost
    /// the +1/+1 its base gets on a mountain). Each copy gets its base's entry in every list that has one; the game's
    /// city types have no entry, so a mod's cities are unchanged.
    /// </summary>
    static void ShareTerrain(WarConfiguration cfg)
    {
        if (cfg == null || _made.Count == 0) return;
        var sets = new (string what, WarTileStatEffectsData d)[] { ("mountain", cfg.MountainStatEffectData), ("fort 1", cfg.FortLevel1StatEffectData), ("fort 2", cfg.FortLevel2StatEffectData) };
        var told = new List<string>();
        foreach (var (what, d) in sets)
        {
            var list = d?.effects;
            if (list == null) continue;
            foreach (var (n, spec) in Kit.UnitTypes)
            {
                if (!_made.TryGetValue(n, out var u) || u == null) continue;
                WarTileStatEffectsData.WarTileEffect from = null; bool has = false;
                foreach (var e in list)
                {
                    var t = e?.warUnitTypeData;
                    if (t == null) continue;
                    if (t.Pointer == u.Pointer) has = true;
                    else if (t.name == spec.Base && from == null) from = e;
                }
                if (has || from == null) continue;
                list.Add(new WarTileStatEffectsData.WarTileEffect
                {
                    effectName = from.effectName, warUnitTypeData = u, attackModifier = from.attackModifier, defenceModifier = from.defenceModifier,
                    landSupportModifier = from.landSupportModifier, navalSupportModifier = from.navalSupportModifier,
                });
                told.Add($"{n} {what} (attack {from.attackModifier:+0;-0;0}, defence {from.defenceModifier:+0;-0;0}, land support {from.landSupportModifier:+0;-0;0})");
            }
        }
        if (told.Count > 0) Log("war configuration: terrain bonuses of their base for " + string.Join(", ", told) + ".");
        else if (_terrainTold.Add("none"))
        {
            var bases = Kit.UnitTypes.Values.Select(x => x.Base).Distinct().ToList();
            Log($"war configuration: none of the bases of the mod's unit types ({string.Join(", ", bases)}) has a terrain bonus to share " +
                $"(mountain lists {Count(cfg.MountainStatEffectData)}, fort 1 {Count(cfg.FortLevel1StatEffectData)}, fort 2 {Count(cfg.FortLevel2StatEffectData)} unit types).");
        }
    }
    static readonly HashSet<string> _terrainTold = new(StringComparer.Ordinal);
    static int Count(WarTileStatEffectsData d) { try { return d?.effects?.Count ?? 0; } catch { return 0; }
    }
}

/// <summary>As a scene starts with no operation in progress, the game counts the units still deployed back into the
/// reserve (a war just ended), going through the war configuration's unit types: a mod's among them, when any is deployed
/// (so nothing is loaded for it in a story or a game without them).</summary>
[HarmonyPatch(typeof(WarFlowManager), nameof(WarFlowManager.Setup))]
static class UnitsOnRefund
{
    static void Prefix(WarFlowManager __instance)
    {
        try { if (UnitBridge.AnyDeployed()) UnitBridge.OnWarSetup(__instance.warConfiguration); }
        catch (Exception e) { Plugin.Log.Error("Units: counting deployed units back: " + e.Message); }
    }
}

[HarmonyPatch(typeof(WarDeploymentPanel), nameof(WarDeploymentPanel.Setup))]
static class UnitsOnDeployment
{
    static void Prefix(WarDeploymentPanel __instance) { using var _ = Perf.Time("Units.deploy"); try { UnitBridge.OnDeploymentSetup(__instance); } catch (Exception e) { Plugin.Log.Error("Units: deployment panel: " + e.Message); } }
}

[HarmonyPatch(typeof(WarProductionPanel), nameof(WarProductionPanel.Setup), new[] { typeof(WarProductionPanelData) })]
static class UnitsOnProduction
{
    static void Prefix(WarProductionPanel __instance) { try { UnitBridge.OnProduction(__instance); } catch (Exception e) { Plugin.Log.Error("Units: production panel: " + e.Message); } }
}

[HarmonyPatch(typeof(WarProductionPanel), nameof(WarProductionPanel.AddInTrainingUnitToTotalUnitOnTurnEnd))]
static class UnitsOnTrainingDone
{
    static void Prefix(WarProductionPanel __instance) { try { UnitBridge.OnProduction(__instance); } catch (Exception e) { Plugin.Log.Error("Units: training: " + e.Message); } }
}

[HarmonyPatch(typeof(PersistenceManager), nameof(PersistenceManager.CreateNewCampaign))]
static class UnitsOnNewGame
{
    static void Prefix() { try { UnitBridge.NewGame(); } catch (Exception e) { Plugin.Log.Error("Units: new game: " + e.Message); } }
}

[HarmonyPatch(typeof(PersistenceManager), nameof(PersistenceManager.LoadSaveFile))]
static class UnitsOnLoad
{
    static void Prefix() { try { UnitBridge.NewGame(); } catch (Exception e) { Plugin.Log.Error("Units: loading a save: " + e.Message); } }
}
