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
    /// <summary>The mod's items as written (for the load report).</summary>
    public List<JsonElement> Items = new();
    public override string ToString() =>
        $"{ModId} → {File}: +{Added.Count} added, {Replaced.Count} replaced, {Patched.Count} patched, {Removed.Count} removed" +
        (Missing.Count > 0 ? $", {Missing.Count} not found ({string.Join(", ", Missing.Take(5))})" : "") +
        (Placed.Count > 0 ? $"; placed: {string.Join("; ", Placed)}" : "") +
        (NotPlaced.Count > 0 ? $"; NOT placed: {string.Join("; ", NotPlaced)}" : "");
}

/// <summary>
/// Merges a mod's items into a game database file without parsing the whole file into objects (the dialogue file is
/// tens of megabytes). Items match on the first key field the mod item has, from a list per file (see KeyFieldsFor):
/// variables and enums by name, flow nodes by Id, story packs by NameInDatabase, entities by Id or NameInDatabase.
/// A mod item replaces the game item with the same key, or is appended. "$remove": true deletes the game item;
/// "$patch": true deep-merges the mod item's fields into the game item (objects merge, everything else replaces).
/// </summary>
public static class JsonMerge
{
    public static string[] KeyFieldsFor(string file) => file switch
    {
        "_Variables" or "_Enums" => new[] { "name", "id" },
        "_GameFlow" => new[] { "id", "StoryPack" },
        "_StoryPacks" => new[] { "NameInDatabase" },
        _ when file.StartsWith("Flow") => new[] { "Id" },
        _ => new[] { "Id", "NameInDatabase" },
    };

    public static string Merge(string gameJson, JsonElement modRoot, MergeRecord rec)
    {
        var keyFields = KeyFieldsFor(rec.File);
        if (!modRoot.TryGetProperty("items", out var modItems) || modItems.ValueKind != JsonValueKind.Array)
            throw new FormatException("mod file has no \"items\" array");
        var ops = new List<(string key, JsonElement item, string mode)>();
        foreach (var it in modItems.EnumerateArray())
        {
            if (it.ValueKind != JsonValueKind.Object) throw new FormatException("an item is not an object");
            var keyField = keyFields.FirstOrDefault(k => it.TryGetProperty(k, out var v) && v.ValueKind == JsonValueKind.String);
            if (keyField == null) throw new FormatException("an item has none of " + string.Join(", ", keyFields));
            string mode = Flag(it, "$remove") ? "remove" : Flag(it, "$patch") ? "patch" : "put";
            var key = it.GetProperty(keyField).GetString();
            ops.Add((keyField + "\0" + key, it, mode));
            rec.Items.Add(it); rec.ItemKeys.Add((keyField, key));
        }

        var bytes = Encoding.UTF8.GetBytes(gameJson);
        var (contentStart, contentEnd, elems) = ScanItems(bytes, keyFields);
        var index = new Dictionary<string, int>(StringComparer.Ordinal);   // "field\0value" → element
        for (int i = 0; i < elems.Count; i++) foreach (var k in elems[i].keys) index.TryAdd(k, i);

        var replace = new Dictionary<int, string>();   // element index → new raw json, null = removed
        var appended = new List<string>();
        var appendedIndex = new Dictionary<string, int>(StringComparer.Ordinal);
        foreach (var (fieldKey, item, mode) in ops)
        {
            var key = fieldKey[(fieldKey.IndexOf('\0') + 1)..];
            if (index.TryGetValue(fieldKey, out var gi))
            {
                if (mode == "remove") { replace[gi] = null; rec.Removed.Add(key); }
                else if (mode == "patch")
                {
                    var baseJson = replace.TryGetValue(gi, out var r) && r != null ? r : Encoding.UTF8.GetString(bytes, elems[gi].start, elems[gi].end - elems[gi].start);
                    replace[gi] = Patch(baseJson, item, rec); rec.Patched.Add(key);
                }
                else { replace[gi] = Clean(item); rec.Replaced.Add(key); }
            }
            else if (mode == "put")
            {
                if (appendedIndex.TryGetValue(fieldKey, out var ai)) appended[ai] = Clean(item);
                else { appendedIndex[fieldKey] = appended.Count; appended.Add(Clean(item)); rec.Added.Add(key); }
            }
            else rec.Missing.Add(key);
        }

        // Write UTF-8 slices straight into one buffer and decode once: the dialogue file is tens of megabytes.
        using var ms = new MemoryStream(bytes.Length + appended.Sum(a => a.Length * 3 + 1) + 16);
        ms.Write(bytes, 0, contentStart);
        bool first = true;
        void Sep() { if (!first) ms.WriteByte((byte)','); first = false; }
        for (int i = 0; i < elems.Count; i++)
        {
            if (replace.TryGetValue(i, out var r))
            {
                if (r == null) continue;
                Sep(); var rb = Encoding.UTF8.GetBytes(r); ms.Write(rb, 0, rb.Length);
            }
            else { Sep(); ms.Write(bytes, elems[i].start, elems[i].end - elems[i].start); }
        }
        foreach (var a in appended) { Sep(); var ab = Encoding.UTF8.GetBytes(a); ms.Write(ab, 0, ab.Length); }
        ms.Write(bytes, contentEnd, bytes.Length - contentEnd);
        return Encoding.UTF8.GetString(ms.GetBuffer(), 0, (int)ms.Length);
    }

    static bool Flag(JsonElement it, string name) =>
        it.TryGetProperty(name, out var v) && v.ValueKind == JsonValueKind.True;

    /// <summary>The item without our "$" control fields.</summary>
    static string Clean(JsonElement item)
    {
        var node = JsonNode.Parse(item.GetRawText())!.AsObject();
        foreach (var k in node.Select(p => p.Key).Where(k => k.StartsWith("$")).ToList()) node.Remove(k);
        return node.ToJsonString();
    }

    static string Patch(string baseJson, JsonElement patch, MergeRecord rec)
    {
        var target = JsonNode.Parse(baseJson)!.AsObject();
        var p = JsonNode.Parse(patch.GetRawText())!.AsObject();
        DeepMerge(target, p);
        if (patch.TryGetProperty("$append", out var app) && app.ValueKind == JsonValueKind.Object) Append(target, app);
        if (patch.TryGetProperty("$steps", out var steps)) GameFlowOps.Apply(target, steps, rec);
        return target.ToJsonString();
    }

    /// <summary>"$append": {"Field": [values]} adds values to the item's list fields, skipping ones already there, so
    /// several mods can extend the same list (a story pack's VariableSets, say).</summary>
    static void Append(JsonObject target, JsonElement app)
    {
        foreach (var f in app.EnumerateObject())
        {
            if (f.Value.ValueKind != JsonValueKind.Array) continue;
            if (target[f.Name] is not JsonArray arr) { arr = new JsonArray(); target[f.Name] = arr; }
            var have = new HashSet<string>();
            foreach (JsonNode x in arr) have.Add(x?.ToJsonString() ?? "null");
            foreach (var v in f.Value.EnumerateArray())
                if (have.Add(v.GetRawText())) arr.Add(JsonNode.Parse(v.GetRawText()));
        }
    }

    static void DeepMerge(JsonObject target, JsonObject patch)
    {
        foreach (var (k, v) in patch.ToList())
        {
            if (k.StartsWith("$")) continue;
            if (v is JsonObject po && target[k] is JsonObject to) DeepMerge(to, po);
            else target[k] = v == null ? null : JsonNode.Parse(v.ToJsonString());
        }
    }

    /// <summary>Finds the "items" array of the root object: where its contents start and end, and each element's
    /// byte range and its key values ("field\0value" for each key field it has).</summary>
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
            bool isItems = reader.ValueTextEquals("items");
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
                        if (kf >= 0 && reader.TokenType == JsonTokenType.String) keys.Add(keyFields[kf] + "\0" + reader.GetString());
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
