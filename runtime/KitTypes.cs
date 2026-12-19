using System.Text.Json;

namespace ModKit.Runtime;

// The kit types besides war operations (WarKit.cs): objectives, unit types, map places and war maps. Each is read from
// StoryMods/<mod>/kit/<Type>.json, {"format": 1, "items": [...]}, in the shape docs/mod-format.md documents. Game-independent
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

/// <summary>A mod's pictures: StoryMods/&lt;mod&gt;/images/&lt;name&gt;.png, used in any image field of the game's data or
/// the kit as "mod:&lt;mod id&gt;/&lt;name&gt;". Checked when the mod loads (a PNG, not too large); the runtime makes a
/// sprite of each the first time the game asks for it.</summary>
public static class ImageKit
{
    public const string Folder = "images";
    public const string Prefix = "mod:";
    public const int MaxSide = 4096;
    public const long MaxBytes = 16 << 20;
    static readonly System.Text.RegularExpressions.Regex NameRx = new("^[A-Za-z0-9_-]+$");
    public static bool NameOk(string name) => NameRx.IsMatch(name ?? "");
    /// <summary>The key a mod's picture is used by: "mod:&lt;mod id&gt;/&lt;name&gt;".</summary>
    public static string Key(string modId, string name) => $"{Prefix}{modId}/{name}";

    /// <summary>images/game/: pictures that replace the game's own, each named as the game's picture is (the last part
    /// of the path the game loads it by: Portraits/p_albin is replaced by images/game/p_albin.png).</summary>
    public const string GameFolder = "game";
    public const string GamePrefix = "game:";
    static readonly System.Text.RegularExpressions.Regex GameNameRx = new(@"^[A-Za-z0-9_ .()\-]+$");
    public static bool GameNameOk(string name) => GameNameRx.IsMatch(name ?? "") && !name.StartsWith(".", StringComparison.Ordinal);
    /// <summary>The key a replacement for the game's picture of that name is kept under: "game:&lt;name&gt;".</summary>
    public static string GameKey(string name) => GamePrefix + name;
    /// <summary>The name a game picture's path is replaced by: its last part, without an extension.</summary>
    public static string GameNameOf(string path)
    {
        var n = path.Substring(path.LastIndexOf('/') + 1);
        int dot = n.LastIndexOf('.');
        return dot > 0 && n.Length - dot <= 5 ? n.Substring(0, dot) : n;
    }

    /// <summary>The size of a PNG file from its header, or why it can't be used.</summary>
    public static (int w, int h, string problem) Check(string path)
    {
        try
        {
            var len = new FileInfo(path).Length;
            if (len > MaxBytes) return (0, 0, $"is {len >> 20} MB; a picture may be at most {MaxBytes >> 20} MB");
            using var f = File.OpenRead(path);
            var head = new byte[24];
            if (f.Read(head, 0, 24) < 24) return (0, 0, "is not a PNG file (too short)");
            byte[] sig = { 0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A };
            for (int i = 0; i < 8; i++) if (head[i] != sig[i]) return (0, 0, "is not a PNG file");
            if (head[12] != (byte)'I' || head[13] != (byte)'H' || head[14] != (byte)'D' || head[15] != (byte)'R') return (0, 0, "is a damaged PNG file (no IHDR)");
            int w = (head[16] << 24) | (head[17] << 16) | (head[18] << 8) | head[19], h = (head[20] << 24) | (head[21] << 16) | (head[22] << 8) | head[23];
            if (w <= 0 || h <= 0) return (0, 0, "is a PNG file with no size");
            if (w > MaxSide || h > MaxSide) return (w, h, $"is {w}x{h}; a picture may be at most {MaxSide}x{MaxSide}");
            return (w, h, null);
        }
        catch (Exception e) { return (0, 0, "can't be read: " + e.Message); }
    }
}

/// <summary>A picture shown at the top of a news article (kit/NewsPicture.json). The game's articles have no picture of
/// their own; the runtime adds one above the article's text when the news panel shows it. Works for the mod's articles
/// and the game's.</summary>
public sealed class NewsPictureSpec { public string Name, Mod, Image; }

public static class NewsPictureKit
{
    public const int Format = 1;
    public const string FileType = "NewsPicture";

    public static List<NewsPictureSpec> Parse(JsonElement root, string modId, List<string> problems) =>
        KitDoc.Each(KitDoc.Items(root, FileType, Format), "news picture", modId, problems, (o, p) =>
        {
            var x = new NewsPictureSpec { Name = WarKit.Str(o, "name"), Image = WarKit.Str(o, "image"), Mod = modId };
            if (string.IsNullOrWhiteSpace(x.Image)) p.Add("has no \"image\" (a picture key, \"mod:<mod>/<name>\" for a picture of a mod)");
            return (x.Name, x);
        });
}

/// <summary>A new place on the national map (kit/MapPlace.json): a copy of one of the game's map places (its model
/// and the map it is on), moved by <see cref="East"/>/<see cref="North"/> map units and showing the mod's MapTokenData
/// record <see cref="Name"/> (title, picture, description, whether it is shown). Decisions and reports placed at it
/// open from it like from any place.</summary>
public sealed class MapPlaceSpec
{
    public string Name, Mod, Base;
    public double East, North;
    /// <summary>What kind of place the game takes it for (City, Country, Event, Location): it names the button that opens
    /// its information ("Open Event Information"). Null keeps the kind of the place it copies.</summary>
    public string Kind;
}

public static class MapPlaceKit
{
    public const int Format = 1;
    public const string FileType = "MapPlace";
    /// <summary>How far a place may be moved from the one it copies, in map units (the national map is about 60 wide).</summary>
    public const double MaxOffset = 5;
    /// <summary>The kinds of place the game knows (its Token.TokenType).</summary>
    public static readonly string[] Kinds = { "City", "Country", "Event", "Location" };

    public static List<MapPlaceSpec> Parse(JsonElement root, string modId, List<string> problems) =>
        KitDoc.Each(KitDoc.Items(root, FileType, Format), "map place", modId, problems, (o, p) =>
        {
            var x = new MapPlaceSpec { Name = WarKit.Str(o, "name"), Base = WarKit.Str(o, "base"), Mod = modId };
            if (string.IsNullOrWhiteSpace(x.Base)) p.Add("has no \"base\" (the game's map place it copies)");
            x.East = KitDoc.Num(o, "east", -MaxOffset, MaxOffset, p) ?? 0;
            x.North = KitDoc.Num(o, "north", -MaxOffset, MaxOffset, p) ?? 0;
            x.Kind = WarKit.Str(o, "kind");
            if (x.Kind != null && !Kinds.Contains(x.Kind)) p.Add($"\"kind\" is {x.Kind}; use one of {string.Join(", ", Kinds)}");
            return (x.Name, x);
        });
}

/// <summary>The order of a story fragment within a step (kit/SceneOrder.json): it waits until the fragments it comes
/// after are done, keeps the fragments it comes before waiting until it is done, and can hold the war table (the
/// step's war fragments) until it is done. A held fragment stays enabled and counted, so the step still waits for it;
/// it is only kept off the map. "blocksTurnEnd" is read and kept for older mods, but changes nothing: no fragment of a
/// mod lets the turn end while it waits (<see cref="SceneOrderKit.TurnEndBlocker"/>).</summary>
public sealed class SceneOrderSpec
{
    public string Name, Mod;
    public List<string> After = new(), Before = new();
    public bool BlocksWar, BlocksTurnEnd;
}

public static class SceneOrderKit
{
    public const int Format = 1;
    public const string FileType = "SceneOrder";
    /// <summary>The files a story fragment can be in.</summary>
    public static readonly string[] FragmentFiles = { "ConversationData", "DecisionData", "BillData", "NarrationData", "WarFragmentData" };

    public static List<SceneOrderSpec> Parse(JsonElement root, string modId, List<string> problems) =>
        KitDoc.Each(KitDoc.Items(root, FileType, Format), "scene order", modId, problems, (o, p) =>
        {
            var x = new SceneOrderSpec { Name = WarKit.Str(o, "name"), Mod = modId };
            if (o.TryGetProperty("after", out var a)) x.After = WarKit.StrList(a, "\"after\"", p) ?? new();
            if (o.TryGetProperty("before", out var b)) x.Before = WarKit.StrList(b, "\"before\"", p) ?? new();
            x.BlocksWar = KitDoc.Bool(o, "blocksWar", false);
            x.BlocksTurnEnd = KitDoc.Bool(o, "blocksTurnEnd", false);
            if (x.Name != null && (x.After.Contains(x.Name) || x.Before.Contains(x.Name))) p.Add("comes before or after itself");
            // "blocksTurnEnd" alone is an older mod's order: every fragment of a mod blocks the end of the turn now.
            if (x.After.Count == 0 && x.Before.Count == 0 && !x.BlocksWar && !x.BlocksTurnEnd) p.Add("says nothing about its order (give \"after\", \"before\" or \"blocksWar\")");
            return (x.Name, x);
        });

    /// <summary>Which of the step's waiting fragments (in the game's order) are held back now. <paramref name="isWar"/>
    /// tells a war fragment. Never holds every waiting fragment: when the orders go round in a circle, the first one
    /// in the game's order is let through.</summary>
    public static HashSet<string> Held(IReadOnlyList<string> waiting, IReadOnlyDictionary<string, SceneOrderSpec> specs, Func<string, bool> isWar)
    {
        var held = new HashSet<string>(StringComparer.Ordinal);
        var w = new HashSet<string>(waiting, StringComparer.Ordinal);
        foreach (var name in waiting)
        {
            if (!specs.TryGetValue(name, out var s)) continue;
            if (s.After.Any(w.Contains)) held.Add(name);
            foreach (var b in s.Before) if (w.Contains(b)) held.Add(b);
            if (s.BlocksWar) foreach (var x in waiting) if (x != name && isWar(x)) held.Add(x);
        }
        if (waiting.Count > 0 && waiting.All(held.Contains)) held.Remove(waiting[0]);
        return held;
    }

    /// <summary>The fragment of a mod that keeps the turn from ending, or null: the first of the step's waiting
    /// fragments (enabled, not done; those held by an order included) that a mod adds. This is the game's own rule for
    /// the scenes of a step (it ends a step, and on the last step shows the end-turn button, only once every enabled
    /// fragment of the step is done) kept for a mod's fragments that come up after the game has counted the step: one
    /// enabled by a change after the step's last scene, or one the step was already finished without.</summary>
    public static string TurnEndBlocker(IEnumerable<string> waiting, IReadOnlySet<string> modFragments) =>
        waiting.FirstOrDefault(modFragments.Contains);

    /// <summary>The story fragments (conversations, decisions, bills, narrations, war fragments) the loaded mods add,
    /// by name: the new items of their fragment files. A mod's change to a game fragment doesn't make it the mod's.</summary>
    public static HashSet<string> ModFragments(IEnumerable<MergeRecord> merges)
    {
        var set = new HashSet<string>(StringComparer.Ordinal);
        foreach (var rec in merges)
        {
            if (rec.Error != null || rec.ModLeftOut || !FragmentFiles.Contains(rec.File)) continue;
            var added = new HashSet<string>(rec.Added, StringComparer.Ordinal);
            foreach (var it in rec.Items)
            {
                string S(string k) => it.ValueKind == JsonValueKind.Object && it.TryGetProperty(k, out var v) && v.ValueKind == JsonValueKind.String ? v.GetString() : null;
                var name = S("NameInDatabase");
                if (name != null && (added.Contains(name) || (S("Id") is string id && added.Contains(id)))) set.Add(name);
            }
        }
        return set;
    }
}
