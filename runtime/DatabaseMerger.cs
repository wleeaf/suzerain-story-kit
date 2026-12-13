using System.Text.Json;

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
/// skipped. Everything is reported; the other mods still load.</summary>
public static class DatabaseMerger
{
    public static List<MergeRecord> Apply(IDatabaseTexts db, List<StoryMod> mods, Action<string> info, Action<string> warn)
    {
        var records = new List<MergeRecord>();
        var owners = new Dictionary<string, string>(StringComparer.Ordinal);
        var touchedFlow = new HashSet<string>(StringComparer.Ordinal);
        foreach (var mod in mods)
        {
            var before = new Dictionary<string, string>(StringComparer.Ordinal);   // file → its text before this mod
            var ownersBefore = new Dictionary<string, string>(owners, StringComparer.Ordinal);
            var mine = new List<MergeRecord>();
            string failed = null;
            foreach (var (name, path) in mod.DataFiles.OrderBy(p => p.Key, StringComparer.Ordinal))
            {
                var rec = new MergeRecord { ModId = mod.Id, File = name };
                records.Add(rec); mine.Add(rec);
                if (failed != null) { rec.Fail($"not merged: data/{failed}.json failed, so the whole mod was left out"); continue; }
                try
                {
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
                    using var doc = JsonDocument.Parse(StoryMod.ReadText(path), StoryMod.JsonOptions);
                    var text = db.Get(file);
                    var merged = JsonMerge.Merge(text, doc.RootElement, rec, owners);
                    before.TryAdd(file, text);
                    db.Set(file, merged);
                    if (file == "_GameFlow") touchedFlow.Add(file);
                    if (rec.Problems.Count > 0 || rec.NotPlaced.Count > 0 || rec.Missing.Count > 0) warn(rec.ToString()); else info(rec.ToString());
                }
                catch (Exception e)
                {
                    rec.Fail($"data/{name}.json not merged: {e.Message}");
                    warn($"{mod.Id}: {rec.Error}");
                    failed = name;
                }
            }
            if (failed != null)
            {
                foreach (var (file, text) in before) db.Set(file, text);
                owners.Clear(); foreach (var (k, v) in ownersBefore) owners[k] = v;
                foreach (var r in mine)
                {
                    if (r.Error == null) r.Fail($"rolled back: data/{failed}.json failed, so the whole mod was left out");
                    r.ModLeftOut = true;
                }
                warn($"{mod.Id}: not loaded, because data/{failed}.json could not be merged.");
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
}
