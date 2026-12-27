// Runs the runtime's merge without the game.
//   MergeTest <game json dir> <mod dir | StoryMods dir> <out dir>
//       merges one mod (a folder with mod.json) or every mod of a StoryMods folder into the extracted game files and
//       writes the changed files to <out dir>, so the merge can be checked without launching the game.
//   MergeTest --selftest
//       runs the built-in cases on small made-up data (no game files needed); the exit code is the failure count.
//   MergeTest --dialogue-index <game json dir> <out dir> [stamp]
//       writes dialogue-index-<pack>.json as the runtime does (compare with tools/dialogue-index.py).
using System.Globalization;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using ModKit.Runtime;

if (args.Length == 1 && args[0] == "--selftest") return SelfTest.Run();
if (args.Length >= 3 && args[0] == "--dialogue-index")
{
    var dsw = System.Diagnostics.Stopwatch.StartNew();
    var files = DialogueIndex.Build(new FolderDb(args[1]), args.Length > 3 ? args[3] : "offline");
    Directory.CreateDirectory(args[2]);
    foreach (var (pack, text) in files)
    {
        var path = Path.Combine(args[2], DialogueIndex.FilePrefix + pack + ".json");
        Files.WriteAtomic(path, text);
        Console.WriteLine($"{path}: {Encoding.UTF8.GetByteCount(text) / 1e6:0.0} MB");
    }
    Console.WriteLine($"built in {dsw.ElapsedMilliseconds} ms");
    return 0;
}
if (args.Length >= 3 && args[0] == "--records-index")
{
    // MergeTest --records-index <game json dir> <out dir> [stamp]: records-<pack>.json as the runtime writes them, the
    // field kinds read from the values only (the runtime also reads the game's own marks, RecordsHints).
    var rsw = System.Diagnostics.Stopwatch.StartNew();
    var rfiles = RecordsIndex.Build(new FolderDb(args[1]), args.Length > 3 ? args[3] : "offline");
    Directory.CreateDirectory(args[2]);
    foreach (var (pack, text) in rfiles)
    {
        var path = Path.Combine(args[2], RecordsIndex.FilePrefix + pack + ".json");
        Files.WriteAtomic(path, text);
        Console.WriteLine($"{path}: {Encoding.UTF8.GetByteCount(text) / 1e6:0.0} MB");
    }
    Console.WriteLine($"built in {rsw.ElapsedMilliseconds} ms");
    return 0;
}
if (args.Length == 2 && args[0] == "--records-check")
{
    // MergeTest --records-check <game json dir>: for every record file of the game, every operator of the editor's
    // "Game record" type on a sample record (change a field, through a list too; add to, put into and take from a list;
    // a rule's "also only if" and "either"; "also do" on changes; remove the record; a new record cloned from it),
    // merged as the runtime merges, and checked. Prints one line per file; the exit code is the failure count.
    return RecordsCheck.Run(args[1]);
}
if (args.Length == 3 && args[0] == "--war-check")
{
    // Builds a kit file's war boards as the runtime would, with the war index for the templates and unit types:
    // MergeTest --war-check <war-index.json> <mod>/kit/WarOperation.json
    using var wix = JsonDocument.Parse(File.ReadAllText(args[1]));
    var wprob = new List<string>();
    var templates = WarKit.Parse(JsonDocument.Parse("{\"format\": 1, \"items\": " + wix.RootElement.GetProperty("operations").GetRawText() + "}").RootElement, "game", wprob)
        .ToDictionary(o => o.Operation, StringComparer.Ordinal);
    var unitNames = wix.RootElement.GetProperty("unitTypes").EnumerateArray().Select(u => u.GetProperty("name").GetString()!).ToHashSet(StringComparer.Ordinal);
    var onMap = wix.RootElement.GetProperty("map").GetProperty("tiles").EnumerateArray().Select(t => t.GetProperty("name").GetString()!).ToHashSet(StringComparer.Ordinal);
    using var kdoc = JsonDocument.Parse(File.ReadAllText(args[2]));
    var kprob = new List<string>();
    var bad = 0;
    // The objectives next to it (kit/Objective.json), which operations name.
    var objPath = Path.Combine(Path.GetDirectoryName(Path.GetFullPath(args[2]))!, "Objective.json");
    var objs = File.Exists(objPath) ? ObjectiveKit.Parse(JsonDocument.Parse(File.ReadAllText(objPath)).RootElement, "mod", kprob).ToDictionary(o => o.Name) : new();
    // And the mod's unit types (kit/UnitType.json), with their bases checked against the game's.
    var unitPath = Path.Combine(Path.GetDirectoryName(Path.GetFullPath(args[2]))!, "UnitType.json");
    var modUnits = File.Exists(unitPath) ? UnitTypeKit.Parse(JsonDocument.Parse(File.ReadAllText(unitPath)).RootElement, "mod", kprob).ToDictionary(u => u.Name) : new();
    // And the mod's war maps (kit/WarMap.json): an operation fought on one takes its tiles from it, not from the Pales map.
    var mapPath = Path.Combine(Path.GetDirectoryName(Path.GetFullPath(args[2]))!, "WarMap.json");
    var modMaps = File.Exists(mapPath) ? WarMapKit.Parse(JsonDocument.Parse(File.ReadAllText(mapPath)).RootElement, "mod", kprob).ToDictionary(m => m.Name) : new();
    var gameClass = wix.RootElement.GetProperty("unitTypes").EnumerateArray().ToDictionary(u => u.GetProperty("name").GetString()!, u => u.GetProperty("class").GetString());
    foreach (var u in modUnits.Values)
    {
        var why = UnitTypeKit.CheckBase(u, gameClass.GetValueOrDefault(u.Base));
        if (why != null) kprob.Add($"unit type {u.Name}: {why}");
        else { unitNames.Add(u.Name); Console.WriteLine($"unit type {u.Name}: copy of {u.Base} ({u.Class ?? gameClass[u.Base]}), {u.Variables.Count} count variable(s)"); }
    }
    foreach (var op in WarKit.Parse(kdoc.RootElement, "mod", kprob))
    {
        var p = new List<string>();
        WarOpSpec tpl = null;
        var map = op.Map != null ? modMaps.GetValueOrDefault(op.Map) : null;
        if (op.Map != null && map == null) p.Add($"the war map {op.Map} is not in WarMap.json");
        // A game operation is rebalanced over its own board (Kit.Commit).
        if (op.Map == null && templates.ContainsKey(op.Operation)) { op.Template = op.Operation; op.OverGame = true; }
        if (map != null) tpl = WarMapKit.AsTemplate(map); else templates.TryGetValue(op.Template ?? "", out tpl);
        var tiles = map != null ? map.Tiles.Select(t => t.Name).ToHashSet(StringComparer.Ordinal) : onMap;
        var r = WarKit.Resolve(op, tpl, _ => true, unitNames, p, n => objs.GetValueOrDefault(n), n => modUnits.TryGetValue(n, out var mu) ? mu.Class ?? gameClass.GetValueOrDefault(mu.Base) : null);
        p.AddRange(r.Tiles.Where(t => !tiles.Contains(t)).Select(t => $"tile {t} is not on the map"));
        Console.WriteLine($"{op.Operation} {(op.OverGame ? "(the game's, rebalanced: " + (WarKit.OverParts(op) is var parts && parts.Count > 0 ? string.Join(", ", parts) : "its board") + ")" : "on " + (map != null ? "the mod's war map " + map.Name : op.Template))}{(tpl == null ? " (MISSING)" : "")}: {r.Tiles.Count} tiles, {r.SupplyLines.Count} supply lines, " +
            $"{r.TileSetups.Count} tile setup group(s) of {r.TileSetups.FirstOrDefault()?.Tiles.Count ?? 0}, {r.EnemyUnits.Count} enemy layout(s) ({r.EnemyUnits.Sum(g => g.Units.Count)} units), " +
            $"{r.PlayerCities.Sum(g => g.Units.Count)}+{r.EnemyCities.Sum(g => g.Units.Count)} cities, {r.Events.Count} event(s), {r.Objectives.Count} objective(s), settings: {(r.Settings?.Any == true ? "own" : "game's")}");
        foreach (var x in p) Console.WriteLine("  PROBLEM " + x);
        bad += p.Count + (tpl == null ? 1 : 0);
    }
    foreach (var x in kprob.Concat(wprob)) Console.WriteLine("PROBLEM " + x);
    return bad + kprob.Count;
}
// --boundary: every Get copies the text and every Set is counted, as crossing into the game's IL2CPP strings does, and
// the merge's memory is reported (what the merge costs the game, not only the time).
bool boundary = args.Length == 4 && args[0] == "--boundary";
if (boundary) args = args[1..];
if (args.Length != 3) { Console.Error.WriteLine("usage: MergeTest [--boundary] <game json dir> <mod dir | StoryMods dir> <out dir> | --selftest | --war-check <war-index.json> <kit/WarOperation.json>"); return 2; }

var (gameDir, modDir, outDir) = (args[0], args[1], args[2]);
var problems = new List<ModProblem>();
List<StoryMod> mods;
if (File.Exists(Path.Combine(modDir, "mod.json")))
{
    // One mod folder: discover it through a temporary StoryMods view of its parent, keeping only it.
    mods = StoryMod.Discover(Path.GetDirectoryName(Path.GetFullPath(modDir)), problems)
        .Where(m => Path.GetFullPath(m.Dir) == Path.GetFullPath(modDir).TrimEnd(Path.DirectorySeparatorChar)).ToList();
    problems.RemoveAll(p => !mods.Any(m => m.Id == p.Mod));
}
else mods = StoryMod.Discover(modDir, problems);
foreach (var p in problems) Console.WriteLine($"PROBLEM {p.Mod}/{p.File}: {p.Message}");
var db = new FolderDb(gameDir);
var bdb = boundary ? new BoundaryDb(db) : null;
if (boundary) foreach (var n in db.Names) db.Get(n);   // read up front, as the game has its texts before the merge
long alloc0 = GC.GetTotalAllocatedBytes(true);
var sw = System.Diagnostics.Stopwatch.StartNew();
var recs = DatabaseMerger.Apply((IDatabaseTexts)bdb ?? db, mods, s => Console.WriteLine(s), s => Console.WriteLine("WARN " + s));
Console.WriteLine($"{recs.Count(r => r.Error == null)}/{recs.Count} file(s) merged in {sw.ElapsedMilliseconds} ms");
if (boundary)
{
    var heapAfter = GC.GetTotalMemory(false) >> 20;
    var info = GC.GetGCMemoryInfo();
    GC.Collect(2, GCCollectionMode.Forced, true, true);
    Console.WriteLine($"boundary: {bdb.Gets} reads ({bdb.GetChars * 2 >> 20} MB copied out), {bdb.Sets} writes ({bdb.SetChars * 2 >> 20} MB of new game strings)");
    foreach (var (f, (g, s2)) in bdb.PerFile.OrderByDescending(kv => kv.Value.gets + kv.Value.sets).Take(8)) Console.WriteLine($"  {f}: {g} reads, {s2} writes");
    Console.WriteLine($"managed: {(GC.GetTotalAllocatedBytes(true) - alloc0) >> 20} MB allocated, heap {heapAfter} MB at the end ({GC.GetTotalMemory(false) >> 20} MB live), " +
        $"peak committed {info.TotalCommittedBytes >> 20} MB, gen2 GCs {GC.CollectionCount(2)}, peak RSS {System.Diagnostics.Process.GetCurrentProcess().PeakWorkingSet64 >> 20} MB");
}
Directory.CreateDirectory(outDir);
foreach (var (name, text) in db.Changed) File.WriteAllText(Path.Combine(outDir, name + ".json"), text, new UTF8Encoding(false));
return recs.Count(r => r.Error != null) + problems.Count;

/// <summary>A folder of extracted game files, read when first needed.</summary>
sealed class FolderDb : IDatabaseTexts
{
    readonly string _dir;
    readonly Dictionary<string, string> _texts = new(StringComparer.Ordinal);
    public readonly Dictionary<string, string> Changed = new(StringComparer.Ordinal);
    public FolderDb(string dir) => _dir = dir;
    public IEnumerable<string> Names => Directory.GetFiles(_dir, "*.json").Select(Path.GetFileNameWithoutExtension);
    public bool Has(string file) => _texts.ContainsKey(file) || Names.Contains(file, StringComparer.Ordinal);
    public string Get(string file) => _texts.TryGetValue(file, out var t) ? t : _texts[file] = File.ReadAllText(Path.Combine(_dir, file + ".json"));
    public void Set(string file, string json) { _texts[file] = json; Changed[file] = json; }
}

/// <summary>The game's side of the merge: each read copies the text out, each write makes a new game string.</summary>
sealed class BoundaryDb : IDatabaseTexts
{
    readonly FolderDb _db;
    public long Gets, Sets, GetChars, SetChars;
    public readonly Dictionary<string, (int gets, int sets)> PerFile = new(StringComparer.Ordinal);
    public BoundaryDb(FolderDb db) => _db = db;
    public IEnumerable<string> Names => _db.Names;
    public bool Has(string file) => _db.Has(file);
    public string Get(string file)
    {
        var t = _db.Get(file); Gets++; GetChars += t.Length;
        PerFile[file] = PerFile.TryGetValue(file, out var c) ? (c.gets + 1, c.sets) : (1, 0);
        return new string(t.AsSpan());
    }
    public void Set(string file, string json)
    {
        Sets++; SetChars += json.Length;
        PerFile[file] = PerFile.TryGetValue(file, out var c) ? (c.gets, c.sets + 1) : (0, 1);
        _db.Set(file, json);
    }
}

/// <summary>The database as an in-memory dictionary, for the self-test.</summary>
sealed class MemDb : IDatabaseTexts
{
    public readonly Dictionary<string, string> T = new(StringComparer.Ordinal);
    public IEnumerable<string> Names => T.Keys.ToList();
    public bool Has(string file) => T.ContainsKey(file);
    public string Get(string file) => T[file];
    public void Set(string file, string json) => T[file] = json;
}

static class SelfTest
{
    static int _fail, _pass;
    static string _case = "";
    static string _root;

    static void Case(string name) { _case = name; Console.WriteLine("- " + name); }
    /// <summary>The runtime's source folder, found upwards from the test's build folder.</summary>
    static string RuntimeDir()
    {
        for (var d = new DirectoryInfo(AppContext.BaseDirectory); d != null; d = d.Parent)
            if (File.Exists(Path.Combine(d.FullName, "runtime", "Plugin.cs"))) return Path.Combine(d.FullName, "runtime");
        return null;
    }
    static void Ok(bool cond, string what)
    {
        if (cond) _pass++;
        else { _fail++; Console.WriteLine($"  FAIL [{_case}] {what}"); }
    }

    static MemDb Game() => new()
    {
        T =
        {
            ["ConversationData"] = """
                {"items": [
                  {"Id": "0x01", "NameInDatabase": "Conv_A", "StoryPacks": ["StoryPack_X"], "ConversationProperties": {"Title": "A", "Dialogue": "X/A", "Subtitle": "s"}},
                  {"Id": "0x02", "NameInDatabase": "Conv_B", "ConversationProperties": {"Title": "B", "Dialogue": "X/B"}, "Tags": ["t1", "t2"]}
                ]}
                """,
            ["_Variables"] = """{"items": [{"id": "v1", "name": "Set.A", "value": "False"}, {"id": "v2", "name": "Set.B", "value": "1"}]}""",
            ["_StoryPacks"] = """{"settings": {"x": 1}, "items": [{"NameInDatabase": "StoryPack_X", "VariableSets": ["Set", "Sété", {"k": 1}]}]}""",
            ["_GameFlow"] = """
                {"items": [{"id": "gf1", "StoryPack": "StoryPack_X", "Turns": [
                  {"id": "t1", "Steps": [{"Fragments": ["T1_A"], "OnStepStartInstruction": ""}, {"Fragments": ["T1_B"], "OnStepStartInstruction": ""}, {"Fragments": ["T1_C"], "OnStepStartInstruction": ""}]},
                  {"id": "t2", "Steps": [{"Fragments": ["T2_A", "T1_B"], "OnStepStartInstruction": ""}]}
                ]}]}
                """,
            ["FlowDialogueFragmentData"] = """{"items": [{"Id": "0xF1", "Text": "hi"}]}""",
            ["HUDStatData"] = """{"items": [{"Id": "0x50", "NameInDatabase": "Stat_Budget", "HUDStatProperties": {"Title": "Budget", "Modifiers": ["Mod_A"], "StatVariable": "Set.B"}}]}""",
        }
    };

    /// <summary>Makes StoryMods/&lt;folder&gt; with mod.json and data files (name → text; raw bytes for encodings).</summary>
    static string Mod(string storyMods, string folder, string manifest, params (string name, object content)[] files)
    {
        var dir = Path.Combine(storyMods, folder);
        Directory.CreateDirectory(Path.Combine(dir, "data"));
        if (manifest != null) File.WriteAllText(Path.Combine(dir, "mod.json"), manifest);
        foreach (var (name, content) in files)
        {
            var path = Path.Combine(dir, "data", name);
            if (content is byte[] b) File.WriteAllBytes(path, b); else File.WriteAllText(path, (string)content);
        }
        return dir;
    }

    static string NewStoryMods(string name)
    {
        var d = Path.Combine(_root, name);
        Directory.CreateDirectory(d);
        return d;
    }

    static string M(string id) => $$"""{"id": "{{id}}", "name": "{{id}}", "version": "1", "format": 1}""";

    static JsonArray Items(MemDb db, string file) => JsonNode.Parse(db.T[file])!["items"]!.AsArray();
    static JsonObject ItemBy(MemDb db, string file, string field, string value) =>
        Items(db, file).OfType<JsonObject>().FirstOrDefault(o => o[field]?.GetValue<string>() == value);
    static List<List<string>> Schedule(MemDb db, int turn) =>
        Items(db, "_GameFlow")[0]!["Turns"]![turn - 1]!["Steps"]!.AsArray()
            .Select(s => s!["Fragments"]!.AsArray().Select(f => f!.GetValue<string>()).ToList()).ToList();
    static string Sched(MemDb db, int turn) => string.Join(" | ", Schedule(db, turn).Select(s => string.Join(",", s)));

    static (MemDb db, List<MergeRecord> recs, List<ModProblem> problems) Load(string storyMods, MemDb db = null)
    {
        db ??= Game();
        var problems = new List<ModProblem>();
        var mods = StoryMod.Discover(storyMods, problems);
        var recs = DatabaseMerger.Apply(db, mods, _ => { }, _ => { });
        return (db, recs, problems);
    }

    static bool ValidJson(string s) { try { JsonDocument.Parse(s).Dispose(); return true; } catch { return false; } }

    public static int Run()
    {
        // Everything runs under the Turkish culture (dotted/dotless i, decimal comma) to catch culture-dependent code.
        try { CultureInfo.CurrentCulture = CultureInfo.CurrentUICulture = new CultureInfo("tr-TR"); } catch { }
        _root = Path.Combine(Path.GetTempPath(), "modkit-mergetest-" + Environment.ProcessId);
        if (Directory.Exists(_root)) Directory.Delete(_root, true);
        Directory.CreateDirectory(_root);
        try
        {
            Discovery();
            Robustness();
            MergeSemantics();
            Steps();
            Turns();
            StepCodeCases();
            VariableStartCases();
            FirstStartCases();
            AtomicWrite();
            ConversationEditCases();
        Scene3DCases();
            MoveCases();
            FlowNodeEditCases();
            StageDirectionCases();
            RelinkOnlyCases();
            JumpAndContinueCases();
            ForgivingItemCases();
            TextVersionRowCases();
            WarSaveCases();
            ExpectCases();
            RecordOpCases();
            RecordsIndexCases();
            WarCases();
            MenuMarkerCases();
            PanelTitleCases();
            HudSlotCases();
            RulelessLineCases();
            KeepsakeShapeCases();
            UnitTypeAttemptCases();
            CameraBoundsCases();
            LocalisationCases();
        }
        catch (Exception e) { _fail++; Console.WriteLine($"  FAIL [{_case}] threw {e}"); }
        finally { try { Directory.Delete(_root, true); } catch { } }
        Console.WriteLine($"{_pass} passed, {_fail} failed");
        return _fail;
    }

    /// <summary>The Mods page's choices, in StoryMods/.kit-settings.json beside the player's other settings.</summary>
    static void Choices(string dir)
    {
        var file = Path.Combine(dir, ModChoices.FileName);
        Ok(ModChoices.Load(dir).On("a") && !ModChoices.Load(dir).On("a", byItself: false), "nothing chosen: as the mod comes");
        File.WriteAllText(file, """{"language": "Turkish", "mods": {"Zille-War": false, "odd": "x"}}""");
        var c = ModChoices.Load(dir);
        Ok(!c.On("zille-war") && c.On("odd") && c.On("new-mod"), "read, whatever the case; what isn't true or false doesn't count");
        Ok(c.Choose("b", false) == null && c.Choose("off", true, byItself: false) == null, "kept");
        var again = ModChoices.Load(dir); var text = File.ReadAllText(file);
        Ok(!again.On("b") && again.On("off", byItself: false) && !again.On("zille-war") && text.Contains("\"Turkish\""), "for the next start too, with the other settings: " + text);
        Ok(c.Choose("zille-war", true) == null && c.Choose("b", true) == null && c.Choose("off", false, byItself: false) == null && !File.ReadAllText(file).Contains("ille"), "back as it comes: not in the file any more: " + File.ReadAllText(file));
        File.WriteAllText(file, "{ broken");
        c = ModChoices.Load(dir);
        Ok(c.On("a") && c.Choose("a", false) != null && !c.On("a") && File.ReadAllText(file) == "{ broken", "a broken file is left alone; the choice counts for the session");
        File.Delete(file);
    }

    static void Discovery()
    {
        Case("discovery: order, nesting, broken manifests, duplicates, BOM");
        var sm = NewStoryMods("disc");
        Mod(sm, "b-mod", M("b"), ("_Variables.json", """{"items": []}"""));
        Mod(sm, "A-mod", M("a"), ("_Variables.json", """{"items": []}"""));
        Mod(sm, "a-mod2", M("a2"), ("_Variables.json", """{"items": []}"""));
        Directory.CreateDirectory(Path.Combine(sm, "nest"));
        Mod(Path.Combine(sm, "nest"), "nest", M("nest"), ("_Variables.json", """{"items": []}"""));
        Directory.CreateDirectory(Path.Combine(sm, "stray"));
        Directory.CreateDirectory(Path.Combine(sm, "playtest", "shots"));
        Directory.CreateDirectory(Path.Combine(sm, ".kit"));
        Directory.CreateDirectory(Path.Combine(sm, "SomeBepInExPlugin", "SomePlugin"));
        File.WriteAllText(Path.Combine(sm, "SomeBepInExPlugin", "SomePlugin", "SomePlugin.dll"), "");
        Directory.CreateDirectory(Path.Combine(sm, "UserData"));
        Mod(sm, "broken", """{"id": "broken", """, ("_Variables.json", """{"items": []}"""));
        Mod(sm, "arr", """["not", "an", "object"]""", ("_Variables.json", """{"items": []}"""));
        Mod(sm, "dup", M("A"), ("_Variables.json", """{"items": []}"""));
        Mod(sm, "future", """{"id": "future", "format": 2}""", ("_Variables.json", """{"items": []}"""));
        Mod(sm, "off", """{"id": "off", "enabled": false}""", ("_Variables.json", """{"items": []}"""));
        Mod(sm, "noid", """{"id": "  ", "version": 3}""", ("_Variables.json", """{"items": []}"""), ("readme.txt", "hello"));
        var bom = Mod(sm, "bom", null, ("_Variables.json", """{"items": []}"""));
        File.WriteAllBytes(Path.Combine(bom, "mod.json"), Encoding.UTF8.GetPreamble().Concat(Encoding.UTF8.GetBytes("{\"id\": \"bom\", // a comment\n \"name\": \"Bom\", }")).ToArray());
        var problems = new List<ModProblem>();
        Ok(StoryMod.Discover(sm, new List<ModProblem>(), withOff: true).Single(m => m.Id == "off") is { Enabled: false, HasData: true }, "for the Mods page, a mod off by its mod.json is found too");
        Choices(sm);
        var mods = StoryMod.Discover(sm, problems);
        var ids = mods.Select(m => m.Id).ToList();
        Ok(string.Join(",", ids) == "a,a2,b,bom,noid", "mods sorted by folder, case-insensitively: " + string.Join(",", ids));
        Ok(problems.Any(p => p.Mod == "nest" && p.Message.Contains("one folder too deep")), "nested StoryMods/nest/nest/mod.json reported");
        Ok(problems.Any(p => p.Mod == "stray" && p.Message.Contains("no mod.json")), "folder without mod.json reported");
        Ok(!problems.Any(p => p.Mod is "playtest" or ".kit"), "runtime folders not reported");
        Ok(!problems.Any(p => p.Mod is "SomeBepInExPlugin" or "UserData"), "a MelonLoader/BepInEx mod's folder (DLLs, no mod.json) and their settings folder are not story-mod problems");
        Ok(problems.Any(p => p.Mod == "broken" && p.Message.Contains("not valid JSON")), "malformed mod.json reported");
        Ok(problems.Any(p => p.Mod == "arr" && p.Message.Contains("JSON object")), "mod.json that is a list reported");
        Ok(problems.Any(p => p.Mod == "A" && p.Message.Contains("same id")), "duplicate id (case-insensitive) reported, first kept");
        Ok(problems.Any(p => p.Mod == "future" && p.Message.Contains("newer")), "newer format reported");
        Ok(!ids.Contains("off"), "disabled mod skipped");
        var noid = mods.FirstOrDefault(m => m.Id == "noid");
        Ok(noid != null && noid.Version == "0" && noid.DataFiles.Count == 1, "blank id falls back to the folder; non-string version; .txt ignored");
        Ok(mods.Any(m => m.Id == "bom" && m.Name == "Bom"), "mod.json with a BOM, a comment and a trailing comma reads");

        Case("discovery: a mod that needs a newer Story Kit is skipped and says so; no field needs nothing");
        {
            var k = NewStoryMods("kitver");
            Mod(k, "old", M("old"), ("_Variables.json", """{"items": []}"""));
            Mod(k, "same", """{"id": "same", "requiresKit": "0.2.0"}""", ("_Variables.json", """{"items": []}"""));
            Mod(k, "older", """{"id": "older", "requiresKit": "0.1.0"}""", ("_Variables.json", """{"items": []}"""));
            Mod(k, "newer", """{"id": "newer", "name": "The Future Mod", "requiresKit": "0.10.0"}""", ("_Variables.json", """{"items": []}"""));
            Mod(k, "patchnewer", """{"id": "patchnewer", "requiresKit": "0.2.1"}""", ("_Variables.json", """{"items": []}"""));
            Mod(k, "junk", """{"id": "junk", "requiresKit": "soon"}""", ("_Variables.json", """{"items": []}"""));
            var kp = new List<ModProblem>(); var info = new List<string>();
            var km = StoryMod.Discover(k, kp, info.Add, "0.2.0");
            var kids = string.Join(",", km.Select(m => m.Id));
            Ok(kids == "junk,old,older,same", "loaded: no field, same, older, unreadable: " + kids);
            var nw = kp.FirstOrDefault(p => p.Mod == "newer");
            Ok(nw != null && nw.NeedsKit == "0.10.0" && nw.ModName == "The Future Mod" && nw.Message.Contains("needs Story Kit 0.10.0") && nw.Message.Contains("Story Kit 0.2.0") && nw.Message.Contains("Update the Story Kit"),
                "0.10.0 is newer than 0.2.0 (numbers, not text): " + nw?.Message);
            Ok(kp.Any(p => p.Mod == "patchnewer" && p.NeedsKit == "0.2.1"), "a newer patch version is newer");
            Ok(info.Any(x => x.Contains("junk") && x.Contains("not a Story Kit version")), "an unreadable version is logged, the mod loads");
            var jp = kp.FirstOrDefault(p => p.Mod == "junk");
            Ok(jp != null && jp.File == "mod.json" && jp.NeedsKit == null && jp.Message.Contains("\"soon\"") && jp.Message.Contains("Loaded anyway"),
                "an unreadable version is a problem in the load report too: " + jp?.Message);
            Ok(StoryMod.Discover(k, new List<ModProblem>()).Count == 6, "without a kit version (offline tools) nothing is checked");
            Ok(KitVersion.Compare("1.0", "0.9.9") > 0 && KitVersion.Compare("0.2.0-beta", "0.2.0") == 0 && KitVersion.Compare("v0.3", "0.2.9") > 0, "version compare");
        }

        Case("discovery: requiresKit written as V0.3.0, as a number, too big, or not a string");
        {
            string P(string v) { var n = KitVersion.Parse(v); return n == null ? "null" : string.Join(".", n); }
            Ok(P("V0.3.0") == "0.3.0" && P("v0.3") == "0.3.0" && P(" 1 ") == "1.0.0" && P("0.2.0-beta") == "0.2.0", "V, v, one number, a suffix: " + P("V0.3.0"));
            Ok(P("99999999999.0.0") == "null" && P("0.99999999999") == "null" && P("2147483647.0.0") == "2147483647.0.0", "a number too big for an int is not a version, not 0.0.0: " + P("99999999999.0.0"));
            Ok(P("soon") == "null" && P("") == "null" && P(null) == "null" && P("-1.0") == "null" && P("١.٢.٣") == "null", "not versions (other scripts' digits included)");
            Ok(KitVersion.Compare("99999999999.0.0", "0.2.0") < 0, "too big counts as the oldest, as anything else that isn't a version");
            var k = NewStoryMods("kitver2");
            Mod(k, "a-upper", """{"id": "upper", "requiresKit": "V0.3.0"}""", ("_Variables.json", """{"items": []}"""));
            Mod(k, "b-num", """{"id": "num", "name": "Number Mod", "requiresKit": 0.3}""", ("_Variables.json", """{"items": []}"""));
            Mod(k, "c-numold", """{"id": "numold", "requiresKit": 0.1}""", ("_Variables.json", """{"items": []}"""));
            Mod(k, "d-int", """{"id": "int", "requiresKit": 1}""", ("_Variables.json", """{"items": []}"""));
            Mod(k, "e-huge", """{"id": "huge", "requiresKit": "99999999999.0.0"}""", ("_Variables.json", """{"items": []}"""));
            Mod(k, "f-obj", """{"id": "obj", "requiresKit": {"min": "0.3.0"}}""", ("_Variables.json", """{"items": []}"""));
            Mod(k, "g-null", """{"id": "nul", "requiresKit": null}""", ("_Variables.json", """{"items": []}"""));
            Mod(k, "h-blank", """{"id": "blank", "requiresKit": "  "}""", ("_Variables.json", """{"items": []}"""));
            Mod(k, "i-none", M("none"), ("_Variables.json", """{"items": []}"""));
            var kp = new List<ModProblem>();
            var km = StoryMod.Discover(k, kp, null, "0.2.0");
            var kids = string.Join(",", km.Select(m => m.Id));
            Ok(kids == "numold,huge,obj,nul,blank,none", "loaded: older number, unreadable ones, null, none: " + kids);
            Ok(kp.Any(p => p.Mod == "upper" && p.NeedsKit == "0.3.0"), "V0.3.0 is 0.3.0, newer than 0.2.0");
            var num = kp.FirstOrDefault(p => p.Mod == "num");
            Ok(num != null && num.NeedsKit == "0.3.0" && num.Message.Contains("needs Story Kit 0.3.0"), "a number 0.3 is 0.3.0: " + num?.Message);
            Ok(km.First(m => m.Id == "numold").RequiresKit == "0.1.0", "a number 0.1 is 0.1.0, older: loads");
            Ok(kp.Any(p => p.Mod == "int" && p.NeedsKit == "1.0.0"), "a whole number 1 is 1.0.0");
            var huge = kp.FirstOrDefault(p => p.Mod == "huge");
            Ok(huge != null && huge.NeedsKit == null && huge.Message.Contains("99999999999.0.0") && huge.Message.Contains("not a Story Kit version"), "too big: reported, not read as 0.0.0: " + huge?.Message);
            Ok(kp.Any(p => p.Mod == "obj" && p.NeedsKit == null && p.Message.Contains("{\"min\"")), "an object: reported as written");
            Ok(kp.Any(p => p.Mod == "blank" && p.Message.Contains("not a Story Kit version")), "a blank string: reported");
            Ok(!kp.Any(p => p.Mod is "nul" or "none" or "numold"), "null, no field and an older version: nothing to report");
            Ok(km.Where(m => m.Id is "huge" or "obj" or "nul" or "blank" or "none").All(m => m.RequiresKit == null), "unreadable ones need nothing");
            // Offline tools (no kit version) skip nothing, and still see an unreadable field.
            var op = new List<ModProblem>();
            Ok(StoryMod.Discover(k, op).Count == 9 && op.Count(p => p.Message.Contains("not a Story Kit version")) == 3, "offline: all load, unreadable ones reported");
        }
    }

    static void Robustness()
    {
        Case("a broken data file leaves out its whole mod, not the others");
        var sm = NewStoryMods("rob1");
        Mod(sm, "1-good", M("good"), ("_Variables.json", """{"items": [{"id": "g1", "name": "Good.X", "value": "1"}]}"""));
        Mod(sm, "2-bad", M("bad"), ("ConversationData.json", """{"items": [{"Id": "0x99", "NameInDatabase": "Bad_Conv"}]}"""),
            ("_Variables.json", """{"items": [{"name": "Bad.X", "value": """));
        Mod(sm, "3-arr", M("arr"), ("_Variables.json", """[{"name": "Arr.X"}]"""));
        Mod(sm, "4-unknown", M("unknown"), ("NoSuchFile.json", """{"items": []}"""), ("_Variables.json", """{"items": [{"id": "u1", "name": "Unknown.X"}]}"""));
        var (db, recs, _) = Load(sm);
        Ok(ItemBy(db, "_Variables", "name", "Good.X") != null, "good mod merged");
        Ok(ItemBy(db, "ConversationData", "NameInDatabase", "Bad_Conv") == null, "bad mod's other file rolled back");
        Ok(recs.Where(r => r.ModId == "bad").All(r => r.Error != null && r.ModLeftOut), "bad mod's records all failed and marked left out");
        Ok(recs.Any(r => r.ModId == "arr" && r.Error != null && r.Error.Contains("not a list")), "file that is a list: clear error: " + recs.First(r => r.ModId == "arr").Error);
        Ok(recs.Any(r => r.ModId == "unknown" && r.File == "NoSuchFile" && r.Error != null && !r.ModLeftOut), "unknown data file skipped");
        Ok(ItemBy(db, "_Variables", "name", "Unknown.X") != null, "the rest of a mod with an unknown file still loads");
        Ok(db.T.Values.All(ValidJson), "every database file is still valid JSON");

        Case("the records kept for the load report hold only the fields it reads");
        {
            var smk = NewStoryMods("kept");
            var big = new string('x', 200_000);
            Mod(smk, "kept", M("kept"), ("ConversationData.json", """{"items": [{"Id": "0x77", "NameInDatabase": "Conv_K", "StoryPacks": ["StoryPack_X"], "Notes": "BIG", "ConversationProperties": {"Title": "K", "Dialogue": "X/K", "Subtitle": "BIG"}, "$andRule": {"ConversationProperties.Title": "Set.A == true"}}]}""".Replace("BIG", big)));
            var (_, krecs, _) = Load(smk);
            var kr = krecs.First(r => r.File == "ConversationData");
            var kept = kr.Items.Single();
            Ok(kept.GetRawText().Length < 400, $"a kept item is small ({kept.GetRawText().Length} bytes for an item of 400 KB)");
            Ok(kept.GetProperty("NameInDatabase").GetString() == "Conv_K" && kept.GetProperty("StoryPacks")[0].GetString() == "StoryPack_X"
               && kept.GetProperty("ConversationProperties").GetProperty("Dialogue").GetString() == "X/K" && kept.TryGetProperty("$andRule", out _)
               && !kept.TryGetProperty("Notes", out _) && !kept.GetProperty("ConversationProperties").TryGetProperty("Subtitle", out _), "it keeps the names, packs, dialogue key and gates, and leaves the texts out");
        }

        Case("encodings and file-name case");
        sm = NewStoryMods("rob2");
        var utf16 = Encoding.Unicode.GetPreamble().Concat(Encoding.Unicode.GetBytes("""{"items": [{"id": "w1", "name": "Wide.Ğüşİı", "value": "1"}]}""")).ToArray();
        var utf8bom = Encoding.UTF8.GetPreamble().Concat(Encoding.UTF8.GetBytes("""{"items": [{"NameInDatabase": "Conv_A", "$patch": true, "ConversationProperties": {"Title": "Başlık İ"}}]}""")).ToArray();
        Mod(sm, "enc", M("enc"), ("_Variables.json", utf16), ("conversationdata.json", utf8bom));
        (db, recs, _) = Load(sm);
        Ok(ItemBy(db, "_Variables", "name", "Wide.Ğüşİı") != null, "UTF-16 file with a BOM reads");
        Ok(ItemBy(db, "ConversationData", "NameInDatabase", "Conv_A")?["ConversationProperties"]?["Title"]?.GetValue<string>() == "Başlık İ", "UTF-8 BOM file, lower-case file name matched to ConversationData");
        Ok(recs.Any(r => r.File == "ConversationData" && r.Problems.Any(p => p.Contains("case"))), "file-name case reported");
        Ok(db.T["ConversationData"].Contains("Başlık İ"), "text stays raw UTF-8 like the game's files (no \\u escapes)");

        Case("bad items are skipped one by one");
        sm = NewStoryMods("rob3");
        Mod(sm, "items", M("items"), ("_Variables.json", """
            {"items": [
              "just a string",
              {"value": "no key"},
              {"name": "", "value": "empty key"},
              {"name": "Ok.One", "value": "1"},
              {"name": "Set.A", "$patch": "true", "value": "True"},
              {"name": "Set.B", "$patch": "yes", "value": "x"},
              {"name": "New.Steps", "$steps": [], "value": "1"},
            ]}
            """));
        (db, recs, _) = Load(sm);
        var rec = recs.Single();
        Ok(rec.Error == null, "file merged despite bad items");
        Ok(ItemBy(db, "_Variables", "name", "Ok.One") != null, "good item added");
        Ok(rec.Problems.Count(p => p.Contains("item 1") || p.Contains("item 2") || p.Contains("item 3")) == 3, "non-object, keyless and empty-key items reported: " + string.Join(" | ", rec.Problems));
        Ok(ItemBy(db, "_Variables", "name", "Set.A")?["value"]?.GetValue<string>() == "True" && ItemBy(db, "_Variables", "name", "Set.A")?["id"]?.GetValue<string>() == "v1", "\"$patch\": \"true\" patches");
        Ok(ItemBy(db, "_Variables", "name", "Set.B")?["value"]?.GetValue<string>() == "1" && rec.Problems.Any(p => p.StartsWith("Set.B")), "\"$patch\": \"yes\" is refused, not a whole replacement");
        Ok(rec.Problems.Any(p => p.Contains("\"$steps\" only works with \"$patch\"")), "$steps on a put is reported");
        Ok(!db.T["_Variables"].Contains("$steps"), "control fields never reach the game");
    }

    static void MergeSemantics()
    {
        Case("patch, remove, missing items, case hints");
        var sm = NewStoryMods("sem1");
        Mod(sm, "m", M("m"), ("ConversationData.json", """
            {"items": [
              {"NameInDatabase": "Conv_A", "$patch": true, "ConversationProperties": {"Title": "A2"}, "Tags": ["only"]},
              {"NameInDatabase": "conv_b", "$patch": true, "Notes": "x"},
              {"NameInDatabase": "No_Such", "$remove": true},
              {"NameInDatabase": "Conv_B", "$remove": true},
              {"NameInDatabase": "Conv_B", "$patch": true, "Notes": "back from the dead?"},
              {"Id": "0x10", "NameInDatabase": "Conv_New", "ConversationProperties": {"Title": "N"}},
              {"NameInDatabase": "Conv_New", "$patch": true, "Notes": "patched after adding"}
            ]}
            """));
        var (db, recs, _) = Load(sm);
        var rec = recs.Single();
        var a = ItemBy(db, "ConversationData", "NameInDatabase", "Conv_A");
        Ok(a?["ConversationProperties"]?["Title"]?.GetValue<string>() == "A2" && a?["ConversationProperties"]?["Dialogue"]?.GetValue<string>() == "X/A", "patch deep-merges objects");
        Ok(a?["Id"]?.GetValue<string>() == "0x01", "patch keeps unpatched fields");
        Ok(rec.Missing.Contains("conv_b") && rec.Problems.Any(p => p.Contains("did you mean 'Conv_B'")), "patch with wrong case: not found, with a hint");
        Ok(rec.Missing.Contains("No_Such"), "remove of an unknown name reported as not found");
        Ok(ItemBy(db, "ConversationData", "NameInDatabase", "Conv_B") == null, "patch after remove does not bring the item back");
        Ok(ItemBy(db, "ConversationData", "NameInDatabase", "Conv_New")?["Notes"]?.GetValue<string>() == "patched after adding", "patch of an item the same file added");
        Ok(Items(db, "ConversationData").Count == 2, "item count: A + New");

        Case("arrays replace in a patch; null sets null");
        sm = NewStoryMods("sem2");
        Mod(sm, "m", M("m"), ("ConversationData.json", """{"items": [{"NameInDatabase": "Conv_B", "$patch": true, "Tags": ["x"], "ConversationProperties": {"Dialogue": null}}]}"""));
        (db, recs, _) = Load(sm);
        var b = ItemBy(db, "ConversationData", "NameInDatabase", "Conv_B");
        Ok(b?["Tags"]?.AsArray().Count == 1, "array field replaced, not merged");
        Ok(b?["ConversationProperties"] is JsonObject cp && cp.ContainsKey("Dialogue") && cp["Dialogue"] == null && cp["Title"]?.GetValue<string>() == "B", "null in a patch sets null, siblings kept");

        Case("name collisions with the game and between mods");
        sm = NewStoryMods("sem3");
        Mod(sm, "1-one", M("one"), ("ConversationData.json", """
            {"items": [
              {"Id": "0xAA", "NameInDatabase": "Conv_A", "ConversationProperties": {"Title": "impostor"}},
              {"Id": "0xBB", "NameInDatabase": "Mine"},
              {"Id": "0x01", "NameInDatabase": "Conv_B"}
            ]}
            """), ("_Variables.json", """{"items": [{"id": "v1", "name": "Other.Name"}]}"""));
        Mod(sm, "2-two", M("two"), ("ConversationData.json", """
            {"items": [
              {"Id": "0xCC", "NameInDatabase": "Mine"},
              {"NameInDatabase": "Mine", "$patch": true, "Notes": "two was here"},
              {"Id": "0xBB", "NameInDatabase": "Mine", "Notes": "whole"}
            ]}
            """));
        (db, recs, _) = Load(sm);
        var one = recs.First(r => r.ModId == "one" && r.File == "ConversationData");
        var two = recs.First(r => r.ModId == "two");
        Ok(Items(db, "ConversationData").Count(i => i!["NameInDatabase"]?.GetValue<string>() == "Conv_A") == 1, "no second Conv_A (game name, new Id)");
        Ok(one.Problems.Any(p => p.StartsWith("0xAA") && p.Contains("already used by a game item")), "collision with a game name reported");
        Ok(one.Problems.Any(p => p.StartsWith("0x01") && p.Contains("belongs to another item")), "replacing 0x01 under Conv_B's name is refused");
        Ok(ItemBy(db, "_Variables", "name", "Other.Name") == null, "variable reusing a game variable's id is refused");
        Ok(two.Problems.Any(p => p.StartsWith("0xCC") && p.Contains("mod 'one'")), "collision with another mod's item names the mod");
        Ok(ItemBy(db, "ConversationData", "NameInDatabase", "Mine")?["Notes"]?.GetValue<string>() == "whole", "the later whole replacement wins");
        Ok(two.Problems.Any(p => p.Contains("changes mod 'one'")), "replacing another mod's item is reported");

        Case("$append: no duplicates, values compared as JSON");
        sm = NewStoryMods("sem4");
        Mod(sm, "1-a", M("a"), ("_StoryPacks.json", """{"items": [{"NameInDatabase": "StoryPack_X", "$patch": true, "$append": {"VariableSets": ["Sété", "Set", { "k" : 1 }, "New", "New"], "Fresh": ["f"]}}]}"""));
        Mod(sm, "2-b", M("b"), ("_StoryPacks.json", """{"items": [{"NameInDatabase": "StoryPack_X", "$patch": true, "$append": {"VariableSets": ["New", "Other"]}}]}"""));
        (db, recs, _) = Load(sm);
        var sets = ItemBy(db, "_StoryPacks", "NameInDatabase", "StoryPack_X")!["VariableSets"]!.AsArray().Select(x => x!.ToJsonString(Files.Json)).ToList();
        Ok(string.Join(",", sets) == "\"Set\",\"Sété\",{\"k\":1},\"New\",\"Other\"", "VariableSets: " + string.Join(",", sets));
        Ok(ItemBy(db, "_StoryPacks", "NameInDatabase", "StoryPack_X")!["Fresh"]!.AsArray().Count == 1, "$append creates a missing list");
        Ok(JsonNode.Parse(db.T["_StoryPacks"])!["settings"]!["x"]!.GetValue<int>() == 1, "other root fields kept");
        Ok(recs.All(r => r.Problems.Count == 0), "two mods appending to one list is not a problem");

        Case("$append inside a property group");
        sm = NewStoryMods("sem5");
        Mod(sm, "1-a", M("a"), ("HUDStatData.json", """{"items": [{"NameInDatabase": "Stat_Budget", "$patch": true, "HUDStatProperties": {"$append": {"Modifiers": ["Mod_X", "Mod_A"]}}}]}"""));
        Mod(sm, "2-b", M("b"), ("HUDStatData.json", """{"items": [{"NameInDatabase": "Stat_Budget", "$patch": true, "HUDStatProperties": {"$append": {"Modifiers": ["Mod_Y"]}, "Title": "Money"}, "Extra": {"$append": {"L": [1]}}}]}"""));
        (db, recs, _) = Load(sm);
        var stat = ItemBy(db, "HUDStatData", "NameInDatabase", "Stat_Budget")!;
        var mods = stat["HUDStatProperties"]!["Modifiers"]!.AsArray().Select(x => x!.GetValue<string>()).ToList();
        Ok(string.Join(",", mods) == "Mod_A,Mod_X,Mod_Y", "Modifiers: " + string.Join(",", mods));
        Ok(stat["HUDStatProperties"]!["Title"]!.GetValue<string>() == "Money" && stat["HUDStatProperties"]!["StatVariable"]!.GetValue<string>() == "Set.B", "the rest of the group merges as before");
        Ok(stat["HUDStatProperties"]!["$append"] == null && stat["Extra"]!["$append"] == null, "no \"$append\" field is left in the item");
        Ok(stat["Extra"]!["L"]!.AsArray().Count == 1, "$append inside a new group makes the list");
        Ok(recs.All(r => r.Problems.Count == 0), "nested $append is not a problem: " + string.Join("; ", recs.SelectMany(r => r.Problems)));

        Case("$insert: rows put at a place in a list, in order, without duplicates");
        sm = NewStoryMods("sem6");
        Mod(sm, "1-a", M("a"), ("HUDStatData.json", """{"items": [{"NameInDatabase": "Stat_Budget", "$patch": true, "HUDStatProperties": {"$insert": {"Modifiers": {"at": 0, "values": ["First", "Second"]}}}}]}"""));
        Mod(sm, "2-b", M("b"), ("HUDStatData.json", """{"items": [{"NameInDatabase": "Stat_Budget", "$patch": true, "HUDStatProperties": {"$insert": {"Modifiers": {"at": 3, "values": ["Third", "First"]}}}}]}"""));
        Mod(sm, "3-c", M("c"), ("HUDStatData.json", """{"items": [{"NameInDatabase": "Stat_Budget", "$patch": true, "HUDStatProperties": {"$insert": {"Modifiers": {"at": 99, "values": ["Last"]}}}}]}"""));
        (db, recs, _) = Load(sm);
        stat = ItemBy(db, "HUDStatData", "NameInDatabase", "Stat_Budget")!;
        mods = stat["HUDStatProperties"]!["Modifiers"]!.AsArray().Select(x => x!.GetValue<string>()).ToList();
        Ok(string.Join(",", mods) == "First,Second,Mod_A,Third,Last", "Modifiers: " + string.Join(",", mods));
        Ok(stat["HUDStatProperties"]!["$insert"] == null, "no \"$insert\" field is left in the item");
        Ok(recs.All(r => r.Problems.Count == 0), "$insert is not a problem: " + string.Join("; ", recs.SelectMany(r => r.Problems)));
    }

    static void Steps()
    {
        Case("$steps: numbers always mean the game's own steps");
        var sm = NewStoryMods("steps1");
        Mod(sm, "1-a", M("a"), ("_GameFlow.json", """
            {"items": [{"StoryPack": "StoryPack_X", "$patch": true, "$steps": [
              {"add": ["N1"], "turn": 1, "newStep": 1},
              {"add": ["S2"], "turn": 1, "step": 2},
              {"add": ["N3"], "turn": 1, "newStep": 3},
              {"add": ["END"], "turn": 1, "newStep": 4},
              {"add": ["W"], "with": "T1_C"},
              {"add": ["AF"], "after": "T1_A"},
              {"add": ["BF"], "before": "T1_A", "onStepStart": "x = 1;"},
              {"remove": ["T1_B"]},
              {"add": ["S2b"], "turn": "1", "step": 2}
            ]}]}
            """));
        Mod(sm, "2-b", M("b"), ("_GameFlow.json", """
            {"items": [{"StoryPack": "StoryPack_X", "$patch": true, "$steps": [
              {"add": ["B3"], "turn": 1, "step": 3},
              {"add": ["BN2"], "turn": 1, "newStep": 2},
              {"add": ["W"], "with": "T1_C"},
              {"add": ["T2X"], "with": "T2_A", "turn": 2}
            ]}]}
            """));
        var (db, recs, _) = Load(sm);
        var s1 = Sched(db, 1);
        Ok(s1 == "N1 | BF | T1_A | AF | BN2 | S2,S2b | N3 | T1_C,W,B3 | END", "turn 1: " + s1);
        Ok(Sched(db, 2) == "T2_A,T2X", "turn 2 (T1_B removed from every turn, anchor limited to turn 2): " + Sched(db, 2));
        Ok(recs.All(r => r.NotPlaced.Count == 0), "all placed: " + string.Join(" | ", recs.SelectMany(r => r.NotPlaced)));
        Ok(!db.T["_GameFlow"].Contains(GameFlowOps.Marker), "step markers removed after merging");
        Ok(Items(db, "_GameFlow")[0]!["Turns"]![0]!["Steps"]![1]!["OnStepStartInstruction"]!.GetValue<string>() == "x = 1;", "onStepStart kept");
        Ok(Items(db, "_GameFlow")[0]!["Turns"]![0]!["id"]!.GetValue<string>() == "t1", "turn fields kept");

        Case("$steps: errors are reported, nothing else breaks");
        sm = NewStoryMods("steps2");
        Mod(sm, "m", M("m"), ("_GameFlow.json", """
            {"items": [{"StoryPack": "StoryPack_X", "$patch": true, "$steps": [
              {"add": ["A"], "with": "Nope"},
              {"add": ["A"], "with": "t1_a"},
              {"add": ["A"], "turn": 9, "step": 1},
              {"add": ["A"], "turn": 1, "step": 4},
              {"add": ["A"], "turn": 1, "newStep": 5},
              {"add": ["A"], "turn": 1, "step": 0},
              {"add": ["A"], "before": "T1_A", "after": "T1_A"},
              {"add": ["A"], "turn": 1},
              {"add": 5, "turn": 1, "step": 1},
              {"remove": ["Ghost"]},
              "not an object",
              {"add": ["OK"], "turn": 1, "step": 3}
            ]}, {"StoryPack": "StoryPack_Missing", "$patch": true, "$steps": [{"add": ["Z"], "turn": 1, "step": 1}]}]}
            """));
        (db, recs, _) = Load(sm);
        var rec = recs.Single();
        Ok(rec.Error == null && rec.Placed.Count == 1 && rec.NotPlaced.Count == 11, $"1 placed, 11 not: {rec.Placed.Count}/{rec.NotPlaced.Count}");
        Ok(rec.NotPlaced.Any(x => x.Contains("did you mean 'T1_A'")), "anchor case hint");
        Ok(rec.NotPlaced.Any(x => x.Contains("only one of")), "before + after refused");
        Ok(rec.Missing.Contains("StoryPack_Missing"), "unknown story pack reported");
        Ok(Sched(db, 1) == "T1_A | T1_B | T1_C,OK", "schedule: " + Sched(db, 1));
    }


    static void Turns()
    {
        Case("$turns: new chapters after a turn, cards, scenes placed in a chapter");
        var sm = NewStoryMods("turns1");
        Mod(sm, "1-a", M("a"), ("_GameFlow.json", """
            {"items": [{"StoryPack": "StoryPack_X", "$patch": true,
              "$turns": [
                {"newTurn": "A_Chapter", "after": 1, "title": "Weeks Later<br>The Strike", "image": "mod:a/card", "onStart": "Set.A = true;", "steps": 2},
                {"card": 2, "title": "Turn Two"}
              ],
              "$steps": [
                {"add": ["CA1"], "turn": "A_Chapter", "step": 1},
                {"add": ["CA2"], "turn": "A_Chapter", "step": 2},
                {"add": ["END1"], "turn": 1, "newStep": 4},
                {"add": ["CA0"], "turn": "A_Chapter", "newStep": 1},
                {"add": ["CA3"], "turn": "A_Chapter", "newStep": 3}
              ]}]}
            """));
        Mod(sm, "2-b", M("b"), ("_GameFlow.json", """
            {"items": [{"StoryPack": "StoryPack_X", "$patch": true,
              "$turns": [
                {"newTurn": "B_Chapter", "after": 1},
                {"newTurn": "B_Between", "after": "A_Chapter"},
                {"card": 2, "image": "mod:b/two"},
                {"card": "A_Chapter", "title": "Renamed by b"}
              ],
              "$steps": [
                {"add": ["CB"], "turn": "B_Chapter", "step": 1},
                {"add": ["CBB"], "turn": "B_Between", "step": 1},
                {"add": ["CA2b"], "turn": "A_Chapter", "step": 2},
                {"add": ["END2"], "turn": 1, "newStep": 4},
                {"add": ["W"], "with": "CA1"},
                {"add": ["AF"], "after": "CA3"}
              ]}]}
            """));
        var (db, recs, _) = Load(sm);
        var s1 = Sched(db, 1);
        Ok(s1 == "T1_A | T1_B | T1_C | END1 | END2 | CA0 | CA1,W | CA2,CA2b | CA3 | AF | CBB | CB", "turn 1: " + s1);
        Ok(recs.All(r => r.NotPlaced.Count == 0), "all placed: " + string.Join(" | ", recs.SelectMany(r => r.NotPlaced)));
        var flow = Items(db, "_GameFlow")[0]!;
        Ok(flow["Turns"]![1]!["TransitionTitle"]!.GetValue<string>() == "Turn Two" && flow["Turns"]![1]!["TransitionImage"]!.GetValue<string>() == "mod:b/two", "turn 2's card: title from a, picture from b");
        Ok(recs.Any(r => r.ModId == "b" && r.Notes.Any(n => n.Contains("changed by mod 'a'"))), "a second mod changing the same card is noted");
        Ok(!db.T["_GameFlow"].Contains("$modkit"), "no markers left: " + (db.T["_GameFlow"].Contains("$modkit") ? db.T["_GameFlow"] : ""));
        var ch = GameFlowOps.Chapters.OrderBy(c => c.Step).ToList();
        Ok(ch.Count == 3, "three chapters noted: " + ch.Count);
        var a = ch.FirstOrDefault(c => c.Name == "A_Chapter");
        Ok(a != null && a.Pack == "StoryPack_X" && a.Turn == 1 && a.Step == 6 && a.Title == "Renamed by b" && a.Image == "mod:a/card" && a.Mod == "a",
            $"A_Chapter begins at turn 1 step 6 (the step b put before its own first) with its card: {a}");
        Ok(flow["Turns"]![0]!["Steps"]![5]!["OnStepStartInstruction"]!.GetValue<string>() == "Set.A = true;" && flow["Turns"]![0]!["Steps"]![6]!["OnStepStartInstruction"]!.GetValue<string>() == "",
            "the chapter's start instruction runs at its first step");
        Ok(ch.Any(c => c.Name == "B_Between" && c.Step == 11) && ch.Any(c => c.Name == "B_Chapter" && c.Step == 12), "B_Between right after A_Chapter, B_Chapter after the turn's end: " + string.Join("; ", ch));
        Ok(Sched(db, 2) == "T2_A,T1_B", "turn 2 untouched: " + Sched(db, 2));

        Case("$turns: errors are reported");
        sm = NewStoryMods("turns2");
        Mod(sm, "1-a", M("a"), ("_GameFlow.json", """{"items": [{"StoryPack": "StoryPack_X", "$patch": true, "$turns": [{"newTurn": "Same", "after": 2}]}]}"""));
        Mod(sm, "2-b", M("b"), ("_GameFlow.json", """
            {"items": [{"StoryPack": "StoryPack_X", "$patch": true,
              "$turns": [
                {"newTurn": "Same", "after": 1},
                {"newTurn": "X", "after": 9},
                {"newTurn": "Y"},
                {"newTurn": "5", "after": 1},
                {"newTurn": "Z", "after": "Ghost"},
                {"card": 3, "title": "x"},
                {"card": 1},
                {"card": "Nope", "title": "x"},
                {"newTurn": "Q", "card": 1},
                {"newTurn": "S", "after": 1, "steps": 0}
              ],
              "$steps": [{"add": ["A"], "turn": "same", "step": 1}, {"add": ["A"], "turn": "Same", "step": 2}, {"add": ["OK"], "turn": "Same", "step": 1}]}]}
            """));
        (db, recs, _) = Load(sm);
        var rb = recs.Single(r => r.ModId == "b");
        Ok(rb.Placed.Count == 1 && rb.NotPlaced.Count == 12, $"1 placed, 12 not: {rb.Placed.Count}/{rb.NotPlaced.Count}: " + string.Join(" | ", rb.NotPlaced));
        Ok(rb.NotPlaced.Any(x => x.Contains("already in the schedule")), "the same chapter name twice is refused");
        Ok(rb.NotPlaced.Any(x => x.Contains("did you mean 'Same'")), "chapter name case hint");
        Ok(Sched(db, 2) == "T2_A,T1_B | OK", "turn 2 with a's chapter: " + Sched(db, 2));
    }

    /// <summary>Game() with code on its turns and steps: turn 1 step 2 starts with "X.S = 1;", turn 2 has a start
    /// instruction and a condition.</summary>
    static MemDb CodeGame()
    {
        var db = Game();
        db.T["_GameFlow"] = """
            {"items": [{"id": "gf1", "StoryPack": "StoryPack_X", "Turns": [
              {"id": "t1", "Steps": [{"Fragments": ["T1_A"], "OnStepStartInstruction": ""}, {"Fragments": ["T1_B"], "OnStepStartInstruction": "X.S = 1;"}, {"Fragments": ["T1_C"], "OnStepStartInstruction": ""}], "Condition": "", "OnTurnStartInstruction": ""},
              {"id": "t2", "Steps": [{"Fragments": ["T2_A", "T1_B"], "OnStepStartInstruction": ""}], "Condition": "X.Skip == false", "OnTurnStartInstruction": "X.T = 1;"}
            ]}]}
            """;
        return db;
    }

    static void StepCodeCases()
    {
        JsonNode Flow(MemDb db) => Items(db, "_GameFlow")[0]!;
        string StepCode(MemDb db, int t, int st) => Flow(db)["Turns"]![t - 1]!["Steps"]![st - 1]!["OnStepStartInstruction"]!.GetValue<string>();
        string TurnField(MemDb db, int t, string f) => Flow(db)["Turns"]![t - 1]![f]!.GetValue<string>();
        string fS = Fingerprint.Text("X.S = 1;"), fT = Fingerprint.Text("X.T = 1;"), fC = Fingerprint.Text("X.Skip == false"), fE = Fingerprint.Text("");

        Case("$steps code: the game's step and turn instructions and a turn's condition, set or added to, with expect");
        {
            var sm = NewStoryMods("code1");
            Mod(sm, "1-a", M("a"), ("_GameFlow.json", $$"""
                {"items": [{"StoryPack": "StoryPack_X", "$patch": true, "$steps": [
                  {"add": ["N1"], "turn": 1, "newStep": 1},
                  {"code": "stepStart", "turn": 1, "step": 2, "expression": "X.S = 5;", "expect": "{{fS}}"},
                  {"code": "stepStart", "with": "T1_C", "mode": "append", "expression": "X.C = true;"},
                  {"code": "turnStart", "turn": 2, "mode": "append", "expression": "X.U = 2;", "expect": "{{fT}}"},
                  {"code": "turnCondition", "turn": 2, "mode": "or", "expression": "X.Force", "expect": "{{fC}}"},
                  {"code": "turnStart", "turn": 1, "expression": "X.Begin = 1;", "expect": "{{fE}}"}
                ]}]}
                """));
            var (db, recs, _) = Load(sm, CodeGame());
            var rec = recs.Single();
            Ok(rec.NotPlaced.Count == 0 && rec.Placed.Count == 6, "all applied: " + string.Join(" | ", rec.NotPlaced));
            Ok(StepCode(db, 1, 3) == "X.S = 5;" && StepCode(db, 1, 4) == "X.C = true;", "the step's start set; another's added to (a step put before them shifts nothing): " + StepCode(db, 1, 3));
            Ok(TurnField(db, 2, "OnTurnStartInstruction") == "X.T = 1;\nX.U = 2;" && TurnField(db, 2, "Condition") == "(X.Skip == false) || (X.Force)" && TurnField(db, 1, "OnTurnStartInstruction") == "X.Begin = 1;",
                "a turn's start added to and set, its condition combined: " + TurnField(db, 2, "Condition"));
            Ok(!db.T["_GameFlow"].Contains(GameFlowOps.CodeMarker) && !db.T["_GameFlow"].Contains(GameFlowOps.Marker), "markers removed after merging");
            Ok(rec.Placed.Any(p => p.Contains("turn 1 step 3 (the game's step 2): start instruction set")), "the report names the game's step: " + string.Join(" | ", rec.Placed));
        }

        Case("$steps code: a game that changed is noticed; a second mod goes on top and says so; only while a rule holds");
        {
            var sm = NewStoryMods("code2");
            Mod(sm, "1-a", M("a"), ("_GameFlow.json", $$"""
                {"items": [{"StoryPack": "StoryPack_X", "$patch": true, "$steps": [
                  {"code": "turnStart", "turn": 2, "expression": "X.A = 1;", "expect": "{{fT}}"},
                  {"code": "stepStart", "turn": 1, "step": 2, "expression": "X.S = 9;", "expect": "{{Fingerprint.Text("X.S = 2;")}}"},
                  {"code": "turnCondition", "turn": 2, "expression": "", "expect": "{{fC}}", "only": "X.War"}
                ]}]}
                """));
            Mod(sm, "2-b", M("b"), ("_GameFlow.json", $$"""
                {"items": [{"StoryPack": "StoryPack_X", "$patch": true, "$steps": [
                  {"code": "turnStart", "turn": 2, "mode": "append", "expression": "X.B = 1;", "expect": "{{fT}}"}
                ]}]}
                """));
            var (db, recs, _) = Load(sm, CodeGame());
            var ra = recs.Single(r => r.ModId == "a"); var rb = recs.Single(r => r.ModId == "b");
            Ok(ra.NotPlaced.Count == 1 && ra.NotPlaced[0].Contains("the game changed the start instruction of turn 1 step 2") && StepCode(db, 1, 2) == "X.S = 1;", "a changed step instruction is left as it is: " + string.Join(" | ", ra.NotPlaced));
            Ok(TurnField(db, 2, "OnTurnStartInstruction") == "X.A = 1;\nX.B = 1;" && rb.Notes.Any(n => n.Contains("mod 'a'")), "b's append goes on top of a's change (its expect is of the game's code), and says so: " + string.Join(" | ", rb.Notes));
            Ok(TurnField(db, 2, "Condition") == "((X.War) && (true)) || (!(X.War) && (X.Skip == false))", "the condition taken out only while a rule holds: " + TurnField(db, 2, "Condition"));
        }

        Case("$steps code: mistakes are reported");
        {
            var sm = NewStoryMods("code3");
            Mod(sm, "m", M("m"), ("_GameFlow.json", $$"""
                {"items": [{"StoryPack": "StoryPack_X", "$patch": true, "$steps": [
                  {"code": "stepEnd", "turn": 1, "step": 1, "expression": "x", "expect": "{{fE}}"},
                  {"code": "stepStart", "turn": 1, "step": 1, "expression": "x"},
                  {"code": "stepStart", "turn": 1, "step": 9, "expression": "x", "expect": "{{fE}}"},
                  {"code": "turnCondition", "turn": 1, "mode": "append", "expression": "x", "expect": "{{fE}}"},
                  {"code": "turnStart", "turn": 1, "mode": "or", "expression": "x", "expect": "{{fE}}"},
                  {"code": "stepStart", "with": "Nope", "expression": "x", "expect": "{{fE}}"},
                  {"code": "stepStart", "turn": 1, "step": 1, "add": ["Z"], "expression": "x", "expect": "{{fE}}"},
                  {"code": "turnStart", "turn": 7, "expression": "x", "expect": "{{fE}}"},
                  {"code": "turnStart", "turn": 1, "expect": "{{fE}}"},
                  {"code": "stepStart", "turn": 1, "step": 1, "expression": "X.Ok = 1;", "expect": "{{fE}}"}
                ]}]}
                """));
            var (db, recs, _) = Load(sm, CodeGame());
            var rec = recs.Single();
            Ok(rec.Placed.Count == 1 && rec.NotPlaced.Count == 9 && StepCode(db, 1, 1) == "X.Ok = 1;", $"1 applied, 9 not: {rec.Placed.Count}/{rec.NotPlaced.Count}: " + string.Join(" | ", rec.NotPlaced));
        }
    }

    static void FirstStartCases()
    {
        // The game's turn 1 step 1 has its own start code here (Sordland's and Rizia's are empty), and a second pack no
        // mod touches: a new game must run the mods' part alone, and nothing of an untouched pack.
        MemDb G()
        {
            var db = CodeGame();
            db.T["_GameFlow"] = db.T["_GameFlow"].Replace("""{"Fragments": ["T1_A"], "OnStepStartInstruction": ""}""", """{"Fragments": ["T1_A"], "OnStepStartInstruction": "X.G = 1;"}""")
                .Replace("]}]}", """]}, {"id": "gf2", "StoryPack": "StoryPack_Y", "Turns": [{"id": "y1", "Steps": [{"Fragments": ["Y1_A"], "OnStepStartInstruction": "Y.G = 1;"}], "Condition": "", "OnTurnStartInstruction": ""}]}]}""");
            return db;
        }
        string fG = Fingerprint.Text("X.G = 1;");

        Case("$steps code: a new game's turn 1 step 1 start: the mods' part alone is kept for the runtime to run");
        {
            var sm = NewStoryMods("first1");
            Mod(sm, "1-a", M("a"), ("_GameFlow.json", $$"""
                {"items": [{"StoryPack": "StoryPack_X", "$patch": true, "$steps": [
                  {"code": "stepStart", "turn": 1, "step": 1, "mode": "append", "expression": "X.A = 1;", "expect": "{{fG}}"}
                ]}]}
                """));
            Mod(sm, "2-b", M("b"), ("_GameFlow.json", $$"""
                {"items": [{"StoryPack": "StoryPack_X", "$patch": true, "$steps": [
                  {"code": "stepStart", "turn": 1, "step": 1, "expression": "X.B = 2;", "expect": "{{fG}}", "only": "X.War"}
                ]}]}
                """));
            var (db, recs, _) = Load(sm, G());
            var first = Items(db, "_GameFlow")[0]!["Turns"]![0]!["Steps"]![0]!["OnStepStartInstruction"]!.GetValue<string>();
            Ok(recs.All(r => r.NotPlaced.Count == 0) && first == "if X.War then\n  X.B = 2;\nelse\n  X.G = 1;\n  X.A = 1;\nend", "the step's code holds the game's and both mods': " + first);
            var fs = GameFlowOps.FirstStarts;
            Ok(fs.Count == 1 && fs[0].Pack == "StoryPack_X" && fs[0].Code == "if X.War then\n  X.B = 2;\nelse\n  X.A = 1;\nend" && fs[0].By == "a",
                "the new game's part: the mods' code alone, without the game's, and nothing for the pack no mod touched: " + string.Join(" | ", fs.Select(f => $"{f.Pack}/{f.By}: {f.Code}")));
        }

        Case("$steps code: a new game's first step: nothing when no mod changed it; all of a step a mod put first");
        {
            var sm = NewStoryMods("first2");
            Mod(sm, "1-a", M("a"), ("_GameFlow.json", $$"""
                {"items": [{"StoryPack": "StoryPack_X", "$patch": true, "$steps": [
                  {"code": "stepStart", "turn": 1, "step": 2, "mode": "append", "expression": "X.Two = 1;"}
                ]}]}
                """));
            Load(sm, G());
            Ok(GameFlowOps.FirstStarts.Count == 0, "another step's change leaves the first alone: " + GameFlowOps.FirstStarts.Count);
            var sm2 = NewStoryMods("first3");
            Mod(sm2, "1-a", M("a"), ("_GameFlow.json", """
                {"items": [{"StoryPack": "StoryPack_X", "$patch": true, "$steps": [
                  {"add": ["N1"], "turn": 1, "newStep": 1, "onStepStart": "X.N = 1;"}
                ]}]}
                """));
            Load(sm2, G());
            var fs = GameFlowOps.FirstStarts;
            Ok(fs.Count == 1 && fs[0].Code == "X.N = 1;" && fs[0].By == "a mod's new step", "a mod's step put first: all its start code: " + string.Join(" | ", fs.Select(f => $"{f.By}: {f.Code}")));
        }
    }

    static void VariableStartCases()
    {
        Case("a game memory item's starting value: a patch by name, guarded by the game's value");
        var sm = NewStoryMods("varstart");
        Mod(sm, "1-a", M("a"), ("_Variables.json", $$"""
            {"items": [{"name": "Set.B", "$patch": true, "$expect": {"value": "{{Fingerprint.Text("1")}}"}, "value": "7"},
                       {"name": "Set.A", "$patch": true, "$expect": {"value": "{{Fingerprint.Text("True")}}"}, "value": "True"}]}
            """));
        Mod(sm, "2-b", M("b"), ("_Variables.json", $$"""
            {"items": [{"name": "Set.B", "$patch": true, "$expect": {"value": "{{Fingerprint.Text("1")}}"}, "value": "9"}]}
            """));
        var (db, recs, _) = Load(sm);
        var vars = Items(db, "_Variables");
        string Val(string n) => vars.First(v => v!["name"]!.GetValue<string>() == n)!["value"]!.GetValue<string>();
        var ra = recs.Single(r => r.ModId == "a"); var rb = recs.Single(r => r.ModId == "b");
        Ok(ra.Patched.Contains("Set.B") && ra.NotExpected.Any(x => x.StartsWith("Set.A")) && Val("Set.A") == "False", "a fitting patch applies; one whose game value changed is left out: " + string.Join(" | ", ra.NotExpected));
        Ok(Val("Set.B") == "9" && rb.Patched.Contains("Set.B") && rb.Problems.Concat(rb.Notes).Concat(rb.NotExpected).Any(x => x.Contains("'a'")), "a later mod's patch of the same item goes on top and names the earlier mod: " + string.Join(" | ", rb.Problems.Concat(rb.Notes)));
        Ok(vars.Count == 2 && vars.All(v => v!["id"] != null), "no item added, the game's ids kept");
    }

    static void AtomicWrite()
    {
        Case("atomic writes");
        var dir = Path.Combine(_root, "write");
        var path = Path.Combine(dir, "load-report.json");
        Files.WriteAtomic(path, "{\"a\": 1}");
        Files.WriteAtomic(path, "{\"a\": 2, \"t\": \"ı İ\"}");
        Ok(File.ReadAllText(path) == "{\"a\": 2, \"t\": \"ı İ\"}", "second write replaces the first");
        Ok(File.ReadAllBytes(path)[0] == (byte)'{', "no BOM");
        Ok(Directory.GetFiles(dir).Length == 1, "no temporary file left");
        if (!OperatingSystem.IsWindows() && Environment.UserName != "root")
        {
            var ro = Path.Combine(_root, "readonly");
            Directory.CreateDirectory(ro);
            Chmod("555", ro);
            bool threw = false;
            try { Files.WriteAtomic(Path.Combine(ro, "x.json"), "{}"); } catch (Exception e) when (e is IOException or UnauthorizedAccessException) { threw = true; }
            Ok(threw, "a read-only folder throws an IO error for the caller to catch (no crash, no partial file)");
            Ok(Directory.GetFiles(ro).Length == 0, "nothing left in the read-only folder");
            Chmod("755", ro);
        }
    }

    // ---- Conversation edits on a small made-up graph ----

    const string P = "FlowDialogueFragment";
    static string FpLine(string speaker, string text, string menu = "") => Fingerprint.Node(P, speaker, text, menu, "");

    /// <summary>Top / X / A (the conversation Conv_A, story StoryPack_X) and Top / X / B, which has a jump into A.
    /// A: L1 (start) → L2 → menu [O1 "Yes", C1(Set.A) → O2 "No"]; O1 → L3 → L5; O2 → L4 → L5; L5 ends A.</summary>
    /// <param name="sharedMenu">Also L6 "Again?" (a start), a second menu that lists the same options in the other
    /// order, O2 straight and O1: as when two paths (someone present or not) lead to the same answers.</param>
    static MemDb Graph(bool sharedMenu = false)
    {
        string Line(string id, string sp, string text, string outs, string extra = "", string parent = "0xA0", int y = 0) =>
            $$"""{"Id": "{{id}}", "Parent": "{{parent}}", "Text": "{{text}}", "MenuText": "", "StageDirections": "", "Speaker": "{{sp}}", "Position": {"x": 10, "y": {{y}}}, "OutputPins": [{"NextNodeIds": [{{outs}}]}]{{extra}}}""";
        var db = Game();
        db.T["CharacterData"] = """
            {"items": [
              {"Id": "0xC1", "NameInDatabase": "Player_X", "StoryPacks": ["StoryPack_X"], "CharacterProperties": {"IsPlayer": true}},
              {"Id": "0xC2", "NameInDatabase": "Player_X_Italic", "StoryPacks": ["StoryPack_X"], "CharacterProperties": {"IsPlayer": true}},
              {"Id": "0xC3", "NameInDatabase": "Player_Y", "StoryPacks": ["StoryPack_Y"], "CharacterProperties": {"IsPlayer": true}},
              {"Id": "0xC4", "NameInDatabase": "Minister", "StoryPacks": [], "CharacterProperties": {"IsPlayer": false}}
            ]}
            """;
        db.T["FlowDialogueData"] = """
            {"items": [
              {"Id": "0xT0", "Parent": "", "DisplayName": "Top", "OutputPins": []},
              {"Id": "0xX0", "Parent": "0xT0", "DisplayName": "X", "OutputPins": []},
              {"Id": "0xA0", "Parent": "0xX0", "DisplayName": "A", "OutputPins": []},
              {"Id": "0xB0", "Parent": "0xX0", "DisplayName": "B", "OutputPins": []}
            ]}
            """;
        db.T["FlowDialogueFragmentData"] = "{\"items\": [" + string.Join(",\n",
            Line("0xL1", "0xC4", "Hello", "\"0xL2\"", ", \"IsStartNode\": true"),
            Line("0xL2", "0xC4", "Question?", "\"0xO1\", \"0xK1\""),
            Line("0xO1", "0xC1", "Yes", "\"0xL3\"", y: 100),
            Line("0xO2", "0xC1", "No", "\"0xL4\"", y: 200),
            Line("0xL3", "0xC4", "Good", "\"0xL5\""),
            Line("0xL4", "0xC4", "Bad", "\"0xL5\""),
            Line("0xL5", "0xC4", "Bye", "", ", \"IsExitNode\": true"),
            Line("0xM1", "0xC4", "Elsewhere", "\"0xJ1\"", ", \"IsStartNode\": true", parent: "0xB0"))
            + (sharedMenu ? ",\n" + Line("0xL6", "0xC4", "Again?", "\"0xO2\", \"0xO1\"", ", \"IsStartNode\": true") : "") + "]}";
        db.T["FlowConditionData"] = """{"items": [{"Id": "0xK1", "Parent": "0xA0", "Expression": "Set.A", "OutputPins": [{"NextNodeIds": ["0xO2"]}, {"NextNodeIds": []}]}]}""";
        db.T["FlowJumpData"] = """{"items": [{"Id": "0xJ1", "Parent": "0xB0", "Target": "0xL3", "OutputPins": []}]}""";
        db.T["FlowInstructionData"] = """{"items": []}""";
        db.T["FlowHubData"] = """{"items": []}""";
        db.T["FlowFragmentData"] = """{"items": []}""";
        db.T["ConversationData"] = """{"items": [{"Id": "0x01", "NameInDatabase": "Conv_A", "StoryPacks": ["StoryPack_X"], "ConversationProperties": {"Title": "A", "Dialogue": "X/A"}}]}""";
        return db;
    }

    static string EditFile(params string[] edits) => "{\"items\": [" + string.Join(",\n", edits) + "]}";
    static string Edit(string id, string op, string anchor, string expect, string rest = "") =>
        $$"""{"id": "{{id}}", "op": "{{op}}", "conversation": "Conv_A", "anchor": "{{anchor}}", "expect": "{{expect}}"{{rest}}}""";
    static JsonObject Node(MemDb db, string id)
    {
        foreach (var f in FlowItems.NodeFiles)
            if (db.T.TryGetValue(f, out var t))
                foreach (var it in JsonNode.Parse(t)!["items"]!.AsArray().OfType<JsonObject>())
                    if (it["Id"]?.GetValue<string>() == id) { it["$file"] = f; return it; }
        return null;
    }
    static List<string> Out(MemDb db, string id, int pin = 0) =>
        Node(db, id)?["OutputPins"]?[pin]?["NextNodeIds"]?.AsArray().Select(x => x!.GetValue<string>()).ToList() ?? new();
    static string Outs(MemDb db, string id, int pin = 0) => string.Join(",", Out(db, id, pin));
    static (MemDb db, MergeRecord rec, List<MergeRecord> recs) RunEdits(string name, params (string mod, string file)[] mods) =>
        RunEditsOn(Graph(), name, mods);
    static (MemDb db, MergeRecord rec, List<MergeRecord> recs) RunEditsOn(MemDb graph, string name, params (string mod, string file)[] mods)
    {
        var sm = NewStoryMods(name);
        int n = 0;
        foreach (var (mod, file) in mods) Mod(sm, $"{++n:00}_{mod}", M(mod), ("_ConversationEdits.json", file));
        var (db, recs, problems) = Load(sm, graph);
        foreach (var p in problems) Console.WriteLine("  problem: " + p.Message);
        return (db, recs.LastOrDefault(), recs);
    }
    static string L(string sp, string text, string outs, string id) =>
        $$"""{"$type": "FlowDialogueFragment", "Id": "{{id}}", "Speaker": "{{sp}}", "Text": "{{text}}", "OutputPins": [{"NextNodeIds": [{{outs}}]}]}""";
    static string Cond(string id, string expr, string yes, string no) =>
        $$"""{"$type": "FlowCondition", "Id": "{{id}}", "Expression": "{{expr}}", "OutputPins": [{"NextNodeIds": [{{yes}}]}, {"NextNodeIds": [{{no}}]}]}""";

    /// <summary>"move": a line, an answer or changes of the game play somewhere else (Story Kit 0.7.0).</summary>
    static void MoveCases()
    {
        string F(string id) => id switch { "0xL1" => FpLine("0xC4", "Hello"), "0xL2" => FpLine("0xC4", "Question?"), "0xL3" => FpLine("0xC4", "Good"), "0xL4" => FpLine("0xC4", "Bad"),
            "0xL5" => FpLine("0xC4", "Bye"), "0xO1" => FpLine("0xC1", "Yes"), "0xO2" => FpLine("0xC1", "No"), "0xM1" => FpLine("0xC4", "Elsewhere"), _ => "" };
        string Mv(string x, string place, string to, string rest = "", string expect = null) => Edit($"mv-{x}-{place}-{to}", "move", x, F(x),
            $$""", "place": "{{place}}", "to": {"id": "{{to}}", "expect": "{{expect ?? F(to)}}"}, "ids": ["0xH1{{x}}", "0xH2{{x}}", "0xH3{{x}}"]{{rest}}""");
        string Links(MemDb db) => string.Join(" ", new[] { "0xL1", "0xL2", "0xO1", "0xO2", "0xL3", "0xL4", "0xL5" }.Select(i => i[2..] + ">" + Outs(db, i).Replace("0x", "")));
        void Eq(string want, string got, string what) => Ok(want == got, $"{what}: {got}" + (want == got ? "" : $" (expected {want})"));
        bool Flag(MemDb db, string id, string f) => Node(db, id)?[f]?.GetValue<bool>() == true;
        string Line(string id, string sp, string text, string outs, string extra = "", string parent = "0xA0", int x = 10) =>
            $$"""{"Id": "{{id}}", "Parent": "{{parent}}", "Text": "{{text}}", "MenuText": "", "StageDirections": "", "Speaker": "{{sp}}", "Position": {"x": {{x}}, "y": 0}, "OutputPins": [{"NextNodeIds": [{{outs}}]}]{{extra}}}""";
        EditResult Res(MergeRecord r) => r.Edits.Last();

        Case("move: a line after another, and what jumped to it goes on");
        {
            var (db, rec, _) = RunEdits("mv-after", ("m1", EditFile(Mv("0xL3", "after", "0xO2"))));
            Ok(Res(rec).Applied, "applied: " + Res(rec).Reason);
            Eq("L1>L2 L2>O1,K1 O1>L5 O2>L3 L3>L4 L4>L5 L5>", Links(db), "links");
            Eq("0xL5", Node(db, "0xJ1")!["Target"]!.GetValue<string>(), "the jump goes on at what followed it");
        }
        Case("move: a line before a place where ways meet");
        {
            var (db, rec, _) = RunEdits("mv-before", ("m1", EditFile(Mv("0xL3", "before", "0xL5"))));
            Eq("L1>L2 L2>O1,K1 O1>L3 O2>L4 L3>L5 L4>L3 L5>", Links(db), "links " + Res(rec).Reason);
        }
        Case("move: the first line, and the last");
        {
            var (db, rec, _) = RunEdits("mv-first", ("m1", EditFile(Mv("0xL1", "after", "0xL5"))));
            Eq("L1> L2>O1,K1 O1>L3 O2>L4 L3>L5 L4>L5 L5>L1", Links(db), "links " + Res(rec).Reason);
            Ok(Flag(db, "0xL1", "IsExitNode") && !Flag(db, "0xL5", "IsExitNode"), "it ends the conversation now");
            Ok(!Flag(db, "0xL1", "IsStartNode") && Flag(db, "0xH10xL1", "IsStartNode"), "a hub starts in its place");
            Eq("0xL2", Outs(db, "0xH10xL1"), "the hub goes on");
            (db, rec, _) = RunEdits("mv-last", ("m1", EditFile(Mv("0xL5", "before", "0xL1"))));
            Eq("L1>L2 L2>O1,K1 O1>L3 O2>L4 L3> L4> L5>L1", Links(db), "links " + Res(rec).Reason);
            Ok(Flag(db, "0xL5", "IsStartNode") && !Flag(db, "0xL1", "IsStartNode") && !Flag(db, "0xL5", "IsExitNode"), "it starts the conversation");
        }
        Case("move: into another part of the conversation");
        {
            var g = Graph();
            g.T["FlowFragmentData"] = """{"items": [{"Id": "0xF1", "Parent": "0xA0", "OutputPins": [{"NextNodeIds": []}]}]}""";
            g.T["FlowDialogueFragmentData"] = g.T["FlowDialogueFragmentData"].Replace("\"items\": [", "\"items\": [" + Line("0xI1", "0xC4", "Inside", "", ", \"IsStartNode\": true", parent: "0xF1") + ",\n");
            var (db, rec, _) = RunEditsOn(g, "mv-box", ("m1", EditFile(Mv("0xL4", "after", "0xI1", expect: FpLine("0xC4", "Inside")))));
            Eq("0xF1", Node(db, "0xL4")!["Parent"]!.GetValue<string>(), "its part " + Res(rec).Reason);
            Eq("0xL4", Outs(db, "0xI1"), "after the line there"); Eq("", Outs(db, "0xL4"), "and out of the part"); Eq("0xL5", Outs(db, "0xO2"), "its old place");
            var no = RunEdits("mv-otherconv", ("m1", EditFile(Mv("0xL4", "after", "0xM1")))).rec;
            Ok(!Res(no).Applied && Res(no).Reason.Contains("not part of"), "not into another conversation: " + Res(no).Reason);
        }
        Case("move: answers change order, and menus");
        {
            var (db, rec, _) = RunEdits("mv-answer", ("m1", EditFile(Mv("0xO2", "before", "0xO1"))));
            Eq("", Res(rec).Reason, "reason");
            Eq("0xO1,0xK1,0xO2", Outs(db, "0xL2"), "into the other's menu"); Eq("", Outs(db, "0xK1"), "out from under its rule");
            Ok(Node(db, "0xO2")!["Position"]!["y"]!.GetValue<double>() < 100, "above the other");
            Eq("0xL4", Outs(db, "0xO2"), "what follows it goes with it");
        }
        Case("move: only while a rule holds");
        {
            var (db, rec, _) = RunEdits("mv-only", ("m1", EditFile(Mv("0xL3", "before", "0xL5", ", \"only\": \"Set.War\""))));
            Eq("", Res(rec).Reason, "reason");
            Eq("0xH10xL3", Outs(db, "0xO1"), "its old place asks the rule");
            Eq("0xH20xL3|0xL3", Outs(db, "0xH10xL3") + "|" + Outs(db, "0xH10xL3", 1), "old place: on, or the line");
            Eq("0xL3|0xL5", Outs(db, "0xH20xL3") + "|" + Outs(db, "0xH20xL3", 1), "new place: the line, or on");
            Eq("0xL5|0xH20xL3", Outs(db, "0xH30xL3") + "|" + Outs(db, "0xH30xL3", 1).Replace("0xL5", "0xH20xL3"), "after it"); Eq("0xH30xL3", Outs(db, "0xL3"), "the line asks it too");
            Eq("0xH20xL3", Outs(db, "0xL4"), "the other way in"); Eq("Set.War", Node(db, "0xH20xL3")!["Expression"]!.GetValue<string>(), "the rule");
        }
        Case("move: what doesn't fit changes nothing");
        {
            void No(string name, string edit, string why)
            {
                var g = Graph(); var was = string.Concat(g.T.OrderBy(t => t.Key).Select(t => t.Value));
                var (db, rec, _) = RunEditsOn(g, name, ("m1", EditFile(edit)));
                Ok(!Res(rec).Applied && Res(rec).Reason.Contains(why), $"{name}: {Res(rec).Reason}");
                Eq("L1>L2 L2>O1,K1 O1>L3 O2>L4 L3>L5 L4>L5 L5>", Links(db), name + " links");
            }
            No("mv-no-self", Mv("0xL3", "after", "0xL3"), "next to itself");
            No("mv-no-line-option", Mv("0xL3", "before", "0xO1"), "before one answer");
            No("mv-no-option-line", Mv("0xO1", "after", "0xL3"), "beside another answer");
            No("mv-no-only", Mv("0xO1", "after", "0xO2", ", \"only\": \"Set.War\""), "only while a rule");
            No("mv-no-changed", Mv("0xL3", "after", "0xL4", expect: "deadbeef"), "since the edit was written");
            No("mv-no-last-answer", Mv("0xO2", "after", "0xO1").Replace("\"conversation\": \"Conv_A\"", "\"conversation\": \"Conv_Z\""), "no conversation");
            No("mv-no-only-answer", Mv("0xO1", "after", "0xO2"), "the only answer there");
            No("mv-no-ids", Mv("0xL3", "after", "0xL4").Replace("0xH3", "0xH1"), "three ids");
        }
        Case("a cut link pins the one start the game would pick");
        {
            var g = Graph();
            g.T["FlowDialogueFragmentData"] = g.T["FlowDialogueFragmentData"].Replace(", \"IsStartNode\": true", "").Replace("\"items\": [", "\"items\": [" + Line("0xZ9", "0xC4", "Orphan", "", x: 900) + ",\n");
            var (db, rec, _) = RunEditsOn(g, "mv-pin", ("m1", EditFile(Mv("0xL3", "after", "0xO2"))));
            Ok(Flag(db, "0xL1", "IsStartNode"), "the leftmost starts " + Res(rec).Reason); Ok(!Flag(db, "0xZ9", "IsStartNode"), "the orphan doesn't");
        }
    }

    /// <summary>A .glb of one triangle facing +Z with a picture's UVs, a sun, a camera and a movement.</summary>
    static byte[] SmallGlb(Func<string, string> change = null)
    {
        var f = new float[] { 0, 0, 0, 1, 0, 0, 0, 1, 0, /*uv*/ 0, 1, 1, 1, 0, 0, /*times*/ 0, 2, /*turns*/ 0, 0, 0, 1, 0, 0.70710678f, 0, 0.70710678f };
        var bin = new byte[f.Length * 4]; Buffer.BlockCopy(f, 0, bin, 0, bin.Length);
        var json = """
        {"asset":{"version":"2.0"},"extensionsUsed":["KHR_lights_punctual"],"extensionsRequired":["KHR_lights_punctual"],"buffers":[{"byteLength":100}],
         "bufferViews":[{"buffer":0,"byteLength":36},{"buffer":0,"byteOffset":36,"byteLength":24},{"buffer":0,"byteOffset":60,"byteLength":8},{"buffer":0,"byteOffset":68,"byteLength":32}],
         "accessors":[{"bufferView":0,"componentType":5126,"count":3,"type":"VEC3"},{"bufferView":1,"componentType":5126,"count":3,"type":"VEC2"},{"bufferView":2,"componentType":5126,"count":2,"type":"SCALAR"},{"bufferView":3,"componentType":5126,"count":2,"type":"VEC4"}],
         "materials":[{"name":"Paint","pbrMetallicRoughness":{"baseColorFactor":[1,0,0,0.5],"metallicFactor":0},"alphaMode":"BLEND"}],
         "meshes":[{"primitives":[{"attributes":{"POSITION":0,"TEXCOORD_0":1},"material":0}]}],"cameras":[{"type":"perspective","perspective":{"yfov":0.5,"aspectRatio":2}}],
         "extensions":{"KHR_lights_punctual":{"lights":[{"type":"directional","intensity":3}]}},
         "nodes":[{"name":"Box","translation":[1,2,3],"children":[1]},{"name":"Lid","mesh":0},{"name":"Eye","camera":0},{"name":"Sun","extensions":{"KHR_lights_punctual":{"light":0}}}],
         "animations":[{"name":"Open","channels":[{"sampler":0,"target":{"node":1,"path":"rotation"}}],"samplers":[{"input":2,"output":3}]}]}
        """;
        if (change != null) json = change(json);
        var j = Encoding.UTF8.GetBytes(json.PadRight((Encoding.UTF8.GetByteCount(json) + 3) / 4 * 4));
        using var m = new MemoryStream(); using var w = new BinaryWriter(m);
        w.Write(0x46546C67); w.Write(2); w.Write(28 + j.Length + bin.Length); w.Write(j.Length); w.Write(0x4E4F534A); w.Write(j); w.Write(bin.Length); w.Write(0x004E4942); w.Write(bin); w.Flush(); return m.ToArray();
    }

    static void Scene3DCases()
    {
        static bool Near(System.Numerics.Vector3 a, float x, float y, float z) => (a - new System.Numerics.Vector3(x, y, z)).Length() < 1e-4f;
        Case("3D scene file: read into the game's directions");
        {
            var g = Glb.Read(SmallGlb());
            Ok(g.Problems.Count == 0 && g.TriangleCount == 1, "clean: " + string.Join("; ", g.Problems));
            Ok(Near(g.Nodes[0].At, -1, 2, 3) && g.Nodes[1].Parent == 0 && g.Nodes[0].Parent == -1, "places, X mirrored; what is in what");
            var p = g.Models[0].Parts[0];
            Ok(Near(p.Points[1], -1, 0, 0) && Near(p.Normals[0], 0, 0, 1), $"faces the way it did: {p.Normals[0]}");
            Ok(p.Uv[0].Y == 0 && p.Uv[2].Y == 1, "pictures the right way up");
            Ok(p.Hit(new(-.2f, .2f, 5), new(0, 0, -1), out var far) && Math.Abs(far - 5) < 1e-4f && !p.Hit(new(.2f, .2f, 5), new(0, 0, -1), out _) && !p.Hit(new(-.2f, .2f, 5), new(0, 0, 1), out _), "a click meets it, and only it");
            Ok(g.Materials[0].Alpha == Glb.Alpha.Blend && g.Materials[0].Metal == 0 && g.Lights[0].Kind == Glb.LightKind.Sun && Math.Abs(g.Cameras[0].Height - 28.6479f) < .01f, "material, light, camera");
            var two = Glb.Read(SmallGlb(j => j.Replace("\"alphaMode\"", "\"doubleSided\":true,\"alphaMode\""))).Models[0].Parts[0];
            Ok(two.Triangles.Length == 6 && Near(two.Normals[3], 0, 0, -1), "a thin sheet marked two-sided gets a back");
            var k = g.Clips[0].Tracks[0]; var mid = Glb.Clip.At(k, 1); var end = Glb.Clip.At(k, 9);
            Ok(g.Clips[0].Length == 2 && Math.Abs(mid.Y + .38268f) < 1e-3f && Math.Abs(end.Y + .70711f) < 1e-3f, $"half way and at the end, turned the mirrored way: {mid} {end}");
        }
        Case("3D scene file: one that can't be used says what to do");
        {
            void No(byte[] d, string why) { try { Glb.Read(d); Ok(false, "read: " + why); } catch (FormatException e) { Ok(e.Message.Contains(why), e.Message); } }
            No(Encoding.UTF8.GetBytes("BLENDER-v500 and more and more"), "is not a .glb file");
            No(SmallGlb()[..^40], "cut short");
            No(SmallGlb(j => j.Replace("\"extensionsRequired\":[", "\"extensionsRequired\":[\"KHR_draco_mesh_compression\",")), "Compression switched off");
            No(SmallGlb(j => j.Replace("\"byteLength\":100", "\"byteLength\":100,\"uri\":\"desk.bin\"")), "one .glb file");
            No(SmallGlb(j => j.Replace("\"count\":3,\"type\":\"VEC3\"", "\"count\":900,\"type\":\"VEC3\"")), "cut short");
            No(SmallGlb(j => j.Replace("\"name\":\"Lid\"", "\"name\":\"Lid\",\"children\":[0]")), "inside itself");
            No(SmallGlb(j => j.Replace("\"mesh\":0", "\"mesh\":0,\"skin\":0")), "doesn't hold together");
        }
        Case("3D scene file: a model held by bones bends with them");
        {
            // The triangle hangs on two bones, Box and Eye: its picture's numbers serve as weights (0 1, 1 1, 0 0: all on the second, half and half, on the first).
            var g = Glb.Read(SmallGlb(j => j.Replace("\"mesh\":0}", "\"mesh\":0,\"skin\":0}").Replace("\"POSITION\":0,", "\"POSITION\":0,\"JOINTS_0\":4,\"WEIGHTS_0\":5,").Replace("\"materials\":", "\"skins\":[{\"joints\":[0,2]}],\"materials\":")
                .Replace("\"count\":2,\"type\":\"VEC4\"}]", "\"count\":2,\"type\":\"VEC4\"},{\"componentType\":5121,\"count\":3,\"type\":\"VEC4\"},{\"componentType\":5126,\"count\":3,\"type\":\"VEC4\"}]")));
            var p = g.Models[0].Parts[0]; Ok(g.Nodes[1].Skin == 0 && g.Skins[0].Bones.SequenceEqual(new[] { 0, 2 }) && p.Joints.Length == 12 && p.Weights[0] == System.Numerics.Vector4.UnitX, "bones and weights are read: " + string.Join("; ", g.Problems));
            p.Joints[1] = p.Joints[5] = p.Joints[9] = 1; p.Weights = new System.Numerics.Vector4[] { new(1, 0, 0, 0), new(.5f, .5f, 0, 0), new(0, 1, 0, 0) };
            var at = new System.Numerics.Vector3[3]; var no = new System.Numerics.Vector3[3]; var up = System.Numerics.Matrix4x4.CreateTranslation(0, 2, 0); var turned = System.Numerics.Matrix4x4.CreateRotationY(MathF.PI / 2);
            Bent.Bend(p, new[] { up, turned }, at, no, null); Ok(Near(at[0], 0, 2, 0) && Near(at[1], -.5f, 1, .5f) && Near(at[2], 0, 1, 0) && Near(no[2], 1, 0, 0), $"each point goes with its bones: {at[0]} {at[1]} {at[2]}, {no[2]}");
        }
        Case("3D scenes: an arm reaches");
        {
            var q = System.Numerics.Quaternion.CreateFromYawPitchRoll(.3f, .7f, -.4f); System.Numerics.Vector3 s = new(.2f, .5f, .6f), e = new(.25f, .25f, .45f), w = new(.2f, .35f, .2f); var limb = new Limb(s, e, w, q, q); float up = (e - s).Length(), low = (w - e).Length();
            var made = limb.To(w); Ok(Near(made.Elbow, e.X, e.Y, e.Z) && Math.Abs(System.Numerics.Quaternion.Dot(made.Upper, q)) > .9999f && Math.Abs(System.Numerics.Quaternion.Dot(made.Lower, q)) > .9999f, $"as it was made when the hand is where it was made: {made}");
            var chance = new Random(5); bool holds = true, turns = true; float leant = 0, longest = 0;
            for (int i = 0; i < 400; i++)
            {
                var to = new System.Numerics.Vector3((float)chance.NextDouble() - .5f, (float)chance.NextDouble() * .5f, (float)chance.NextDouble() * 1.2f - .7f); var b = limb.To(to);
                holds &= Math.Abs((b.Elbow - b.Shoulder).Length() - up) < 1e-3f && Math.Abs((to - b.Elbow).Length() - low) < 1e-3f; leant = Math.Max(leant, (b.Shoulder - s).Length()); longest = Math.Max(longest, (to - b.Shoulder).Length() / (up + low));
                // the bone's own direction, as made, is where the turn takes it
                var back = System.Numerics.Quaternion.Inverse(q); turns &= (System.Numerics.Vector3.Transform(System.Numerics.Vector3.Transform(e - s, back), b.Upper) - (b.Elbow - b.Shoulder)).Length() < 1e-3f && (System.Numerics.Vector3.Transform(System.Numerics.Vector3.Transform(w - e, back), b.Lower) - (to - b.Elbow)).Length() < 1e-3f;
            }
            Ok(holds, "the bones keep their length wherever it reaches"); Ok(turns, "and are turned along it"); Ok(leant > .2f && limb.To(new(.2f, .3f, .4f)).Shoulder == s, "it leans only for what is far");
            Ok(longest is > .8f and < .9f, $"the elbow is never straight: at most {longest:0.00} of its length");
            var over = new Limb(new(0, .42f, 0), new(-.1f, .2f, -.12f), new(0, .15f, -.36f), q, q); bool clear = true, steady = true; System.Numerics.Vector3? last = null;
            for (int i = 0; i <= 200; i++) { var to = new System.Numerics.Vector3(-.2f + i * .002f, .12f, -.3f - i * .0025f); var b = over.To(to); clear &= b.Elbow.Y > to.Y - .01f; steady &= last is not { } l || (l - b.Elbow).Length() < .02f; last = b.Elbow; }
            Ok(clear, "reaching down over a table, the elbow stays over the hand"); Ok(steady, "and doesn't jump on the way"); Ok(over.To(new(0, .5f, -.25f)).Elbow.Y < .4f, "for a hand held up it hangs");
            // whoever it belongs to walks round the table: the same reach, seen from the other side
            var about = System.Numerics.Quaternion.CreateFromAxisAngle(System.Numerics.Vector3.UnitY, 2.1f); var o = new Limb.Owner(new(.2f, 0, .6f), q, new(-.7f, .1f, .3f), about * q); var target = new System.Numerics.Vector3(.1f, .2f, .1f);
            var here = limb.To(target); var there = limb.To(o.Out(target), o); Ok((there.Elbow - o.Out(here.Elbow)).Length() < 1e-4f && (there.Shoulder - o.Out(here.Shoulder)).Length() < 1e-4f && (o.Back(o.Out(target)) - target).Length() < 1e-5f && Math.Abs(System.Numerics.Quaternion.Dot(there.Lower, about * here.Lower)) > .9999f, $"it goes along with its owner: {there}");
            var still = limb.To(target, Limb.Owner.Still); Ok((still.Elbow - here.Elbow).Length() < 1e-6f && (still.Shoulder - here.Shoulder).Length() < 1e-6f && Math.Abs(System.Numerics.Quaternion.Dot(still.Upper, here.Upper)) > .99999f, "and is as before when nobody moved");
            var way = Enumerable.Range(0, 101).Select(i => Limb.Way(default, new(.3f, 0, 0), .1f, i / 100f)).ToList(); Ok(way[0] == default && Near(way[100], .3f, 0, 0) && Math.Abs(way.Max(v => v.Y) - .1f) < 1e-3f && way[10].X == 0 && way[10].Y > .02f && Near(way[86] with { Y = 0 }, .3f, 0, 0) && way[86].Y > .03f, "up first, over, then down onto the place");
            // a hand on a way of its own points up or down, whichever way it faces, and hands its speed over
            foreach (var ahead in new[] { new System.Numerics.Vector3(0, 0, -1), new(1, 0, 0), new(-.6f, .3f, .8f) }) { var tipped = System.Numerics.Vector3.Transform(ahead, Limb.Tip(ahead, 20)); var level = System.Numerics.Vector3.Normalize(ahead with { Y = 0 }); Ok(tipped.Y > ahead.Y + .2f && System.Numerics.Vector3.Dot(System.Numerics.Vector3.Normalize(tipped with { Y = 0 }), level) > .9999f, $"raised by 20 degrees it still points the same way: {tipped}"); }
            Ok(Limb.Tip(new(0, 1, 0), 20).IsIdentity && Limb.Tip(new(0, 0, -1), 0).IsIdentity, "straight up, or by nothing: as it was");
            var speed = new System.Numerics.Vector3(.4f, 0, 0); Ok(Near(Limb.Carried(speed, .8f, 0), 0, 0, 0) && Near(Limb.Carried(speed, .8f, 1), 0, 0, 0) && Math.Abs(Limb.Carried(speed, .8f, .001f).X / (.8f * .001f) - .4f) < .002f && Math.Abs(Limb.Carried(speed, .8f, .999f).X / (.8f * .001f)) < .002f, "a new reach begins with the speed the hand had, and still ends at rest on its place");
        }
        Case("3D scenes: kit/Scene3D.json against its file");
        {
            var dir = Path.Combine(Path.GetTempPath(), "ssk-scene3d-" + Environment.ProcessId); Directory.CreateDirectory(Path.Combine(dir, "scenes")); File.WriteAllBytes(Path.Combine(dir, "scenes", "a.glb"), SmallGlb());
            (List<Scene3DSpec> s, string p) Read(string item) { var p = new List<string>(); return (Scene3DKit.Parse(JsonDocument.Parse("{\"format\":1,\"items\":[" + item + "]}").RootElement, "m", dir, p), string.Join("; ", p)); }
            const string good = """{"name":"a","model":"a.glb","result":"M.R","ambient":"#ff0000","clicks":[{"object":"Lid","label":"The lid","then":"stop","do":[{"play":"Open"},{"say":"Creak."}]},{"object":"Box","do":[[{"set":"M.N","to":2}],[{"end":"done"}]]}]}""";
            var (s, p) = Read(good);
            Ok(p == "" && s.Single().Clicks[0].Turns.Count == 1 && s[0].Clicks[1].Turns.Count == 2 && s[0].Clicks[1].Turns[0][0].To is 2.0 && s[0].Ambient[0] == 1, "read: " + p);
            void No(string from, string to, string why) { var (l, q) = Read(good.Replace(from, to)); Ok(l.Count == 0 && q.Contains(why), $"{to}: {q}"); }
            No("\"object\":\"Lid\"", "\"object\":\"lid\"", "there is \"Lid\""); No("\"play\":\"Open\"", "\"play\":\"Shut\"", "it has Open"); No("{\"end\":\"done\"}", "{\"say\":\"Hm.\"}", "nothing in it ends the scene");
            No("a.glb", "b.glb", "scenes/b.glb is not in the mod"); No("a.glb", "../a.glb", "must be a file in the mod's scenes folder"); No(",\"to\":2", "", "needs a \"to\""); No("\"say\":\"Creak.\"", "\"shout\":\"Creak.\"", "is not a step");
            No("\"result\":\"M.R\",", "", "has no \"result\""); No("\"then\":\"stop\"", "\"then\":\"never\"", "use one of repeat, cycle, stop"); No("\"model\":\"a.glb\"", "\"model\":\"a.glb\",\"camera\":\"Box\"", "no camera \"Box\"");
            Directory.Delete(dir, true);
        }
    }

    static void ConversationEditCases()
    {
        var fL1 = FpLine("0xC4", "Hello"); var fL3 = FpLine("0xC4", "Good"); var fL4 = FpLine("0xC4", "Bad");
        var fL5 = FpLine("0xC4", "Bye"); var fO1 = FpLine("0xC1", "Yes"); var fO2 = FpLine("0xC1", "No");

        Case("conversation edit: insert lines after a line");
        {
            var (db, rec, _) = RunEdits("ce-insert", ("m1", EditFile(Edit("e1", "insertAfter", "0xL1", fL1,
                $$""", "entry": "0xN1", "nodes": [{{L("0xC4", "New one", "\"0xN2\"", "0xN1")}}, {{L("0xC4", "New two", "\"$next\"", "0xN2")}}]"""))));
            Ok(rec.Edits?.Count == 1 && rec.Edits[0].Applied, "applied: " + rec);
            Ok(Outs(db, "0xL1") == "0xN1" && Outs(db, "0xN1") == "0xN2" && Outs(db, "0xN2") == "0xL2", $"L1→N1→N2→L2, got {Outs(db, "0xL1")} / {Outs(db, "0xN2")}");
            var n1 = Node(db, "0xN1");
            Ok(n1?["Parent"]?.GetValue<string>() == "0xA0" && n1["StageDirections"]?.GetValue<string>() == "" && n1["IsStartNode"]?.GetValue<bool>() == false, "new node completed, beside the anchor");
            Ok(!n1!.ContainsKey("$type") || n1["$type"]?.GetValue<string>() == null, "no $type written into the game file");
            Ok(Node(db, "0xL1")!["IsStartNode"]!.GetValue<bool>(), "start flag kept");
        }

        Case("conversation edit: a step that waits for a scene, in a game with no file for it");
        {
            const string scene = "{\"$type\": \"FlowRoll\", \"Id\": \"0xN1\", \"RollType\": \"StoryKit.Scene3D\", \"DisplayName\": \"desk\", \"OutputPins\": [{\"NextNodeIds\": [\"0xN2\"]}, {\"NextNodeIds\": [\"$next\"]}]}";
            string After(string id, string anchor, string fp, string n1, string n2) => Edit(id, "insertAfter", anchor, fp,
                $$""", "entry": "{{n1}}", "nodes": [{{scene.Replace("0xN1", n1).Replace("0xN2", n2)}}, {{L("0xC4", "Back", "\"$next\"", n2)}}]""");
            var (db, rec, _) = RunEdits("ce-scene", ("m1", EditFile(After("s1", "0xL1", fL1, "0xN1", "0xN2"), After("s2", "0xL3", fL3, "0xN3", "0xN4"))));
            Ok(rec.Edits?.Count == 2 && rec.Edits.All(e => e.Applied), "both applied: " + rec);
            void Eq(string want, string got, string what) => Ok(want == got, $"{what}: wanted {want}, got {got}");
            Eq("0xN1", Outs(db, "0xL1"), "the line leads to it");
            Eq("0xN2|0xL2", Outs(db, "0xN1") + "|" + Outs(db, "0xN1", 1), "shown, or on without it");
            Ok(JsonNode.Parse(db.Get("FlowRollData"))!["items"]!.AsArray().Count == 2, "both in the game's file");
            Eq("StoryKit.Scene3D", Node(db, "0xN3")?["RollType"]?.GetValue<string>(), "its kind"); Eq("0", Node(db, "0xN3")?["Difficulty"]?.ToJsonString(), "completed");
        }

        Case("conversation edit: a missing anchor or a changed line is reported, not applied");
        {
            var (db, rec, _) = RunEdits("ce-missing", ("m1", EditFile(
                Edit("gone", "insertAfter", "0xNOPE", fL1, $$""", "entry": "0xN1", "nodes": [{{L("0xC4", "x", "\"$next\"", "0xN1")}}]"""),
                Edit("changed", "insertAfter", "0xL1", "deadbeef", $$""", "entry": "0xN2", "nodes": [{{L("0xC4", "x", "\"$next\"", "0xN2")}}]"""),
                Edit("ok", "insertAfter", "0xL3", fL3, $$""", "entry": "0xN3", "nodes": [{{L("0xC4", "x", "\"$next\"", "0xN3")}}]"""))));
            Ok(rec.Edits.Count == 3 && !rec.Edits[0].Applied && rec.Edits[0].Reason.Contains("not in the game any more"), "missing anchor: " + rec.Edits[0].Reason);
            Ok(!rec.Edits[1].Applied && rec.Edits[1].Reason.Contains("the game changed the line"), "changed: " + rec.Edits[1].Reason);
            Ok(rec.Edits[2].Applied && Outs(db, "0xL3") == "0xN3", "the other edit of the mod still applies");
            Ok(Node(db, "0xN1") == null && Node(db, "0xN2") == null && Outs(db, "0xL1") == "0xL2", "nothing of the skipped edits is in the game");
            Ok(rec.Error == null && rec.NotPlaced.Count == 2 && rec.NotPlaced[1].Contains("changed"), "the report names them: " + string.Join(" | ", rec.NotPlaced));
            var noFp = RunEdits("ce-nofp", ("m1", EditFile(Edit("nofp", "insertAfter", "0xL1", "", $$""", "entry": "0xN1", "nodes": [{{L("0xC4", "x", "\"$next\"", "0xN1")}}]""")))).rec;
            Ok(!noFp.Edits[0].Applied && noFp.Edits[0].Reason.Contains("no fingerprint"), "an edit without a fingerprint is refused");
            var other = RunEdits("ce-otherconv", ("m1", EditFile(Edit("wrongconv", "insertAfter", "0xM1", FpLine("0xC4", "Elsewhere"), $$""", "entry": "0xN1", "nodes": [{{L("0xC4", "x", "\"$next\"", "0xN1")}}]""")))).rec;
            Ok(!other.Edits[0].Applied && other.Edits[0].Reason.Contains("no longer part of 'Conv_A'"), "an anchor outside the conversation is refused: " + other.Edits[0].Reason);
            var dup = RunEdits("ce-dupid", ("m1", EditFile(Edit("dup", "insertAfter", "0xL1", fL1, $$""", "entry": "0xL2", "nodes": [{{L("0xC4", "x", "\"$next\"", "0xL2")}}]""")))).rec;
            Ok(!dup.Edits[0].Applied && dup.Edits[0].Reason.Contains("already uses"), "a new node may not reuse a game id");
        }

        Case("conversation edit: add an option uses the story's player and goes last in the menu");
        {
            var (db, rec, _) = RunEdits("ce-option", ("m1", EditFile(Edit("opt", "addOption", "0xO1", fO1,
                $$""", "entry": "0xG1", "nodes": [{{Cond("0xG1", "Set.B > 0", "\"0xQ1\"", "")}}, {"$type": "FlowDialogueFragment", "$option": true, "Id": "0xQ1", "Speaker": "$player", "Text": "Maybe", "OutputPins": [{"NextNodeIds": ["0xQ2"]}]}, {{L("0xC4", "Hm.", "\"$next\"", "0xQ2")}}]"""))));
            Ok(rec.Edits[0].Applied, "applied: " + rec.Edits[0].Reason);
            Ok(Outs(db, "0xL2") == "0xO1,0xK1,0xG1", "the menu gets the new option: " + Outs(db, "0xL2"));
            var q = Node(db, "0xQ1");
            Ok(q?["Speaker"]?.GetValue<string>() == "0xC1", "speaker is the story's (non-italic) player: " + q?["Speaker"]);
            Ok(q?["Position"]?["y"]?.GetValue<double>() == 201, "placed below the last option: " + q?["Position"]);
            Ok(Outs(db, "0xQ2") == "0xL3", "after the option it goes on as the option it was added beside");
            Ok(Outs(db, "0xG1", 1) == "", "a gated option is dropped when its rule fails");
            var bad = RunEdits("ce-option-bad", ("m1", EditFile(Edit("opt", "addOption", "0xO1", fO1,
                $$""", "entry": "0xQ1", "nodes": [{"$type": "FlowDialogueFragment", "$option": true, "Id": "0xQ1", "Speaker": "0xC3", "Text": "Maybe", "OutputPins": [{"NextNodeIds": ["$next"]}]}]""")))).rec;
            Ok(!bad.Edits[0].Applied && bad.Edits[0].Reason.Contains("player of another story"), "another story's player is refused: " + bad.Edits[0].Reason);
            var gated = RunEdits("ce-option-gated", ("m1", EditFile(Edit("opt", "addOption", "0xO2", fO2,
                $$""", "entry": "0xQ1", "to": {"id": "0xL5", "expect": "{{fL5}}"}, "nodes": [{"$type": "FlowDialogueFragment", "$option": true, "Id": "0xQ1", "Speaker": "$player", "Text": "Leave", "OutputPins": [{"NextNodeIds": ["$next"]}]}]"""))));
            Ok(gated.rec.Edits[0].Applied && Outs(gated.db, "0xL2") == "0xO1,0xK1,0xQ1" && Outs(gated.db, "0xQ1") == "0xL5", "beside a gated option, the menu is found through the condition; \"to\" sets where it goes: " + Outs(gated.db, "0xL2"));
            var act = RunEdits("ce-option-action", ("m1", EditFile(Edit("opt", "addOption", "0xO1", fO1,
                $$""", "entry": "0xQ1", "nodes": [{"$type": "FlowDialogueFragment", "$option": true, "Id": "0xQ1", "Speaker": "$action", "Text": "Nod", "OutputPins": [{"NextNodeIds": ["$next"]}]}]"""))));
            Ok(act.rec.Edits[0].Applied && Node(act.db, "0xQ1")?["Speaker"]?.GetValue<string>() == "0xC2", "an action option is said by the story's italic player: " + Node(act.db, "0xQ1")?["Speaker"]);
        }

        Case("conversation edit: an option added beside an option two menus list joins both menus");
        {
            var fL6 = FpLine("0xC4", "Again?");
            var opt = $$""", "entry": "0xQ1", "nodes": [{"$type": "FlowDialogueFragment", "$option": true, "Id": "0xQ1", "Speaker": "$player", "Text": "Maybe", "OutputPins": [{"NextNodeIds": ["$next"]}]}]""";
            var (db, rec, _) = RunEditsOn(Graph(sharedMenu: true), "ce-option-shared", ("m1", EditFile(Edit("opt", "addOption", "0xO1", fO1, opt))));
            Ok(rec.Edits[0].Applied, "applied: " + rec.Edits[0].Reason);
            Ok(Outs(db, "0xL2") == "0xO1,0xK1,0xQ1" && Outs(db, "0xL6") == "0xO2,0xO1,0xQ1", $"both menus get the option: {Outs(db, "0xL2")} / {Outs(db, "0xL6")}");
            Ok(Outs(db, "0xQ1") == "0xL3", "it goes on as the option it was added beside, on either path");
            Ok(string.Join(",", rec.Edits[0].Menus) == "0xL2,0xL6", "the report names the menus: " + string.Join(",", rec.Edits[0].Menus));
            Ok(rec.Placed.Count == 1 && rec.Placed[0].Contains("in the menus after 0xL2, 0xL6"), "and the placed line says so: " + string.Join(" | ", rec.Placed));
            Ok(Node(db, "0xQ1")?["Position"]?["y"]?.GetValue<double>() == 201, "placed below the last option of both menus: " + Node(db, "0xQ1")?["Position"]);
            // O2 is behind a condition in L2's menu and straight in L6's: both are found.
            var gated = RunEditsOn(Graph(sharedMenu: true), "ce-option-shared-gated", ("m1", EditFile(Edit("opt", "addOption", "0xO2", fO2, opt))));
            Ok(gated.rec.Edits[0].Applied && Outs(gated.db, "0xL2") == "0xO1,0xK1,0xQ1" && Outs(gated.db, "0xL6") == "0xO2,0xO1,0xQ1" && Outs(gated.db, "0xK1") == "0xO2",
                $"through the condition and straight: {Outs(gated.db, "0xL2")} / {Outs(gated.db, "0xL6")} / {Outs(gated.db, "0xK1")}");
            // All or nothing: an option whose "to" no longer fits changes neither menu.
            var bad = RunEditsOn(Graph(sharedMenu: true), "ce-option-shared-bad", ("m1", EditFile(Edit("opt", "addOption", "0xO1", fO1,
                """, "to": {"id": "0xL5", "expect": "deadbeef"}""" + opt[0..^0]))));
            Ok(!bad.rec.Edits[0].Applied && Outs(bad.db, "0xL2") == "0xO1,0xK1" && Outs(bad.db, "0xL6") == "0xO2,0xO1" && Node(bad.db, "0xQ1") == null && bad.rec.Edits[0].Menus.Count == 0,
                "a failed edit changes no menu: " + bad.rec.Edits[0].Reason);
            // A changed second menu line doesn't matter (the fingerprint is the anchor's); a second mod's option joins both too.
            var two = RunEditsOn(Graph(sharedMenu: true), "ce-option-shared-two", ("m1", EditFile(Edit("opt", "addOption", "0xO1", fO1, opt))),
                ("m2", EditFile(Edit("opt2", "addOption", "0xO1", fO1, opt.Replace("0xQ1", "0xR1").Replace("Maybe", "Later")))));
            Ok(two.rec.Edits[0].Applied && Outs(two.db, "0xL2") == "0xO1,0xK1,0xQ1,0xR1" && Outs(two.db, "0xL6") == "0xO2,0xO1,0xQ1,0xR1"
                && Node(two.db, "0xR1")?["Position"]?["y"]?.GetValue<double>() == 202, $"a later mod's option goes last in both: {Outs(two.db, "0xL2")} / {Outs(two.db, "0xL6")}");
            // "Add an option to the menu after this" names its menus itself: only those get it.
            var after = RunEditsOn(Graph(sharedMenu: true), "ce-option-shared-after", ("m1", EditFile(Edit("war", "addOption", "0xL6", fL6,
                """, "after": true""" + opt.Replace("\"$next\"", "\"0xL5\"")))));
            Ok(after.rec.Edits[0].Applied && Outs(after.db, "0xL6") == "0xO2,0xO1,0xQ1" && Outs(after.db, "0xL2") == "0xO1,0xK1" && string.Join(",", after.rec.Edits[0].Menus) == "0xL6",
                $"an option after a line joins that line's menu only: {Outs(after.db, "0xL6")} / {Outs(after.db, "0xL2")}");
            var also = RunEditsOn(Graph(sharedMenu: true), "ce-option-shared-also", ("m1", EditFile(Edit("war", "addOption", "0xL6", fL6,
                $$""", "after": true, "also": [{"id": "0xL2", "expect": "{{FpLine("0xC4", "Question?")}}"}]""" + opt.Replace("\"$next\"", "\"0xL5\"")))));
            Ok(also.rec.Edits[0].Applied && Outs(also.db, "0xL6") == "0xO2,0xO1,0xQ1" && Outs(also.db, "0xL2") == "0xO1,0xK1,0xQ1" && string.Join(",", also.rec.Edits[0].Menus) == "0xL6,0xL2",
                "with \"also\", the other line's menu too");
        }

        Case("conversation edit: an option added to the menus after lines, going on at lines of the game");
        {
            var fL2 = FpLine("0xC4", "Question?");
            var (db, rec, _) = RunEdits("ce-menuafter", ("m1", EditFile(Edit("war", "addOption", "0xL2", fL2,
                $$""", "after": true, "also": [{"id": "0xL3", "expect": "{{fL3}}"}], "links": [{"id": "0xL5", "expect": "{{fL5}}"}], "entry": "0xG1", "nodes": [{{Cond("0xG1", "Set.B > 0", "\"0xQ1\"", "")}}, {"$type": "FlowDialogueFragment", "$option": true, "Id": "0xQ1", "Speaker": "$player", "Text": "War", "OutputPins": [{"NextNodeIds": ["0xQ2"]}]}, {{L("0xC4", "So be it.", "\"0xL5\"", "0xQ2")}}]"""))));
            Ok(rec.Edits[0].Applied, "applied: " + rec.Edits[0].Reason);
            Ok(Outs(db, "0xL2") == "0xO1,0xK1,0xG1", "the menu after the anchor gets the option: " + Outs(db, "0xL2"));
            Ok(Outs(db, "0xL3") == "0xL5,0xG1", "and the menu after the other line too: " + Outs(db, "0xL3"));
            Ok(Outs(db, "0xQ2") == "0xL5", "the option goes on at the game's line it links to");
            Ok(Node(db, "0xQ1")?["Position"]?["y"]?.GetValue<double>() == 201, "placed below the last option of the anchor's menu");
            var badLink = RunEdits("ce-badlink", ("m1", EditFile(Edit("war", "addOption", "0xL2", fL2,
                $$""", "after": true, "links": [{"id": "0xL5", "expect": "deadbeef"}], "entry": "0xQ1", "nodes": [{"$type": "FlowDialogueFragment", "$option": true, "Id": "0xQ1", "Speaker": "$player", "Text": "War", "OutputPins": [{"NextNodeIds": ["0xL5"]}]}]""")))).rec;
            Ok(!badLink.Edits[0].Applied && badLink.Edits[0].Reason.Contains("line it links to"), "a changed line it links to is refused: " + badLink.Edits[0].Reason);
            var away = RunEdits("ce-farlink", ("m1", EditFile(Edit("war", "insertAfter", "0xL1", fL1,
                $$""", "links": [{"id": "0xM1", "expect": "{{FpLine("0xC4", "Elsewhere")}}"}], "entry": "0xN1", "nodes": [{{L("0xC4", "x", "\"0xM1\"", "0xN1")}}]""")))).rec;
            Ok(!away.Edits[0].Applied && away.Edits[0].Reason.Contains("not in the same part"), "a line in another dialogue is refused: " + away.Edits[0].Reason);
            var alsoBad = RunEdits("ce-alsobad", ("m1", EditFile(Edit("x", "insertAfter", "0xL1", fL1,
                $$""", "also": [{"id": "0xL3", "expect": "{{fL3}}"}], "entry": "0xN1", "nodes": [{{L("0xC4", "x", "\"$next\"", "0xN1")}}]""")))).rec;
            Ok(!alsoBad.Edits[0].Applied && alsoBad.Edits[0].Reason.Contains("belong to an added option"), "\"also\" outside an added option is refused");
        }

        Case("conversation edit: show only if, and hide (line and option)");
        {
            var (db, rec, _) = RunEdits("ce-gate", ("m1", EditFile(
                Edit("onlyif", "gate", "0xL3", fL3, $$""", "entry": "0xG1", "nodes": [{{Cond("0xG1", "Set.A", "\"$anchor\"", "\"$next\"")}}]"""),
                Edit("hideopt", "hide", "0xO2", fO2, $$""", "entry": "0xG2", "nodes": [{{Cond("0xG2", "false", "\"$anchor\"", "")}}]"""))));
            Ok(rec.Edits.All(e => e.Applied), "applied: " + string.Join(" | ", rec.Edits.Select(e => e.Reason)));
            Ok(Outs(db, "0xO1") == "0xG1" && Outs(db, "0xG1") == "0xL3" && Outs(db, "0xG1", 1) == "0xL5", "a hidden line is skipped: O1→G1[L3 | L5]");
            Ok(Node(db, "0xJ1")!["Target"]!.GetValue<string>() == "0xG1", "a jump to the line goes through the rule too");
            Ok(Outs(db, "0xK1") == "0xG2" && Outs(db, "0xG2") == "0xO2" && Outs(db, "0xG2", 1) == "", "a hidden option is dropped from its menu");
            var st = RunEdits("ce-gate-start", ("m1", EditFile(Edit("onlyif", "gate", "0xL1", fL1, $$""", "entry": "0xG1", "nodes": [{{Cond("0xG1", "Set.A", "\"$anchor\"", "\"$next\"")}}]""")))).db;
            Ok(Node(st, "0xG1")!["IsStartNode"]!.GetValue<bool>() && !Node(st, "0xL1")!["IsStartNode"]!.GetValue<bool>(), "gating the first line moves the start flag to the rule");
        }

        Case("conversation edit: replace text (always, and only if a rule holds)");
        {
            var (db, rec, _) = RunEdits("ce-text", ("m1", EditFile(
                Edit("always", "replaceText", "0xL4", fL4, """, "text": "Worse" """),
                Edit("ifrule", "replaceText", "0xL3", fL3, $$""", "entry": "0xG1", "nodes": [{{Cond("0xG1", "Set.A", "\"0xR1\"", "\"$anchor\"")}}, {"$type": "FlowDialogueFragment", "$copyOf": "$anchor", "Id": "0xR1", "Text": "Very good", "OutputPins": [{"NextNodeIds": ["$next"]}]}]"""))));
            Ok(rec.Edits.All(e => e.Applied), "applied: " + string.Join(" | ", rec.Edits.Select(e => e.Reason)));
            Ok(Node(db, "0xL4")!["Text"]!.GetValue<string>() == "Worse", "text replaced in place");
            var r1 = Node(db, "0xR1");
            Ok(r1?["Speaker"]?.GetValue<string>() == "0xC4" && r1["Text"]!.GetValue<string>() == "Very good" && Outs(db, "0xR1") == "0xL5", "the rule's version copies the line with the new text");
            Ok(Outs(db, "0xO1") == "0xG1" && Outs(db, "0xG1", 1) == "0xL3", "and the original stays for when the rule fails");
        }

        Case("conversation edit: add changes, continue to, add a scene, after the last line");
        {
            var (db, rec, _) = RunEdits("ce-misc", ("m1", EditFile(
                Edit("changes", "addChanges", "0xL3", fL3, """, "entry": "0xI1", "nodes": [{"$type": "FlowInstruction", "Id": "0xI1", "Expression": "Set.B += 1;", "OutputPins": [{"NextNodeIds": ["$next"]}]}]"""),
                Edit("goto", "redirect", "0xO1", fO1, $$""", "to": {"id": "0xL4", "expect": "{{fL4}}"}"""),
                Edit("gotoif", "redirect", "0xO2", fO2, $$""", "to": {"id": "0xL3", "expect": "{{fL3}}"}, "entry": "0xG3", "nodes": [{{Cond("0xG3", "Set.A", "\"$to\"", "\"$next\"")}}]"""),
                Edit("scene", "addScene", "0xL5", fL5, """, "entry": "0xS0", "nodes": [{"$type": "FlowFragment", "Id": "0xS0", "DisplayName": "Mod scene", "OutputPins": [{"NextNodeIds": ["$next"]}]}, {"$type": "FlowDialogueFragment", "Id": "0xS1", "Parent": "0xS0", "IsStartNode": true, "Speaker": "0xC4", "Text": "Epilogue", "OutputPins": [{"NextNodeIds": []}]}]"""))));
            Ok(rec.Edits.All(e => e.Applied), "applied: " + string.Join(" | ", rec.Edits.Select(e => e.Id + ": " + e.Reason)));
            Ok(Outs(db, "0xL3") == "0xI1" && Outs(db, "0xI1") == "0xL5" && Node(db, "0xI1")!["$file"]!.GetValue<string>() == "FlowInstructionData", "changes: L3→I1→L5");
            Ok(Outs(db, "0xO1") == "0xL4", "continue to: O1→L4");
            Ok(Outs(db, "0xO2") == "0xG3" && Outs(db, "0xG3") == "0xL3" && Outs(db, "0xG3", 1) == "0xL4", "continue to, if: O2→G3[L3 | L4]");
            var l5 = Node(db, "0xL5")!; var s0 = Node(db, "0xS0")!;
            Ok(!l5["IsExitNode"]!.GetValue<bool>() && Outs(db, "0xL5") == "0xS0" && Out(db, "0xS0").Count == 0, "the scene comes after the last line, which no longer ends the dialogue");
            Ok(s0["$file"]!.GetValue<string>() == "FlowFragmentData" && Node(db, "0xS1")!["Parent"]!.GetValue<string>() == "0xS0", "the scene is its own fragment");
        }

        Case("conversation edit: an unconditional redirect pins the start nodes of a container without one");
        {
            var db0 = Graph();
            // Without IsStartNode on L1, the game starts A at the nodes nothing links to: L1 only.
            db0.T["FlowDialogueFragmentData"] = db0.T["FlowDialogueFragmentData"].Replace(", \"IsStartNode\": true", "");
            var sm = NewStoryMods("ce-pinstart");
            Mod(sm, "01_m1", M("m1"), ("_ConversationEdits.json", EditFile(Edit("goto", "redirect", "0xL2", FpLine("0xC4", "Question?"), $$""", "to": {"id": "0xL5", "expect": "{{fL5}}"}"""))));
            var (db, recs, _) = Load(sm, db0);
            Ok(recs[0].Edits[0].Applied && Node(db, "0xL1")!["IsStartNode"]?.GetValue<bool>() == true, "L1 is marked as the start before the menu is cut off");
            Ok(Node(db, "0xO1")!["IsStartNode"]?.GetValue<bool>() != true, "the cut-off options do not become starts");
        }

        Case("conversation edit: two mods on one line apply in load order and are reported");
        {
            var (db, rec, recs) = RunEdits("ce-two",
                ("m1", EditFile(Edit("a", "insertAfter", "0xL1", fL1, $$""", "entry": "0xN1", "nodes": [{{L("0xC4", "From m1", "\"$next\"", "0xN1")}}]"""),
                                Edit("t", "replaceText", "0xL4", fL4, """, "text": "m1 text" """))),
                ("m2", EditFile(Edit("b", "insertAfter", "0xL1", fL1, $$""", "entry": "0xN2", "nodes": [{{L("0xC4", "From m2", "\"$next\"", "0xN2")}}]"""),
                                Edit("t2", "replaceText", "0xL4", fL4, """, "text": "m2 text" """))));
            Ok(Outs(db, "0xL1") == "0xN2" && Outs(db, "0xN2") == "0xN1" && Outs(db, "0xN1") == "0xL2", "both inserted, the later mod's right after the line: " + Outs(db, "0xL1"));
            Ok(rec.Edits[0].Applied && rec.Edits[0].AlsoEditedBy.SequenceEqual(new[] { "m1" }) && rec.Placed[0].Contains("also edited by m1"), "m2's report names m1");
            Ok(!rec.Edits[1].Applied && rec.Edits[1].Reason.Contains("mod 'm1' (loaded earlier) changed"), "a text m1 replaced no longer fits m2's edit: " + rec.Edits[1].Reason);
            Ok(Node(db, "0xL4")!["Text"]!.GetValue<string>() == "m1 text", "m1's text stays");
        }
        {
            var (db, rec, _) = RunEdits("ce-same", ("m1", EditFile(Edit("t", "replaceText", "0xL4", fL4, """, "text": "m1 text" """),
                Edit("after", "insertAfter", "0xL4", fL4, $$""", "entry": "0xN1", "nodes": [{{L("0xC4", "x", "\"$next\"", "0xN1")}}]"""))));
            Ok(rec.Edits.All(e => e.Applied) && Outs(db, "0xL4") == "0xN1", "a mod's later edit still fits a line it rewrote itself: " + string.Join(" | ", rec.Edits.Select(e => e.Reason)));
        }

        Case("conversation edit: a broken edits file leaves out the mod; an old-style file is not a game file");
        {
            var sm = NewStoryMods("ce-broken");
            Mod(sm, "01_m1", M("m1"), ("_ConversationEdits.json", "{\"items\": 5}"), ("NewsData.json", """{"items": [{"NameInDatabase": "News_M1", "NewsProperties": {"Title": "t"}}]}"""));
            var (db, recs, _) = Load(sm, Graph());
            Ok(recs.Any(r => r.File == "_ConversationEdits" && r.Error != null), "error reported");
            Ok(!db.T.ContainsKey("NewsData") || !db.T["NewsData"].Contains("News_M1"), "the mod's other files are rolled back");
        }
    }

    // ---- Every flow node (Story Kit 0.3.0): code of instructions and conditions, jumps, links, hubs, prologues ----

    /// <summary>Graph() with plumbing: L3 → I1 (an instruction) → L5; L4 → H1 (a hub) → [L5]; J2, a jump in A to L4; the
    /// story pack's details naming X/B as its prologue and X/A's sibling as nothing else.</summary>
    static MemDb FlowGraph()
    {
        var db = Graph();
        db.T["FlowDialogueFragmentData"] = db.T["FlowDialogueFragmentData"]
            .Replace("\"Id\": \"0xL3\", \"Parent\": \"0xA0\", \"Text\": \"Good\", \"MenuText\": \"\", \"StageDirections\": \"\", \"Speaker\": \"0xC4\", \"Position\": {\"x\": 10, \"y\": 0}, \"OutputPins\": [{\"NextNodeIds\": [\"0xL5\"]}]",
                     "\"Id\": \"0xL3\", \"Parent\": \"0xA0\", \"Text\": \"Good\", \"MenuText\": \"\", \"StageDirections\": \"\", \"Speaker\": \"0xC4\", \"Position\": {\"x\": 10, \"y\": 0}, \"OutputPins\": [{\"NextNodeIds\": [\"0xI1\"]}]")
            .Replace("\"Id\": \"0xL4\", \"Parent\": \"0xA0\", \"Text\": \"Bad\", \"MenuText\": \"\", \"StageDirections\": \"\", \"Speaker\": \"0xC4\", \"Position\": {\"x\": 10, \"y\": 0}, \"OutputPins\": [{\"NextNodeIds\": [\"0xL5\"]}]",
                     "\"Id\": \"0xL4\", \"Parent\": \"0xA0\", \"Text\": \"Bad\", \"MenuText\": \"\", \"StageDirections\": \"\", \"Speaker\": \"0xC4\", \"Position\": {\"x\": 10, \"y\": 0}, \"OutputPins\": [{\"NextNodeIds\": [\"0xH1\"]}]");
        db.T["FlowInstructionData"] = """{"items": [{"Id": "0xI1", "Parent": "0xA0", "Expression": "Set.B += 1;", "OutputPins": [{"NextNodeIds": ["0xL5"]}]}]}""";
        db.T["FlowHubData"] = """{"items": [{"Id": "0xH1", "Parent": "0xA0", "DisplayName": "", "OutputPins": [{"NextNodeIds": ["0xL5"]}]}]}""";
        db.T["FlowJumpData"] = """{"items": [{"Id": "0xJ1", "Parent": "0xB0", "Target": "0xL3", "OutputPins": []}, {"Id": "0xJ2", "Parent": "0xA0", "Target": "0xL4", "OutputPins": []}]}""";
        db.T["_StoryPacks"] = """{"items": [{"NameInDatabase": "StoryPack_X", "Details": "Details_X", "VariableSets": ["Set"]}]}""";
        db.T["StoryPackDetails"] = """{"items": [{"NameInDatabase": "Details_X", "StoryPackConfigurationProperties": {"PrologueConversation": "X/B", "EpilogueConversation": ""}}]}""";
        return db;
    }

    static void FlowNodeEditCases()
    {
        var fI1 = Fingerprint.Node("FlowInstruction", "", "", "", "Set.B += 1;");
        var fK1 = Fingerprint.Node("FlowCondition", "", "", "", "Set.A");
        var fH1 = Fingerprint.Node("FlowHub", "", "", "", "");
        var fJ = Fingerprint.Node("FlowJump", "", "", "", "");
        var fL3 = FpLine("0xC4", "Good"); var fL4 = FpLine("0xC4", "Bad"); var fL5 = FpLine("0xC4", "Bye"); var fL1 = FpLine("0xC4", "Hello");
        string Expr(MemDb db, string id) => Node(db, id)?["Expression"]?.GetValue<string>();

        Case("flow edit: change, add to and remove an instruction's changes");
        {
            var (db, rec, _) = RunEditsOn(FlowGraph(), "fe-code", ("m1", EditFile(
                Edit("set", "setCode", "0xI1", fI1, """, "expression": "Set.B += 5;" """),
                Edit("again", "setCode", "0xI1", fI1, """, "mode": "append", "expression": "Set.C = true;" """))));
            Ok(rec.Edits.All(x => x.Applied), "applied: " + string.Join(" | ", rec.Edits.Select(x => x.Reason)));
            Ok(Expr(db, "0xI1") == "Set.B += 5;\nSet.C = true;", "set, then a later edit of the same mod adds to it: " + Expr(db, "0xI1"));
            Ok(Outs(db, "0xI1") == "0xL5" && Outs(db, "0xL3") == "0xI1", "links unchanged");
            var rm = RunEditsOn(FlowGraph(), "fe-code-rm", ("m1", EditFile(Edit("rm", "setCode", "0xI1", fI1, """, "expression": "" """))));
            Ok(rm.rec.Edits[0].Applied && Expr(rm.db, "0xI1") == "" && Outs(rm.db, "0xI1") == "0xL5", "removed: the instruction does nothing, the flow passes through");
            var two = RunEditsOn(FlowGraph(), "fe-code-2", ("m1", EditFile(Edit("a", "setCode", "0xI1", fI1, """, "expression": "Set.B = 0;" """))),
                ("m2", EditFile(Edit("b", "setCode", "0xI1", fI1, """, "mode": "append", "expression": "Set.D = 1;" """))));
            Ok(two.recs[0].Edits[0].Applied && !two.rec.Edits[0].Applied && two.rec.Edits[0].Reason.Contains("mod 'm1'"), "another mod's later edit no longer fits, and says whose change: " + two.rec.Edits[0].Reason);
            var stale = RunEditsOn(FlowGraph(), "fe-code-stale", ("m1", EditFile(Edit("s", "setCode", "0xI1", Fingerprint.Node("FlowInstruction", "", "", "", "Set.B += 2;"), """, "expression": "" """))));
            Ok(!stale.rec.Edits[0].Applied && stale.rec.Edits[0].Reason.Contains("the game changed"), "a changed instruction is not touched: " + stale.rec.Edits[0].Reason);
            var wrong = RunEditsOn(FlowGraph(), "fe-code-wrong", ("m1", EditFile(
                Edit("line", "setCode", "0xL3", fL3, """, "expression": "x" """),
                Edit("and", "setCode", "0xI1", fI1, """, "mode": "and", "expression": "x" """),
                Edit("mode", "setCode", "0xI1", fI1, """, "mode": "replace", "expression": "x" """))));
            Ok(wrong.rec.Edits.All(x => !x.Applied) && Expr(wrong.db, "0xI1") == "Set.B += 1;" && wrong.rec.Edits[0].Reason.Contains("only an instruction"),
                "a line, a condition's mode on an instruction, an unknown mode: refused: " + string.Join(" | ", wrong.rec.Edits.Select(x => x.Reason)));
        }

        Case("flow edit: code changes that hold only while a rule does");
        {
            Ok(ConversationEdits.Combine(false, "set", "Set.B += 1;", "Set.B += 5;", "M.War") == "if M.War then\n  Set.B += 5;\nelse\n  Set.B += 1;\nend", "set: " + ConversationEdits.Combine(false, "set", "Set.B += 1;", "Set.B += 5;", "M.War"));
            Ok(ConversationEdits.Combine(false, "set", "Set.B += 1;", "", "M.War") == "if M.War then\n  \nelse\n  Set.B += 1;\nend", "removed while the rule holds");
            Ok(ConversationEdits.Combine(false, "append", "Set.B += 1;", "Set.C = 1;\nSet.D = 2;", "M.War") == "Set.B += 1;\nif M.War then\n  Set.C = 1;\n  Set.D = 2;\nend", "also do");
            Ok(ConversationEdits.Combine(true, "set", "Set.A", "true", "M.War") == "((M.War) && (true)) || (!(M.War) && (Set.A))", "a rule replaced");
            Ok(ConversationEdits.Combine(true, "and", "Set.A", "Set.B > 2", "M.War") == "(Set.A) && (!(M.War) || (Set.B > 2))", "also only if");
            Ok(ConversationEdits.Combine(true, "or", "Set.A", "Set.B > 2", "M.War") == "(Set.A) || ((M.War) && (Set.B > 2))", "either");
            Ok(ConversationEdits.Combine(true, "or", "Set.A", "Set.B > 2", "") == "(Set.A) || (Set.B > 2)" && ConversationEdits.Combine(false, "set", "x", "y", "") == "y", "no rule: as before");
            var (db, rec, _) = RunEditsOn(FlowGraph(), "fe-only", ("m1", EditFile(Edit("o", "setCode", "0xK1", fK1, """, "mode": "or", "expression": "true", "only": "Set.B > 0" """))));
            Ok(rec.Edits[0].Applied && Expr(db, "0xK1") == "(Set.A) || ((Set.B > 0) && (true))", "applied: " + Expr(db, "0xK1"));
        }

        Case("flow edit: a condition's rule changed, combined, removed");
        {
            var and = RunEditsOn(FlowGraph(), "fe-cond-and", ("m1", EditFile(Edit("and", "setCode", "0xK1", fK1, """, "mode": "and", "expression": "Set.B > 2" """))));
            Ok(and.rec.Edits[0].Applied && Expr(and.db, "0xK1") == "(Set.A) && (Set.B > 2)", "also only if: " + Expr(and.db, "0xK1"));
            Ok(and.rec.Edits[0].Conditions.Count == 1 && and.rec.Edits[0].Conditions[0].expr == "(Set.A) && (Set.B > 2)", "the new rule is listed for the game's compile check");
            var or = RunEditsOn(FlowGraph(), "fe-cond-or", ("m1", EditFile(Edit("or", "setCode", "0xK1", fK1, """, "mode": "or", "expression": "Set.B > 2" """))));
            Ok(Expr(or.db, "0xK1") == "(Set.A) || (Set.B > 2)", "either: " + Expr(or.db, "0xK1"));
            var always = RunEditsOn(FlowGraph(), "fe-cond-true", ("m1", EditFile(Edit("t", "setCode", "0xK1", fK1, """, "expression": "true" """))));
            Ok(Expr(always.db, "0xK1") == "true" && Outs(always.db, "0xK1") == "0xO2", "removed (always holds): " + Expr(always.db, "0xK1"));
            var empty = RunEditsOn(FlowGraph(), "fe-cond-empty", ("m1", EditFile(Edit("e", "setCode", "0xK1", fK1, """, "expression": " " """),
                Edit("app", "setCode", "0xK1", fK1, """, "mode": "append", "expression": "x" """))));
            Ok(empty.rec.Edits.All(x => !x.Applied) && Expr(empty.db, "0xK1") == "Set.A", "an empty rule, or appending to a rule: refused");
        }

        Case("flow edit: retarget a jump, change and remove links of a hub");
        {
            var (db, rec, _) = RunEditsOn(FlowGraph(), "fe-jump", ("m1", EditFile(
                Edit("j", "relink", "0xJ2", fJ, $$""", "from": "0xL4", "to": {"id": "0xL1", "expect": "{{fL1}}"}"""))));
            Ok(rec.Edits[0].Applied && Node(db, "0xJ2")?["Target"]?.GetValue<string>() == "0xL1", "the jump goes to L1: " + rec.Edits[0].Reason);
            var stale = RunEditsOn(FlowGraph(), "fe-jump-stale", ("m1", EditFile(
                Edit("j", "relink", "0xJ2", fJ, $$""", "from": "0xL3", "to": {"id": "0xL1", "expect": "{{fL1}}"}"""),
                Edit("j2", "relink", "0xJ2", fJ, $$""", "from": "0xL4", "to": {"id": "0xM1", "expect": "{{FpLine("0xC4", "Elsewhere")}}"}"""),
                Edit("j3", "relink", "0xJ2", fJ, $$""", "to": {"id": "0xL1", "expect": "{{fL1}}"}"""))));
            Ok(stale.rec.Edits.All(x => !x.Applied) && Node(stale.db, "0xJ2")?["Target"]?.GetValue<string>() == "0xL4",
                "a jump that goes elsewhere now, a target outside the conversation, no \"from\": refused: " + string.Join(" | ", stale.rec.Edits.Select(x => x.Reason)));
            Ok(stale.rec.Edits[1].Reason.Contains("not part of 'Conv_A'"), "outside: " + stale.rec.Edits[1].Reason);

            var hub = RunEditsOn(FlowGraph(), "fe-hub", ("m1", EditFile(
                Edit("add", "relink", "0xH1", fH1, $$""", "to": {"id": "0xL3", "expect": "{{fL3}}"}"""),
                Edit("swap", "relink", "0xH1", fH1, $$""", "from": "0xL5", "to": {"id": "0xL1", "expect": "{{fL1}}"}"""))));
            Ok(hub.rec.Edits.All(x => x.Applied) && Outs(hub.db, "0xH1") == "0xL1,0xL3", "a link added, another changed in place: " + Outs(hub.db, "0xH1"));
            var rm = RunEditsOn(FlowGraph(), "fe-hub-rm", ("m1", EditFile(
                Edit("rm-last", "relink", "0xH1", fH1, """, "from": "0xL5" """),
                Edit("rm-opt", "relink", "0xL2", FpLine("0xC4", "Question?"), """, "from": "0xK1" """),
                Edit("rm-none", "relink", "0xL2", FpLine("0xC4", "Question?"), """, "from": "0xL5" """))));
            Ok(!rm.rec.Edits[0].Applied && rm.rec.Edits[0].Reason.Contains("nowhere to go") && Outs(rm.db, "0xH1") == "0xL5", "the last link of a hub can't be removed: " + rm.rec.Edits[0].Reason);
            Ok(rm.rec.Edits[1].Applied && Outs(rm.db, "0xL2") == "0xO1", "a branch removed from a menu: " + Outs(rm.db, "0xL2"));
            Ok(!rm.rec.Edits[2].Applied && rm.rec.Edits[2].Reason.Contains("no longer leads to"), "a link that isn't there: refused");
            Ok(Node(rm.db, "0xL1")?["IsStartNode"]?.GetValue<bool>() == true, "start kept");
            var far = RunEditsOn(FlowGraph(), "fe-hub-far", ("m1", EditFile(Edit("far", "relink", "0xH1", fH1, $$""", "to": {"id": "0xM1", "expect": "{{FpLine("0xC4", "Elsewhere")}}"}"""))));
            Ok(!far.rec.Edits[0].Applied && Outs(far.db, "0xH1") == "0xL5", "a hub's new link stays in its container");
            var cond = RunEditsOn(FlowGraph(), "fe-cond-pin", ("m1", EditFile(Edit("c", "relink", "0xK1", fK1, """, "from": "0xO2" """))));
            Ok(cond.rec.Edits[0].Applied && Outs(cond.db, "0xK1") == "", "a condition's branch may be left empty (the option is never offered)");
        }

        Case("flow edit: any node is an anchor (lines before a hub, changes after an instruction, text only on lines)");
        {
            var (db, rec, _) = RunEditsOn(FlowGraph(), "fe-anchor", ("m1", EditFile(
                Edit("before-hub", "gate", "0xH1", fH1, $$""", "entry": "0xN1", "nodes": [{{L("0xC4", "Before the hub", "\"$anchor\"", "0xN1")}}]"""),
                Edit("after-do", "addChanges", "0xI1", fI1, """, "entry": "0xN2", "nodes": [{"$type": "FlowInstruction", "Id": "0xN2", "Expression": "Set.E = 1;", "OutputPins": [{"NextNodeIds": ["$next"]}]}]"""),
                Edit("text-hub", "replaceText", "0xH1", fH1, """, "text": "x" """))));
            Ok(rec.Edits[0].Applied && Outs(db, "0xL4") == "0xN1" && Outs(db, "0xN1") == "0xH1", "lines before a hub: " + Outs(db, "0xL4"));
            Ok(rec.Edits[1].Applied && Outs(db, "0xI1") == "0xN2" && Outs(db, "0xN2") == "0xL5", "changes after an instruction");
            Ok(!rec.Edits[2].Applied && rec.Edits[2].Reason.Contains("only a line"), "a hub has no text to replace: " + rec.Edits[2].Reason);
        }

        Case("flow edit: the prologue is a conversation \"$prologue:<pack>\", in the dialogue index and in edits");
        {
            var db = FlowGraph();
            var files = DialogueIndex.Build(db, "stamp");
            var doc = JsonNode.Parse(files["StoryPack_X"])!;
            var pro = doc["conversations"]!.AsArray().FirstOrDefault(c => c!["name"]!.GetValue<string>() == "$prologue:StoryPack_X");
            Ok(pro?["kind"]?.GetValue<string>() == "prologue" && pro["root"]?.GetValue<string>() == "0xB0" && pro["title"]?.GetValue<string>() == "Prologue", "listed: " + pro?.ToJsonString());
            Ok(doc["dialogues"]!.AsArray().Any(d => d!["root"]!.GetValue<string>() == "0xB0" && d["nodes"]!.AsArray().Any(n => n!["id"]!.GetValue<string>() == "0xM1")), "its nodes are indexed");
            var fM1 = FpLine("0xC4", "Elsewhere");
            var (edb, rec, _) = RunEditsOn(FlowGraph(), "fe-prologue", ("m1", EditFile(
                $$"""{"id": "p1", "op": "replaceText", "conversation": "$prologue:StoryPack_X", "anchor": "0xM1", "expect": "{{fM1}}", "text": "A new start"}""",
                $$$"""{"id": "p2", "op": "relink", "conversation": "$prologue:StoryPack_X", "anchor": "0xJ1", "expect": "{{{fJ}}}", "from": "0xL3", "to": {"id": "0xM1", "expect": "{{{fM1}}}"}}""")));
            Ok(rec.Edits[0].Applied && Node(edb, "0xM1")?["Text"]?.GetValue<string>() == "A new start", "a prologue line rewritten: " + rec.Edits[0].Reason);
            Ok(rec.Edits[1].Applied && Node(edb, "0xJ1")?["Target"]?.GetValue<string>() == "0xM1", "its jump retargeted to the line the same mod rewrote: " + rec.Edits[1].Reason);
        }
    }

    // ---- Stage directions of the game's lines, and relinks that wait on a rule (Story Kit 0.3.0, dialogue format 11) ----

    const string SD3 = "AddConversant(\\\"Monica\\\"); PlayMusic(\\\"S_A\\\", \\\"S_A_Loop\\\")";
    /// <summary>FlowGraph() with stage directions on L3: AddConversant("Monica"); PlayMusic("S_A", "S_A_Loop").</summary>
    static MemDb StageGraph()
    {
        var db = FlowGraph();
        db.T["FlowDialogueFragmentData"] = db.T["FlowDialogueFragmentData"].Replace(
            "\"Id\": \"0xL3\", \"Parent\": \"0xA0\", \"Text\": \"Good\", \"MenuText\": \"\", \"StageDirections\": \"\"",
            "\"Id\": \"0xL3\", \"Parent\": \"0xA0\", \"Text\": \"Good\", \"MenuText\": \"\", \"StageDirections\": \"" + SD3 + "\"");
        return db;
    }

    static void StageDirectionCases()
    {
        const string sd = "AddConversant(\"Monica\"); PlayMusic(\"S_A\", \"S_A_Loop\")";
        var fNew = Fingerprint.Node(P, "0xC4", "Good", "", "", sd);
        var fOld = FpLine("0xC4", "Good");
        string Sd(MemDb db, string id) => Node(db, id)?["StageDirections"]?.GetValue<string>();

        Case("fingerprint: a line's stage directions are part of it from dialogue format 11; a line without keeps its old one");
        {
            Ok(fNew != fOld, "with stage directions: a new fingerprint");
            Ok(Fingerprint.Node(P, "0xC4", "Good", "", "", "") == fOld && Fingerprint.Node(P, "0xC4", "Good", "", "", "  ") == fOld, "without: the same as before");
            var node = Node(StageGraph(), "0xL3");
            Ok(Fingerprint.Node(P, node) == fNew && Fingerprint.NodeFits(P, node, fOld) && Fingerprint.NodeFits(P, node, fNew), "both forms fit the node");
            Ok(!Fingerprint.NodeFits(P, node, Fingerprint.Node(P, "0xC4", "Good", "", "", "AddConversant(\"Monica\")")), "other stage directions don't");
            var files = DialogueIndex.Build(StageGraph(), "stamp");
            var l3 = JsonNode.Parse(files["StoryPack_X"])!["dialogues"]!.AsArray().SelectMany(d => d!["nodes"]!.AsArray()).First(n => n!["id"]!.GetValue<string>() == "0xL3")!;
            Ok(l3["f"]!.GetValue<string>() == fNew && l3["sd"]!.GetValue<string>() == sd, "the dialogue index writes the new fingerprint: " + l3.ToJsonString());
        }

        Case("flow edit: a line's stage directions set, added to, a call removed");
        {
            var (db, rec, _) = RunEditsOn(StageGraph(), "sd-ops", ("m1", EditFile(
                Edit("rm", "setCode", "0xL3", fNew, """, "field": "StageDirections", "mode": "remove", "expression": "AddConversant( \"Monica\" );" """),
                Edit("add", "setCode", "0xL3", fNew, """, "field": "StageDirections", "mode": "append", "expression": "UnlockAchievement(\"X\")" """))));
            Ok(rec.Edits.All(x => x.Applied), "applied: " + string.Join(" | ", rec.Edits.Select(x => x.Reason)));
            Ok(Sd(db, "0xL3") == "PlayMusic(\"S_A\", \"S_A_Loop\"); UnlockAchievement(\"X\")", "Monica no longer joins; an achievement added: " + Sd(db, "0xL3"));
            Ok(Node(db, "0xL3")?["Text"]?.GetValue<string>() == "Good" && Outs(db, "0xL3") == "0xI1", "text and links unchanged");
            var set = RunEditsOn(StageGraph(), "sd-set", ("m1", EditFile(Edit("s", "setCode", "0xL3", fNew, """, "field": "StageDirections", "expression": "" """),
                Edit("s2", "setCode", "0xL4", FpLine("0xC4", "Bad"), """, "field": "StageDirections", "expression": "PlaySoundEffect(\"Congress\")" """))));
            Ok(set.rec.Edits.All(x => x.Applied) && Sd(set.db, "0xL3") == "" && Sd(set.db, "0xL4") == "PlaySoundEffect(\"Congress\")", "cleared, and set on a line that had none: " + Sd(set.db, "0xL4"));
        }

        Case("flow edit: stage directions are guarded by the fingerprint");
        {
            var old = RunEditsOn(StageGraph(), "sd-old", ("m1", EditFile(Edit("o", "setCode", "0xL3", fOld, """, "field": "StageDirections", "expression": "" """),
                Edit("t", "replaceText", "0xL3", fOld, """, "text": "Fine" """))));
            Ok(!old.rec.Edits[0].Applied && old.rec.Edits[0].Reason.Contains("older dialogue index") && Sd(old.db, "0xL3") == sd, "an old fingerprint can't change stage directions: " + old.rec.Edits[0].Reason);
            Ok(old.rec.Edits[1].Applied && Node(old.db, "0xL3")?["Text"]?.GetValue<string>() == "Fine", "but an old edit of the text still applies (format 10 edits keep working)");
            var stale = RunEditsOn(StageGraph(), "sd-stale", ("m1", EditFile(Edit("s", "setCode", "0xL3", Fingerprint.Node(P, "0xC4", "Good", "", "", "AddConversant(\"Monica\")"), """, "field": "StageDirections", "expression": "" """))));
            Ok(!stale.rec.Edits[0].Applied && stale.rec.Edits[0].Reason.Contains("the game changed"), "the game changed them: refused: " + stale.rec.Edits[0].Reason);
            var gone = RunEditsOn(StageGraph(), "sd-gone", ("m1", EditFile(
                Edit("g", "setCode", "0xL3", fNew, """, "field": "StageDirections", "mode": "remove", "expression": "AddConversant(\"Deana\")" """),
                Edit("w", "setCode", "0xL3", fNew, """, "field": "StageDirections", "mode": "and", "expression": "x" """),
                Edit("o", "setCode", "0xL3", fNew, """, "field": "StageDirections", "expression": "x()", "only": "Set.A" """),
                Edit("i", "setCode", "0xI1", Fingerprint.Node("FlowInstruction", "", "", "", "Set.B += 1;"), """, "field": "StageDirections", "expression": "x()" """),
                Edit("f", "setCode", "0xL3", fNew, """, "field": "Text", "expression": "x" """))));
            Ok(gone.rec.Edits.All(x => !x.Applied) && Sd(gone.db, "0xL3") == sd, "a call that isn't there, a rule's mode, \"only\", an instruction, another field: refused: " + string.Join(" | ", gone.rec.Edits.Select(x => x.Reason)));
            var two = RunEditsOn(StageGraph(), "sd-two", ("m1", EditFile(Edit("a", "setCode", "0xL3", fNew, """, "field": "StageDirections", "mode": "remove", "expression": "AddConversant(\"Monica\")" """))),
                ("m2", EditFile(Edit("b", "setCode", "0xL3", fNew, """, "field": "StageDirections", "mode": "append", "expression": "x()" """))));
            Ok(two.recs[0].Edits[0].Applied && !two.rec.Edits[0].Applied && two.rec.Edits[0].Reason.Contains("mod 'm1'"), "another mod's later change no longer fits: " + two.rec.Edits[0].Reason);
            Ok(ConversationEdits.StageCalls("A(\"x; y\");B() ;; C()").Count == 3 && ConversationEdits.SameCall("A( \"a b\" )", "A(\"a b\")") && !ConversationEdits.SameCall("A(\"a b\")", "A(\"ab\")"),
                "calls split at ; outside quotes; spaces inside quotes count");
        }
    }

    static void RelinkOnlyCases()
    {
        var fH1 = Fingerprint.Node("FlowHub", "", "", "", "");
        var fJ = Fingerprint.Node("FlowJump", "", "", "", "");
        var fL1 = FpLine("0xC4", "Hello"); var fL3 = FpLine("0xC4", "Good"); var fL2 = FpLine("0xC4", "Question?");
        var fO1 = FpLine("0xC1", "Yes"); var fO2 = FpLine("0xC1", "No");
        string Expr(MemDb db, string id) => Node(db, id)?["Expression"]?.GetValue<string>();

        Case("flow edit: a relink that holds only while a rule does");
        {
            var (db, rec, _) = RunEditsOn(FlowGraph(), "ro-hub", ("m1", EditFile(
                Edit("swap", "relink", "0xH1", fH1, $$""", "from": "0xL5", "to": {"id": "0xL1", "expect": "{{fL1}}"}, "only": "M.War", "entry": "0xQ1" """))));
            Ok(rec.Edits[0].Applied && Outs(db, "0xH1") == "0xQ1", "the hub leads to the new condition: " + Outs(db, "0xH1") + " " + rec.Edits[0].Reason);
            Ok(Node(db, "0xQ1")?["$file"]?.GetValue<string>() == "FlowConditionData" && Expr(db, "0xQ1") == "M.War" && Outs(db, "0xQ1", 0) == "0xL1" && Outs(db, "0xQ1", 1) == "0xL5",
                "where the rule holds to L1, else to L5 as before");
            Ok(rec.Edits[0].Conditions.Any(c => c.id == "0xQ1" && c.expr == "M.War") && Node(db, "0xQ1")?["Parent"]?.GetValue<string>() == "0xA0", "its rule is listed for the compile check; it sits beside the hub");

            var menu = RunEditsOn(FlowGraph(), "ro-menu", ("m1", EditFile(
                Edit("unlink", "relink", "0xL2", fL2, """, "from": "0xO1", "only": "M.War", "entry": "0xQ2" """),
                Edit("link", "relink", "0xL3", fL3, $$""", "to": {"id": "0xL4", "expect": "{{FpLine("0xC4", "Bad")}}"}, "only": "M.War", "entry": "0xQ3" """))));
            Ok(menu.rec.Edits[0].Applied && Outs(menu.db, "0xL2") == "0xQ2,0xK1" && Outs(menu.db, "0xQ2", 0) == "" && Outs(menu.db, "0xQ2", 1) == "0xO1",
                "an answer taken out of a menu while the rule holds: " + Outs(menu.db, "0xL2"));
            Ok(!menu.rec.Edits[1].Applied && menu.rec.Edits[1].Reason.Contains("answer in a menu"), "a way on added to a plain line only while a rule holds: refused (it would stop there): " + menu.rec.Edits[1].Reason);

            var jump = RunEditsOn(FlowGraph(), "ro-jump", ("m1", EditFile(
                Edit("j", "relink", "0xJ2", fJ, $$""", "from": "0xL4", "to": {"id": "0xL3", "expect": "{{fL3}}"}, "only": "M.War", "entry": "0xQ4" """))));
            Ok(jump.rec.Edits[0].Applied && Node(jump.db, "0xJ2")?["Target"]?.GetValue<string>() == "0xQ4" && Outs(jump.db, "0xQ4", 0) == "0xL3" && Outs(jump.db, "0xQ4", 1) == "0xL4",
                "a jump goes to a condition beside both places: " + jump.rec.Edits[0].Reason);
            var far = RunEditsOn(FlowGraph(), "ro-jump-far", ("m1", EditFile(
                Edit("j", "relink", "0xJ1", fJ, $$""", "conversation": "$prologue:StoryPack_X", "from": "0xL3", "to": {"id": "0xM1", "expect": "{{FpLine("0xC4", "Elsewhere")}}"}, "only": "M.War", "entry": "0xQ5" """)
                    .Replace("\"conversation\": \"Conv_A\", ", ""))));
            Ok(!far.rec.Edits[0].Applied && far.rec.Edits[0].Reason.Contains("same part"), "a jump whose old and new places are in different parts: refused: " + far.rec.Edits[0].Reason);
            var noId = RunEditsOn(FlowGraph(), "ro-noid", ("m1", EditFile(
                Edit("n", "relink", "0xH1", fH1, $$""", "from": "0xL5", "to": {"id": "0xL1", "expect": "{{fL1}}"}, "only": "M.War" """),
                Edit("u", "relink", "0xH1", fH1, $$""", "from": "0xL5", "to": {"id": "0xL1", "expect": "{{fL1}}"}, "only": "M.War", "entry": "0xL3" """))));
            Ok(noId.rec.Edits.All(x => !x.Applied) && Outs(noId.db, "0xH1") == "0xL5", "no id, or an id in use: refused: " + string.Join(" | ", noId.rec.Edits.Select(x => x.Reason)));
            var opt = RunEditsOn(Graph(), "ro-opt", ("m1", EditFile(
                Edit("o", "relink", "0xL2", fL2, $$""", "from": "0xO1", "to": {"id": "0xO2", "expect": "{{fO2}}"}, "only": "M.War", "entry": "0xQ6" """))));
            Ok(opt.rec.Edits[0].Applied && Outs(opt.db, "0xL2") == "0xQ6,0xK1" && Outs(opt.db, "0xQ6", 0) == "0xO2" && Outs(opt.db, "0xQ6", 1) == "0xO1", "an answer swapped for another while the rule holds");
        }
    }

    /// <summary>Jumps an earlier edit retargeted or added, and lines that continue at another line of the game.</summary>
    static void JumpAndContinueCases()
    {
        var fJ = Fingerprint.Node("FlowJump", "", "", "", "");
        var fL1 = FpLine("0xC4", "Hello"); var fL3 = FpLine("0xC4", "Good"); var fL4 = FpLine("0xC4", "Bad"); var fL5 = FpLine("0xC4", "Bye");
        string Target(MemDb db, string id) => Node(db, id)?["Target"]?.GetValue<string>();
        string Gate(string id, string anchor, string fp, string node) =>
            Edit(id, "gate", anchor, fp, $$""", "entry": "{{node}}", "nodes": [{{Cond(node, "Set.A", "\"$anchor\"", "\"$next\"")}}]""");
        // J2 jumps to L4.
        string Jump(string to, string fp, string rest = "") => Edit("j", "relink", "0xJ2", fJ, $$""", "from": "0xL4", "to": {"id": "{{to}}", "expect": "{{fp}}"}{{rest}}""");

        Case("flow edit: a jump an edit sent elsewhere follows the edits of the line it goes to now");
        {
            var (db, rec, _) = RunEditsOn(FlowGraph(), "jc-away", ("m1", EditFile(Jump("0xL3", fL3), Gate("g", "0xL4", fL4, "0xG1"))));
            Ok(rec.Edits.All(x => x.Applied) && Target(db, "0xJ2") == "0xL3", "a rule on the line it went to before leaves it alone: " + Target(db, "0xJ2"));
            var there = RunEditsOn(FlowGraph(), "jc-there", ("m1", EditFile(Jump("0xL3", fL3), Gate("g", "0xL3", fL3, "0xG1"))));
            Ok(Target(there.db, "0xJ2") == "0xG1" && Target(there.db, "0xJ1") == "0xG1", "a rule on the line it goes to now is asked first, as by the jump the game sends there: " + Target(there.db, "0xJ2"));
            var ruled = RunEditsOn(FlowGraph(), "jc-ruled", ("m1", EditFile(Jump("0xL3", fL3, """, "only": "M.War", "entry": "0xQ1" """), Gate("g", "0xL4", fL4, "0xG1"))));
            Ok(Target(ruled.db, "0xJ2") == "0xQ1" && Outs(ruled.db, "0xQ1", 0) == "0xL3" && Outs(ruled.db, "0xQ1", 1) == "0xG1", $"retargeted only while a rule holds: {Target(ruled.db, "0xJ2")} → [{Outs(ruled.db, "0xQ1", 0)} | {Outs(ruled.db, "0xQ1", 1)}]");
            var twice = RunEditsOn(FlowGraph(), "jc-twice", ("m1", EditFile(Gate("g1", "0xL4", fL4, "0xG1"))), ("m2", EditFile(Gate("g2", "0xL4", fL4, "0xG2"))));
            Ok(Target(twice.db, "0xJ2") == "0xG1" && Outs(twice.db, "0xG1") == "0xG2" && Outs(twice.db, "0xG2") == "0xL4", $"two rules on one line are both asked: J2→{Target(twice.db, "0xJ2")}→{Outs(twice.db, "0xG1")}→{Outs(twice.db, "0xG2")}");
        }

        Case("flow edit: a new jump follows a later edit of the line it goes to; a failed edit leaves the jumps as they were");
        {
            var add = Edit("new", "insertAfter", "0xL1", fL1, """, "entry": "0xNJ", "nodes": [{"$type": "FlowJump", "Id": "0xNJ", "Target": "0xL4", "OutputPins": []}]""");
            var (db, rec, _) = RunEditsOn(FlowGraph(), "jc-new", ("m1", EditFile(add, Gate("g", "0xL4", fL4, "0xG1"))));
            Ok(rec.Edits.All(x => x.Applied) && Outs(db, "0xL1") == "0xNJ" && Target(db, "0xNJ") == "0xG1", "the added jump goes through the rule: " + Target(db, "0xNJ") + string.Join(" | ", rec.Edits.Select(x => x.Reason)));
            var bad = RunEditsOn(FlowGraph(), "jc-rollback", ("m1", EditFile(
                Edit("bad", "gate", "0xL4", fL4, $$""", "entry": "0xG9", "nodes": [{{Cond("0xG9", "Set.A", "\"$anchor\"", "\"$nowhere\"")}}]"""), Gate("g", "0xL4", fL4, "0xG1"))));
            Ok(!bad.rec.Edits[0].Applied && bad.rec.Edits[1].Applied && Target(bad.db, "0xJ2") == "0xG1", "after a failed edit: " + Target(bad.db, "0xJ2"));
        }

        Case("conversation edit: added lines that continue at another line wait on the rule");
        {
            var to = $$""", "to": {"id": "0xL4", "expect": "{{fL4}}"}""";
            string Lines(string op, string anchor, string fp, string end, string rest) => Edit("x", op, anchor, fp,
                rest + $$""", "entry": "0xG1", "nodes": [{{Cond("0xG1", "Set.A", "\"0xN1\"", "\"$next\"")}}, {{L("0xC4", "New", end, "0xN1")}}]""");
            var (db, rec, _) = RunEdits("jc-guard", ("m1", EditFile(Lines("insertAfter", "0xL1", fL1, "\"$to\"", to))));
            Ok(rec.Edits[0].Applied && Outs(db, "0xN1") == "0xL4" && Outs(db, "0xG1", 1) == "0xL2", $"while it fails the game's own way on plays: {Outs(db, "0xG1", 1)}; the lines go to {Outs(db, "0xN1")}");
            var older = RunEdits("jc-older", ("m1", EditFile(Edit("x", "insertAfter", "0xL1", fL1, to + $$""", "entry": "0xN1", "nodes": [{{L("0xC4", "New", "\"$next\"", "0xN1")}}]"""))));
            Ok(Outs(older.db, "0xN1") == "0xL4", "an edit exported before, whose lines end on \"$next\", still continues at the picked line: " + Outs(older.db, "0xN1"));

            // L5 is the last line.
            var last = RunEdits("jc-last", ("m1", EditFile(Lines("insertAfter", "0xL5", fL5, "\"$to\"", to))));
            Ok(last.rec.Edits[0].Applied && Outs(last.db, "0xL5") == "0xG1" && !Node(last.db, "0xL5")!["IsExitNode"]!.GetValue<bool>() && Outs(last.db, "0xN1") == "0xL4" && !Node(last.db, "0xN1")!["IsExitNode"]!.GetValue<bool>(),
                "after the last line they continue at the picked line: " + Outs(last.db, "0xN1"));
            Ok(Outs(last.db, "0xG1", 1) == "" && Node(last.db, "0xG1")!["IsExitNode"]!.GetValue<bool>(), "and while the rule fails the conversation ends there, as it did");
            var lastOlder = RunEdits("jc-lastolder", ("m1", EditFile(Edit("x", "insertAfter", "0xL5", fL5, to + $$""", "entry": "0xN1", "nodes": [{{L("0xC4", "New", "\"$next\"", "0xN1")}}]"""))));
            Ok(Outs(lastOlder.db, "0xN1") == "0xL4" && !Node(lastOlder.db, "0xN1")!["IsExitNode"]!.GetValue<bool>(), "an older edit there too: " + Outs(lastOlder.db, "0xN1"));
            var lastRuled = RunEdits("jc-lastruled", ("m1", EditFile(Lines("insertAfter", "0xL5", fL5, "\"$next\"", to))));
            Ok(Outs(lastRuled.db, "0xG1", 1) == "" && Outs(lastRuled.db, "0xN1") == "", "an older one behind a rule keeps ending there");
        }

        Case("conversation edit: a scene behind a rule");
        {
            const string scene = """{"$type": "FlowFragment", "Id": "0xS0", "OutputPins": [{"NextNodeIds": ["$next"]}]}, {"$type": "FlowDialogueFragment", "Id": "0xS1", "Parent": "0xS0", "IsStartNode": true, "Speaker": "0xC4", "Text": "Meanwhile", "OutputPins": []}""";
            var (db, rec, _) = RunEdits("jc-scene", ("m1", EditFile(Edit("x", "addScene", "0xL1", fL1, $$""", "entry": "0xG1", "nodes": [{{Cond("0xG1", "Set.A", "\"0xS0\"", "\"$next\"")}}, {{scene}}]"""))));
            Ok(rec.Edits[0].Applied && Outs(db, "0xL1") == "0xG1" && Outs(db, "0xG1") == "0xS0" && Outs(db, "0xG1", 1) == "0xL2" && Outs(db, "0xS0") == "0xL2", "plays only while the rule holds: " + rec.Edits[0].Reason);
            var bad = RunEdits("jc-scene-bad", ("m1", EditFile(Edit("x", "addScene", "0xL1", fL1, $$""", "entry": "0xG1", "nodes": [{{Cond("0xG1", "Set.A", "\"$next\"", "\"0xS0\"")}}, {{scene}}]"""))));
            Ok(!bad.rec.Edits[0].Applied && bad.rec.Edits[0].Reason.Contains("entry"), "a condition that doesn't lead to the scene is refused: " + bad.rec.Edits[0].Reason);
        }

        Case("conversation edit: lines that end the conversation don't make what they cut off a start");
        {
            var db0 = Graph();
            db0.T["FlowDialogueFragmentData"] = db0.T["FlowDialogueFragmentData"].Replace(", \"IsStartNode\": true", "");
            var (db, rec, _) = RunEditsOn(db0, "jc-cut", ("m1", EditFile(Edit("x", "insertAfter", "0xL1", fL1, $$""", "entry": "0xN1", "nodes": [{{L("0xC4", "The end", "", "0xN1")}}]"""))));
            Ok(rec.Edits[0].Applied && Node(db, "0xL1")!["IsStartNode"]?.GetValue<bool>() == true && Node(db, "0xL2")!["IsStartNode"]?.GetValue<bool>() != true, "L1 is marked as the start before L2 is cut off");
        }
    }

    /// <summary>Comments and trailing commas, which mod files may have, also inside an item, a patch and a new node.</summary>
    static void ForgivingItemCases()
    {
        Case("mod files: comments and trailing commas inside an item");
        {
            var sm = NewStoryMods("forgive");
            Mod(sm, "1-a", M("a"),
                ("NewsData.json", """
                    {"items": [ // the news
                      {"NameInDatabase": "News_M1", /* its text */ "NewsProperties": {"Title": "t", "Tags": ["a", "b",],}, },
                    ]}
                    """),
                ("ConversationData.json", """
                    {"items": [{"NameInDatabase": "Conv_A", "$patch": true, // only the title
                      "ConversationProperties": {"Title": "New",},}]}
                    """),
                ("_ConversationEdits.json", EditFile(Edit("e", "insertAfter", "0xL1", FpLine("0xC4", "Hello"),
                    """, "entry": "0xN1", "nodes": [{"$type": "FlowDialogueFragment", "Id": "0xN1", "Speaker": "0xC4", /* new */ "Text": "New", "OutputPins": [{"NextNodeIds": ["$next",]},],}]"""))));
            var game = Graph();
            game.T["NewsData"] = """{"items": []}""";
            var (db, recs, _) = Load(sm, game);
            Ok(recs.All(r => r.Error == null && r.Problems.Count == 0), "no file is left out: " + string.Join(" | ", recs.Select(r => r.Error).Concat(recs.SelectMany(r => r.Problems)).Where(x => x != null)));
            var news = db.T.TryGetValue("NewsData", out var nt) ? JsonNode.Parse(nt)?["items"]?[0] : null;
            Ok(news?["NewsProperties"]?["Title"]?.GetValue<string>() == "t" && news["NewsProperties"]["Tags"]!.AsArray().Count == 2, "the new item is in the game: " + news?.ToJsonString());
            Ok(JsonNode.Parse(db.T["ConversationData"])!["items"]![0]!["ConversationProperties"]!["Title"]!.GetValue<string>() == "New", "the patch is applied");
            Ok(Outs(db, "0xL1") == "0xN1" && Outs(db, "0xN1") == "0xL2", "the edit's new line is in");
        }
    }

    static void TextVersionRowCases()
    {
        Case("text versions: which instructions may run again whenever their text is shown");
        {
            string K(string s) => TextVersionRow.Keeps(s);
            Ok(K("Variable[\"M.Text_A\"] = \"Said; \\\"well\\\" -- done\"") == "M.Text_A" && K("Variable[\"M.T\"] = \"a \" .. tostring(Variable[\"M.N\"]) .. \".\"") == "M.T", "a text version, with values of others");
            // as the editor writes a number with separators, a text of parts, one that falls back on the game's text, one written once
            Ok(K("Variable[\"M.T\"] = \"Up \" .. (function(n) n = math.floor(tonumber(n) or 0) local neg = n < 0 if neg then n = -n end local s = \"\" while n >= 1000 do local r = n % 1000 s = \",\" .. (r < 10 and \"00\" or (r < 100 and \"0\" or \"\")) .. tostring(r) .. s n = math.floor(n / 1000) end s = tostring(n) .. s return s end)(Variable[\"M.N\"])") == "M.T", "a formatted number");
            Ok(K("Variable[\"M.T\"] = (function()\nlocal out, para = \"\", \"\"\nlocal function add(s, tight) if s ~= nil and s ~= \"\" then para = para .. s end end\nif Variable[\"M.A\"] == true and Variable[\"M.K\" .. 1] ~= \"x\" then add(\"a\") elseif Variable[\"M.N\"] >= 2 then add(\"b\", true) end\nfor kk = 1, 3 do k = kk if Variable[\"M.F\" .. k] == true then add(Variable[\"M.X_P\" .. k]) end end\nreturn out\nend)()") == "M.T", "a text made of parts");
            Ok(K("Variable[\"M.T\"] = (function() local s = \"\" if s == nil or s == \"\" then return Variable[\"M.TextGame_T\"] or \"\" end return \"\\n\\n\" .. s end)()") == "M.T", "one that falls back on the game's text");
            Ok(K("Variable[\"M.T\"] = \"x\"\nVariable[\"M.T_Written\"] = true -- written once") == "M.T", "a text written once");
            Ok(K("Variable[\"M.T\"] = \"x\";") == "M.T" && K(" Variable[\"M.B\"] = not Variable[\"M.A\"]") == "M.B", "a \";\" at the end; a yes/no");
            Ok(K("Variable[\"M.N\"] = Variable[\"M.N\"] + 1") == null && K("Variable[\"M.N\"] = (Variable['M.N'] or 0) + 1") == null, "a counter is left to the game");
            Ok(K("Variable[\"M.T\"] = \"x\"\nVariable[\"M.N\"] = Variable[\"M.N\"] + 1") == null && K("Variable[\"M.T\"] = \"x\" Variable[Variable[\"M.P\"]] = true") == null, "so is one that sets something else too");
            Ok(K("Variable[\"M.T\"] = \"x\"\nStartObjective(\"O\")") == null && K("Variable[\"M.T\"] = \"x\"; StartObjective(\"O\")") == null && K("Variable[\"M.T\"] = \"x\" if Variable[\"M.A\"] then Give() end") == null, "or does something else");
            Ok(K("Variable[\"M.T\"] == \"x\"") == null && K("M.T = \"x\";") == null && K("") == null && K(null) == null && K("Variable[\"M.T\"] = ") == null, "what is no assignment in Lua");
        }
    }

    static void WarSaveCases()
    {
        Case("war: the saves of another story keep the war's variables when a mod's war is in it");
        {
            MemDb Db(string packs) => new()
            {
                T =
                {
                    ["_StoryPacks"] = """
                        {"settings": {"x": 1}, "items": [
                          {"NameInDatabase": "StoryPack_Main", "VariableSets": ["BaseGame", "BaseGameSetup"]},
                          {"NameInDatabase": "StoryPack_Rizia", "VariableSets": ["RiziaDLC", "RiziaDLCSetup", "StoryKit_Saved"]},
                          {"NameInDatabase": "StoryPack_Stories_NeutralLens", "VariableSets": ["MediaStory"]}]}
                        """,
                    ["OperationData"] = $$"""{"items": [{"NameInDatabase": "Operation_1", "StoryPacks": ["StoryPack_Rizia"]}, {"NameInDatabase": "Mod_Op"{{packs}}}]}""",
                }
            };
            string Sets(MemDb db, int pack) => string.Join(",", JsonNode.Parse(db.T["_StoryPacks"])!["items"]![pack]!["VariableSets"]!.AsArray().Select(x => x!.GetValue<string>()));
            var lens = Db(""", "StoryPacks": ["StoryPack_Stories_NeutralLens"]""");
            Ok(WarSaves.KeepWar(lens, new[] { "Mod_Op" }).SequenceEqual(new[] { "StoryPack_Stories_NeutralLens" }) && Sets(lens, 2) == "MediaStory,RiziaDLC,RiziaDLCSetup" && Sets(lens, 0) == "BaseGame,BaseGameSetup",
                "The Neutral Lens's saves keep Rizia's sets; the other stories' are as they were: " + Sets(lens, 2));
            Ok(WarSaves.KeepWar(lens, new[] { "Mod_Op" }).Count == 0 && JsonNode.Parse(lens.T["_StoryPacks"])!["settings"]!["x"]!.GetValue<int>() == 1, "once; the rest of the file is kept");
            var every = Db("");
            Ok(WarSaves.KeepWar(every, new[] { "Mod_Op" }).Count == 2, "an operation that names no story is in all");
            var rizia = Db(""", "StoryPacks": ["StoryPack_Rizia"]"""); var was = rizia.T["_StoryPacks"];
            Ok(WarSaves.KeepWar(rizia, new[] { "Mod_Op" }).Count == 0 && rizia.T["_StoryPacks"] == was && WarSaves.KeepWar(Db(""), Array.Empty<string>()).Count == 0, "a war in Rizia, or none, changes nothing");
        }
        Case("war: which operations keep the changes that ran once");
        {
            WarOpSpec Op(bool once, string code) => new() { Operation = "Mod_Op", Events = new() { new WarEvent { On = "capture", Tile = "1", To = "Player", Fragment = "F", Instruction = code, Once = once } } };
            Ok(WarSaves.HasOnce(Op(true, "Set.A = true;")) && !WarSaves.HasOnce(Op(false, "Set.A = true;")) && !WarSaves.HasOnce(Op(true, null)) && !WarSaves.HasOnce(new WarOpSpec()), "only one with changes that happen once (a scene that opens once is the game's to keep)");
        }
        Case("saves: moddingkit/active.json belongs to the active save it was written with");
        {
            var dir = Path.Combine(_root, "active"); Directory.CreateDirectory(dir);
            string a = Path.Combine(dir, "active.json"), s = Path.Combine(dir, "save"); File.WriteAllText(a, "{}"); File.WriteAllText(s, "");
            var t = new DateTime(2026, 1, 1, 12, 0, 0, DateTimeKind.Utc);
            File.SetLastWriteTimeUtc(a, t); File.SetLastWriteTimeUtc(s, t.AddSeconds(3));
            Ok(SaveImportKit.WrittenTogether(a, s), "seconds apart");
            File.SetLastWriteTimeUtc(s, t.AddDays(20));
            Ok(!SaveImportKit.WrittenTogether(a, s), "weeks apart: another game's");
        }
    }

    static void ExpectCases()
    {
        static MemDb Db()
        {
            var db = Game();
            db.T["NewsData"] = """{"items": [{"Id": "0x70", "NameInDatabase": "News_A", "NewsProperties": {"Title": "Old title", "Description": "Old text", "Tags": [{"T": "a"}]}}]}""";
            return db;
        }
        var fT = Fingerprint.Text("Old title"); var fD = Fingerprint.Text("Old text");

        Case("$expect: a patch applies only to the text it was written for");
        {
            var sm = NewStoryMods("ex-1");
            Mod(sm, "01_m1", M("m1"), ("NewsData.json", $$$"""
{"items": [
                {"NameInDatabase": "News_A", "$patch": true, "$expect": {"NewsProperties.Title": "{{{fT}}}"}, "NewsProperties": {"Title": "New title"}},
                {"NameInDatabase": "News_A", "$patch": true, "$expect": {"NewsProperties.Description": "0badf00d"}, "NewsProperties": {"Description": "lost"}}
            ]}
"""));
            var (db, recs, _) = Load(sm, Db());
            var p = ItemBy(db, "NewsData", "NameInDatabase", "News_A")!["NewsProperties"]!;
            Ok(p["Title"]!.GetValue<string>() == "New title" && p["Description"]!.GetValue<string>() == "Old text", "matching patch applied, mismatching left out: " + p.ToJsonString());
            Ok(recs[0].NotExpected.Count == 1 && recs[0].NotExpected[0].Contains("game changed NewsProperties.Description") && recs[0].ToString().Contains("NOT changed"), "reported: " + recs[0]);
            Ok(!p.AsObject().ContainsKey("$expect") && !ItemBy(db, "NewsData", "NameInDatabase", "News_A")!.ContainsKey("$expect"), "$expect is not written to the game");
        }

        Case("$expect: checked against the game's own text; a change by an earlier mod is applied on top and reported");
        {
            var sm = NewStoryMods("ex-2");
            Mod(sm, "01_m1", M("m1"), ("NewsData.json", """{"items": [{"NameInDatabase": "News_A", "$patch": true, "NewsProperties": {"Title": "m1 title"}}]}"""));
            Mod(sm, "02_m2", M("m2"), ("NewsData.json", $$$"""{"items": [{"NameInDatabase": "News_A", "$patch": true, "$expect": {"NewsProperties.Title": "{{{fT}}}"}, "$appendText": {"NewsProperties.Title": " (m2)"}}]}"""));
            var (db, recs, _) = Load(sm, Db());
            Ok(ItemBy(db, "NewsData", "NameInDatabase", "News_A")!["NewsProperties"]!["Title"]!.GetValue<string>() == "m1 title (m2)", "applied on top of m1");
            Ok(recs[1].Problems.Any(x => x.Contains("already changed by mod 'm1'")), "clash reported: " + string.Join(" | ", recs[1].Problems));
        }

        Case("$appendText / $prependText, paths into lists, non-text fingerprints");
        {
            var sm = NewStoryMods("ex-3");
            var fTags = Fingerprint.Value(JsonNode.Parse("""[{"T": "a"}]"""));
            Mod(sm, "01_m1", M("m1"), ("NewsData.json", $$$"""
{"items": [{"NameInDatabase": "News_A", "$patch": true,
                "$expect": {"NewsProperties.Description": "{{{fD}}}", "NewsProperties.Tags": "{{{fTags}}}", "NewsProperties.Tags.0.T": "{{{Fingerprint.Text("a")}}}"},
                "$appendText": {"NewsProperties.Description": "\n\n{ModText.T1}", "NewsProperties.Tags.0.T": "b"},
                "$prependText": {"NewsProperties.Title": "Breaking: "}}]}
"""));
            var (db, recs, _) = Load(sm, Db());
            var p = ItemBy(db, "NewsData", "NameInDatabase", "News_A")!["NewsProperties"]!;
            Ok(p["Description"]!.GetValue<string>() == "Old text\n\n{ModText.T1}" && p["Title"]!.GetValue<string>() == "Breaking: Old title" && p["Tags"]![0]!["T"]!.GetValue<string>() == "ab",
                "texts joined: " + p.ToJsonString());
            Ok(recs[0].Problems.Count == 0 && recs[0].NotExpected.Count == 0, "no problems: " + recs[0]);
        }

        Case("$andRule: a game scene and rows of a game instruction run only while a rule holds");
        {
            var game = """
{"items": [
  {"NameInDatabase": "Turn05_Talks", "StoryFragmentProperties": {"StoryFragmentCondition": ""}},
  {"NameInDatabase": "Turn04_Offer", "StoryFragmentProperties": {"StoryFragmentCondition": "Game.Budget >= 2"}},
  {"NameInDatabase": "Support_Part1", "ConditionalInstructionProperties": {"ConditionalInstructions": [
    {"Condition": "Game.Turn == 4", "Instruction": "Game.Reports_Turn04_Ban = true"},
    {"Condition": "Game.Turn == 5 || Game.X", "Instruction": "Game.Reports_Turn05_Other = true"},
    {"Condition": "", "Instruction": "Game.Reports_Turn04_Ban2 = true; Game.Reports_Turn04_Ban = true"}]}},
  {"NameInDatabase": "Manus", "ConditionalInstructionProperties": {"ConditionalInstructions": [{"Condition": "Game.A", "Instruction": "Game.B = true"}]}}
]}
""";
            var mod = JsonDocument.Parse("""
{"items": [
  {"NameInDatabase": "Turn05_Talks", "$patch": true, "$andRule": {"StoryFragmentProperties.StoryFragmentCondition": "M.War == false"}},
  {"NameInDatabase": "Turn04_Offer", "$patch": true, "$andRule": {"StoryFragmentProperties.StoryFragmentCondition": "M.War == false"}},
  {"NameInDatabase": "Turn04_Offer", "$patch": true, "$andRule": {"StoryFragmentProperties.StoryFragmentCondition": "M.War == false"}},
  {"NameInDatabase": "Support_Part1", "$patch": true, "$andRule": {"ConditionalInstructionProperties.ConditionalInstructions.*.Condition": {"rule": "M.War == false || M.Y", "where": {"Instruction": "Reports_Turn04_Ban"}}}},
  {"NameInDatabase": "Manus", "$patch": true, "$andRule": {"ConditionalInstructionProperties.ConditionalInstructions.*.Condition": "M.Z == false"}},
  {"NameInDatabase": "Manus", "$patch": true, "$andRule": {"ConditionalInstructionProperties.ConditionalInstructions.*.Condition": {"rule": "M.Q", "where": {"Instruction": "NoSuchRow"}}}}
]}
""").RootElement;
            var rec = new MergeRecord { ModId = "m", File = "ConversationData" };
            var outJson = JsonNode.Parse(JsonMerge.Merge(game, mod, rec))!["items"]!.AsArray();
            string Cond(int i) => outJson[i]!["StoryFragmentProperties"]!["StoryFragmentCondition"]!.GetValue<string>();
            string Row(int i, int r) => outJson[i]!["ConditionalInstructionProperties"]!["ConditionalInstructions"]![r]!["Condition"]!.GetValue<string>();
            Ok(Cond(0) == "(M.War == false)", "an empty rule becomes the mod's: " + Cond(0));
            Ok(Cond(1) == "(Game.Budget >= 2) && (M.War == false)", "the game's rule kept, the mod's added once: " + Cond(1));
            Ok(Row(2, 0) == "(Game.Turn == 4) && (M.War == false || M.Y)" && Row(2, 1) == "Game.Turn == 5 || Game.X" && Row(2, 2) == "(M.War == false || M.Y)",
                "only the rows that publish the report: " + outJson[2]!.ToJsonString());
            Ok(Row(3, 0) == "(Game.A) && (M.Z == false)", "every row without \"where\": " + Row(3, 0));
            Ok(rec.Problems.Count == 1 && rec.Problems[0].Contains("nothing at") && rec.Problems[0].Contains("NoSuchRow"), "a row that isn't there is reported: " + string.Join(" | ", rec.Problems));
            Ok(!outJson.ToJsonString().Contains("$andRule"), "$andRule is not written to the game");
        }

        Case("$valueFrom: a variable starts with a game text, without copying it");
        {
            var sm = NewStoryMods("ex-4");
            Mod(sm, "01_m1", M("m1"), ("_Variables.json", $$$"""
{"items": [
                {"id": "mt1", "name": "ModText.T1", "type": "String", "$valueFrom": {"file": "NewsData", "name": "News_A", "field": "NewsProperties.Description", "expect": "{{{fD}}}"}},
                {"id": "mt2", "name": "ModText.T2", "type": "String", "$valueFrom": {"file": "NewsData", "name": "News_A", "field": "NewsProperties.Description", "expect": "00000000"}}
            ]}
"""), ("NewsData.json", """{"items": [{"NameInDatabase": "News_A", "$patch": true, "NewsProperties": {"Description": "{ModText.T1}"}}]}"""));
            var (db, recs, _) = Load(sm, Db());
            var vars = Items(db, "_Variables").OfType<JsonObject>().ToDictionary(v => v["name"]!.GetValue<string>());
            Ok(vars["ModText.T1"]["value"]!.GetValue<string>() == "Old text" && !vars["ModText.T1"].ContainsKey("$valueFrom"), "value from the game's own text (before the mod's patch)");
            Ok(vars["ModText.T2"]["value"]!.GetValue<string>() == "", "a changed source leaves it empty");
            Ok(recs.Any(r => r.Problems.Any(x => x.Contains("game changed NewsData/News_A"))), "and is reported");
        }
    }

    // --- kit files and war operations (runtime/KitFiles.cs, WarKit.cs, WarIndex.cs) ---
    static string KitMod(string storyMods, string folder, string manifest, (string name, string content)[] kit, params (string name, object content)[] data)
    {
        var dir = Mod(storyMods, folder, manifest, data);
        Directory.CreateDirectory(Path.Combine(dir, "kit"));
        foreach (var (name, content) in kit) File.WriteAllText(Path.Combine(dir, "kit", name), content);
        return dir;
    }
    static MemDb WarGame()
    {
        var db = Game();
        db.T["OperationData"] = """{"items": [{"Id": "0x90", "NameInDatabase": "Operation_1", "OperationProperties": {"Phases": ["WarFragment_1_1"]}}]}""";
        return db;
    }
    const string OpData = """{"items": [{"Id": "0x91", "NameInDatabase": "Mod_Op", "OperationProperties": {"Phases": ["Mod_Op_1"]}}]}""";
    static WarOpSpec One(string json, List<string> problems = null)
    {
        using var doc = JsonDocument.Parse(json);
        var ops = WarKit.Parse(doc.RootElement, "m", problems ?? new());
        return ops.FirstOrDefault();
    }
    /// <summary>A small template: tiles 1-4 land (2 a mountain), S1 sea; one unconditional setup and a rule's layout.</summary>
    static WarOpSpec Template() => One("""
        {"format": 1, "items": [{"operation": "Operation_1",
          "tiles": ["1", "2", "3", "4", "S1"], "supplyLines": [["1", "2", "3"]],
          "tileSetups": [{"when": "", "tiles": [
            {"tile": "1", "type": "Land", "ground": "Default", "owner": "Player", "fort": 0, "defence": "None", "flags": ["deployment"]},
            {"tile": "2", "type": "Land", "ground": "Mountain", "owner": "Player", "fort": 1, "defence": "DefencePoint", "flags": ["border"]},
            {"tile": "3", "type": "Land", "ground": "Default", "owner": "Enemy", "fort": 0, "defence": "City", "flags": []},
            {"tile": "4", "type": "Land", "ground": "Default", "owner": "Enemy", "fort": 2, "defence": "None", "flags": ["shore"]},
            {"tile": "S1", "type": "Sea", "ground": "Default", "owner": "EmptySea", "fort": 0, "defence": "None", "flags": []}]}],
          "tileOverrides": [{"when": "Set.Strong", "tiles": [{"tile": "3", "fort": 2}]}],
          "enemyUnits": [{"when": "Set.Plan == 1", "units": [{"tile": "3", "unit": "LandUnit_Infantry"}]}, {"when": "", "units": [{"tile": "4", "unit": "LandUnit_Armor"}]}],
          "playerCities": [{"when": "", "units": [{"tile": "1", "unit": "City_A"}]}], "enemyCities": [{"when": "", "units": [{"tile": "3", "unit": "City_B"}]}],
          "events": [{"on": "turn", "phase": 1, "turn": 2, "fragment": "OP1_Game_Scene"}]}]}
        """);
    static readonly HashSet<string> Units = new() { "LandUnit_Infantry", "LandUnit_Armor", "NavalUnit_MilitaryShip", "City_A", "City_B" };

    /// <summary>The operators the editor's "Game record" type writes, on a decision, a bill, a desk panel and a journal.</summary>
    static void RecordOpCases()
    {
        static MemDb Db()
        {
            var db = Game();
            db.T["DecisionData"] = """
                {"items": [{"Id": "0xD1", "NameInDatabase": "Dec_A", "StoryPacks": ["StoryPack_X"], "DecisionProperties": {"Title": "T", "Options": [
                  {"Text": "One", "Condition": "", "Instruction": "Set.A = true;"},
                  {"Text": "Two", "Condition": "Set.B > 1", "Instruction": "Set.B += 1;"}]}}]}
                """;
            db.T["AssignmentPanelData"] = """{"items": [{"Id": "0xA0", "NameInDatabase": "Panel", "AssignmentPanelProperties": {"Title": "Desks", "Entries": ["Desk_A", "Desk_B"]}}]}""";
            db.T["AssignmentEntryData"] = """{"items": [{"Id": "0xA1", "NameInDatabase": "Desk_A", "Path": "P/Entries", "StoryPacks": ["StoryPack_X"], "AssignmentEntryProperties": {"Cost": 2, "Title": "Agnolia", "SelectInstruction": "Set.N += 1"}}]}""";
            return db;
        }
        var fOptInstr = Fingerprint.Text("Set.B += 1;");
        var fTwo = Fingerprint.Value(JsonNode.Parse("""{"Text": "Two", "Condition": "Set.B > 1", "Instruction": "Set.B += 1;"}"""));

        Case("records: $set reaches into a list element, guarded by $expect; objects on the way are made");
        {
            var sm = NewStoryMods("rec-1");
            Mod(sm, "01_m", M("m"), ("DecisionData.json", $$$"""
{"items": [
  {"NameInDatabase": "Dec_A", "$patch": true, "$expect": {"DecisionProperties.Options.1.Instruction": "{{{fOptInstr}}}"}, "$set": {"DecisionProperties.Options.1.Instruction": "Set.B += 2;"}},
  {"NameInDatabase": "Dec_A", "$patch": true, "$expect": {"DecisionProperties.Options.0.Instruction": "0badf00d"}, "$set": {"DecisionProperties.Options.0.Instruction": "lost"}},
  {"NameInDatabase": "Dec_A", "$patch": true, "$set": {"New.Deep.Flag": true, "DecisionProperties.Options.7.Text": "nowhere"}}
]}
"""));
            var (db, recs, _) = Load(sm, Db());
            var d = ItemBy(db, "DecisionData", "NameInDatabase", "Dec_A")!;
            var opts = d["DecisionProperties"]!["Options"]!.AsArray();
            Ok(opts.Count == 2 && opts[1]!["Instruction"]!.GetValue<string>() == "Set.B += 2;" && opts[1]!["Text"]!.GetValue<string>() == "Two", "the option's effect changed, the rest kept: " + opts.ToJsonString());
            Ok(opts[0]!["Instruction"]!.GetValue<string>() == "Set.A = true;" && recs[0].NotExpected.Count == 1, "a stale fingerprint leaves its change out: " + recs[0]);
            Ok(d["New"]?["Deep"]?["Flag"]?.GetValue<bool>() == true, "objects made on the way: " + d.ToJsonString());
            Ok(recs[0].Problems.Any(x => x.Contains("Options.7.Text") && x.Contains("not a place")), "an element that isn't there is reported: " + recs[0]);
            Ok(!d.ToJsonString().Contains("$set"), "$set is not written to the game");
        }

        Case("records: $removeFrom takes out values and elements by fingerprint; one not there is reported");
        {
            var sm = NewStoryMods("rec-2");
            Mod(sm, "01_m", M("m"), ("DecisionData.json", $$$$"""{"items": [{"NameInDatabase": "Dec_A", "$patch": true, "$removeFrom": {"DecisionProperties.Options": {"fingerprints": ["{{{{fTwo}}}}", "00000000"]}}}]}"""),
                ("AssignmentPanelData.json", """{"items": [{"NameInDatabase": "Panel", "$patch": true, "$removeFrom": {"AssignmentPanelProperties.Entries": ["Desk_A"]}}]}"""));
            var (db, recs, _) = Load(sm, Db());
            var opts = ItemBy(db, "DecisionData", "NameInDatabase", "Dec_A")!["DecisionProperties"]!["Options"]!.AsArray();
            Ok(opts.Count == 1 && opts[0]!["Text"]!.GetValue<string>() == "One", "the option with that fingerprint removed: " + opts.ToJsonString());
            var entries = ItemBy(db, "AssignmentPanelData", "NameInDatabase", "Panel")!["AssignmentPanelProperties"]!["Entries"]!.AsArray();
            Ok(string.Join(",", entries.Select(e => e!.GetValue<string>())) == "Desk_B", "a name taken out of a list: " + entries.ToJsonString());
            var dr = recs.First(r => r.File == "DecisionData");
            Ok(dr.Problems.Count == 1 && dr.Problems[0].Contains("00000000"), "the missing one is reported: " + dr);
        }

        Case("records: $append and $insert with dotted paths, into list elements");
        {
            var sm = NewStoryMods("rec-3");
            Mod(sm, "01_m", M("m"), ("DecisionData.json", """
{"items": [{"NameInDatabase": "Dec_A", "$patch": true,
  "$append": {"DecisionProperties.Options": [{"Text": "Three", "Condition": "", "Instruction": "Set.C = true;"}], "DecisionProperties.Options.0.Tags": ["t"]},
  "$insert": {"DecisionProperties.Options": {"at": 0, "values": [{"Text": "Zero", "Condition": "", "Instruction": ""}]}}}]}
"""));
            var (db, recs, _) = Load(sm, Db());
            var opts = ItemBy(db, "DecisionData", "NameInDatabase", "Dec_A")!["DecisionProperties"]!["Options"]!.AsArray();
            Ok(string.Join(",", opts.Select(o => o!["Text"]!.GetValue<string>())) == "Zero,One,Two,Three", "options added and put first: " + opts.ToJsonString());
            Ok(opts[1]!["Tags"]?.AsArray().Count == 1, "a list made inside an element: " + opts[1]!.ToJsonString());
            Ok(recs[0].Problems.Count == 0, "no problems: " + recs[0]);
        }

        Case("records: $clone makes a new item from a game item, with its own keys and changes");
        {
            var sm = NewStoryMods("rec-4");
            Mod(sm, "01_m", M("m"), ("AssignmentEntryData.json", $$$"""
{"items": [
  {"Id": "0xM1", "NameInDatabase": "Desk_Mine", "StoryPacks": ["StoryPack_X"], "$clone": "Desk_A", "AssignmentEntryProperties": {"Title": "Wehlen"}, "$appendText": {"AssignmentEntryProperties.SelectInstruction": ";\nSet.M = true"},
   "$expect": {"AssignmentEntryProperties.Cost": "{{{Fingerprint.Value(JsonNode.Parse("2"))}}}"}},
  {"NameInDatabase": "Desk_NoId", "$clone": "Desk_A"},
  {"NameInDatabase": "Desk_Stale", "$clone": "Desk_A", "$expect": {"AssignmentEntryProperties.Cost": "00000000"}},
  {"NameInDatabase": "Desk_Ghost", "$clone": "No_Such"}
]}
"""), ("AssignmentPanelData.json", """{"items": [{"NameInDatabase": "Panel", "$patch": true, "AssignmentPanelProperties": {"$append": {"Entries": ["Desk_Mine"]}}}]}"""));
            var (db, recs, _) = Load(sm, Db());
            var mine = ItemBy(db, "AssignmentEntryData", "NameInDatabase", "Desk_Mine");
            var p = mine?["AssignmentEntryProperties"];
            Ok(mine != null && mine["Id"]!.GetValue<string>() == "0xM1" && mine["Path"]!.GetValue<string>() == "P/Entries" && p!["Cost"]!.GetValue<int>() == 2
               && p["Title"]!.GetValue<string>() == "Wehlen" && p["SelectInstruction"]!.GetValue<string>() == "Set.N += 1;\nSet.M = true", "the template's fields, the clone's changes over them: " + mine?.ToJsonString());
            var noId = ItemBy(db, "AssignmentEntryData", "NameInDatabase", "Desk_NoId");
            Ok(noId != null && !noId.ContainsKey("Id"), "the template's Id is not copied: " + noId?.ToJsonString());
            Ok(ItemBy(db, "AssignmentEntryData", "NameInDatabase", "Desk_A")!["AssignmentEntryProperties"]!["Title"]!.GetValue<string>() == "Agnolia", "the template is unchanged");
            var r = recs.First(x => x.File == "AssignmentEntryData");
            Ok(ItemBy(db, "AssignmentEntryData", "NameInDatabase", "Desk_Stale") == null && r.NotExpected.Any(x => x.Contains("Desk_Stale")), "a template the game changed: not added, reported: " + r);
            Ok(ItemBy(db, "AssignmentEntryData", "NameInDatabase", "Desk_Ghost") == null && r.Problems.Any(x => x.Contains("No_Such")), "an unknown template is reported: " + r);
            Ok(r.Added.Contains("0xM1") && r.Added.Contains("Desk_NoId") && !db.T["AssignmentEntryData"].Contains("$clone"), "added, no $clone in the game: " + db.T["AssignmentEntryData"]);
            var entries = ItemBy(db, "AssignmentPanelData", "NameInDatabase", "Panel")!["AssignmentPanelProperties"]!["Entries"]!.AsArray();
            Ok(entries.Count == 3 && entries[2]!.GetValue<string>() == "Desk_Mine", "the new desk on the panel");
        }

        Case("records: a fingerprint through a list is not met when an earlier mod changed the list's length");
        {
            var sm = NewStoryMods("rec-5");
            Mod(sm, "01_a", M("a"), ("DecisionData.json", """{"items": [{"NameInDatabase": "Dec_A", "$patch": true, "$insert": {"DecisionProperties.Options": {"at": 0, "values": [{"Text": "Zero"}]}}}]}"""));
            Mod(sm, "02_b", M("b"), ("DecisionData.json", $$$"""{"items": [{"NameInDatabase": "Dec_A", "$patch": true, "$expect": {"DecisionProperties.Options.1.Instruction": "{{{fOptInstr}}}"}, "$set": {"DecisionProperties.Options.1.Instruction": "Set.B += 9;"}}]}"""));
            var (db, recs, _) = Load(sm, Db());
            var opts = ItemBy(db, "DecisionData", "NameInDatabase", "Dec_A")!["DecisionProperties"]!["Options"]!.AsArray();
            Ok(opts.All(o => o!["Instruction"]?.GetValue<string>() != "Set.B += 9;"), "not written into the wrong option: " + opts.ToJsonString());
            Ok(recs[1].NotExpected.Count == 1 && recs[1].NotExpected[0].Contains("mod 'a'"), "reported, naming the other mod: " + recs[1]);
        }

        Case("records: a list that kept its length but whose elements moved; two changes of one mod to one element");
        {
            var sm = NewStoryMods("rec-5b");
            // mod a swaps the two options (same length); mod b's change to option 2 must not land on "One"
            Mod(sm, "01_a", M("a"), ("DecisionData.json", $$$$"""{"items": [{"NameInDatabase": "Dec_A", "$patch": true, "$removeFrom": {"DecisionProperties.Options": {"fingerprints": ["{{{{fTwo}}}}"]}}, "$insert": {"DecisionProperties.Options": {"at": 0, "values": [{"Text": "Two", "Condition": "Set.B > 1", "Instruction": "Set.B += 1;"}]}}}]}"""));
            Mod(sm, "02_b", M("b"), ("DecisionData.json", $$$"""
{"items": [
  {"NameInDatabase": "Dec_A", "$patch": true, "$expect": {"DecisionProperties.Options.1": "{{{fTwo}}}"}, "$set": {"DecisionProperties.Options.1.Text": "Moved"}}
]}
"""));
            var (db, recs, _) = Load(sm, Db());
            var opts = ItemBy(db, "DecisionData", "NameInDatabase", "Dec_A")!["DecisionProperties"]!["Options"]!.AsArray();
            Ok(opts.All(o => o!["Text"]!.GetValue<string>() != "Moved") && recs[1].NotExpected.Count == 1 && recs[1].NotExpected[0].Contains("mod 'a'"), "a moved element is noticed though the length is the same: " + recs[1] + " " + opts.ToJsonString());

            var sm2 = NewStoryMods("rec-5c");
            Mod(sm2, "01_m", M("m"), ("DecisionData.json", $$$"""
{"items": [
  {"NameInDatabase": "Dec_A", "$patch": true, "$expect": {"DecisionProperties.Options.1": "{{{fTwo}}}"}, "$set": {"DecisionProperties.Options.1.Instruction": "Set.B += 5;"}},
  {"NameInDatabase": "Dec_A", "$patch": true, "$expect": {"DecisionProperties.Options.1": "{{{fTwo}}}"}, "$andRule": {"DecisionProperties.Options.1.Condition": "Set.C == true"}}
]}
"""));
            var (db2, recs2, _) = Load(sm2, Db());
            var o2 = ItemBy(db2, "DecisionData", "NameInDatabase", "Dec_A")!["DecisionProperties"]!["Options"]![1]!;
            Ok(o2["Instruction"]!.GetValue<string>() == "Set.B += 5;" && o2["Condition"]!.GetValue<string>() == "(Set.B > 1) && (Set.C == true)" && recs2[0].Problems.Count == 0 && recs2[0].NotExpected.Count == 0,
                "two changes of one mod to one element: both, no problem: " + recs2[0]);
        }

        Case("records: an element taken out and another added, the list's length kept: a change through that place is left out");
        {
            var fOne = Fingerprint.Value(JsonNode.Parse("""{"Text": "One", "Condition": "", "Instruction": "Set.A = true;"}"""));
            // mod a takes "Two" out and adds "Three" at the end: two options still, "Three" where "Two" was
            var sm = NewStoryMods("rec-5d");
            Mod(sm, "01_a", M("a"), ("DecisionData.json", $$$$"""{"items": [{"NameInDatabase": "Dec_A", "$patch": true, "$removeFrom": {"DecisionProperties.Options": {"fingerprints": ["{{{{fTwo}}}}"]}}, "$append": {"DecisionProperties.Options": [{"Text": "Three", "Condition": "", "Instruction": ""}]}}]}"""));
            Mod(sm, "02_b", M("b"), ("DecisionData.json", $$$"""
{"items": [
  {"NameInDatabase": "Dec_A", "$patch": true, "$expect": {"DecisionProperties.Options.1": "{{{fTwo}}}"}, "$set": {"DecisionProperties.Options.1.Text": "Lands on Three"}},
  {"NameInDatabase": "Dec_A", "$patch": true, "$expect": {"DecisionProperties.Options.0": "{{{fOne}}}"}, "$set": {"DecisionProperties.Options.0.Instruction": "Set.A = false;"}}
]}
"""));
            var (db, recs, _) = Load(sm, Db());
            var opts = ItemBy(db, "DecisionData", "NameInDatabase", "Dec_A")!["DecisionProperties"]!["Options"]!.AsArray();
            Ok(opts.Count == 2 && opts[1]!["Text"]!.GetValue<string>() == "Three" && recs[1].NotExpected.Count == 1 && recs[1].NotExpected[0].Contains("mod 'a'") && recs[1].NotExpected[0].Contains("Options.1"),
                "a change to the replaced place is left out, naming the mod: " + recs[1] + " " + opts.ToJsonString());
            Ok(opts[0]!["Instruction"]!.GetValue<string>() == "Set.A = false;", "a place the game's element still holds is changed: " + opts.ToJsonString());

            // the same within one mod: an earlier item replaces the element, a later one changes that place
            var sm2 = NewStoryMods("rec-5e");
            Mod(sm2, "01_m", M("m"), ("DecisionData.json", $$$$"""
{"items": [
  {"NameInDatabase": "Dec_A", "$patch": true, "$removeFrom": {"DecisionProperties.Options": {"fingerprints": ["{{{{fTwo}}}}"]}}},
  {"NameInDatabase": "Dec_A", "$patch": true, "DecisionProperties": {"$append": {"Options": [{"Text": "Three", "Condition": "", "Instruction": ""}]}}},
  {"NameInDatabase": "Dec_A", "$patch": true, "$expect": {"DecisionProperties.Options.1": "{{{{fTwo}}}}"}, "$andRule": {"DecisionProperties.Options.1.Condition": "Set.C == true"}}
]}
"""));
            var (db2, recs2, _) = Load(sm2, Db());
            var o2 = ItemBy(db2, "DecisionData", "NameInDatabase", "Dec_A")!["DecisionProperties"]!["Options"]!.AsArray();
            Ok(o2[1]!["Condition"]!.GetValue<string>() == "" && recs2[0].NotExpected.Count == 1 && recs2[0].NotExpected[0].Contains("this mod"), "this mod's own replacement is noticed too: " + recs2[0] + " " + o2.ToJsonString());

            // an element changed in place by an earlier mod (no list taken from or added to): still applied on top
            var sm3 = NewStoryMods("rec-5f");
            Mod(sm3, "01_a", M("a"), ("DecisionData.json", """{"items": [{"NameInDatabase": "Dec_A", "$patch": true, "$set": {"DecisionProperties.Options.1.Text": "Two (a)"}}]}"""));
            Mod(sm3, "02_b", M("b"), ("DecisionData.json", $$$"""{"items": [{"NameInDatabase": "Dec_A", "$patch": true, "$expect": {"DecisionProperties.Options.1": "{{{fTwo}}}"}, "$set": {"DecisionProperties.Options.1.Instruction": "Set.B += 7;"}}]}"""));
            var (db3, recs3, _) = Load(sm3, Db());
            var o3 = ItemBy(db3, "DecisionData", "NameInDatabase", "Dec_A")!["DecisionProperties"]!["Options"]![1]!;
            Ok(o3["Text"]!.GetValue<string>() == "Two (a)" && o3["Instruction"]!.GetValue<string>() == "Set.B += 7;" && recs3[1].NotExpected.Count == 0 && recs3[1].Problems.Any(x => x.Contains("mod 'a'")),
                "an element only changed in place: applied on top, reported: " + recs3[1]);
        }

        Case("records: also only if, either, and also do on an option of a game decision");
        {
            var sm = NewStoryMods("rec-6");
            Mod(sm, "01_m", M("m"), ("DecisionData.json", """
{"items": [
  {"NameInDatabase": "Dec_A", "$patch": true, "$prependText": {"DecisionProperties.Options.1.Condition": "("}, "$appendText": {"DecisionProperties.Options.1.Condition": ") || (Set.Z)"}},
  {"NameInDatabase": "Dec_A", "$patch": true, "$andRule": {"DecisionProperties.Options.1.Condition": "Set.Y"}},
  {"NameInDatabase": "Dec_A", "$patch": true, "$appendText": {"DecisionProperties.Options.0.Instruction": "\nSet.D = true;"}}
]}
"""));
            var (db, recs, _) = Load(sm, Db());
            var opts = ItemBy(db, "DecisionData", "NameInDatabase", "Dec_A")!["DecisionProperties"]!["Options"]!.AsArray();
            Ok(opts[1]!["Condition"]!.GetValue<string>() == "((Set.B > 1) || (Set.Z)) && (Set.Y)", "either, then also: " + opts[1]!["Condition"]);
            Ok(opts[0]!["Instruction"]!.GetValue<string>() == "Set.A = true;\nSet.D = true;", "also do: " + opts[0]!["Instruction"]);
            Ok(recs[0].Problems.Count == 0, "no problems: " + recs[0]);
        }

        Case("records: \"$clone\" with \"$patch\", and operators on a plain new item, are reported");
        {
            var sm = NewStoryMods("rec-7");
            Mod(sm, "01_m", M("m"), ("DecisionData.json", """{"items": [{"NameInDatabase": "Dec_A", "$patch": true, "$clone": "Dec_A"}, {"NameInDatabase": "Dec_New", "$set": {"X": 1}}]}"""));
            var (_, recs, _) = Load(sm, Db());
            Ok(recs[0].Problems.Any(x => x.Contains("\"$clone\" makes a new item")) && recs[0].Problems.Any(x => x.Contains("\"$set\" only works")), "both reported: " + recs[0]);
        }
    }

    static void RecordsIndexCases()
    {
        Case("records index: one file per pack, shared records in each, field kinds");
        var db = Game();
        db.T["_StoryPacks"] = """{"items": [{"NameInDatabase": "StoryPack_X"}, {"NameInDatabase": "StoryPack_Y"}, {"NameInDatabase": "StoryPack_Empty"}]}""";
        db.T["DecisionData"] = """
            {"items": [{"Id": "0xD1", "NameInDatabase": "Dec_A", "StoryPacks": ["StoryPack_X"], "IsWIP": false, "AssignedTokenProperties": {"AssignedToken": "Tok_A"},
              "DecisionProperties": {"Title": "T", "Options": [{"Text": "One", "Condition": "", "Instruction": "Set.A = true;"}]}},
             {"Id": "0xD2", "NameInDatabase": "Dec_B", "StoryPacks": ["StoryPack_Y"], "DecisionProperties": {"Title": "U", "Options": []}}]}
            """;
        db.T["MapTokenData"] = """{"items": [{"Id": "0xT1", "NameInDatabase": "Tok_A", "MapTokenProperties": {"Type": "City", "Population": 12, "Ratio": 0.5}}]}""";
        db.T["CodexTopicData"] = """{"items": [{"Id": "0xC1", "NameInDatabase": "Topic", "StoryPacks": [], "CodexTopicProperties": {"Title": "Shared"}}]}""";
        db.T["FlowHubData"] = """{"items": [{"Id": "0xF2", "DisplayName": "hub"}]}""";
        var hints = new RecordsIndex.Hints();
        hints.Fields["DecisionData"] = new() { ["DecisionProperties.Options.*.Text"] = "text" };
        hints.Enums["TokenType"] = new[] { "City", "Country", "Event", "Location" };
        var files = RecordsIndex.Build(db, "st", hints);
        Ok(string.Join(",", files.Keys) == "StoryPack_X,StoryPack_Y", "a file for each pack with records of its own: " + string.Join(",", files.Keys));
        var x = JsonNode.Parse(files["StoryPack_X"])!.AsObject();
        Ok(x["stamp"]!.GetValue<string>() == "st" && x["format"]!.GetValue<int>() == RecordsIndex.Format && files["StoryPack_X"].StartsWith("{\"stamp\":\"st\""), "stamped first");
        var fx = x["files"]!.AsArray().ToDictionary(f => f!["file"]!.GetValue<string>(), f => f!.AsObject());
        Ok(!fx.ContainsKey("FlowHubData") && !fx.ContainsKey("_Variables") && !fx.ContainsKey("_StoryPacks"), "no flow or underscore files: " + string.Join(",", fx.Keys));
        Ok(fx["DecisionData"]["records"]!.AsArray().Count == 1 && fx["CodexTopicData"]["records"]!.AsArray().Count == 1 && fx["ConversationData"]["records"]!.AsArray().Count == 2,
            "its own records, and the shared ones (no packs) in each: " + string.Join(",", fx.Select(f => f.Key + "=" + f.Value["records"]!.AsArray().Count)));
        var fields = fx["DecisionData"]["fields"]!.AsObject();
        string K(string file, string path) => fx[file]["fields"]![path]?.GetValue<string>();
        Ok(K("DecisionData", "DecisionProperties.Options") == "list" && K("DecisionData", "DecisionProperties.Options.*.Condition") == "rule" && K("DecisionData", "DecisionProperties.Options.*.Instruction") == "lua"
           && K("DecisionData", "DecisionProperties.Options.*.Text") == "text" && K("DecisionData", "AssignedTokenProperties.AssignedToken") == "ref:MapTokenData" && K("DecisionData", "StoryPacks") == "packs"
           && K("DecisionData", "IsWIP") == "bool" && K("DecisionData", "DecisionProperties") == "object", "kinds: " + fields.ToJsonString());
        Ok(K("MapTokenData", "MapTokenProperties.Type") == "enum:TokenType" && K("MapTokenData", "MapTokenProperties.Population") == "int" && K("MapTokenData", "MapTokenProperties.Ratio") == "number", "enum and numbers: " + fx["MapTokenData"]["fields"]!.ToJsonString());
        Ok(x["enums"]!["TokenType"]!.AsArray().Count == 4, "the enum's values from the game: " + x["enums"]!.ToJsonString());
        Ok(fx["DecisionData"]["records"]![0]!.ToJsonString() == JsonNode.Parse(Items(db, "DecisionData")[0]!.ToJsonString())!.ToJsonString(), "records whole, as the game has them");
    }

    static void WarCases()
    {
        const string goodKit = """
            {"format": 1, "items": [
              {"operation": "Mod_Op", "template": "Operation_1", "tiles": ["1", "2", "3"],
               "events": [{"on": "capture", "tile": "3", "to": "Player", "fragment": "Mod_Taken"}],
               "settings": {"turnLimit": 6, "blockades": [{"triggers": ["S1"], "blocked": ["S2"]}]}},
              {"template": "Operation_1"},
              {"operation": "Mod_Bad", "events": [{"on": "teleport"}], "tileSetups": [{"tiles": [{"tile": "1", "owner": "Martians"}]}]}
            ]}
            """;
        Case("kit files: a war operation loads with the mod and is checked against the database");
        {
            var sm = NewStoryMods("kit-1");
            KitMod(sm, "01_m1", M("m1"), new[] { ("WarOperation.json", goodKit) }, ("OperationData.json", OpData));
            var (db, recs, problems) = Load(sm, WarGame());
            var kr = recs.FirstOrDefault(r => r.File == "kit/WarOperation");
            Ok(kr != null && kr.Error == null && kr.Added.SequenceEqual(new[] { "Mod_Op" }), "Mod_Op added: " + kr);
            Ok(Kit.Operations.ContainsKey("Mod_Op") && Kit.Operations["Mod_Op"].Mod == "m1", "kept for the bridge");
            Ok(Kit.Operations["Mod_Op"].Settings?.TurnLimit == 6 && Kit.Operations["Mod_Op"].Settings.Blockades.Count == 1, "settings read");
            Ok(kr.Problems.Count(x => x.Contains("skipped")) == 2 && kr.Problems.Any(x => x.Contains("has no \"operation\"")) && kr.Problems.Any(x => x.Contains("teleport")) && kr.Problems.Any(x => x.Contains("Martians")),
                "bad items skipped one by one: " + string.Join(" | ", kr.Problems));
            Ok(ItemBy(db, "OperationData", "NameInDatabase", "Mod_Op") != null, "the mod's data still merged");
            Ok(problems.Count == 0, "no folder problems");
        }

        Case("kit files: a mod with only kit files is a mod; an operation without OperationData is reported");
        {
            var sm = NewStoryMods("kit-2");
            KitMod(sm, "01_m1", M("m1"), new[] { ("WarOperation.json", """{"items": [{"operation": "Lonely_Op"}]}""") });
            var (_, recs, problems) = Load(sm, WarGame());
            Ok(problems.Count == 0, "not 'changes nothing': " + string.Join(" | ", problems.Select(p => p.Message)));
            Ok(recs.Single().Problems.Any(x => x.Contains("no OperationData")) && Kit.Operations.ContainsKey("Lonely_Op"), "reported, still kept: " + recs.Single());
        }

        Case("kit files: broken, unknown or too new kit files leave the whole mod out");
        {
            foreach (var (name, text, why) in new[] {
                ("WarOperation.json", "{\"items\": [ {\"operation\": ", "not JSON"),
                ("WarOperation.json", "{\"format\": 99, \"items\": []}", "newer"),
                ("Dragons.json", "{\"items\": []}", "not a kit type") })
            {
                var sm = NewStoryMods("kit-3-" + why.Replace(" ", ""));
                KitMod(sm, "01_m1", M("m1"), new[] { (name, text) }, ("OperationData.json", OpData));
                Mod(sm, "02_m2", M("m2"), ("_Variables.json", """{"items": [{"id": "v9", "name": "Set.M2", "value": "False"}]}"""));
                var (db, recs, _) = Load(sm, WarGame());
                Ok(recs.Where(r => r.ModId == "m1").All(r => r.Error != null && r.ModLeftOut), $"{why}: whole mod left out");
                Ok(ItemBy(db, "OperationData", "NameInDatabase", "Mod_Op") == null && Kit.Operations.Count == 0, $"{why}: nothing of it kept");
                Ok(recs.Any(r => r.ModId == "m2" && r.Error == null), $"{why}: the other mod loads");
                Ok(recs.First(r => r.ModId == "m1").Error.Contains(why == "newer" ? "newer" : why == "not JSON" ? "not loaded" : "not a kit type"), $"{why}: says why: {recs.First(r => r.ModId == "m1").Error}");
            }
        }

        Case("kit files: a broken data file rolls back the mod's kit too");
        {
            var sm = NewStoryMods("kit-4");
            KitMod(sm, "01_m1", M("m1"), new[] { ("WarOperation.json", goodKit) }, ("OperationData.json", OpData), ("_Variables.json", "{broken"));
            var (_, recs, _) = Load(sm, WarGame());
            Ok(Kit.Operations.Count == 0 && recs.First(r => r.File == "kit/WarOperation").ModLeftOut, "kit not kept");
        }

        Case("kit files: a game operation is rebalanced over its own board; the first mod to name an operation keeps it");
        {
            var sm = NewStoryMods("kit-5");
            KitMod(sm, "01_m1", M("m1"), new[] { ("WarOperation.json", """{"items": [{"operation": "Operation_1", "settings": {"turnLimit": 14}}, {"operation": "Mod_Op"}]}""") }, ("OperationData.json", OpData));
            KitMod(sm, "02_m2", M("m2"), new[] { ("WarOperation.json", """{"items": [{"operation": "Mod_Op", "tiles": ["9"]}, {"operation": "Operation_1", "settings": {"turnLimit": 3}}]}""") });
            var (_, recs, _) = Load(sm, WarGame());
            var r1 = recs.First(r => r.ModId == "m1" && r.File == "kit/WarOperation"); var r2 = recs.First(r => r.ModId == "m2");
            var o1 = Kit.Operations["Operation_1"];
            Ok(r1.Problems.Count == 0 && r1.Added.SequenceEqual(new[] { "Operation_1", "Mod_Op" }) && o1.OverGame && o1.Template == "Operation_1" && o1.Mod == "m1" && o1.Settings.TurnLimit == 14,
                "a game operation is kept as a rebalance on its own board: " + r1);
            Ok(!Kit.Operations["Mod_Op"].OverGame && Kit.Operations["Mod_Op"].Template == "Operation_1", "a mod's own operation is built as before");
            Ok(r2.Problems.Any(x => x.Contains("already built by m1")) && r2.Problems.Any(x => x.Contains("'Operation_1' is already rebalanced by m1")) && Kit.Operations["Mod_Op"].Mod == "m1",
                "a second mod is refused: " + r2);
        }

        Case("kit files: a game operation rebalanced stays on the game's map and on the map; another template is noted");
        {
            var sm = NewStoryMods("kit-6");
            KitMod(sm, "01_m1", M("m1"), new[] { ("WarOperation.json", """
                {"items": [{"operation": "Operation_1", "map": "Mod_Map"},
                           {"operation": "Operation_1", "template": "Operation_2",
                            "settle": {"when": "true", "enemy": "10", "forces": [{"unit": "Infantry", "weight": 1}], "outcomes": [{"name": "Win", "atLeast": 1}]}}]}
                """) });
            var (_, recs, _) = Load(sm, WarGame());
            var r = recs.Single(x => x.File == "kit/WarOperation");
            Ok(r.Problems.Any(x => x.Contains("appears twice")), "one item per operation: " + r);
            var sm2 = NewStoryMods("kit-6b");
            KitMod(sm2, "01_m1", M("m1"), new[] { ("WarOperation.json", """{"items": [{"operation": "Operation_1", "map": "Mod_Map"}]}""") });
            var r2 = Load(sm2, WarGame()).recs.Single(x => x.File == "kit/WarOperation");
            Ok(r2.Problems.Any(x => x.Contains("fought on the game's war map, not on 'Mod_Map'")) && !Kit.Operations.ContainsKey("Operation_1"), "not on a mod map: " + r2);
            var sm3 = NewStoryMods("kit-6c");
            KitMod(sm3, "01_m1", M("m1"), new[] { ("WarOperation.json", """
                {"items": [{"operation": "Operation_1", "template": "Operation_2",
                            "settle": {"when": "true", "enemy": "10", "forces": [{"unit": "Infantry", "weight": 1}], "outcomes": [{"name": "Win", "atLeast": 1}]}}]}
                """) });
            var r3 = Load(sm3, WarGame()).recs.Single(x => x.File == "kit/WarOperation");
            var o = Kit.Operations["Operation_1"];
            Ok(r3.Problems.Any(x => x.Contains("its board is its own, not 'Operation_2's")) && r3.Problems.Any(x => x.Contains("\"settle\" left out")) && o.Template == "Operation_1" && o.Settle == null && o.OverGame,
                "its own board, fought on the map: " + r3);
        }

        Case("war board: a rebalance replaces only the parts it gives; its own tiles replace the whole board");
        {
            Ok(WarKit.OverParts(One("""{"items": [{"operation": "Operation_1", "settings": {"turnLimit": 4}, "events": []}]}""")).Count == 0, "settings and events only: the game's board");
            Ok(WarKit.OverParts(One("""{"items": [{"operation": "Operation_1", "enemyUnits": [], "tileSetups": [{"tiles": [{"tile": "2", "fort": 2}]}]}]}""")).SequenceEqual(new[] { "tileSetups", "enemyUnits" }), "the lists it gives");
            Ok(WarKit.OverParts(One("""{"items": [{"operation": "Operation_1", "tiles": ["1", "2"]}]}""")).Count == 8, "its own tiles: the whole board");
            // A rebalance's fort change over the game's board: the tile keeps the rest of the game's setup.
            var tpl = Template();
            var mod = One("""{"items": [{"operation": "Operation_1", "tileSetups": [{"tiles": [{"tile": "2", "fort": 2}]}], "events": [{"on": "turn", "phase": 1, "turn": 2, "fragment": "Mod_Call"}]}]}""");
            mod.Template = "Operation_1"; mod.OverGame = true;
            var probs = new List<string>();
            var r = WarKit.Resolve(mod, tpl, _ => true, Units, probs);
            var t2 = r.TileSetups[0].Tiles.Single(t => t.Tile == "2");
            Ok(probs.Count == 0 && r.Tiles.SequenceEqual(tpl.Tiles) && t2.Fort == 2 && t2.Owner == "Player" && t2.Ground == "Mountain" && t2.Defence == "DefencePoint" && r.TileSetups[0].Tiles.Count == tpl.Tiles.Count,
                "the game's tiles, one fort changed: " + string.Join(" | ", probs));
            Ok(r.Events.Count == 1 && r.Events[0].Fragment == "Mod_Call", "the mod's events (the bridge adds them to the game's)");
        }

        Case("war board: the template fills what the mod leaves out; tile setups are completed per tile");
        {
            var mod = One("""
{"items": [{"operation": "Mod_Op", "tiles": ["1", "2", "3", "S1", "99"],
                "tileSetups": [{"when": "", "tiles": [{"tile": "2", "owner": "Enemy", "flags": ["border", "antiAir"]}]},
                               {"when": "Set.Plan == 2", "tiles": [{"tile": "3", "fort": 1}]}],
                "events": [{"on": "turn", "phase": 1, "turn": 3, "fragment": "Mod_Call", "when": "Set.Yes"},
                           {"on": "turn", "phase": 2, "turn": 1, "fragment": "Mod_Never", "when": "Set.No"},
                           {"on": "capture", "tile": "4", "fragment": "Mod_OffMap"},
                           {"on": "unitAction", "tile": "1", "action": "Fortify", "instruction": "Set.Dug = true;"}]}]}
""");
            var probs = new List<string>();
            var r = WarKit.Resolve(mod, Template(), c => c == "Set.Yes", Units, probs);
            Ok(r.Tiles.SequenceEqual(new[] { "1", "2", "3", "S1" }) && probs.Any(p => p.Contains("tile 99 is not on the template's map")), "unknown tile left out: " + string.Join(",", r.Tiles));
            Ok(r.SupplyLines.Count == 1 && r.SupplyLines[0].SequenceEqual(new[] { "1", "2", "3" }), "template's supply lines");
            var g0 = r.TileSetups[0].Tiles.ToDictionary(t => t.Tile);
            Ok(r.TileSetups.Count == 2 && r.TileSetups.All(g => g.Tiles.Count == 4), "every group has every tile");
            Ok(g0["2"].Owner == "Enemy" && g0["2"].Ground == "Mountain" && g0["2"].Fort == 1 && g0["2"].Defence == "DefencePoint" && g0["2"].Flags.SequenceEqual(new[] { "border", "antiAir" }),
                "partial setup over the template's tile: " + JsonSerializer.Serialize(g0["2"]));
            var g1 = r.TileSetups[1].Tiles.ToDictionary(t => t.Tile);
            Ok(r.TileSetups[1].When == "Set.Plan == 2" && g1["3"].Fort == 1 && g1["3"].Owner == "Enemy" && g1["1"].Flags.SequenceEqual(new[] { "deployment" }), "a rule's group keeps its rule and is completed");
            Ok(r.TileOverrides.Count == 1 && r.TileOverrides[0].Tiles.Count == 1 && r.TileOverrides[0].Tiles[0].Fort == 2 && r.TileOverrides[0].Tiles[0].Defence == "City", "template override completed");
            Ok(r.EnemyUnits.Count == 2 && r.EnemyUnits[0].When == "Set.Plan == 1" && r.EnemyUnits[0].Units.Count == 1 && r.EnemyUnits[1].Units.Count == 0,
                "template layouts, a unit on a tile not in the operation left out: " + JsonSerializer.Serialize(r.EnemyUnits.Select(g => g.Units.Count)));
            Ok(r.Events.Select(e => e.Fragment ?? e.Instruction).SequenceEqual(new[] { "Mod_Call", "Set.Dug = true;" }), "events: rule holds, off-map dropped, template's not copied: " + string.Join(",", r.Events.Select(e => e.Fragment ?? e.Instruction)));
            Ok(probs.Any(p => p.Contains("capture event is on tile 4")), "off-map event reported");
        }

        Case("war board: units are checked against the game's unit types and the tile's terrain");
        {
            var mod = One("""
{"items": [{"operation": "Mod_Op",
                "enemyUnits": [{"units": [{"tile": "3", "unit": "LandUnit_Infantry"}, {"tile": "S1", "unit": "LandUnit_Armor"}, {"tile": "4", "unit": "NavalUnit_MilitaryShip"},
                                          {"tile": "S1", "unit": "NavalUnit_MilitaryShip"}, {"tile": "2", "unit": "LandUnit_Dragon"}]}],
                "playerCities": [{"units": [{"tile": "1", "unit": "City_A"}]}]}]}
""");
            var probs = new List<string>();
            var r = WarKit.Resolve(mod, Template(), _ => true, Units, probs);
            Ok(r.EnemyUnits.Count == 1 && r.EnemyUnits[0].Units.Select(u => u.Unit + "@" + u.Tile).SequenceEqual(new[] { "LandUnit_Infantry@3", "NavalUnit_MilitaryShip@S1" }),
                "only fitting units: " + string.Join(",", r.EnemyUnits[0].Units.Select(u => u.Unit + "@" + u.Tile)));
            Ok(probs.Any(p => p.Contains("can't stand on sea tile S1")) && probs.Any(p => p.Contains("can't stand on land tile 4")) && probs.Any(p => p.Contains("no unit type LandUnit_Dragon")), "reported: " + string.Join(" | ", probs));
            Ok(r.EnemyUnits[0].Units.All(u => u.Side == "Enemy") && r.PlayerCities[0].Units[0].Side == "Player", "sides default by list");
            Ok(r.EnemyCities.Count == 1 && r.EnemyCities[0].Units[0].Unit == "City_B", "cities the mod leaves out are the template's");
        }

        Case("war board: units the mod takes whole from the template are the game's and kept as they are");
        {
            var tpl = Template();
            tpl.EnemyUnitOverrides = new() { new UnitGroup { When = "Set.X", Units = new() { new UnitPlace { Tile = "S9", Unit = "NavalUnit_MilitaryShip", Side = "Enemy" } } } };
            var probs = new List<string>();
            var r = WarKit.Resolve(One("""{"items": [{"operation": "Mod_Op"}]}"""), tpl, _ => true, Units, probs);
            Ok(r.EnemyUnitOverrides[0].Units.Count == 1 && probs.Count == 0, "kept, not reported: " + string.Join(" | ", probs));
            var r2 = WarKit.Resolve(One("""{"items": [{"operation": "Mod_Op", "tiles": ["1", "2", "3", "4", "S1"]}]}"""), tpl, _ => true, Units, probs);
            Ok(r2.EnemyUnitOverrides[0].Units.Count == 0 && probs.Any(p => p.Contains("S9")), "with the mod's own tiles they are checked");
        }

        Case("war board: a template that is missing builds from the mod's data alone");
        {
            var mod = One("""{"items": [{"operation": "Mod_Op", "tiles": ["1", "S1"], "tileSetups": [{"tiles": [{"tile": "S1", "type": "Sea"}]}]}]}""");
            var r = WarKit.Resolve(mod, null, _ => true, null, new());
            var t = r.TileSetups[0].Tiles.ToDictionary(x => x.Tile);
            Ok(r.Tiles.Count == 2 && t["1"].Type == "Land" && t["1"].Owner == "Player" && t["S1"].Owner == "EmptySea", "defaults: land held by the player, empty sea");
        }

        Case("game index: the music and sounds the game's scenes play, read from the dialogue indexes");
        {
            var idx = """{"dialogues":[{"nodes":[{"id":"1","k":"do","x":"PlayMusic(\"R_Crisis\", \"R_Crisis_Loop\");\nAddConversant(\"X\");"},""" +
                      """{"id":"2","k":"line","t":"Hi","sd":"PlayMusic(\"S_Security\",\"S_Security_Loop\"); PlaySoundEffect(\"GavelBang\")"},""" +
                      """{"id":"3","k":"do","x":"PlaySoundEffect(\"Rain\");"}]}]}""";
            var (music, sounds) = DialogueIndex.Audio(new[] { idx, null });
            Ok(string.Join(",", music) == "R_Crisis,R_Crisis_Loop,S_Security,S_Security_Loop", "music intros and loops: " + string.Join(",", music));
            Ok(string.Join(",", sounds) == "GavelBang,Rain", "sounds: " + string.Join(",", sounds));
        }

        Case("game index: a dialogue index that could not be written is built again at the next start");
        {
            var dir = Path.Combine(_root, "dx"); Directory.CreateDirectory(dir);
            const string stamp = "1.0|db 1|runtime 0.2.0|index 9";
            string Text(string st) { var sb = new StringBuilder("{\"stamp\":"); JsonText.String(sb, st); return sb + ",\"dialogues\":[]}"; }
            // A folder where pack B's file should be: its write fails, A and C are still written.
            Directory.CreateDirectory(Path.Combine(dir, DialogueIndex.FilePrefix + "B.json"));
            var warns = new List<string>();
            var (names, texts, complete) = DialogueIndex.Write(new Dictionary<string, string> { ["A"] = Text(stamp), ["B"] = Text(stamp), ["C"] = Text(stamp) }, dir, warns.Add);
            Ok(!complete && string.Join(",", names) == "dialogue-index-A.json,dialogue-index-C.json" && texts.Count == 2 && warns.Count == 1 && warns[0].Contains("dialogue-index-B.json"),
                "one failed write: the others written, not complete: " + string.Join(",", names) + " | " + string.Join(" | ", warns));
            JsonElement Ix(string json) => JsonDocument.Parse(json).RootElement;
            string List(IEnumerable<string> n) => "[" + string.Join(",", n.Select(x => "\"" + x + "\"")) + "]";
            Ok(!DialogueIndex.Fresh(Ix($$"""{"dialogueIndexes": {{List(names)}}, "{{DialogueIndex.IncompleteField}}": true}"""), stamp, dir),
                "the game index after a failed write is not fresh, though every file it lists is");
            Ok(DialogueIndex.Fresh(Ix($$"""{"dialogueIndexes": {{List(names)}}}"""), stamp, dir), "the same list, complete: fresh");
            Ok(DialogueIndex.Fresh(Ix($$"""{"dialogueIndexes": {{List(names)}}, "{{DialogueIndex.IncompleteField}}": false}"""), stamp, dir), "marked complete: fresh");
            Ok(!DialogueIndex.Fresh(Ix($$"""{"dialogueIndexes": {{List(names)}}}"""), stamp.Replace("db 1", "db 2"), dir), "another stamp: not fresh");
            Ok(!DialogueIndex.Fresh(Ix($$"""{"dialogueIndexes": {{List(names.Append("dialogue-index-B.json"))}}}"""), stamp, dir), "a listed file missing: not fresh");
            Ok(!DialogueIndex.Fresh(Ix("""{"dialogueIndexes": []}"""), stamp, dir) && !DialogueIndex.Fresh(Ix("""{"dialogueIndexes": [1]}"""), stamp, dir) && !DialogueIndex.Fresh(Ix("[]"), stamp, dir),
                "an empty list, a list that isn't names, not an object: not fresh");
            // Retried: with the folder gone, every file is written.
            Directory.Delete(Path.Combine(dir, DialogueIndex.FilePrefix + "B.json"));
            var again = DialogueIndex.Write(new Dictionary<string, string> { ["A"] = Text(stamp), ["B"] = Text(stamp), ["C"] = Text(stamp) }, dir, null);
            Ok(again.complete && again.names.Count == 3 && DialogueIndex.Fresh(Ix($$"""{"dialogueIndexes": {{List(again.names)}}}"""), stamp, dir), "the retry writes all three");
        }

        Case("the runtime DLL's version is Plugin.Version");
        {
            var dir = RuntimeDir();
            var proj = dir == null ? null : File.ReadAllText(Path.Combine(dir, "ModKit.Runtime.csproj"));
            var plugin = dir == null ? null : File.ReadAllText(Path.Combine(dir, "Plugin.cs"));
            var ver = proj == null ? null : System.Text.RegularExpressions.Regex.Match(proj, @"<Version>(.*)</Version>").Groups[1].Value;
            Ok(ver != null && ver.Contains("Plugin.cs") && ver.Contains("const string Version"), "the csproj reads it from Plugin.cs: " + ver);
            // The csproj's pattern (XML-unescaped) finds Plugin.Version, as release/build.sh's sed does.
            var pat = ver == null ? null : System.Text.RegularExpressions.Regex.Match(ver, @"'(\(\?&lt;=.*?\))'\)\.Value").Groups[1].Value.Replace("&lt;", "<");
            var found = string.IsNullOrEmpty(pat) || plugin == null ? null : System.Text.RegularExpressions.Regex.Match(plugin, pat).Value;
            var sed = plugin == null ? null : System.Text.RegularExpressions.Regex.Match(plugin, "const string Version = \"(.*)\";").Groups[1].Value;
            Ok(!string.IsNullOrEmpty(found) && found == sed && KitVersion.Parse(found) != null, $"the csproj's pattern finds {found}, build.sh's {sed}");
        }

        Case("every game hook in the runtime is installed by the plugin");
        {
            // A [HarmonyPatch] class that no Patch(...) call names never runs, and nothing says so in the game.
            var dir = RuntimeDir();
            Ok(dir != null, "the runtime's source is found next to the tests");
            if (dir != null)
            {
                var plugin = File.ReadAllText(Path.Combine(dir, "Plugin.cs"));
                int hooks = 0;
                foreach (var f in Directory.GetFiles(dir, "*.cs"))
                    foreach (System.Text.RegularExpressions.Match m in System.Text.RegularExpressions.Regex.Matches(File.ReadAllText(f),
                                 @"^\[HarmonyPatch[^\n]*\n(?:\[[^\n]*\n)*\s*(?:(?:public|internal|static|sealed)\s+)*class\s+(\w+)", System.Text.RegularExpressions.RegexOptions.Multiline))
                    {
                        hooks++;
                        var name = m.Groups[1].Value;
                        Ok(plugin.Contains($"typeof({name})"), $"{Path.GetFileName(f)}: {name} is a game hook that Plugin.cs never installs");
                    }
                Ok(hooks >= 30, $"found the runtime's game hooks ({hooks})");
            }
        }

        Case("war landings: read, checked against the board, and placed on free tiles near the first port the side holds");
        {
            var probs = new List<string>();
            var mod = One("""
{"items": [{"operation": "Mod_Op", "tilesHeld": "Set.Held", "tilesTaken": "Set.Taken", "tilesLost": "Set.Lost", "phaseOurLosses": "Set.Ours", "phaseEnemyLosses": "Set.Theirs", "phaseStart": "Set.Start",
                "events": [{"on": "land", "phase": 2, "turn": 1, "when": "Set.Due", "flag": "Set.Landed1", "near": ["3", "2", "99"],
                            "units": [{"unit": "LandUnit_Armor", "when": "Set.Strong"}, "LandUnit_Infantry", "LandUnit_Dragon", "City_A", "NavalUnit_MilitaryShip"],
                            "instruction": "Set.Came = true;"},
                           {"on": "capture", "tile": "2", "to": "Player", "instruction": "Set.Gate = true;"}]}]}
""", probs);
            Ok(mod != null && probs.Count == 0 && mod.TilesHeld == "Set.Held", "read: " + string.Join(" | ", probs));
            foreach (var (bad, why) in new[] { ("""{"on": "land", "units": ["LandUnit_Infantry"], "near": ["1"]}""", "flag"), ("""{"on": "land", "flag": "Set.L3", "units": [], "near": ["1"]}""", "needs \"units\""),
                ("""{"on": "land", "flag": "Set.L3", "units": ["LandUnit_Infantry"]}""", "needs \"near\""), ("""{"on": "land", "flag": "Set.L3", "side": "Martians", "units": ["LandUnit_Infantry"], "near": ["1"]}""", "Player or Enemy") })
            {
                var bp = new List<string>();
                Ok(One($"{{\"items\": [{{\"operation\": \"Mod_Bad\", \"events\": [{bad}]}}]}}", bp) == null && bp.Any(p => p.Contains(why)), $"a landing without {why} is refused: " + string.Join(" | ", bp));
            }
            var r = WarKit.Resolve(mod, Template(), _ => false, Units, probs);
            var land = r.Events.Single(e => e.On == "land");
            Ok(land.When == "Set.Due" && land.Phase == 2 && land.Flag == "Set.Landed1" && land.Near.SequenceEqual(new[] { "3", "2" }) && land.Quiet && land.Instruction == "Set.Came = true;",
                "kept whatever its rule (it is checked each turn), off-board tiles dropped");
            Ok(land.Units.Select(u => u.Unit).SequenceEqual(new[] { "LandUnit_Armor", "LandUnit_Infantry", "NavalUnit_MilitaryShip" }) && land.Units[0].When == "Set.Strong",
                "unknown units and cities left out: " + string.Join(",", land.Units.Select(u => u.Unit)));
            Ok(probs.Any(p => p.Contains("tile 99")) && probs.Any(p => p.Contains("LandUnit_Dragon")) && probs.Any(p => p.Contains("City_A is not a land unit")), "reported: " + string.Join(" | ", probs));
            Ok(r.Events.Any(e => e.On == "capture" && e.Fragment == null && e.Instruction == "Set.Gate = true;"), "a capture event that only makes changes is kept");
            Ok(r.TilesHeld == "Set.Held", "the tiles-held item carried to the plan");
            Ok(r.TilesTaken == "Set.Taken" && r.TilesLost == "Set.Lost" && r.PhaseOurLosses == "Set.Ours" && r.PhaseEnemyLosses == "Set.Theirs" && r.PhaseStart == "Set.Start",
                "the phase's war facts carried to the plan");
            var badVar = new List<string>();
            Ok(One("""{"items": [{"operation": "Mod_Bad2", "tilesTaken": "not a name"}]}""", badVar)?.TilesTaken == null && badVar.Any(p => p.Contains("tilesTaken")), "a phase fact that is no memory item name is refused: " + string.Join(" | ", badVar));
            // Where a phase began, kept as text, and the ground taken and lost against it.
            var snap = WarKit.PhaseSnapshot(2, 5, 11, new[] { "12", "3", "7" });
            bool read = WarKit.ReadSnapshot(snap, out var sp, out var so, out var se, out var sh);
            Ok(snap == "2|5|11|12,3,7" && read && sp == 2 && so == 5 && se == 11 && sh.SetEquals(new[] { "3", "7", "12" }),
                "a phase's start is written and read back: " + snap);
            Ok(!WarKit.ReadSnapshot("", out _, out _, out _, out _) && !WarKit.ReadSnapshot("x|1|2|", out _, out _, out _, out _) && WarKit.ReadSnapshot("1|0|0|", out _, out _, out _, out var none) && none.Count == 0,
                "an empty or broken start is not one; no tiles held is");
            var (taken, lost) = WarKit.PhaseGround(sh, new[] { "3", "12", "20", "21" });
            Ok(taken == 2 && lost == 1, $"taken and lost against the start: {taken} taken, {lost} lost");
            // A phase opens: the game hands tile 52 (a deployment tile the enemy took) back to the player without events.
            // The changes kept in step with 52 and wall tile 9 run for their new side only; a scene (fragment-only event,
            // run by the game) and a tile that didn't change hands run nothing.
            var capEvents = new List<WarEvent>
            {
                new() { On = "capture", Tile = "52", To = "Player", Instruction = "Set.Moridia = true;" },
                new() { On = "capture", Tile = "52", To = "Enemy", Instruction = "Set.Moridia = false;" },
                new() { On = "capture", Tile = "9", To = "Player", Instruction = "Set.Wall9 = true;" },
                new() { On = "capture", Tile = "9", To = "Enemy", Instruction = "Set.Wall9 = false;" },
                new() { On = "capture", Tile = "1", To = "Player", Fragment = "Zille_Captured" },
                new() { On = "capture", Tile = "1", To = "Enemy", Fragment = "Zille_Lost" },
                new() { On = "capture", Tile = "46", To = "Enemy", Instruction = "Set.Mave = false;" },
            };
            var reopen = WarKit.ReopenChanges(capEvents, new HashSet<string> { "9", "46", "61" }, new HashSet<string> { "52", "46", "61", "1" });
            Ok(reopen.Select(c => $"{c.Tile}>{c.To}:{c.Instruction}").SequenceEqual(new[] { "52>Player:Set.Moridia = true;", "9>Enemy:Set.Wall9 = false;" }),
                "a phase opening on a board handed over without events runs the changes of the tiles that changed sides, never a scene: " +
                string.Join(" | ", reopen.Select(c => $"{c.Tile}>{c.To}")));
            Ok(WarKit.ReopenChanges(capEvents, new HashSet<string> { "52", "9" }, new HashSet<string> { "52", "9" }).Count == 0, "the same board runs nothing");
            // "Only once": the first time a tile is taken, kept as text in the save; the others every time.
            {
                string ran = "";
                WarEvent Cap(string to, bool once, string code = "Set.Fort += 1;", string when = "") => new() { On = "capture", Tile = "52", To = to, Instruction = code, When = when, Once = once };
                Ok(WarKit.Due(Cap("Player", true), ref ran) && ran.StartsWith("52+") && !WarKit.Due(Cap("Player", true), ref ran), "due the first time only: " + ran);
                var loaded = string.Concat(ran);
                Ok(!WarKit.Due(Cap("Player", true), ref loaded) && loaded == ran, "and not again after a load");
                Ok(WarKit.Due(Cap("Enemy", true), ref ran) && WarKit.Due(Cap("Player", true, "Set.Other = true;"), ref ran) && WarKit.Due(Cap("Player", true, when: "Set.A"), ref ran) && ran.Split(',').Length == 4,
                    "the other side, other changes and another rule are events of their own: " + ran);
                var before = ran;
                Ok(WarKit.Due(Cap("Player", false), ref ran) && WarKit.Due(Cap("Player", false), ref ran) && ran == before, "one that may happen again always does, and is not kept");
                Ok(WarKit.Due(Cap("Player", true), ref before) == false && !before.Contains('"') && !before.Contains('\\'), "the list is plain text");
                string unset = null;
                Ok(WarKit.Due(Cap("Player", true), ref unset) && unset.Length > 0, "a save without the list");
            }

            // A strip of land 1-2-3-4-5-6 with sea S1 off 5 and 6: the player holds 1 and 2, the enemy the rest; a city on 6.
            WarKit.BoardTile T(string n, string owner, string unit, params string[] nb) => new() { Name = n, Owner = owner, Sea = n.StartsWith("S"), Unit = unit, Neighbours = nb.ToList() };
            var board = new[] { T("1", "Player", "Player", "2"), T("2", "Player", null, "1", "3"), T("3", "Enemy", null, "2", "4"), T("4", "Enemy", null, "3", "5"),
                T("5", "Enemy", "Enemy", "4", "6", "S1"), T("6", "Enemy", "Enemy", "5", "S1"), T("S1", "EmptySea", null, "5", "6") }.ToDictionary(t => t.Name);
            var ev = new WarEvent { On = "land", Side = "Enemy", Near = new() { "2", "6", "4" }, Quiet = true };
            var placed = WarKit.PlaceLanding(ev, new[] { "LandUnit_Armor", "LandUnit_Infantry", "NavalUnit_MilitaryShip", "LandUnit_Infantry" }, board, null, out var anchor);
            Ok(anchor == "6", "the anchor is the first near tile the side holds: " + anchor);
            Ok(placed.Select(x => x.unit + "@" + x.tile).SequenceEqual(new[] { "LandUnit_Armor@4", "NavalUnit_MilitaryShip@S1" }),
                "nearest free tile of the side, out of contact (3 touches the player), ships at sea; the rest find no tile: " + string.Join(",", placed.Select(x => x.unit + "@" + x.tile)));
            ev.Quiet = false;
            placed = WarKit.PlaceLanding(ev, new[] { "LandUnit_Infantry", "LandUnit_Infantry" }, board, null, out _);
            Ok(placed.Select(x => x.tile).SequenceEqual(new[] { "4", "3" }), "not quiet: next to the front too: " + string.Join(",", placed.Select(x => x.tile)));
            ev.Side = "Player"; ev.Near = new() { "6", "1" };
            placed = WarKit.PlaceLanding(ev, new[] { "LandUnit_Infantry" }, board, null, out anchor);
            Ok(anchor == "1" && placed.Single().tile == "2", "the player's landings go on the player's free ground: " + anchor + " " + string.Join(",", placed));
        }

        Case("war board: a phase settled without the map (settle): parsing, the outcome, the ground and the losses");
        {
            var probs = new List<string>();
            var op = One("""{"items": [{"operation": "Mod_Settle", "settle": {"when": "Set.Staff", "enemy": "Set.Enemy", "boost": "Set.Fit / 100", "luck": 10, "ratio": "Set.Ratio", "outcome": "Set.Outcome", "settled": "Set.Settled", "forces": [{"unit": "LandUnit_Infantry", "weight": 1}, {"unit": "LandUnit_Armor", "weight": 1.5, "when": "Set.Tanks"}, {"unit": "bad name!"}], "targets": [{"tile": "6"}, {"tile": 4, "when": "Set.Far"}], "outcomes": [{"name": "won", "atLeast": 1.0, "ground": "all", "rings": 1, "lossShare": 4, "enemyShare": 40}, {"name": "held", "atLeast": 0.55, "ground": "none", "lossShare": 3}, {"name": "routed", "ground": "fallback", "rings": 2, "loseCity": true, "lossShare": 2, "atLeastOne": false}, {"name": "odd", "ground": "sideways"}]}}]}""", probs);
            var st = op?.Settle;
            Ok(st != null && st.When == "Set.Staff" && st.Enemy == "Set.Enemy" && st.Boost == "Set.Fit / 100" && st.Luck == 10 && st.Ratio == "Set.Ratio" && st.Outcome == "Set.Outcome" && st.Settled == "Set.Settled",
                "the settle rule, the strengths, the luck and its memory items are read");
            Ok(st.Forces.Count == 2 && st.Forces[1].Weight == 1.5 && st.Forces[1].When == "Set.Tanks" && st.Targets.Select(t => t.Tile).SequenceEqual(new[] { "6", "4" }) && st.Targets[1].When == "Set.Far",
                "forces (a bad unit name left out) and targets (a tile written as a number forgiven)");
            Ok(st.Outcomes.Count == 4 && st.Outcomes[2].LoseCity && !st.Outcomes[2].AtLeastOne && st.Outcomes[0].EnemyShare == 40 && st.Outcomes[3].Ground == "none",
                "outcomes, an unknown ground read as none");
            Ok(probs.Any(p => p.Contains("unit")) && probs.Any(p => p.Contains("sideways")), "problems reported: " + string.Join(" | ", probs));
            var none = new List<string>();
            var s2 = One("""{"items": [{"operation": "Mod_S2", "settle": {"forces": [], "outcomes": []}}]}""", none);
            Ok(s2 != null && s2.Settle == null && none.Any(p => p.Contains("\"when\"")) && none.Any(p => p.Contains("enemy")) && none.Any(p => p.Contains("forces")) && none.Any(p => p.Contains("outcomes")) && none.Any(p => p.Contains("left out")),
                "a settle with no rule, enemy, forces or outcomes is reported and left out; the operation stays: " + string.Join(" | ", none));
            var resolved = WarKit.Resolve(One("""{"items": [{"operation": "Mod_S3", "settle": {"when": "x", "enemy": "1", "forces": [{"unit": "LandUnit_Infantry"}], "outcomes": [{"name": "a"}]}}]}"""), Template(), _ => true, Units, new List<string>());
            Ok(resolved.Settle?.When == "x", "the settle spec is carried to the plan");

            // The outcome: the first whose "at least" is reached and whose rule holds; else the worst that holds.
            bool H(string r) => r != "no";
            var outs = new List<SettleOutcome> { new() { Name = "two", AtLeast = 1.15, When = "no" }, new() { Name = "won", AtLeast = 1.0 }, new() { Name = "held", AtLeast = 0.55 }, new() { Name = "routed", When = "" } };
            Ok(WarSettleKit.Pick(1.2, outs, H).Name == "won" && WarSettleKit.Pick(0.7, outs, H).Name == "held" && WarSettleKit.Pick(0.1, outs, H).Name == "routed",
                "the outcome follows the ratio, skipping one whose rule doesn't hold");
            double l1 = WarSettleKit.LuckFactor(10, "Op", 2, 5), l2 = WarSettleKit.LuckFactor(10, "Op", 2, 5), l3 = WarSettleKit.LuckFactor(10, "Op", 3, 5);
            Ok(l1 == l2 && l1 >= 0.9 && l1 <= 1.1 && l1 != l3 && WarSettleKit.LuckFactor(0, "Op", 2, 5) == 1, $"luck: the same phase and turn give the same factor ({l1:0.000}), another phase another ({l3:0.000})");
            var lost = WarSettleKit.Losses(new Dictionary<string, int> { ["Inf"] = 9, ["Tank"] = 3, ["Mil"] = 0 }, 4, true);
            Ok(lost.Count == 1 && lost["Inf"] == 2, "losses: one in four of each kind (3 tanks lose none)");
            var one = WarSettleKit.Losses(new Dictionary<string, int> { ["Inf"] = 2, ["Tank"] = 3 }, 5, true);
            Ok(one.Count == 1 && one["Tank"] == 1 && WarSettleKit.Losses(new Dictionary<string, int> { ["Inf"] = 2 }, 5, false).Count == 0,
                "at least one unit of the biggest kind, unless the outcome says not");

            // A strip 1-2-3-4-5-6 with a side row 7-8-9 (7 by 3, 8 by 4, 9 by 5): the player holds 1 and 2; cities on 2 and 6.
            Dictionary<string, WarKit.BoardTile> Strip()
            {
                WarKit.BoardTile T(string n, string owner, params string[] nb) => new() { Name = n, Owner = owner, Neighbours = nb.ToList() };
                return new[] { T("1", "Player", "2"), T("2", "Player", "1", "3"), T("3", "Enemy", "2", "4", "7"), T("4", "Enemy", "3", "5", "8"),
                    T("5", "Enemy", "4", "6", "9"), T("6", "Enemy", "5"), T("7", "Enemy", "3", "8"), T("8", "Enemy", "7", "4", "9"), T("9", "Enemy", "8", "5") }.ToDictionary(t => t.Name);
            }
            var cities = new HashSet<string> { "2", "6" };
            string Show(List<(string tile, string owner)> c) => string.Join(",", c.Select(x => x.tile + (x.owner == "Player" ? "+" : "-")));
            var b1 = Strip();
            var won = WarSettleKit.Ground(b1, new[] { "6" }, new SettleOutcome { Ground = "all", Rings = 1 }, cities);
            Ok(Show(won) == "3+,4+,5+,6+,7+,8+,9+", "won: the road to the target and a ring around it: " + Show(won));
            var b2 = Strip();
            var half = WarSettleKit.Ground(b2, new[] { "6" }, new SettleOutcome { Ground = "halfway", Rings = 0 }, cities);
            Ok(Show(half) == "3+,4+", "halfway: half the road, never the city: " + Show(half));
            // A target the player's ground already surrounds (a city held encircled, as on a 3.1 board resumed from its
            // save) has no road to walk half of: the next target with one, else the front tile nearest the target.
            var b8 = Strip(); b8["5"].Owner = "Player";
            var aside = WarSettleKit.Ground(b8, new[] { "6", "7" }, new SettleOutcome { Ground = "halfway", Rings = 0 }, new HashSet<string> { "2", "6", "7" });
            Ok(Show(aside) == "3+", "halfway, the nearest target encircled: half the road to the next one: " + Show(aside));
            var b9 = Strip(); b9["5"].Owner = "Player";
            var near = WarSettleKit.Ground(b9, new[] { "6" }, new SettleOutcome { Ground = "halfway", Rings = 1 }, cities);
            Ok(Show(near) == "4+,3+,8+", "halfway, the only target encircled: the front tile nearest it and a ring: " + Show(near));
            var b3 = Strip();
            var noneMoved = WarSettleKit.Ground(b3, new[] { "6" }, new SettleOutcome { Ground = "none" }, cities);
            Ok(noneMoved.Count == 0, "held: nothing changes hands");
            var b4 = Strip(); b4["3"].Owner = "Player"; b4["7"].Owner = "Player";
            var back = WarSettleKit.Ground(b4, new[] { "6" }, new SettleOutcome { Ground = "fallback", Rings = 1, LoseCity = true }, cities);
            Ok(Show(back) == "3-,7-,2-", "routed: the front facing the aim falls back and the nearest city on the front is lost: " + Show(back));
            var b5 = Strip(); b5["6"].Owner = "Player";
            Ok(WarSettleKit.Ground(b5, new[] { "6" }, new SettleOutcome { Ground = "all", Rings = 1 }, cities).Count == 0, "a target already held is no target");

            // The enemy's units move onto the ground it took; a deployment tile no unit can reach stays the player's.
            var b6 = Strip(); b6["3"].Owner = "Player"; b6["7"].Owner = "Player";
            var fell = WarSettleKit.Ground(b6, new[] { "6" }, new SettleOutcome { Ground = "fallback", Rings = 1 }, cities);
            var tok = new List<SettleUnit> { new() { Tile = "4", Side = "Enemy" }, new() { Tile = "6", Side = "Enemy", City = true } };
            var givenBack = WarSettleKit.Advance(b6, fell, tok, new HashSet<string> { "3", "7" });
            Ok(tok[0].Tile == "3" && tok[1].Tile == "6" && givenBack.SequenceEqual(new[] { "7" }) && b6["7"].Owner == "Player" && Show(fell) == "3-",
                $"advance: the nearest unit holds the first tile taken (now on {tok[0].Tile}), the city stays; tile 7 has no unit left and is given back: {Show(fell)}, back {string.Join(",", givenBack)}");
            var b7 = Strip(); b7["3"].Owner = "Player"; b7["7"].Owner = "Player";
            var fell7 = WarSettleKit.Ground(b7, new[] { "6" }, new SettleOutcome { Ground = "fallback", Rings = 1 }, cities);
            var back7 = WarSettleKit.Advance(b7, fell7, new List<SettleUnit> { new() { Tile = "4", Side = "Enemy" } }, new HashSet<string>());
            Ok(back7.Count == 0 && Show(fell7) == "3-,7-", "advance: ground off the deployment tiles is kept with no unit on it (the save keeps its owner)");
            Ok(WarKit.HeldList(new[] { "12", "S2", "3", "3" }) == "3,12,S2" && WarKit.Bare("Tile_17") == "17" && WarKit.Bare("17") == "17", "held tiles in tile order; the game's token tile names read bare");
        }

        Case("war board: an event whose rule can't be run is left out and reported");
        {
            var mod = One("""{"items": [{"operation": "Mod_Op", "events": [{"on": "turn", "fragment": "X", "when": "broken ("}]}]}""");
            var probs = new List<string>();
            var r = WarKit.Resolve(mod, Template(), _ => throw new Exception("syntax"), Units, probs);
            Ok(r.Events.Count == 0 && probs.Any(p => p.Contains("can't be run")), "left out: " + string.Join(" | ", probs));
        }

        Case("objectives: kit/Objective.json loads; operations refer to objectives by name");
        {
            var sm = NewStoryMods("kit-obj");
            KitMod(sm, "01_m1", M("m1"), new[] {
                ("Objective.json", """
{"format": 1, "items": [
                    {"name": "Mod_TakePort", "title": "Take the port", "description": "It feeds the city.", "tile": "3", "onComplete": "Set.Port = true;"},
                    {"name": "Mod_NoTile", "title": "Nowhere"},
                    {"name": "Mod_Untitled", "tile": "4"},
                    {"name": "Mod_TakePort", "title": "Again", "tile": "2"}]}
"""),
                ("WarOperation.json", """{"items": [{"operation": "Mod_Op", "objectives": ["Mod_TakePort", {"name": "Mod_Later", "startWithOperation": false}, {"name": "Mod_Inline", "title": "Hold", "tile": "1"}]}]}""") },
                ("OperationData.json", OpData));
            KitMod(sm, "02_m2", M("m2"), new[] { ("Objective.json", """{"items": [{"name": "Mod_TakePort", "title": "Mine", "tile": "2"}]}""") });
            var (_, recs, _) = Load(sm, WarGame());
            var r1 = recs.First(r => r.ModId == "m1" && r.File == "kit/Objective"); var r2 = recs.First(r => r.ModId == "m2");
            Ok(r1.Error == null && r1.Added.SequenceEqual(new[] { "Mod_TakePort" }), "one good objective: " + r1);
            Ok(r1.Problems.Any(x => x.Contains("Mod_NoTile") && x.Contains("no \"tile\"")) && r1.Problems.Any(x => x.Contains("Mod_Untitled") && x.Contains("title"))
                && r1.Problems.Any(x => x.Contains("twice")), "bad ones skipped: " + string.Join(" | ", r1.Problems));
            Ok(r2.Problems.Any(x => x.Contains("already defined by m1")) && Kit.Objectives["Mod_TakePort"].Mod == "m1" && Kit.Objectives["Mod_TakePort"].OnComplete == "Set.Port = true;", "first mod keeps it: " + r2);
            var op = Kit.Operations["Mod_Op"];
            Ok(op.Objectives.Count == 3 && op.Objectives[0].Ref && op.Objectives[0].StartWithOperation && op.Objectives[1].Ref && !op.Objectives[1].StartWithOperation && !op.Objectives[2].Ref,
                "references and an inline objective read");
            var probs = new List<string>();
            var res = WarKit.Resolve(op, Template(), _ => true, Units, probs, n => Kit.Objectives.TryGetValue(n, out var o) ? o : null);
            Ok(res.Objectives.Select(o => o.Name + "@" + o.Tile + (o.StartWithOperation ? "+" : "")).SequenceEqual(new[] { "Mod_TakePort@3+", "Mod_Inline@1" }),
                "resolved: the reference filled in, the missing one left out: " + string.Join(",", res.Objectives.Select(o => o.Name + "@" + o.Tile)));
            Ok(probs.Any(p => p.Contains("Mod_Later") && p.Contains("kit/Objective.json")), "missing reference reported: " + string.Join(" | ", probs));
            var probs2 = new List<string>();
            var small = WarKit.Resolve(One("""{"items": [{"operation": "Mod_Op", "tiles": ["1", "2"], "objectives": ["Mod_TakePort"]}]}"""), Template(), _ => true, Units, probs2, n => Kit.Objectives.GetValueOrDefault(n));
            Ok(small.Objectives.Count == 0 && probs2.Any(p => p.Contains("tile 3, which is not in the operation")), "an objective off the board is left out");
        }

        Case("unit types: kit/UnitType.json loads; war boards accept them by their own class");
        {
            var sm = NewStoryMods("kit-units");
            KitMod(sm, "01_m1", M("m1"), new[] {
                ("UnitType.json", """
{"format": 1, "items": [
  {"name": "Mod_Guard", "base": "LandUnit_Infantry", "class": "LandUnit", "side": "HouseToras", "title": "Royal Guard", "description": "Picked men.",
   "stats": {"organization": 5, "attack": 4, "defence": 6}, "flags": {"skipMountainPenalty": true}, "trainable": true,
   "costs": {"manpower": 3, "equipment": 2}, "variables": {"total": "Mod.Guard_Total", "dead": "Mod.Guard_Dead"}, "icon": "mod:m1/guard", "scale": 1.2},
  {"name": "Mod_Fort", "base": "City_Arces", "class": "City", "variables": {"captured": "Mod.Fort_Taken"}},
  {"name": "Mod_Bad", "base": "LandUnit_Infantry", "class": "Dragon", "side": "Martians", "stats": {"attack": 500, "luck": 3}, "costs": {"gold": 1}, "variables": {"total": "not a var"}},
  {"name": "Mod_NoBase"}]}
"""),
                ("WarOperation.json", """{"items": [{"operation": "Mod_Op", "enemyUnits": [{"units": [{"tile": "3", "unit": "Mod_Guard"}, {"tile": "S1", "unit": "Mod_Guard"}]}], "enemyCities": [{"units": [{"tile": "4", "unit": "Mod_Fort"}]}]}]}""") },
                ("OperationData.json", OpData));
            var (_, recs, _) = Load(sm, WarGame());
            var r = recs.First(x => x.File == "kit/UnitType");
            Ok(r.Error == null && r.Added.SequenceEqual(new[] { "Mod_Guard", "Mod_Fort" }), "two good unit types: " + r);
            var g = Kit.UnitTypes["Mod_Guard"];
            Ok(g.Base == "LandUnit_Infantry" && g.Side == "HouseToras" && g.Organization == 5 && g.Defence == 6 && g.LandSupport == null && g.SkipMountainPenalty == true && g.CanBlockade == null
                && g.Trainable == true && g.Costs["manpower"] == 3 && g.Variables["total"] == "Mod.Guard_Total" && g.Icon == "mod:m1/guard" && g.Scale == 1.2 && g.Deployable, "values read, the rest left to the base");
            Ok(!Kit.UnitTypes["Mod_Fort"].Deployable, "a city is never deployed by the player");
            var bad = string.Join(" | ", r.Problems);
            Ok(r.Problems.Any(x => x.Contains("Mod_Bad") && x.Contains("Dragon") && x.Contains("Martians") && x.Contains("500") && x.Contains("luck") && x.Contains("gold") && x.Contains("Set.Name"))
                && r.Problems.Any(x => x.Contains("Mod_NoBase") && x.Contains("no \"base\"")), "bad ones skipped, every problem said: " + bad);
            Ok(UnitTypeKit.CheckBase(g, "LandUnit") == null && UnitTypeKit.CheckBase(g, "NavalUnit")!.Contains("same class") && UnitTypeKit.CheckBase(g, null)!.Contains("not one of the game's"), "the base must be of the same class");
            var units = new HashSet<string>(Units) { "Mod_Guard", "Mod_Fort" };
            var probs = new List<string>();
            var res = WarKit.Resolve(Kit.Operations["Mod_Op"], Template(), _ => true, units, probs, null, n => Kit.UnitTypes.TryGetValue(n, out var u) ? u.Class : null);
            Ok(res.EnemyUnits[0].Units.Select(u => u.Unit + "@" + u.Tile).SequenceEqual(new[] { "Mod_Guard@3" }) && probs.Any(p => p.Contains("Mod_Guard can't stand on sea tile S1")),
                "a mod land unit stays off the sea: " + string.Join(" | ", probs));
            Ok(res.EnemyCities[0].Units.Single().Unit == "Mod_Fort" && !probs.Any(p => p.Contains("Mod_Fort")), "a mod city counts as a city by its class");
            Ok(WarKit.ClassOf("NavalUnit_X") == "NavalUnit" && WarKit.ClassOf("Mod_Guard", n => n == "Mod_Guard" ? "AirUnit" : null) == "AirUnit", "class from the name or the mod's own");
        }

        Case("pictures: images/*.png load as mod:<id>/<name>; bad ones are reported, not loaded");
        {
            var sm = NewStoryMods("kit-images");
            var dir = Mod(sm, "01_m1", M("m1"), ("NewsData.json", """{"items": [{"NameInDatabase": "News_M1", "NewsProperties": {"Title": "t"}}]}"""));
            Directory.CreateDirectory(Path.Combine(dir, "images"));
            static byte[] Png(int w, int h)
            {
                var b = new byte[33];
                new byte[] { 0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 0, 0, 0, 13, (byte)'I', (byte)'H', (byte)'D', (byte)'R' }.CopyTo(b, 0);
                b[16] = (byte)(w >> 24); b[17] = (byte)(w >> 16); b[18] = (byte)(w >> 8); b[19] = (byte)w;
                b[20] = (byte)(h >> 24); b[21] = (byte)(h >> 16); b[22] = (byte)(h >> 8); b[23] = (byte)h;
                return b;
            }
            File.WriteAllBytes(Path.Combine(dir, "images", "logo.png"), Png(1600, 285));
            File.WriteAllBytes(Path.Combine(dir, "images", "huge.png"), Png(9000, 10));
            File.WriteAllText(Path.Combine(dir, "images", "fake.png"), "not a picture");
            File.WriteAllText(Path.Combine(dir, "images", "notes.txt"), "x");
            File.WriteAllBytes(Path.Combine(dir, "images", "bad name.png"), Png(4, 4));
            var info = new List<string>();
            var mods = StoryMod.Discover(sm, new List<ModProblem>(), info.Add);
            Ok(mods[0].Images.Keys.OrderBy(k => k, StringComparer.Ordinal).SequenceEqual(new[] { "fake", "huge", "logo" }), "PNG files with good names are found: " + string.Join(",", mods[0].Images.Keys));
            Ok(info.Any(i => i.Contains("notes.txt")) && info.Any(i => i.Contains("bad name.png")), "other files are named and ignored: " + string.Join(" | ", info));
            var (_, recs, _) = Load(sm);
            var r = recs.First(x => x.File == "kit/images");
            Ok(r.Added.SequenceEqual(new[] { "mod:m1/logo" }) && Kit.Images.ContainsKey("mod:m1/logo") && !Kit.Images.ContainsKey("mod:m1/huge"), "the good picture loads under its key: " + r);
            Ok(r.Problems.Any(p => p.Contains("huge.png") && p.Contains("9000x10")) && r.Problems.Any(p => p.Contains("fake.png") && p.Contains("not a PNG")) && !r.ModLeftOut,
                "bad pictures are reported, the mod still loads: " + string.Join(" | ", r.Problems));
            Ok(ImageKit.Check(Path.Combine(dir, "images", "logo.png")) is (1600, 285, null), "the size is read from the header");
        }

        Case("audio: audio/*.ogg and *.wav load as mod:<id>/<name>; bad ones and missing ones are reported");
        {
            var sm = NewStoryMods("kit-audio");
            var dir = KitMod(sm, "01_m1", M("m1"), new[] { ("WarOperation.json", """{"format": 1, "items": [{"name": "Op_M1", "base": "Operation_1", "settings": {"musicIntro": "mod:m1/war", "musicLoop": "Music/R_Traitor_Loop.ogg"}}]}""") },
                ("FlowInstructionData.json", """{"items": [{"Id": "0x1", "Expression": "PlayMusic(\"mod:m1/theme\", \"mod:m1/theme_Loop\"); PlaySoundEffect(\"mod:m1/bell\"); PlaySoundEffect(\"mod:m1/gone\"); PlayMusic(\"S_Master\", \"S_Master_Loop\")"}]}"""));
            var a = Path.Combine(dir, "audio");
            Directory.CreateDirectory(a);
            var tone = Path.Combine(AppContext.BaseDirectory, "tone.ogg");   // tests/audio/tone.ogg: a 440 Hz sine, 0.5 s, mono, at ffmpeg's 1/8 level
            File.Copy(tone, Path.Combine(a, "theme.ogg"));
            // a WAV: 16-bit stereo, 0.25 s at 8000 Hz, left a ramp, right silent
            static byte[] Wav(int frames, int rate)
            {
                var ms = new MemoryStream(); var w = new BinaryWriter(ms);
                w.Write("RIFF"u8); w.Write(36 + frames * 4); w.Write("WAVE"u8);
                w.Write("fmt "u8); w.Write(16); w.Write((short)1); w.Write((short)2); w.Write(rate); w.Write(rate * 4); w.Write((short)4); w.Write((short)16);
                w.Write("LIST"u8); w.Write(3); w.Write("abc"u8); w.Write((byte)0);   // an odd-sized chunk before the data
                w.Write("data"u8); w.Write(frames * 4);
                for (int i = 0; i < frames; i++) { w.Write((short)(i * 16)); w.Write((short)0); }
                return ms.ToArray();
            }
            File.WriteAllBytes(Path.Combine(a, "bell.wav"), Wav(2000, 8000));
            File.WriteAllText(Path.Combine(a, "broken.ogg"), "not a sound");
            File.WriteAllText(Path.Combine(a, "notes.mp3"), "x");
            File.Copy(tone, Path.Combine(a, "bad name.ogg"));
            var info = new List<string>();
            var mods = StoryMod.Discover(sm, new List<ModProblem>(), info.Add);
            Ok(mods[0].Audio.Keys.OrderBy(k => k, StringComparer.Ordinal).SequenceEqual(new[] { "bell", "broken", "theme" }), "ogg and wav files with good names are found: " + string.Join(",", mods[0].Audio.Keys));
            Ok(info.Any(i => i.Contains("notes.mp3")) && info.Any(i => i.Contains("bad name.ogg")), "other files are named and ignored: " + string.Join(" | ", info));
            var (_, recs, _) = Load(sm);
            var r = recs.First(x => x.File == "kit/audio");
            Ok(r.Added.SequenceEqual(new[] { "mod:m1/bell", "mod:m1/theme" }) && Kit.Audio.ContainsKey("mod:m1/theme") && !Kit.Audio.ContainsKey("mod:m1/broken") && !r.ModLeftOut,
                "the good files load under their keys, the mod still loads: " + r);
            Ok(r.Problems.Any(p => p.Contains("broken.ogg") && p.Contains("Ogg Vorbis")), "a file that isn't sound is reported: " + string.Join(" | ", r.Problems));
            Ok(r.Problems.Any(p => p.Contains("mod:m1/gone") && p.Contains("FlowInstructionData")) && r.Problems.Any(p => p.Contains("mod:m1/war") && p.Contains("kit/WarOperation")),
                "tracks and sounds played that no mod has are reported, with the file that plays them: " + string.Join(" | ", r.Problems));
            Ok(!r.Problems.Any(p => p.Contains("theme") || p.Contains("bell") || p.Contains("S_Master")), "a track's missing loop part loops the track; the game's own names are not checked");
            Ok(AudioKit.Resolve(Kit.Audio, "mod:m1/theme_Loop", out var used) != null && used == "mod:m1/theme", "theme_Loop falls back to theme");
            Ok(AudioKit.KeyIn("Assets/Addressable Assets/Audio/mod:m1/theme.ogg") == "mod:m1/theme" && AudioKit.KeyIn("mod:m1/bell") == "mod:m1/bell" && AudioKit.KeyIn("Music/R_Traitor.ogg") == null,
                "a mod key is found in the paths the game makes");
            Ok(AudioKit.Check(Path.Combine(a, "theme.ogg")) is (1, 22050, > 0.45 and < 0.55, null), "an Ogg's header: " + AudioKit.Check(Path.Combine(a, "theme.ogg")));
            using (var p = AudioKit.Open(Path.Combine(a, "theme.ogg")))
            {
                var buf = new float[30000]; int n = 0, k;
                while ((k = p.Read(buf, n, buf.Length - n)) > 0) n += k;
                float peak = 0; for (int i = 0; i < n; i++) peak = Math.Max(peak, Math.Abs(buf[i]));
                Ok(Math.Abs(n - 11025) < 64 && peak > 0.1, $"the Ogg decodes whole: {n} samples, peak {peak:0.00}");
            }
            Ok(AudioKit.Check(Path.Combine(a, "bell.wav")) is (2, 8000, 0.25, null), "a WAV's header: " + AudioKit.Check(Path.Combine(a, "bell.wav")));
            using (var p = AudioKit.Open(Path.Combine(a, "bell.wav")))
            {
                var buf = new float[5000]; int n = 0, k;
                while ((k = p.Read(buf, n, 1000)) > 0) n += k;
                Ok(n == 4000 && buf[2] == 16 / 32768f && buf[3] == 0 && buf[3998] == 1999 * 16 / 32768f, $"the WAV reads as floats: {n} samples");
            }
        }

        Case("news pictures and map places: kit files checked against the merged database");
        {
            var sm = NewStoryMods("kit-places");
            var dir = KitMod(sm, "01_m1", M("m1"), new[] {
                ("NewsPicture.json", """{"format": 1, "items": [{"name": "News_M1", "image": "mod:m1/pic"}, {"name": "News_Game", "image": "Codex Entries/c_x"}, {"name": "News_None", "image": "mod:m1/pic"}, {"name": "News_NoImage"}]}"""),
                ("MapPlace.json", """{"format": 1, "items": [{"name": "M1_Bridge", "base": "City_A", "east": 2.5, "north": -1, "kind": "Event"}, {"name": "M1_NoRecord", "base": "City_A"}, {"name": "M1_BadKind", "base": "City_A", "kind": "Castle"}, {"name": "M1_FarAway", "base": "City_A", "east": 900}, {"name": "M1_NoBase", "base": "City_Gone"}]}""") },
                ("NewsData.json", """{"items": [{"NameInDatabase": "News_M1", "NewsProperties": {"Title": "t"}}]}"""),
                ("MapTokenData.json", """{"items": [{"NameInDatabase": "M1_Bridge", "MapTokenProperties": {"Title": "Bridge", "ImagePath": "mod:m1/pic"}}, {"NameInDatabase": "M1_FarAway", "MapTokenProperties": {"Title": "x"}}, {"NameInDatabase": "M1_NoBase", "MapTokenProperties": {"Title": "x"}}]}"""));
            Directory.CreateDirectory(Path.Combine(dir, "images"));
            File.WriteAllBytes(Path.Combine(dir, "images", "pic.png"), new byte[] { 0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 0, 0, 0, 13, (byte)'I', (byte)'H', (byte)'D', (byte)'R', 0, 0, 1, 0, 0, 0, 1, 0, 8, 6, 0, 0, 0 });
            var db = Game();
            db.T["NewsData"] = """{"items": [{"Id": "0x71", "NameInDatabase": "News_Game", "NewsProperties": {"Title": "g"}}]}""";
            db.T["MapTokenData"] = """{"items": [{"Id": "0x72", "NameInDatabase": "City_A", "MapTokenProperties": {"Title": "A"}}]}""";
            var (_, recs, _) = Load(sm, db);
            var n = recs.First(x => x.File == "kit/NewsPicture");
            Ok(n.Added.SequenceEqual(new[] { "News_M1", "News_Game" }) && Kit.NewsPictures["News_M1"].Image == "mod:m1/pic", "pictures on the mod's article and a game article: " + n);
            Ok(n.Problems.Any(p => p.Contains("News_None") && p.Contains("no news article")) && n.Problems.Any(p => p.Contains("News_NoImage") && p.Contains("no \"image\"")), "the rest are said: " + string.Join(" | ", n.Problems));
            var m = recs.First(x => x.File == "kit/MapPlace");
            Ok(m.Added.SequenceEqual(new[] { "M1_Bridge" }) && Kit.Places["M1_Bridge"].East == 2.5 && Kit.Places["M1_Bridge"].North == -1 && Kit.Places["M1_Bridge"].Kind == "Event", "places with a record and a base: " + m);
            Ok(m.Problems.Any(p => p.Contains("M1_BadKind") && p.Contains("Castle")), "an unknown kind is said: " + string.Join(" | ", m.Problems));
            Ok(m.Problems.Any(p => p.Contains("M1_NoRecord") && p.Contains("no MapTokenData")) && m.Problems.Any(p => p.Contains("M1_NoBase") && p.Contains("City_Gone"))
                && m.Problems.Any(p => p.Contains("M1_FarAway") && p.Contains("900")), "and the problems: " + string.Join(" | ", m.Problems));
        }

        Case("scene orders: kit/SceneOrder.json loads against the database; who waits for whom");
        {
            var sm = NewStoryMods("kit-order");
            KitMod(sm, "01_m1", M("m1"), new[] {
                ("SceneOrder.json", """{"format": 1, "items": [{"name": "M1_Call1", "after": ["Conv_A"], "blocksWar": true}, {"name": "M1_Call2", "after": ["M1_Call1", "Gone"]}, {"name": "M1_Call3", "before": ["Conv_B"], "blocksTurnEnd": true}, {"name": "M1_None"}, {"name": "Nowhere", "after": ["Conv_A"]}, {"name": "M1_Self", "after": ["M1_Self"]}]}""") },
                ("ConversationData.json", """{"items": [{"NameInDatabase": "M1_Call1"}, {"NameInDatabase": "M1_Call2"}, {"NameInDatabase": "M1_Call3"}, {"NameInDatabase": "M1_None"}, {"NameInDatabase": "M1_Self"}]}"""));
            var (_, recs, _) = Load(sm, Game());
            var r = recs.First(x => x.File == "kit/SceneOrder");
            Ok(r.Added.SequenceEqual(new[] { "M1_Call1", "M1_Call2", "M1_Call3" }), "three orders load: " + r);
            Ok(r.Problems.Any(p => p.Contains("Gone") && p.Contains("not a story fragment")) && r.Problems.Any(p => p.Contains("Nowhere"))
                && r.Problems.Any(p => p.Contains("M1_None") && p.Contains("says nothing")) && r.Problems.Any(p => p.Contains("M1_Self") && p.Contains("itself")),
                "and the problems: " + string.Join(" | ", r.Problems));
            Ok(Kit.SceneOrders["M1_Call2"].After.SequenceEqual(new[] { "M1_Call1" }), "a name that isn't a fragment is left out");
            var specs = Kit.SceneOrders;
            bool War(string n) => n.StartsWith("War", StringComparison.Ordinal);
            string H(params string[] w) => string.Join(",", SceneOrderKit.Held(w, specs, War).OrderBy(x => x, StringComparer.Ordinal));
            Ok(H("Conv_A", "M1_Call1", "M1_Call2", "War_1") == "M1_Call1,M1_Call2,War_1", "while Conv_A waits, call 1, call 2 (after call 1) and the war table (held by call 1) wait: " + H("Conv_A", "M1_Call1", "M1_Call2", "War_1"));
            Ok(H("M1_Call1", "M1_Call2", "War_1") == "M1_Call2,War_1", "then call 1 is open; call 2 and the war table wait for it: " + H("M1_Call1", "M1_Call2", "War_1"));
            Ok(H("M1_Call2", "War_1") == "", "then call 2 and the war table");
            Ok(H("M1_Call3", "Conv_B") == "Conv_B", "a scene that comes before a game scene holds it");
            var mine = SceneOrderKit.ModFragments(recs);
            Ok(string.Join(",", mine.OrderBy(x => x, StringComparer.Ordinal)) == "M1_Call1,M1_Call2,M1_Call3,M1_None,M1_Self", "the mod's fragments: the conversations it adds: " + string.Join(",", mine));
            Ok(SceneOrderKit.TurnEndBlocker(new[] { "Conv_B", "M1_Call3" }, mine) == "M1_Call3" && SceneOrderKit.TurnEndBlocker(new[] { "Conv_B", "M1_None" }, mine) == "M1_None"
                && SceneOrderKit.TurnEndBlocker(new[] { "Conv_B" }, mine) == null, "every fragment of a mod blocks the end of the turn while it waits, with or without an order; the game's own are the game's to count");
            Ok(Kit.SceneOrders["M1_Call3"].BlocksTurnEnd && !r.Problems.Any(p => p.Contains("M1_Call3")), "an older order's \"blocksTurnEnd\" still loads");
            var circle = new Dictionary<string, SceneOrderSpec> { ["A"] = new() { Name = "A", After = { "B" } }, ["B"] = new() { Name = "B", After = { "A" } } };
            Ok(string.Join(",", SceneOrderKit.Held(new[] { "B", "A" }, circle, _ => false)) == "A", "in a circle the first one is let through");
        }

        Case("map paints: kit/MapPaint.json reads; the parts painted follow rules and war tiles; the picture and its band");
        {
            var probs = new List<string>();
            using var doc = JsonDocument.Parse("""
{"format": 1, "items": [
  {"name": "Mod_Divided", "layer": "MapLayer_Zille_Brenas", "regions": "mod:m/zille", "fill": "layer", "heldTiles": "Set.Held", "when": "Set.War",
   "parts": [{"name": "North", "index": 1, "tiles": ["3", "4"]}, {"name": "South", "index": 2, "when": "no"}], "band": {"colour": "#102030", "width": 1}},
  {"name": "Mod_Bad", "layer": "L", "regions": "mod:m/x", "fill": "pink", "parts": [{"name": "A", "tiles": ["1"]}, {"name": "B", "index": 3, "tiles": ["1"]}]},
  {"name": "Mod_Isles", "layer": "MapLayer_World_Zille_Rizia", "regions": "mod:m/isles", "fill": "average", "offset": {"x": -64}, "parts": [{"name": "Wals", "index": 2}]},
  {"name": "Mod_Far", "layer": "L", "regions": "mod:m/x", "offset": {"x": 9000}, "parts": [{"name": "A", "index": 1}]}
]}
""");
            var ps = MapPaintKit.Parse(doc.RootElement, "m", probs);
            var d = ps.FirstOrDefault(x => x.Name == "Mod_Divided");
            Ok(d != null && d.Parts.Count == 2 && d.Parts[0].Tiles.SequenceEqual(new[] { "3", "4" }) && d.Band?.R == 0x10 && d.Band.Width == 1 && d.HeldTiles == "Set.Held",
                "a map paint reads: its parts, their war tiles and the band");
            Ok(probs.Any(x => x.Contains("fill")) && probs.Any(x => x.Contains("index")) && probs.Any(x => x.Contains("heldTiles")),
                "a bad fill, a part with no number and war tiles with no held-tiles item are reported: " + string.Join(" | ", probs));
            var on = MapPaintKit.Painted(d, r => r != "no", new HashSet<string> { "4" });
            var off = MapPaintKit.Painted(d, r => r != "no", new HashSet<string> { "9" });
            Ok(on.SetEquals(new[] { 1 }) && off.Count == 0, "a part is painted while the player holds one of its tiles and its rule holds");
            // A 4x1 strip: part 1, part 1, part 2, part 2; the layer red with full alpha.
            var layer = new byte[] { 200, 0, 0, 255, 200, 0, 0, 255, 200, 0, 0, 255, 200, 0, 0, 255 };
            var px = MapPaintKit.Compose(4, 1, layer, new byte[] { 1, 1, 2, 2 }, new HashSet<int> { 1 }, "layer", "clear", new PaintBand { R = 1, G = 2, B = 3, Width = 1 });
            Ok(px[0] == 200 && px[3] == 255 && px[4] == 200 && px[8] == 1 && px[11] == 255 && px[12] == 0 && px[15] == 0,
                "painted pixels take the layer's colour, the band goes on the next pixel of the region, the rest stays clear");
            var flat = MapPaintKit.Compose(2, 1, layer.Take(8).ToArray(), new byte[] { 1, 0 }, new HashSet<int> { 1 }, "#0a0b0c", "layer", null);
            Ok(flat[0] == 10 && flat[1] == 11 && flat[2] == 12 && flat[4] == 200, "a colour fill; outside the parts the layer is kept when asked");
            var clearLayer = new byte[8];
            var avg = MapPaintKit.Compose(2, 1, clearLayer, new byte[] { 1, 2 }, new HashSet<int> { 1 }, "#0a0b0c", "clear", new PaintBand { R = 9, G = 9, B = 9, Width = 1 });
            Ok(avg[0] == 10 && avg[3] == 255 && avg[4] == 9 && avg[7] == 255, "a flat fill paints the region picture's shape where the layer draws nothing (an isle), band and all");
            var rs = MapPaintKit.Resample(new byte[] { 5, 0, 0, 255, 7, 0, 0, 0 }, 2, 1, 4, 1);
            Ok(rs.SequenceEqual(new byte[] { 5, 5, 0, 0 }), "the region picture is stretched to the layer; clear pixels belong to no part");
            // A paint moved off the layer's picture (the world map's Kreleck isles lie west of its Zille layer).
            var isles = ps.FirstOrDefault(x => x.Name == "Mod_Isles");
            Ok(isles != null && isles.OffsetX == -64 && isles.OffsetY == 0 && probs.Any(x => x.Contains("Mod_Far") && x.Contains("x")), "an offset reads; one beyond 4096 pixels is reported: " + string.Join(" | ", probs.Where(x => x.Contains("Mod_Far"))));
            Ok(MapPaintKit.LayerShift(-64, 32, 256, 256, 512, 1024) == (-128, 128), "an offset in the region picture's pixels, in the layer's (another size)");
            var strip = new byte[] { 1, 0, 0, 255, 2, 0, 0, 255, 3, 0, 0, 255, 4, 0, 0, 255 };
            var moved = MapPaintKit.Shift(strip, 4, 1, -1, 0);
            Ok(moved[0] == 0 && moved[3] == 0 && moved[4] == 1 && moved[8] == 2 && moved[12] == 3, "moved one pixel left, the paint's pixel 1 lies over the layer's pixel 0; beyond the layer it is clear");
            Ok(MapPaintKit.Shift(strip, 4, 1, 0, 0) == strip && MapPaintKit.Shift(new byte[] { 0, 0, 0, 0, 5, 0, 0, 255 }, 1, 2, 0, 1)[0] == 5, "no offset keeps the layer; up reads the row above");
        }

        Case("credits: kit/Credits.json reads, and the rows go into the story's roll");
        {
            var probs = new List<string>();
            using var doc = JsonDocument.Parse("""
{"format": 1, "items": [
  {"name": "Mine_Start", "pack": "StoryPack_X", "at": "start", "rows": [{"text": "The Bridge, a mod", "type": "primary-group-title"}, {"text": "Ada, Bo", "type": "primary-name"}]},
  {"name": "Mine_End", "pack": "StoryPack_X", "at": "end", "rows": [{"text": "Thanks", "type": "primary-role"}]},
  {"name": "Mine_Bad", "pack": "StoryPack_X", "rows": [{"text": "x", "type": "pink"}]}
]}
""");
            var cs = CreditsKit.Parse(doc.RootElement, "m", probs);
            Ok(cs.Count == 2 && probs.Any(p => p.Contains("Mine_Bad")), "two credits read, a row of an unknown type is reported: " + string.Join(" | ", probs));
            var csv = "Text,Type\r\nStudio,primary-group-title\r\nSomeone,primary-name\r\n";
            var got = CreditsKit.Compose(csv, "StoryPack_X", cs);
            Ok(got == "Text,Type\r\nThe Bridge, a mod,primary-group-title\r\n\"Ada, Bo\",primary-name\r\nStudio,primary-group-title\r\nSomeone,primary-name\r\nThanks,primary-role\r\n".Replace("The Bridge, a mod", "\"The Bridge, a mod\""),
                "the mod's rows after the header and at the end, quoted where they hold a comma: " + got);
            Ok(CreditsKit.Compose(csv, "StoryPack_Other", cs) == null, "another story's roll is left alone");
            var tr = CreditsKit.Translate("Text,Type\r\nThanks,primary-group-title\r\n\"Ministry of A, B\",primary-role\r\n\"Say \"\"hi\"\"\",primary-role\r\nAda,primary-name\r\n",
                (t, type) => type == "primary-role" ? (t.StartsWith("Ministry") ? "B ve A Bakanlığı" : t == "Say \"hi\"" ? "De, \"selam\"" : null) : t == "Thanks" ? "Teşekkürler" : null);
            Ok(tr == "Text,Type\r\nTeşekkürler,primary-group-title\r\nB ve A Bakanlığı,primary-role\r\n\"De, \"\"selam\"\"\",primary-role\r\nAda,primary-name\r\n", "the roll in another language, quotes and line ends kept: " + tr);
            Ok(CreditsKit.Translate(csv, (_, _) => null) == null && CreditsKit.Translate(csv, (t, _) => t) == null, "a roll with nothing to translate is left as it is");
        }

        Case("pictures of a language: lang/<Language>/ and .dds files");
        {
            var sm = NewStoryMods("langpics");
            var dir = Mod(sm, "tr", M("tr"));
            var folder = Path.Combine(dir, "lang", "Testish"); Directory.CreateDirectory(folder);
            Directory.CreateDirectory(Path.Combine(dir, "lang", "Orphanish")); Directory.CreateDirectory(Path.Combine(dir, "images", "game"));
            File.WriteAllText(Path.Combine(dir, "lang", "Testish.json"), """{"texts": [], "interface": [{"source": "Map", "text": "Pam"}]}""");
            // 8x8, DXT1: four blocks, each with its number and rows 1 2 3 4
            byte[] DdsFile(string kind, int w, int h, int bytes)
            {
                var f = new byte[128 + bytes];
                void U(int o, uint v) => BitConverter.GetBytes(v).CopyTo(f, o);
                U(0, 0x20534444); U(4, 124); U(12, (uint)h); U(16, (uint)w); U(76, 32); U(80, 4); System.Text.Encoding.ASCII.GetBytes(kind).CopyTo(f, 84);
                return f;
            }
            var dxt1 = DdsFile("DXT1", 8, 8, 32);
            for (int b = 0; b < 4; b++) { dxt1[128 + b * 8] = (byte)(b + 1); for (int r = 0; r < 4; r++) dxt1[128 + b * 8 + 4 + r] = (byte)(r + 1); }
            File.WriteAllBytes(Path.Combine(folder, "T_Map_X.dds"), dxt1);
            File.WriteAllBytes(Path.Combine(folder, "T_Odd.dds"), DdsFile("DXT1", 6, 8, 32));
            File.WriteAllBytes(Path.Combine(folder, "T_Short.dds"), DdsFile("DXT5", 8, 8, 32));
            File.WriteAllText(Path.Combine(folder, "readme.txt"), "x");
            File.WriteAllBytes(Path.Combine(dir, "images", "game", "T_Map_X.dds"), dxt1);
            File.WriteAllBytes(Path.Combine(dir, "images", "game", "T_Map_Y.dds"), dxt1);
            var said = new List<string>(); var probs = new List<ModProblem>();
            var m = StoryMod.Discover(sm, probs, said.Add).Single();
            Ok(m.LangImages.Count == 1 && m.LangImages["Testish"].Count == 3, "the pictures beside lang/Testish.json are found: " + string.Join(",", m.LangImages.Keys));
            Ok(said.Any(s => s.Contains("lang/Orphanish/")) && said.Any(s => s.Contains("readme.txt")), "a folder without its language file, and another file, are named: " + string.Join(" | ", said));
            Kit.Clear();
            var rec = new MergeRecord { ModId = "tr", File = "kit/images" };
            Kit.AddImages(m, rec);
            Ok(rec.Problems.Count == 2 && rec.Problems.Any(p => p.Contains("T_Odd.dds") && p.Contains("multiples of 4")) && rec.Problems.Any(p => p.Contains("T_Short.dds") && p.Contains("too short")), "bad .dds files are reported and left out: " + string.Join(" | ", rec.Problems));
            int lang = Localisation.LanguageOf("Testish");
            Ok(ImageKit.ReplacementOf("T_Map_X", lang, Kit.Images.ContainsKey) == "lang:Testish/T_Map_X", "in its language the language's picture is shown");
            Ok(ImageKit.ReplacementOf("T_Map_X", -1, Kit.Images.ContainsKey) == "game:T_Map_X" && ImageKit.ReplacementOf("T_Map_Y", lang, Kit.Images.ContainsKey) == "game:T_Map_Y", "without it, or where it has none, the mod's replacement");
            Ok(ImageKit.ReplacementOf("T_Other", lang, Kit.Images.ContainsKey) == null, "else the game's own");
            var up = Dds.FromBottom(dxt1, 8, 8, false);
            Ok(up[0] == 3 && up[8] == 4 && up[16] == 1 && up[24] == 2 && up[4] == 4 && up[5] == 3 && up[6] == 2 && up[7] == 1, "the picture is turned bottom row first, block rows and the rows in a block");
            var dxt5 = DdsFile("DXT5", 4, 4, 16);
            ulong rows = 0x111UL | 0x222UL << 12 | 0x333UL << 24 | 0x444UL << 36;
            dxt5[128] = 9; dxt5[129] = 8; for (int i = 0; i < 6; i++) dxt5[130 + i] = (byte)(rows >> (8 * i));
            var a = Dds.FromBottom(dxt5, 4, 4, true); ulong back = 0; for (int i = 0; i < 6; i++) back |= (ulong)a[2 + i] << (8 * i);
            Ok(a[0] == 9 && a[1] == 8 && back == (0x444UL | 0x333UL << 12 | 0x222UL << 24 | 0x111UL << 36), "and its transparency");
            var small = DdsFile("DXT1", 8, 8, 32 + 8 + 8 + 8); small[128] = 5; small[128 + 32] = 6; small[128 + 40] = 7; small[128 + 48] = 8;
            Ok(Dds.Pixels(small, 8, 8, false).levels == 1, "a file that doesn't say it holds smaller copies gives its one picture");
            small[28] = 4; var (px, n) = Dds.Pixels(small, 8, 8, false);
            Ok(n == 4 && px.Length == 56 && px[16] == 5 && px[32] == 6 && px[40] == 7 && px[48] == 8, "one with the whole row down to 1x1 gives them all, the biggest first");
            small[28] = 3; Ok(Dds.Pixels(small, 8, 8, false).levels == 1, "and with a few of them only the full picture");
            Kit.Clear();
        }

        Case("main menu look: kit/MainMenuLook.json reads; the last mod in load order wins and says so; the layout");
        {
            var probs = new List<string>();
            using var doc = JsonDocument.Parse("""
{"format": 1, "items": [
  {"name": "A_Look", "logo": "mod:a/logo", "title": "THE BRIDGE", "subtitle": "A story mod"},
  {"name": "A_Plain", "title": "T", "rules": false},
  {"name": "A_Empty"},
  {"name": "A_GameLogo", "logo": "Codex Entries/c_x"},
  {"name": "A_Two", "title": "one\ntwo"},
  {"name": "A_Long", "title": "XXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXX"}
]}
""");
            var ls = MainMenuLookKit.Parse(doc.RootElement, "a", probs);
            Ok(ls.Count == 2 && ls[0].Logo == "mod:a/logo" && ls[0].Rules && ls[0].HasBlock && !ls[1].Rules && ls[1].Subtitle == null,
                "two looks read, rules on unless said: " + string.Join(" | ", probs));
            Ok(probs.Count == 4 && probs.Any(p => p.Contains("A_Empty") && p.Contains("changes nothing")) && probs.Any(p => p.Contains("A_GameLogo") && p.Contains("mod picture"))
                && probs.Any(p => p.Contains("A_Two") && p.Contains("more than one line")) && probs.Any(p => p.Contains("A_Long") && p.Contains("at most 40")), "the rest are reported");

            var sm = NewStoryMods("kit-looks");
            var png = new byte[] { 0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 0, 0, 0, 13, (byte)'I', (byte)'H', (byte)'D', (byte)'R', 0, 0, 2, 0x8A, 0, 0, 0, 0x7E, 8, 6, 0, 0, 0 };
            var a = KitMod(sm, "01_a", M("a"), new[] { ("MainMenuLook.json", """{"format": 1, "items": [{"name": "A_Look", "logo": "mod:a/logo", "title": "THE BRIDGE"}]}""") });
            Directory.CreateDirectory(Path.Combine(a, "images"));
            File.WriteAllBytes(Path.Combine(a, "images", "logo.png"), png);
            KitMod(sm, "02_b", M("b"), new[] { ("MainMenuLook.json", """{"format": 1, "items": [{"name": "B_Look", "title": "THE OTHER", "logo": "mod:b/none"}]}""") });
            var (_, recs, _) = Load(sm);
            var ra = recs.First(x => x.ModId == "a" && x.File == "kit/MainMenuLook");
            var rb = recs.First(x => x.ModId == "b" && x.File == "kit/MainMenuLook");
            Ok(ra.Added.SequenceEqual(new[] { "A_Look" }) && ra.Problems.Count == 0, "the first mod's look loads cleanly: " + string.Join(" | ", ra.Problems));
            Ok(rb.Added.SequenceEqual(new[] { "B_Look" }) && rb.Notes.Count == 1 && rb.Notes[0].Contains("replaces 'A_Look' of a") && rb.Notes[0].Contains("last in load order")
                && rb.Problems.Count == 1 && rb.Problems[0].Contains("mod:b/none") && rb.Problems[0].Contains("game's logo stays"),
                "the second replaces it, and the load report says so as a note, not a problem: " + rb);
            Ok(MainMenuLookKit.Shown(Kit.MenuLooks)?.Name == "B_Look" && Kit.MenuLooks.Count == 2, "the menu shows the last mod's look");

            // 3.1's badge on the game's band (160 high, the logo 78 high and centred): the title at 44, the subtitle at
            // 19, the logo up about 20; with no block it stays; a band too small for both makes the logo smaller.
            var bl = MainMenuLookKit.BlockFor(160, true, true);
            Ok(bl.Height == 61 && bl.TitleY == 43 && bl.SubtitleY == 19 && bl.TitleSize == 20 && bl.SubtitleSize == 14, "the block on the game's band: " + bl);
            Ok(MainMenuLookKit.LogoPlace(160, 41, 119, 61) == (1f, 24f) && MainMenuLookKit.LogoPlace(160, 41, 119, 0) == (1f, 0f), "the logo moves up as far as the block needs, and not at all without one");
            var (sc, up) = MainMenuLookKit.LogoPlace(160, 10, 150, 61);
            Ok(sc < 1 && Math.Abs(10 + up + (140 * (1 - sc)) / 2 - 65) < 0.01, $"a logo too tall for the space left is made smaller, its bottom over the block ({sc}, {up})");
            Ok(MainMenuLookKit.Overlap((0, 0, 10, 10), (5, 5, 20, 20)) && !MainMenuLookKit.Overlap((0, 0, 10, 10), (10, 0, 20, 10)), "overlap of two screen boxes");
        }

        Case("older saves: kit/SaveImport.json reads; which saves are carried over; the older values as Lua");
        {
            var probs = new List<string>();
            using var doc = JsonDocument.Parse("""
{"format": 1, "items": [
  {"name": "Mine_Old", "pack": "StoryPack_X", "set": "Mine", "from": "moddingkit", "done": "Mine.Imported_Old", "prelude": "local function Old(n) return __old[n] end", "script": "Variable[\"Mine.A\"] = Old(\"Mine.OldA\")", "names": {"WarFragment_Old_2": "Mine_Op_Phase2", "City_X": "Mine_City_X"}},
  {"name": "Mine_Bad", "pack": "StoryPack_X", "set": "Mine", "from": "cloud", "done": "Other.Flag", "script": ""}
]}
""");
            var xs = SaveImportKit.Parse(doc.RootElement, "m", probs);
            Ok(xs.Count == 1 && xs[0].Names.Count == 2 && probs.Count == 1 && probs[0].Contains("Mine_Bad") && probs[0].Contains("\"from\"") && probs[0].Contains("\"done\"") && probs[0].Contains("\"script\""),
                "one read; one from an unknown place, with a yes/no of another set and no script, is reported: " + string.Join(" | ", probs));
            var s = xs[0];
            string none = "Variable={[\"BaseGame.A\"]=true, [\"Other.B\"]=1}";
            string mine = "Variable={[\"BaseGame.A\"]=true, [\"Mine.A\"]=false}";
            string done = "Variable={[\"Mine.A\"]=false, [\"Mine.Imported_Old\"]=true}";
            Ok(SaveImportKit.Skip(s, "StoryPack_X", none, false, true) == null, "a save with none of the mod's values and a SuzerainModdingKit file is carried over");
            Ok(SaveImportKit.Skip(s, "StoryPack_X", none, false, false) != null, "not without the file");
            Ok(SaveImportKit.Skip(s, "StoryPack_X", mine, false, true) != null, "not a save that keeps the mod's values itself (made with this version)");
            Ok(SaveImportKit.Skip(s, "StoryPack_X", done, false, true) != null && SaveImportKit.Skip(s, "StoryPack_Y", none, false, true) != null && SaveImportKit.Skip(s, "StoryPack_X", none, true, true) != null,
                "not one already carried over, one of another story, or a new game");
            var fromSave = new SaveImportSpec { Name = "S", Pack = "StoryPack_X", Set = "Mine", From = "save", Done = "Mine.Imported_S", Script = "x" };
            Ok(SaveImportKit.Skip(fromSave, "StoryPack_X", mine, false, false) == null && SaveImportKit.Skip(fromSave, "StoryPack_X", none, false, false) != null && SaveImportKit.Skip(fromSave, "StoryPack_X", done.Replace("Imported_Old", "Imported_S"), false, false) != null,
                "\"save\": a save with the mod's values but not the yes/no, never one without the mod or one already carried over");
            Ok(SaveImportKit.ModdingKitFile("/s", "TurnSave_01-12-2026_18-16-48.json", false) == Path.Combine("/s", "moddingkit", "TurnSave_01-12-2026_18-16-48.json")
               && SaveImportKit.ModdingKitFile("/s", "Active_1.json", true) == Path.Combine("/s", "moddingkit", "active.json") && SaveImportKit.ModdingKitFile("/s", "ManualSave_2", false).EndsWith("ManualSave_2.json"),
                "SuzerainModdingKit's file of a save: moddingkit/<file>, active.json for the active save");
            var old = SaveImportKit.ReadModdingKit("""{"Variables": {"Mine.OldA": true, "Mine.N": 3, "Mine.F": 2.5, "Mine.T": "a \"b\"\nc\\d", "Mine.L": [1], "Other.Z": 1}}""", "Mine");
            Ok(old.Count == 5 && !old.ContainsKey("Other.Z"), "only the set's values are read");
            Ok(SaveImportKit.LuaValue(old["Mine.OldA"]) == "true" && SaveImportKit.LuaValue(old["Mine.N"]) == "3" && SaveImportKit.LuaValue(old["Mine.F"]) == "2.5"
               && SaveImportKit.LuaValue(old["Mine.T"]) == "\"a \\\"b\\\"\\nc\\\\d\"" && SaveImportKit.LuaValue(old["Mine.L"]) == null, "yes/no, numbers and texts as Lua; a list is left out");
            var shownSet = SaveImportKit.Shown(new[] { ("Mine_News_A", "TurnNo", "4"), ("Mine.Report_B", "IsDone", "True"), ("Mine.Report_C", "IsDone", "False"), ("Mine_News_D", "IsRead", "True"), ("Other_News_E", "TurnNo", "4"), ("Mine_Decree_F", "IsEnacted", "True") }, "Mine");
            Ok(shownSet.SetEquals(new[] { "Mine_News_A", "Mine.Report_B", "Mine_Decree_F" }), "records shown: news given a turn, reports done, decrees enacted, of the set only: " + string.Join(", ", shownSet));
            var chunk = SaveImportKit.Chunk(s, old.Select(p => new KeyValuePair<string, string>(p.Key, SaveImportKit.LuaValue(p.Value))), shownSet);
            Ok(chunk.Contains("local __shown = {\n") && chunk.Contains("[\"Mine.Report_B\"] = true,") && chunk.IndexOf("__shown") < chunk.IndexOf("local function Old"), "the records shown, as a set before the prelude");
            Ok(chunk.StartsWith("do\nlocal __old = {\n") && chunk.Contains("[\"Mine.OldA\"] = true,") && !chunk.Contains("Mine.L") && chunk.TrimEnd().EndsWith("end")
               && chunk.IndexOf("local function Old") < chunk.IndexOf("Variable[\"Mine.A\"] = Old"), "the chunk: the older values, then the prelude, then the script, all in one block");
            var parsed = SaveImportKit.FromSaveText("Variable={[\"BaseGame.A\"]=true, [\"Mine.A\"]=false, [\"Mine.T\"]=\"x, \\\"y\\\" }\", [\"Mine.N\"]=-3}", "Mine");
            Ok(parsed.Count == 3 && parsed[0].Value == "false" && parsed[1].Value == "\"x, \\\"y\\\" }\"" && parsed[2].Value == "-3", "\"save\": the set's values read back from the save's text as Lua: " + string.Join(" | ", parsed.Select(p => p.Key + "=" + p.Value)));
            Ok(SaveImportKit.Renamed("City_X", s.Names) == "Mine_City_X" && SaveImportKit.Renamed("LandUnit_Infantry", s.Names) == "LandUnit_Infantry" && SaveImportKit.Renamed(null, s.Names) == null, "war board names: the older ones renamed, the others kept");
            Ok(SaveImportKit.LuaString("\u0001é") == "\"\\001é\"", "control characters as \\ddd");
        }

        Case("war maps: kit/WarMap.json loads; operations fight on it; masks follow the outline");
        {
            var sm = NewStoryMods("kit-warmap");
            KitMod(sm, "01_m1", M("m1"), new[] {
                ("WarMap.json", """
{"format": 1, "items": [
  {"name": "M1_Valley", "image": "mod:m1/valley", "camera": [0.1, 0.1, 0.9, 0.9], "tiles": [
    {"name": "V1", "shape": [[0.1, 0.1], [0.5, 0.1], [0.5, 0.5], [0.1, 0.5]], "neighbours": ["V2", "Nope"], "fort": 2, "defence": "City"},
    {"name": "V2", "shape": [[0.5, 0.1], [0.9, 0.1], [0.9, 0.5], [0.5, 0.5]], "ground": "Mountain", "centre": [0.7, 0.3]},
    {"name": "S1", "type": "Sea", "shore": true, "shape": [[0.1, 0.5], [0.9, 0.5], [0.9, 0.9], [0.1, 0.9]], "neighbours": ["V1", "V2"]},
    {"name": "Bad", "type": "Lava", "shape": [[0.1, 0.1], [2, 0.1], [0.5, 0.5]]}]},
  {"name": "M1_Empty", "image": "mod:m1/valley", "tiles": []},
  {"name": "M1_BadCamera", "image": "mod:m1/valley", "camera": [0.9, 0, 0.1, 1], "tiles": [{"name": "A", "shape": [[0, 0], [1, 0], [1, 1]]}]}]}
"""),
                ("WarOperation.json", """
{"items": [{"operation": "Mod_Op", "map": "M1_Valley", "tiles": ["V1", "V2", "S1", "7"],
   "tileSetups": [{"tiles": [{"tile": "V1", "owner": "Player", "flags": ["deployment"]}, {"tile": "V2", "owner": "Enemy"}]}],
   "enemyUnits": [{"units": [{"tile": "V2", "unit": "LandUnit_Infantry"}, {"tile": "S1", "unit": "LandUnit_Infantry"}]}]},
  {"operation": "Mod_Op2", "map": "M1_Nowhere"}]}
""") },
                ("OperationData.json", """{"items": [{"Id": "0x91", "NameInDatabase": "Mod_Op", "OperationProperties": {"Phases": ["F"]}}, {"Id": "0x92", "NameInDatabase": "Mod_Op2", "OperationProperties": {"Phases": ["F"]}}]}"""));
            var (_, recs, _) = Load(sm, WarGame());
            var r = recs.First(x => x.File == "kit/WarMap");
            Ok(r.Added.SequenceEqual(new[] { "M1_Valley" }), "the good map loads: " + r);
            var bad = string.Join(" | ", r.Problems);
            Ok(r.Problems.Any(x => x.Contains("Bad") && x.Contains("Lava")) && r.Problems.Any(x => x.Contains("Nope")) && r.Problems.Any(x => x.Contains("M1_Empty") && x.Contains("no \"tiles\""))
                && r.Problems.Any(x => x.Contains("M1_BadCamera") && x.Contains("camera")), "and each problem is said: " + bad);
            var m = Kit.WarMaps["M1_Valley"];
            Ok(m.Tiles.Select(t => t.Name).SequenceEqual(new[] { "V1", "V2", "S1" }) && m.Tiles[0].Neighbours.OrderBy(x => x, StringComparer.Ordinal).SequenceEqual(new[] { "S1", "V2" })
                && m.Tiles[1].Neighbours.Contains("V1") && m.Tiles[1].Neighbours.Contains("S1"), "neighbours go both ways, unknown ones dropped");
            var o = recs.First(x => x.File == "kit/WarOperation");
            Ok(o.Added.SequenceEqual(new[] { "Mod_Op" }) && o.Problems.Any(x => x.Contains("Mod_Op2") && x.Contains("M1_Nowhere")), "an operation on a missing map is skipped: " + o);
            var probs = new List<string>();
            var res = WarKit.Resolve(Kit.Operations["Mod_Op"], WarMapKit.AsTemplate(m), _ => true, new HashSet<string>(Units), probs);
            Ok(res.Map == "M1_Valley" && res.Tiles.SequenceEqual(new[] { "V1", "V2", "S1" }) && probs.Any(x => x.Contains("tile 7")), "the map is the template: its tiles only: " + string.Join(" | ", probs));
            var su = res.TileSetups[0].Tiles.ToDictionary(t => t.Tile);
            Ok(su["V1"].Owner == "Player" && su["V1"].Fort == 2 && su["V1"].Defence == "City" && su["V1"].Flags.Contains("deployment") && su["V2"].Ground == "Mountain"
                && su["S1"].Type == "Sea" && su["S1"].Owner == "EmptySea" && su["S1"].Flags.Contains("shore"), "tile setups start from the map's");
            Ok(res.EnemyUnits[0].Units.Select(u => u.Tile).SequenceEqual(new[] { "V2" }) && probs.Any(x => x.Contains("S1")), "a land unit stays off the map's sea");

            var q = WarMapKit.Quad(m.Tiles[1], 2.0);
            Ok(Math.Abs(q.cx - 1.4) < 1e-9 && Math.Abs(q.cy - 0.3) < 1e-9 && Math.Abs(q.side - 2 * 0.4 * WarMapKit.QuadMargin) < 1e-9, $"a given centre places the quad ({q.cx}, {q.cy}, {q.side})");
            var q1 = WarMapKit.Quad(m.Tiles[0], 1.0);
            Ok(Math.Abs(q1.cx - 0.3) < 0.02 && Math.Abs(q1.cy - 0.3) < 0.02, $"else the deepest inside point ({q1.cx:0.###}, {q1.cy:0.###})");
            var px = WarMapKit.Mask(m.Tiles[0], 1.0, q1, 64);
            int At(int x, int y, int ch) => px[(y * 64 + x) * 4 + ch];
            Ok(At(32, 32, 3) == 255 && At(1, 1, 3) == 0 && At(32, 32, 2) == 0 && At(1, 1, 2) == 255, "alpha is the tile; blue is 0 around it, 255 far away");
            Ok(At(32, 32, 1) < 40 && At(32, 12, 1) > 150, $"green is low deep inside, high at the edge ({At(32, 32, 1)}, {At(32, 12, 1)})");
            int inside = 0; for (int k = 0; k < 64 * 64; k++) if (px[k * 4 + 3] > 127) inside++;
            double want = 64.0 * 64 / (WarMapKit.QuadMargin * WarMapKit.QuadMargin);
            Ok(Math.Abs(inside - want) / want < 0.08, $"the mask's area matches the outline ({inside} px, about {want:0})");
            // On the table: a 4 by 3 grid of tiles on a 3:2 picture is drawn small (tiles about the game's size); a map of
            // many small tiles is never taller than the Pales sheet.
            var grid = new WarMapSpec { Name = "G", Tiles = new() };
            for (int gy = 0; gy < 3; gy++) for (int gx = 0; gx < 4; gx++)
                grid.Tiles.Add(new WarMapTile { Name = $"G{gy}{gx}", Type = "Land", Shape = new() { (gx / 4.0, gy / 3.0), ((gx + 1) / 4.0, gy / 3.0), ((gx + 1) / 4.0, (gy + 1) / 3.0), (gx / 4.0, (gy + 1) / 3.0) } });
            var th = WarMapKit.TableHeight(grid, 1.5, 1.33, 2.0);
            Ok(Math.Abs(WarMapKit.TileSize(grid, 1.5) - Math.Sqrt(0.125)) < 1e-9 && Math.Abs(th - WarMapKit.PalesTileSize * WarMapKit.TileScale / Math.Sqrt(0.125)) < 1e-9, $"a 12-tile map is laid at {th:0.###} table units");
            var fine = new WarMapSpec { Name = "F", Tiles = new() { new WarMapTile { Name = "F1", Type = "Land", Shape = new() { (0, 0), (0.01, 0), (0.01, 0.01), (0, 0.01) } } } };
            Ok(Math.Abs(WarMapKit.TableHeight(fine, 1.5, 1.33, 2.0) - 1.33) < 1e-9 && Math.Abs(WarMapKit.TableHeight(fine, 3.0, 1.33, 2.0) - 2.0 / 3) < 1e-9, "a map of tiny tiles fills the sheet, no wider than it");
            var d = WarMapKit.Edt(new[] { true, false, false, false, false }, 5, 1, outside: true);
            Ok(d.Select(x => (int)Math.Round(x)).SequenceEqual(new[] { 0, 1, 2, 3, 4 }), "the distance transform is exact on a line");
        }

        Case("war index: tile outlines trace like tools/war-index.py");
        {
            static int A(int gx, int gy)
            {
                if (Math.Pow((gx - 60) / 40.0, 2) + Math.Pow((gy - 64) / 25.0, 2) <= 1) return 255;
                if (gx >= 30 && gx <= 50 && gy >= 20 && gy <= 64) return 200;
                if ((gx - 110) * (gx - 110) + (gy - 110) * (gy - 110) <= 9) return 255;
                return 0;
            }
            var pts = WarIndex.Shape(A);
            // tools/war-index.py, mask_shape() on the same mask:
            const string py = "30,20;50,20;50,39;51,40;59,40;60,39;61,40;71,40;84,44;92,49;97,55;100,64;99,65;99,69;95,76;84,84;71,88;61,88;60,89;59,88;45,87;36,84;28,79;23,73;20,64;23,55;30,48";
            Ok(string.Join(";", pts.Select(p => $"{p.x},{p.y}")) == py, "same points as the Python tool: " + string.Join(";", pts.Select(p => $"{p.x},{p.y}")));
            var sq = WarIndex.Shape((x, y) => x >= 10 && x <= 20 && y >= 5 && y <= 9 ? 255 : 0);
            Ok(sq.Count == 4 && sq[0] == (10, 5) && sq.Contains((20, 9)), "a rectangle is its four corners: " + string.Join(";", sq));
            Ok(WarIndex.Shape((_, _) => 0).Count == 0, "an empty mask has no outline");
            var m = WarIndex.ShapeToMap(new() { (0, 0), (127, 127) }, 512, 512, 1, 2, 0.5, 0.25);
            Ok(Math.Abs(m[0]![0]!.GetValue<double>() - 0.7524) < 1e-9 && Math.Abs(m[0]![1]!.GetValue<double>() - 2.1238) < 1e-9 && m[1]![0]!.GetValue<double>() > 1.24,
                "grid to map space (y up): " + m.ToJsonString());
            Ok(WarIndex.CompareTiles("9", "10") < 0 && WarIndex.CompareTiles("100", "S1") < 0 && WarIndex.CompareTiles("S2", "S10") < 0, "tile order");
        }

        Case("war index: a game operation in the kit's shape reads back as the same board");
        {
            var t = Template();
            var json = WarIndex.OpToJson(t).ToJsonString();
            var back = One("{\"items\": [" + json + "]}");
            Ok(back != null && JsonSerializer.Serialize(WarKit.Resolve(back, t, _ => true, Units, new())) == JsonSerializer.Serialize(WarKit.Resolve(t, t, _ => true, Units, new())),
                "round trip: " + json[..Math.Min(200, json.Length)]);
        }
    }

    static void CameraBoundsCases()
    {
        Case("war map: camera bounds inside the turned picture, with the game's margins");
        {
            // The Pales war table as the game has it: root at (1.496, 0.299), turned 8.86 degrees, scale 0.695; the
            // sheet [-0.499, -0.652 .. 1.499, 0.68] in the root; the game's bounds centre (1.87, 0.21), size (1.10, 0.60).
            double th = 8.86 * Math.PI / 180, sc = 0.695;
            (double x, double z) W(double x, double y) => (1.496 + sc * (x * Math.Cos(th) + y * Math.Sin(th)), 0.299 + sc * (-x * Math.Sin(th) + y * Math.Cos(th)));
            List<(double x, double z)> Box(double x0, double y0, double x1, double y1) => new() { W(x0, y0), W(x1, y0), W(x0, y1), W(x1, y1) };
            var sheet = Box(-0.499, -0.652, 1.499, 0.68);
            var game = (1.32, 2.42, -0.09, 0.51);
            var same = WarMapKit.CameraBounds(sheet, sheet, game);
            Ok(Math.Abs(same.x0 - 1.32) < 1e-9 && Math.Abs(same.x1 - 2.42) < 1e-9 && Math.Abs(same.z0 + 0.09) < 1e-9 && Math.Abs(same.z1 - 0.51) < 1e-9,
                $"the Pales sheet gives the game's bounds: {same}");
            // The Zille War's picture: 2 x 0.95 table units over the sheet's middle (2.0.0's bounds were the outer box
            // of its corners, x 1.104..2.578, z -0.177..0.687, and the view slid off the turned picture).
            var pic = Box(-0.501, -0.461, 1.499, 0.489);
            var b = WarMapKit.CameraBounds(pic, sheet, game);
            bool Inside((double x, double z) p) { var c = pic; var ring = new[] { c[0], c[1], c[3], c[2] }; int sgn = 0;
                for (int i = 0; i < 4; i++) { var a = ring[i]; var e = ring[(i + 1) % 4]; var cr = (e.x - a.x) * (p.z - a.z) - (e.z - a.z) * (p.x - a.x); int s2 = Math.Sign(cr); if (s2 == 0) continue; if (sgn == 0) sgn = s2; else if (s2 != sgn) return false; }
                return true; }
            Ok(Inside((b.x0, b.z0)) && Inside((b.x1, b.z0)) && Inside((b.x0, b.z1)) && Inside((b.x1, b.z1)), $"the bounds lie inside the picture: {b}");
            Ok(b.x0 > 1.104 + 0.1 && b.x1 < 2.578 - 0.1 && b.z1 < 0.687 - 0.1, "tighter than 2.0.0's outer box");
            var tiny = WarMapKit.CameraBounds(Box(0.4, 0, 0.5, 0.05), sheet, game);
            Ok(tiny.x0 == tiny.x1 && tiny.z0 == tiny.z1, $"a camera box smaller than the margins keeps its middle: {tiny}");
        }
    }

    static void UnitTypeAttemptCases()
    {
        var city = new UnitTypeSpec { Name = "Mod_City", Mod = "m", Base = "City_Ziqes", Class = "City" };
        var tank = new UnitTypeSpec { Name = "Mod_Tank", Mod = "m", Base = "Tank_X" };
        Case("unit types: a story without a war says so once a game, never leaves a unit type out");
        {
            var a = new UnitTypeAttempts();
            var (m1, w1) = a.BaseNotFound(city, warFolder: false);
            var (m2, _) = a.BaseNotFound(city, warFolder: false);
            Ok(m1 != null && !w1 && m1.Contains("not loaded in this story"), "information, not a warning: " + m1);
            Ok(m2 == null, "said once: " + m2);
            Ok(a.ShouldTry("Mod_City"), "still tried when asked again");
            a.NewGame();
            Ok(a.BaseNotFound(city, warFolder: false).message != null, "said again in the next game");
        }
        Case("unit types: left out in one game, tried again when the next starts or loads");
        {
            var a = new UnitTypeAttempts();
            var (m, w) = a.BaseNotFound(city, warFolder: true);
            Ok(w && m.Contains("left out"), "a base missing from a war's folder is a warning: " + m);
            var why = a.Unfit(tank, "it is a NavalUnit but its base Tank_X is a LandUnit");
            Ok(why.Contains("left out"), "an unfit base is left out: " + why);
            Ok(!a.ShouldTry("Mod_City") && !a.ShouldTry("Mod_Tank"), "not tried again in the same game");
            a.NewGame();
            Ok(a.ShouldTry("Mod_City") && a.ShouldTry("Mod_Tank"), "a new game tries both again");
        }
        Case("unit types: a story without a war first, then one with it: made, never left out");
        {
            var a = new UnitTypeAttempts();
            a.BaseNotFound(city, warFolder: false);    // The Neutral Lens: the production panel asks, no war folder
            a.NewGame();                               // the player loads a Rizia save
            Ok(a.ShouldTry("Mod_City"), "tried in the Rizia game");
            a.Made("Mod_City");
            Ok(a.BaseNotFound(city, warFolder: false).message != null, "made, then waiting again only if not found again");
        }
    }

    static void PanelTitleCases()
    {
        Case("panel titles: the Prologue Choices title a mod rewrote is noted with the game's and the panel's pages");
        {
            var db = Game();
            db.T["PagedDecisionPanelData"] = """
                {"items": [
                  {"Id": "0x61", "NameInDatabase": "Panel_X_PrologueSkip", "PagedDecisionPanelProperties": {"Pages": ["Page_A", "Page_B"], "Title": "Prologue Choices", "Description": ""}},
                  {"Id": "0x62", "NameInDatabase": "Panel_Y", "PagedDecisionPanelProperties": {"Pages": ["Page_C"], "Title": "Other", "Description": ""}}
                ]}
                """;
            var sm = NewStoryMods("panel-titles");
            Mod(sm, "a", M("a"), ("PagedDecisionPanelData.json", """
                {"items": [{"NameInDatabase": "Panel_X_PrologueSkip", "$patch": true, "PagedDecisionPanelProperties": {"Title": "Before the Show"}},
                           {"NameInDatabase": "Panel_Y", "$patch": true, "PagedDecisionPanelProperties": {"Description": "only the text"}}]}
                """));
            Load(sm, db);
            Ok(PanelTitles.Paged.Count == 1 && PanelTitles.Paged.TryGetValue("Panel_X_PrologueSkip", out var c)
               && c.Game == "Prologue Choices" && c.Mod == "Before the Show" && c.Pages.SequenceEqual(new[] { "Page_A", "Page_B" }),
               "only the record whose title changed: " + string.Join("; ", PanelTitles.Paged.Values));
            Ok(PanelTitles.ForPages(new[] { "Page_B" })?.Name == "Panel_X_PrologueSkip" && PanelTitles.ForPages(new[] { "Page_C" }) == null && PanelTitles.ForPages(Array.Empty<string>()) == null,
               "found by a page the panel shows");
        }
        Case("panel titles: a load without such a change leaves none from an earlier load");
        {
            var sm = NewStoryMods("panel-titles-none");
            Mod(sm, "b", M("b"), ("ConversationData.json", """{"items": [{"NameInDatabase": "Conv_A", "$patch": true, "ConversationProperties": {"Title": "A2"}}]}"""));
            Load(sm);
            Ok(PanelTitles.Paged.Count == 0, "cleared: " + PanelTitles.Paged.Count);
        }
    }

    /// <summary>A top-bar line a mod adds with no rule always counts ("true"); the game's lines and patches of them are
    /// left alone; one note says how many.</summary>
    static void RulelessLineCases()
    {
        Case("top-bar lines without a rule");
        var game = """
{"items": [
  {"Id": "0x60", "NameInDatabase": "Game_Line", "HUDPeriodicStatModifierProperties": {"Variable": "G.A", "Condition": "", "Description": "{0} game"}},
  {"Id": "0x61", "NameInDatabase": "Game_Line2", "HUDPeriodicStatModifierProperties": {"Variable": "G.B", "Condition": "G.On == true", "Description": "{0} game 2"}}
]}
""";
        var mod = JsonDocument.Parse("""
{"items": [
  {"Id": "0x70", "NameInDatabase": "M_Empty", "HUDPeriodicStatModifierProperties": {"Variable": "M.A", "Condition": "", "Description": "{0} dues"}},
  {"Id": "0x71", "NameInDatabase": "M_Blank", "HUDPeriodicStatModifierProperties": {"Variable": "M.B", "Condition": "  \n ", "Description": "{0} tolls"}},
  {"Id": "0x72", "NameInDatabase": "M_None", "HUDPeriodicStatModifierProperties": {"Variable": "M.C", "Description": "{0} rents"}},
  {"Id": "0x73", "NameInDatabase": "M_Rule", "HUDPeriodicStatModifierProperties": {"Variable": "M.D", "Condition": "M.On == true", "Description": "{0} fees"}},
  {"NameInDatabase": "Game_Line2", "$patch": true, "HUDPeriodicStatModifierProperties": {"Condition": ""}},
  {"NameInDatabase": "M_Clone", "Id": "0x74", "$clone": "Game_Line"}
]}
""").RootElement;
        var rec = new MergeRecord { ModId = "m", File = "HUDPeriodicStatModifierData" };
        var items = JsonNode.Parse(JsonMerge.Merge(game, mod, rec))!["items"]!.AsArray().OfType<JsonObject>().ToList();
        string Cond(string n) => items.First(i => i["NameInDatabase"]!.GetValue<string>() == n)["HUDPeriodicStatModifierProperties"]!["Condition"]?.GetValue<string>();
        Ok(Cond("M_Empty") == "true" && Cond("M_Blank") == "true" && Cond("M_None") == "true", "a new line with an empty, blank or missing rule always counts: " + Cond("M_Empty") + "/" + Cond("M_Blank") + "/" + Cond("M_None"));
        Ok(Cond("M_Rule") == "M.On == true", "a new line with a rule keeps it");
        Ok(Cond("Game_Line") == "", "the game's own line with an empty Condition is left alone");
        Ok(Cond("Game_Line2") == "", "a patch of a game line is applied as written, not made \"true\"");
        Ok(Cond("M_Clone") == "true", "a new line cloned from a rule-less game line counts too: " + Cond("M_Clone"));
        Ok(rec.Notes.Count(n => n.Contains("top-bar line")) == 1 && rec.Notes.Any(n => n.StartsWith("4 top-bar lines had no rule and now always count")), "one note says how many: " + string.Join(" | ", rec.Notes));
        Ok(rec.Problems.Count == 0, "no problems: " + string.Join(" | ", rec.Problems));
        // Another file is never touched.
        var rec2 = new MergeRecord { ModId = "m", File = "ConversationData" };
        var other = JsonDocument.Parse("""{"items": [{"Id": "0x80", "NameInDatabase": "C", "HUDPeriodicStatModifierProperties": {"Condition": ""}}]}""").RootElement;
        var o2 = JsonNode.Parse(JsonMerge.Merge("""{"items": []}""", other, rec2))!["items"]![0]!["HUDPeriodicStatModifierProperties"]!["Condition"]!.GetValue<string>();
        Ok(o2 == "" && rec2.Notes.Count == 0, "only top-bar line files");
        // No rule-less line: no note.
        var rec3 = new MergeRecord { ModId = "m", File = "HUDPeriodicStatModifierData" };
        JsonMerge.Merge(game, JsonDocument.Parse("""{"items": [{"Id": "0x75", "NameInDatabase": "M_Ok", "HUDPeriodicStatModifierProperties": {"Condition": "true"}}]}""").RootElement, rec3);
        Ok(rec3.Notes.Count == 0, "no note when every line has a rule");
    }


    static void HudSlotCases()
    {
        Case("top bar: a stat's own item says whether its slot is kept in saves");
        {
            Ok(HudSlotsKit.VariableOf("Mod.Stat_Mood") == "Mod.Stat_Mood_OnTopBar" && HudSlotsKit.VariableOf(" Mod.Stat_Mood ") == "Mod.Stat_Mood_OnTopBar",
               "the item is the value's name and _OnTopBar");
            Ok(HudSlotsKit.VariableOf(null) == null && HudSlotsKit.VariableOf("") == null && HudSlotsKit.VariableOf("  ") == null, "no value, no item");
        }
        Case("top bar: a save's items put slots back and take them off; stats without one are left alone");
        {
            var slots = new[] { "Budget", "Mod_Kept", "Mod_Hidden" };
            var (add, remove) = HudSlotsKit.Plan(slots, new (string, bool?)[] {
                ("Budget", null), ("Energy", null),          // the game's: no item, never touched
                ("Mod_Shown", true), ("Mod_Kept", true),     // shown by a change: back on the bar; already there: kept
                ("Mod_Hidden", false), ("Mod_Off", false),   // hidden by a change: taken off; not there: nothing
                ("Mod_Shown", false),                        // a second record of the same name: the first counts
            });
            Ok(string.Join(",", add) == "Mod_Shown", "added: " + string.Join(",", add));
            Ok(string.Join(",", remove) == "Mod_Hidden", "removed: " + string.Join(",", remove));
            var (a2, r2) = HudSlotsKit.Plan(new[] { "Budget", "Mod_Shown" }, new (string, bool?)[] { ("Mod_Shown", true), ("Mod_Hidden", false), ("Budget", null) });
            Ok(a2.Count == 0 && r2.Count == 0, "a bar that already matches is left as it is");
            var (a3, r3) = HudSlotsKit.Plan(null, null);
            Ok(a3.Count == 0 && r3.Count == 0, "nothing to go by: nothing changes");
        }
    }

    static void Lang(string modDir, string language, string json)
    {
        Directory.CreateDirectory(Path.Combine(modDir, "lang"));
        File.WriteAllText(Path.Combine(modDir, "lang", language + ".json"), json);
    }

    static void LocalisationCases()
    {
        const int zh = 1, cs = 3;
        Case("translations: lang/<Language>.json is found; other files in lang/ are not; a mod with only translations is a mod");
        {
            var sm = NewStoryMods("lang-discover");
            var dir = Mod(sm, "a", M("a"));
            Lang(dir, "Chinese", """{"texts": []}""");
            Lang(dir, "czech", """{"texts": []}""");
            Lang(dir, "Klingon", """{"texts": []}""");
            Lang(dir, "English", """{"texts": []}""");
            Lang(dir, "x1", """{"texts": []}""");
            File.WriteAllText(Path.Combine(dir, "lang", "notes.txt"), "x");
            var problems = new List<ModProblem>(); var said = new List<string>();
            var mods = StoryMod.Discover(sm, problems, said.Add);
            Ok(mods.Count == 1 && mods[0].LangFiles.Keys.OrderBy(k => k).SequenceEqual(new[] { "Chinese", "Czech", "Klingon" }), "Chinese and Czech (any case), and Klingon, a kit language: " + string.Join(",", mods.FirstOrDefault()?.LangFiles.Keys.ToList() ?? new List<string>()));
            Ok(said.Count(x => x.Contains("lang/English.json") || x.Contains("lang/x1.json") || x.Contains("lang/notes.txt")) == 3, "the others are named as ignored: " + string.Join(" | ", said));
            Ok(Localisation.LanguageOf("Klingon.json") >= Localisation.FirstKitLanguage && Localisation.LanguageOf("klingon") == Localisation.LanguageOf("Klingon"), "Klingon keeps its number, any case");
            Ok(problems.Count == 0, "no \"changes nothing\" problem: " + string.Join(" | ", problems.Select(p => p.Message)));
        }

        Case("translations: a game text a mod changed shows the mod's text, not the game's stale translation; the rest keep theirs");
        {
            var db = Game();
            var sm = NewStoryMods("lang-stale");
            Mod(sm, "a", M("a"),
                ("ConversationData.json", """{"items": [{"NameInDatabase": "Conv_A", "$patch": true, "ConversationProperties": {"Title": "A by the mod"}}]}"""),
                ("FlowDialogueFragmentData.json", """{"items": [{"Id": "0xF1", "Text": "hello from the mod"}]}"""));
            Load(sm, db);
            Ok(Localisation.Active && Localisation.ChangedCount == 2, "two records noted: " + Localisation.ChangedCount);
            Ok(Localisation.Pick(zh, "0x01", "A by the mod", "甲") == "A by the mod", "the changed title: the mod's English");
            Ok(Localisation.Pick(zh, "0x01", "s", "副") == "副", "the same record's unchanged subtitle keeps its translation");
            Ok(Localisation.Pick(zh, "0x02", "B", "乙") == "乙", "a record the mod didn't touch keeps its translation");
            Ok(Localisation.Pick(cs, "0xF1", "hello from the mod", "ahoj") == "hello from the mod", "a rewritten line (Czech)");
            Ok(Localisation.Pick(zh, "0xF1", "hello from the mod", "hello from the mod") == "hello from the mod", "no translation: the text");
            Ok(Localisation.Pick(0, "0x01", "A by the mod", "A by the mod") == "A by the mod", "English: as the game shows it");
        }

        Case("translations: taking a text out (a list element removed) or new items are not changed texts");
        {
            var db = Game();
            var sm = NewStoryMods("lang-subset");
            Mod(sm, "a", M("a"),
                ("ConversationData.json", """{"items": [{"NameInDatabase": "Conv_B", "$patch": true, "$removeFrom": {"Tags": ["t2"]}}, {"Id": "0x09", "NameInDatabase": "Conv_New", "ConversationProperties": {"Title": "New"}}]}"""));
            var (_, recs, _) = Load(sm, db);
            Ok(recs.All(r => r.Error == null), "merged: " + string.Join(" | ", recs));
            Ok(Localisation.ChangedCount == 0 && !Localisation.Active, "nothing noted: " + Localisation.ChangedCount);
        }

        Case("translations: a mod's own translations, by id and by file and name, matched on the English they translate");
        {
            var db = Game();
            var sm = NewStoryMods("lang-mine");
            var dir = Mod(sm, "a", M("a"),
                ("ConversationData.json", """{"items": [{"Id": "0x09", "NameInDatabase": "Conv_New", "ConversationProperties": {"Title": "New talk"}}, {"NameInDatabase": "Conv_A", "$patch": true, "ConversationProperties": {"Title": "A by the mod"}}]}"""));
            Lang(dir, "Chinese", $$"""
                {"texts": [
                  {"id": "0x09", "field": "ConversationProperties.Title", "expect": "{{Fingerprint.Text("New talk")}}", "text": "新谈话"},
                  {"file": "ConversationData", "name": "Conv_A", "source": "A by the mod", "text": "模组的甲"},
                  {"id": "0xF1", "source": "hi", "text": "你好"},
                  {"id": "0x02", "source": "an English the record doesn't have", "text": "错"}
                ]}
                """);
            var (_, recs, _) = Load(sm, db);
            var lrec = recs.FirstOrDefault(r => r.File == "lang/Chinese");
            Ok(lrec != null && lrec.Problems.Count == 0 && lrec.Notes.Any(n => n.Contains("4 translated")), "read: " + lrec);
            Ok(Localisation.TranslationCount(zh) == 4 && Localisation.TranslationCount(cs) == 0, "counted per language");
            Ok(Localisation.Pick(zh, "0x09", "New talk", "New talk") == "新谈话", "a new record of the mod");
            Ok(Localisation.Pick(zh, "0x01", "A by the mod", "甲") == "模组的甲", "a game record the mod changed, named by file and name");
            Ok(Localisation.Pick(zh, "0xF1", "hi", "嗨") == "你好", "a game line the mod didn't change (a translation mod)");
            Ok(Localisation.Pick(zh, "0x02", "B", "乙") == "乙", "written for another English: not used");
            Ok(Localisation.Pick(cs, "0x09", "New talk", "New talk") == "New talk", "another language: the English");
            Ok(Localisation.Pick(zh, "0x09", "  New talk\r\n", "x") == "新谈话", "spaces and line ends around the text don't matter (the kit's fingerprint)");
        }

        Case("translations: when the English changes (the mod's update, another mod) the translation is no longer shown");
        {
            var db = Game();
            var sm = NewStoryMods("lang-later");
            var a = Mod(sm, "01_a", M("a"), ("ConversationData.json", """{"items": [{"NameInDatabase": "Conv_A", "$patch": true, "ConversationProperties": {"Title": "A by a"}}]}"""));
            Lang(a, "Chinese", """{"texts": [{"file": "ConversationData", "name": "Conv_A", "source": "A by a", "text": "甲A"}]}""");
            Mod(sm, "02_b", M("b"), ("ConversationData.json", """{"items": [{"NameInDatabase": "Conv_A", "$patch": true, "ConversationProperties": {"Title": "A by b"}}]}"""));
            Load(sm, db);
            Ok(Localisation.Pick(zh, "0x01", "A by b", "甲") == "A by b", "b's English, neither a's translation nor the game's");
        }

        Case("translations: a later mod's translation of the same text wins; a bad file or entry is reported and the mod still loads");
        {
            var db = Game();
            var sm = NewStoryMods("lang-order");
            var a = Mod(sm, "01_a", M("a"), ("ConversationData.json", """{"items": [{"Id": "0x09", "NameInDatabase": "Conv_New", "ConversationProperties": {"Title": "New"}}]}"""));
            Lang(a, "Chinese", """{"texts": [{"id": "0x09", "source": "New", "text": "新一"}]}""");
            var b = Mod(sm, "02_b", M("b"));
            Lang(b, "Chinese", """{"texts": [{"id": "0x09", "source": "New", "text": "新二"}, {"id": "0x09", "text": "no source"}, {"source": "x", "text": "no record"}, {"id": "0x09", "source": "y"}]}""");
            Lang(b, "Czech", "{not json");
            Lang(b, "Japanese", """{"texts": [{"file": "ConversationData", "name": "Conv_Gone", "source": "x", "text": "y"}]}""");
            var (_, recs, _) = Load(sm, db);
            Ok(Localisation.Pick(zh, "0x09", "New", "New") == "新二", "b's");
            var zr = recs.First(r => r.ModId == "b" && r.File == "lang/Chinese");
            Ok(zr.Problems.Count == 3 && zr.Problems.Any(p => p.Contains("which English")) && zr.Problems.Any(p => p.Contains("names no record")) && zr.Problems.Any(p => p.Contains("no \"text\"")),
               "three bad entries: " + string.Join(" | ", zr.Problems));
            Ok(recs.First(r => r.ModId == "b" && r.File == "lang/Czech").Problems.Single().Contains("not valid JSON"), "broken file");
            Ok(recs.First(r => r.ModId == "b" && r.File == "lang/Japanese").Problems.Single().Contains("no record Conv_Gone"), "a name the game doesn't have");
            Ok(recs.Where(r => r.ModId == "a").All(r => r.Error == null && !r.ModLeftOut), "a loaded");
        }

        Case("translations: a mod left out (a broken data file) adds no translations; a new load forgets the last one's");
        {
            var db = Game();
            var sm = NewStoryMods("lang-failed");
            var a = Mod(sm, "a", M("a"), ("ConversationData.json", "{broken"));
            Lang(a, "Chinese", """{"texts": [{"id": "0x01", "source": "A", "text": "甲"}]}""");
            Load(sm, db);
            Ok(Localisation.TranslationCount(zh) == 0 && !Localisation.Active, "none: " + Localisation.TranslationCount(zh));
        }

        Case("kit languages: a language the game doesn't have is shown whatever Options says, matched on the English as the game's are");
        {
            var db = Game();
            var sm = NewStoryMods("lang-kit");
            var dir = Mod(sm, "it", M("it"));
            Lang(dir, "Italian", $$"""
                {"texts": [{"id": "0xF1", "source": "hi", "text": "ciao"}, {"file": "ConversationData", "name": "Conv_A", "source": "A", "text": "A in italiano"}],
                 "interface": [{"source": "Resolution", "text": "Risoluzione"}, {"source": "Options", "text": "Opzioni"}, {"expect": "{{Fingerprint.Text("Load Game")}}", "text": "Carica partita"},
                               {"match": "^(\\d+) Billion$", "text": "$1 miliardi"},
                               {"match": "^Campaign: (.+)$", "text": "Campagna: $1", "split": true},
                               {"match": "([", "text": "bad"}, {"text": "no source"}]}
                """);
            var (_, recs, _) = Load(sm, db);
            int it = Localisation.LanguageOf("Italian");
            var lrec = recs.First(r => r.File == "lang/Italian");
            Ok(lrec.Notes.Any(n => n.Contains("2 translated") && n.Contains("3 interface") && n.Contains("2 pattern")), "read: " + lrec);
            Ok(lrec.Problems.Count == 2, "a bad pattern and an entry without source or match: " + string.Join(" | ", lrec.Problems));
            Ok(Localisation.KitLanguage == -1, "not chosen before the end of the merge");
            var said = Localisation.Choose(null);
            Ok(Localisation.KitLanguage == it && said.Contains("Italian"), "the one installed is shown: " + said);
            Ok(Localisation.Effective(0) == it && Localisation.Effective(1) == it, "whatever the game's language");
            Ok(Localisation.Pick(Localisation.Effective(0), "0xF1", "hi", "hi") == "ciao", "a line, by id and English");
            Ok(Localisation.Pick(it, "0x01", "A", "A") == "A in italiano", "a record, by file and name");
            Ok(Localisation.Pick(it, "0xF1", "hi there", "hi there") == "hi there", "another English: not used");
            Ok(Localisation.Interface(it, "Resolution") == "Risoluzione", "an interface text");
            Ok(Localisation.Interface(it, "  Options\n") == "  Opzioni\n", "spaces around it are kept");
            Ok(Localisation.Interface(it, "12 Billion") == "12 miliardi", "a pattern");
            Ok(Localisation.Interface(it, "Load Game ") == "Carica partita ", "by the English's fingerprint");
            Ok(Localisation.Interface(it, "Campaign: Options") == "Campagna: Opzioni", "a split pattern translates its groups");
            var label = Localisation.Interface(it, "\n<color=#D9D6D6><size=21><uppercase>Options</uppercase></size> :");
            Ok(label == "\n<color=#D9D6D6><size=21><uppercase>Opzioni</uppercase></size> :", "a text put together from tags around an interface text: " + label);
            Ok(Localisation.Interface(it, "<b>Nothing here</b> at all") == null, "pieces that are no interface texts: nothing");
            Ok(Localisation.Interface(it, "Campaign: Mine") == "Campagna: Mine", "... or keeps them");
            Ok(Localisation.Interface(it, "Resolution:") == "Risoluzione:" && Localisation.Interface(it, "Nope:") == null, "a label the game puts a colon behind");
            Ok(Localisation.Interface(it, "Unknown") == null && Localisation.Interface(it, "Unknown") == null, "a miss (twice: cached)");
            Ok(Localisation.Interface(1, "Resolution") == null, "another language has none");
            said = Localisation.Choose("English");
            Ok(Localisation.KitLanguage == -1 && Localisation.Effective(1) == 1 && said.Contains("English"), "English in the settings: the game's language again: " + said);
            said = Localisation.Choose("Arabic");
            Ok(Localisation.KitLanguage == it && said.Contains("no mod translates"), "a language not installed: the installed one, and the player is told: " + said);
        }

        Case("a language with a dotted capital i: headings the game puts in capitals");
        {
            Localisation.Clear();
            var tr = new MergeRecord();
            Localisation.Read("Turkish", """
                {"texts": [{"id": "0xT1", "source": "Economy", "text": "Ekonomi"}, {"id": "0xT2", "source": "Livia Suno", "text": "Livia Suno"}],
                 "interface": [{"source": "Decisions", "text": "Kararlar ve sonradan gelenler"}, {"source": "Archive", "text": "Eski"}]}
                """, tr);
            int l = Localisation.LanguageOf("Turkish");
            string All(string t) => Localisation.Capitals(l, t, true);
            Ok(tr.Problems.Count == 0 && All("Ekonomi") == "Ekonomİ", "a translated heading: " + All("Ekonomi"));
            Ok(All("Eski") == "Eskİ", "an interface text");
            Ok(All("Livia Suno") == "Livia Suno", "a name that is the same in English keeps its I");
            Ok(All("Kingdom of Rizia") == "Kingdom of Rizia", "a text still in English");
            Ok(All("Dışişleri Bakanı +1") == "DIşİşlerİ BakanI +1", "any text with a letter English lacks: " + All("Dışişleri Bakanı +1"));
            Ok(All("<b>Ekonomi</b>\n<sprite name=politics>") == "<b>Ekonomİ</b>\n<sprite name=politics>", "tags are left alone");
            Ok(Localisation.Capitals(l, "Ekonomi", false) == "Ekonomi", "not in capitals: as it is");
            Ok(Localisation.Capitals(l, "<uppercase><color=#fff>Ekonomi</color></uppercase>: Ekonomi", false) == "<uppercase><color=#fff>Ekonomİ</color></uppercase>: Ekonomi", "only between the tags");
            Ok(Localisation.Translated(l, " Eski") && Localisation.Translated(l, "Ekonomİ") && !Localisation.Translated(l, "Economy"), "what counts as translated already");
            Localisation.Read("Italian", """{"texts": [{"id": "0xT1", "source": "Economy", "text": "Economia"}]}""", tr);
            Ok(Localisation.Capitals(Localisation.LanguageOf("Italian"), "Economia", true) == "Economia", "another language: nothing");
            Localisation.Read("Tatar", """{"capitals": "turkish", "texts": [{"id": "0xT1", "source": "Economy", "text": "Iqtisadi"}]}""", tr);
            Localisation.Read("Kazakh", """{"capitals": "turkish", "names": ["Armadine Industries", "Rizia"], "texts": [{"id": "0xT1", "source": "Economy", "text": "Armadine Industries elektronikte öncü"}, {"id": "0xT1", "source": "News", "text": "Rizia'nın yeni kralı"}]}""", tr);
            Ok(Localisation.Capitals(Localisation.LanguageOf("Kazakh"), "Armadine Industries elektronikte öncü", true) == "Armadine Industries elektronİkte öncü", "names keep their I in capitals");
            Ok(Localisation.Capitals(Localisation.LanguageOf("Kazakh"), "Rizia'nın yeni kralı", true) == "Rizia'nIn yenİ kralI", "a name with a suffix: only the suffix changes");
            int had = tr.Problems.Count;
            Localisation.Read("Uzbek", """{"lineHeights": {"Oswald-Bold": 1.2, "Lora-Bold SDF": 1.1, "Anton-Regular": 9}, "texts": [{"id": "0xT1", "source": "Economy", "text": "x"}]}""", tr);
            var lh = Localisation.InfoOf(Localisation.LanguageOf("Uzbek")).LineHeights;
            Ok(lh.Count == 2 && lh["Oswald-Bold SDF"] == 1.2f && lh["Lora-Bold SDF"] == 1.1f && tr.Problems.Count == had + 1, "line heights by font; one out of bounds is reported");
            Ok(Localisation.Capitals(Localisation.LanguageOf("Tatar"), "Iqtisadi", true) == "Iqtİsadİ", "asked for with \"capitals\"");
            Localisation.Clear();
        }

        Case("a language's translations of the values scripts put into a text's {slots}");
        {
            Localisation.Clear();
            var rec = new MergeRecord();
            Localisation.Read("Italian", $$"""
                {"texts": [{"id": "0xF1", "source": "hi", "text": "ciao"}],
                 "values": [{"variable": "Set.Jet", "source": "The Golden Eagle", "text": "L'Aquila d'Oro"},
                            {"variable": "Set.Foes", "expect": "{{Fingerprint.Text("House Azaro and")}}", "text": "Casa Azaro e"},
                            {"variable": "Set.Jet", "source": "x"}, {"source": "y", "text": "z"}, {"variable": "Set.Jet", "text": "z"}]}
                """, rec);
            int l = Localisation.LanguageOf("Italian");
            var vars = new Dictionary<string, string> { ["Set.Jet"] = "The Golden Eagle", ["Set.Foes"] = " House Azaro and ", ["Set.Name"] = "Hugo" };
            string Fill(string t) => Localisation.Slots(l, t, n => vars.GetValueOrDefault(n, ""));
            Ok(rec.Problems.Count == 3 && rec.Notes.Any(n => n.Contains("2 value(s)")), "read; no text, no variable, no English are reported: " + string.Join(" | ", rec.Problems));
            Ok(Fill("A bordo del {Set.Jet}.") == "A bordo del L'Aquila d'Oro.", "a value: " + Fill("A bordo del {Set.Jet}."));
            Ok(Fill("con{Set.Foes}altri, {Set.Name} {Set.Jet}") == "con Casa Azaro e altri, {Set.Name} L'Aquila d'Oro", "by fingerprint, spaces kept; a slot without translations stays");
            vars["Set.Jet"] = "The Silver Eagle";
            Ok(Fill("{Set.Jet}") == "{Set.Jet}", "another value: left for the game");
            vars["Set.Jet"] = "";
            Ok(Fill("{Set.Jet} {}") == "{Set.Jet} {}", "an empty one too");
            Ok(Localisation.Slots(1, "{Set.Foes}", n => vars[n]) == "{Set.Foes}" && !Localisation.HasValues(1) && Localisation.HasValues(l), "another language has none");
            Localisation.Clear();
        }

        Case("kit languages: several installed: the settings pick, else the first by name; right to left and shaping are read");
        {
            var db = Game();
            var sm = NewStoryMods("lang-kit2");
            var a = Mod(sm, "a", M("a"));
            Lang(a, "Italian", """{"texts": [{"id": "0xF1", "source": "hi", "text": "ciao"}]}""");
            var b = Mod(sm, "b", M("b"));
            Lang(b, "Arabic", """{"direction": "rtl", "shaping": "prepared", "texts": [{"id": "0xF1", "source": "hi", "text": "x"}]}""");
            Lang(b, "Chinese", """{"direction": "rtl", "texts": []}""");
            Lang(b, "Hebrew", """{"direction": "sideways", "shaping": "maybe", "texts": [], "interface": [{"source": "Yes", "text": "כן"}]}""");
            var (_, recs, _) = Load(sm, db);
            int ar = Localisation.LanguageOf("Arabic"), he = Localisation.LanguageOf("Hebrew");
            Ok(Localisation.InfoOf(ar) is { RightToLeft: true, KitShapes: false }, "Arabic: right to left, prepared");
            Ok(recs.First(r => r.File == "lang/Chinese").Problems.Any(p => p.Contains("languages the game doesn't have")), "not for the game's languages");
            Ok(recs.First(r => r.File == "lang/Hebrew").Problems.Count == 2, "bad values reported: " + string.Join(" | ", recs.First(r => r.File == "lang/Hebrew").Problems));
            var said = Localisation.Choose(null);
            Ok(Localisation.KitLanguage == ar && said.Contains("also installed") && said.Contains("Hebrew") && said.Contains("Italian"), "Arabic first by name: " + said);
            Localisation.Choose("hebrew");
            Ok(Localisation.KitLanguage == he, "the settings pick (any case)");
        }

        Case("right to left: Arabic letters joined (initial, medial, final, isolated, lam-alef), numbers and brackets turned for TextMeshPro");
        {
            static string U(params int[] cs) => new string(cs.Select(c => (char)c).ToArray());
            // بيت: beh initial, yeh medial, teh final
            Ok(RightToLeft.Shape("بيت") == U(0xFE91, 0xFEF4, 0xFE96), "bayt");
            // سلام: seen initial, lam + alef as one final ligature, meem isolated (alef doesn't join on)
            Ok(RightToLeft.Shape("سلام") == U(0xFEB3, 0xFEFC, 0xFEE1), "salam: " + string.Join(" ", RightToLeft.Shape("سلام").Select(c => ((int)c).ToString("X4"))));
            Ok(RightToLeft.Shape("لا") == U(0xFEFB), "la alone: the isolated ligature");
            Ok(RightToLeft.Shape("لأ") == U(0xFEF7), "lam + alef with hamza above");
            // دار: dal isolated (doesn't join on), alef isolated, reh isolated
            Ok(RightToLeft.Shape("دار") == U(0xFEA9, 0xFE8D, 0xFEAD), "dar: letters that join only backwards");
            // a mark between letters doesn't break the joining: بَت
            Ok(RightToLeft.Shape("بَت") == U(0xFE91, 0x064E, 0xFE96), "a haraka is transparent");
            Ok(RightToLeft.Shape("ب ب") == U(0xFE8F, ' ', 0xFE8F), "a space breaks words");
            Ok(RightToLeft.Shape("<b>بت</b>") == "<b>" + U(0xFE91, 0xFE96) + "</b>", "tags are kept");
            // ال<color>ريزي</color>ة: a tag inside a word: lam initial before it, yeh initial and teh marbuta final across it
            var rz = RightToLeft.Shape("ال<color=#5ff>ريزي</color>ة");
            Ok(rz == U(0xFE8D, 0xFEDF) + "<color=#5ff>" + U(0xFEAE, 0xFEF3, 0xFEB0, 0xFEF3) + "</color>" + U(0xFE94),
               "a tag inside a word doesn't break the joining: " + string.Join(" ", rz.Select(c => ((int)c).ToString("X4"))));
            Ok(RightToLeft.Shape("ل<b>ا</b>") == U(0xFEDF) + "<b>" + U(0xFE8E) + "</b>", "lam and alef apart (a tag between): no ligature, still joined");
            Ok(RightToLeft.Shape("ﺑﺖ") == "ﺑﺖ" && RightToLeft.Shape("Budget") == "Budget", "already shaped, or Latin: unchanged");
            // [-3 ميزانية]: the number with its sign turned round, brackets mirrored
            var t = RightToLeft.Prepare("[-3 بت]");
            Ok(t == "]3- " + U(0xFE91, 0xFE96) + "[", "a number in an Arabic text: " + t);
            Ok(RightToLeft.ForTmp("ب 50% ب") == "ب %05 ب", "a percentage");
            Ok(RightToLeft.ForTmp("ب Grand Wiseman ب") == "ب namesiW dnarG ب", "a Latin name (two words) is one run");
            Ok(RightToLeft.ForTmp("ب <color=#fff>12</color>") == "ب <color=#fff>21</color>", "tags are not turned");
            Ok(RightToLeft.ForTmp("ab\ncd ب") == "ba\ndc ب", "runs end at a line break");
            // Arabic and Persian digits read left to right too; each number is a run of its own, with the marks inside it.
            string An(string latin) => string.Concat(latin.Select(ch => ch is >= '0' and <= '9' ? (char)(0x0660 + ch - '0') : ch));
            string Fa(string latin) => string.Concat(latin.Select(ch => ch is >= '0' and <= '9' ? (char)(0x06F0 + ch - '0') : ch));
            Ok(RightToLeft.ForTmp("ب " + An("1954") + " ب") == "ب " + An("4591") + " ب", "a year in Arabic digits");
            Ok(RightToLeft.ForTmp("ب " + Fa("120") + ")") == "ب " + Fa("021") + "(", "a number in Persian digits, the bracket after it mirrored");
            Ok(RightToLeft.ForTmp(An("12/3/1954") + " ب") == An("4591/3/21") + " ب" && RightToLeft.ForTmp(An("1\u066C500\u066B25")) == An("52\u066B005\u066C1"), "a date and a number with its marks are one run");
            Ok(RightToLeft.ForTmp(An("12") + ", " + An("34") + ".") == An("21") + ", " + An("43") + ".", "two numbers are two runs, in the order written");
            Ok(RightToLeft.ForTmp("Act " + An("12")) == "tcA " + An("21"), "a Latin run ends at an Arabic number");
            Ok(RightToLeft.Prepare("Options (2)") == "Options (2)", "a text without right-to-left letters is left alone");
            Ok(RightToLeft.Has("xﻻ") && !RightToLeft.Has("Résolution"), "which texts have right-to-left letters");
        }

        Case("translations: a key's id (Localize(text, \"id.path\"))");
        {
            Ok(Localisation.IdOfKey("0x0100006900001431.DecreeProperties.Title") == "0x0100006900001431" && Localisation.IdOfKey("Conversation.You") == "Conversation"
               && Localisation.IdOfKey("x") == null && Localisation.IdOfKey(null) == null, "up to the first dot");
        }
    }

    static void KeepsakeShapeCases()
    {
        // An RGBA picture, rows from the bottom, opaque where the test says.
        static byte[] Pic(int w, int h, Func<int, int, bool> opaque)
        {
            var d = new byte[w * h * 4];
            for (int y = 0; y < h; y++) for (int x = 0; x < w; x++) { int o = (y * w + x) * 4; d[o] = 200; d[o + 3] = opaque(x, y) ? (byte)255 : (byte)0; }
            return d;
        }
        static float Area(List<KeepsakeShape.Part> ps) => ps.Sum(p => (p.U1 - p.U0) * (p.V1 - p.V0));
        Case("keepsakes: a picture with nothing clear, or without alpha, is one whole card");
        {
            Ok(KeepsakeShape.Parts(64, 64, 4, Pic(64, 64, (_, _) => true)) == null, "all opaque: the whole card");
            Ok(KeepsakeShape.Parts(64, 64, 3, new byte[64 * 64 * 3]) == null, "RGB: the whole card");
            Ok(KeepsakeShape.Parts(64, 64, 4, Pic(64, 64, (_, _) => false)) == null, "nothing opaque: the whole card, not nothing");
            Ok(KeepsakeShape.Parts(64, 64, 4, new byte[10]) == null, "too few pixels: the whole card");
        }
        Case("keepsakes: a picture on a clear background is cut to its shape");
        {
            // A square in the middle of a clear picture: one part, exactly it.
            var sq = KeepsakeShape.Parts(64, 64, 4, Pic(64, 64, (x, y) => x >= 16 && x < 48 && y >= 16 && y < 48), cells: 16);
            Ok(sq?.Count == 1 && Math.Abs(sq[0].U0 - 0.25f) < 1e-4 && Math.Abs(sq[0].V1 - 0.75f) < 1e-4, "a square: one part: " + string.Join(" ", sq ?? new()));
            // A disc: parts inside it only, covering about its area (pi/4 of the picture's width squared, a quarter).
            var disc = KeepsakeShape.Parts(256, 256, 4, Pic(256, 256, (x, y) => (x - 128) * (x - 128) + (y - 128) * (y - 128) < 64 * 64));
            float a = disc == null ? 0 : Area(disc), want = (float)(Math.PI * 64 * 64 / (256.0 * 256));
            Ok(disc != null && a < want && a > want * 0.9f, $"a disc: {disc?.Count} part(s) covering {a:0.###} of {want:0.###} (never more: no clear pixel shows)");
            Ok(disc != null && disc.All(p => { float cu = (p.U0 + p.U1) / 2 - 0.5f, cv = (p.V0 + p.V1) / 2 - 0.5f; return cu * cu + cv * cv < 0.25f * 0.25f; }), "every part is inside the disc");
            Ok(disc != null && disc.Count < 128, "rows that repeat are joined: " + disc?.Count);
            // Rows from the bottom: an opaque bottom half gives a part at the bottom.
            var low = KeepsakeShape.Parts(32, 32, 4, Pic(32, 32, (_, y) => y < 16), cells: 8);
            Ok(low?.Count == 1 && low[0].V0 == 0 && Math.Abs(low[0].V1 - 0.5f) < 1e-4 && low[0].U0 == 0 && low[0].U1 == 1, "the bottom half: one part at the bottom");
            // A wide picture: cells are square, so parts keep the picture's proportions.
            var wide = KeepsakeShape.Parts(200, 100, 4, Pic(200, 100, (x, _) => x < 100), cells: 20);
            Ok(wide?.Count == 1 && Math.Abs(wide[0].U1 - 0.5f) < 1e-4 && wide[0].V1 == 1, "a wide picture's left half: " + string.Join(" ", wide ?? new()));
        }
    }

    static void MenuMarkerCases()
    {
        Case("main menu line: the kit and the loaded story mods");
        {
            MenuMarkerText.Summary S(params MenuMarkerText.Mod[] mods) => new() { Mods = mods.ToList(), State = MenuMarkerText.ReportState.Written };
            var zw = new MenuMarkerText.Mod("The Zille War", "2.0.0", true);
            Ok(MenuMarkerText.Make("0.1.0", null) == "Suzerain Story Kit 0.1.0", "before the report: the kit alone");
            Ok(MenuMarkerText.Make("0.1.0", S()) == "Suzerain Story Kit 0.1.0 · no story mods", "no mods: " + MenuMarkerText.Make("0.1.0", S()));
            var one = MenuMarkerText.Make("0.1.0", S(zw));
            Ok(one == "Suzerain Story Kit 0.1.0 · <noparse>The Zille War</noparse> <noparse>2.0.0</noparse>", "one mod, by name and version: " + one);
            var off = S(zw); off.Off = 2;
            Ok(MenuMarkerText.Make("0.1.0", off).EndsWith("2.0.0</noparse> · 2 off"), "mods switched off are counted: " + MenuMarkerText.Make("0.1.0", off));
            var allOff = S(); allOff.Off = 1;
            Ok(MenuMarkerText.Make("0.1.0", allOff) == "Suzerain Story Kit 0.1.0 · no story mods on · 1 off", "every mod off: " + MenuMarkerText.Make("0.1.0", allOff));
            var two = MenuMarkerText.Make("0.1.0", S(zw, new MenuMarkerText.Mod("The Borrowed Crown", "", true)));
            Ok(two.EndsWith("· <noparse>The Borrowed Crown</noparse>") && !two.Contains('\n'), "two mods, a mod with no version: " + two);
            var three = MenuMarkerText.Make("0.1.0", S(zw, new MenuMarkerText.Mod("B", "1", true), new MenuMarkerText.Mod("C", "1", true)));
            Ok(three == "Suzerain Story Kit 0.1.0 · 3 mods", "more than two: a count: " + three);
            var smk = S(zw, new MenuMarkerText.Mod("Early MFI Loan (SMK)", "", true, "smk:SuzerainEarlyMfiLoan"), new MenuMarkerText.Mod("Investigate Everyone (SMK)", "", true, "smk:SuzerainInvestigateEveryone"));
            smk.ForeignRunning = 2;
            var smkLine = MenuMarkerText.Make("0.1.0", smk);
            Ok(smkLine == "Suzerain Story Kit 0.1.0 · <noparse>The Zille War</noparse> <noparse>2.0.0</noparse> · 2 other mods", "an SMK mod's data is counted once, as an other mod: " + smkLine);
            var failed = MenuMarkerText.Make("0.1.0", S(zw, new MenuMarkerText.Mod("broken", "", false)));
            Ok(failed.StartsWith("Suzerain Story Kit 0.1.0 · <noparse>The Zille War</noparse>") && failed.Contains("\n") && failed.Contains("1 story mod failed to load") && failed.Contains("StoryMods/load-report.json"),
                "a mod that failed: a second line naming the report: " + failed);
            var probs = S(zw); probs.ProblemFiles = 2;
            var p = MenuMarkerText.Make("0.1.0", probs);
            Ok(p.Contains("loaded with problems") && p.Contains("StoryMods/load-report.json"), "problems in the report: " + p);
            var fo = S(zw); fo.ForeignRunning = 2; fo.ForeignNotRunning = 1;
            var fot = MenuMarkerText.Make("0.1.0", fo);
            Ok(fot.StartsWith("Suzerain Story Kit 0.1.0 · <noparse>The Zille War</noparse> <noparse>2.0.0</noparse> · 2 other mods\n") && fot.Contains("1 MelonLoader or BepInEx mod not running") && !fot.Contains("story mod failed"),
                "MelonLoader/BepInEx mods: counted, and the ones not running named: " + fot);
            var bad = new MenuMarkerText.Summary { Mods = new() { zw }, State = MenuMarkerText.ReportState.Failed };
            Ok(MenuMarkerText.Make("0.1.0", bad).Contains("KitLoader.log"), "no report made: the log");
            var tag = MenuMarkerText.Make("0.1.0", S(new MenuMarkerText.Mod("<b>x</b></noparse><size=99>", "1", true)));
            Ok(!tag.Contains("</noparse><size") , "a name's tags are shown as written: " + tag);
            var longName = MenuMarkerText.Make("0.1.0", S(new MenuMarkerText.Mod(new string('x', 90), "1", true)));
            Ok(longName.Length < 120 && longName.Contains("..."), "a long name is shortened");

            // A mod that needs a newer kit: its own line, telling the player to update; not "failed to load".
            var nk = S(zw, new MenuMarkerText.Mod("future", "", false, "future")); nk.ProblemFiles = 1; nk.NeedNewerKit.Add(("future", "The Future Mod", "0.3.0"));
            var nkt = MenuMarkerText.Make("0.2.0", nk);
            Ok(nkt.Contains("<noparse>The Future Mod</noparse> needs Story Kit <noparse>0.3.0</noparse> · update the Story Kit to play it") && !nkt.Contains("failed to load") && !nkt.Contains("loaded with problems"),
                "a mod needing a newer kit: " + nkt);
            var nk2 = S(zw, new MenuMarkerText.Mod("a", "", false), new MenuMarkerText.Mod("b", "", false), new MenuMarkerText.Mod("broken", "", false));
            nk2.ProblemFiles = 3; nk2.NeedNewerKit.Add(("A", "A", "0.10.0")); nk2.NeedNewerKit.Add(("B", "B", "0.3.0"));
            var nk2t = MenuMarkerText.Make("0.2.0", nk2);
            Ok(nk2t.Contains("2 story mods need a newer Story Kit (up to <noparse>0.10.0</noparse>)") && nk2t.Contains("1 story mod failed to load"), "two too new, one broken: " + nk2t);
        }

        Case("main menu line: from the mods found; copies of a mod and broken folders are counted once and never hidden");
        {
            string V(string id, string version, string kit = null) => kit == null
                ? $$"""{"id": "{{id}}", "name": "The Mod", "version": "{{version}}"}"""
                : $$"""{"id": "{{id}}", "name": "The Mod", "version": "{{version}}", "requiresKit": "{{kit}}"}""";
            string Line(string dir)
            {
                var probs = new List<ModProblem>();
                var mods = StoryMod.Discover(dir, probs, null, "0.2.0");
                // As LoadReport: every mod.json problem is a report entry with an error.
                var s = MenuMarkerText.From(mods, _ => true, probs, probs.Count);
                s.State = MenuMarkerText.ReportState.Written;
                return MenuMarkerText.Make("0.2.0", s);
            }
            // A broken mod, a mod that loads, and a newer copy of it that needs a newer kit.
            var a = NewStoryMods("menu-a");
            Mod(a, "aaa-broken", """{"id": "aaa-broken", """);
            Mod(a, "themod", V("themod", "1.0"), ("_Variables.json", """{"items": []}"""));
            Mod(a, "themod-1.1", V("TheMod", "1.1", "0.3.0"), ("_Variables.json", """{"items": []}"""));
            var la = Line(a);
            Ok(la.Contains("<noparse>The Mod</noparse> <noparse>1.0</noparse>") && la.Contains("1 story mod failed to load") && la.Contains("<noparse>The Mod</noparse> needs Story Kit <noparse>0.3.0</noparse>"),
                "the broken one is not hidden by the newer copy (ids without case): " + la);
            // Two copies that both need a newer kit: one mod, nothing failed, no negative count.
            var b = NewStoryMods("menu-b");
            Mod(b, "themod-1.1", V("themod", "1.1", "0.3.0"), ("_Variables.json", """{"items": []}"""));
            Mod(b, "themod-1.2", V("THEMOD", "1.2", "0.4.0"), ("_Variables.json", """{"items": []}"""));
            var lb = Line(b);
            Ok(lb.Contains("<noparse>The Mod</noparse> needs Story Kit <noparse>0.4.0</noparse> · update the Story Kit to play it") && !lb.Contains("2 story mods") && !lb.Contains("failed") && !lb.Contains("-1") && !lb.Contains("with problems"),
                "two copies needing a newer kit: one mod, the newest need: " + lb);
            // A mod skipped for the kit and another, different mod broken: both said.
            var c = NewStoryMods("menu-c");
            Mod(c, "new", V("new", "1", "0.3.0"), ("_Variables.json", """{"items": []}"""));
            Mod(c, "zzz", null);
            var lc = Line(c);
            Ok(lc.Contains("needs Story Kit") && lc.Contains("1 story mod failed to load") && lc.Contains("no story mods"), "skipped and broken, nothing loaded: " + lc);
            // A mod found but left out by the merge is failed.
            var d = NewStoryMods("menu-d");
            Mod(d, "ok", V("ok", "1"), ("_Variables.json", """{"items": []}"""));
            var dp = new List<ModProblem>(); var dm = StoryMod.Discover(d, dp, null, "0.2.0");
            var ds = MenuMarkerText.From(dm, _ => false, dp, 1); ds.State = MenuMarkerText.ReportState.Written;
            Ok(MenuMarkerText.Make("0.2.0", ds).Contains("1 story mod failed to load"), "left out by the merge: failed");
        }
    }

    static void Chmod(string mode, string path) => System.Diagnostics.Process.Start("chmod", new[] { mode, path })!.WaitForExit();
}

static class RecordsCheck
{
    public static int Run(string dir)
    {
        var db = new FolderDb(dir);
        var packs = RecordsIndex.Build(db, "check");
        // One schema per file (the same in every pack's file); records from every pack.
        var fields = new SortedDictionary<string, JsonObject>(StringComparer.Ordinal);
        foreach (var text in packs.Values)
            foreach (var f in JsonNode.Parse(text)!["files"]!.AsArray())
                fields.TryAdd(f!["file"]!.GetValue<string>(), f["fields"]!.AsObject());
        int fails = 0;
        foreach (var (file, schema) in fields)
        {
            var game = db.Get(file);
            var items = JsonNode.Parse(game)!["items"]!.AsArray().OfType<JsonObject>().ToList();
            var results = new List<string>();
            bool Try(string what, string modJson, Func<JsonObject, JsonObject, bool> check, string name)
            {
                var rec = new MergeRecord { ModId = "check", File = file };
                try
                {
                    using var doc = JsonDocument.Parse(modJson);
                    var outText = JsonMerge.Merge(game, doc.RootElement, rec, null, k => items.FirstOrDefault(i => "NameInDatabase\0" + i["NameInDatabase"]?.GetValue<string>() == k)?.Dc().AsObject());
                    var outItems = JsonNode.Parse(outText)!["items"]!.AsArray().OfType<JsonObject>().ToList();
                    var before = items.First(i => i["NameInDatabase"]!.GetValue<string>() == name);
                    var after = outItems.FirstOrDefault(i => i["NameInDatabase"]?.GetValue<string>() == name);
                    bool ok = rec.Problems.Count == 0 && rec.NotExpected.Count == 0 && check(before, after);
                    results.Add((ok ? "" : "FAIL ") + what);
                    if (!ok) { fails++; Console.WriteLine($"  {file} {what}: {rec}"); }
                    return ok;
                }
                catch (Exception e) { fails++; results.Add("FAIL " + what); Console.WriteLine($"  {file} {what}: threw {e.Message}"); return false; }
            }
            string Q(string s) => JsonSerializer.Serialize(s);
            static JsonObject O(string k, JsonNode v) => new() { [k] = v };
            static string P(string n, params (string op, JsonNode v)[] ops)
            {
                var it = new JsonObject { ["NameInDatabase"] = n, ["$patch"] = true };
                foreach (var (op, v) in ops) it[op] = v;
                return new JsonObject { ["items"] = new JsonArray(it) }.ToJsonString();
            }
            string Fp(JsonNode v) => Fingerprint.Value(v);
            // The sample: the record with the most filled-in paths of the kinds below.
            JsonNode At(JsonObject o, string path) => JsonMerge.ValueAt(o, path);
            var sample = items.OrderByDescending(i => i.ToJsonString().Length).First();
            var name = sample["NameInDatabase"]!.GetValue<string>();
            // Concrete paths of the sample (list elements by number), with their kinds.
            var paths = new List<(string path, string kind, JsonNode value)>();
            void Walk(JsonNode n, string path, string pattern)
            {
                if (path.Length > 0 && schema[pattern] is JsonValue kv) paths.Add((path, kv.GetValue<string>(), n));
                if (n is JsonObject o) foreach (var (k, v) in o) Walk(v, path.Length == 0 ? k : path + "." + k, pattern.Length == 0 ? k : pattern + "." + k);
                else if (n is JsonArray a) for (int i = 0; i < a.Count; i++) if (a[i] is JsonObject) Walk(a[i], path + "." + i, pattern + ".*");
            }
            Walk(sample, "", "");
            var scalar = paths.FirstOrDefault(p => p.path.Contains(".") && p.kind is "text" or "string" or "int" or "bool" or "number" && p.value is JsonValue);
            if (scalar.path != null)
            {
                JsonNode nv = JsonNode.Parse(scalar.kind switch { "int" => "4242", "number" => "0.25", "bool" => scalar.value!.ToJsonString() == "true" ? "false" : "true", _ => "\"Changed by the check\"" });
                Try($"set {scalar.path}", P(name, ("$expect", O(scalar.path, Fp(scalar.value))), ("$set", O(scalar.path, nv))),
                    (b, a) => Canonical(At(a!, scalar.path)) == Canonical(nv), name);
            }
            var deep = paths.FirstOrDefault(p => System.Text.RegularExpressions.Regex.IsMatch(p.path, @"\.\d+\.") && p.value is JsonValue jv && jv.TryGetValue<string>(out _));
            if (deep.path != null)
                Try($"set in a list {deep.path}", P(name, ("$expect", O(deep.path, Fp(deep.value))), ("$set", O(deep.path, "X"))),
                    (b, a) => At(a!, deep.path)?.GetValue<string>() == "X", name);
            var list = paths.FirstOrDefault(p => p.value is JsonArray arr && arr.Count > 0 && p.kind is "list" or "strings" or "packs" or "variables" || p.kind.StartsWith("refs:"));
            if (list.path != null && list.value is JsonArray la && la.Count > 0)
            {
                var first = la[0]!;
                bool objs = first is JsonObject;
                var extra = objs ? first.Dc() : JsonValue.Create("Check_Extra");
                if (objs) foreach (var (k, v) in extra.AsObject().Select(p => (p.Key, p.Value)).ToList()) if (v is JsonValue sv && sv.TryGetValue<string>(out _)) { extra[k] = "Check_" + k; break; }
                Try($"append to {list.path}", P(name, ("$append", O(list.path, new JsonArray(extra.Dc())))),
                    (b, a) => (At(a!, list.path) as JsonArray)?.Count == la.Count + 1, name);
                Try($"insert into {list.path}", P(name, ("$insert", O(list.path, new JsonObject { ["at"] = 0, ["values"] = new JsonArray(extra.Dc()) }))),
                    (b, a) => Canonical((At(a!, list.path) as JsonArray)?[0]) == Canonical(extra), name);
                var take = objs ? new JsonObject { ["fingerprints"] = new JsonArray(Fp(first)) }.ToJsonString() : new JsonObject { ["values"] = new JsonArray(first.Dc()) }.ToJsonString();
                Try($"take from {list.path}", P(name, ("$removeFrom", O(list.path, JsonNode.Parse(take)))),
                    (b, a) => (At(a!, list.path) as JsonArray)?.Count == la.Count - 1, name);
            }
            var rule = paths.FirstOrDefault(p => p.kind == "rule" && p.value is JsonValue);
            if (rule.path != null)
            {
                var g = rule.value!.GetValue<string>();
                Try($"also only if {rule.path}", P(name, ("$andRule", O(rule.path, "Check.Rule == true"))),
                    (b, a) => At(a!, rule.path)!.GetValue<string>() == (g.Trim().Length == 0 ? "(Check.Rule == true)" : $"({g}) && (Check.Rule == true)"), name);
                if (g.Trim().Length > 0)
                    Try($"either {rule.path}", P(name, ("$expect", O(rule.path, Fp(rule.value))), ("$prependText", O(rule.path, "(")), ("$appendText", O(rule.path, ") || (Check.Rule == true)"))),
                        (b, a) => At(a!, rule.path)!.GetValue<string>() == $"({g}) || (Check.Rule == true)", name);
            }
            var lua = paths.FirstOrDefault(p => p.kind == "lua" && p.value is JsonValue);
            if (lua.path != null)
                Try($"also do {lua.path}", P(name, ("$appendText", O(lua.path, "\nCheck.Done = true;"))),
                    (b, a) => At(a!, lua.path)!.GetValue<string>().EndsWith("\nCheck.Done = true;"), name);
            Try("remove", $$"""{"items": [{"NameInDatabase": {{Q(name)}}, "$remove": true}]}""", (b, a) => a == null, name);
            // A new record from the sample: the check reads the new one through its name.
            var rec2 = new MergeRecord { ModId = "check", File = file };
            using (var doc = JsonDocument.Parse($$"""{"items": [{"Id": "0xC4EC4", "NameInDatabase": "Check_New", "StoryPacks": ["StoryPack_Check"], "$clone": {{Q(name)}}}]}"""))
            {
                var outItems = JsonNode.Parse(JsonMerge.Merge(game, doc.RootElement, rec2))!["items"]!.AsArray().OfType<JsonObject>().ToList();
                var made = outItems.FirstOrDefault(i => i["NameInDatabase"]?.GetValue<string>() == "Check_New");
                var copy = sample.Dc().AsObject(); copy["Id"] = "0xC4EC4"; copy["NameInDatabase"] = "Check_New"; copy["StoryPacks"] = new JsonArray("StoryPack_Check");
                bool ok = rec2.Problems.Count == 0 && made != null && Canonical(made) == Canonical(copy) && outItems.Count == items.Count + 1;
                results.Add((ok ? "" : "FAIL ") + "new from it");
                if (!ok) { fails++; Console.WriteLine($"  {file} new: {rec2}"); }
            }
            Console.WriteLine($"{file} ({items.Count}, sample {name}): {string.Join("; ", results)}");
        }
        Console.WriteLine($"{fields.Count} record files, {fails} failure(s)");
        return fails;
    }
    static JsonNode Dc(this JsonNode n) => JsonNode.Parse(n.ToJsonString());
    static string Canonical(JsonNode n) => n == null ? "null" : Fingerprint.Canonical(n);
}
