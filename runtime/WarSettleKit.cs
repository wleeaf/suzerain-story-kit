using System.Text.Json;

namespace ModKit.Runtime;

// A war operation's phases settled without the war map ("settle" in kit/WarOperation.json). Game-independent (no Unity
// or game types), so MergeTest checks the parsing, the choice of outcome, the ground and the losses without the game.
// WarSettleBridge does it in the game.

/// <summary>One kind of unit of the player's army counted in its strength (and losing its share).</summary>
public sealed class SettleForce { public string Unit, When = ""; public double Weight = 1; }
/// <summary>A tile the phase aims at, while its rule holds.</summary>
public sealed class SettleTarget { public string Tile, When = ""; }
/// <summary>A result a settled phase can have: the first whose "at least" the strength ratio reaches and whose rule holds.</summary>
public sealed class SettleOutcome
{
    public string Name = "", When = "", Ground = "none", Instruction;
    public double AtLeast;
    /// <summary>Rings of tiles around the road taken ("all", "nearest", "halfway"), or how deep the front falls back ("fallback").</summary>
    public int Rings = 1;
    /// <summary>"fallback": the nearest city the player holds on the front is lost too.</summary>
    public bool LoseCity;
    /// <summary>Each kind of unit counted loses one in this many (0: none); at least one unit when <see cref="AtLeastOne"/>.</summary>
    public int LossShare;
    public bool AtLeastOne = true;
    /// <summary>The enemy loses this share (in %) of its strength, in units.</summary>
    public int EnemyShare;
}
/// <summary>A token on a board being settled: where it stands, its side, whether it is a city (cities never move) and
/// whether it was lost.</summary>
public class SettleUnit { public string Tile, Side; public bool City, Gone; }

public sealed class SettleSpec
{
    /// <summary>A phase is settled without the war map while this holds (checked when the player opens it).</summary>
    public string When = "";
    public List<SettleForce> Forces = new();
    /// <summary>Expressions (the game's syntax): our strength is multiplied by <see cref="Boost"/> (empty: 1); the enemy's
    /// strength is <see cref="Enemy"/>.</summary>
    public string Boost = "", Enemy = "";
    /// <summary>The ratio is multiplied by a random factor within ± this many percent.</summary>
    public int Luck;
    public List<SettleTarget> Targets = new();
    public List<SettleOutcome> Outcomes = new();
    /// <summary>Memory items: the strength ratio (×100), the outcome's name, and yes when the last phase was settled.</summary>
    public string Ratio, Outcome, Settled;
}

public static class WarSettleKit
{
    public static readonly string[] Grounds = { "all", "nearest", "halfway", "none", "fallback" };

    public static SettleSpec Read(JsonElement s, List<string> p)
    {
        if (s.ValueKind != JsonValueKind.Object) { p.Add("\"settle\" must be an object"); return null; }
        var x = new SettleSpec { When = WarKit.Str(s, "when") ?? "", Boost = WarKit.Str(s, "boost") ?? "", Enemy = WarKit.Str(s, "enemy") ?? "",
            Luck = WarKit.Int(s, "luck", 0, 90, p) ?? 0 };
        string Var(string key)
        {
            var v = WarKit.Str(s, key);
            if (v != null && !WarKit.VarRx.IsMatch(v)) { p.Add($"\"settle.{key}\" must be a memory item name (Set.Name)"); return null; }
            return v;
        }
        x.Ratio = Var("ratio"); x.Outcome = Var("outcome"); x.Settled = Var("settled");
        if (string.IsNullOrWhiteSpace(x.When)) p.Add("\"settle\" has no \"when\": no phase would ever be settled");
        if (string.IsNullOrWhiteSpace(x.Enemy)) p.Add("\"settle\" has no \"enemy\" strength");
        if (s.TryGetProperty("forces", out var fs) && fs.ValueKind == JsonValueKind.Array)
            foreach (var f in fs.EnumerateArray())
            {
                var u = WarKit.Str(f, "unit");
                if (u == null || !WarKit.NameRx.IsMatch(u)) { p.Add("a settle force needs a \"unit\" (a unit type name)"); continue; }
                double w = f.TryGetProperty("weight", out var we) && we.ValueKind == JsonValueKind.Number ? we.GetDouble() : 1;
                if (w < 0 || w > 100) { p.Add($"the weight of {u} must be from 0 to 100"); w = Math.Clamp(w, 0, 100); }
                x.Forces.Add(new SettleForce { Unit = u, Weight = w, When = WarKit.Str(f, "when") ?? "" });
            }
        if (x.Forces.Count == 0) p.Add("\"settle\" counts no forces of the player");
        if (s.TryGetProperty("targets", out var ts) && ts.ValueKind == JsonValueKind.Array)
            foreach (var t in ts.EnumerateArray())
            {
                var tile = WarKit.Str(t, "tile") ?? (t.TryGetProperty("tile", out var tn) && tn.ValueKind == JsonValueKind.Number ? tn.GetRawText() : null);
                if (tile == null) { p.Add("a settle target has no \"tile\""); continue; }
                x.Targets.Add(new SettleTarget { Tile = tile, When = WarKit.Str(t, "when") ?? "" });
            }
        if (s.TryGetProperty("outcomes", out var os) && os.ValueKind == JsonValueKind.Array)
            foreach (var o in os.EnumerateArray())
            {
                if (o.ValueKind != JsonValueKind.Object) { p.Add("a settle outcome is not an object"); continue; }
                var g = WarKit.Str(o, "ground") ?? "none";
                if (!Grounds.Contains(g)) { p.Add($"a settle outcome's \"ground\" is \"{g}\"; it must be one of {string.Join(", ", Grounds)}"); g = "none"; }
                x.Outcomes.Add(new SettleOutcome
                {
                    Name = WarKit.Str(o, "name") ?? "", When = WarKit.Str(o, "when") ?? "", Ground = g, Instruction = WarKit.Str(o, "instruction"),
                    AtLeast = o.TryGetProperty("atLeast", out var al) && al.ValueKind == JsonValueKind.Number ? al.GetDouble() : 0,
                    Rings = WarKit.Int(o, "rings", 0, 9, p) ?? 1, LoseCity = o.TryGetProperty("loseCity", out var lc) && lc.ValueKind == JsonValueKind.True,
                    LossShare = WarKit.Int(o, "lossShare", 0, 99, p) ?? 0, AtLeastOne = !(o.TryGetProperty("atLeastOne", out var a1) && a1.ValueKind == JsonValueKind.False),
                    EnemyShare = WarKit.Int(o, "enemyShare", 0, 100, p) ?? 0,
                });
            }
        if (x.Outcomes.Count == 0) p.Add("\"settle\" has no outcomes");
        return x;
    }

    /// <summary>The outcome of a settled phase: the first whose "at least" the ratio reaches and whose rule holds; if none,
    /// the last whose rule holds (the worst), else the last.</summary>
    public static SettleOutcome Pick(double ratio, IList<SettleOutcome> outs, Func<string, bool> holds)
    {
        foreach (var o in outs) if (ratio >= o.AtLeast && holds(o.When)) return o;
        return outs.LastOrDefault(o => holds(o.When)) ?? outs.LastOrDefault();
    }

    /// <summary>The random factor of a ratio for a phase: within ± luck percent, the same every time the same phase of the
    /// same operation is settled in the same turn (a loaded save gives the same result).</summary>
    public static double LuckFactor(int luck, string operation, int phase, int turn)
    {
        if (luck <= 0) return 1;
        int seed = 17;
        foreach (var c in operation ?? "") seed = unchecked(seed * 31 + c);
        seed = unchecked(seed * 31 + phase * 977 + turn * 7919);
        var r = new Random(seed).NextDouble();
        return 1 + (r * 2 - 1) * luck / 100.0;
    }

    /// <summary>Each kind's losses: one in <paramref name="share"/> of what it has (none when share is 0); when nothing is
    /// lost and <paramref name="atLeastOne"/>, one unit of the biggest kind.</summary>
    public static Dictionary<string, int> Losses(IReadOnlyDictionary<string, int> counts, int share, bool atLeastOne)
    {
        var lost = new Dictionary<string, int>(StringComparer.Ordinal);
        if (share > 0) foreach (var (u, n) in counts) if (n / share > 0) lost[u] = n / share;
        if (lost.Count == 0 && atLeastOne)
        {
            var big = counts.Where(kv => kv.Value > 0).OrderByDescending(kv => kv.Value).ThenBy(kv => kv.Key, StringComparer.Ordinal).FirstOrDefault();
            if (big.Key != null) lost[big.Key] = 1;
        }
        return lost;
    }

    // --- the ground ---

    static bool Land(WarKit.BoardTile t) => t != null && !t.Sea;
    static bool Ours(IDictionary<string, WarKit.BoardTile> b, string n) => b.TryGetValue(n, out var t) && Land(t) && t.Owner == "Player";
    static bool Theirs(IDictionary<string, WarKit.BoardTile> b, string n) => b.TryGetValue(n, out var t) && Land(t) && t.Owner == "Enemy";

    /// <summary>The road from the player's nearest land tile to <paramref name="target"/>: the enemy land tiles in order,
    /// the player's side first and the target last. Other cities are gone around when the ground allows.
    /// <paramref name="front"/> is the player's tile it starts from.</summary>
    public static List<string> Road(IDictionary<string, WarKit.BoardTile> b, string target, ISet<string> cities, out string front)
    {
        var road = Bfs(b, target, cities, out front) ?? Bfs(b, target, new HashSet<string>(), out front);
        return road ?? new List<string>();
    }

    static List<string> Bfs(IDictionary<string, WarKit.BoardTile> b, string target, ISet<string> avoid, out string front)
    {
        front = null;
        if (target == null || !b.TryGetValue(target, out var tt) || !Land(tt)) return null;
        var prev = new Dictionary<string, string>(StringComparer.Ordinal) { [target] = null };
        var q = new Queue<string>(); q.Enqueue(target);
        while (q.Count > 0)
        {
            var cur = q.Dequeue();
            if (cur != target && Ours(b, cur))
            {
                front = cur;
                var road = new List<string>();
                for (var c = prev[cur]; c != null; c = prev[c]) road.Add(c);
                return road;
            }
            foreach (var nb in b[cur].Neighbours.OrderBy(x => x, Comparer<string>.Create(WarIndex.CompareTiles)))
            {
                if (prev.ContainsKey(nb) || !b.TryGetValue(nb, out var t) || !Land(t) || (avoid.Contains(nb) && t.Owner != "Player")) continue;
                prev[nb] = cur;
                q.Enqueue(nb);
            }
        }
        return null;
    }

    /// <summary>The enemy's land tiles within <paramref name="rings"/> steps of these, cities left out (a city changes
    /// hands only as a target): the band an advance clears on either side of its road.</summary>
    public static List<string> Band(IDictionary<string, WarKit.BoardTile> b, IEnumerable<string> tiles, int rings, ISet<string> cities)
    {
        var seen = new HashSet<string>(tiles, StringComparer.Ordinal);
        var edge = seen.ToList();
        var band = new List<string>();
        for (int r = 0; r < rings; r++)
        {
            var next = new List<string>();
            foreach (var t in edge)
            {
                if (!b.TryGetValue(t, out var bt)) continue;
                foreach (var n in bt.Neighbours) if (!seen.Contains(n) && Theirs(b, n) && !cities.Contains(n) && !next.Contains(n)) next.Add(n);
            }
            next.Sort(WarIndex.CompareTiles);
            edge = next;
            seen.UnionWith(edge);
            band.AddRange(edge);
        }
        return band;
    }

    /// <summary>The player's land tiles on the front facing the target: <paramref name="front"/> and those beside it that
    /// touch the enemy, <paramref name="depth"/> deep. Cities left out.</summary>
    public static List<string> FrontStretch(IDictionary<string, WarKit.BoardTile> b, string front, int depth, ISet<string> cities)
    {
        var lost = new HashSet<string>(StringComparer.Ordinal);
        var stretch = new List<string> { front };
        stretch.AddRange(b[front].Neighbours.Where(n => Ours(b, n) && b[n].Neighbours.Any(m => Theirs(b, m))));
        var edge = stretch.Where(n => !cities.Contains(n)).Distinct().ToList();
        for (int d = 0; d < depth && edge.Count > 0; d++)
        {
            lost.UnionWith(edge);
            var next = new List<string>();
            foreach (var t in edge) foreach (var n in b[t].Neighbours) if (Ours(b, n) && !lost.Contains(n) && !cities.Contains(n) && !next.Contains(n)) next.Add(n);
            edge = next;
        }
        return lost.OrderBy(n => n, Comparer<string>.Create(WarIndex.CompareTiles)).ToList();
    }

    /// <summary>The enemy's land tile on the front (beside the player's ground, not a city) nearest to
    /// <paramref name="target"/> over land, as a list of one (none when the enemy holds no such tile).</summary>
    public static List<string> FrontNearest(IDictionary<string, WarKit.BoardTile> b, string target, ISet<string> cities)
    {
        if (target == null || !b.ContainsKey(target)) return new List<string>();
        var dist = new Dictionary<string, int>(StringComparer.Ordinal) { [target] = 0 };
        var q = new Queue<string>(); q.Enqueue(target);
        while (q.Count > 0)
        {
            var c = q.Dequeue();
            foreach (var nb in b[c].Neighbours)
                if (!dist.ContainsKey(nb) && b.TryGetValue(nb, out var t) && Land(t)) { dist[nb] = dist[c] + 1; q.Enqueue(nb); }
        }
        var best = dist.Keys.Where(t => t != target && Theirs(b, t) && !cities.Contains(t) && b[t].Neighbours.Any(n => Ours(b, n)))
            .OrderBy(t => dist[t]).ThenBy(t => t, Comparer<string>.Create(WarIndex.CompareTiles)).FirstOrDefault();
        return best == null ? new List<string>() : new List<string> { best };
    }

    /// <summary>
    /// The tiles that change hands for an outcome, in order, as (tile, new owner). The targets are those the enemy holds,
    /// nearest first (by the road to them). "all": every target, the road to it and <c>rings</c> rings of tiles around both;
    /// "nearest": the nearest target the same way; "halfway": half the road to the nearest target (never the target) and
    /// the rings around that stretch (a target with no ground on the way: the next one; none has: the front tile nearest it); "none": nothing; "fallback": the player's front facing the nearest target falls back
    /// <c>rings</c> deep, and with "lose a city" the nearest city the player holds next to the enemy is lost.
    /// The board is changed as it goes.
    /// </summary>
    public static List<(string tile, string owner)> Ground(IDictionary<string, WarKit.BoardTile> b, IEnumerable<string> targets, SettleOutcome o, ISet<string> cities)
    {
        var changed = new List<(string, string)>();
        void Set(IEnumerable<string> tiles, string owner)
        {
            foreach (var t in tiles.ToList())
                if (b.TryGetValue(t, out var x) && Land(x) && x.Owner != owner) { x.Owner = owner; changed.Add((t, owner)); }
        }
        var left = targets.Where(t => Theirs(b, t)).Distinct().Select(t => (t, n: Road(b, t, cities, out _).Count)).Where(x => x.n > 0)
            .OrderBy(x => x.n).ThenBy(x => x.t, Comparer<string>.Create(WarIndex.CompareTiles)).Select(x => x.t).ToList();
        var focus = left.FirstOrDefault();
        switch (o.Ground)
        {
            case "all":
                foreach (var target in left)
                {
                    var road = Road(b, target, cities, out _);
                    var band = Band(b, road, o.Rings, cities);
                    Set(road, "Player"); Set(band, "Player");
                }
                break;
            case "nearest" when focus != null:
            {
                var road = Road(b, focus, cities, out _);
                var band = Band(b, road, o.Rings, cities);
                Set(road, "Player"); Set(band, "Player");
                break;
            }
            case "halfway" when focus != null:
            {
                // The nearest target with ground on the way to it. A target the player's ground already touches on
                // every side (a city held encircled, as a 3.1 board resumed from its save has them) leaves no road to
                // walk half of: then the front advances where it stands nearest that target.
                var gained = new List<string>();
                foreach (var target in left)
                {
                    var road = Road(b, target, cities, out _);
                    int n = road.Count <= 1 ? 0 : Math.Min(road.Count - 1, Math.Max(1, road.Count / 2));
                    gained = road.Take(n).Where(t => !cities.Contains(t)).ToList();
                    if (gained.Count > 0) break;
                }
                if (gained.Count == 0) gained = FrontNearest(b, focus, cities);
                var band = Band(b, gained, o.Rings, cities);
                Set(gained, "Player"); Set(band, "Player");
                break;
            }
            case "fallback" when focus != null:
            {
                Road(b, focus, cities, out var front);
                if (front == null) break;
                Set(FrontStretch(b, front, Math.Max(1, o.Rings), cities), "Enemy");
                if (o.LoseCity)
                {
                    // Steps from where the front stood, to find the nearest city.
                    var dist = new Dictionary<string, int>(StringComparer.Ordinal) { [front] = 0 };
                    var q = new Queue<string>(); q.Enqueue(front);
                    while (q.Count > 0) { var c = q.Dequeue(); foreach (var nb in b[c].Neighbours) if (b.ContainsKey(nb) && !dist.ContainsKey(nb)) { dist[nb] = dist[c] + 1; q.Enqueue(nb); } }
                    var city = cities.Where(c => Ours(b, c) && b[c].Neighbours.Any(n => Theirs(b, n)) && dist.ContainsKey(c))
                        .OrderBy(c => dist[c]).ThenBy(c => c, Comparer<string>.Create(WarIndex.CompareTiles)).FirstOrDefault();
                    if (city != null) Set(new[] { city }, "Enemy");
                }
                break;
            }
        }
        return changed;
    }

    /// <summary>
    /// The enemy's units move onto the ground it took, as they do on the map (a tile is taken by a unit moving in). The game
    /// sets a later phase's tiles from its war save but gives every deployment tile back to the player unless a unit of
    /// the other side stands on it (<c>WarTileManager.GetTileSetupAllegiance</c>, then <c>WarToken.Setup</c> claims the
    /// tile for its side), so ground the enemy took with no unit on it would be the player's again on the next map.
    /// For each tile the enemy took (in order), the nearest free enemy unit (not a city, not already holding taken
    /// ground) moves onto it. A deployment tile no unit can reach is given back here at once, so the settled phase
    /// counts the ground the next map will show. Returns the tiles given back.
    /// </summary>
    public static List<string> Advance(IDictionary<string, WarKit.BoardTile> b, List<(string tile, string owner)> changed, IList<SettleUnit> units, ISet<string> deployment)
    {
        var back = new List<string>();
        var holding = new HashSet<SettleUnit>();
        foreach (var (tile, owner) in changed.ToList())
        {
            if (owner != "Enemy") continue;
            if (units.Any(u => !u.Gone && u.Side == "Enemy" && u.Tile == tile)) { holding.UnionWith(units.Where(u => !u.Gone && u.Tile == tile)); continue; }
            // Nearest first: steps over the board from the tile taken.
            var dist = new Dictionary<string, int>(StringComparer.Ordinal) { [tile] = 0 };
            var q = new Queue<string>(); q.Enqueue(tile);
            while (q.Count > 0)
            {
                var c = q.Dequeue();
                if (!b.TryGetValue(c, out var bt)) continue;
                foreach (var n in bt.Neighbours) if (!dist.ContainsKey(n) && b.TryGetValue(n, out var nt) && Land(nt)) { dist[n] = dist[c] + 1; q.Enqueue(n); }
            }
            var mover = units.Where(u => !u.Gone && u.Side == "Enemy" && !u.City && !holding.Contains(u) && u.Tile != null && dist.ContainsKey(u.Tile))
                .OrderBy(u => dist[u.Tile]).ThenBy(u => u.Tile, Comparer<string>.Create(WarIndex.CompareTiles)).FirstOrDefault();
            if (mover != null)
            {
                if (b.TryGetValue(mover.Tile, out var from) && from.Unit == "Enemy") from.Unit = null;
                mover.Tile = tile;
                b[tile].Unit = "Enemy";
                holding.Add(mover);
                continue;
            }
            if (!deployment.Contains(tile)) continue;
            b[tile].Owner = "Player";
            changed.Remove((tile, owner));
            back.Add(tile);
        }
        return back;
    }
}
