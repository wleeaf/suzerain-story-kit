// Runs the runtime's merge without the game.
//   MergeTest <game json dir> <mod dir | StoryMods dir> <out dir>
//       merges one mod (a folder with mod.json) or every mod of a StoryMods folder into the extracted game files and
//       writes the changed files to <out dir>, so the merge can be checked without launching the game.
//   MergeTest --selftest
//       runs the built-in cases on small made-up data (no game files needed); the exit code is the failure count.
using System.Globalization;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using ModKit.Runtime;

if (args.Length == 1 && args[0] == "--selftest") return SelfTest.Run();
if (args.Length != 3) { Console.Error.WriteLine("usage: MergeTest <game json dir> <mod dir | StoryMods dir> <out dir> | --selftest"); return 2; }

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
var sw = System.Diagnostics.Stopwatch.StartNew();
var recs = DatabaseMerger.Apply(db, mods, s => Console.WriteLine(s), s => Console.WriteLine("WARN " + s));
Console.WriteLine($"{recs.Count(r => r.Error == null)}/{recs.Count} file(s) merged in {sw.ElapsedMilliseconds} ms");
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
            AtomicWrite();
        }
        catch (Exception e) { _fail++; Console.WriteLine($"  FAIL [{_case}] threw {e}"); }
        finally { try { Directory.Delete(_root, true); } catch { } }
        Console.WriteLine($"{_pass} passed, {_fail} failed");
        return _fail;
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
        Mod(sm, "broken", """{"id": "broken", """, ("_Variables.json", """{"items": []}"""));
        Mod(sm, "arr", """["not", "an", "object"]""", ("_Variables.json", """{"items": []}"""));
        Mod(sm, "dup", M("A"), ("_Variables.json", """{"items": []}"""));
        Mod(sm, "future", """{"id": "future", "format": 2}""", ("_Variables.json", """{"items": []}"""));
        Mod(sm, "off", """{"id": "off", "enabled": false}""", ("_Variables.json", """{"items": []}"""));
        Mod(sm, "noid", """{"id": "  ", "version": 3}""", ("_Variables.json", """{"items": []}"""), ("readme.txt", "hello"));
        var bom = Mod(sm, "bom", null, ("_Variables.json", """{"items": []}"""));
        File.WriteAllBytes(Path.Combine(bom, "mod.json"), Encoding.UTF8.GetPreamble().Concat(Encoding.UTF8.GetBytes("{\"id\": \"bom\", // a comment\n \"name\": \"Bom\", }")).ToArray());
        var problems = new List<ModProblem>();
        var mods = StoryMod.Discover(sm, problems);
        var ids = mods.Select(m => m.Id).ToList();
        Ok(string.Join(",", ids) == "a,a2,b,bom,noid", "mods sorted by folder, case-insensitively: " + string.Join(",", ids));
        Ok(problems.Any(p => p.Mod == "nest" && p.Message.Contains("one folder too deep")), "nested StoryMods/nest/nest/mod.json reported");
        Ok(problems.Any(p => p.Mod == "stray" && p.Message.Contains("no mod.json")), "folder without mod.json reported");
        Ok(!problems.Any(p => p.Mod is "playtest" or ".kit"), "runtime folders not reported");
        Ok(problems.Any(p => p.Mod == "broken" && p.Message.Contains("not valid JSON")), "malformed mod.json reported");
        Ok(problems.Any(p => p.Mod == "arr" && p.Message.Contains("JSON object")), "mod.json that is a list reported");
        Ok(problems.Any(p => p.Mod == "A" && p.Message.Contains("same id")), "duplicate id (case-insensitive) reported, first kept");
        Ok(problems.Any(p => p.Mod == "future" && p.Message.Contains("newer")), "newer format reported");
        Ok(!ids.Contains("off"), "disabled mod skipped");
        var noid = mods.FirstOrDefault(m => m.Id == "noid");
        Ok(noid != null && noid.Version == "0" && noid.DataFiles.Count == 1, "blank id falls back to the folder; non-string version; .txt ignored");
        Ok(mods.Any(m => m.Id == "bom" && m.Name == "Bom"), "mod.json with a BOM, a comment and a trailing comma reads");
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

    static void Chmod(string mode, string path) => System.Diagnostics.Process.Start("chmod", new[] { mode, path })!.WaitForExit();
}
