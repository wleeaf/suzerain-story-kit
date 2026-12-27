using System.Globalization;
using System.Reflection;
using System.Text.Json;
using System.Text.Json.Nodes;
using HarmonyLib;
using Il2Cpp;
using SuzerainModdingKit;
using SuzerainModdingKit.Journal;
using SuzerainModdingKit.Report;
using SuzerainModdingKit.StoryFragments;
using SuzerainModdingKit.StoryFragments.Bill;
using SuzerainModdingKit.StoryFragments.Conversation;
using SuzerainModdingKit.StoryFragments.Decision;

namespace ModKit.Runtime;

/// <summary>
/// The game behind the Suzerain Modding Kit stand-in (compat/smk): original SMK 2.4 mods, made for Suzerain 3.1 with
/// MelonLoader, run unchanged on 4.0. What they register while they initialise is compiled into story mods at the merge
/// (SmkCompile); during play their calls into SMK land here (ISmkHost), and SMK's events are raised from the game's.
///
/// Order: the mods' OnInitializeMelon (the foreign loader, before the database loads) → the merge: registration closes,
/// fragments in static fields are made, everything is compiled to StoryMods/.smk/&lt;mod&gt;/ and merged after the story
/// mods → the database loads → play: events, decisions, variables (kept in the save through StoryKit_Saved.SMK).
/// </summary>
sealed class SmkBridge : ISmkHost
{
    internal static readonly SmkBridge Instance = new();

    /// <summary>The variable that keeps the SMK mods' registered variables in the game's save (base64 JSON).</summary>
    internal const string Slot = GameBridge.SavedSet + ".SMK";

    /// <summary>The SMK mods found at the merge (assemblies that reference SuzerainModdingKit).</summary>
    internal static List<Assembly> Mods = new();
    internal static List<SmkCompiled> Compiled = new();
    static bool _patched;

    // ---- At the merge ----

    /// <summary>Assemblies of loaded mods that use SMK (not the kit's own).</summary>
    static List<Assembly> FindMods()
    {
        var self = typeof(SmkBridge).Assembly;
        var facade = typeof(SmkHost).Assembly;
        var list = new List<Assembly>();
        foreach (var a in AppDomain.CurrentDomain.GetAssemblies())
        {
            if (a == self || a == facade || a.IsDynamic) continue;
            try { if (IsSmk(a) && !ForeignMods.IsPaused(a)) list.Add(a); }
            catch { }
        }
        return list;
    }

    /// <summary>The assembly is a mod made for the Suzerain Modding Kit: what it registers is merged as data.</summary>
    internal static bool IsSmk(Assembly a) => a.GetReferencedAssemblies().Any(r => r.Name == "SuzerainModdingKit");

    /// <summary>A mod's id (its assembly's name, for files) and name (MelonInfo's, for people).</summary>
    internal static (string id, string name) MelonOf(Assembly a)
    {
        var id = a.GetName().Name ?? "unknown";
        try
        {
            foreach (var attr in a.GetCustomAttributes())
                if (attr.GetType().Name == "MelonInfoAttribute" && attr.GetType().GetProperty("Name")?.GetValue(attr) is string n && n.Length > 0)
                    return (id, n);
        }
        catch { }
        return (id, id);
    }

    /// <summary>From the merge prefix, before the story mods are merged: compiles what the SMK mods registered and adds it
    /// to the mods the merge applies (after the story mods). Does nothing when no mod uses SMK.</summary>
    internal static void BeforeMerge(IDatabaseTexts db)
    {
        Mods = FindMods();
        CodeMods.ExtraSlots.RemoveAll(s => s.name == Slot);
        if (Mods.Count == 0) { Compiled = new(); return; }
        SmkHost.Current = Instance;
        SmkHost.IsOff = ForeignMods.IsPaused;
        Plugin.Log.Msg($"Suzerain Modding Kit mods: {string.Join(", ", Mods.Select(a => MelonOf(a).name))}; SMK 2.4's API is the Story Kit's own stand-in.");
        Plugin.Log.Msg("SMK: the debug overlay (Ctrl+D) is not available on Suzerain 4.0.");
        ConversationRegistry.CloseRegistration();
        SmkCompile.Harvest(Mods, s => Plugin.Log.Msg(s));
        Compiled = SmkCompile.Compile(db, MelonOf, s => Plugin.Log.Msg(s), a => !ForeignMods.IsPaused(a));
        Learned.AddTo(Compiled);
        foreach (var c in Compiled)
        {
            foreach (var n in c.Notes.Distinct()) Plugin.Log.Msg($"SMK {c.MelonName}: {n}");
            foreach (var r in c.Refused)
            {
                Plugin.Log.Warning($"SMK {c.MelonName}: not done: {r}");
                Plugin.Problems.Add(new ModProblem("smk:" + c.MelonId, "", "not done: " + r) { ModName = c.MelonName + " (SMK)" });
            }
        }
        var mods = SmkCompile.Write(Compiled, Plugin.ModsDir);
        Plugin.Mods.AddRange(mods);
        CodeMods.ExtraSlots.Add((Slot, "The registered variables of Suzerain Modding Kit mods."));
        WarnPorts();
        Patch();
    }

    /// <summary>The Story Kit ports of mods whose originals now run as they are: both at once would do everything twice.</summary>
    static readonly Dictionary<string, string> Ports = new(StringComparer.OrdinalIgnoreCase)
    {
        ["SuzerainEarlyMfiLoan"] = "early-loan",
        ["SuzerainBetterCallBeatrice.QueenCall"] = "better-call-beatrice",
        ["SuzerainBetterCallBeatrice.Reparations"] = "better-call-beatrice",
        ["SuzerainInvestigateEveryone"] = "investigate-everyone",
        ["SuzerainReasonAboutReforms"] = "reason-about-reforms",
        ["MoreDecreeSlots"] = "more-decree-slots",
    };

    static void WarnPorts()
    {
        foreach (var a in Mods)
        {
            var (id, name) = MelonOf(a);
            if (!Ports.TryGetValue(id, out var port)) continue;
            var ported = Plugin.Mods.FirstOrDefault(m => string.Equals(m.Id, port, StringComparison.OrdinalIgnoreCase));
            if (ported == null) continue;
            var msg = $"{name} (the original, an SMK mod) and {ported.Name ?? ported.Id} (its Story Kit port) are both installed: they are the same mod and would do everything twice. Keep one.";
            Plugin.Log.Warning(msg);
            Plugin.Problems.Add(new ModProblem(ported.Id, "", msg) { ModName = ported.Name });
        }
    }

    /// <summary>A mod is about to start after the merge (the player switched it on): it may register; the merge that follows closes it.</summary>
    internal static void Register() => ConversationRegistry.OpenRegistration();

    static void Patch()
    {
        if (_patched) return;
        _patched = true;
        Plugin.PatchSmk();
    }

    // ---- Each frame ----

    static bool _evaluateNext;
    internal static bool Evaluating;

    internal static void Update()
    {
        if (!_evaluateNext) return;
        _evaluateNext = false;
        if (!Instance.IsGameActive) return;
        // A fragment added outside an evaluation: evaluate the step now, so its indicator shows (SMK made it by hand).
        try { UnityEngine.Object.FindObjectOfType<GameFlowManager>()?.EvaluateCurrentStep(); }
        catch (Exception e) { Plugin.Log.Warning("SMK: the step couldn't be evaluated again: " + e.Message); }
    }

    // ---- ISmkHost ----

    public void Log(SmkLogLevel level, string message)
    {
        var m = "SMK: " + message;
        switch (level)
        {
            case SmkLogLevel.Error: Plugin.Log.Error(m); break;
            case SmkLogLevel.Warning: Plugin.Log.Warning(m); break;
            default: Plugin.Log.Msg(m); break;
        }
    }

    /// <summary>A campaign was started or loaded and the main menu not shown since.</summary>
    internal static bool Playing;

    public bool IsGameActive { get { try { return Playing && GameFlow.currentStep != null; } catch { return false; } } }
    public int? CurrentTurnNum => IsGameActive ? GameFlow.CurrentTurnNo : null;
    public int? CurrentStepNum => IsGameActive ? GameFlow.CurrentStepNo : null;
    public string CurrentStoryPackName { get { var p = GameBridge.Instance.Pack; return string.IsNullOrEmpty(p) ? null : p; } }

    public string CurrentStepName
    {
        get
        {
            if (!IsGameActive) return null;
            try { return GameFlow.GetStepNameInDatabase(GameFlow.CurrentTurnNo, GameFlow.CurrentStepNo); } catch { return null; }
        }
    }

    public bool StoryFragmentExistsInCurrentStep(string name)
    {
        try { return GameFlow.currentStep?.Fragments?.Contains(name) == true; } catch { return false; }
    }

    public bool ReportExistsInCurrentTurn(string name)
    {
        try
        {
            var reports = GameFlow.CurrentTurnReports;
            if (reports == null) return false;
            foreach (var r in reports) if (r?.NameInDatabase == name) return true;
        }
        catch { }
        return false;
    }

    static string KindOf(object f) => f switch
    {
        CustomDecisionFragment => "DecisionData",
        CustomBillFragment => "BillData",
        CustomConversationFragment => "ConversationData",
        CustomReportData => "ReportData",
        _ => null,
    };

    /// <summary>A fragment that is not in the game's data (made after the merge): learned for the next start.</summary>
    bool Missing(object f, string name)
    {
        var kind = KindOf(f);
        if (kind == null) { Log(SmkLogLevel.Error, $"'{name}' is a kind of story fragment the stand-in doesn't know."); return true; }
        if (VeinsRuntimeManager.Entities?.Get(kind, name) != null) return false;
        SmkHost.Owners.TryGetValue(f, out var owner);
        Learned.Note(owner != null ? MelonOf(owner) : ("unknown", "an unknown mod"), f);
        Log(SmkLogLevel.Error, $"Couldn't add '{name}': the mod made it after the game loaded its stories. It is added from the next start of the game.");
        return true;
    }

    public bool AddStoryFragment(CustomStoryFragmentData data, AddStoryFragmentOptions options)
    {
        if (data is CustomConversationFragment conv && SmkCompile.MissingConversations.Contains(conv.Name))
        {
            Log(SmkLogLevel.Error, $"Conversation '{conv.ConversationName}' does not exist.");
            return false;
        }
        if (Missing(data, data.Name)) return false;
        if (data is CustomBillFragment bill)
        {
            var b = VeinsRuntimeManager.Entities.Get<BillData>("BillData", bill.Name);
            if (b?.BillProperties != null) b.BillProperties.IsVetoDisabledCondition = bill.VetoDisabledCondition((options as AddBillOptions)?.ShouldDisableVeto);
        }
        if (!GameBridge.Instance.Enable(data.Name)) { Log(SmkLogLevel.Error, $"The game couldn't add '{data.Name}'."); return false; }
        if (!Evaluating) _evaluateNext = true;
        return true;
    }

    public bool AddReport(CustomReportData data)
    {
        if (Missing(data, data.Name)) return false;
        var r = VeinsRuntimeManager.Entities.Get<ReportData>("ReportData", data.Name);
        if (r?.ReportProperties != null) r.ReportProperties.TurnNo = GameFlow.CurrentTurnNo;
        if (!GameBridge.Instance.Enable(data.Name)) { Log(SmkLogLevel.Error, $"The game couldn't add the report '{data.Name}'."); return false; }
        if (!Evaluating) _evaluateNext = true;
        return true;
    }

    public bool AddConversation(string name)
    {
        // A conversation registered with ConversationRegistry.RegisterConversation (compiled at the merge): its record.
        var record = SmkCompile.ConversationRecordName(name);
        if (!SmkHost.RegisteredConversations.Any(x => x.name == name) || VeinsRuntimeManager.Entities?.Get("ConversationData", record) == null)
        {
            Log(SmkLogLevel.Error, $"Conversation '{name}' was not registered before the game loaded its stories.");
            return false;
        }
        if (!GameBridge.Instance.Enable(record)) return false;
        if (!Evaluating) _evaluateNext = true;
        return true;
    }

    public object GetVariable(string name)
    {
        try { return GameBridge.Instance.GetVar(name); } catch { return null; }
    }

    public bool SetVariable(string name, object value)
    {
        try { GameBridge.Instance.SetVar(name, value); return true; }
        catch (Exception e) { Log(SmkLogLevel.Error, $"Couldn't set '{name}': {e.Message}"); return false; }
    }

    // ---- Decisions ----

    /// <summary>The decision being set up (DecisionPanel.Setup), while OnDecisionShow runs.</summary>
    internal static DecisionData Pending;

    static DecisionPanel Panel { get { try { return Panels._instance?.decisionPanel; } catch { return null; } } }

    public string CurrentDecisionName => Pending?.NameInDatabase ?? Panel?.currentDecisionData?.NameInDatabase;

    public IList<DecisionOptionInfo> GetDecisionOptions()
    {
        var list = new List<DecisionOptionInfo>();
        var name = CurrentDecisionName;
        if (Pending != null)
        {
            var options = Pending.DecisionProperties?.Options;
            if (options != null)
                foreach (var o in options)
                {
                    bool shown = true;
                    try { shown = string.IsNullOrWhiteSpace(o.Condition) || VeinsLuaHelper.IsTrue(o.Condition); } catch { }
                    if (shown) list.Add(new DecisionOptionInfo(o.Text, name));
                }
            return list;
        }
        var buttons = Panel?.instantiatedDecisionOptionButtons;
        if (buttons != null)
            foreach (var b in buttons)
                if (b?.currentDecisionOption != null) list.Add(new DecisionOptionInfo(b.currentDecisionOption.Text, name));
        return list;
    }

    public void AddDecisionOption(string text)
    {
        var option = new DecisionProperties.DecisionOption { Text = text, Condition = "", Instruction = "" };
        if (Pending != null)
        {
            // Into the decision's own options: the game builds the button with the others.
            var props = Pending.DecisionProperties;
            if (props == null) return;
            props.Options ??= new Il2CppSystem.Collections.Generic.List<DecisionProperties.DecisionOption>();
            foreach (var o in props.Options) if (o?.Text == text) return;
            props.Options.Add(option);
            return;
        }
        var panel = Panel;
        if (panel?.currentDecisionData == null) { Log(SmkLogLevel.Warning, $"No decision is shown; option '{text}' not added."); return; }
        var buttons = panel.instantiatedDecisionOptionButtons;
        if (buttons != null) foreach (var b in buttons) if (b?.currentDecisionOption?.Text == text) return;
        panel.CreateDecisionOptionButton(option, buttons?.Count ?? 0);
    }

    // ---- Journal ----

    public void AddJournalEntry(CustomJournalEntryData entry)
    {
        var page = Panels._instance?.journalPanel?.journalDecisionsPage;
        var turns = page?.instantiatedJournalTurns;
        if (turns == null || turns.Count == 0) { Log(SmkLogLevel.Warning, $"The journal is not ready; entry '{entry.Name}' not added."); return; }
        // SMK counts back from the newest turn (Count - TurnNum); 4.0 shows only the turns that have entries, so the turn
        // is found by its number.
        TemplateJournalTurn turn = null;
        foreach (var t in turns) if (t != null && t.turnNo == entry.TurnNum) { turn = t; break; }
        if (turn == null) { Log(SmkLogLevel.Warning, $"The journal has no turn {entry.TurnNum} yet (4.0 shows a turn once it has entries); entry '{entry.Name}' not added."); return; }
        var pack = CurrentStoryPackName;
        var data = new JournalEntryData
        {
            NameInDatabase = entry.Name,
            StoryPacks = new Il2CppSystem.Collections.Generic.List<string>(),
            JournalEntryProperties = new JournalEntryProperties { Description = "[MOD] " + entry.Description, TurnNo = entry.TurnNum, IsEnabledVariable = "", Index = -1 },
        };
        if (pack != null) data.StoryPacks.Add(pack);
        turn.CreateJournalEntry(data);
    }

    // ---- Characters ----

    readonly Dictionary<string, int> _characters = new(StringComparer.Ordinal);

    public int? CharacterIndex(string name)
    {
        if (string.IsNullOrEmpty(name)) return null;
        if (_characters.TryGetValue(name, out var i)) return i;
        try { if (VeinsRuntimeManager.Entities?.Get("CharacterData", name) == null) return null; } catch { return null; }
        _characters[name] = i = _characters.Count;
        return i;
    }

    // ---- Registered variables in the save ----

    static IEnumerable<string> Registered => Variables.RegisteredVariables.ToList();

    /// <summary>Before the game writes its variables into a save: the registered ones that are set, into the slot.</summary>
    internal static void WriteSlot()
    {
        if (!GameBridge.Declared(Slot)) return;
        var o = new JsonObject();
        foreach (var name in Registered)
        {
            switch (Instance.GetVariable(name))
            {
                case bool b: o[name] = b; break;
                case double d: o[name] = d; break;
                case string s: o[name] = s; break;
            }
        }
        var text = o.Count == 0 ? "" : Convert.ToBase64String(System.Text.Encoding.UTF8.GetBytes(o.ToJsonString()));
        try { GameBridge.Instance.SetVar(Slot, text); } catch (Exception e) { Plugin.Log.Warning("SMK: registered variables not saved: " + e.Message); }
    }

    static void Clear()
    {
        var lua = VeinsRuntimeManager.Lua;
        if (lua == null) return;
        foreach (var name in Registered)
            try { lua.ExecuteRaw($"Variable[{SaveText.Literal(name)}] = nil"); } catch { }
    }

    internal static bool SlotWasEmpty;

    /// <summary>After a save's variables are put back: the registered ones are what the save's slot says (unset if not there).</summary>
    internal static void ReadSlot()
    {
        Clear();
        SlotWasEmpty = true;
        var text = GameBridge.Instance.HasVar(Slot) ? GameBridge.Instance.GetVar(Slot) as string ?? "" : "";
        if (text.Length == 0) { Reapply("after the game set its variables from the save"); return; }
        SlotWasEmpty = false;
        try { Restore(JsonNode.Parse(System.Text.Encoding.UTF8.GetString(Convert.FromBase64String(text))) as JsonObject, "the save"); }
        catch (Exception e) { Plugin.Log.Warning("SMK: the registered variables in this save are damaged: " + e.Message); }
    }

    static void Restore(JsonObject o, string from)
    {
        if (o == null) return;
        int n = 0;
        foreach (var (name, v) in o)
        {
            object value = null;
            if (v is JsonValue jv)
            {
                if (jv.TryGetValue<bool>(out var b)) value = b;
                else if (jv.TryGetValue<double>(out var d)) value = d;
                else if (jv.TryGetValue<string>(out var t)) value = t;
                else if (jv.TryGetValue<JsonElement>(out var el))
                    value = el.ValueKind switch { JsonValueKind.True => true, JsonValueKind.False => false, JsonValueKind.Number => el.GetDouble(), JsonValueKind.String => el.GetString(), _ => null };
            }
            if (value == null) continue;
            if (Instance.SetVariable(name, value)) n++;
        }
        if (n > 0 && from != null) Plugin.Log.Msg($"SMK: {n} registered variable(s) from {from}.");
    }

    /// <summary>The game set its variables to their defaults: no registered variable is set (but a 3.1 save being
    /// loaded gets its file's values back on top).</summary>
    internal static void Defaults() { Clear(); SlotWasEmpty = true; Reapply("after the game set its variables to their defaults"); }

    /// <summary>A new campaign: nothing carried over from a 3.1 save.</summary>
    internal static void NewGame() { _sidecar = null; Defaults(); }

    static string _loadingFile, _loadingPath;
    static bool _loadingActive, _loadingHasSlot;

    internal static void Loading(SaveFile file)
    {
        try
        {
            _loadingPath = file?.path ?? "";
            _loadingFile = Path.GetFileName(_loadingPath);
            _loadingActive = file?.saveData?.saveFileType == PersistenceManager.SaveFileType.Active;
            _loadingHasSlot = (file?.saveData?.variables ?? "").Contains(Slot, StringComparison.Ordinal);
        }
        catch { _loadingFile = null; _loadingHasSlot = false; }
    }

    /// <summary>The registered variables of the 3.1 save being loaded, from SMK's file, while the game may still set
    /// its variables again (it loads a save's variables after LoadSaveFile has returned): put back on top each time,
    /// and before the first steps, until the game has set them and a step has been evaluated since.</summary>
    static JsonObject _sidecar;
    static bool _sidecarReloaded;
    static int _sidecarSteps;

    static void Reapply(string when)
    {
        if (_sidecar == null) return;
        _sidecarReloaded = true;
        Restore(_sidecar, null);
    }

    /// <summary>Before each step evaluates (before the mods' OnEvaluateStep).</summary>
    internal static void BeforeStep()
    {
        if (_sidecar == null) return;
        Restore(_sidecar, null);
        if (_sidecarReloaded || ++_sidecarSteps >= 2) _sidecar = null;
    }

    /// <summary>After a save made without the slot loaded: a save from 3.1 with SMK keeps its registered variables in
    /// moddingkit/&lt;file&gt;.json (moddingkit/active.json for the active save); taken over. The active save's is written
    /// with every save of the active game, so one from long before or after the save is another game's, and is left.</summary>
    internal static void Loaded()
    {
        _sidecar = null; _sidecarReloaded = false; _sidecarSteps = 0;
        if (_loadingHasSlot || string.IsNullOrEmpty(_loadingFile)) return;
        try
        {
            var dir = Path.Combine(UnityEngine.Application.persistentDataPath, "moddingkit");
            var path = Path.Combine(dir, _loadingActive ? "active.json" : _loadingFile);
            if (!File.Exists(path)) return;
            if (_loadingActive)
            {
                var save = Path.IsPathRooted(_loadingPath) ? _loadingPath : Path.Combine(UnityEngine.Application.persistentDataPath, _loadingPath);
                if (!SaveImportKit.WrittenTogether(path, save)) { Plugin.Log.Msg("SMK: moddingkit/active.json wasn't written with this save (another game's); not used."); return; }
            }
            var vars = JsonNode.Parse(File.ReadAllText(path))?["Variables"] as JsonObject;
            if (vars == null) return;
            Restore(vars, "the Suzerain Modding Kit's file of this 3.1 save (" + Path.GetFileName(path) + ")");
            _sidecar = vars;
        }
        catch (Exception e) { Plugin.Log.Warning("SMK: the 3.1 save's mod variables couldn't be read: " + e.Message); }
    }

    // ---- Fragments made after the merge ----

    /// <summary>StoryMods/.smk/learned.json: fragments the mods made during play, merged from the next start.</summary>
    static class Learned
    {
        static string PathOf => System.IO.Path.Combine(Plugin.ModsDir, SmkCompile.Folder, "learned.json");

        internal static void Note((string id, string name) melon, object f)
        {
            try
            {
                var (file, record) = SmkCompile.Record(f, melon.name);
                if (file == null) return;
                var root = File.Exists(PathOf) ? JsonNode.Parse(File.ReadAllText(PathOf)) as JsonObject ?? new JsonObject() : new JsonObject();
                if (root[melon.id] is not JsonObject m) root[melon.id] = m = new JsonObject();
                if (m[file] is not JsonArray arr) m[file] = arr = new JsonArray();
                var name = record["NameInDatabase"]?.GetValue<string>();
                if (arr.OfType<JsonObject>().Any(x => x["NameInDatabase"]?.GetValue<string>() == name)) return;
                arr.Add(record);
                Directory.CreateDirectory(System.IO.Path.GetDirectoryName(PathOf)!);
                File.WriteAllText(PathOf, root.ToJsonString(new JsonSerializerOptions { WriteIndented = true }));
            }
            catch (Exception e) { Plugin.Log.Warning("SMK: couldn't remember the fragment for the next start: " + e.Message); }
        }

        internal static void AddTo(List<SmkCompiled> compiled)
        {
            if (!File.Exists(PathOf)) return;
            JsonObject root;
            try { root = JsonNode.Parse(File.ReadAllText(PathOf)) as JsonObject; }
            catch (Exception e) { Plugin.Log.Warning("SMK: learned.json can't be read: " + e.Message); return; }
            if (root == null) return;
            foreach (var (melon, files) in root)
            {
                var mod = Mods.FirstOrDefault(a => MelonOf(a).id == melon);
                if (mod == null || files is not JsonObject fo) continue;   // the mod is gone
                var c = compiled.FirstOrDefault(x => x.MelonId == melon);
                if (c == null) compiled.Add(c = new SmkCompiled { MelonId = melon, MelonName = MelonOf(mod).name });
                foreach (var (file, items) in fo)
                {
                    if (items is not JsonArray arr) continue;
                    var have = c.Files.TryGetValue(file, out var t) ? JsonNode.Parse(t)!["items"] as JsonArray : null;
                    var target = have ?? new JsonArray();
                    var names = target.OfType<JsonObject>().Select(x => x["NameInDatabase"]?.GetValue<string>()).ToHashSet();
                    foreach (var it in arr.OfType<JsonObject>())
                        if (names.Add(it["NameInDatabase"]?.GetValue<string>())) target.Add(JsonNode.Parse(it.ToJsonString()));
                    c.Files[file] = new JsonObject { ["items"] = JsonNode.Parse(target.ToJsonString()) }.ToJsonString(new JsonSerializerOptions { WriteIndented = true });
                }
            }
        }
    }
}

// ---- Hooks: SMK's events from the game's ----

[HarmonyPatch(typeof(GameFlow), nameof(GameFlow.EvaluateCurrentStep))]
static class SmkOnEvaluate
{
    static void Prefix()
    {
        SmkBridge.Evaluating = true;
        try { SmkBridge.BeforeStep(); } catch (Exception e) { Plugin.Log.Warning("SMK: " + e.Message); }
        try { Events.TriggerOnEvaluateStep(); } catch (Exception e) { Plugin.Log.Error("SMK: OnEvaluateStep: " + e); }
    }
    static void Finalizer() => SmkBridge.Evaluating = false;
}

[HarmonyPatch(typeof(GameFlow), nameof(GameFlow.EndStep))]
static class SmkOnStepEnd { static void Prefix() { try { Events.TriggerBeforeStepEnd(); } catch (Exception e) { Plugin.Log.Error("SMK: BeforeStepEnd: " + e); } } }

[HarmonyPatch(typeof(GameFlowManager), nameof(GameFlowManager.EndTurn))]
static class SmkOnTurnEnd { static void Postfix() { try { Events.TriggerOnTurnEnd(); } catch (Exception e) { Plugin.Log.Error("SMK: OnTurnEnd: " + e); } } }

[HarmonyPatch(typeof(DecisionPanel), nameof(DecisionPanel.Setup))]
static class SmkOnDecisionSetup
{
    static void Prefix(DecisionData decisionData)
    {
        SmkBridge.Pending = decisionData;
        try { Events.TriggerOnDecisionShow(); } catch (Exception e) { Plugin.Log.Error("SMK: OnDecisionShow: " + e); }
        finally { SmkBridge.Pending = null; }
    }
}

[HarmonyPatch(typeof(TemplateDecisionOptionButton), nameof(TemplateDecisionOptionButton.OnClick))]
static class SmkOnOptionClick
{
    static void Postfix(TemplateDecisionOptionButton __instance)
    {
        try
        {
            var option = __instance.currentDecisionOption;
            if (option == null) return;
            Events.TriggerOnDecisionFinished(new DecisionOptionInfo(option.Text, __instance.currentDecisionData?.NameInDatabase));
        }
        catch (Exception e) { Plugin.Log.Error("SMK: OnDecisionFinished: " + e); }
    }
}

[HarmonyPatch(typeof(BillPanel), nameof(BillPanel.SignBill))]
static class SmkOnBillSigned { static void Postfix(BillPanel __instance) { try { Events.TriggerOnBillSigned(__instance.currentBillData?.NameInDatabase); } catch (Exception e) { Plugin.Log.Error("SMK: OnBillSigned: " + e); } } }

[HarmonyPatch(typeof(BillPanel), nameof(BillPanel.VetoBill))]
static class SmkOnBillVetoed { static void Postfix(BillPanel __instance) { try { Events.TriggerOnBillVetoed(__instance.currentBillData?.NameInDatabase); } catch (Exception e) { Plugin.Log.Error("SMK: OnBillVetoed: " + e); } } }

[HarmonyPatch(typeof(JournalDecisionsPage), nameof(JournalDecisionsPage.CreateJournalTurn))]
static class SmkOnJournalTurn { static void Postfix(int turnNo) { if (turnNo != 1) return; try { Events.TriggerOnJournalInitialized(); } catch (Exception e) { Plugin.Log.Error("SMK: OnJournalInitialized: " + e); } } }

[HarmonyPatch(typeof(VeinsRuntimeManager), nameof(VeinsRuntimeManager.GetVariablesSaveString))]
static class SmkOnSaveString { static void Prefix() { try { SmkBridge.WriteSlot(); } catch (Exception e) { Plugin.Log.Warning("SMK: " + e.Message); } } }

[HarmonyPatch(typeof(LuaEngine), nameof(LuaEngine.ApplyVariableDump))]
static class SmkOnDump { static void Postfix() { try { SmkBridge.ReadSlot(); } catch (Exception e) { Plugin.Log.Warning("SMK: " + e.Message); } } }

[HarmonyPatch(typeof(LuaEngine), nameof(LuaEngine.SetVariables))]
static class SmkOnDefaults { static void Postfix() { try { SmkBridge.Defaults(); } catch (Exception e) { Plugin.Log.Warning("SMK: " + e.Message); } } }

[HarmonyPatch(typeof(PersistenceManager), nameof(PersistenceManager.LoadSaveFile))]
static class SmkOnLoadSave
{
    static void Prefix(SaveFile saveFile) => SmkBridge.Loading(saveFile);
    static void Postfix() { SmkBridge.Playing = true; try { SmkBridge.Loaded(); } catch (Exception e) { Plugin.Log.Warning("SMK: " + e.Message); } }
}

[HarmonyPatch(typeof(PersistenceManager), nameof(PersistenceManager.CreateNewCampaign))]
static class SmkOnNewCampaign { static void Prefix() => SmkBridge.NewGame(); static void Postfix() => SmkBridge.Playing = true; }

[HarmonyPatch(typeof(MainMenuPanel), nameof(MainMenuPanel.Show))]
static class SmkOnMainMenu { static void Postfix() => SmkBridge.Playing = false; }
