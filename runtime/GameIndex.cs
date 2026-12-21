using System.Text.Json;
using System.Text.Json.Nodes;
using Il2Cpp;

namespace ModKit.Runtime;

/// <summary>
/// Writes StoryMods/game-index.json: what a mod editor needs to know about the player's own copy of the game
/// (story packs, characters, variables, enums, the turn schedule, every entity's name and title, the Lua functions).
/// Built from the vanilla database just before mods are merged, so it never contains mod content. Rewritten when the
/// game version or the runtime changes. Nothing here leaves the player's computer.
/// Next to it go the dialogue indexes, one per story pack (<see cref="DialogueIndex"/>), with the same stamp; the game
/// index lists them under "dialogueIndexes". And the records indexes (<see cref="RecordsIndex"/>), one per story pack, under
/// "recordIndexes".
/// </summary>
public static class GameIndex
{
    static JsonObject _pending;
    static string IndexPath => Path.Combine(Plugin.ModsDir, "game-index.json");
    // 4: character, statVariable, logo and panel on the entities that have them; 5: dialogueIndexes; 6: kind (map places),
    // image and color (place statuses), topic and category (codex), every/resets/calls (conditional instructions),
    // epilogue (story pack details), segments (summaries); the epilogue in the dialogue indexes; 7: audio (the music and
    // sounds the game's scenes play); 8: rows (a conditional instruction's rules and changes); 10: recordIndexes (the
    // records indexes, RecordsIndex)
    const int IndexFormat = 10;
    /// <summary>The dialogue indexes' own format, raised only when they change: a new field of the game index alone then
    /// rewrites only the game index. Building the dialogue indexes holds the whole dialogue database while the game
    /// loads, its busiest moment for memory, so they are not rebuilt without need. 9: the texts of the game's panels, map
    /// and top bar among the entities (DialogueIndex.EntityFields); 10: each story's prologue ("$prologue:&lt;pack&gt;"); 11: a line's stage directions in its fingerprint;
    /// 12: where a box's starts stand ("pos"), as a menu's answers.</summary>
    const int DialogueFormat = 12;
    /// <summary>Changes when the game, its database or the runtime changes. The database version catches a data
    /// update that keeps the game's version number.</summary>
    static string StampOf(Il2CppSystem.Collections.Generic.Dictionary<string, string> db)
    {
        string dbVersion = "?";
        try { if (db.ContainsKey("database_version")) dbVersion = db["database_version"]?.Trim() ?? "?"; } catch { }
        return $"{UnityEngine.Application.version}|db {dbVersion}|runtime {Plugin.Version}|index {IndexFormat}";
    }
    /// <summary>The dialogue indexes' stamp: the game index's, with their own format. The editor compares the two
    /// without the format.</summary>
    static string DialogueStampOf(string stamp) => stamp[..stamp.LastIndexOf("|index ", StringComparison.Ordinal)] + $"|index {DialogueFormat}";
    /// <summary>The records indexes' stamp (<see cref="RecordsIndex"/>): the game index's, with their own format.</summary>
    static string RecordsStampOf(string stamp) => stamp[..stamp.LastIndexOf("|index ", StringComparison.Ordinal)] + $"|index {RecordsIndex.Format}";

    static readonly string[] Skip = { "_Barks" };

    /// <summary>Called before the merge, with the game's own database texts.</summary>
    public static void Collect(Il2CppSystem.Collections.Generic.Dictionary<string, string> db, IKitLog log)
    {
        var stamp = StampOf(db);
        var dxStamp = DialogueStampOf(stamp);
        var rxStamp = RecordsStampOf(stamp);
        JsonArray keptDialogue = null, keptRecords = null;
        if (File.Exists(IndexPath))
        {
            try
            {
                using var old = JsonDocument.Parse(File.ReadAllText(IndexPath));
                var o = old.RootElement;
                bool dxFresh = o.ValueKind == JsonValueKind.Object && DialogueIndex.Fresh(o, dxStamp, Plugin.ModsDir);
                bool rxFresh = o.ValueKind == JsonValueKind.Object && RecordsIndex.Fresh(o, rxStamp, Plugin.ModsDir);
                if (dxFresh && rxFresh && o.TryGetProperty("stamp", out var st) && st.ValueKind == JsonValueKind.String && st.GetString() == stamp) return;
                if (dxFresh) keptDialogue = JsonNode.Parse(o.GetProperty("dialogueIndexes").GetRawText()) as JsonArray;
                if (rxFresh) keptRecords = JsonNode.Parse(o.GetProperty(RecordsIndex.ListField).GetRawText()) as JsonArray;
            }
            catch { keptDialogue = null; keptRecords = null; }
        }
        var sw = System.Diagnostics.Stopwatch.StartNew();
        var written = new JsonArray();
        JsonObject audio = null;
        // False when a dialogue index could not be built, written or (kept) read: the game index then lists only the
        // files that are there and says it is incomplete, so the next start builds them all again (DialogueIndex.Fresh).
        bool dialogueComplete = false;
        try
        {
            var texts = new List<string>();
            if (keptDialogue != null)
            {
                // The game index changed format but the dialogue indexes did not: keep them, and read the audio from them.
                foreach (var f in keptDialogue) { var name = f.GetValue<string>(); texts.Add(File.ReadAllText(Path.Combine(Plugin.ModsDir, name))); written.Add(name); }
                dialogueComplete = true;
                log.Msg($"Dialogue index kept for {written.Count} stor{(written.Count == 1 ? "y" : "ies")} (still current).");
            }
            else
            {
                var (files, built, complete) = DialogueIndex.Write(DialogueIndex.Build(new GameDatabaseTexts(db), dxStamp), Plugin.ModsDir, log.Warning);
                foreach (var name in files) written.Add(name);
                texts.AddRange(built);
                dialogueComplete = complete;
            }
            // The music and sounds the game's scenes play, for the editor's cue pickers (from every story's dialogue).
            var (music, sounds) = DialogueIndex.Audio(texts);
            audio = new JsonObject { ["music"] = new JsonArray(music.Select(x => (JsonNode)x).ToArray()), ["sounds"] = new JsonArray(sounds.Select(x => (JsonNode)x).ToArray()) };
            if (keptDialogue == null) log.Msg($"Dialogue index written for {written.Count} stor{(written.Count == 1 ? "y" : "ies")} in {sw.ElapsedMilliseconds} ms" +
                (dialogueComplete ? "." : "; not all could be written, so they are built again at the next start."));
        }
        catch (Exception e) { dialogueComplete = false; log.Warning("Dialogue index failed: " + e.Message + " (built again at the next start)"); }
        // Every record of the game, per story pack, for the editor's "Game record" type (RecordsIndex).
        var records = new JsonArray();
        bool recordsComplete = false;
        if (keptRecords != null) { foreach (var f in keptRecords) records.Add(f.GetValue<string>()); recordsComplete = true; }
        else
        {
            try
            {
                var rsw = System.Diagnostics.Stopwatch.StartNew();
                var gdb = new GameDatabaseTexts(db);
                var hints = RecordsHints.Read(gdb.Names.Where(RecordsIndex.IsRecordFile), log.Warning);
                var (rfiles, rcomplete) = RecordsIndex.Write(RecordsIndex.Build(gdb, rxStamp, hints), Plugin.ModsDir, log.Warning);
                foreach (var n in rfiles) records.Add(n);
                recordsComplete = rcomplete && rfiles.Count > 0;
                log.Msg($"Records index written for {rfiles.Count} stor{(rfiles.Count == 1 ? "y" : "ies")} in {rsw.ElapsedMilliseconds} ms ({hints.Fields.Count} record types read from the game's classes).");
            }
            catch (Exception e) { recordsComplete = false; log.Warning("Records index failed: " + e.Message + " (built again at the next start)"); }
        }
        var root = new JsonObject { ["stamp"] = stamp, ["gameVersion"] = UnityEngine.Application.version, ["format"] = IndexFormat };
        var entities = new JsonObject();
        var names = new List<string>();
        foreach (var kv in db) names.Add(kv.Key);
        foreach (var name in names.OrderBy(n => n, StringComparer.Ordinal))
        {
            if (name.StartsWith("Flow", StringComparison.Ordinal) || Skip.Contains(name)) continue;
            JsonDocument doc;
            try { doc = JsonDocument.Parse(db[name]); } catch { continue; }
            using (doc)
            {
                var r = doc.RootElement;
                if (r.ValueKind != JsonValueKind.Object || !r.TryGetProperty("items", out var items) || items.ValueKind != JsonValueKind.Array) continue;
                switch (name)
                {
                    case "_Variables":
                        root["variables"] = Map(items, i => new JsonObject { ["name"] = S(i, "name"), ["type"] = S(i, "type"), ["enum"] = S(i, "enumName"), ["value"] = S(i, "value"), ["description"] = S(i, "description") });
                        break;
                    case "_Enums":
                    case "_StoryPacks":
                    case "_GameFlow":
                        root[name.TrimStart('_').ToLowerInvariant()] = JsonNode.Parse(items.GetRawText());
                        if (name == "_StoryPacks" && r.TryGetProperty("settings", out var set)) root["storyPackSettings"] = JsonNode.Parse(set.GetRawText());
                        break;
                    default:
                        if (name.StartsWith("_", StringComparison.Ordinal)) break;
                        entities[name] = Map(items, Entity);
                        break;
                }
            }
        }
        // Names of the top-level flow containers (story pack roots), so new dialogues can be placed under them.
        var top = new JsonArray();
        try
        {
            if (db.ContainsKey("FlowFragmentData"))
            {
                using var ff = JsonDocument.Parse(db["FlowFragmentData"]);
                var ids = new Dictionary<string, (string name, string parent)>(StringComparer.Ordinal);
                if (ff.RootElement.ValueKind == JsonValueKind.Object && ff.RootElement.TryGetProperty("items", out var fitems) && fitems.ValueKind == JsonValueKind.Array)
                    foreach (var i in fitems.EnumerateArray())
                        if (i.ValueKind == JsonValueKind.Object && S(i, "Id") is string fid) ids[fid] = (S(i, "DisplayName"), S(i, "Parent"));
                foreach (var (id, v) in ids.OrderBy(x => x.Key, StringComparer.Ordinal))
                    if (v.parent != null && ids.TryGetValue(v.parent, out var p) && p.name == "root")
                        top.Add(new JsonObject { ["id"] = id, ["name"] = v.name });
            }
        }
        catch (Exception e) { log.Warning("Game index: flow roots unavailable: " + e.Message); }
        root["flowRoots"] = top;
        root["dialogueIndexes"] = written;
        if (!dialogueComplete) root[DialogueIndex.IncompleteField] = true;
        root[RecordsIndex.ListField] = records;
        if (!recordsComplete) root[RecordsIndex.IncompleteField] = true;
        if (audio != null) root["audio"] = audio;
        root["entities"] = entities;
        _pending = root;
        log.Msg($"Game index collected in {sw.ElapsedMilliseconds} ms ({entities.Count} entity types).");
    }

    /// <summary>Called after the game registered its Lua functions; adds them and writes the file.</summary>
    public static void Finish(IKitLog log)
    {
        if (_pending == null) return;
        var fns = new JsonArray();
        try
        {
            foreach (var f in FunctionRegistry.GetAllLuaFunctions())
            {
                var ps = new JsonArray();
                for (int i = 0; i < f.parameterNames.Count; i++)
                    ps.Add(new JsonObject { ["name"] = f.parameterNames[i], ["type"] = i < f.parameterTypes.Count ? f.parameterTypes[i] : "" });
                fns.Add(new JsonObject { ["name"] = f.functionName, ["params"] = ps, ["returns"] = f.returnType });
            }
        }
        catch (Exception e) { log.Warning("Lua function list unavailable: " + e.Message); }
        // The game's own exporter knows parameter names and types; prefer its output when it works.
        var tmp = Path.Combine(Path.GetDirectoryName(IndexPath), ".lua-functions.tmp.json");
        try
        {
            FunctionRegistry.ExportToJson(tmp);
            if (File.Exists(tmp))
            {
                var exported = JsonNode.Parse(File.ReadAllText(tmp)) as JsonArray;
                if (exported != null && exported.Count > 0)
                {
                    var list = new JsonArray();
                    foreach (var f in exported)
                    {
                        if (f is not JsonObject) continue;
                        var names = f["parameterNames"] as JsonArray;
                        var types = f["parameterTypes"] as JsonArray;
                        var ps = new JsonArray();
                        for (int i = 0; i < (names?.Count ?? 0); i++)
                            ps.Add(new JsonObject { ["name"] = names[i]?.GetValue<string>(), ["type"] = i < (types?.Count ?? 0) ? types[i]?.GetValue<string>() : "" });
                        list.Add(new JsonObject { ["name"] = f["functionName"]?.GetValue<string>(), ["params"] = ps, ["returns"] = f["returnType"]?.GetValue<string>() });
                    }
                    fns = list;
                }
            }
        }
        catch (Exception e) { log.Warning("Lua function export unavailable: " + e.Message); }
        finally { try { if (File.Exists(tmp)) File.Delete(tmp); } catch { } }
        _pending["luaFunctions"] = fns;
        var text = _pending.ToJsonString(Files.Json);
        _pending = null;
        Files.WriteAtomic(IndexPath, text);
        log.Msg($"Game index written to {IndexPath} ({fns.Count} Lua functions).");
    }

    static JsonArray Map(JsonElement items, Func<JsonElement, JsonObject> f)
    {
        var a = new JsonArray();
        foreach (var i in items.EnumerateArray()) if (i.ValueKind == JsonValueKind.Object) a.Add(f(i));
        return a;
    }

    /// <summary>Id, name, packs, path, and a title from the first property group that has one.</summary>
    static JsonObject Entity(JsonElement i)
    {
        var o = new JsonObject { ["id"] = S(i, "Id"), ["name"] = S(i, "NameInDatabase") };
        if (i.TryGetProperty("StoryPacks", out var sp) && sp.ValueKind == JsonValueKind.Array && sp.GetArrayLength() > 0)
            o["packs"] = JsonNode.Parse(sp.GetRawText());
        var path = S(i, "Path"); if (!string.IsNullOrEmpty(path)) o["path"] = path;
        if (i.TryGetProperty("IsWIP", out var wip) && wip.ValueKind == JsonValueKind.True) o["wip"] = true;
        foreach (var p in i.EnumerateObject())
        {
            if (p.Value.ValueKind != JsonValueKind.Object || !p.Name.EndsWith("Properties", StringComparison.Ordinal)) continue;
            foreach (var key in new[] { "Title", "CharacterName", "HubWarFragmentTitle", "Name" })
                if (o["title"] == null && p.Value.TryGetProperty(key, out var t) && t.ValueKind == JsonValueKind.String && t.GetString().Length > 0)
                    o["title"] = t.GetString();
            if (p.Name == "CharacterProperties")
            {
                o["characterTitle"] = S(p.Value, "CharacterTitle");
                o["portrait"] = S(p.Value, "PortraitImagePath");
                if (p.Value.TryGetProperty("IsPlayer", out var ip) && ip.ValueKind == JsonValueKind.True) o["player"] = true;
            }
            if (p.Name == "AssignedTokenProperties") o["token"] = S(p.Value, "AssignedToken");
            if (p.Name == "ConversationProperties" || p.Name == "NarrationProperties") o["dialogue"] = S(p.Value, "Dialogue");
            // What the editor's content forms need besides names and titles (index format 4).
            if (p.Name == "DecreeApprovalCharacterProperties") o["character"] = S(p.Value, "Character");
            if (p.Name == "HUDStatProperties") o["statVariable"] = S(p.Value, "StatVariable");
            if (p.Name == "NewsCategoryProperties") o["logo"] = S(p.Value, "NewspaperLogoImagePath");
            if (p.Name == "DecreeProperties") o["panel"] = S(p.Value, "AssignedDecreePanel");
            // Index format 6.
            if (p.Name == "MapTokenProperties") o["kind"] = S(p.Value, "Type");
            if (p.Name == "TokenStatusEffectProperties") { o["image"] = S(p.Value, "ImagePath"); o["color"] = S(p.Value, "ImageColorString"); }
            if (p.Name == "CodexEntryProperties") { o["topic"] = S(p.Value, "Topic"); o["category"] = S(p.Value, "Category"); }
            if (p.Name == "StoryPackConfigurationProperties") o["epilogue"] = S(p.Value, "EpilogueConversation");
            if (p.Name == "SummaryProperties" && p.Value.TryGetProperty("Segments", out var seg) && seg.ValueKind == JsonValueKind.Array) o["segments"] = JsonNode.Parse(seg.GetRawText());
            if (p.Name == "ConditionalInstructionProperties") Recompute(p.Value, o);
            // Index format 9: a resource line's own rule (the editor hides a game line by adding to it, and a line with
            // no rule needs another edit); the rows of a summary segment and of a compass title (rule and text), so a
            // mod's rows can be put among them.
            if (p.Name == "HUDPeriodicStatModifierProperties") o["rule"] = S(p.Value, "Condition") ?? "";
            if (p.Name == "SummarySegmentProperties") o["lines"] = Lines(p.Value, "SegmentConditions", "Text");
            if (p.Name == "CompassTitleProperties") o["lines"] = Lines(p.Value, "TitleConditions", "Text");
        }
        return o;
    }

    static readonly System.Text.RegularExpressions.Regex ResetRx = new(@"^\s*([A-Za-z_][\w.]*)\s*=\s*-?\d+(\.\d+)?\s*;?\s*$", System.Text.RegularExpressions.RegexOptions.Multiline);
    static readonly System.Text.RegularExpressions.Regex CallRx = new(@"EvaluateConditionalInstruction\(\s*""([^""]+)""\s*\)");

    /// <summary>What a conditional instruction recomputes (index format 6), so the editor can tell a stat the game works
    /// out again and again from one it only changes: "every" (fragment, step, turn, once, or "" when only called),
    /// "resets" (numbers it sets to a fixed value, in order), "calls" (instructions it runs, in order).</summary>
    static void Recompute(JsonElement p, JsonObject o)
    {
        bool T(string k) => p.TryGetProperty(k, out var v) && v.ValueKind == JsonValueKind.True;
        int N(string k) => p.TryGetProperty(k, out var v) && v.ValueKind == JsonValueKind.Number && v.TryGetInt32(out var i) ? i : -1;
        o["every"] = T("IsOneTime") ? "once" : T("CheckPerStoryFragment") ? "fragment" : T("CheckPerStep") ? "step" : T("CheckPerTurn") ? "turn"
            : N("CheckOnStepNo") >= 0 || N("CheckOnTurnNo") >= 0 ? "once" : "";
        var resets = new JsonArray(); var calls = new JsonArray();
        var seenR = new HashSet<string>(StringComparer.Ordinal); var seenC = new HashSet<string>(StringComparer.Ordinal);
        if (p.TryGetProperty("ConditionalInstructions", out var rows) && rows.ValueKind == JsonValueKind.Array)
            foreach (var r in rows.EnumerateArray())
            {
                var ins = S(r, "Instruction"); if (string.IsNullOrEmpty(ins)) continue;
                foreach (System.Text.RegularExpressions.Match m in ResetRx.Matches(ins)) if (seenR.Add(m.Groups[1].Value)) resets.Add(m.Groups[1].Value);
                foreach (System.Text.RegularExpressions.Match m in CallRx.Matches(ins)) if (seenC.Add(m.Groups[1].Value)) calls.Add(m.Groups[1].Value);
            }
        // Index format 8: the rows themselves (rule and changes), so the editor can show which rows a gate on this
        // instruction takes ("the rows whose changes mention …"). Like the dialogue index, it stays on the player's machine.
        if (p.TryGetProperty("ConditionalInstructions", out var all) && all.ValueKind == JsonValueKind.Array)
        {
            var list = new JsonArray();
            foreach (var r in all.EnumerateArray()) list.Add(new JsonObject { ["c"] = S(r, "Condition") ?? "", ["i"] = S(r, "Instruction") ?? "" });
            o["rows"] = list;
        }
        if (resets.Count > 0) o["resets"] = resets;
        if (calls.Count > 0) o["calls"] = calls;
        if (p.TryGetProperty("Priority", out var pr) && pr.ValueKind == JsonValueKind.Number && pr.TryGetInt32(out var pri) && pri != 0) o["priority"] = pri;
    }

    static JsonArray Lines(JsonElement p, string list, string text)
    {
        var a = new JsonArray();
        if (p.TryGetProperty(list, out var rows) && rows.ValueKind == JsonValueKind.Array)
            foreach (var r in rows.EnumerateArray()) a.Add(new JsonObject { ["c"] = S(r, "Condition") ?? "", ["t"] = S(r, text) ?? "" });
        return a;
    }

    static string S(JsonElement e, string name) =>
        e.TryGetProperty(name, out var v) && v.ValueKind == JsonValueKind.String ? v.GetString() : null;
}
