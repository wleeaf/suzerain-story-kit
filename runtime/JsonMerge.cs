using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;

namespace ModKit.Runtime;

/// <summary>What one mod did to one database file.</summary>
public class MergeRecord
{
    public string ModId, File;
    /// <summary>For each item in <see cref="Items"/>: the field it was matched on, and its value.</summary>
    public List<(string field, string key)> ItemKeys = new();
    public List<string> Added = new(), Replaced = new(), Patched = new(), Removed = new(), Missing = new();
    /// <summary>Game-flow placements done and ones that could not be done.</summary>
    public List<string> Placed = new(), NotPlaced = new();
    /// <summary>Items skipped and other things the mod author should know (collisions, case mismatches, ...).</summary>
    public List<string> Problems = new();
    /// <summary>What the mod author should know that is not wrong (a main menu look another mod's replaced, ...): in the
    /// load report and the log, never counted as a problem.</summary>
    public List<string> Notes = new();
    /// <summary>Set when the whole file could not be merged; nothing of it reached the game.</summary>
    public string Error;
    /// <summary>Set on every file of a mod that was left out whole (one of its files failed).</summary>
    public bool ModLeftOut;
    /// <summary>The mod's items as merged, for the load report (written again after every load) and the playtest probe:
    /// standalone copies of the fields they read (<see cref="Kept"/>), kept for the whole session.</summary>
    public List<JsonElement> Items = new();

    /// <summary>The fields of a mod item the load report and the playtest probe read. The rest is left out: a text made
    /// of parts compiles to tens or hundreds of KB of Lua, and copies of whole items kept the mod's data in memory a
    /// second time for the whole session (170 MB more .NET heap with the Zille port's news).</summary>
    static readonly HashSet<string> KeptFields = new(StringComparer.Ordinal)
        { "Id", "id", "NameInDatabase", "name", "StoryPacks", "Expression", "MenuText", "Speaker", "$remove", "$steps", "$turns", "$andRule" };

    public static JsonElement Kept(JsonElement item)
    {
        if (item.ValueKind != JsonValueKind.Object) return item.Clone();
        var buf = new System.Buffers.ArrayBufferWriter<byte>();
        using (var w = new Utf8JsonWriter(buf))
        {
            w.WriteStartObject();
            foreach (var p in item.EnumerateObject())
            {
                if (KeptFields.Contains(p.Name)) p.WriteTo(w);
                else if (p.Name == "ConversationProperties" && p.Value.ValueKind == JsonValueKind.Object && p.Value.TryGetProperty("Dialogue", out var d))
                {
                    w.WritePropertyName(p.Name); w.WriteStartObject(); w.WritePropertyName("Dialogue"); d.WriteTo(w); w.WriteEndObject();
                }
            }
            w.WriteEndObject();
        }
        using var doc = JsonDocument.Parse(buf.WrittenMemory);
        return doc.RootElement.Clone();
    }
    /// <summary>For data/_ConversationEdits.json: what happened to each edit.</summary>
    public List<EditResult> Edits;
    /// <summary>Patches left out because a "$expect" fingerprint did not match (the key, and why).</summary>
    public List<string> NotExpected = new();

    public void Fail(string error)
    {
        Error = error;
        ItemKeys.Clear(); Items.Clear(); Added.Clear(); Replaced.Clear(); Patched.Clear(); Removed.Clear(); Missing.Clear();
        Placed.Clear(); NotPlaced.Clear(); NotExpected.Clear(); Notes.Clear(); Edits = null;
    }

    public override string ToString() =>
        Error != null ? $"{ModId} → {File}: NOT merged: {Error}" :
        $"{ModId} → {File}: +{Added.Count} added, {Replaced.Count} replaced, {Patched.Count} patched, {Removed.Count} removed" +
        (Missing.Count > 0 ? $", {Missing.Count} not found ({string.Join(", ", Missing.Take(5))})" : "") +
        (Placed.Count > 0 ? $"; placed: {string.Join("; ", Placed)}" : "") +
        (NotPlaced.Count > 0 ? $"; NOT placed: {string.Join("; ", NotPlaced)}" : "") +
        (NotExpected.Count > 0 ? $"; NOT changed (the game changed what they edit): {string.Join("; ", NotExpected.Take(5))}" : "") +
        (Problems.Count > 0 ? $"; {Problems.Count} problem(s): {string.Join(" | ", Problems.Take(5))}" : "") +
        (Notes.Count > 0 ? $"; note: {string.Join(" | ", Notes)}" : "");
}

/// <summary>
/// Merges a mod's items into a game database file without parsing the whole file into objects (the dialogue file is
/// over a hundred megabytes). Items match on the first key field the mod item has, from a list per file (see
/// KeyFieldsFor): variables and enums by name, flow nodes by Id, story packs by NameInDatabase, entities by Id or
/// NameInDatabase. A mod item replaces the game item with the same key, or is appended. "$remove": true deletes the
/// game item; "$patch": true deep-merges the mod item's fields into the game item (objects merge, everything else,
/// arrays included, replaces; "$append" adds to lists). A new item whose other key (a conversation's NameInDatabase,
/// say) is already used by another item is not added: the game would hold two items under one name.
/// Keys match exactly (case-sensitive), like the game's own lookups.
/// A patch can guard what it changes: "$expect": {"Group.Field": "fingerprint"} (see <see cref="Fingerprint.Value"/>)
/// leaves the whole patch out, and reports it, when the game's own value there (before any mod) no longer has that
/// fingerprint: the game was updated since the patch was written. When only an earlier mod changed it, the patch is
/// applied on top and the clash is reported. "$appendText" / "$prependText": {"Group.Field": "text"} add text to the end
/// or the start of a text field (after the patch's other fields), so a mod never has to copy the game's text.
/// "$andRule": {"Group.Field": "rule"} adds a rule to one of the game's rules ("only while"), see <see cref="AndRule"/>.
/// Paths are dot-separated property names; a number picks an element of a list ("Group.List.0.Field").
/// From 0.3.0 (the records layer of the editor): "$set": {"path": value} sets a value anywhere, lists included;
/// "$removeFrom": {"Group.List": {"values" | "fingerprints": [...]}} takes elements out of a list; "$append" and
/// "$insert" take dotted paths; and a new item with "$clone": "Name" starts as a copy of that item of the file (the
/// game's, as a template) with its own keys, its fields and operators applied over it, "$expect" checked against the
/// template. A "$expect" on a path through a list is not met when an earlier mod (or an earlier item of the same mod)
/// changed that list's length, moved its elements, or took an element out and put another at its place.
/// </summary>
public static class JsonMerge
{
    public static string[] KeyFieldsFor(string file) => file switch
    {
        "_Variables" or "_Enums" => new[] { "name", "id" },
        "_GameFlow" => new[] { "id", "StoryPack" },
        "_StoryPacks" => new[] { "NameInDatabase" },
        _ when file.StartsWith("Flow", StringComparison.Ordinal) => new[] { "Id" },
        _ => new[] { "Id", "NameInDatabase" },
    };

    enum Mode { Put, Patch, Remove }
    sealed class NotExpected : Exception { public NotExpected(string m) : base(m) { } }

    /// <summary>The operators that change an item the game has (with "$patch": true), or the template of "$clone".</summary>
    static readonly string[] PatchOnly = { "$steps", "$turns", "$append", "$insert", "$expect", "$appendText", "$prependText", "$andRule", "$set", "$removeFrom" };

    /// <param name="owners">Optional, shared across every mod file of one load: "file\0field\0key" → the mod that
    /// added or changed that item, so clashes between mods can name the other mod.</param>
    /// <param name="vanilla">Optional: the game's own item for a key ("field\0value"), before any mod; for "$expect".</param>
    public static string Merge(string gameJson, JsonElement modRoot, MergeRecord rec, Dictionary<string, string> owners = null, Func<string, JsonObject> vanilla = null) =>
        Encoding.UTF8.GetString(MergeUtf8(Encoding.UTF8.GetBytes(gameJson.TrimStart('﻿')), modRoot, rec, owners, vanilla));

    /// <summary><see cref="Merge"/> on the file's UTF-8 bytes (no byte order mark). Returns new bytes, or the same array
    /// when nothing changed; the array given is never changed.</summary>
    public static byte[] MergeUtf8(byte[] bytes, JsonElement modRoot, MergeRecord rec, Dictionary<string, string> owners = null, Func<string, JsonObject> vanilla = null)
    {
        var keyFields = KeyFieldsFor(rec.File);
        if (modRoot.ValueKind != JsonValueKind.Object)
            throw new FormatException($"the file must be a JSON object {{\"items\": [...]}}, not {Describe(modRoot.ValueKind)}");
        if (!modRoot.TryGetProperty("items", out var modItems) || modItems.ValueKind != JsonValueKind.Array)
            throw new FormatException("the file has no \"items\" list");

        var (contentStart, contentEnd, elems) = ScanItems(bytes, keyFields);
        var index = new Dictionary<string, int>(StringComparer.Ordinal);   // "field\0value" → element
        for (int i = 0; i < elems.Count; i++) foreach (var k in elems[i].keys) index.TryAdd(k, i);
        Dictionary<string, string> lowerIndex = null;   // built only when a key is not found, for "did you mean"
        string Similar(string fieldKey)
        {
            if (lowerIndex == null)
            {
                lowerIndex = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
                foreach (var k in index.Keys) lowerIndex.TryAdd(k, k);
            }
            return lowerIndex.TryGetValue(fieldKey, out var hit) && hit != fieldKey ? hit[(hit.IndexOf('\0') + 1)..] : null;
        }
        string Owner(string fieldKey) => owners != null && owners.TryGetValue(rec.File + "\0" + fieldKey, out var o) ? o : null;
        string Who(string fieldKey) { var o = Owner(fieldKey); return o == null ? "a game item" : o == rec.ModId ? "an item this mod added earlier" : $"an item of mod '{o}'"; }
        void Own(List<string> keys) { if (owners != null) foreach (var k in keys) owners[rec.File + "\0" + k] = rec.ModId; }
        // Lists of the game's items that a mod took elements out of or put elements into (not only at the end): "file \0
        // ~list \0 item key \0 list path" → the mod. A list that kept its length can still hold other elements at a
        // place then (one taken out, another added), which a "$expect" through that place must not miss.
        var listOwners = owners ?? new Dictionary<string, string>(StringComparer.Ordinal);
        string ListKey(string fieldKey, string path) => rec.File + "\0~list\0" + fieldKey + "\0" + path;
        Func<string, string> MovedBy(string fieldKey) => path => listOwners.TryGetValue(ListKey(fieldKey, path), out var m) ? m : null;

        var replace = new Dictionary<int, string>();   // element index → new raw json, null = removed
        var appended = new List<string>();             // null = added, then removed again
        var appendedIndex = new Dictionary<string, int>(StringComparer.Ordinal);
        int n = 0;
        foreach (var it in modItems.EnumerateArray())
        {
            n++;
            if (it.ValueKind != JsonValueKind.Object) { rec.Problems.Add($"item {n} is {Describe(it.ValueKind)}, not an object; skipped"); continue; }
            // Every key field the item has (non-empty strings); the first one is the one it is matched on.
            var keys = new List<string>();
            string keyField = null, key = null;
            foreach (var k in keyFields)
                if (it.TryGetProperty(k, out var v) && v.ValueKind == JsonValueKind.String && v.GetString().Length > 0)
                {
                    keys.Add(k + "\0" + v.GetString());
                    if (keyField == null) { keyField = k; key = v.GetString(); }
                }
            if (keyField == null) { rec.Problems.Add($"item {n} has none of {string.Join(", ", keyFields)}; skipped"); continue; }
            var fieldKey = keys[0];
            bool? remove = Flag(it, "$remove"), patch = Flag(it, "$patch");
            if (remove == null || patch == null) { rec.Problems.Add($"{key}: \"$remove\" and \"$patch\" must be true or false; skipped"); continue; }
            var mode = remove.Value ? Mode.Remove : patch.Value ? Mode.Patch : Mode.Put;
            // "$clone": a new item made from another item of the file (the game's, as a template): the template's fields,
            // then the item's own fields and operators over them, as a patch would change them.
            string cloneOf = null;
            if (it.TryGetProperty("$clone", out var cl))
            {
                if (mode != Mode.Put) rec.Problems.Add($"{key}: \"$clone\" makes a new item, so it can't go with \"$patch\" or \"$remove\"; it was ignored");
                else if (cl.ValueKind != JsonValueKind.String || cl.GetString().Length == 0) { rec.Problems.Add($"{key}: \"$clone\" must name the item to copy; skipped"); continue; }
                else cloneOf = cl.GetString();
            }
            if (mode == Mode.Put && cloneOf == null)
                foreach (var ctl in PatchOnly)
                    if (it.TryGetProperty(ctl, out _)) rec.Problems.Add($"{key}: \"{ctl}\" only works with \"$patch\": true (or \"$clone\"); it was ignored");
            // The template, as this file has it now (the game's item, changed by earlier mods or this file), and the game's own.
            string cloneBase = null; JsonObject cloneVanilla = null;
            if (cloneOf != null)
            {
                string tk = null;
                foreach (var k in keyFields) { var fk = k + "\0" + cloneOf; if (index.ContainsKey(fk) || appendedIndex.ContainsKey(fk)) { tk = fk; break; } }
                if (tk != null && index.TryGetValue(tk, out var ti))
                    cloneBase = replace.TryGetValue(ti, out var tcur) ? tcur : Encoding.UTF8.GetString(bytes, elems[ti].start, elems[ti].end - elems[ti].start);
                else if (tk != null) cloneBase = appended[appendedIndex[tk]];
                if (cloneBase == null)
                {
                    rec.Problems.Add($"{key}: \"$clone\" names '{cloneOf}', which this file does not have{(tk != null ? " any more (removed)" : "")}; not added");
                    continue;
                }
                cloneVanilla = tk != null ? vanilla?.Invoke(tk) : null;
            }
            string Made()
            {
                if (cloneBase == null) return Clean(it);
                var why = it.TryGetProperty("$expect", out _) ? Unexpected(it, key, cloneBase, cloneVanilla, null, rec) : null;
                if (why != null) throw new NotExpected($"made from '{cloneOf}', but {why}");
                // The template's own keys are not the new item's: a key the item does not give would name two items.
                var b = JsonNode.Parse(cloneBase) as JsonObject ?? throw new FormatException($"'{cloneOf}' is not an object");
                foreach (var k in keyFields) if (!it.TryGetProperty(k, out _)) b.Remove(k);
                return Patch(b.ToJsonString(Files.Json), it, rec);
            }
            try
            {
                bool done = true;
                if (index.TryGetValue(fieldKey, out var gi))
                {
                    // The item's other keys must not point at a different item (that would make two items share a name).
                    var clash = keys.Skip(1).FirstOrDefault(k => mode != Mode.Remove && index.TryGetValue(k, out var other) && other != gi);
                    if (clash != null)
                    {
                        rec.Problems.Add($"{key}: its {clash.Replace('\0', ' ')} belongs to another item ({Who(clash)}); skipped");
                        continue;
                    }
                    bool gone = replace.TryGetValue(gi, out var cur) && cur == null;
                    var prev = Owner(fieldKey);
                    // Patches compose (and $append / $steps are made to), but a whole replacement drops what an
                    // earlier mod did to the item.
                    if (prev != null && prev != rec.ModId && mode == Mode.Put)
                        rec.Problems.Add($"{key}: replaces the whole item, so the changes mod '{prev}' (loaded earlier) made to it are lost");
                    if (mode == Mode.Remove)
                    {
                        if (gone) { rec.Problems.Add($"{key}: removed twice"); done = false; }
                        else { replace[gi] = null; rec.Removed.Add(key); }
                    }
                    else if (mode == Mode.Patch)
                    {
                        if (gone) { rec.Missing.Add(key); rec.Problems.Add($"{key}: patched after this file removed it; patch ignored"); done = false; }
                        else
                        {
                            var baseJson = cur ?? Encoding.UTF8.GetString(bytes, elems[gi].start, elems[gi].end - elems[gi].start);
                            var before = cur == null ? baseJson : Encoding.UTF8.GetString(bytes, elems[gi].start, elems[gi].end - elems[gi].start);
                            var why = it.TryGetProperty("$expect", out _) ? Unexpected(it, key, baseJson, vanilla?.Invoke(fieldKey), prev != null && prev != rec.ModId ? prev : null, rec, before, MovedBy(fieldKey)) : null;
                            if (why != null) { rec.NotExpected.Add($"{key}: {why}"); done = false; }
                            else
                            {
                                var moved = new List<string>();
                                replace[gi] = Patch(baseJson, it, rec, moved); rec.Patched.Add(key);
                                foreach (var l in moved) listOwners[ListKey(fieldKey, l)] = rec.ModId;
                            }
                        }
                    }
                    else { replace[gi] = Made(); rec.Replaced.Add(key); }
                    if (done && mode != Mode.Remove) Own(keys);
                }
                else if (appendedIndex.TryGetValue(fieldKey, out var ai))
                {
                    // An item this same file added a moment ago.
                    if (mode == Mode.Remove) { appended[ai] = null; rec.Added.Remove(key); rec.Removed.Add(key); }
                    else if (appended[ai] == null) { rec.Missing.Add(key); rec.Problems.Add($"{key}: changed after this file removed it; ignored"); done = false; }
                    else if (mode == Mode.Patch)
                    {
                        var why = Unexpected(it, key, appended[ai], null, null, rec);
                        if (why != null) { rec.NotExpected.Add($"{key}: {why}"); done = false; }
                        else { appended[ai] = Patch(appended[ai], it, rec); rec.Patched.Add(key); }
                    }
                    else { appended[ai] = Made(); rec.Problems.Add($"{key} is given twice in this file; the last one is used"); }
                }
                else if (mode == Mode.Put)
                {
                    // A new item: its other keys must be new too, or the game would hold two items with one name.
                    var clash = keys.Skip(1).FirstOrDefault(k => index.ContainsKey(k) || appendedIndex.ContainsKey(k));
                    if (clash != null)
                    {
                        var (cf, cv) = (clash[..clash.IndexOf('\0')], clash[(clash.IndexOf('\0') + 1)..]);
                        rec.Problems.Add($"{key}: {cf} '{cv}' is already used by {(appendedIndex.ContainsKey(clash) ? "an item this mod added earlier" : Who(clash))}; " +
                                         $"not added. Use a different {cf}, or that item's {keyField} to replace it, or \"$patch\": true to change it.");
                        continue;
                    }
                    var sim = Similar(fieldKey);
                    if (sim != null) rec.Problems.Add($"{key}: added as new, but the game has '{sim}' (differs only in upper/lower case)");
                    var made = Made();
                    appendedIndex[fieldKey] = appended.Count;
                    foreach (var k in keys.Skip(1)) appendedIndex.TryAdd(k, appended.Count);
                    appended.Add(made); rec.Added.Add(key);
                    Own(keys);
                }
                else
                {
                    rec.Missing.Add(key);
                    var sim = Similar(fieldKey);
                    var other = keys.Skip(1).FirstOrDefault(index.ContainsKey);
                    rec.Problems.Add($"{key}: no such {keyField} to {(mode == Mode.Remove ? "remove" : "patch")}" +
                                     (sim != null ? $" (did you mean '{sim}'? names are case-sensitive)" : "") +
                                     (other != null ? $" (its {other.Replace('\0', ' ')} does exist)" : ""));
                    done = false;
                }
                rec.Items.Add(MergeRecord.Kept(it)); rec.ItemKeys.Add((keyField, key));
            }
            catch (NotExpected e) { rec.NotExpected.Add($"{key}: {e.Message}"); }
            catch (Exception e) { rec.Problems.Add($"{key}: {e.Message}; skipped"); }
        }

        if (rec.File == "HUDPeriodicStatModifierData") AlwaysCountRuleless(appended, rec);
        if (replace.Count == 0 && appended.All(a => a == null)) return bytes;
        var repl = new Dictionary<int, byte[]>(replace.Count);
        foreach (var (i, r) in replace) repl[i] = r == null ? null : Encoding.UTF8.GetBytes(r);
        return Rebuild(bytes, contentStart, contentEnd, elems, repl, appended.Where(a => a != null).Select(a => Encoding.UTF8.GetBytes(a)).ToList());
    }

    /// <summary>A top-bar line (HUDPeriodicStatModifierData) a mod adds with no rule (an empty, blank or missing
    /// Condition) gets "true": the game counts a line only while its Condition holds, and an empty one never does, so
    /// such a line was shown nowhere and never changed its number. The editor of kit 0.1.0 wrote these for a line with
    /// no "while" rule (it writes "true" since). Only the mod's new items: the game's own lines and patches of them are
    /// left as they are. One note per file says how many.</summary>
    static void AlwaysCountRuleless(List<string> appended, MergeRecord rec)
    {
        int n = 0;
        for (int i = 0; i < appended.Count; i++)
        {
            if (appended[i] == null) continue;
            if (JsonNode.Parse(appended[i]) is not JsonObject o || o["HUDPeriodicStatModifierProperties"] is not JsonObject p) continue;
            var c = p["Condition"];
            string rule = null;
            if (c is JsonValue v && v.TryGetValue<string>(out var str)) rule = str;
            else if (c != null) continue;   // not text: left for the game to refuse, as before
            if (!string.IsNullOrWhiteSpace(rule)) continue;
            p["Condition"] = "true";
            appended[i] = o.ToJsonString(Files.Json);
            n++;
        }
        if (n > 0) rec.Notes.Add($"{n} top-bar line{(n == 1 ? "" : "s")} had no rule and now always count{(n == 1 ? "s" : "")}" +
                                 " (Condition \"true\"); export the mod again from the Story Kit editor to write that into it");
    }

    /// <summary>A file's bytes with some of its items replaced (null: left out) and others added at the end, in one
    /// array of the exact size: the dialogue file is over a hundred megabytes.</summary>
    internal static byte[] Rebuild(byte[] bytes, int contentStart, int contentEnd, List<(int start, int end, List<string> keys)> elems, Dictionary<int, byte[]> replace, List<byte[]> added)
    {
        long size = contentStart + (bytes.Length - contentEnd); int count = 0;
        for (int i = 0; i < elems.Count; i++)
        {
            if (replace.TryGetValue(i, out var r)) { if (r == null) continue; size += r.Length; }
            else size += elems[i].end - elems[i].start;
            count++;
        }
        foreach (var a in added) { size += a.Length; count++; }
        if (count > 1) size += count - 1;
        var res = new byte[size];
        int at = 0;
        void Put(ReadOnlySpan<byte> b) { b.CopyTo(res.AsSpan(at)); at += b.Length; }
        bool first = true;
        void Sep() { if (!first) res[at++] = (byte)','; first = false; }
        Put(bytes.AsSpan(0, contentStart));
        for (int i = 0; i < elems.Count; i++)
        {
            if (replace.TryGetValue(i, out var r)) { if (r == null) continue; Sep(); Put(r); }
            else { Sep(); Put(bytes.AsSpan(elems[i].start, elems[i].end - elems[i].start)); }
        }
        foreach (var a in added) { Sep(); Put(a); }
        Put(bytes.AsSpan(contentEnd));
        return res;
    }

    static string Describe(JsonValueKind k) => k switch
    {
        JsonValueKind.Array => "a list", JsonValueKind.String => "a string", JsonValueKind.Number => "a number",
        JsonValueKind.True or JsonValueKind.False => "true/false", JsonValueKind.Null => "null", _ => "an object",
    };

    /// <summary>true or false for a "$" flag; absent counts as false; null when the value is not a yes/no.</summary>
    static bool? Flag(JsonElement it, string name)
    {
        if (!it.TryGetProperty(name, out var v)) return false;
        return v.ValueKind switch
        {
            JsonValueKind.True => true,
            JsonValueKind.False or JsonValueKind.Null => false,
            JsonValueKind.String when string.Equals(v.GetString(), "true", StringComparison.OrdinalIgnoreCase) => true,
            JsonValueKind.String when string.Equals(v.GetString(), "false", StringComparison.OrdinalIgnoreCase) => false,
            JsonValueKind.Number when v.TryGetInt32(out var i) && (i == 0 || i == 1) => i == 1,
            _ => null,
        };
    }

    /// <summary>The item without our "$" control fields (at any depth).</summary>
    static string Clean(JsonElement item)
    {
        var node = JsonNode.Parse(item.GetRawText(), documentOptions: StoryMod.JsonOptions)!.AsObject();
        void Strip(JsonObject o)
        {
            foreach (var k in o.Select(p => p.Key).Where(k => k.StartsWith("$", StringComparison.Ordinal)).ToList()) o.Remove(k);
            foreach (var (_, v) in o) if (v is JsonObject c) Strip(c);
        }
        Strip(node);
        return node.ToJsonString(Files.Json);
    }

    /// <param name="moved">Optional: gets the dotted paths of the lists the patch took elements out of, put elements
    /// into, or replaced whole.</param>
    static string Patch(string baseJson, JsonElement patch, MergeRecord rec, List<string> moved = null)
    {
        var target = JsonNode.Parse(baseJson) as JsonObject ?? throw new FormatException("the item to patch is not an object");
        var p = JsonNode.Parse(patch.GetRawText(), documentOptions: StoryMod.JsonOptions)!.AsObject();
        DeepMerge(target, p, rec, "", moved);
        // New chapters first, so the same item's "$steps" can place scenes in them.
        if (patch.TryGetProperty("$turns", out var turnOps)) GameFlowOps.ApplyTurns(target, turnOps, rec);
        if (patch.TryGetProperty("$steps", out var steps)) GameFlowOps.Apply(target, steps, rec);
        if (p["$set"] is JsonNode set) SetPaths(target, set, rec, moved);
        if (p["$removeFrom"] is JsonNode rem) RemoveFrom(target, rem, rec, moved);
        foreach (var (ctl, atEnd) in new[] { ("$appendText", true), ("$prependText", false) })
        {
            if (p[ctl] is null) continue;
            if (p[ctl] is not JsonObject fields) { rec.Problems.Add($"\"{ctl}\" must be an object {{\"Group.Field\": \"text\"}}; ignored"); continue; }
            foreach (var (path, v) in fields)
            {
                if (v is not JsonValue jv || !jv.TryGetValue<string>(out var add)) { rec.Problems.Add($"\"{ctl}\": {path} must be a text; ignored"); continue; }
                var (parent, last) = Locate(target, path, create: true);
                if (parent == null) { rec.Problems.Add($"\"{ctl}\": {path} is not a place in this item; ignored"); continue; }
                var cur = Get(parent, last);
                var s = cur is JsonValue cv && cv.TryGetValue<string>(out var cs) ? cs : cur == null ? "" : null;
                if (s == null) { rec.Problems.Add($"\"{ctl}\": {path} is not a text; ignored"); continue; }
                Set(parent, last, atEnd ? s + add : add + s);
            }
        }
        if (p["$andRule"] is JsonNode andRule) AndRule(target, andRule, rec);
        return target.ToJsonString(Files.Json);
    }

    /// <summary>"$set": {"Group.List.2.Field": value} sets a value at a dotted path, through lists too (a number picks
    /// an element), which a nested patch can't reach: a patch replaces a list whole. Objects on the way are made when
    /// missing; an element that isn't there is reported, and nothing is set for it.</summary>
    static void SetPaths(JsonObject target, JsonNode spec, MergeRecord rec, List<string> moved = null)
    {
        if (spec is not JsonObject fields) { rec.Problems.Add("\"$set\" must be an object {\"Group.Field\": value}; ignored"); return; }
        foreach (var (path, v) in fields)
        {
            var (parent, last) = Locate(target, path, create: true);
            var value = v == null ? null : JsonNode.Parse(v.ToJsonString());
            if (value is JsonArray && parent != null) moved?.Add(path);
            if (parent is JsonObject o) o[last] = value;
            else if (parent is JsonArray a && int.TryParse(last, System.Globalization.NumberStyles.None, System.Globalization.CultureInfo.InvariantCulture, out var i) && i < a.Count) a[i] = value;
            else rec.Problems.Add($"\"$set\": {path} is not a place in this item; nothing set");
        }
    }

    /// <summary>"$removeFrom": {"Group.List": {"values": [...]}} takes elements out of a list: those equal to a value
    /// (compared as JSON), or {"fingerprints": [...]}: those whose <see cref="Fingerprint.Value"/> is one of them (an
    /// object element, so a mod never copies the game's). A plain list is short for "values". One that isn't in the list
    /// (any more) is reported; the others are still taken out.</summary>
    static void RemoveFrom(JsonObject target, JsonNode spec, MergeRecord rec, List<string> moved = null)
    {
        if (spec is not JsonObject fields) { rec.Problems.Add("\"$removeFrom\" must be an object {\"Group.List\": {\"values\": [...]}}; ignored"); return; }
        foreach (var (path, v) in fields)
        {
            var values = v as JsonArray ?? (v as JsonObject)?["values"] as JsonArray;
            var fps = (v as JsonObject)?["fingerprints"] as JsonArray;
            if (values == null && fps == null) { rec.Problems.Add($"\"$removeFrom\": {path} must be a list, or {{\"values\": [...]}} or {{\"fingerprints\": [...]}}; ignored"); continue; }
            var (parent, last) = Locate(target, path, create: false);
            if (parent == null || Get(parent, last) is not JsonArray arr) { rec.Problems.Add($"\"$removeFrom\": {path} is not a list in this item; nothing removed"); continue; }
            void Take(string want, Func<JsonNode, string> of, string what)
            {
                for (int i = 0; i < arr.Count; i++)
                    if (of(arr[i]) == want) { arr.RemoveAt(i); moved?.Add(path); return; }
                rec.Problems.Add($"\"$removeFrom\": {path} has no {what} (any more); nothing removed for it");
            }
            foreach (var x in values ?? new JsonArray()) Take(Canon(x), Canon, Canon(x).Length > 60 ? Canon(x)[..57] + "…" : Canon(x));
            foreach (var x in fps ?? new JsonArray())
                if (x is JsonValue fv && fv.TryGetValue<string>(out var fp)) Take(fp, Fingerprint.Value, $"element with the fingerprint {fp}");
                else rec.Problems.Add($"\"$removeFrom\": {path}: a fingerprint must be a text; ignored");
        }
    }

    /// <summary>
    /// "$andRule": {"Group.Field": "rule"} makes a rule of the game's hold only while the mod's rule holds too: the
    /// field becomes "(its rule) &amp;&amp; (rule)", or "(rule)" when it had none, so the game's rule is never copied and
    /// several mods' rules add up. A "*" in the path stands for every element of a list, and
    /// {"rule": "…", "where": {"Field": "text"}} keeps only the elements whose field contains that text:
    /// "ConditionalInstructionProperties.ConditionalInstructions.*.Condition" with "where": {"Instruction":
    /// "Reports_X"} gates the rows of a conditional instruction that publish report X. A path that reaches nothing is
    /// reported, and nothing is changed for it.
    /// </summary>
    static void AndRule(JsonObject target, JsonNode spec, MergeRecord rec)
    {
        if (spec is not JsonObject fields) { rec.Problems.Add("\"$andRule\" must be an object {\"Group.Field\": \"rule\"}; ignored"); return; }
        foreach (var (path, v) in fields)
        {
            string rule = null; JsonObject where = null;
            if (v is JsonValue jv && jv.TryGetValue<string>(out var r)) rule = r;
            else if (v is JsonObject o && o["rule"] is JsonValue rv && rv.TryGetValue<string>(out var r2)) { rule = r2; where = o["where"] as JsonObject; }
            if (string.IsNullOrWhiteSpace(rule)) { rec.Problems.Add($"\"$andRule\": {path} needs a rule (a text, or {{\"rule\": …}}); ignored"); continue; }
            var places = new List<(JsonNode parent, string last)>();
            Places(target, path.Split('.'), 0, where, places);
            if (places.Count == 0) { rec.Problems.Add($"\"$andRule\": nothing at {path}{(where != null ? " where " + where.ToJsonString() : "")}; the rule was not added"); continue; }
            var marked = "(" + rule.Trim() + ")";
            foreach (var (parent, last) in places)
            {
                var cur = Get(parent, last);
                var s = cur is JsonValue cv && cv.TryGetValue<string>(out var cs) ? cs : cur == null ? "" : null;
                if (s == null) { rec.Problems.Add($"\"$andRule\": {path} is not a text; ignored"); continue; }
                if (s.Contains(marked, StringComparison.Ordinal)) continue;
                Set(parent, last, string.IsNullOrWhiteSpace(s) ? marked : $"({s}) && {marked}");
            }
        }
    }

    /// <summary>The places a dotted path with "*" (every element of a list) reaches; the last part may be missing (a
    /// rule field the game left out), the others must exist. With <paramref name="where"/>, a "*" keeps only the
    /// elements whose fields contain the texts given.</summary>
    static void Places(JsonNode cur, string[] parts, int i, JsonObject where, List<(JsonNode, string)> into)
    {
        if (cur == null) return;
        if (i == parts.Length - 1)
        {
            if (parts[i] == "*" || cur is not JsonObject && !Has(cur, parts[i])) return;
            into.Add((cur, parts[i]));
            return;
        }
        if (parts[i] == "*")
        {
            if (cur is not JsonArray a) return;
            foreach (var el in a)
            {
                if (where != null && el is JsonObject eo && !where.All(w => w.Value is JsonValue wv && wv.TryGetValue<string>(out var want)
                        && eo[w.Key] is JsonValue fv && fv.TryGetValue<string>(out var have) && have.Contains(want, StringComparison.Ordinal))) continue;
                if (where != null && el is not JsonObject) continue;
                Places(el, parts, i + 1, where, into);
            }
            return;
        }
        Places(Get(cur, parts[i]), parts, i + 1, where, into);
    }

    /// <summary>Why a patch's "$expect" fails (null when it holds). Checked against the game's own item when there is
    /// one; when only an earlier mod changed the value, the patch still applies and a problem says so.</summary>
    /// <param name="beforeJson">The item as it was before this mod file (earlier mods' changes in it, this file's not);
    /// null: the same as <paramref name="currentJson"/>.</param>
    /// <param name="movedBy">The mod that took elements out of or put elements into a list of the item (by its dotted
    /// path) earlier in this load, or null.</param>
    static string Unexpected(JsonElement patch, string key, string currentJson, JsonObject vanilla, string earlierMod, MergeRecord rec, string beforeJson = null, Func<string, string> movedBy = null)
    {
        if (!patch.TryGetProperty("$expect", out var ex)) return null;
        if (ex.ValueKind != JsonValueKind.Object) return "\"$expect\" must be an object {\"Group.Field\": \"fingerprint\"}";
        var current = JsonNode.Parse(currentJson) as JsonObject;
        foreach (var p in ex.EnumerateObject())
        {
            if (p.Value.ValueKind != JsonValueKind.String) return $"\"$expect\": {p.Name} must be a fingerprint (text)";
            var want = p.Value.GetString();
            var game = vanilla ?? current;
            var (gp, gl) = Locate(game, p.Name, create: false);
            var gameValue = gp == null ? null : Get(gp, gl);
            if (gp == null || (gameValue == null && !Has(gp, gl))) return $"the game has no {p.Name} here any more";
            if (Fingerprint.Value(gameValue) != want) return $"the game changed {p.Name} since this change was written, so it was left out";
            if (vanilla != null && current != null)
            {
                var (cp, cl) = Locate(current, p.Name, create: false);
                var now = cp == null ? null : Get(cp, cl);
                if (Fingerprint.Value(now) == want) continue;
                // Changed since the game's: by an earlier mod, or by this mod's own earlier changes to the item.
                var before = beforeJson == null ? current : JsonNode.Parse(beforeJson) as JsonObject ?? current;
                var (bp, bl) = Locate(before, p.Name, create: false);
                bool byEarlier = Fingerprint.Value(bp == null ? null : Get(bp, bl)) != want;
                var who = byEarlier ? (earlierMod != null ? $"mod '{earlierMod}'" : "an earlier mod") : "this mod";
                // A path through a list picks an element by its place: elements added or taken out before it moved
                // another one there, so the change would land on the wrong one.
                var shifted = Shifted(vanilla, current, p.Name) ?? (byEarlier ? null : Shifted(before, current, p.Name));
                if (shifted != null)
                    return $"{who} added to or took from the list {shifted}, so {p.Name} may be another element now; left out";
                // The same length, and nothing of the game's moved to another place, but an element taken out and another
                // put in: the place holds an element the change wasn't written for.
                var (list, by) = Replaced(vanilla, current, p.Name, movedBy);
                if (list != null)
                    return $"{(by == rec.ModId ? "this mod" : $"mod '{by}'")} took from and added to the list {list}, so {p.Name} may be another element now; left out";
                if (byEarlier)
                    rec.Problems.Add($"{key}: {p.Name} was already changed by {who}; this mod's change is applied on top");
            }
        }
        return null;
    }

    /// <summary>The first list on a dotted path whose length differs between two versions of an item (as a dotted path),
    /// or null.</summary>
    /// Also when the list kept its length but its elements moved: the element that was at the place is now at another,
    /// or the one there now was at another place.
    static string Shifted(JsonNode a, JsonNode b, string path)
    {
        var parts = path.Split('.');
        for (int i = 0; i < parts.Length && a != null && b != null; i++)
        {
            if (a is JsonArray la && b is JsonArray lb)
            {
                if (la.Count != lb.Count) return string.Join('.', parts.Take(i));
                if (int.TryParse(parts[i], out var at) && at >= 0 && at < la.Count && la.Count > 1)
                {
                    var fa = la.Select(x => Fingerprint.Value(x)).ToList();
                    var fb = lb.Select(x => Fingerprint.Value(x)).ToList();
                    if (fa[at] != fb[at] && (Enumerable.Range(0, fb.Count).Any(j => j != at && fb[j] == fa[at] && fa[j] != fb[j])
                                          || Enumerable.Range(0, fa.Count).Any(j => j != at && fa[j] == fb[at])))
                        return string.Join('.', parts.Take(i));
                }
            }
            a = Get(a, parts[i]); b = Get(b, parts[i]);
        }
        return null;
    }

    /// <summary>The first list on a dotted path that a mod took elements out of or put elements into (<paramref
    /// name="movedBy"/>) and whose element at the path's place is not the game's any more, with that mod; (null, null)
    /// when none.</summary>
    static (string list, string by) Replaced(JsonNode a, JsonNode b, string path, Func<string, string> movedBy)
    {
        if (movedBy == null) return (null, null);
        var parts = path.Split('.');
        for (int i = 0; i < parts.Length && a != null && b != null; i++)
        {
            if (a is JsonArray la && b is JsonArray lb && int.TryParse(parts[i], System.Globalization.NumberStyles.None, System.Globalization.CultureInfo.InvariantCulture, out var at) && at < la.Count)
            {
                var list = string.Join('.', parts.Take(i));
                var by = movedBy(list);
                if (by != null && (at >= lb.Count || Fingerprint.Value(la[at]) != Fingerprint.Value(lb[at]))) return (list, by);
            }
            a = Get(a, parts[i]); b = Get(b, parts[i]);
        }
        return (null, null);
    }

    /// <summary>The object or list holding the last part of a dotted path, and that part.</summary>
    static (JsonNode parent, string last) Locate(JsonNode root, string path, bool create)
    {
        var parts = path.Split('.');
        var cur = root;
        for (int i = 0; i < parts.Length - 1; i++)
        {
            var next = Get(cur, parts[i]);
            if (next == null)
            {
                if (!create || cur is not JsonObject co) return (null, null);
                next = new JsonObject(); co[parts[i]] = next;
            }
            cur = next;
        }
        return cur is JsonObject || cur is JsonArray ? (cur, parts[^1]) : (null, null);
    }
    static JsonNode Get(JsonNode parent, string k) => parent switch
    {
        JsonObject o => o.TryGetPropertyValue(k, out var v) ? v : null,
        JsonArray a when int.TryParse(k, System.Globalization.NumberStyles.None, System.Globalization.CultureInfo.InvariantCulture, out var i) && i < a.Count => a[i],
        _ => null,
    };
    static bool Has(JsonNode parent, string k) => parent is JsonObject o ? o.ContainsKey(k) : Get(parent, k) != null;
    static void Set(JsonNode parent, string k, string v)
    {
        if (parent is JsonObject o) o[k] = v;
        else if (parent is JsonArray a && int.TryParse(k, System.Globalization.NumberStyles.None, System.Globalization.CultureInfo.InvariantCulture, out var i) && i < a.Count) a[i] = v;
    }

    /// <summary>A value of an item by dotted path, for "$valueFrom" and tools.</summary>
    public static JsonNode ValueAt(JsonObject item, string path)
    {
        var (p, l) = Locate(item, path, create: false);
        return p == null ? null : Get(p, l);
    }

    /// <summary>"$append": {"Field": [values]} adds values to the item's list fields, skipping ones already there, so
    /// several mods can extend the same list (a story pack's VariableSets, say). Values compare as JSON, so spacing and
    /// escapes do not matter. It works at any depth: inside a property group it extends that group's lists
    /// ({"HUDStatProperties": {"$append": {"Modifiers": [...]}}}).</summary>
    static void Append(JsonObject target, JsonNode app, MergeRecord rec, string prefix = "", List<string> moved = null)
    {
        if (app is not JsonObject fields) { rec.Problems.Add("\"$append\" must be an object {\"Field\": [values]}; ignored"); return; }
        foreach (var (name, value) in fields)
        {
            if (value is not JsonArray add) { rec.Problems.Add($"\"$append\": {name} must be a list; ignored"); continue; }
            var arr = ListAt(target, name, "$append", rec);
            if (arr == null) continue;
            var have = new HashSet<string>(StringComparer.Ordinal);
            foreach (JsonNode x in arr) have.Add(Canon(x));
            foreach (var v in add)
            {
                var node = v == null ? null : JsonNode.Parse(v.ToJsonString());
                if (have.Add(Canon(node))) { arr.Add(node); moved?.Add(prefix + name); }
            }
        }
    }

    /// <summary>"$insert": {"Field": {"at": n, "values": [...]}} puts values into a list field at position n (0: first;
    /// past the end: last), skipping ones already there, in their order: a mod's rows among the game's own where the
    /// game takes the first that holds (a summary segment's lines, a compass title's titles). Like "$append", at any
    /// depth.</summary>
    static void Insert(JsonObject target, JsonNode ins, MergeRecord rec, string prefix = "", List<string> moved = null)
    {
        if (ins is not JsonObject fields) { rec.Problems.Add("\"$insert\" must be an object {\"Field\": {\"at\": n, \"values\": [...]}}; ignored"); return; }
        foreach (var (name, value) in fields)
        {
            if (value is not JsonObject spec || spec["values"] is not JsonArray add) { rec.Problems.Add($"\"$insert\": {name} must be {{\"at\": n, \"values\": [...]}}; ignored"); continue; }
            int at = 0;
            try { at = spec["at"]?.GetValue<int>() ?? 0; } catch { rec.Problems.Add($"\"$insert\": {name}: \"at\" must be a whole number; put first"); }
            var arr = ListAt(target, name, "$insert", rec);
            if (arr == null) continue;
            var have = new HashSet<string>(StringComparer.Ordinal);
            foreach (JsonNode x in arr) have.Add(Canon(x));
            int pos = Math.Clamp(at, 0, arr.Count);
            foreach (var v in add)
            {
                var node = v == null ? null : JsonNode.Parse(v.ToJsonString());
                if (have.Add(Canon(node))) { arr.Insert(pos++, node); moved?.Add(prefix + name); }
            }
        }
    }

    /// <summary>The list "$append" or "$insert" extends: a field of the object, or (a name with dots, from 0.3.0) one at a
    /// dotted path, through lists too ("DecisionProperties.Options.2.Tags"). Made when missing; null when the path does
    /// not reach a place (reported).</summary>
    static JsonArray ListAt(JsonObject target, string name, string ctl, MergeRecord rec)
    {
        JsonNode parent = target; string last = name;
        if (name.Contains('.'))
        {
            (parent, last) = Locate(target, name, create: true);
            if (parent == null) { rec.Problems.Add($"\"{ctl}\": {name} is not a place in this item; ignored"); return null; }
        }
        var cur = Get(parent, last);
        if (cur is JsonArray arr) return arr;
        if (parent is not JsonObject po) { rec.Problems.Add($"\"{ctl}\": {name} is not a list in this item; ignored"); return null; }
        if (cur != null) rec.Problems.Add($"\"{ctl}\": {name} was not a list; it is now one");
        arr = new JsonArray(); po[last] = arr;
        return arr;
    }

    static string Canon(JsonNode x) => x?.ToJsonString(Files.Json) ?? "null";

    /// <summary>Objects merge field by field, everything else replaces; "$" control fields are never copied, and an
    /// object's "$append" extends its lists.</summary>
    static void DeepMerge(JsonObject target, JsonObject patch, MergeRecord rec, string prefix = "", List<string> moved = null)
    {
        foreach (var (k, v) in patch.ToList())
        {
            if (k.StartsWith("$", StringComparison.Ordinal)) continue;
            if (v is JsonObject po)
            {
                if (target[k] is not JsonObject to) { to = new JsonObject(); target[k] = to; }
                DeepMerge(to, po, rec, prefix + k + ".", moved);
            }
            else
            {
                if (v is JsonArray && target[k] is JsonArray) moved?.Add(prefix + k);
                target[k] = v == null ? null : JsonNode.Parse(v.ToJsonString());
            }
        }
        if (patch["$append"] is JsonNode app) Append(target, app, rec, prefix, moved);
        if (patch["$insert"] is JsonNode ins) Insert(target, ins, rec, prefix, moved);
    }

    /// <summary>Finds the "items" array of the root object: where its contents start and end, and each element's
    /// byte range and its key values ("field\0value" for each key field it has, empty values left out).</summary>
    public static (int contentStart, int contentEnd, List<(int start, int end, List<string> keys)> elems) ScanItems(byte[] bytes, string[] keyFields)
    {
        var keyBytes = keyFields.Select(k => Encoding.UTF8.GetBytes(k)).ToArray();
        var reader = new Utf8JsonReader(bytes, new JsonReaderOptions { CommentHandling = JsonCommentHandling.Skip, AllowTrailingCommas = true });
        var elems = new List<(int, int, List<string>)>();
        int contentStart = -1, contentEnd = -1;
        if (!reader.Read() || reader.TokenType != JsonTokenType.StartObject) throw new FormatException("game file is not a JSON object");
        while (reader.Read())
        {
            if (reader.TokenType == JsonTokenType.EndObject && reader.CurrentDepth == 0) break;
            if (reader.TokenType != JsonTokenType.PropertyName) continue;
            bool isItems = reader.ValueTextEquals("items") && contentStart < 0;
            reader.Read();
            if (!isItems || reader.TokenType != JsonTokenType.StartArray) { reader.Skip(); continue; }
            contentStart = (int)reader.BytesConsumed;
            while (reader.Read() && reader.TokenType != JsonTokenType.EndArray)
            {
                int start = (int)reader.TokenStartIndex;
                var keys = new List<string>(2);
                if (reader.TokenType == JsonTokenType.StartObject)
                {
                    while (reader.Read() && reader.TokenType != JsonTokenType.EndObject)
                    {
                        int kf = -1;
                        for (int k = 0; k < keyBytes.Length; k++) if (reader.ValueTextEquals(keyBytes[k])) { kf = k; break; }
                        reader.Read();
                        if (kf >= 0 && reader.TokenType == JsonTokenType.String)
                        {
                            var v = reader.GetString();
                            if (v.Length > 0) keys.Add(keyFields[kf] + "\0" + v);
                        }
                        else reader.Skip();
                    }
                }
                else reader.Skip();
                elems.Add((start, (int)reader.BytesConsumed, keys));
            }
            contentEnd = (int)reader.TokenStartIndex;
        }
        if (contentStart < 0) throw new FormatException("game file has no \"items\" array");
        return (contentStart, contentEnd, elems);
    }
}
