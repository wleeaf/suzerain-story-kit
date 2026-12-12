using System.Text.Json;
using MelonLoader;

namespace ModKit.Runtime;

/// <summary>Applies every mod's data files to the game's in-memory database texts.</summary>
public static class DatabaseMerger
{
    public static List<MergeRecord> Apply(Il2CppSystem.Collections.Generic.Dictionary<string, string> db, List<StoryMod> mods, MelonLogger.Instance log)
    {
        var records = new List<MergeRecord>();
        foreach (var mod in mods)
        foreach (var (file, path) in mod.DataFiles.OrderBy(p => p.Key, StringComparer.Ordinal))
        {
            var rec = new MergeRecord { ModId = mod.Id, File = file };
            try
            {
                if (!db.ContainsKey(file))
                {
                    log.Warning($"{mod.Id}: the game has no database file '{file}'; data/{file}.json skipped.");
                    continue;
                }
                // The document must outlive the record's JsonElements, so it is not disposed.
                var doc = JsonDocument.Parse(File.ReadAllText(path), new JsonDocumentOptions { CommentHandling = JsonCommentHandling.Skip, AllowTrailingCommas = true });
                db[file] = JsonMerge.Merge(db[file], doc.RootElement, rec);
                records.Add(rec);
                log.Msg(rec.ToString());
            }
            catch (Exception e) { log.Error($"{mod.Id}: data/{file}.json not merged: {e.Message}"); }
        }
        return records;
    }
}
