using System.Text.Json.Nodes;

namespace ModKit.Runtime;

/// <summary>
/// The war index, StoryMods/war-index.json: what the editor needs to draw the war map and fill its pickers (tiles with
/// their shape, terrain and neighbours; unit types; objectives; each game operation's setup as a starting template;
/// the war settings). Written by the runtime at start from the game's assets (WarIndexStart, "assets"), again from the
/// running game when a war map is first set up (WarBridge, "game": the tiles' defences as that war set them up) and,
/// identically shaped, by tools/war-index.py from the game's asset bundles ("offline"). Never shipped: it is the player's own.
///
/// Format 1:
/// {"format": 1, "stamp", "source": "assets" | "game" | "offline",
///  "map": {"name", "pack", "bounds": [x0, y0, x1, y1], "tiles": [{"name", "type", "ground", "shore", "defence",
///          "neighbours": [...], "centre": [x, y], "size": [w, h], "shape": [[x, y], ...]}]},
///  "unitTypes": [{"name", "title", "class", "side", "organization", "attack", "defence", "landSupport", "navalSupport",
///                 "trainable", "canBlockade", "capturedVariable", "totalVariable"}],
///  "objectives": [{"name", "title", "description", "tile", "onStart", "onComplete"}],
///  "operations": [ the kit's WarOperation shape, "operation" = the game's operation name ],
///  "settings": {"turnLimit", ..., "musicIntro", "musicLoop", "blockades": [{"triggers", "blocked"}]}}
/// Map coordinates are the war map's own space: x right, y up. This part is game-independent (MergeTest runs it).
/// </summary>
public static class WarIndex
{
    public const int Format = 1;
    public const string FileName = "war-index.json";
    public const int Grid = 128;
    const double Eps = 0.75;
    static readonly (int dx, int dy)[] Off = { (-1, 0), (-1, -1), (0, -1), (1, -1), (1, 0), (1, 1), (0, 1), (-1, 1) };

    /// <summary>A tile's outline on the tracing grid (row 0 at the top of the mask): the largest piece of the cells
    /// whose alpha is above half, traced and simplified. <paramref name="alpha"/>(gx, gy) is the alpha of the mask
    /// pixel at the centre of grid cell (gx, gy). Same steps as tools/war-index.py.</summary>
    public static List<(int x, int y)> Shape(Func<int, int, int> alpha)
    {
        const int n = Grid;
        var fg = new bool[n * n];
        for (int i = 0; i < n * n; i++) fg[i] = alpha(i % n, i / n) > 127;
        return Simplify(Trace(LargestPiece(fg, n), n), Eps);
    }

    static bool[] LargestPiece(bool[] fg, int n)
    {
        var seen = new bool[n * n];
        var best = new List<int>();
        for (int start = 0; start < n * n; start++)
        {
            if (!fg[start] || seen[start]) continue;
            seen[start] = true;
            var stack = new Stack<int>(); stack.Push(start);
            var piece = new List<int>();
            while (stack.Count > 0)
            {
                int p = stack.Pop(); piece.Add(p);
                int x = p % n, y = p / n;
                foreach (var (dx, dy) in Off)
                {
                    int nx = x + dx, ny = y + dy;
                    if (nx < 0 || ny < 0 || nx >= n || ny >= n) continue;
                    int q = ny * n + nx;
                    if (fg[q] && !seen[q]) { seen[q] = true; stack.Push(q); }
                }
            }
            if (piece.Count > best.Count) best = piece;
        }
        var keep = new bool[n * n];
        foreach (var p in best) keep[p] = true;
        return keep;
    }

    static List<(int x, int y)> Trace(bool[] fg, int n)
    {
        int start = Array.IndexOf(fg, true);
        var pts = new List<(int x, int y)>();
        if (start < 0) return pts;
        int sx = start % n, sy = start / n;
        bool On(int x, int y) => x >= 0 && y >= 0 && x < n && y < n && fg[y * n + x];
        (int x, int y) cur = (sx, sy), back = (sx - 1, sy);
        (int x, int y)? first = null;
        pts.Add(cur);
        for (int guard = 0; guard < 4 * n * n; guard++)
        {
            int k = Array.IndexOf(Off, (back.x - cur.x, back.y - cur.y));
            (int x, int y)? next = null;
            for (int i = 1; i <= 8; i++)
            {
                int idx = (k + i) % 8;
                int nx = cur.x + Off[idx].dx, ny = cur.y + Off[idx].dy;
                if (!On(nx, ny)) continue;
                next = (nx, ny);
                int p = (k + i - 1) % 8;
                back = (cur.x + Off[p].dx, cur.y + Off[p].dy);
                break;
            }
            if (next == null) break;
            if (cur == (sx, sy))
            {
                if (first == null) first = next;
                else if (next == first) break;
            }
            cur = next.Value;
            pts.Add(cur);
        }
        if (pts.Count > 1 && pts[^1] == pts[0]) pts.RemoveAt(pts.Count - 1);
        return pts;
    }

    static List<(int x, int y)> Simplify(List<(int x, int y)> pts, double eps)
    {
        if (pts.Count < 4) return pts;
        int far = 0; double fd = -1;
        for (int i = 0; i < pts.Count; i++)
        {
            double d = Sq(pts[i].x - pts[0].x) + Sq(pts[i].y - pts[0].y);
            if (d > fd) { fd = d; far = i; }
        }
        List<(int x, int y)> Dp(List<(int x, int y)> a)
        {
            if (a.Count < 3) return a;
            var (x1, y1) = a[0]; var (x2, y2) = a[^1];
            double dx = x2 - x1, dy = y2 - y1, len = Math.Sqrt(dx * dx + dy * dy), best = -1; int bi = 0;
            for (int i = 1; i < a.Count - 1; i++)
            {
                var (px, py) = a[i];
                double d = len > 0 ? Math.Abs(dy * px - dx * py + x2 * y1 - y2 * x1) / len : Math.Sqrt(Sq(px - x1) + Sq(py - y1));
                if (d > best) { best = d; bi = i; }
            }
            if (best <= eps) return new() { a[0], a[^1] };
            var left = Dp(a.GetRange(0, bi + 1)); left.RemoveAt(left.Count - 1);
            left.AddRange(Dp(a.GetRange(bi, a.Count - bi)));
            return left;
        }
        var one = Dp(pts.GetRange(0, far + 1));
        var ring = pts.GetRange(far, pts.Count - far); ring.Add(pts[0]);
        var two = Dp(ring);
        one.RemoveAt(one.Count - 1); two.RemoveAt(two.Count - 1);
        one.AddRange(two);
        return one;
    }
    static double Sq(double v) => v * v;

    public static double R4(double v) => Math.Round(v, 4, MidpointRounding.ToEven) + 0.0;

    /// <summary>Grid points of a tile's mask to map coordinates: the tile is a unit quad (centre, size) in map space.</summary>
    public static JsonArray ShapeToMap(List<(int x, int y)> grid, int maskW, int maskH, double cx, double cy, double w, double h)
    {
        var a = new JsonArray();
        int s = maskW / Grid, t = maskH / Grid;
        foreach (var (gx, gy) in grid)
        {
            double u = (gx * s + s / 2 + 0.5) / maskW, v = 1 - (gy * t + t / 2 + 0.5) / maskH;
            a.Add(new JsonArray(R4(cx + (u - 0.5) * w), R4(cy + (v - 0.5) * h)));
        }
        return a;
    }

    // --- the kit's WarOperation shape as JSON (the index's "operations", and tests) ---
    public static JsonObject OpToJson(WarOpSpec op)
    {
        var o = new JsonObject { ["operation"] = op.Operation };
        if (op.Tiles != null) o["tiles"] = Strs(op.Tiles);
        if (op.SupplyLines != null) o["supplyLines"] = new JsonArray(op.SupplyLines.Select(l => (JsonNode)Strs(l)).ToArray());
        if (op.TileSetups != null) o["tileSetups"] = TileGroups(op.TileSetups);
        if (op.TileOverrides != null) o["tileOverrides"] = TileGroups(op.TileOverrides);
        if (op.EnemyUnits != null) o["enemyUnits"] = UnitGroups(op.EnemyUnits);
        if (op.EnemyUnitOverrides != null) o["enemyUnitOverrides"] = UnitGroups(op.EnemyUnitOverrides);
        if (op.PlayerCities != null) o["playerCities"] = UnitGroups(op.PlayerCities);
        if (op.EnemyCities != null) o["enemyCities"] = UnitGroups(op.EnemyCities);
        if (op.Events != null) o["events"] = new JsonArray(op.Events.Select(e => (JsonNode)Event(e)).ToArray());
        return o;
    }
    static JsonArray Strs(IEnumerable<string> l) => new(l.Select(x => (JsonNode)JsonValue.Create(x)).ToArray());
    static JsonArray TileGroups(List<TileGroup> gs) => new(gs.Select(g => (JsonNode)new JsonObject
    {
        ["when"] = g.When ?? "",
        ["tiles"] = new JsonArray(g.Tiles.Select(t => (JsonNode)new JsonObject
        {
            ["tile"] = t.Tile, ["type"] = t.Type, ["ground"] = t.Ground, ["owner"] = t.Owner, ["fort"] = t.Fort ?? 0, ["defence"] = t.Defence,
            ["flags"] = Strs(t.Flags ?? new()),
        }).ToArray()),
    }).ToArray());
    static JsonArray UnitGroups(List<UnitGroup> gs) => new(gs.Select(g => (JsonNode)new JsonObject
    {
        ["when"] = g.When ?? "",
        ["units"] = new JsonArray(g.Units.Select(u => (JsonNode)new JsonObject { ["tile"] = u.Tile, ["unit"] = u.Unit, ["side"] = u.Side }).ToArray()),
    }).ToArray());
    static JsonObject Event(WarEvent e)
    {
        var o = new JsonObject { ["on"] = e.On, ["when"] = e.When ?? "" };
        switch (e.On)
        {
            case "turn": o["phase"] = e.Phase; o["turn"] = e.Turn; o["fragment"] = e.Fragment; break;
            case "capture": o["tile"] = e.Tile; o["to"] = e.To; o["fragment"] = e.Fragment; break;
            case "battle": o["tile"] = e.Tile; o["tileSide"] = e.TileSide; o["attacker"] = e.Attacker; o["fragment"] = e.Fragment; break;
            default: o["tile"] = e.Tile; o["side"] = e.Side; o["action"] = e.Action; o["instruction"] = e.Instruction; break;
        }
        o["once"] = e.Once;
        return o;
    }

    /// <summary>"1".."100" first, then "S1".. (sea), numbers in order.</summary>
    public static int CompareTiles(string a, string b)
    {
        static (bool sea, long num, string s) K(string n)
        {
            bool sea = n.StartsWith("S", StringComparison.Ordinal);
            var num = sea ? n[1..] : n;
            return (sea, long.TryParse(num, out var v) && num.All(c => c >= '0' && c <= '9') ? v : 1_000_000, n);
        }
        var (x, y) = (K(a), K(b));
        int c = x.sea.CompareTo(y.sea); if (c != 0) return c;
        c = x.num.CompareTo(y.num); if (c != 0) return c;
        return string.CompareOrdinal(x.s, y.s);
    }
}
