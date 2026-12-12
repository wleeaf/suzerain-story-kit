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
        // Story packs each mod's conversations belong to, for the response speaker check.
        var modPacks = new Dictionary<string, HashSet<string>>();
        foreach (var rec in merges)
            if (rec.File is "ConversationData" or "NarrationData")
                foreach (var item in rec.Items)
                    if (item.TryGetProperty("StoryPacks", out var sp) && sp.ValueKind == JsonValueKind.Array)
                        foreach (var p in sp.EnumerateArray())
                            (modPacks.TryGetValue(rec.ModId, out var set) ? set : modPacks[rec.ModId] = new()).Add(p.GetString());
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
            // A response must be spoken by a player character of the conversation's story pack: with another pack's
            // player (Sordland's "Player" in Rizia, say) the game never makes the menu clickable.
            if (rec.File == "FlowDialogueFragmentData" && modPacks.TryGetValue(rec.ModId, out var packs))
                foreach (var item in rec.Items)
                    if (item.TryGetProperty("MenuText", out var mt) && mt.ValueKind == JsonValueKind.String && mt.GetString().Length > 0
                        && item.TryGetProperty("Speaker", out var spk) && spk.ValueKind == JsonValueKind.String)
                    {
                        var ch = entities.GetById(spk.GetString())?.TryCast<CharacterData>();
                        var chPacks = new List<string>();
                        if (ch?.StoryPacks != null) foreach (var p in ch.StoryPacks) chPacks.Add(p);
                        if (ch == null) badExpr.Add($"response '{mt.GetString()}' has no known speaker");
                        else if (chPacks.Count > 0 && !chPacks.Any(packs.Contains))
                            badExpr.Add($"response '{mt.GetString()}' is spoken by {ch.NameInDatabase} ({string.Join(", ", chPacks)}), not a character of {string.Join(", ", packs)}");
                    }
            // Fragments placed in the turn schedule must be in the live schedule and be real story fragments.
            if (rec.File == "_GameFlow")
                foreach (var item in rec.Items)
                    if (item.TryGetProperty("$steps", out var ops) && ops.ValueKind == JsonValueKind.Array)
                        foreach (var op in ops.EnumerateArray())
                            if (op.TryGetProperty("add", out var add))
                                foreach (var nm in add.ValueKind == JsonValueKind.Array ? add.EnumerateArray().Select(x => x.GetString()) : new[] { add.GetString() })
                                {
                                    if (!InSchedule(nm)) badExpr.Add($"'{nm}' is not in the live turn schedule");
                                    if (entities.GetByNameInDatabase(nm) == null) badExpr.Add($"'{nm}' is not a story fragment the game knows");
                                }
            var modDialogues = rec.File == "FlowDialogueData"
                ? rec.Items.Select(i => i.TryGetProperty("Id", out var d) ? d.GetString() : null).Where(d => d != null)
                    .Select(id => KeysOf(dialogues, id)).ToList()
                : null;
            // A conversation finds its dialogue by ConversationProperties.Dialogue; check that key resolves.
            if (rec.File == "ConversationData")
                foreach (var item in rec.Items)
                    if (item.TryGetProperty("ConversationProperties", out var cp) && cp.TryGetProperty("Dialogue", out var dk)
                        && dk.ValueKind == JsonValueKind.String && !dialogues.ContainsKey(dk.GetString()))
                        badExpr.Add($"dialogue '{dk.GetString()}' is not a dialogue key");
            var line = $"{rec.ModId} → {rec.File}: {found}/{rec.Items.Count} in the running game";
            if (lost.Count > 0) line += $"; missing {string.Join(", ", lost.Take(8))}";
            if (badExpr.Count > 0) line += $"; {badExpr.Count} problem(s): {string.Join(" | ", badExpr.Take(3))}";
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

    static bool InSchedule(string name)
    {
        foreach (var flow in VeinsRuntimeManager.GameFlows)
            foreach (var turn in flow.Turns)
                foreach (var step in turn.Steps)
                    if (step.Fragments.Contains(name)) return true;
        return false;
    }

    static string KeysOf(Il2CppSystem.Collections.Generic.Dictionary<string, FlowDialogueData> dialogues, string id)
    {
        var keys = new List<string>();
        foreach (var kv in dialogues) if (kv.Value != null && kv.Value.Id == id) keys.Add(kv.Key);
        return keys.Count > 0 ? string.Join(" = ", keys) : $"(not indexed: {id})";
    }
}
