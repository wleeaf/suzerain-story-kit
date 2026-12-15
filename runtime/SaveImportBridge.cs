using HarmonyLib;
using Il2Cpp;

namespace ModKit.Runtime;

/// <summary>
/// Carries a save of an older version of a mod over to this one, when it is loaded (kit/SaveImport.json; the editor's
/// "older saves"). Right after the game has loaded a save's variables, for each loaded spec whose story it is
/// (<see cref="SaveImportKit.Skip"/> says which saves are left alone): the older values are read (SuzerainModdingKit's
/// moddingkit/&lt;save&gt;.json, or the save's own variables), the mod's script sets this version's memory items from them,
/// and the war board kept in the save takes this version's names (the game resumes the next phase from it). The script
/// runs again whenever the game sets its variables before the first step (the game loads a save's variables after
/// LoadSaveFile has returned), and before the first steps; it sets values from the older ones only, so running it again
/// gives the same game. A new campaign is never carried over:
/// SuzerainModdingKit's active.json may still be there from a game played before.
/// </summary>
public static class SaveImportBridge
{
    static bool _newGame;
    static List<(SaveImportSpec spec, string chunk)> _again;
    static bool _reloaded;   // the game has set its variables (again) since the save was carried over
    static int _steps;       // steps evaluated since

    internal static void OnNewCampaign() => _newGame = true;

    internal static void OnLoaded(PersistenceManager pm, SaveFile file)
    {
        bool newGame = _newGame;
        _newGame = false;
        _again = null; _reloaded = false; _steps = 0;
        if (Kit.SaveImports.Count == 0) return;
        var data = file?.saveData;
        if (data == null) return;
        string variables = data.variables ?? "";
        bool active = data.saveFileType == PersistenceManager.SaveFileType.Active;
        string dir = null;
        try { dir = !string.IsNullOrEmpty(file.path) && Path.IsPathRooted(file.path) ? Path.GetDirectoryName(file.path) : UnityEngine.Application.persistentDataPath; } catch { }
        foreach (var s in Kit.SaveImports.Values)
        {
            try
            {
                string smk = s.From == "moddingkit" ? SaveImportKit.ModdingKitFile(dir, file.fileName, active) : null;
                bool found = smk != null && File.Exists(smk);
                // The active save's file is SuzerainModdingKit's active.json, written with every save of the active
                // game: one written long before or after the save is left from another game.
                if (found && active && Math.Abs((File.GetLastWriteTimeUtc(smk) - File.GetLastWriteTimeUtc(file.path)).TotalMinutes) > 10) found = false;
                var why = SaveImportKit.Skip(s, data.currentStoryPack, variables, newGame, found);
                if (why != null) { if (newGame || found || s.From == "save") Plugin.Log.Msg($"Older saves ({s.Mod}): {file.fileName}: not carried over ({why})."); continue; }
                List<KeyValuePair<string, string>> old;
                if (s.From == "moddingkit")
                    old = SaveImportKit.ReadModdingKit(File.ReadAllText(smk), s.Set).Select(p => new KeyValuePair<string, string>(p.Key, SaveImportKit.LuaValue(p.Value))).ToList();
                else old = SaveImportKit.FromSaveText(variables, s.Set);
                var updates = new List<(string, string, string)>();
                if (data.entityUpdates != null) foreach (var u in data.entityUpdates) if (u != null) updates.Add((u.nameInDatabase, u.fieldName, u.fieldValue));
                var shown = SaveImportKit.Shown(updates, s.Set);
                var chunk = SaveImportKit.Chunk(s, old, shown);
                Run(chunk);
                (_again ??= new()).Add((s, chunk));
                int renamed = RenameBoard(data.warSaveData, s.Names);
                var act = pm?.activeSaveFile?.saveData;
                if (act != null && act.Pointer != data.Pointer) renamed += RenameBoard(act.warSaveData, s.Names);
                Plugin.Log.Msg($"Older saves ({s.Mod}): {file.fileName} carried over by {s.Name}: {old.Count} older value(s) read from {(s.From == "moddingkit" ? Path.GetFileName(smk) : "the save")}, {shown.Count} of its records shown, {renamed} name(s) of the war board renamed{(Done(s) ? "" : $"; but {s.Done} did not turn yes")}.");
            }
            catch (Exception e) { Plugin.Log.Warning($"Older saves ({s.Mod}): {file?.fileName}: {s.Name} failed: {e.Message}"); }
        }
    }

    /// <summary>The game has set its variables from a save (or to their defaults): a save just carried over is carried
    /// over again on top.</summary>
    internal static void OnVariablesSet(string how)
    {
        if (_again == null) return;
        _reloaded = true;
        RunAgain($"after the game set its variables ({how})");
    }

    /// <summary>Before each step: the scripts once more, until the game has set its variables after the load and a
    /// step has been evaluated since, or at most for the first two steps (the same values from the same older ones).</summary>
    internal static void BeforeStep()
    {
        if (_again == null) return;
        RunAgain("before a step");
        if (_reloaded || ++_steps >= 2) _again = null;
    }

    static void RunAgain(string when)
    {
        foreach (var (s, chunk) in _again)
        {
            try
            {
                bool was = Done(s);
                Run(chunk);
                if (!was) Plugin.Log.Msg($"Older saves ({s.Mod}): {s.Name} run again {when}; {(Done(s) ? "it holds now" : $"{s.Done} still did not turn yes")}.");
            }
            catch (Exception e) { Plugin.Log.Warning($"Older saves ({s.Mod}): {s.Name} failed {when}: {e.Message}"); }
        }
    }

    /// <summary>Runs a chunk as plain Lua: not through the game's statement converter (VeinsLuaHelper.RunInstant takes
    /// articy-style statements one by one, and reads Set.Name as a memory item).</summary>
    static void Run(string chunk)
    {
        var lua = VeinsRuntimeManager.Lua ?? throw new InvalidOperationException("the game's Lua is not ready");
        lua.ExecuteRaw(chunk);
    }

    static bool Done(SaveImportSpec s)
    {
        try { var r = VeinsLuaHelper.GetVariable(s.Done); return !r.IsNil && r.AsBool; } catch { return false; }
    }

    /// <summary>Before the game sets a war phase up (on the map or settled without it): a board kept in the active save
    /// under an older version's names takes this version's. The board is renamed when the save is loaded too, but in
    /// the save object loaded, and the game's active save is not always that object (run Z6: the phase found the older
    /// names). An older version's names are never this version's, so this needs no memory of which save was carried
    /// over.</summary>
    internal static void BeforeWarPhase()
    {
        if (Kit.SaveImports.Count == 0) return;
        var w = UnityEngine.Object.FindObjectOfType<PersistenceManager>()?.activeSaveFile?.saveData?.warSaveData;
        if (w == null) return;
        int n = 0;
        foreach (var s in Kit.SaveImports.Values) n += RenameBoard(w, s.Names);
        if (n > 0) Plugin.Log.Msg($"Older saves: {n} name(s) of the war board kept in the save renamed before the phase.");
    }

    static int RenameBoard(WarSaveData w, IReadOnlyDictionary<string, string> names)
    {
        if (w == null || names.Count == 0) return 0;
        int n = 0;
        string R(string x) { var y = SaveImportKit.Renamed(x, names); if (!ReferenceEquals(x, y) && x != y) n++; return y; }
        w.warFragmentName = R(w.warFragmentName);
        if (w.warTokenSaveData != null) foreach (var t in w.warTokenSaveData) if (t != null) t.unitTypeName = R(t.unitTypeName);
        if (w.tileAllegianceChangeSaveData != null) foreach (var t in w.tileAllegianceChangeSaveData) if (t != null) t.storyFragmentNameInDatabase = R(t.storyFragmentNameInDatabase);
        return n;
    }
}

[HarmonyPatch(typeof(PersistenceManager), nameof(PersistenceManager.CreateNewCampaign))]
static class SaveImportNewCampaign
{
    static void Prefix() => SaveImportBridge.OnNewCampaign();
}

[HarmonyPatch(typeof(PersistenceManager), nameof(PersistenceManager.LoadSaveFile))]
static class SaveImportOnLoad
{
    [HarmonyPriority(Priority.Last)]
    static void Postfix(PersistenceManager __instance, SaveFile saveFile)
    {
        try { SaveImportBridge.OnLoaded(__instance, saveFile); } catch (Exception e) { Plugin.Log.Warning("Older saves: " + e.Message); }
    }
}

[HarmonyPatch(typeof(LuaEngine), nameof(LuaEngine.ApplyVariableDump))]
static class SaveImportAfterDump
{
    static void Postfix() { try { SaveImportBridge.OnVariablesSet("a save's dump"); } catch (Exception e) { Plugin.Log.Warning("Older saves: " + e.Message); } }
}

[HarmonyPatch(typeof(LuaEngine), nameof(LuaEngine.SetVariables))]
static class SaveImportAfterSet
{
    static void Postfix() { try { SaveImportBridge.OnVariablesSet("their defaults"); } catch (Exception e) { Plugin.Log.Warning("Older saves: " + e.Message); } }
}

[HarmonyPatch(typeof(GameFlowManager), nameof(GameFlowManager.EvaluateCurrentStep))]
static class SaveImportBeforeStep
{
    [HarmonyPriority(Priority.First)]
    static void Prefix()
    {
        using var _ = Perf.Time("SaveImport");
        try { SaveImportBridge.BeforeStep(); } catch (Exception e) { Plugin.Log.Warning("Older saves: " + e.Message); }
    }
}
