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

/// <summary>A mod unit type: a copy of one of the game's unit types (<see cref="Base"/>: its model, sounds and
/// everything the kit does not set) with its own name, texts, stats, training costs, pictures and count variables.
/// Null keeps the base's value.</summary>
public sealed class UnitTypeSpec
{
    public string Name, Mod, Base, Class, Side, Title, Description, Image, Icon;
    public int? Organization, Attack, Defence, LandSupport, NavalSupport;
    public bool? Trainable, FastMoveOnSupplyLine, SkipMountainPenalty, MountainCrossingPenalty, CanBlockade;
    /// <summary>Training costs by kind (manpower, equipment, tanks, trucks, ships, submarines, bombers, fighters).</summary>
    public Dictionary<string, int> Costs = new(StringComparer.Ordinal);
    /// <summary>The count variables by kind (total, dead, deployed, inTraining, onMission, captured).</summary>
    public Dictionary<string, string> Variables = new(StringComparer.Ordinal);
    /// <summary>The player can deploy it at the start of a war (on the deployment panel).</summary>
    public bool Deployable = true;
    public double? Scale;
}

/// <summary>kit/UnitType.json: new unit types, each a copy of a game unit type with its own values.</summary>
public static class UnitTypeKit
{
    public const int Format = 1;
    public const string FileType = "UnitType";
    public static readonly string[] Classes = { "LandUnit", "NavalUnit", "City", "AirUnit" },
        Sides = { "RizianArmy", "HouseToras", "HouseAzaro", "HouseSazon" },
        CostKinds = { "manpower", "equipment", "tanks", "trucks", "ships", "submarines", "bombers", "fighters" },
        VariableKinds = { "total", "dead", "deployed", "inTraining", "onMission", "captured" },
        StatKinds = { "organization", "attack", "defence", "landSupport", "navalSupport" },
        FlagKinds = { "fastMoveOnSupplyLine", "skipMountainPenalty", "mountainCrossingPenalty", "canBlockade" };
    static readonly System.Text.RegularExpressions.Regex VarRx = new(@"^[A-Za-z_]\w*\.[A-Za-z_]\w*$");

    public static List<UnitTypeSpec> Parse(JsonElement root, string modId, List<string> problems) =>
        KitDoc.Each(KitDoc.Items(root, FileType, Format), "unit type", modId, problems, (o, p) =>
        {
            var x = new UnitTypeSpec
            {
                Name = WarKit.Str(o, "name"), Mod = modId, Base = WarKit.Str(o, "base"), Class = WarKit.Str(o, "class"), Side = WarKit.Str(o, "side"),
                Title = WarKit.Str(o, "title"), Description = WarKit.Str(o, "description"), Image = WarKit.Str(o, "image"), Icon = WarKit.Str(o, "icon"),
                Deployable = KitDoc.Bool(o, "deployable", true), Scale = KitDoc.Num(o, "scale", 0.1, 5, p),
            };
            if (o.TryGetProperty("trainable", out var tr) && (tr.ValueKind == JsonValueKind.True || tr.ValueKind == JsonValueKind.False)) x.Trainable = tr.ValueKind == JsonValueKind.True;
            if (x.Base == null) p.Add("has no \"base\" (the game unit type it is copied from, e.g. LandUnit_Infantry)");
            else if (!WarKit.NameRx.IsMatch(x.Base)) p.Add("\"base\" may only use letters, digits and _");
            if (x.Class != null && !Classes.Contains(x.Class)) p.Add($"\"class\" is {x.Class}; use one of {string.Join(", ", Classes)}");
            if (x.Side != null && !Sides.Contains(x.Side)) p.Add($"\"side\" is {x.Side}; use one of {string.Join(", ", Sides)}");
            if (o.TryGetProperty("stats", out var st))
            {
                if (st.ValueKind != JsonValueKind.Object) p.Add("\"stats\" must be an object");
                else
                {
                    foreach (var k in st.EnumerateObject()) if (!StatKinds.Contains(k.Name)) p.Add($"unknown stat \"{k.Name}\" (use {string.Join(", ", StatKinds)})");
                    x.Organization = WarKit.Int(st, "organization", 0, 99, p); x.Attack = WarKit.Int(st, "attack", 0, 99, p); x.Defence = WarKit.Int(st, "defence", 0, 99, p);
                    x.LandSupport = WarKit.Int(st, "landSupport", 0, 99, p); x.NavalSupport = WarKit.Int(st, "navalSupport", 0, 99, p);
                }
            }
            if (o.TryGetProperty("flags", out var fl))
            {
                if (fl.ValueKind != JsonValueKind.Object) p.Add("\"flags\" must be an object of yes/no values");
                else foreach (var k in fl.EnumerateObject())
                {
                    if (!FlagKinds.Contains(k.Name)) { p.Add($"unknown flag \"{k.Name}\" (use {string.Join(", ", FlagKinds)})"); continue; }
                    if (k.Value.ValueKind != JsonValueKind.True && k.Value.ValueKind != JsonValueKind.False) { p.Add($"flag \"{k.Name}\" must be true or false"); continue; }
                    bool v = k.Value.ValueKind == JsonValueKind.True;
                    switch (k.Name)
                    {
                        case "fastMoveOnSupplyLine": x.FastMoveOnSupplyLine = v; break;
                        case "skipMountainPenalty": x.SkipMountainPenalty = v; break;
                        case "mountainCrossingPenalty": x.MountainCrossingPenalty = v; break;
                        case "canBlockade": x.CanBlockade = v; break;
                    }
                }
            }
            if (o.TryGetProperty("costs", out var co))
            {
                if (co.ValueKind != JsonValueKind.Object) p.Add("\"costs\" must be an object");
                else foreach (var k in co.EnumerateObject())
                {
                    if (!CostKinds.Contains(k.Name)) { p.Add($"unknown training cost \"{k.Name}\" (use {string.Join(", ", CostKinds)})"); continue; }
                    if (WarKit.Int(co, k.Name, 0, 999, p) is int c) x.Costs[k.Name] = c;
                }
            }
            if (o.TryGetProperty("variables", out var vs))
            {
                if (vs.ValueKind != JsonValueKind.Object) p.Add("\"variables\" must be an object");
                else foreach (var k in vs.EnumerateObject())
                {
                    if (!VariableKinds.Contains(k.Name)) { p.Add($"unknown count variable \"{k.Name}\" (use {string.Join(", ", VariableKinds)})"); continue; }
                    var v = k.Value.ValueKind == JsonValueKind.String ? k.Value.GetString() : null;
                    if (v == null || !VarRx.IsMatch(v)) { p.Add($"count variable \"{k.Name}\" must be a variable name like Set.Name"); continue; }
                    x.Variables[k.Name] = v;
                }
            }
            if (x.Class == "City") x.Deployable = false;
            return (x.Name, x);
        });

    /// <summary>The problems of a unit type against its base's class (a copy keeps its base's model, so a ship can't be
    /// made from a tank).</summary>
    public static string CheckBase(UnitTypeSpec u, string baseClass)
    {
        if (baseClass == null) return $"its base {u.Base} is not one of the game's unit types";
        if (u.Class != null && u.Class != baseClass) return $"it is a {u.Class} but its base {u.Base} is a {baseClass}; pick a base of the same class";
        return null;
    }
}
