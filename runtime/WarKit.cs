using System.Text.Json;
using System.Text.RegularExpressions;

namespace ModKit.Runtime;

// The war operation kit type: StoryMods/<mod>/kit/WarOperation.json, {"format": 1, "items": [ ... ]}.
// Game-independent (no Unity or game types), so MergeTest checks parsing and the template rules without the game.
// WarBridge turns a resolved operation into the game's WarOperationData.

/// <summary>One tile's setup. Fields left null keep the template's value for that tile.</summary>
public sealed class TileSetup
{
    public string Tile, Type, Ground, Owner, Defence;
    public int? Fort;
    /// <summary>The flags the tile has (deployment, border, shore, antiAir, coastalArtillery, enemyAirfield,
    /// supplyBroken); null keeps the template's.</summary>
    public List<string> Flags;
    public TileSetup Copy() => new() { Tile = Tile, Type = Type, Ground = Ground, Owner = Owner, Defence = Defence, Fort = Fort, Flags = Flags?.ToList() };
}
public sealed class TileGroup { public string When = ""; public List<TileSetup> Tiles = new(); }
public sealed class UnitPlace { public string Tile, Unit, Side; }
public sealed class UnitGroup { public string When = ""; public List<UnitPlace> Units = new(); }
/// <summary>A map event: "turn" (phase, turn → fragment), "capture" (tile, to → fragment and/or instruction), "battle"
/// (tile, tileSide, attacker → fragment), "unitAction" (tile, side, action → instruction), "land" (phase, turn, a rule →
/// units of a side put on free tiles near the first of <see cref="Near"/> that side holds; then instruction).</summary>
public sealed class WarEvent
{
    public string On, When = "", Tile, To, TileSide, Attacker, Side, Action, Fragment, Instruction;
    public int Phase = 1, Turn = 1;
    public bool Once = true;
    /// <summary>"land": the units, each with its own rule (checked when they land).</summary>
    public List<LandUnit> Units;
    /// <summary>"land": where, in order of preference (the first tile the landing side holds is the anchor).</summary>
    public List<string> Near;
    /// <summary>"land": only on tiles with no unit of the other side next to them.</summary>
    public bool Quiet = true;
    /// <summary>"land": the yes/no memory item that says it has happened (so a loaded save doesn't land it twice).</summary>
    public string Flag;
}
public sealed class LandUnit { public string Unit, When = ""; }
public sealed class Blockade { public List<string> Triggers = new(), Blocked = new(); }
/// <summary>An objective: its own kit item (kit/Objective.json, <see cref="ObjectiveKit"/>), or, in a war operation, a
/// reference to one (only <see cref="Name"/> and <see cref="StartWithOperation"/>; <see cref="Ref"/> is true) or an
/// objective written inline (the older shape, with its own tile).</summary>
public sealed class ObjectiveSpec
{
    public string Name, Title = "", Description = "", Tile, OnStart = "", OnComplete = "", Mod;
    /// <summary>Started when the operation's phase is set up (otherwise by StartObjective("name") in a change).</summary>
    public bool StartWithOperation;
    /// <summary>A war operation's reference to an objective of kit/Objective.json.</summary>
    public bool Ref;
    public ObjectiveSpec With(bool start) => new() { Name = Name, Title = Title, Description = Description, Tile = Tile, OnStart = OnStart, OnComplete = OnComplete, Mod = Mod, StartWithOperation = start };
}
/// <summary>Per-operation values of the game's war configuration; null keeps the game's.</summary>
public sealed class WarSettings
{
    public int? TurnLimit, ReinforcementThreshold, ReinforcementCount, ParatrooperChance, AirStrikeDamage, AirSupportValue,
        EnemyAirStrikeChance, EnemyAirStrikeChanceIncrease;
    public string MusicIntro, MusicLoop;
    public List<Blockade> Blockades;
    public bool Any => TurnLimit != null || ReinforcementThreshold != null || ReinforcementCount != null || ParatrooperChance != null
        || AirStrikeDamage != null || AirSupportValue != null || EnemyAirStrikeChance != null || EnemyAirStrikeChanceIncrease != null
        || MusicIntro != null || MusicLoop != null || Blockades != null;
}

/// <summary>A war operation's board. As read from a kit file, a null list means "the template's"; after
/// <see cref="WarKit.Resolve"/> every list is filled in.</summary>
public sealed class WarOpSpec
{
    public string Operation, Template = WarKit.DefaultTemplate, Mod;
    /// <summary>The operation is one of the game's own (Operation_1, Operation_2, Operation_Tutorial): the mod rebalances
    /// it rather than building it. Its template is the game's operation itself; the parts of the board the mod gives
    /// replace the game's (<see cref="WarKit.OverParts"/>), the rest stays the game's as it is, and the mod's events are
    /// added to the game's. Set when the kit file is committed (Kit.Commit).</summary>
    public bool OverGame;
    /// <summary>The mod war map (kit/WarMap.json) the operation is fought on, or null for the game's Pales map.</summary>
    public string Map;
    public List<string> Tiles;
    public List<List<string>> SupplyLines;
    public List<TileGroup> TileSetups, TileOverrides;
    public List<UnitGroup> EnemyUnits, EnemyUnitOverrides, PlayerCities, EnemyCities;
    public List<WarEvent> Events;
    public List<ObjectiveSpec> Objectives;
    public WarSettings Settings;
    /// <summary>A number memory item kept at the count of land tiles the player holds while the operation is on the table.</summary>
    public string TilesHeld;
    /// <summary>A text memory item kept at the land tiles the player holds ("3,17,42"), written whenever the tiles are
    /// counted (on the war map and when a phase is settled) and kept after the operation ends, so a rule or a map paint
    /// can follow the ground (<see cref="HeldList"/>).</summary>
    public string HeldTiles;
    /// <summary>The phase as fought, kept by the runtime in number memory items: land tiles the player took and lost
    /// against the board the phase began with, and each side's losses since it began; and where it began (a text item).</summary>
    public string TilesTaken, TilesLost, PhaseOurLosses, PhaseEnemyLosses, PhaseStart;
    /// <summary>Phases settled without the war map while a rule holds (<see cref="WarSettleKit"/>), or null.</summary>
    public SettleSpec Settle;
    /// <summary>Problems that leave a part out but keep the operation (reported with the file's problems).</summary>
    public List<string> Notes = new();
}

public static class WarKit
{
    public const int Format = 1;
    public const string FileType = "WarOperation";
    public const string DefaultTemplate = "Operation_1";
    public static readonly string[] TileTypes = { "Land", "Sea" }, Grounds = { "Default", "Mountain" }, Sides = { "Player", "Enemy", "EmptySea" },
        Defences = { "None", "DefencePoint", "FortifiedDefencePoint", "CitySurroundings", "City", "KeyLocation" },
        Flags = { "deployment", "border", "shore", "antiAir", "coastalArtillery", "enemyAirfield", "supplyBroken" },
        EventKinds = { "turn", "capture", "battle", "unitAction", "land" },
        Actions = { "None", "Move", "Fortify", "Swap", "SupportLandBattleAttackerFromSea", "SupportLandBattleDefenderFromSea",
                    "SupportAttacker", "SupportDefender", "Overrun", "StartBattle", "Retreat" };
    internal static readonly Regex NameRx = new("^[A-Za-z0-9_]+$");
    internal static readonly Regex VarRx = new(@"^[A-Za-z_]\w*\.[A-Za-z_]\w*$");

    /// <summary>Reads a kit/WarOperation.json document. Throws (so the mod is left out whole) when the file is not a
    /// kit file this runtime can read; an item with a problem is skipped and described in <paramref name="problems"/>.</summary>
    public static List<WarOpSpec> Parse(JsonElement root, string modId, List<string> problems)
    {
        if (root.ValueKind != JsonValueKind.Object) throw new FormatException("a kit file must be a JSON object {\"format\": 1, \"items\": [...]}");
        int format = root.TryGetProperty("format", out var f) && f.ValueKind == JsonValueKind.Number && f.TryGetInt32(out var fi) ? fi : 1;
        if (format > Format) throw new FormatException($"kit/{FileType}.json is format {format}, newer than this runtime reads ({Format}); update the mod kit runtime");
        if (!root.TryGetProperty("items", out var items) || items.ValueKind != JsonValueKind.Array) throw new FormatException("a kit file needs an \"items\" list");
        var list = new List<WarOpSpec>();
        var seen = new HashSet<string>(StringComparer.Ordinal);
        int n = 0;
        foreach (var it in items.EnumerateArray())
        {
            n++;
            var where = $"operation {n}";
            if (it.ValueKind != JsonValueKind.Object) { problems.Add($"{where} is not an object; skipped"); continue; }
            var mine = new List<string>();
            var op = ReadOp(it, mine);
            op.Mod = modId;
            if (op.Operation != null) where = $"operation '{op.Operation}'";
            if (op.Operation != null && !seen.Add(op.Operation)) mine.Add("appears twice in the file");
            if (mine.Count > 0) { problems.Add($"{where}: {string.Join("; ", mine)}; skipped"); continue; }
            foreach (var note in op.Notes) problems.Add($"{where}: {note}");
            list.Add(op);
        }
        return list;
    }

    static WarOpSpec ReadOp(JsonElement it, List<string> p)
    {
        var op = new WarOpSpec
        {
            Operation = Str(it, "operation"),
            Template = Str(it, "template") ?? DefaultTemplate,
        };
        if (op.Operation == null) p.Add("has no \"operation\" (the OperationData name it builds the board for)");
        else if (!NameRx.IsMatch(op.Operation)) p.Add("\"operation\" may only use letters, digits and _");
        if (!NameRx.IsMatch(op.Template)) p.Add("\"template\" may only use letters, digits and _");
        op.Map = Str(it, "map");
        if (op.Map != null && !NameRx.IsMatch(op.Map)) p.Add("\"map\" may only use letters, digits and _");
        op.TilesHeld = Str(it, "tilesHeld");
        if (op.TilesHeld != null && !VarRx.IsMatch(op.TilesHeld)) { p.Add("\"tilesHeld\" must be a memory item name (Set.Name)"); op.TilesHeld = null; }
        string Var(string key)
        {
            var v = Str(it, key);
            if (v != null && !VarRx.IsMatch(v)) { p.Add($"\"{key}\" must be a memory item name (Set.Name)"); return null; }
            return v;
        }
        op.TilesTaken = Var("tilesTaken"); op.TilesLost = Var("tilesLost"); op.PhaseOurLosses = Var("phaseOurLosses");
        op.PhaseEnemyLosses = Var("phaseEnemyLosses"); op.PhaseStart = Var("phaseStart"); op.HeldTiles = Var("heldTiles");
        if (it.TryGetProperty("tiles", out var t)) op.Tiles = StrList(t, "tiles", p);
        if (it.TryGetProperty("supplyLines", out var sl))
        {
            op.SupplyLines = new();
            if (sl.ValueKind != JsonValueKind.Array) p.Add("\"supplyLines\" must be a list of tile lists");
            else foreach (var line in sl.EnumerateArray())
            {
                var tiles = StrList(line, "a supply line", p);
                if (tiles == null) continue;
                if (tiles.Count < 2) p.Add("a supply line needs at least two tiles");
                op.SupplyLines.Add(tiles);
            }
        }
        op.TileSetups = TileGroups(it, "tileSetups", p);
        op.TileOverrides = TileGroups(it, "tileOverrides", p);
        op.EnemyUnits = UnitGroups(it, "enemyUnits", "Enemy", p);
        op.EnemyUnitOverrides = UnitGroups(it, "enemyUnitOverrides", "Enemy", p);
        op.PlayerCities = UnitGroups(it, "playerCities", "Player", p);
        op.EnemyCities = UnitGroups(it, "enemyCities", "Enemy", p);
        if (it.TryGetProperty("events", out var ev))
        {
            op.Events = new();
            if (ev.ValueKind != JsonValueKind.Array) p.Add("\"events\" must be a list");
            else foreach (var e in ev.EnumerateArray()) { var x = ReadEvent(e, p); if (x != null) op.Events.Add(x); }
        }
        if (it.TryGetProperty("objectives", out var ob))
        {
            op.Objectives = new();
            if (ob.ValueKind != JsonValueKind.Array) p.Add("\"objectives\" must be a list");
            else foreach (var o in ob.EnumerateArray())
            {
                if (o.ValueKind == JsonValueKind.String)
                {
                    // A reference to kit/Objective.json, started with the operation.
                    var rn = o.GetString();
                    if (!NameRx.IsMatch(rn ?? "")) { p.Add("an objective needs a \"name\" of letters, digits and _"); continue; }
                    op.Objectives.Add(new ObjectiveSpec { Name = rn, Ref = true, StartWithOperation = true });
                    continue;
                }
                if (o.ValueKind != JsonValueKind.Object) { p.Add("an objective is not an object"); continue; }
                if (Str(o, "tile") == null && Str(o, "name") is string refName)
                {
                    if (!NameRx.IsMatch(refName)) { p.Add("an objective needs a \"name\" of letters, digits and _"); continue; }
                    op.Objectives.Add(new ObjectiveSpec { Name = refName, Ref = true, StartWithOperation = !(o.TryGetProperty("startWithOperation", out var rs) && rs.ValueKind == JsonValueKind.False) });
                    continue;
                }
                var x = new ObjectiveSpec
                {
                    Name = Str(o, "name"), Title = Str(o, "title") ?? "", Description = Str(o, "description") ?? "", Tile = Str(o, "tile"),
                    OnStart = Str(o, "onStart") ?? "", OnComplete = Str(o, "onComplete") ?? "",
                    StartWithOperation = o.TryGetProperty("startWithOperation", out var sw) && sw.ValueKind == JsonValueKind.True,
                };
                if (x.Name == null || !NameRx.IsMatch(x.Name)) { p.Add("an objective needs a \"name\" of letters, digits and _"); continue; }
                if (x.Tile == null) { p.Add($"objective '{x.Name}' has no tile"); continue; }
                op.Objectives.Add(x);
            }
        }
        if (it.TryGetProperty("settle", out var se) && se.ValueKind != JsonValueKind.Null)
        {
            var sp = new List<string>();
            op.Settle = WarSettleKit.Read(se, sp);
            op.Notes.AddRange(sp.Select(x => $"settled without the map: {x}"));
            // Without a rule, the enemy's strength, forces or outcomes, nothing can be settled: that part is left out.
            if (op.Settle != null && (string.IsNullOrWhiteSpace(op.Settle.When) || string.IsNullOrWhiteSpace(op.Settle.Enemy) || op.Settle.Forces.Count == 0 || op.Settle.Outcomes.Count == 0))
            { op.Settle = null; op.Notes.Add("settled without the map: left out; the phases are fought on the map"); }
        }
        if (it.TryGetProperty("settings", out var st))
        {
            if (st.ValueKind != JsonValueKind.Object) p.Add("\"settings\" must be an object");
            else
            {
                var s = new WarSettings
                {
                    TurnLimit = Int(st, "turnLimit", 1, 99, p), ReinforcementThreshold = Int(st, "reinforcementThreshold", 0, 999, p),
                    ReinforcementCount = Int(st, "reinforcementCount", 0, 99, p), ParatrooperChance = Int(st, "paratrooperChance", 0, 100, p),
                    AirStrikeDamage = Int(st, "airStrikeDamage", 0, 99, p), AirSupportValue = Int(st, "airSupportValue", 0, 99, p),
                    EnemyAirStrikeChance = Int(st, "enemyAirStrikeChance", 0, 100, p), EnemyAirStrikeChanceIncrease = Int(st, "enemyAirStrikeChanceIncrease", 0, 100, p),
                    MusicIntro = Str(st, "musicIntro"), MusicLoop = Str(st, "musicLoop"),
                };
                if (st.TryGetProperty("blockades", out var bl))
                {
                    s.Blockades = new();
                    if (bl.ValueKind != JsonValueKind.Array) p.Add("\"settings.blockades\" must be a list");
                    else foreach (var b in bl.EnumerateArray())
                    {
                        var tr = b.ValueKind == JsonValueKind.Object && b.TryGetProperty("triggers", out var x1) ? StrList(x1, "blockade triggers", p) : null;
                        var bk = b.ValueKind == JsonValueKind.Object && b.TryGetProperty("blocked", out var x2) ? StrList(x2, "blocked tiles", p) : null;
                        if (tr == null || bk == null || tr.Count == 0 || bk.Count == 0) { p.Add("a blockade needs \"triggers\" and \"blocked\" tiles"); continue; }
                        s.Blockades.Add(new Blockade { Triggers = tr, Blocked = bk });
                    }
                }
                op.Settings = s;
            }
        }
        return op;
    }

    static WarEvent ReadEvent(JsonElement e, List<string> p)
    {
        if (e.ValueKind != JsonValueKind.Object) { p.Add("an event is not an object"); return null; }
        var x = new WarEvent
        {
            On = Str(e, "on"), When = Str(e, "when") ?? "", Tile = Str(e, "tile"), To = Str(e, "to"), TileSide = Str(e, "tileSide"),
            Attacker = Str(e, "attacker"), Side = Str(e, "side"), Action = Str(e, "action"), Fragment = Str(e, "fragment"), Instruction = Str(e, "instruction"),
            Once = !(e.TryGetProperty("once", out var o) && o.ValueKind == JsonValueKind.False),
        };
        if (!EventKinds.Contains(x.On)) { p.Add($"an event has \"on\": \"{x.On}\"; use one of {string.Join(", ", EventKinds)}"); return null; }
        string bad = null;
        switch (x.On)
        {
            case "turn":
                x.Phase = Int(e, "phase", 1, 99, p) ?? 1; x.Turn = Int(e, "turn", 1, 99, p) ?? 1;
                if (x.Fragment == null) bad = "a turn event needs a \"fragment\"";
                break;
            case "capture":
                x.To ??= "Player";
                if (x.Tile == null || (x.Fragment == null && x.Instruction == null)) bad = "a capture event needs \"tile\" and a \"fragment\" or an \"instruction\"";
                else if (!Sides.Contains(x.To)) bad = $"\"to\" is {x.To}; use Player or Enemy";
                break;
            case "battle":
                x.TileSide ??= "Enemy"; x.Attacker ??= "Player";
                if (x.Tile == null || x.Fragment == null) bad = "a battle event needs \"tile\" and \"fragment\"";
                else if (!Sides.Contains(x.TileSide) || !Sides.Contains(x.Attacker)) bad = "\"tileSide\" and \"attacker\" are Player or Enemy";
                break;
            case "land":
                x.Phase = Int(e, "phase", 1, 99, p) ?? 1; x.Turn = Int(e, "turn", 1, 99, p) ?? 1;
                x.Side = Str(e, "side") ?? "Enemy";
                x.Quiet = !(e.TryGetProperty("quiet", out var q) && q.ValueKind == JsonValueKind.False);
                x.Flag = Str(e, "flag");
                x.Near = e.TryGetProperty("near", out var nr) ? StrList(nr, "\"near\"", p) : null;
                x.Units = new();
                if (e.TryGetProperty("units", out var us) && us.ValueKind == JsonValueKind.Array)
                    foreach (var u in us.EnumerateArray())
                    {
                        var un = u.ValueKind == JsonValueKind.String ? u.GetString() : Str(u, "unit");
                        if (un == null) { p.Add("a landing unit needs a \"unit\""); continue; }
                        x.Units.Add(new LandUnit { Unit = un, When = u.ValueKind == JsonValueKind.Object ? Str(u, "when") ?? "" : "" });
                    }
                if (x.Side != "Player" && x.Side != "Enemy") bad = "\"side\" of a landing is Player or Enemy";
                else if (x.Units.Count == 0) bad = "a landing needs \"units\"";
                else if (x.Near == null || x.Near.Count == 0) bad = "a landing needs \"near\" tiles";
                else if (x.Flag == null || !VarRx.IsMatch(x.Flag)) bad = "a landing needs a \"flag\" (the memory item that says it happened)";
                break;
            case "unitAction":
                x.Side ??= "Player"; x.Action ??= "Move";
                if (x.Tile == null || x.Instruction == null) bad = "a unit action event needs \"tile\" and \"instruction\"";
                else if (!Actions.Contains(x.Action)) bad = $"\"action\" is {x.Action}; use one of {string.Join(", ", Actions)}";
                else if (!Sides.Contains(x.Side)) bad = "\"side\" is Player or Enemy";
                break;
        }
        if (bad != null) { p.Add(bad); return null; }
        return x;
    }

    static List<TileGroup> TileGroups(JsonElement it, string name, List<string> p)
    {
        if (!it.TryGetProperty(name, out var gs)) return null;
        var list = new List<TileGroup>();
        if (gs.ValueKind != JsonValueKind.Array) { p.Add($"\"{name}\" must be a list of {{\"when\", \"tiles\"}}"); return list; }
        foreach (var g in gs.EnumerateArray())
        {
            if (g.ValueKind != JsonValueKind.Object || !g.TryGetProperty("tiles", out var ts) || ts.ValueKind != JsonValueKind.Array)
            { p.Add($"a group in \"{name}\" needs a \"tiles\" list"); continue; }
            var grp = new TileGroup { When = Str(g, "when") ?? "" };
            foreach (var t in ts.EnumerateArray())
            {
                if (t.ValueKind != JsonValueKind.Object || Str(t, "tile") == null) { p.Add($"a tile in \"{name}\" has no \"tile\""); continue; }
                var s = new TileSetup
                {
                    Tile = Str(t, "tile"), Type = Str(t, "type"), Ground = Str(t, "ground"), Owner = Str(t, "owner"), Defence = Str(t, "defence"),
                    Fort = Int(t, "fort", 0, 2, p),
                    Flags = t.TryGetProperty("flags", out var fl) ? StrList(fl, "flags", p) : null,
                };
                if (s.Type != null && !TileTypes.Contains(s.Type)) p.Add($"tile {s.Tile}: type {s.Type} is not Land or Sea");
                if (s.Ground != null && !Grounds.Contains(s.Ground)) p.Add($"tile {s.Tile}: ground {s.Ground} is not Default or Mountain");
                if (s.Owner != null && !Sides.Contains(s.Owner)) p.Add($"tile {s.Tile}: owner {s.Owner} is not Player, Enemy or EmptySea");
                if (s.Defence != null && !Defences.Contains(s.Defence)) p.Add($"tile {s.Tile}: defence {s.Defence} is not one of {string.Join(", ", Defences)}");
                foreach (var fl2 in s.Flags ?? new()) if (!Flags.Contains(fl2)) p.Add($"tile {s.Tile}: unknown flag {fl2} (use {string.Join(", ", Flags)})");
                grp.Tiles.Add(s);
            }
            list.Add(grp);
        }
        return list;
    }

    static List<UnitGroup> UnitGroups(JsonElement it, string name, string side, List<string> p)
    {
        if (!it.TryGetProperty(name, out var gs)) return null;
        var list = new List<UnitGroup>();
        if (gs.ValueKind != JsonValueKind.Array) { p.Add($"\"{name}\" must be a list of {{\"when\", \"units\"}}"); return list; }
        foreach (var g in gs.EnumerateArray())
        {
            if (g.ValueKind != JsonValueKind.Object || !g.TryGetProperty("units", out var us) || us.ValueKind != JsonValueKind.Array)
            { p.Add($"a group in \"{name}\" needs a \"units\" list"); continue; }
            var grp = new UnitGroup { When = Str(g, "when") ?? "" };
            foreach (var u in us.EnumerateArray())
            {
                var x = u.ValueKind == JsonValueKind.Object ? new UnitPlace { Tile = Str(u, "tile"), Unit = Str(u, "unit"), Side = Str(u, "side") ?? side } : null;
                if (x == null || x.Tile == null || x.Unit == null) { p.Add($"a unit in \"{name}\" needs \"tile\" and \"unit\""); continue; }
                if (x.Side != "Player" && x.Side != "Enemy") { p.Add($"unit {x.Unit} on {x.Tile}: side {x.Side} is not Player or Enemy"); continue; }
                grp.Units.Add(x);
            }
            list.Add(grp);
        }
        return list;
    }

    /// <summary>The parts of a game operation's board a rebalance (<see cref="WarOpSpec.OverGame"/>) replaces: the lists
    /// it gives, and with its own "tiles" the whole board (the game's lists name tiles it may have left out). The other
    /// parts stay the game's own, with their rules; the mod's events are always added to the game's.</summary>
    public static List<string> OverParts(WarOpSpec mod)
    {
        var all = new[] { "tiles", "supplyLines", "tileSetups", "tileOverrides", "enemyUnits", "enemyUnitOverrides", "playerCities", "enemyCities" };
        if (mod.Tiles != null) return all.ToList();
        var r = new List<string>();
        if (mod.SupplyLines != null) r.Add("supplyLines");
        if (mod.TileSetups != null) r.Add("tileSetups");
        if (mod.TileOverrides != null) r.Add("tileOverrides");
        if (mod.EnemyUnits != null) r.Add("enemyUnits");
        if (mod.EnemyUnitOverrides != null) r.Add("enemyUnitOverrides");
        if (mod.PlayerCities != null) r.Add("playerCities");
        if (mod.EnemyCities != null) r.Add("enemyCities");
        return r;
    }

    /// <summary>
    /// The board the game gets: the mod's operation on top of its template (a game operation, in the same shape).
    /// Tiles, supply lines, tile setups and overrides and units the mod leaves out are the template's; every tile setup
    /// and override is completed from the template's setup of that tile (the game replaces a tile's setup whole).
    /// Events and objectives are the mod's only (a template's events open the game's own scenes). An event whose
    /// "when" rule does not hold now is left out (<paramref name="holds"/> runs the rule; the board is rebuilt each
    /// time a phase is set up). Problems that leave something out go to <paramref name="problems"/>.
    /// </summary>
    public static WarOpSpec Resolve(WarOpSpec mod, WarOpSpec template, Func<string, bool> holds, ISet<string> unitTypes, List<string> problems,
        Func<string, ObjectiveSpec> objective = null, Func<string, string> unitClass = null)
    {
        template ??= new WarOpSpec { Tiles = new(), SupplyLines = new(), TileSetups = new(), TileOverrides = new(), EnemyUnits = new(),
            EnemyUnitOverrides = new(), PlayerCities = new(), EnemyCities = new() };
        // The template's setup of each tile: its unconditional group, else its last one.
        var baseGroup = template.TileSetups?.FirstOrDefault(g => string.IsNullOrWhiteSpace(g.When)) ?? template.TileSetups?.LastOrDefault();
        var baseOf = new Dictionary<string, TileSetup>(StringComparer.Ordinal);
        foreach (var g in Enumerable.Reverse(template.TileSetups ?? new())) foreach (var t in g.Tiles) baseOf[t.Tile] = t;
        if (baseGroup != null) foreach (var t in baseGroup.Tiles) baseOf[t.Tile] = t;
        var known = new HashSet<string>(baseOf.Keys, StringComparer.Ordinal);
        foreach (var t in template.Tiles ?? new()) known.Add(t);

        var r = new WarOpSpec { Operation = mod.Operation, Template = mod.Template, Mod = mod.Mod, Map = mod.Map };
        r.Tiles = (mod.Tiles ?? template.Tiles ?? new()).Distinct(StringComparer.Ordinal).ToList();
        if (known.Count > 0)
            foreach (var t in r.Tiles.Where(t => !known.Contains(t)).ToList()) { problems.Add($"tile {t} is not on the template's map; left out"); r.Tiles.Remove(t); }
        var included = new HashSet<string>(r.Tiles, StringComparer.Ordinal);

        r.SupplyLines = (mod.SupplyLines ?? template.SupplyLines ?? new()).Select(l => l.ToList()).ToList();
        foreach (var line in r.SupplyLines.ToList())
        {
            var off = line.Where(t => !included.Contains(t)).ToList();
            if (off.Count > 0) { problems.Add($"a supply line ({string.Join("-", line)}) uses tiles not in the operation ({string.Join(", ", off)}); left out"); r.SupplyLines.Remove(line); }
        }

        TileSetup Full(TileSetup s)
        {
            var b = baseOf.TryGetValue(s.Tile, out var x) ? x : new TileSetup();
            return new TileSetup
            {
                Tile = s.Tile, Type = s.Type ?? b.Type ?? "Land", Ground = s.Ground ?? b.Ground ?? "Default",
                Owner = s.Owner ?? b.Owner ?? ((s.Type ?? b.Type) == "Sea" ? "EmptySea" : "Player"), Defence = s.Defence ?? b.Defence ?? "None",
                Fort = s.Fort ?? b.Fort ?? 0, Flags = (s.Flags ?? b.Flags ?? new()).Distinct().ToList(),
            };
        }
        List<TileGroup> Groups(List<TileGroup> gs, bool complete)
        {
            var outg = new List<TileGroup>();
            foreach (var g in gs)
            {
                var byTile = new Dictionary<string, TileSetup>(StringComparer.Ordinal);
                foreach (var t in g.Tiles)
                {
                    if (!included.Contains(t.Tile)) { problems.Add($"a tile setup names tile {t.Tile}, which is not in the operation; left out"); continue; }
                    byTile[t.Tile] = t;
                }
                var tiles = complete
                    ? r.Tiles.Select(n => Full(byTile.TryGetValue(n, out var s) ? s : new TileSetup { Tile = n })).ToList()
                    : byTile.Values.Select(Full).ToList();
                outg.Add(new TileGroup { When = g.When ?? "", Tiles = tiles });
            }
            return outg;
        }
        r.TileSetups = Groups(mod.TileSetups ?? template.TileSetups ?? new(), complete: true);
        if (r.TileSetups.Count == 0) r.TileSetups.Add(new TileGroup { Tiles = r.Tiles.Select(n => Full(new TileSetup { Tile = n })).ToList() });
        r.TileOverrides = Groups(mod.TileOverrides ?? template.TileOverrides ?? new(), complete: false);

        // A tile's type, for the unit checks: the first group's (types do not change by rule).
        var typeOf = new Dictionary<string, string>(StringComparer.Ordinal);
        foreach (var t in r.TileSetups[0].Tiles) typeOf[t.Tile] = t.Type;
        // A list taken whole from the template, on the template's own tiles, is the game's data: used as it is.
        List<UnitGroup> Units(List<UnitGroup> mine, List<UnitGroup> theirs, string what, bool city)
        {
            var gs = mine ?? theirs ?? new();
            bool trusted = mine == null && mod.Tiles == null && template != null;
            var outg = new List<UnitGroup>();
            foreach (var g in gs)
            {
                var ng = new UnitGroup { When = g.When ?? "" };
                foreach (var u in g.Units)
                {
                    if (trusted) { ng.Units.Add(new UnitPlace { Tile = u.Tile, Unit = u.Unit, Side = u.Side }); continue; }
                    if (!included.Contains(u.Tile)) { problems.Add($"{what}: {u.Unit} stands on tile {u.Tile}, which is not in the operation; left out"); continue; }
                    if (unitTypes != null && !unitTypes.Contains(u.Unit)) { problems.Add($"{what}: the game has no unit type {u.Unit}; left out"); continue; }
                    var cls = ClassOf(u.Unit, unitClass);
                    bool naval = cls == "NavalUnit";
                    if (typeOf.TryGetValue(u.Tile, out var ty) && (ty == "Sea") != naval && cls != "AirUnit")
                    { problems.Add($"{what}: {u.Unit} can't stand on {(ty == "Sea" ? "sea" : "land")} tile {u.Tile}; left out"); continue; }
                    if (city != (cls == "City")) problems.Add($"{what}: {u.Unit} on {u.Tile} is {(city ? "not a city" : "a city")}; check the list it is in");
                    ng.Units.Add(new UnitPlace { Tile = u.Tile, Unit = u.Unit, Side = u.Side });
                }
                outg.Add(ng);
            }
            return outg;
        }
        r.EnemyUnits = Units(mod.EnemyUnits, template.EnemyUnits, "enemy units", false);
        r.EnemyUnitOverrides = Units(mod.EnemyUnitOverrides, template.EnemyUnitOverrides, "enemy unit changes", false);
        r.PlayerCities = Units(mod.PlayerCities, template.PlayerCities, "player cities", true);
        r.EnemyCities = Units(mod.EnemyCities, template.EnemyCities, "enemy cities", true);

        r.Events = new();
        foreach (var e0 in mod.Events ?? new())
        {
            var e = e0;
            if (e.On == "land")
            {
                // A landing's rule is checked when it is due (each war turn), not when the phase opens.
                var near = e.Near.Where(included.Contains).ToList();
                foreach (var t in e.Near.Where(t => !included.Contains(t))) problems.Add($"a landing names tile {t}, which is not in the operation; left out");
                var units = e.Units.Where(u => unitTypes == null || unitTypes.Contains(u.Unit)).ToList();
                foreach (var u in e.Units.Where(u => unitTypes != null && !unitTypes.Contains(u.Unit))) problems.Add($"a landing: the game has no unit type {u.Unit}; left out");
                foreach (var u in units.Where(u => ClassOf(u.Unit, unitClass) is "City" or "AirUnit").ToList()) { problems.Add($"a landing: {u.Unit} is not a land unit or a ship; left out"); units.Remove(u); }
                if (near.Count == 0 || units.Count == 0) { problems.Add($"a landing in phase {e.Phase} has {(near.Count == 0 ? "no tile" : "no unit")} left; left out"); continue; }
                r.Events.Add(new WarEvent { On = "land", Phase = e.Phase, Turn = e.Turn, When = e.When, Side = e.Side, Quiet = e.Quiet, Flag = e.Flag, Instruction = e.Instruction, Near = near, Units = units, Once = true });
                continue;
            }
            if (e.Tile != null && !included.Contains(e.Tile)) { problems.Add($"a {e.On} event is on tile {e.Tile}, which is not in the operation; left out"); continue; }
            bool on;
            try { on = string.IsNullOrWhiteSpace(e.When) || holds(e.When); }
            catch (Exception x) { problems.Add($"the rule of a {e.On} event ({e.When}) can't be run: {x.Message}; left out"); continue; }
            if (on) r.Events.Add(e);
        }
        r.Objectives = new();
        foreach (var o0 in mod.Objectives ?? new())
        {
            var o = o0;
            if (o.Ref)
            {
                var def = objective?.Invoke(o.Name);
                if (def == null) { problems.Add($"objective {o.Name} is not in any mod's kit/Objective.json; left out"); continue; }
                o = def.With(o0.StartWithOperation);
            }
            if (!included.Contains(o.Tile)) { problems.Add($"objective {o.Name} is on tile {o.Tile}, which is not in the operation; left out"); continue; }
            if (r.Objectives.Any(x => x.Name == o.Name)) continue;
            r.Objectives.Add(o);
        }
        r.Settings = mod.Settings;
        r.Settle = mod.Settle;
        r.TilesHeld = mod.TilesHeld;
        r.TilesTaken = mod.TilesTaken; r.TilesLost = mod.TilesLost; r.PhaseOurLosses = mod.PhaseOurLosses;
        r.PhaseEnemyLosses = mod.PhaseEnemyLosses; r.PhaseStart = mod.PhaseStart; r.HeldTiles = mod.HeldTiles;
        return r;
    }

    /// <summary>Where a phase began, as its memory item keeps it: "phase|our losses|enemy losses|tile,tile,..." (the land
    /// tiles the player held). Kept in the save, so a phase loaded half-way is still compared with its start.</summary>
    public static string PhaseSnapshot(int phase, int ourLosses, int enemyLosses, IEnumerable<string> held) =>
        $"{phase}|{ourLosses}|{enemyLosses}|{string.Join(",", held.OrderBy(t => t, StringComparer.Ordinal))}";

    /// <summary>The land tiles the player holds, as the "held tiles" memory item keeps them: "1,4,17", in tile order.</summary>
    public static string HeldList(IEnumerable<string> held) =>
        string.Join(",", held.Distinct().OrderBy(t => t, Comparer<string>.Create(WarIndex.CompareTiles)));

    /// <summary>A tile's name as the kit writes it ("17"), from the game's token saves ("Tile_17") or the kit's own.</summary>
    public static string Bare(string tile) => tile != null && tile.StartsWith("Tile_", StringComparison.Ordinal) ? tile.Substring(5) : tile;

    /// <summary>Reads <see cref="PhaseSnapshot"/>; false when the text is empty or not one.</summary>
    public static bool ReadSnapshot(string s, out int phase, out int ourLosses, out int enemyLosses, out HashSet<string> held)
    {
        phase = ourLosses = enemyLosses = 0; held = new HashSet<string>(StringComparer.Ordinal);
        var parts = (s ?? "").Split('|');
        if (parts.Length != 4 || !int.TryParse(parts[0], out phase) || !int.TryParse(parts[1], out ourLosses) || !int.TryParse(parts[2], out enemyLosses)) return false;
        foreach (var t in parts[3].Split(',', StringSplitOptions.RemoveEmptyEntries)) held.Add(t);
        return true;
    }

    /// <summary>The land tiles the player took (held now, not at the start) and lost (held at the start, not now).</summary>
    public static (int taken, int lost) PhaseGround(ISet<string> atStart, IEnumerable<string> heldNow)
    {
        var now = new HashSet<string>(heldNow, StringComparer.Ordinal);
        return (now.Count(t => !atStart.Contains(t)), atStart.Count(t => !now.Contains(t)));
    }

    /// <summary>
    /// The changes of capture events that are due when a phase after the first opens. The game opens the phase on the
    /// board the last one left, but hands tiles over on the way without running any event: every deployment tile with no
    /// unit on it goes back to the player. A change made "when tile X is taken" (a yes/no kept in step with the tile)
    /// would then be stale for the whole phase. For each land tile held now and not when the last phase ended
    /// (<paramref name="heldBefore"/>, the operation's "held tiles" as it was left), or the other way round, the changes of
    /// its capture events for its new side, in event order. Scenes are not opened: the game doesn't open them either.
    /// Game-independent, so MergeTest checks it.
    /// </summary>
    public static List<WarEvent> ReopenChanges(IEnumerable<WarEvent> events, ISet<string> heldBefore, ISet<string> heldNow)
    {
        var r = new List<WarEvent>();
        foreach (var e in events)
        {
            if (e.On != "capture" || e.Tile == null || string.IsNullOrWhiteSpace(e.Instruction)) continue;
            bool was = heldBefore.Contains(e.Tile), now = heldNow.Contains(e.Tile);
            if (was != now && e.To == (now ? "Player" : "Enemy")) r.Add(e);
        }
        return r;
    }

    /// <summary>Whether the changes of a capture event are due: always, or, for one that happens only once, while it is not
    /// among those that have run (<paramref name="ran"/>, a list the save keeps: <see cref="WarSaves.OnceSlot"/>). One that
    /// is due and happens only once is added to <paramref name="ran"/>. An event is known by its tile, its side, its rule
    /// and its changes, not by its place in the list, which depends on the rules that hold in the phase.</summary>
    public static bool Due(WarEvent e, ref string ran)
    {
        if (!e.Once) return true;
        uint h = 2166136261;   // FNV-1a: the same in every session
        foreach (var c in e.When + "\n" + e.Instruction) h = (h ^ c) * 16777619;
        var key = $"{e.Tile}{(e.To == "Player" ? '+' : '-')}{h:x8}";
        var list = (ran ?? "").Split(',', StringSplitOptions.RemoveEmptyEntries);
        if (list.Contains(key)) return false;
        ran = string.Join(",", list.Append(key));
        return true;
    }

    /// <summary>A tile of the board as a landing sees it.</summary>
    public sealed class BoardTile
    {
        public string Name, Owner;           // Owner: Player, Enemy or EmptySea
        public bool Sea;
        /// <summary>The side of the token on it (a unit or a city), or null when it is free.</summary>
        public string Unit;
        public List<string> Neighbours = new();
    }

    /// <summary>
    /// Where a landing's units go: the anchor is the first of its "near" tiles that the landing side holds (a sea tile
    /// counts as held), else the first. Each unit takes the free tile nearest the anchor (by steps across the board,
    /// then by name) that its side holds, land for a land unit and sea for a ship, and with "quiet" no tile of the other
    /// side next to it (out of contact, behind the lines). A unit with no such tile left doesn't land. Game-independent, so MergeTest checks it.
    /// </summary>
    public static List<(string unit, string tile)> PlaceLanding(WarEvent e, IList<string> units, IDictionary<string, BoardTile> board,
        Func<string, string> unitClass, out string anchor)
    {
        var placed = new List<(string, string)>();
        anchor = null;
        bool Holds(BoardTile t) => t.Sea || t.Owner == e.Side;
        foreach (var n in e.Near) if (board.TryGetValue(n, out var t) && Holds(t)) { anchor = n; break; }
        anchor ??= e.Near.FirstOrDefault(board.ContainsKey);
        if (anchor == null) return placed;
        // Steps from the anchor.
        var dist = new Dictionary<string, int>(StringComparer.Ordinal) { [anchor] = 0 };
        var q = new Queue<string>(); q.Enqueue(anchor);
        while (q.Count > 0)
        {
            var c = q.Dequeue();
            foreach (var nb in board[c].Neighbours) if (board.ContainsKey(nb) && !dist.ContainsKey(nb)) { dist[nb] = dist[c] + 1; q.Enqueue(nb); }
        }
        string other = e.Side == "Player" ? "Enemy" : "Player";
        var taken = new HashSet<string>(StringComparer.Ordinal);
        bool Free(BoardTile t, bool sea) =>
            t.Sea == sea && t.Unit == null && !taken.Contains(t.Name) && (sea || t.Owner == e.Side) &&
            (!e.Quiet || !t.Neighbours.Any(n => board.TryGetValue(n, out var x) && x.Owner == other));
        foreach (var u in units)
        {
            bool sea = ClassOf(u, unitClass) == "NavalUnit";
            var best = board.Values.Where(t => dist.ContainsKey(t.Name) && Free(t, sea))
                .OrderBy(t => dist[t.Name]).ThenBy(t => t.Name, Comparer<string>.Create(WarIndex.CompareTiles)).FirstOrDefault();
            if (best == null) continue;
            taken.Add(best.Name);
            placed.Add((u, best.Name));
        }
        return placed;
    }

    /// <summary>A unit type's class (LandUnit, NavalUnit, City, AirUnit): a mod unit type's own (by
    /// <paramref name="unitClass"/>), else from the game's naming (NavalUnit_…, City_…).</summary>
    public static string ClassOf(string unit, Func<string, string> unitClass = null)
    {
        var c = unitClass?.Invoke(unit);
        if (c != null) return c;
        foreach (var k in new[] { "NavalUnit", "AirUnit", "City", "LandUnit" }) if (unit.StartsWith(k + "_", StringComparison.Ordinal)) return k;
        return "LandUnit";
    }

    // --- JSON helpers ---
    internal static string Str(JsonElement e, string name) =>
        e.ValueKind == JsonValueKind.Object && e.TryGetProperty(name, out var v) && v.ValueKind == JsonValueKind.String ? v.GetString() : null;
    internal static int? Int(JsonElement e, string name, int min, int max, List<string> p)
    {
        if (e.ValueKind != JsonValueKind.Object || !e.TryGetProperty(name, out var v) || v.ValueKind == JsonValueKind.Null) return null;
        if (v.ValueKind != JsonValueKind.Number || !v.TryGetInt32(out var i)) { p.Add($"\"{name}\" must be a whole number"); return null; }
        if (i < min || i > max) { p.Add($"\"{name}\" is {i}; it must be from {min} to {max}"); return Math.Clamp(i, min, max); }
        return i;
    }
    internal static List<string> StrList(JsonElement e, string what, List<string> p)
    {
        if (e.ValueKind != JsonValueKind.Array) { p.Add($"{what} must be a list of names"); return null; }
        var l = new List<string>();
        foreach (var x in e.EnumerateArray())
            if (x.ValueKind == JsonValueKind.String) l.Add(x.GetString());
            else if (x.ValueKind == JsonValueKind.Number) l.Add(x.GetRawText());   // tile names are numbers as text ("12"); forgive 12
            else p.Add($"{what} holds something that is not a name");
        return l;
    }
}
