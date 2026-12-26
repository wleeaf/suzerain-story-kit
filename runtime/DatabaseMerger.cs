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
    public static List<MergeRecord> Apply(IDatabaseTexts game, List<StoryMod> mods, Action<string> info, Action<string> warn)
    {
        // Every mod works on one copy of each file, outside the game, and the game gets each changed file once at the
        // end: reading a game text copies it and writing one makes a new game string, and the dialogue file is 270 MB
        // as a string. Merging there file by file used to copy out about 4 GB and leave 2 GB of strings in the game.
        var db = new MergeDb(game);
        var records = ApplyTo(db, mods, info, warn);
        db.Flush();
        return records;
    }

    static List<MergeRecord> ApplyTo(MergeDb db, List<StoryMod> mods, Action<string> info, Action<string> warn)
    {
        var records = new List<MergeRecord>();
        var owners = new Dictionary<string, string>(StringComparer.Ordinal);
        var touchedFlow = new HashSet<string>(StringComparer.Ordinal);
        var vanilla = new Vanilla(db);
        var edits = new ConversationEdits.Shared();
        Kit.Clear();
        Localisation.Clear();
        var loaded = new List<StoryMod>();
        foreach (var mod in mods)
        {
            var before = new Dictionary<string, MergeDb.Snapshot>(StringComparer.Ordinal);   // file → its text before this mod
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
                        ConversationEdits.Apply(db, edoc.RootElement, rec, edits, (f, bytes) => { if (!db.Has(f)) db.SetUtf8(f, ConversationEdits.NoItems); vanilla.Keep(f); before.TryAdd(f, db.Save(f)); db.SetUtf8(f, bytes); });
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
                    var text = db.GetUtf8(file);
                    var merged = JsonMerge.MergeUtf8(text, doc.RootElement, rec, owners, k => vanilla.Item(file, k));
                    before.TryAdd(file, db.Save(file));
                    db.SetUtf8(file, merged);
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
                foreach (var (file, snap) in before) db.Restore(file, snap);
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
                if (mod.Images.Count > 0 || mod.GameImages.Count > 0 || mod.LangImages.Count > 0)
                {
                    var irec = new MergeRecord { ModId = mod.Id, File = "kit/images" };
                    records.Add(irec);
                    Kit.AddImages(mod, irec);
                    if (irec.Problems.Count > 0) warn(irec.ToString()); else info(irec.ToString());
                }
                if (mod.Audio.Count > 0)
                {
                    var arec = new MergeRecord { ModId = mod.Id, File = "kit/audio" };
                    records.Add(arec);
                    Kit.AddAudio(mod, arec);
                    if (arec.Problems.Count > 0) warn(arec.ToString()); else info(arec.ToString());
                }
                loaded.Add(mod);
                // Translations: a bad file is reported, the mod still loads.
                Localisation.FontFiles.AddRange(mod.Fonts);
                foreach (var (language, path) in mod.LangFiles.OrderBy(p => p.Key, StringComparer.Ordinal))
                {
                    var lrec = new MergeRecord { ModId = mod.Id, File = $"{Localisation.Folder}/{language}" };
                    records.Add(lrec);
                    try { Localisation.Read(language, StoryMod.ReadText(path), lrec); }
                    catch (Exception e) { lrec.Problems.Add($"lang/{language}.json not read: {e.Message}"); }
                    if (lrec.Problems.Count > 0) warn(lrec.ToString()); else info(lrec.ToString());
                }
                foreach (var (rec, ops) in kitOps)
                {
                    Kit.Commit(ops, rec, op => vanilla.Item("OperationData", "NameInDatabase\0" + op) != null,
                        (file, name) => db.Has(file) && vanilla.Current(file, "NameInDatabase\0" + name) != null);
                    if (rec.Problems.Count > 0) warn(rec.ToString()); else info(rec.ToString());
                }
            }
        }
        // Music and sounds the mods play by name that no loaded mod has (any mod's: one may play another's).
        foreach (var mod in loaded)
        {
            var arec = records.FirstOrDefault(r => r.ModId == mod.Id && r.File == "kit/audio");
            var fresh = arec == null;
            arec ??= new MergeRecord { ModId = mod.Id, File = "kit/audio" };
            int before = arec.Problems.Count;
            try { Kit.CheckAudioUses(mod, arec); } catch (Exception e) { arec.Problems.Add("could not check the music and sounds it plays: " + e.Message); }
            if (arec.Problems.Count == before) continue;
            if (fresh) records.Add(arec);
            warn(arec.ToString());
        }
        // The step markers GameFlowOps uses while merging are ours, not the game's; the chapters' cards are noted on the way.
        GameFlowOps.Chapters.Clear(); GameFlowOps.FirstStarts.Clear();
        foreach (var file in touchedFlow)
        {
            try { db.Set(file, GameFlowOps.StripMarkers(db.Get(file), GameFlowOps.Chapters, GameFlowOps.FirstStarts)); }
            catch (Exception e) { warn($"{file}: could not tidy the schedule markers: {e.Message}"); }
        }
        // What a player of another language sees: the translations that name a record by name, and the game's texts the
        // mods changed (their translations are not shown).
        try
        {
            var sw = System.Diagnostics.Stopwatch.StartNew();
            Localisation.Resolve((file, name) => vanilla.Current(file, "NameInDatabase\0" + name)?["Id"]?.GetValue<string>());
            foreach (var (file, game) in vanilla.Kept) if (Localisation.HasPlayerText(file)) Localisation.NoteChanges(file, game, db.GetUtf8(file));
            if (Localisation.Active) info($"Translations: {Localisation.ChangedCount} game record(s) and line(s) with texts the mods changed, noted in {sw.ElapsedMilliseconds} ms.");
        }
        catch (Exception e) { warn($"Translations: could not note the texts mods changed: {e.Message}"); }
        // Panel titles the game shows from a text of its own (the Prologue Choices heading): what the mods made them.
        try
        {
            bool touched = records.Any(r => r.File == PanelTitles.File && r.Error == null && !r.ModLeftOut);
            PanelTitles.Collect(touched ? db.Get(PanelTitles.File) : null, k => vanilla.Item(PanelTitles.File, k));
        }
        catch (Exception e) { warn($"{PanelTitles.File}: could not note the panel titles mods changed: {e.Message}"); }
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
        readonly MergeDb _db;
        /// <summary>Each file's text before the first mod changed it (the merge replaces a file's bytes, never changes
        /// them, so this is the same array, not a copy).</summary>
        readonly Dictionary<string, byte[]> _bytes = new(StringComparer.Ordinal);
        /// <summary>The key index of the last text read of each file, vanilla or current; rebuilt only when that text
        /// is another one (the scene orders look up the same files hundreds of times).</summary>
        readonly Dictionary<string, (byte[] bytes, Dictionary<string, (int s, int e)> keys)> _index = new(StringComparer.Ordinal);
        public Vanilla(MergeDb db) => _db = db;
        public void Keep(string file) { if (!_bytes.ContainsKey(file) && _db.Has(file)) _bytes[file] = _db.GetUtf8(file); }
        /// <summary>Every file a mod changed, as the game had it.</summary>
        public IEnumerable<(string file, byte[] bytes)> Kept => _bytes.Select(kv => (kv.Key, kv.Value));
        public JsonObject Item(string file, string fieldKey) => Find(file, fieldKey, vanilla: true);
        public JsonObject Current(string file, string fieldKey) => Find(file, fieldKey, vanilla: false);
        JsonObject Find(string file, string fieldKey, bool vanilla)
        {
            byte[] bytes;
            if (vanilla) { Keep(file); if (!_bytes.TryGetValue(file, out bytes)) return null; }
            else { if (!_db.Has(file)) return null; bytes = _db.GetUtf8(file); }
            var keys = Index(vanilla ? "v\0" + file : "c\0" + file, bytes, file);
            if (!keys.TryGetValue(fieldKey, out var at)) return null;
            return JsonNode.Parse(Encoding.UTF8.GetString(bytes, at.s, at.e - at.s)) as JsonObject;
        }
        Dictionary<string, (int s, int e)> Index(string slot, byte[] bytes, string file)
        {
            if (_index.TryGetValue(slot, out var ix) && ReferenceEquals(ix.bytes, bytes)) return ix.keys;
            // The current text is often still the vanilla one: share its index.
            var other = slot[0] == 'v' ? "c" + slot[1..] : "v" + slot[1..];
            if (_index.TryGetValue(other, out var ox) && ReferenceEquals(ox.bytes, bytes)) { _index[slot] = ox; return ox.keys; }
            var (_, _, elems) = JsonMerge.ScanItems(bytes, JsonMerge.KeyFieldsFor(file));
            var keys = new Dictionary<string, (int, int)>(StringComparer.Ordinal);
            foreach (var el in elems) foreach (var k in el.keys) keys.TryAdd(k, (el.start, el.end));
            _index[slot] = (bytes, keys);
            return keys;
        }
    }
}

/// <summary>
/// The merge's working copy of the game's database. Each file is read from the game once, kept as UTF-8 (what the
/// merge reads and writes; half the size of a string), and written back once, by <see cref="Flush"/>, if a mod
/// changed it. Texts are replaced, never changed in place, so a reference to an earlier text (the vanilla one, or a
/// mod's rollback point) stays what it was.
/// </summary>
public sealed class MergeDb : IDatabaseTexts
{
    readonly IDatabaseTexts _game;
    sealed class Entry { public string Text; public byte[] Utf8; public bool Changed; }
    readonly Dictionary<string, Entry> _files = new(StringComparer.Ordinal);
    List<string> _names;

    public MergeDb(IDatabaseTexts game) => _game = game;
    public IEnumerable<string> Names => _names ??= _game.Names.ToList();
    public bool Has(string file) => _files.ContainsKey(file) || _game.Has(file);
    Entry Of(string file)
    {
        if (!_files.TryGetValue(file, out var e)) _files[file] = e = new Entry { Text = _game.Get(file) };
        return e;
    }
    public string Get(string file)
    {
        var e = Of(file);
        return e.Text ??= Encoding.UTF8.GetString(e.Utf8);
    }
    /// <summary>The file as UTF-8, without a byte order mark. Callers must not change the array.</summary>
    public byte[] GetUtf8(string file)
    {
        var e = Of(file);
        if (e.Utf8 == null)
        {
            var text = e.Text.AsSpan().TrimStart('\uFEFF');
            e.Utf8 = new byte[Encoding.UTF8.GetByteCount(text)];
            Encoding.UTF8.GetBytes(text, e.Utf8);
            // Only one form of a big file is kept; the text comes back from the bytes if something asks for it.
            if (e.Text.Length > 1 << 20) e.Text = null;
        }
        return e.Utf8;
    }
    public void Set(string file, string json) { var e = Of(file); e.Text = json; e.Utf8 = null; e.Changed = true; }
    public void SetUtf8(string file, byte[] utf8)
    {
        if (!Has(file)) _files[file] = new Entry();   // a file the game reads but ships none of
        var e = Of(file);
        if (ReferenceEquals(e.Utf8, utf8)) return;   // the merge changed nothing
        e.Utf8 = utf8; e.Text = null; e.Changed = true;
    }

    public readonly record struct Snapshot(string Text, byte[] Utf8, bool Changed);
    /// <summary>The file as it is now, to go back to (references, not copies).</summary>
    public Snapshot Save(string file) { var e = Of(file); return new(e.Text, e.Utf8, e.Changed); }
    public void Restore(string file, Snapshot s) { var e = Of(file); e.Text = s.Text; e.Utf8 = s.Utf8; e.Changed = s.Changed; }

    /// <summary>Writes each changed file to the game, once, and lets go of the copies.</summary>
    public void Flush()
    {
        foreach (var (file, e) in _files)
        {
            if (e.Changed) _game.Set(file, e.Text ?? Encoding.UTF8.GetString(e.Utf8));
            e.Text = null; e.Utf8 = null;
        }
        _files.Clear();
    }

    /// <summary>A file as UTF-8 from any database: the working copy's own bytes, or encoded.</summary>
    public static byte[] Utf8Of(IDatabaseTexts db, string file) =>
        db is MergeDb m ? m.GetUtf8(file) : Encoding.UTF8.GetBytes(db.Get(file).TrimStart('\uFEFF'));
}
