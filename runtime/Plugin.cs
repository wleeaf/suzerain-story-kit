using HarmonyLib;
using Il2Cpp;
using MelonLoader;
using MelonLoader.Utils;

[assembly: MelonInfo(typeof(ModKit.Runtime.Plugin), "ModKit Runtime", ModKit.Runtime.Plugin.Version, "Wleeaf", null)]
[assembly: MelonGame("Torpor Games", "Suzerain")]
// The patches are applied one by one in OnInitializeMelon: a game update that breaks one (the playtest's, say) must
// not take the database merge down with it, and the playtest patches are only applied when a playtest is armed.
[assembly: HarmonyDontPatchAll]

namespace ModKit.Runtime;

/// <summary>
/// Loads data mods from &lt;game&gt;/StoryMods into the game's own database. A mod is a folder with mod.json and
/// data/&lt;File&gt;.json files shaped like the game's (<c>{"items": [...]}</c>). Just before the game parses its
/// database, each mod file is merged into the game file of the same name; the game then loads it as its own.
/// </summary>
public class Plugin : MelonMod
{
    public const string Version = "0.1.0";
    internal static MelonLogger.Instance Log;
    internal static string ModsDir;
    internal static List<StoryMod> Mods = new();
    internal static List<MergeRecord> LastMerge = new();
    /// <summary>Problems with mod folders and with the runtime itself, for the load report.</summary>
    internal static List<ModProblem> Problems = new();
    static bool _patchedByUs;

    public override void OnInitializeMelon()
    {
        Log = LoggerInstance;
        ModsDir = Path.Combine(MelonEnvironment.GameRootDirectory, "StoryMods");
        try
        {
            Directory.CreateDirectory(ModsDir);
            Mods = StoryMod.Discover(ModsDir, Problems, s => Log.Msg(s));
            foreach (var p in Problems) Log.Warning($"{p.Mod}: {p.Message}");
            Log.Msg($"{Mods.Count} story mod(s) in {ModsDir}: {string.Join(", ", Mods.Select(m => $"{m.Id} {m.Version}"))}");
        }
        catch (Exception e) { Log.Error("Looking for story mods failed; the game loads without them. " + e); }
        Patch(typeof(MergeBeforeParse), typeof(ReportAfterLoad));
        Patch(typeof(ForcedStart), typeof(ForcedFinish));
        Patch(typeof(WarPhaseSetup), typeof(WarObjectivesFresh), typeof(WarObjectivesSaved), typeof(WarIndexFresh), typeof(WarIndexSaved), typeof(WarSettingsRestore),
            typeof(WarLandings), typeof(WarTileChanged), typeof(WarPhaseEnding), typeof(WarPhaseFinishing), typeof(WarPhaseSettle));
        Patch(typeof(UnitsOnDeployment), typeof(UnitsOnProduction), typeof(UnitsOnTrainingDone));
        Patch(typeof(NewsPictureOnArticle), typeof(PlacesBeforeTokenSetup), typeof(MapPaintOnLayers), typeof(MapPaintOnFragment), typeof(WarMapBeforeTiles), typeof(WarMapCameraCentre), typeof(WarMapCameraDeploy));
        Patch(typeof(SaveKeepsQuotes), typeof(TextVersionsOnFormat), typeof(TurnStartFacts), typeof(TurnStartFactsAfterInstruction));
        Patch(typeof(LuaChunkCache));
        Patch(typeof(SceneOrderOnEvaluate), typeof(SceneOrderOnAnnounce), typeof(SceneOrderEndTurnButton), typeof(SceneOrderEndTurn));
        try { Playtest.Arm(ModsDir); } catch (Exception e) { Log.Error("Playtest: " + e.Message); }
        if (Playtest.Armed) Patch(typeof(PtLine1), typeof(PtLine2), typeof(PtLine3), typeof(PtChoice1), typeof(PtChoice2), typeof(PtChoice3), typeof(PtWarEndButton), typeof(PtFinish), typeof(PtFinishWar),
            typeof(PtMusic), typeof(PtSound), typeof(PtStopMusic), typeof(PtLookAt));
    }

    void Patch(params Type[] patches)
    {
        // If MelonLoader patched everything already (an older loader that ignores HarmonyDontPatchAll), patching again
        // would run the merge twice.
        bool already = false;
        try { already = HarmonyLib.Harmony.GetAllPatchedMethods().Any(m => HarmonyLib.Harmony.GetPatchInfo(m)?.Owners.Contains(HarmonyInstance.Id) == true) && !_patchedByUs; }
        catch { }
        if (already) { Log.Warning("The game was already hooked by the loader; playtest hooks may be active."); return; }
        _patchedByUs = true;
        foreach (var t in patches)
        {
            try { HarmonyInstance.CreateClassProcessor(t).Patch(); }
            catch (Exception e)
            {
                Log.Error($"Cannot hook the game ({t.Name}): {e.Message}");
                Problems.Add(new("ModKit Runtime", "", $"cannot hook the game ({t.Name}); this game version may need a newer runtime: {e.Message}"));
            }
        }
    }

    public override void OnLateInitializeMelon()
    {
        // The asset hook (mod images, mod unit types loaded by name). Without it the rest of the kit still works.
        try { AssetHook.Install(); UnitBridge.Install(); ImageBridge.Install(); }
        catch (Exception e)
        {
            Log.Error("Cannot hook the game's asset loader; mod images and saved wars with mod unit types won't load. " + e.Message);
            Problems.Add(new("ModKit Runtime", "", $"cannot hook the game's asset loader (mod images, mod unit types in saved wars): {e.Message}"));
        }
    }

    public override void OnUpdate()
    {
        ForcedDecisions.Update();
        MapPaintBridge.Update();
        if (Playtest.Armed) Playtest.Update();
    }
}

/// <summary>The game's database texts (VeinsDatabaseManager.jsonByName) for the merger.</summary>
sealed class GameDatabaseTexts : IDatabaseTexts
{
    readonly Il2CppSystem.Collections.Generic.Dictionary<string, string> _db;
    public GameDatabaseTexts(Il2CppSystem.Collections.Generic.Dictionary<string, string> db) => _db = db;
    public IEnumerable<string> Names { get { var l = new List<string>(); foreach (var kv in _db) l.Add(kv.Key); return l; } }
    public bool Has(string file) => _db.ContainsKey(file);
    public string Get(string file) => _db[file];
    public void Set(string file, string json) => _db[file] = json;
}

[HarmonyPatch(typeof(VeinsDatabaseManager), nameof(VeinsDatabaseManager.ParseFlowNodes))]
static class MergeBeforeParse
{
    static void Prefix()
    {
        try
        {
            var db = VeinsDatabaseManager.jsonByName;
            if (db == null) { Plugin.Log.Error("The game's database is not loaded yet; story mods not merged."); return; }
            try { GameIndex.Collect(db, Plugin.Log); }
            catch (Exception e) { Plugin.Log.Error("Game index failed: " + e); }
            var sw = System.Diagnostics.Stopwatch.StartNew();
            Plugin.LastMerge = DatabaseMerger.Apply(new GameDatabaseTexts(db), Plugin.Mods, s => Plugin.Log.Msg(s), s => Plugin.Log.Warning(s));
            Plugin.Log.Msg($"Merged {Plugin.LastMerge.Count(r => r.Error == null)} of {Plugin.LastMerge.Count} mod file(s) into the database in {sw.ElapsedMilliseconds} ms.");
        }
        catch (Exception e)
        {
            Plugin.Log.Error("Merging story mods failed; the game loads without them. " + e);
        }
    }
}

[HarmonyPatch(typeof(VeinsDatabaseManager), nameof(VeinsDatabaseManager.LoadRuntimeData))]
static class ReportAfterLoad
{
    static void Postfix()
    {
        try { GameIndex.Finish(Plugin.Log); }
        catch (Exception e) { Plugin.Log.Error("Game index failed: " + e); }
        try { LoadReport.Write(Plugin.Mods, Plugin.LastMerge, Plugin.Problems, Plugin.ModsDir, Plugin.Log); }
        catch (Exception e) { Plugin.Log.Error("Load report failed: " + e); }
    }
}
