using System.Text.Json;
using System.Text.Json.Nodes;
using Il2Cpp;
using MelonLoader;

namespace ModKit.Runtime;

/// <summary>
/// Writes StoryMods/.kit/game-index.json: what a mod editor needs to know about the player's own copy of the game
/// (story packs, characters, variables, enums, the turn schedule, every entity's name and title, the Lua functions).
/// Built from the vanilla database just before mods are merged, so it never contains mod content. Rewritten when the
/// game version or the runtime changes. Nothing here leaves the player's computer.
/// </summary>
public static class GameIndex
{
    static JsonObject _pending;
    static string IndexPath => Path.Combine(Plugin.ModsDir, ".kit", "game-index.json");
    const int IndexFormat = 3;
    static string Stamp => $"{UnityEngine.Application.version}|runtime {Plugin.Version}|index {IndexFormat}";

    static readonly string[] Skip = { "_Barks" };

    /// <summary>Called before the merge, with the game's own database texts.</summary>
    public static void Collect(Il2CppSystem.Collections.Generic.Dictionary<string, string> db, MelonLogger.Instance log)
    {
        if (File.Exists(IndexPath))
        {
            try
            {
                using var old = JsonDocument.Parse(File.ReadAllText(IndexPath));
                if (old.RootElement.TryGetProperty("stamp", out var st) && st.GetString() == Stamp) return;
            }
            catch { }
        }
        var sw = System.Diagnostics.Stopwatch.StartNew();
        var root = new JsonObject { ["stamp"] = Stamp, ["gameVersion"] = UnityEngine.Application.version, ["format"] = IndexFormat };
        var entities = new JsonObject();
        var names = new List<string>();
        foreach (var kv in db) names.Add(kv.Key);
        foreach (var name in names.OrderBy(n => n, StringComparer.Ordinal))
        {
            if (name.StartsWith("Flow") || Skip.Contains(name)) continue;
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
                        if (name.StartsWith("_")) break;
                        entities[name] = Map(items, Entity);
                        break;
                }
            }
        }
        // Names of the top-level flow containers (story pack roots), so new dialogues can be placed under them.
        if (db.ContainsKey("FlowFragmentData"))
        {
            using var ff = JsonDocument.Parse(db["FlowFragmentData"]);
            var ids = new Dictionary<string, (string name, string parent)>();
            foreach (var i in ff.RootElement.GetProperty("items").EnumerateArray()) ids[S(i, "Id")] = (S(i, "DisplayName"), S(i, "Parent"));
            var top = new JsonArray();
            foreach (var (id, v) in ids)
                if (v.parent != null && ids.TryGetValue(v.parent, out var p) && p.name == "root")
                    top.Add(new JsonObject { ["id"] = id, ["name"] = v.name });
            root["flowRoots"] = top;
        }
        root["entities"] = entities;
        _pending = root;
        log.Msg($"Game index collected in {sw.ElapsedMilliseconds} ms ({entities.Count} entity types).");
    }

    /// <summary>Called after the game registered its Lua functions; adds them and writes the file.</summary>
    public static void Finish(MelonLogger.Instance log)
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
        try
        {
            var tmp = Path.Combine(Path.GetDirectoryName(IndexPath), "lua-functions.tmp.json");
            FunctionRegistry.ExportToJson(tmp);
            if (File.Exists(tmp))
            {
                var exported = JsonNode.Parse(File.ReadAllText(tmp)) as JsonArray;
                File.Delete(tmp);
                if (exported != null && exported.Count > 0)
                {
                    fns = new JsonArray();
                    foreach (var f in exported)
                    {
                        var names = f["parameterNames"] as JsonArray;
                        var types = f["parameterTypes"] as JsonArray;
                        var ps = new JsonArray();
                        for (int i = 0; i < (names?.Count ?? 0); i++)
                            ps.Add(new JsonObject { ["name"] = names[i]?.GetValue<string>(), ["type"] = i < (types?.Count ?? 0) ? types[i]?.GetValue<string>() : "" });
                        fns.Add(new JsonObject { ["name"] = f["functionName"]?.GetValue<string>(), ["params"] = ps, ["returns"] = f["returnType"]?.GetValue<string>() });
                    }
                }
            }
        }
        catch (Exception e) { log.Warning("Lua function export unavailable: " + e.Message); }
        _pending["luaFunctions"] = fns;
        Directory.CreateDirectory(Path.GetDirectoryName(IndexPath));
        File.WriteAllText(IndexPath, _pending.ToJsonString());
        log.Msg($"Game index written to {IndexPath} ({fns.Count} Lua functions).");
        _pending = null;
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
            if (p.Value.ValueKind != JsonValueKind.Object || !p.Name.EndsWith("Properties")) continue;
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
        }
        return o;
    }

    static string S(JsonElement e, string name) =>
        e.TryGetProperty(name, out var v) && v.ValueKind == JsonValueKind.String ? v.GetString() : null;
}
