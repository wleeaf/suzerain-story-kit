using System.Text.Json.Nodes;

namespace ModKit.Runtime;

/// <summary>
/// What a mod's war keeps in saves, declared as the database is merged.
/// - The war's own memory: the army, "an operation is in progress", the cities taken and the war's facts are variables of
///   Rizia's sets (RiziaDLC…). A save keeps only the sets of its story: the campaigns' saves keep each other's, but The
///   Neutral Lens's keep its own alone, so a mod's war there lost its army and board when a save was loaded between two
///   phases. A story a mod's war is in gets Rizia's sets in its pack's VariableSets (as StoryKit_Saved is added to all).
/// - The changes that run only once when a tile is taken: which have run (<see cref="WarKit.Due"/>) is kept in one text
///   variable per operation, StoryKit_Saved.War_&lt;operation&gt;.
/// Game-independent, so MergeTest checks it.
/// </summary>
public static class WarSaves
{
    const string Rizia = "StoryPack_Rizia";

    /// <summary>The text variable (in StoryKit_Saved) that keeps which once-only changes of an operation have run.</summary>
    public static string OnceSlot(string operation) => "War_" + operation;

    /// <summary>Whether an operation has changes the kit runs once when a tile is taken.</summary>
    public static bool HasOnce(WarOpSpec op) => op.Events?.Any(e => e.On == "capture" && e.Once && !string.IsNullOrWhiteSpace(e.Instruction)) == true;

    /// <summary>Adds Rizia's variable sets to the pack of every other story one of these operations is in (an operation
    /// that names no story is in all). Returns the packs changed.</summary>
    public static List<string> KeepWar(IDatabaseTexts db, IEnumerable<string> operations)
    {
        var changed = new List<string>();
        var ops = new HashSet<string>(operations, StringComparer.Ordinal);
        if (ops.Count == 0 || !db.Has("OperationData") || !db.Has("_StoryPacks")) return changed;
        var names = new HashSet<string>(StringComparer.Ordinal);
        bool all = false;
        foreach (var o in Items(db.Get("OperationData")))
        {
            if (!ops.Contains(Text(o["NameInDatabase"]) ?? "")) continue;
            var packs = Texts(o["StoryPacks"]);
            if (packs.Count == 0) all = true;
            names.UnionWith(packs);
        }
        if (!all && !names.Any(n => n != Rizia)) return changed;
        var root = JsonNode.Parse(db.Get("_StoryPacks"));
        var list = (root?["items"] as JsonArray)?.OfType<JsonObject>().ToList() ?? new();
        var war = Texts(list.FirstOrDefault(p => Text(p["NameInDatabase"]) == Rizia)?["VariableSets"]).Where(s => s.StartsWith("RiziaDLC", StringComparison.Ordinal)).ToList();
        foreach (var p in list)
        {
            var name = Text(p["NameInDatabase"]);
            if (name == null || name == Rizia || !all && !names.Contains(name)) continue;
            if (p["VariableSets"] is not JsonArray sets) p["VariableSets"] = sets = new JsonArray();
            var have = Texts(sets);
            var add = war.Where(s => !have.Contains(s)).ToList();
            if (add.Count == 0) continue;
            foreach (var s in add) sets.Add(s);
            changed.Add(name);
        }
        if (changed.Count > 0) db.Set("_StoryPacks", root.ToJsonString());
        return changed;
    }

    static IEnumerable<JsonObject> Items(string json) => (JsonNode.Parse(json)?["items"] as JsonArray)?.OfType<JsonObject>() ?? Enumerable.Empty<JsonObject>();
    static string Text(JsonNode n) => n is JsonValue v && v.TryGetValue<string>(out var s) ? s : null;
    static List<string> Texts(JsonNode n) => (n as JsonArray)?.Select(Text).Where(s => s != null).ToList() ?? new();
}
