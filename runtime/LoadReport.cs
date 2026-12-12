using System.Text.Json;
using Il2Cpp;
using MelonLoader;

namespace ModKit.Runtime;

/// <summary>After the game has built its runtime database, checks that every mod item arrived, and that mod
/// conditions compile. Writes StoryMods/load-report.json for tools and a summary to the log.</summary>
public static class LoadReport
{
    public static void Write(List<StoryMod> mods, List<MergeRecord> merges, string modsDir, MelonLogger.Instance log)
    {
        var nodes = VeinsRuntimeManager.AllNodes;
        var vars = VeinsRuntimeManager.Variables;
        var dialogues = VeinsRuntimeManager.DialoguesByName;
        var entities = VeinsRuntimeManager.Entities;
        var report = new List<object>();
        foreach (var rec in merges)
        {
            int found = 0; var lost = new List<string>(); var badExpr = new List<string>();
            for (int n = 0; n < rec.Items.Count; n++)
            {
                var item = rec.Items[n]; var (field, key) = rec.ItemKeys[n];
                if (item.TryGetProperty("$remove", out var rm) && rm.ValueKind == JsonValueKind.True) continue;
                bool ok = rec.File switch
                {
                    "_Variables" => field != "name" || vars.ContainsKey(key),
                    "_GameFlow" or "_StoryPacks" or "_Enums" => true,
                    _ when rec.File.StartsWith("Flow") => nodes.ContainsKey(key),
                    _ => field == "Id" ? entities.GetById(key) != null : entities.GetByNameInDatabase(key) != null,
                };
                if (ok) found++; else lost.Add(key);
                if (rec.File == "FlowConditionData" && item.TryGetProperty("Expression", out var ex) && ex.ValueKind == JsonValueKind.String)
                {
                    try { VeinsRuntimeManager.Lua.EvalBool(ex.GetString()); }
                    catch (Exception e) { badExpr.Add($"{key}: {e.Message.Split('\n')[0]}"); }
                }
            }
            var modDialogues = rec.File == "FlowDialogueData"
                ? rec.Items.Select(i => i.TryGetProperty("DisplayName", out var d) ? d.GetString() : null).Where(d => d != null)
                    .Select(d => FindDialoguePath(dialogues, d)).ToList()
                : null;
            var line = $"{rec.ModId} → {rec.File}: {found}/{rec.Items.Count} in the running game";
            if (lost.Count > 0) line += $"; missing {string.Join(", ", lost.Take(8))}";
            if (badExpr.Count > 0) line += $"; {badExpr.Count} condition(s) failed: {string.Join(" | ", badExpr.Take(3))}";
            if (modDialogues != null) line += $"; dialogue keys: {string.Join(", ", modDialogues)}";
            if (lost.Count > 0 || badExpr.Count > 0) log.Warning(line); else log.Msg(line);
            report.Add(new { mod = rec.ModId, file = rec.File, items = rec.Items.Count, found, missing = lost, conditionErrors = badExpr,
                added = rec.Added, replaced = rec.Replaced, patched = rec.Patched, removed = rec.Removed, notFound = rec.Missing, dialogues = modDialogues });
        }
        var doc = new { runtime = "0.1.0", time = DateTime.Now.ToString("s"), mods = mods.Select(m => new { m.Id, m.Name, m.Version }), files = report };
        var path = Path.Combine(modsDir, "load-report.json");
        File.WriteAllText(path, JsonSerializer.Serialize(doc, new JsonSerializerOptions { WriteIndented = true }));
        log.Msg("Load report written to " + path);
    }

    static string FindDialoguePath(Il2CppSystem.Collections.Generic.Dictionary<string, FlowDialogueData> dialogues, string displayName)
    {
        foreach (var kv in dialogues)
            if (kv.Key == displayName || kv.Key.EndsWith("/" + displayName)) return kv.Key;
        return $"(not indexed: {displayName})";
    }
}
