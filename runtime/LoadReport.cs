using System.Globalization;
using System.Text.Json;
using Il2Cpp;

namespace ModKit.Runtime;

/// <summary>After the game has built its runtime database, checks that every mod item arrived, and that mod
/// conditions compile. Writes StoryMods/load-report.json for tools and a summary to the log.
/// Each file entry: mod, file, items, found, missing, conditionErrors (every problem found, merge problems included,
/// so tools that only read this list still see them), added, replaced, patched, removed, notFound, dialogues,
/// placed, notPlaced, problems (merge only), notChanged ("$expect" patches left out because the game changed what they
/// edit), edits (for data/_ConversationEdits.json: id, op, conversation, anchor, applied, reason, alsoEditedBy, menus,
/// nodes), error (set when nothing of the file reached the game).
/// Folder and mod.json problems appear as a file entry "mod.json", and their mod in "mods" with loaded: false.</summary>
public static class LoadReport
{
    /// <summary>The last report's summary for the main menu's line; null until a report is made.</summary>
    public static MenuMarkerText.Summary Last;

    /// <summary>A report entry with something wrong: an error, missing items or problems.</summary>
    static bool Problems(object entry)
    {
        var t = entry.GetType();
        int Count(string f) => t.GetProperty(f)?.GetValue(entry) is System.Collections.ICollection c ? c.Count : 0;
        return t.GetProperty("error")?.GetValue(entry) != null || Count("missing") > 0 || Count("conditionErrors") > 0;
    }

    public static void Write(List<StoryMod> mods, List<MergeRecord> merges, List<ModProblem> problems, string modsDir, IKitLog log)
    {
        var report = new List<object>();
        // Folders and manifests that could not load: shown as a problem with the mod's "mod.json".
        foreach (var p in problems)
        {
            report.Add(new
            {
                mod = p.Mod, file = string.IsNullOrEmpty(p.File) ? "runtime" : p.File, items = 0, found = 0, missing = new List<string>(),
                conditionErrors = new List<string> { p.Message }, added = new List<string>(), replaced = new List<string>(), patched = new List<string>(),
                removed = new List<string>(), notFound = new List<string>(), dialogues = (List<string>)null, placed = new List<string>(),
                notPlaced = new List<string>(), problems = new List<string> { p.Message }, notChanged = new List<string>(), edits = (List<object>)null, error = p.Message,
            });
        }
        // Story packs each mod's conversations belong to, for the response speaker check.
        var modPacks = new Dictionary<string, HashSet<string>>();
        foreach (var rec in merges)
            if (rec.Error == null && rec.File is "ConversationData" or "NarrationData")
                foreach (var item in rec.Items)
                    foreach (var p in Strings(item, "StoryPacks"))
                        (modPacks.TryGetValue(rec.ModId, out var set) ? set : modPacks[rec.ModId] = new()).Add(p);
        foreach (var rec in merges)
        {
            int found = 0; var lost = new List<string>(); var badExpr = new List<string>(); List<string> modDialogues = null;
            if (rec.Error != null) badExpr.Add(rec.Error);
            else
            {
                try { Check(rec, modPacks, ref found, lost, badExpr, out modDialogues); }
                catch (Exception e) { badExpr.Add("the runtime could not check this file in the game: " + e.Message); }
            }
            badExpr.AddRange(rec.Problems);
            badExpr.AddRange(rec.NotPlaced.Select(x => (rec.File == ConversationEdits.FileName ? "edit " : "not placed: ") + x));
            badExpr.AddRange(rec.NotExpected.Select(x => "not changed: " + x));
            var line = rec.Error != null ? rec.ToString() : rec.Edits != null
                ? $"{rec.ModId} → conversation edits: {rec.Edits.Count(e => e.Applied)}/{rec.Edits.Count} applied, {found} in the running game"
                : rec.File.StartsWith("kit/", StringComparison.Ordinal) ? $"{rec.ModId} → {rec.File}: {found}/{rec.Added.Count} {Kit.Word(rec.File.Substring(4))} ready"
                : rec.File.StartsWith(Localisation.Folder + "/", StringComparison.Ordinal) ? $"{rec.ModId} → {rec.File}.json (translation)"
                : $"{rec.ModId} → {rec.File}: {found}/{rec.Items.Count} in the running game";
            if (rec.Error == null)
            {
                if (lost.Count > 0) line += $"; missing {string.Join(", ", lost.Take(8))}";
                if (badExpr.Count > 0) line += $"; {badExpr.Count} problem(s): {string.Join(" | ", badExpr.Take(3))}";
                if (modDialogues != null) line += $"; dialogue keys: {string.Join(", ", modDialogues)}";
                if (rec.Notes.Count > 0) line += $"; note: {string.Join(" | ", rec.Notes)}";
            }
            if (rec.Error != null || lost.Count > 0 || badExpr.Count > 0) log.Warning(line); else log.Msg(line);
            report.Add(new
            {
                mod = rec.ModId, file = rec.File, items = rec.Items.Count, found, missing = lost, conditionErrors = badExpr,
                added = rec.Added, replaced = rec.Replaced, patched = rec.Patched, removed = rec.Removed, notFound = rec.Missing, dialogues = modDialogues,
                placed = rec.Placed, notPlaced = rec.NotPlaced, problems = rec.Problems, notes = rec.Notes, notChanged = rec.NotExpected,
                edits = rec.Edits?.Select(e => new { id = e.Id, op = e.Op, conversation = e.Conversation, anchor = e.Anchor, applied = e.Applied, reason = e.Reason, alsoEditedBy = e.AlsoEditedBy, nodes = e.Nodes, menus = e.Menus }).ToList(),
                error = rec.Error,
            });
        }
        var modList = mods.Select(m => (object)new { m.Id, m.Name, m.Version, loaded = !merges.Any(r => r.ModId == m.Id && r.ModLeftOut) })
            .Concat(problems.Where(p => p.File == "mod.json" && !mods.Any(m => string.Equals(m.Id, p.Mod, StringComparison.OrdinalIgnoreCase)))
                .GroupBy(p => p.Mod, StringComparer.OrdinalIgnoreCase)
                .Select(g => (object)new { Id = g.Key, Name = g.Select(p => p.ModName).FirstOrDefault(n => n != null) ?? g.Key, Version = "", loaded = false,
                    needsKit = g.Select(p => p.NeedsKit).FirstOrDefault(n => n != null) }))
            .ToList();
        var off = ModSwitch.All.Where(i => !i.Now).Select(i => i.Key).ToList();
        var doc = new
        {
            runtime = Plugin.Version,
            time = DateTime.Now.ToString("s", CultureInfo.InvariantCulture),
            mods = modList,
            // Switched off by the player on the main menu's Mods page.
            off,
            files = report,
            // MelonLoader mods and BepInEx plugins in StoryMods (docs/other-mods.md).
            otherMods = ForeignMods.Status.Select(f => new
            {
                name = f.Name, version = f.Version, author = f.Author, loader = f.Kind, file = f.File, running = f.Problem == null, problem = f.Problem,
                missing = ForeignMods.MissingFor(f.File),
            }).ToList(),
        };
        var path = Path.Combine(modsDir, "load-report.json");
        // What the main menu's line says (MenuMarker): the mods, whether each loaded, how many files had problems.
        var summary = MenuMarkerText.From(mods, m => !merges.Any(r => r.ModId == m.Id && r.ModLeftOut), problems, report.Count(r => Problems(r)));
        summary.ForeignRunning = doc.otherMods.Count(f => f.running);
        summary.ForeignNotRunning = doc.otherMods.Count - summary.ForeignRunning;
        summary.Off = off.Count;
        Files.WriteAtomic(path, JsonSerializer.Serialize(doc, Files.JsonIndented));
        summary.State = MenuMarkerText.ReportState.Written;
        Last = summary;
        log.Msg("Load report written to " + path);
    }

    /// <summary>Checks one merged file against the running game.</summary>
    static void Check(MergeRecord rec, Dictionary<string, HashSet<string>> modPacks, ref int found, List<string> lost, List<string> badExpr, out List<string> modDialogues)
    {
        var nodes = VeinsRuntimeManager.AllNodes;
        var vars = VeinsRuntimeManager.Variables;
        var dialogues = VeinsRuntimeManager.DialoguesByName;
        var entities = VeinsRuntimeManager.Entities;
        modDialogues = null;
        if (rec.File == ConversationEdits.FileName)
        {
            // Applied edits: their new nodes must be in the running game, and their conditions must compile.
            foreach (var e in rec.Edits ?? new())
            {
                if (!e.Applied) continue;
                var gone = e.Nodes.Where(id => nodes == null || !nodes.ContainsKey(id)).ToList();
                if (gone.Count == 0) found++; else lost.Add($"{e.Id} ({string.Join(", ", gone.Take(3))})");
                foreach (var (id, expr) in e.Conditions)
                {
                    if (expr.Trim().Length == 0) continue;
                    try { VeinsRuntimeManager.Lua.EvalBool(expr); }
                    catch (Exception x) { badExpr.Add($"{e.Id} {id}: {x.Message.Split('\n')[0]}"); }
                }
            }
            return;
        }
        if (rec.File.StartsWith("kit/", StringComparison.Ordinal))
        {
            // A kit operation is used when the game has its OperationData (the board is built when a phase opens); a map
            // place when the game has its MapTokenData. Objectives, unit types and war maps are built when a war is set
            // up, and checked there (the log's "War:" lines).
            var type = rec.File.Substring(4);
            foreach (var name in rec.Added)
                if (type == WarKit.FileType && entities?.GetByNameInDatabase(name) == null) lost.Add($"{name} (no OperationData of that name in the running game)");
                else found++;
            return;
        }
        for (int n = 0; n < rec.Items.Count; n++)
        {
            var item = rec.Items[n]; var (field, key) = rec.ItemKeys[n];
            if (item.TryGetProperty("$remove", out var rm) && rm.ValueKind == JsonValueKind.True) continue;
            if (rec.Missing.Contains(key)) { lost.Add(key); continue; }
            bool ok = rec.File switch
            {
                "_Variables" => field != "name" || (vars != null && vars.ContainsKey(key)),
                "_GameFlow" or "_StoryPacks" or "_Enums" => true,
                _ when rec.File.StartsWith("Flow", StringComparison.Ordinal) => nodes != null && nodes.ContainsKey(key),
                _ => entities != null && (field == "Id" ? entities.GetById(key) != null : entities.GetByNameInDatabase(key) != null),
            };
            if (ok) found++; else lost.Add(key);
            if (rec.File == "FlowConditionData" && Str(item, "Expression") is string expr && expr.Length > 0)
            {
                // Note: this evaluates the condition once in the game's Lua, to see that it compiles.
                try { VeinsRuntimeManager.Lua.EvalBool(expr); }
                catch (Exception e) { badExpr.Add($"{key}: {e.Message.Split('\n')[0]}"); }
            }
        }
        // A response must be spoken by a player character of the conversation's story pack: with another pack's
        // player (Sordland's "Player" in Rizia, say) the game never makes the menu clickable. Only player lines are
        // responses: a narration event's lines by the Narrator (StoryPack_Main) carry their heading as MenuText.
        if (rec.File == "FlowDialogueFragmentData" && modPacks.TryGetValue(rec.ModId, out var packs) && entities != null)
            foreach (var item in rec.Items)
                if (Str(item, "MenuText") is string mt && mt.Length > 0 && Str(item, "Speaker") is string spk)
                {
                    var ch = entities.GetById(spk)?.TryCast<CharacterData>();
                    var chPacks = new List<string>();
                    if (ch?.StoryPacks != null) foreach (var p in ch.StoryPacks) chPacks.Add(p);
                    if (ch == null) badExpr.Add($"response '{mt}' has no known speaker");
                    else if (ch.CharacterProperties?.IsPlayer == true && chPacks.Count > 0 && !chPacks.Any(packs.Contains))
                        badExpr.Add($"response '{mt}' is spoken by {ch.NameInDatabase} ({string.Join(", ", chPacks)}), not a character of {string.Join(", ", packs)}");
                }
        // Fragments placed in the turn schedule must be in the live schedule and be real story fragments.
        if (rec.File == "_GameFlow")
            foreach (var item in rec.Items)
                if (item.TryGetProperty("$steps", out var ops) && ops.ValueKind == JsonValueKind.Array)
                    foreach (var op in ops.EnumerateArray())
                        foreach (var nm in Strings(op, "add"))
                        {
                            if (!InSchedule(nm)) badExpr.Add($"'{nm}' is not in the live turn schedule");
                            if (entities?.GetByNameInDatabase(nm) == null) badExpr.Add($"'{nm}' is not a story fragment the game knows");
                        }
        if (rec.File == "FlowDialogueData" && dialogues != null)
            modDialogues = rec.Items.Select(i => Str(i, "Id")).Where(d => d != null).Select(id => KeysOf(dialogues, id)).ToList();
        // A conversation finds its dialogue by ConversationProperties.Dialogue; check that key resolves.
        if (rec.File == "ConversationData" && dialogues != null)
            foreach (var item in rec.Items)
                if (item.ValueKind == JsonValueKind.Object && item.TryGetProperty("ConversationProperties", out var cp) && Str(cp, "Dialogue") is string dk
                    && !dialogues.ContainsKey(dk))
                    badExpr.Add($"dialogue '{dk}' is not a dialogue key");
    }

    static string Str(JsonElement e, string name) =>
        e.ValueKind == JsonValueKind.Object && e.TryGetProperty(name, out var v) && v.ValueKind == JsonValueKind.String ? v.GetString() : null;

    /// <summary>A field that is one string or a list of strings; anything else gives nothing.</summary>
    static IEnumerable<string> Strings(JsonElement e, string name)
    {
        if (e.ValueKind != JsonValueKind.Object || !e.TryGetProperty(name, out var v)) yield break;
        if (v.ValueKind == JsonValueKind.String) yield return v.GetString();
        else if (v.ValueKind == JsonValueKind.Array)
            foreach (var x in v.EnumerateArray()) if (x.ValueKind == JsonValueKind.String) yield return x.GetString();
    }

    static bool InSchedule(string name)
    {
        var flows = VeinsRuntimeManager.GameFlows;
        if (flows == null) return false;
        foreach (var flow in flows)
        {
            if (flow?.Turns == null) continue;
            foreach (var turn in flow.Turns)
            {
                if (turn?.Steps == null) continue;
                foreach (var step in turn.Steps)
                    if (step?.Fragments != null && step.Fragments.Contains(name)) return true;
            }
        }
        return false;
    }

    static string KeysOf(Il2CppSystem.Collections.Generic.Dictionary<string, FlowDialogueData> dialogues, string id)
    {
        var keys = new List<string>();
        foreach (var kv in dialogues) if (kv.Value != null && kv.Value.Id == id) keys.Add(kv.Key);
        return keys.Count > 0 ? string.Join(" = ", keys) : $"(not indexed: {id})";
    }
}
