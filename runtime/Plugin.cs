using HarmonyLib;
using Il2Cpp;
using MelonLoader;
using MelonLoader.Utils;

[assembly: MelonInfo(typeof(ModKit.Runtime.Plugin), "ModKit Runtime", "0.1.0", "Wleeaf", null)]
[assembly: MelonGame("Torpor Games", "Suzerain")]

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

    public override void OnInitializeMelon()
    {
        Log = LoggerInstance;
        ModsDir = Path.Combine(MelonEnvironment.GameRootDirectory, "StoryMods");
        Directory.CreateDirectory(ModsDir);
        Mods = StoryMod.Discover(ModsDir, Log);
        Log.Msg($"{Mods.Count} story mod(s) in {ModsDir}: {string.Join(", ", Mods.Select(m => $"{m.Id} {m.Version}"))}");
        Playtest.Arm(ModsDir);
    }

    public override void OnUpdate() => Playtest.Update();
}

[HarmonyPatch(typeof(VeinsDatabaseManager), nameof(VeinsDatabaseManager.ParseFlowNodes))]
static class MergeBeforeParse
{
    static void Prefix()
    {
        try
        {
            try { GameIndex.Collect(VeinsDatabaseManager.jsonByName, Plugin.Log); }
            catch (Exception e) { Plugin.Log.Error("Game index failed: " + e); }
            var sw = System.Diagnostics.Stopwatch.StartNew();
            Plugin.LastMerge = DatabaseMerger.Apply(VeinsDatabaseManager.jsonByName, Plugin.Mods, Plugin.Log);
            Plugin.Log.Msg($"Merged {Plugin.LastMerge.Count} mod file(s) into the database in {sw.ElapsedMilliseconds} ms.");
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
        try { LoadReport.Write(Plugin.Mods, Plugin.LastMerge, Plugin.ModsDir, Plugin.Log); }
        catch (Exception e) { Plugin.Log.Error("Load report failed: " + e); }
    }
}
