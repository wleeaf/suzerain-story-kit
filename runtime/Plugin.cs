using HarmonyLib;
using Il2Cpp;

namespace ModKit.Runtime;

/// <summary>
/// Loads data mods from &lt;game&gt;/StoryMods into the game's own database. A mod is a folder with mod.json and
/// data/&lt;File&gt;.json files shaped like the game's (<c>{"items": [...]}</c>). Just before the game parses its
/// database, each mod file is merged into the game file of the same name; the game then loads it as its own.
/// KitLoader drives it through a small entry class (Host/LoaderHost.cs).
/// </summary>
public static class Plugin
{
    public const string Version = "0.8.0";
    internal static IKitLog Log;
    /// <summary>The loader the kit runs on (KitLoader).</summary>
    internal static IKitHost Host;
    internal static string ModsDir;
    internal static List<StoryMod> Mods = new();
    internal static List<MergeRecord> LastMerge = new();
    /// <summary>Problems with mod folders and with the runtime itself, for the load report.</summary>
    internal static List<ModProblem> Problems = new();

    public static void Initialize(IKitHost host)
    {
        Host = host;
        Log = host.Log;
        Log.Msg($"ModKit Runtime {Version} on {host.Name}");
        ModsDir = Path.Combine(Host.GameRoot, "StoryMods");
        try
        {
            Directory.CreateDirectory(ModsDir);
            Mods = ModSwitch.Stories(StoryMod.Discover(ModsDir, Problems, s => Log.Msg(s), Version, withOff: true));
            foreach (var p in Problems) Log.Warning($"{p.Mod}: {p.Message}");
            Log.Msg($"{Mods.Count} story mod(s) in {ModsDir}: {string.Join(", ", Mods.Select(m => $"{m.Id} {m.Version}"))}");
        }
        catch (Exception e) { Log.Error("Looking for story mods failed; the game loads without them. " + e); }
        // A playtest may ask for the game without the kit's hooks ("bare") or without mods ("noMods"), to time against.
        try { Playtest.Arm(ModsDir); } catch (Exception e) { Log.Error("Playtest: " + e.Message); }
        if (Playtest.NoMods) { Mods = new(); Log.Msg($"Playtest: no story mods loaded{(Playtest.Bare ? ", and none of the kit's hooks but the playtest's" : "")}."); }
        // Story mods' C#: compiled in the background while the game loads, started when the database is ready.
        if (!Playtest.Bare) { try { CodeMods.Begin(Mods); } catch (Exception e) { Log.Error("Story code: " + e); } }
        // MelonLoader mods and BepInEx plugins in StoryMods: found and loaded, then started once the kit's own hooks are
        // on, still in this first frame, which is when their own loaders start them.
        if (!Playtest.Bare && !Playtest.NoMods) { try { ForeignMods.Begin(ModSwitch.IsOn); ModSwitch.Others(); } catch (Exception e) { Log.Error("Other loaders' mods: " + e); } }
        if (!Playtest.Bare) PatchKit();
        if (Playtest.Armed) PtPatches();
        if (!Playtest.Bare && !Playtest.NoMods) { try { ForeignMods.Start(); } catch (Exception e) { Log.Error("Other loaders' mods: " + e); } }
    }

    static void PatchKit()
    {
        Patch(typeof(MergeBeforeParse), typeof(ReportAfterLoad));
        Patch(typeof(ForcedStart), typeof(ForcedFinish));
        Patch(typeof(WarStageAtStart), typeof(WarPhaseSetup), typeof(WarObjectivesFresh), typeof(WarObjectivesSaved), typeof(WarIndexFresh), typeof(WarIndexSaved), typeof(WarSettingsRestore),
            typeof(WarLandings), typeof(WarTileChanged), typeof(WarPhaseEnding), typeof(WarPhaseFinishing), typeof(WarPhaseSettle), typeof(WarTurnDotsOnSetup));
        Patch(typeof(UnitsOnDeployment), typeof(UnitsOnProduction), typeof(UnitsOnTrainingDone), typeof(UnitsOnNewGame), typeof(UnitsOnLoad), typeof(UnitsOnRefund));
        Patch(typeof(NewsPictureOnArticle), typeof(NewsOrderOnSetup), typeof(PlacesBeforeTokenSetup), typeof(MapPaintOnLayers), typeof(MapPaintOnFragment), typeof(WarMapBeforeTiles), typeof(WarMapCameraCentre), typeof(WarMapCameraDeploy));
        Patch(typeof(SaveKeepsQuotes), typeof(TextVersionsOnFormat), typeof(TurnStartFacts), typeof(TurnStartFactsAfterInstruction));
        Patch(typeof(LuaChunkCache), typeof(MemoryAfterDatabase), typeof(CreditsOnShow), typeof(CreditsOnRoll), typeof(MenuMarkerOnShow), typeof(MenuMarkerOnPage), typeof(MenuMarkerOnHide), typeof(ModOptionsOnMainMenu), typeof(ModOptionsOnPause));
        Patch(typeof(PrologueHeadingOnSetup), typeof(PrologueHeadingOnShow), typeof(PrologueHeadingOnText));
        Patch(typeof(SaveImportNewCampaign), typeof(SaveImportOnLoad), typeof(SaveImportAfterDump), typeof(SaveImportAfterSet), typeof(SaveImportBeforeStep));
        Patch(typeof(SceneOrderOnEvaluate), typeof(SceneOrderOnAnnounce), typeof(SceneOrderEndTurnButton), typeof(SceneOrderEndTurn));
        Patch(typeof(ChapterOnStepEnd), typeof(ChapterOnEvaluate), typeof(NewGameStartOnCampaign), typeof(NewGameStartOnLoad), typeof(NewGameStartAtPrologueEnd), typeof(NewGameStartBeforeTurn));
        Patch(typeof(HudSlotAdded), typeof(HudSlotRemoved), typeof(HudSlotsOnSetup), typeof(HudSlotsAfterDump), typeof(HudSlotsAfterDefaults));
        Patch(typeof(KeepsakeCardOnInspect));
        Patch(typeof(Scene3DOnRoll), typeof(Scene3DOnLeave));
        Patch(typeof(ModAudioOnLoadClip), typeof(ModAudioOnLoadAudioClip));
        Patch(typeof(ModsPageOnLeave));
        if (CodeMods.WithCode.Any() || ForeignMods.Any) PatchCodeHooks();
    }

    static bool _codeHooks;

    /// <summary>The hooks behind the Story Kit API's events: put in once, when a mod with code is on (at the start of the
    /// game, or when the player switches one on).</summary>
    internal static void PatchCodeHooks()
    {
        if (_codeHooks || !(CodeMods.WithCode.Any() || ForeignMods.Any)) return;
        _codeHooks = true;
        Patch(typeof(CodeOnNewCampaign), typeof(CodeOnLoad), typeof(CodeOnLoadCheckpoint), typeof(CodeOnMainMenu), typeof(CodeOnEvaluate), typeof(CodeOnAdvanceTurn), typeof(CodeOnFragment), typeof(CodeOnFragmentWar),
            typeof(CodeOnDecisionShown), typeof(CodeOnDecisionFinished), typeof(CodeOnBillFinished), typeof(CodeLine1), typeof(CodeLineContinue), typeof(CodeLine2), typeof(CodeLine3));
    }

    static void PtPatches()
    {
        Patch(typeof(PtLine1), typeof(PtLine2), typeof(PtLine3), typeof(PtChoice1), typeof(PtChoice2), typeof(PtChoice3), typeof(PtWarEndButton), typeof(PtFinish), typeof(PtFinishWar),
            typeof(PtMusic), typeof(PtSound), typeof(PtStopMusic), typeof(PtLookAt), typeof(PtCardShot));
    }

    /// <summary>The translation hooks: put in after the merge, and only when a mod needs them (LocalisationHooks.Install).</summary>
    internal static void PatchLocalisation() => Patch(typeof(LocalizeText), typeof(LocalizeKey), typeof(LocalizeDynamic));
    internal static void PatchInterface() => Patch(typeof(InterfaceOnParse), typeof(InterfaceOnSetText));

    internal static void PatchSurfaces() => Patch(typeof(SurfaceImages.OnRun), typeof(SurfaceImages.OnApply), typeof(SurfaceImages.OnRelease));

    /// <summary>The Suzerain Modding Kit stand-in's hooks: put in at the merge, and only when a mod uses SMK (SmkBridge).</summary>
    internal static void PatchSmk() => Patch(typeof(SmkOnEvaluate), typeof(SmkOnStepEnd), typeof(SmkOnTurnEnd), typeof(SmkOnDecisionSetup), typeof(SmkOnOptionClick),
        typeof(SmkOnBillSigned), typeof(SmkOnBillVetoed), typeof(SmkOnJournalTurn), typeof(SmkOnSaveString), typeof(SmkOnDump), typeof(SmkOnDefaults),
        typeof(SmkOnLoadSave), typeof(SmkOnNewCampaign), typeof(SmkOnMainMenu));

    static void Patch(params Type[] patches)
    {
        // KitLoader patches nothing by itself: each group is applied here, one class at a time, so a game update that
        // breaks one hook (the playtest's, say) doesn't take the database merge down with it.
        foreach (var t in patches)
        {
            try { Host.Harmony.CreateClassProcessor(t).Patch(); }
            catch (Exception e)
            {
                Log.Error($"Cannot hook the game ({t.Name}): {e.Message}");
                Problems.Add(new("ModKit Runtime", "", $"cannot hook the game ({t.Name}); this game version may need a newer runtime: {e.Message}"));
            }
        }
    }

    public static void LateInitialize()
    {
        if (Playtest.Bare) return;
        try { ForeignMods.LateInitialize(); } catch (Exception e) { Log.Error("Other loaders' mods: " + e.Message); }
        // The asset hook (mod images, mod unit types loaded by name). Without it the rest of the kit still works.
        try { AssetHook.Install(); UnitBridge.Install(); ImageBridge.Install(); }
        catch (Exception e)
        {
            Log.Error("Cannot hook the game's asset loader; mod images and saved wars with mod unit types won't load. " + e.Message);
            Problems.Add(new("ModKit Runtime", "", $"cannot hook the game's asset loader (mod images, mod unit types in saved wars): {e.Message}"));
        }
    }

    public static void Update()
    {
        Perf.Frame();
        if (Playtest.Bare) { if (Playtest.Armed) Playtest.Update(); return; }
        AudioBridge.Update();
        ForcedDecisions.Update();
        StoryKit.MainThread.Pump();
        CodeMods.Update();
        ForeignMods.Update();
        MapPaintBridge.Update();
        WarMapPrep.Update();
        WarIndexStart.Update();
        HudSlots.Update();
        SmkBridge.Update();
        Scene3DBridge.Update();
        if (Playtest.Armed) { PtCardShot.Update(); PlaytestScene3D.Update(); Playtest.Update(); }
    }

    /// <summary>The game is closing (KitLoader's OnQuit).</summary>
    public static void Quit()
    {
        try { CodeMods.Quit(); } catch (Exception e) { Log.Error("Story code: " + e.Message); }
        try { ForeignMods.Quit(); } catch (Exception e) { Log.Error("Other loaders' mods: " + e.Message); }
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
    /// <summary>Problems the last merge found: gone when the mods are merged again (ModSwitch).</summary>
    static List<ModProblem> _found = new();

    static void Prefix()
    {
        Plugin.Problems.RemoveAll(_found.Contains);
        int before = Plugin.Problems.Count;
        if (!Playtest.NoMods) Plugin.Mods = ModSwitch.StoriesOn;   // without what an earlier merge added (the SMK mods')
        try { Merge(); }
        finally { _found = Plugin.Problems.Skip(before).ToList(); }
    }

    static void Merge()
    {
        try
        {
            var db = VeinsDatabaseManager.jsonByName;
            if (db == null) { Plugin.Log.Error("The game's database is not loaded yet; story mods not merged."); return; }
            // MelonLoader mods and BepInEx plugins have started (Plugin.Initialize), so what they registered in
            // OnInitializeMelon / Load can be merged as data here; this only starts them if that didn't happen.
            try { ForeignMods.EnsureStarted(); } catch (Exception e) { Plugin.Log.Error("Other loaders' mods: " + e); }
            try { GameIndex.Collect(db, Plugin.Log); }
            catch (Exception e) { Plugin.Log.Error("Game index failed: " + e); }
            // The game's own translations can only go stale for a player who starts the game in another language.
            try { Localisation.NoteGameChanges = LocalPlayerSettings.GetInt("CurrentLanguage", 0) != 0; } catch { Localisation.NoteGameChanges = true; }
            var sw = System.Diagnostics.Stopwatch.StartNew();
            // Original Suzerain Modding Kit mods: what they registered, as story mods merged after the others.
            try { SmkBridge.BeforeMerge(new GameDatabaseTexts(db)); } catch (Exception e) { Plugin.Log.Error("Suzerain Modding Kit mods: " + e); }
            Plugin.LastMerge = DatabaseMerger.Apply(new GameDatabaseTexts(db), Plugin.Mods, s => Plugin.Log.Msg(s), s => Plugin.Log.Warning(s));
            try { WarBridge.DeclareSaved(new GameDatabaseTexts(db)); } catch (Exception e) { Plugin.Log.Error("War: what saves keep of a mod's war: " + e.Message); }
            try { CodeMods.DeclareSaveSlots(new GameDatabaseTexts(db)); } catch (Exception e) { Plugin.Log.Error("Story code: saved data: " + e.Message); }
            Plugin.Log.Msg($"Merged {Plugin.LastMerge.Count(r => r.Error == null)} of {Plugin.LastMerge.Count} mod file(s) into the database in {sw.ElapsedMilliseconds} ms.");
            // Translations: hooked only when a mod ships one or changed a game text (or for research, see LocalisationHooks).
            try { LocalisationHooks.Install(Plugin.ModsDir); } catch (Exception e) { Plugin.Log.Warning("Translations: " + e.Message); }
            try { SurfaceImages.Install(); } catch (Exception e) { Plugin.Log.Warning("Images: " + e.Message); }   // after the language is chosen
            // The merge's copies are garbage now, and so are the game's texts of the files it replaced.
            if (Plugin.Mods.Count > 0) Memory.Trim("the merge", game: true);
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
        try { CodeMods.Start(); } catch (Exception e) { Plugin.Log.Error("Story code: " + e); }
        try { LoadReport.Write(Plugin.Mods, Plugin.LastMerge, Plugin.Problems.Where(p => !ModSwitch.IsOff(p.Mod)).ToList(), Plugin.ModsDir, Plugin.Log); }
        catch (Exception e)
        {
            Plugin.Log.Error("Load report failed: " + e);
            LoadReport.Last = new MenuMarkerText.Summary { State = MenuMarkerText.ReportState.Failed, Mods = Plugin.Mods.Select(m => new MenuMarkerText.Mod(m.Name ?? m.Id, m.Version, true, m.Id)).ToList() };
        }
        MenuMarker.Refresh();
        ModSwitch.Done();
        try { WarMapPrep.Start(); } catch (Exception e) { Plugin.Log.Warning("War map: the tile masks can't be made in the background: " + e.Message); }
        try { WarIndexStart.Start(); } catch (Exception e) { Plugin.Log.Warning("War index at start: " + e.Message); }
    }
}
