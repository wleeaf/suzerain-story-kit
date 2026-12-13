using System.Text.Json;

namespace ModKit.Runtime;

// The kit types besides war operations (WarKit.cs): objectives, unit types, map places and war maps. Each is read from
// StoryMods/<mod>/kit/<Type>.json, {"format": 1, "items": [...]}, in the shape the README documents. Game-independent
// (no Unity or game types), so MergeTest checks the parsing; the bridges (WarBridge, UnitBridge, MapPlaces, WarMaps)
// turn the items into game objects.

/// <summary>The common shape of a kit file: its format and its items.</summary>
static class KitDoc
{
    /// <summary>The items of a kit document; throws when it is not a kit file this runtime can read.</summary>
    public static List<JsonElement> Items(JsonElement root, string type, int format)
    {
        if (root.ValueKind != JsonValueKind.Object) throw new FormatException($"a kit file must be a JSON object {{\"format\": {format}, \"items\": [...]}}");
        int f = root.TryGetProperty("format", out var fe) && fe.ValueKind == JsonValueKind.Number && fe.TryGetInt32(out var fi) ? fi : 1;
        if (f > format) throw new FormatException($"kit/{type}.json is format {f}, newer than this runtime reads ({format}); update the mod kit runtime");
        if (!root.TryGetProperty("items", out var items) || items.ValueKind != JsonValueKind.Array) throw new FormatException("a kit file needs an \"items\" list");
        return items.EnumerateArray().ToList();
    }

    /// <summary>Reads each item with <paramref name="read"/> (which names it and lists its problems); an item with a
    /// problem, or a name that appears twice, is skipped and reported.</summary>
    public static List<T> Each<T>(List<JsonElement> items, string word, string modId, List<string> problems, Func<JsonElement, List<string>, (string name, T item)> read) where T : class
    {
        var list = new List<T>();
        var seen = new HashSet<string>(StringComparer.Ordinal);
        int n = 0;
        foreach (var it in items)
        {
            n++;
            if (it.ValueKind != JsonValueKind.Object) { problems.Add($"{word} {n} is not an object; skipped"); continue; }
            var mine = new List<string>();
            var (name, item) = read(it, mine);
            var where = name != null ? $"{word} '{name}'" : $"{word} {n}";
            if (name == null && mine.Count == 0) mine.Add("has no \"name\"");
            else if (name != null && !WarKit.NameRx.IsMatch(name)) mine.Add("\"name\" may only use letters, digits and _");
            if (name != null && !seen.Add(name)) mine.Add("appears twice in the file");
            if (mine.Count > 0 || item == null) { problems.Add($"{where}: {string.Join("; ", mine)}; skipped"); continue; }
            list.Add(item);
        }
        return list;
    }

    public static bool Bool(JsonElement e, string name, bool fallback) =>
        e.TryGetProperty(name, out var v) ? v.ValueKind == JsonValueKind.True || (v.ValueKind != JsonValueKind.False && fallback) : fallback;
    public static double? Num(JsonElement e, string name, double min, double max, List<string> p)
    {
        if (!e.TryGetProperty(name, out var v) || v.ValueKind == JsonValueKind.Null) return null;
        if (v.ValueKind != JsonValueKind.Number) { p.Add($"\"{name}\" must be a number"); return null; }
        var d = v.GetDouble();
        if (double.IsNaN(d) || d < min || d > max) { p.Add($"\"{name}\" is {d}; it must be from {min} to {max}"); return Math.Clamp(double.IsNaN(d) ? min : d, min, max); }
        return d;
    }
}

/// <summary>kit/Objective.json: objectives the player is asked to reach on a war map (take a tile). A war operation
/// lists the ones it starts with it; a change can start any of them with StartObjective("name").</summary>
public static class ObjectiveKit
{
    public const int Format = 1;
    public const string FileType = "Objective";

    public static List<ObjectiveSpec> Parse(JsonElement root, string modId, List<string> problems) =>
        KitDoc.Each(KitDoc.Items(root, FileType, Format), "objective", modId, problems, (o, p) =>
        {
            var x = new ObjectiveSpec
            {
                Name = WarKit.Str(o, "name"), Title = WarKit.Str(o, "title") ?? "", Description = WarKit.Str(o, "description") ?? "",
                Tile = WarKit.Str(o, "tile"), OnStart = WarKit.Str(o, "onStart") ?? "", OnComplete = WarKit.Str(o, "onComplete") ?? "", Mod = modId,
            };
            if (x.Tile == null && o.TryGetProperty("tile", out var tn) && tn.ValueKind == JsonValueKind.Number) x.Tile = tn.GetRawText();
            if (x.Tile == null) p.Add("has no \"tile\" (the tile the player takes to complete it)");
            if (x.Title.Trim().Length == 0) p.Add("has no \"title\"");
            return (x.Name, x);
        });
}
