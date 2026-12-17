using System.Text;
using System.Text.Encodings.Web;
using System.Text.Json;

namespace ModKit.Runtime;

/// <summary>
/// Builds StoryMods/records-&lt;pack&gt;.json: every record of every database file of the game (all but the flow nodes and
/// the underscore files: _Variables, _Enums and _StoryPacks are in game-index.json, _GameFlow is the turn schedule),
/// whole, as the game has it before any mod, with the type of each field, so the editor's "Game record" type can show
/// any record and write changes, removals and new records with fingerprints of what they change. Written next to the
/// dialogue indexes, with the same kind of stamp, on the player's computer; never shipped.
///
/// One file per story pack that has records of its own. A record belongs to the packs its "StoryPacks" names; a record
/// with none (a codex topic, a place status, a story pack's details, shared by every story) is written into every
/// pack's file, so each file is complete on its own. They are few (about 100 of 13,000).
///
/// A file: {"stamp", "format", "pack", "enums": {"Name": [values]}, "files": [{"file", "fields": {path: type}, "records": [...]}]}.
/// Records are the game's items, compact, in the game's order. "fields" has every path the file's records use (and the
/// game's class declares), list elements as "*": "DecisionProperties.Options.*.Condition". A type is one of
///   object, list (of objects), strings, numbers, text (words the player reads), string, rule (a condition), lua (an
///   instruction: changes), variable, variables, image, int, number, bool, packs (story pack names),
///   ref:File / refs:File (the name of a record of that file, or a list of them), enum:Name (one of enums[Name]),
///   flow (a dialogue's id), color (#rrggbb).
/// The kinds come from the game's own declarations when the runtime can read them (its ConditionField,
/// InstructionField, VariableField, Localizable, ImageField and LookupField marks, <see cref="Hints"/>), else from the
/// values: a string field whose every value names a record of one file is a reference to that file.
/// </summary>
public static class RecordsIndex
{
    public const int Format = 1;
    public const string FilePrefix = "records-";
    public const string ListField = "recordIndexes";
    /// <summary>The game index's field set (true) when a records index could not be written: the next start builds them again.</summary>
    public const string IncompleteField = "recordIndexesIncomplete";

    /// <summary>The database files with records: every file with an "items" list of entities (NameInDatabase), but the
    /// flow nodes and the underscore files.</summary>
    public static bool IsRecordFile(string name) =>
        !name.StartsWith("Flow", StringComparison.Ordinal) && !name.StartsWith("_", StringComparison.Ordinal) && !name.Contains("__", StringComparison.Ordinal);

    /// <summary>What the game declares about its fields: per file, path → kind (rule, lua, variable, variables, text,
    /// image, ref:File, refs:File); and the values of its enums by name. Null parts are read from the values instead.</summary>
    public sealed class Hints
    {
        public Dictionary<string, Dictionary<string, string>> Fields = new(StringComparer.Ordinal);
        public Dictionary<string, string[]> Enums = new(StringComparer.Ordinal);
    }

    /// <summary>Fields the game keeps as the name of one of its enums (it parses them when it reads the record):
    /// the last parts of their paths, and the enum.</summary>
    public static readonly (string path, string enumName)[] EnumFields =
    {
        ("AnalyticsEventProperties.ExecutionMethodString", "AnalyticsEventExecutionMethod"),
        ("CharacterCustomizationTypeProperties.CustomizationTypeString", "CharacterCustomizationType"),
        ("ConversationProperties.TypeString", "ConversationType"),
        ("GraphPanelProperties.GraphFunctionalityTypeString", "GraphFunctionalityType"),
        ("DecreeProperties.DecreeCategoryString", "DecreeCategoryType"),
        ("MapTokenProperties.Type", "TokenType"),
        ("ReportProperties.TypeString", "ReportType"),
        ("SituationProperties.SituationSeverityString", "SituationSeverityType"),
        ("StoryPackConfigurationProperties.StoryPackType", "StoryPackType"),
        ("TokenStatusEffectProperties.ImageColorString", "TokenStatusImageColor"),
        ("OverviewCategoryProperties.OverviewCategoryString", "OverviewCategoryType"),
    };

    /// <summary>Fields the game does not mark but the editor should know: references by name, dialogue ids, colours.</summary>
    static readonly (string suffix, string kind)[] KnownFields =
    {
        ("StoryPacks", "packs"), ("TagsProperties.Tags", "string"),
        ("ConversationProperties.Dialogue", "flow"), ("NarrationProperties.Dialogue", "flow"),
        ("StoryPackConfigurationProperties.PrologueConversation", "ref:ConversationData"),
        ("StoryPackConfigurationProperties.EpilogueConversation", "ref:ConversationData"),
        ("CharacterCustomizationPanelProperties.ConversationOnFinish", "ref:ConversationData"),
        ("CharacterCustomizationPanelProperties.PagedDecisionPanelOnFinish", "ref:PagedDecisionPanelData"),
        ("CompositionPageProperties.CurrentComposition", "ref:CompositionData"),
        ("ColourHexCode", "color"), ("FactionColourHexCode", "color"),
    };

    sealed class Shape
    {
        public bool Str, Int, Num, Bool, Arr, Obj, ArrObj, ArrStr, ArrNum;
        public HashSet<string> Values = new(StringComparer.Ordinal);
        public int Count;
    }

    /// <summary>One file text per story pack that has records of its own (pack name → JSON).</summary>
    public static Dictionary<string, string> Build(IDatabaseTexts db, string stamp, Hints hints = null)
    {
        hints ??= new Hints();
        var packs = new List<string>();
        if (db.Has("_StoryPacks"))
        {
            using var sp = JsonDocument.Parse(db.Get("_StoryPacks"));
            if (sp.RootElement.TryGetProperty("items", out var spi) && spi.ValueKind == JsonValueKind.Array)
                foreach (var p in spi.EnumerateArray())
                    if (p.ValueKind == JsonValueKind.Object && p.TryGetProperty("NameInDatabase", out var n) && n.ValueKind == JsonValueKind.String) packs.Add(n.GetString());
        }
        var files = new List<(string file, JsonDocument doc)>();
        var names = new Dictionary<string, HashSet<string>>(StringComparer.Ordinal);   // file → its record names
        try
        {
            foreach (var name in db.Names.Where(IsRecordFile).OrderBy(n => n, StringComparer.Ordinal))
            {
                JsonDocument doc;
                try { doc = JsonDocument.Parse(db.Get(name)); } catch { continue; }
                var r = doc.RootElement;
                if (r.ValueKind != JsonValueKind.Object || !r.TryGetProperty("items", out var items) || items.ValueKind != JsonValueKind.Array
                    || !items.EnumerateArray().Any(i => i.ValueKind == JsonValueKind.Object && i.TryGetProperty("NameInDatabase", out _)))
                { doc.Dispose(); continue; }
                files.Add((name, doc));
                var set = new HashSet<string>(StringComparer.Ordinal);
                foreach (var i in items.EnumerateArray()) if (S(i, "NameInDatabase") is string nm && nm.Length > 0) set.Add(nm);
                names[name] = set;
            }

            // Types of the fields, per file, from every record of the file (not per pack: one schema for all).
            var schemas = new Dictionary<string, List<(string path, string type)>>(StringComparer.Ordinal);
            var enums = new SortedDictionary<string, SortedSet<string>>(StringComparer.Ordinal);
            foreach (var (file, doc) in files)
            {
                var shapes = new Dictionary<string, Shape>(StringComparer.Ordinal);
                var order = new List<string>();
                foreach (var i in doc.RootElement.GetProperty("items").EnumerateArray()) Walk(i, "", shapes, order);
                hints.Fields.TryGetValue(file, out var declared);
                var list = new List<(string, string)>();
                foreach (var path in order)
                {
                    var t = TypeOf(path, shapes[path], declared, names, file);
                    if (t.StartsWith("enum:", StringComparison.Ordinal))
                    {
                        var en = t[5..];
                        if (!enums.TryGetValue(en, out var vals)) enums[en] = vals = new SortedSet<string>(StringComparer.Ordinal);
                        if (hints.Enums.TryGetValue(en, out var gv)) foreach (var v in gv) vals.Add(v);
                        foreach (var v in shapes[path].Values) if (v.Length > 0) vals.Add(v);
                    }
                    list.Add((path, t));
                }
                schemas[file] = list;
            }

            // Each record once, compact; then each pack's file.
            var opts = new JsonWriterOptions { Encoder = JavaScriptEncoder.UnsafeRelaxedJsonEscaping };
            var compact = new Dictionary<string, List<(List<string> packs, string json)>>(StringComparer.Ordinal);
            foreach (var (file, doc) in files)
            {
                var l = new List<(List<string>, string)>();
                foreach (var i in doc.RootElement.GetProperty("items").EnumerateArray())
                {
                    if (i.ValueKind != JsonValueKind.Object) continue;
                    var ps = new List<string>();
                    if (i.TryGetProperty("StoryPacks", out var sp) && sp.ValueKind == JsonValueKind.Array)
                        foreach (var p in sp.EnumerateArray()) if (p.ValueKind == JsonValueKind.String && p.GetString().Length > 0) ps.Add(p.GetString());
                    using var ms = new MemoryStream();
                    using (var w = new Utf8JsonWriter(ms, opts)) i.WriteTo(w);
                    l.Add((ps, Encoding.UTF8.GetString(ms.GetBuffer(), 0, (int)ms.Length)));
                }
                compact[file] = l;
            }
            var own = new HashSet<string>(StringComparer.Ordinal);
            foreach (var l in compact.Values) foreach (var (ps, _) in l) foreach (var p in ps) own.Add(p);

            var result = new Dictionary<string, string>(StringComparer.Ordinal);
            foreach (var pack in packs.Where(own.Contains).Concat(own.Where(p => !packs.Contains(p)).OrderBy(p => p, StringComparer.Ordinal)))
            {
                var sb = new StringBuilder(1 << 20);
                sb.Append("{\"stamp\":"); JsonText.String(sb, stamp);
                sb.Append(",\"format\":").Append(Format);
                sb.Append(",\"pack\":"); JsonText.String(sb, pack);
                sb.Append(",\"enums\":{");
                bool first = true;
                foreach (var (en, vals) in enums)
                {
                    if (!first) sb.Append(','); first = false;
                    JsonText.String(sb, en); sb.Append(":[");
                    bool f2 = true;
                    foreach (var v in vals) { if (!f2) sb.Append(','); f2 = false; JsonText.String(sb, v); }
                    sb.Append(']');
                }
                sb.Append("},\"files\":[");
                first = true;
                foreach (var (file, _) in files)
                {
                    if (!first) sb.Append(','); first = false;
                    sb.Append("{\"file\":"); JsonText.String(sb, file);
                    sb.Append(",\"fields\":{");
                    bool f2 = true;
                    foreach (var (path, t) in schemas[file]) { if (!f2) sb.Append(','); f2 = false; JsonText.String(sb, path); sb.Append(':'); JsonText.String(sb, t); }
                    sb.Append("},\"records\":[");
                    f2 = true;
                    foreach (var (ps, json) in compact[file])
                    {
                        if (ps.Count > 0 && !ps.Contains(pack)) continue;
                        if (!f2) sb.Append(','); f2 = false;
                        sb.Append(json);
                    }
                    sb.Append("]}");
                }
                sb.Append("]}");
                result[pack] = sb.ToString();
            }
            return result;
        }
        finally { foreach (var (_, doc) in files) doc.Dispose(); }
    }

    /// <summary>Notes the shape of every path of a record, in the order first met.</summary>
    static void Walk(JsonElement e, string path, Dictionary<string, Shape> shapes, List<string> order)
    {
        if (path.Length > 0)
        {
            if (!shapes.TryGetValue(path, out var s)) { shapes[path] = s = new Shape(); order.Add(path); }
            s.Count++;
            switch (e.ValueKind)
            {
                case JsonValueKind.String: s.Str = true; if (s.Values.Count < 4000) s.Values.Add(e.GetString()); break;
                case JsonValueKind.Number: if (e.TryGetInt64(out _)) s.Int = true; else s.Num = true; break;
                case JsonValueKind.True: case JsonValueKind.False: s.Bool = true; break;
                case JsonValueKind.Object: s.Obj = true; break;
                case JsonValueKind.Array:
                    s.Arr = true;
                    foreach (var x in e.EnumerateArray())
                    {
                        if (x.ValueKind == JsonValueKind.Object) s.ArrObj = true;
                        else if (x.ValueKind == JsonValueKind.String) { s.ArrStr = true; if (s.Values.Count < 4000) s.Values.Add(x.GetString()); }
                        else if (x.ValueKind == JsonValueKind.Number) s.ArrNum = true;
                    }
                    break;
            }
        }
        if (e.ValueKind == JsonValueKind.Object)
            foreach (var p in e.EnumerateObject()) Walk(p.Value, path.Length == 0 ? p.Name : path + "." + p.Name, shapes, order);
        else if (e.ValueKind == JsonValueKind.Array && path.Length > 0)
            foreach (var x in e.EnumerateArray()) if (x.ValueKind == JsonValueKind.Object) Walk(x, path + ".*", shapes, order);
    }

    static string Last(string path) => path[(path.LastIndexOf('.') + 1)..];
    static bool EndsWithPath(string path, string suffix) =>
        path == suffix || path.EndsWith("." + suffix, StringComparison.Ordinal);

    static string TypeOf(string path, Shape s, Dictionary<string, string> declared, Dictionary<string, HashSet<string>> names, string file)
    {
        if (s.Obj && !s.Str && !s.Arr) return "object";
        if (s.Arr && !s.Str && !s.Obj)
        {
            if (s.ArrObj) return "list";
            foreach (var (suffix, kind) in KnownFields) if (EndsWithPath(path, suffix)) return kind;
            if (declared != null && declared.TryGetValue(path, out var dl) && (dl.StartsWith("refs:", StringComparison.Ordinal) || dl is "variables" or "list" or "numbers")) return dl;
            // A list of names the game doesn't mark: a list of references when every name is one file's.
            if (s.ArrNum && !s.ArrStr) return "numbers";
            var target = RefTarget(s, names, file);
            return target != null ? "refs:" + target : "strings";
        }
        if (s.Bool && !s.Str && !s.Int && !s.Num) return "bool";
        if ((s.Int || s.Num) && !s.Str && !s.Bool) return s.Num ? "number" : "int";
        if (!s.Str) return s.Arr ? "strings" : "string";
        foreach (var (p, en) in EnumFields) if (EndsWithPath(path, p)) return "enum:" + en;
        foreach (var (suffix, kind) in KnownFields) if (EndsWithPath(path, suffix)) return kind;
        if (declared != null && declared.TryGetValue(path, out var d)) return d;
        if (path is "Id" or "NameInDatabase" or "Path" or "Notes") return "string";
        // Not declared (the runtime could not read the game's marks, or MergeTest): from the name and the values.
        var last = Last(path);
        if (last.EndsWith("Condition", StringComparison.Ordinal) || last.StartsWith("IsEnabled", StringComparison.Ordinal) && last != "IsEnabledVariable") return "rule";
        if (last.Contains("Instruction", StringComparison.Ordinal) || last is "SignVariables" or "VetoVariables" or "OnDecreeEnact") return "lua";
        if (last.EndsWith("Variable", StringComparison.Ordinal)) return "variable";
        if (last.Contains("Image", StringComparison.Ordinal) || last == "Texture") return "image";
        var t = RefTarget(s, names, file);
        if (t != null) return "ref:" + t;
        if (last is "Title" or "Subtitle" or "Description" or "Text" or "HubTitle" or "HubDescription" or "CostText" or "CharacterName" or "CharacterTitle") return "text";
        return "string";
    }

    /// <summary>The file whose record names every (non-empty) value is, when there is exactly one such file.</summary>
    static string RefTarget(Shape s, Dictionary<string, HashSet<string>> names, string self)
    {
        var vals = s.Values.Where(v => v.Length > 0).ToList();
        if (vals.Count == 0) return null;
        string found = null;
        foreach (var (file, set) in names)
        {
            if (!vals.All(set.Contains)) continue;
            if (found != null) return null;
            found = file;
        }
        return found;
    }

    /// <summary>Writes each pack's index into <paramref name="dir"/> (pack → text); <c>complete</c> is false when one
    /// could not be written (the names are then only the files written).</summary>
    public static (List<string> names, bool complete) Write(IEnumerable<KeyValuePair<string, string>> files, string dir, Action<string> warn)
    {
        var names = new List<string>(); bool complete = true;
        foreach (var (pack, text) in files)
        {
            var name = FilePrefix + pack + ".json";
            try { Files.WriteAtomic(Path.Combine(dir, name), text); }
            catch (Exception e) { complete = false; warn?.Invoke($"Records index {name} could not be written: {e.Message}"); continue; }
            names.Add(name);
        }
        return (names, complete);
    }

    /// <summary>The records indexes a game index lists are current: listed, complete, and each file there with this stamp.</summary>
    public static bool Fresh(JsonElement index, string stamp, string dir)
    {
        if (index.ValueKind != JsonValueKind.Object) return false;
        if (index.TryGetProperty(IncompleteField, out var inc) && inc.ValueKind != JsonValueKind.False) return false;
        if (!index.TryGetProperty(ListField, out var list) || list.ValueKind != JsonValueKind.Array || list.GetArrayLength() == 0) return false;
        var sb = new StringBuilder("{\"stamp\":"); JsonText.String(sb, stamp);
        var want = sb.ToString();
        foreach (var f in list.EnumerateArray())
        {
            if (f.ValueKind != JsonValueKind.String || string.IsNullOrEmpty(f.GetString())) return false;
            var path = Path.Combine(dir, f.GetString());
            if (!File.Exists(path)) return false;
            var head = new char[want.Length + 64];
            using var r = new StreamReader(path);
            var n = r.ReadBlock(head, 0, head.Length);
            if (!new string(head, 0, n).StartsWith(want, StringComparison.Ordinal)) return false;
        }
        return true;
    }

    static string S(JsonElement e, string name) =>
        e.ValueKind == JsonValueKind.Object && e.TryGetProperty(name, out var v) && v.ValueKind == JsonValueKind.String ? v.GetString() : null;
}
