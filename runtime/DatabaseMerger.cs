using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;

namespace ModKit.Runtime;

/// <summary>The game's database texts by file name (without .json): the game's own dictionary in the game, a folder
/// of extracted files in MergeTest.</summary>
public interface IDatabaseTexts
{
    IEnumerable<string> Names { get; }
    bool Has(string file);
    string Get(string file);
    void Set(string file, string json);
}

/// <summary>Applies every mod's data files to the game's in-memory database texts. Mods go in the order given
/// (<see cref="StoryMod.Discover"/> sorts them), each mod's files by name. A mod loads whole or not at all: when one
/// of its files cannot be read or merged (broken JSON, say), its other files are rolled back too, so the game never
/// gets half a mod (a conversation without its dialogue). A file for a database file the game does not have is only
/// skipped. Everything is reported; the other mods still load.
/// data/_ConversationEdits.json is not a game file: its edits (<see cref="ConversationEdits"/>) are applied to the flow
/// graph after the mod's other files are merged, as part of the same mod. Kit files (kit/*.json, see <see cref="Kit"/>)
/// are read first, in the same all-or-nothing load, and kept for the bridges once the whole mod has loaded.</summary>
public static class DatabaseMerger
{
    public static List<MergeRecord> Apply(IDatabaseTexts db, List<StoryMod> mods, Action<string> info, Action<string> warn)
    {
        var records = new List<MergeRecord>();
        var owners = new Dictionary<string, string>(StringComparer.Ordinal);
        var touchedFlow = new HashSet<string>(StringComparer.Ordinal);
        var vanilla = new Vanilla(db);
        var edits = new ConversationEdits.Shared();
        Kit.Clear();
        foreach (var mod in mods)
        {
            var before = new Dictionary<string, string>(StringComparer.Ordinal);   // file → its text before this mod
            var ownersBefore = new Dictionary<string, string>(owners, StringComparer.Ordinal);
            var mine = new List<MergeRecord>();
            string failed = null;
            // Kit files first: one that can't be read leaves the whole mod out, like a broken data file.
            var kitOps = new List<(MergeRecord rec, KitBatch batch)>();
            foreach (var (type, path) in mod.KitFiles.OrderBy(p => p.Key, StringComparer.Ordinal))
            {
                var rec = new MergeRecord { ModId = mod.Id, File = "kit/" + type };
                records.Add(rec); mine.Add(rec);
                if (failed != null) { rec.Fail($"not loaded: {failed} failed, so the whole mod was left out"); continue; }
                try { kitOps.Add((rec, Kit.Read(type, path, mod.Id, rec))); }
                catch (Exception e)
                {
                    rec.Fail($"kit/{type}.json not loaded: {e.Message}");
                    warn($"{mod.Id}: {rec.Error}");
                    failed = $"kit/{type}.json";
                }
            }
            // Conversation edits go last: they may anchor on what the mod's other files add.
            foreach (var (name, path) in mod.DataFiles.OrderBy(p => p.Key == ConversationEdits.FileName ? 1 : 0).ThenBy(p => p.Key, StringComparer.Ordinal))
            {
                var rec = new MergeRecord { ModId = mod.Id, File = name };
                records.Add(rec); mine.Add(rec);
                if (failed != null) { rec.Fail($"not merged: {failed} failed, so the whole mod was left out"); continue; }
                try
                {
                    if (name == ConversationEdits.FileName)
                    {
                        using var edoc = JsonDocument.Parse(StoryMod.ReadText(path), StoryMod.JsonOptions);
                        ConversationEdits.Apply(db, edoc.RootElement, rec, edits, (f, text) => { vanilla.Keep(f); before.TryAdd(f, db.Get(f)); db.Set(f, text); });
                        if (rec.NotPlaced.Count > 0 || rec.Problems.Count > 0) warn(rec.ToString()); else info(rec.ToString());
                        continue;
                    }
                    var file = name;
                    if (!db.Has(file))
                    {
                        // On Windows the file name's case does not matter to the player; match it the same way.
                        file = db.Names.Where(n => string.Equals(n, name, StringComparison.OrdinalIgnoreCase)).OrderBy(n => n, StringComparer.Ordinal).FirstOrDefault();
                        if (file == null)
                        {
                            rec.Fail($"the game has no database file '{name}', so data/{name}.json was skipped (check the file name)");
                            warn($"{mod.Id}: {rec.Error}");
                            continue;
                        }
                        rec.File = file;
                        rec.Problems.Add($"data/{name}.json was used for the game file {file} (file names should match its case)");
                    }
                    var raw = StoryMod.ReadText(path);
                    if (raw.Contains("\"$valueFrom\"", StringComparison.Ordinal)) raw = ValueFrom(raw, vanilla, rec);
                    using var doc = JsonDocument.Parse(raw, StoryMod.JsonOptions);
                    vanilla.Keep(file);
                    var text = db.Get(file);
                    var merged = JsonMerge.Merge(text, doc.RootElement, rec, owners, k => vanilla.Item(file, k));
                    before.TryAdd(file, text);
                    db.Set(file, merged);
                    if (file == "_GameFlow") touchedFlow.Add(file);
                    if (rec.Problems.Count > 0 || rec.NotPlaced.Count > 0 || rec.Missing.Count > 0 || rec.NotExpected.Count > 0) warn(rec.ToString()); else info(rec.ToString());
                }
                catch (Exception e)
                {
                    rec.Fail($"data/{name}.json not merged: {e.Message}");
                    warn($"{mod.Id}: {rec.Error}");
                    failed = $"data/{name}.json";
                }
            }
            if (failed != null)
            {
                foreach (var (file, text) in before) db.Set(file, text);
                owners.Clear(); foreach (var (k, v) in ownersBefore) owners[k] = v;
                foreach (var r in mine)
                {
                    if (r.Error == null) r.Fail($"rolled back: {failed} failed, so the whole mod was left out");
                    r.ModLeftOut = true;
                }
                warn($"{mod.Id}: not loaded, because {failed} could not be {(failed.StartsWith("kit/", StringComparison.Ordinal) ? "read" : "merged")}.");
            }
            else
            {
                if (mod.Images.Count > 0)
                {
                    var irec = new MergeRecord { ModId = mod.Id, File = "kit/images" };
                    records.Add(irec);
                    Kit.AddImages(mod, irec);
                    if (irec.Problems.Count > 0) warn(irec.ToString()); else info(irec.ToString());
                }
                foreach (var (rec, ops) in kitOps)
                {
                    Kit.Commit(ops, rec, op => vanilla.Item("OperationData", "NameInDatabase\0" + op) != null,
                        (file, name) => db.Has(file) && vanilla.Current(file, "NameInDatabase\0" + name) != null);
                    if (rec.Problems.Count > 0) warn(rec.ToString()); else info(rec.ToString());
                }
            }
        }
        // The step markers GameFlowOps uses while merging are ours, not the game's.
        foreach (var file in touchedFlow)
        {
            try { db.Set(file, GameFlowOps.StripMarkers(db.Get(file))); }
            catch (Exception e) { warn($"{file}: could not tidy the schedule markers: {e.Message}"); }
        }
        return records;
    }

    /// <summary>"$valueFrom": {"file", "name", "field", "expect"} on an item (a text memory item, say) sets its "value" to
    /// a field of a game item, as the game has it, so a mod never has to copy the game's text. A missing item or a
    /// fingerprint that does not match leaves the value empty and is reported.</summary>
    static string ValueFrom(string raw, Vanilla vanilla, MergeRecord rec)
    {
        var root = JsonNode.Parse(raw, documentOptions: StoryMod.JsonOptions) as JsonObject;
        if (root?["items"] is not JsonArray items) return raw;
        foreach (var it in items.OfType<JsonObject>())
        {
            if (it["$valueFrom"] is not JsonObject vf) continue;
            string S(string k) => vf[k] is JsonValue v && v.TryGetValue<string>(out var s) ? s : null;
            var (file, name, field, expect) = (S("file"), S("name"), S("field"), S("expect"));
            var who = it["name"] is JsonValue nv && nv.TryGetValue<string>(out var ns) ? ns : "an item";
            string value = "";
            var src = file != null && name != null ? vanilla.Item(file, "NameInDatabase\0" + name) ?? vanilla.Current(file, "NameInDatabase\0" + name) : null;
            var found = src != null && field != null ? JsonMerge.ValueAt(src, field) : null;
            if (src == null || field == null) rec.Problems.Add($"{who}: \"$valueFrom\" names {file}/{name}, which the game does not have; its value is empty");
            else if (found is not JsonValue fv || !fv.TryGetValue<string>(out var text)) rec.Problems.Add($"{who}: {file}/{name} has no text at {field}; its value is empty");
            else if (expect != null && Fingerprint.Text(text) != expect) rec.Problems.Add($"{who}: the game changed {file}/{name} {field} since the mod was written; its value is empty");
            else value = text;
            it["value"] = value;
            it.Remove("$valueFrom");
        }
        return root.ToJsonString(Files.Json);
    }

    /// <summary>The game's own database files as they were before any mod changed them, looked up by key.</summary>
    sealed class Vanilla
    {
        readonly IDatabaseTexts _db;
        readonly Dictionary<string, string> _texts = new(StringComparer.Ordinal);
        readonly Dictionary<string, (byte[] bytes, Dictionary<string, (int s, int e)> keys)> _index = new(StringComparer.Ordinal);
        public Vanilla(IDatabaseTexts db) => _db = db;
        /// <summary>Remembers a file's text before the first mod changes it (strings are immutable: no copy is made).</summary>
        public void Keep(string file) { if (!_texts.ContainsKey(file) && _db.Has(file)) _texts[file] = _db.Get(file); }
        public JsonObject Item(string file, string fieldKey) => Find(file, fieldKey, vanilla: true);
        public JsonObject Current(string file, string fieldKey) => Find(file, fieldKey, vanilla: false);
        JsonObject Find(string file, string fieldKey, bool vanilla)
        {
            string text;
            if (vanilla) { Keep(file); if (!_texts.TryGetValue(file, out text)) return null; }
            else { if (!_db.Has(file)) return null; text = _db.Get(file); }
            var cacheKey = (vanilla ? "v\0" : "c\0") + file;
            if (!vanilla) _index.Remove(cacheKey);
            if (!_index.TryGetValue(cacheKey, out var ix))
            {
                var bytes = Encoding.UTF8.GetBytes(text.TrimStart('\uFEFF'));
                var (_, _, elems) = JsonMerge.ScanItems(bytes, JsonMerge.KeyFieldsFor(file));
                var keys = new Dictionary<string, (int, int)>(StringComparer.Ordinal);
                foreach (var el in elems) foreach (var k in el.keys) keys.TryAdd(k, (el.start, el.end));
                _index[cacheKey] = ix = (bytes, keys);
            }
            if (!ix.keys.TryGetValue(fieldKey, out var at)) return null;
            return JsonNode.Parse(Encoding.UTF8.GetString(ix.bytes, at.s, at.e - at.s)) as JsonObject;
        }
    }
}
