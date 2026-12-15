using System.Text.Json;

namespace ModKit.Runtime;

/// <summary>One tile of a mod war map. Its outline and centre are in fractions of the map picture (x to the right, y
/// down, 0 to 1); the rest is how the tile starts in an operation on the map unless the operation says otherwise.</summary>
public sealed class WarMapTile
{
    public string Name, Type = "Land", Ground = "Default", Defence = "None";
    public bool Shore;
    public int Fort;
    public List<(double x, double y)> Shape = new();
    /// <summary>Where the token stands, [x, y] in fractions of the picture; null for the tile's deepest inside point.</summary>
    public double[] Centre;
    public List<string> Neighbours = new();
}

/// <summary>A mod war map (kit/WarMap.json): a picture laid over the Pales war table in place of the Pales map, with
/// tiles drawn on it. Operations name it with "map"; see <see cref="WarMapKit"/>.</summary>
public sealed class WarMapSpec
{
    public string Name, Mod, Image;
    /// <summary>The part of the picture the camera keeps over: left, top, right, bottom in fractions of the picture.</summary>
    public double[] Camera = { 0, 0, 1, 1 };
    public List<WarMapTile> Tiles = new();
}

/// <summary>
/// kit/WarMap.json: war maps of a mod. The game has one war table (the Pales war map prefab), so a mod map is built
/// on it when a phase of an operation on the map is set up: the Pales picture panels and tiles are hidden, the mod's
/// picture is laid over the same table, and a tile object is made for each mod tile from one of the game's own (its
/// shader, collider and token anchor), with a mask drawn from the tile's outline in the encoding the game's tile shader
/// and hover test read. Game-independent: the masks and quads are computed here, so MergeTest checks them.
/// </summary>
public static class WarMapKit
{
    public const int Format = 1;
    public const string FileType = "WarMap";
    /// <summary>The side of a tile mask in pixels (the game's Pales masks are 512; 256 keeps a big map light).</summary>
    public const int MaskSize = 256;
    /// <summary>Quad half-size over the farthest outline point from the centre: room for the outline glow.</summary>
    public const double QuadMargin = 1.55;
    public const int MaxTiles = 400, MaxPoints = 400;
    /// <summary>The median size (square root of the area) of the Pales map's land tiles, in the war table root's units
    /// (measured from the 4.0 war index: 100 land tiles, 0.039 to 0.083).</summary>
    public const double PalesTileSize = 0.058;
    /// <summary>A mod tile is drawn this much larger than a Pales tile: a smaller map reads better a little larger.</summary>
    public const double TileScale = 1.5;

    /// <summary>The median size of a map's land tiles (the square root of the area), in units of the picture's height.</summary>
    public static double TileSize(WarMapSpec m, double aspect)
    {
        var sizes = m.Tiles.Where(t => t.Type != "Sea" && t.Shape.Count >= 3)
            .Select(t => Math.Sqrt(Math.Abs(Area(t.Shape.Select(p => (p.x * aspect, p.y)).ToList())))).OrderBy(x => x).ToList();
        if (sizes.Count == 0) sizes = m.Tiles.Where(t => t.Shape.Count >= 3).Select(t => Math.Sqrt(Math.Abs(Area(t.Shape.Select(p => (p.x * aspect, p.y)).ToList())))).OrderBy(x => x).ToList();
        return sizes.Count == 0 ? 0 : sizes[sizes.Count / 2];
    }

    /// <summary>The picture's height on the war table (root units): its tiles about the size of the game's, never taller
    /// than the Pales sheet it replaces.</summary>
    /// <summary>
    /// The camera bounds for a mod map (x, z on the table; what the map scroller keeps its look-at point in): the box
    /// inside the camera box of the picture, made smaller by the margins the game's own bounds keep inside the Pales
    /// sheet. Both pictures lie on the same turned table, so each is given by its four corners on the table and its
    /// inside box is the middle two x and the middle two z of the corners (for a turn under 45 degrees that box lies
    /// inside the picture). With the Pales sheet as the camera box this gives the game's bounds back. An axis
    /// narrower than its two margins keeps its middle.
    /// </summary>
    public static (double x0, double x1, double z0, double z1) CameraBounds(
        IReadOnlyList<(double x, double z)> camera, IReadOnlyList<(double x, double z)> sheet, (double x0, double x1, double z0, double z1) game)
    {
        static (double x0, double x1, double z0, double z1) Inside(IReadOnlyList<(double x, double z)> c)
        {
            var xs = c.Select(p => p.x).OrderBy(v => v).ToArray(); var zs = c.Select(p => p.z).OrderBy(v => v).ToArray();
            return (xs[1], xs[2], zs[1], zs[2]);
        }
        var cam = Inside(camera); var sh = Inside(sheet);
        double ml = Math.Max(0, game.x0 - sh.x0), mr = Math.Max(0, sh.x1 - game.x1), mn = Math.Max(0, game.z0 - sh.z0), mf = Math.Max(0, sh.z1 - game.z1);
        double x0 = cam.x0 + ml, x1 = cam.x1 - mr, z0 = cam.z0 + mn, z1 = cam.z1 - mf;
        if (x0 > x1) x0 = x1 = (cam.x0 + cam.x1) / 2;
        if (z0 > z1) z0 = z1 = (cam.z0 + cam.z1) / 2;
        return (x0, x1, z0, z1);
    }

    public static double TableHeight(WarMapSpec m, double aspect, double sheetHeight, double sheetWidth)
    {
        var size = TileSize(m, aspect);
        double h = size > 0 ? PalesTileSize * TileScale / size : sheetHeight;
        return Math.Min(h, Math.Min(sheetHeight, sheetWidth / Math.Max(1e-6, aspect)));
    }

    public static List<WarMapSpec> Parse(JsonElement root, string modId, List<string> problems) =>
        KitDoc.Each(KitDoc.Items(root, FileType, Format), "war map", modId, problems, (o, p) =>
        {
            var m = new WarMapSpec { Name = WarKit.Str(o, "name"), Image = WarKit.Str(o, "image"), Mod = modId };
            if (string.IsNullOrWhiteSpace(m.Image)) p.Add("has no \"image\" (the map picture, \"mod:<mod>/<name>\")");
            if (o.TryGetProperty("camera", out var cam) && cam.ValueKind != JsonValueKind.Null)
            {
                var c = cam.ValueKind == JsonValueKind.Array ? cam.EnumerateArray().Where(v => v.ValueKind == JsonValueKind.Number).Select(v => v.GetDouble()).ToArray() : Array.Empty<double>();
                if (c.Length != 4 || c.Any(v => v < 0 || v > 1) || c[0] >= c[2] || c[1] >= c[3]) p.Add("\"camera\" must be [left, top, right, bottom], fractions of the picture from 0 to 1");
                else m.Camera = c;
            }
            if (!o.TryGetProperty("tiles", out var ts) || ts.ValueKind != JsonValueKind.Array || ts.GetArrayLength() == 0) { p.Add("has no \"tiles\""); return (m.Name, m); }
            if (ts.GetArrayLength() > MaxTiles) p.Add($"has {ts.GetArrayLength()} tiles; a map may have at most {MaxTiles}");
            var tileProblems = new List<string>();
            m.Tiles = KitDoc.Each(ts.EnumerateArray().ToList(), "tile", modId, tileProblems, (t, tp) =>
            {
                var x = new WarMapTile
                {
                    Name = WarKit.Str(t, "name"), Type = WarKit.Str(t, "type") ?? "Land", Ground = WarKit.Str(t, "ground") ?? "Default",
                    Defence = WarKit.Str(t, "defence") ?? "None", Shore = KitDoc.Bool(t, "shore", false), Fort = (int)(KitDoc.Num(t, "fort", 0, 3, tp) ?? 0),
                };
                if (x.Name == null && t.TryGetProperty("name", out var nn) && nn.ValueKind == JsonValueKind.Number) x.Name = nn.GetRawText();
                if (!WarKit.TileTypes.Contains(x.Type)) tp.Add($"\"type\" is '{x.Type}'; it must be one of {string.Join(", ", WarKit.TileTypes)}");
                if (!WarKit.Grounds.Contains(x.Ground)) tp.Add($"\"ground\" is '{x.Ground}'; it must be one of {string.Join(", ", WarKit.Grounds)}");
                if (!WarKit.Defences.Contains(x.Defence)) tp.Add($"\"defence\" is '{x.Defence}'; it must be one of {string.Join(", ", WarKit.Defences)}");
                x.Shape = Points(t, "shape", tp);
                if (x.Shape.Count < 3) tp.Add("\"shape\" needs at least 3 points [x, y], fractions of the picture");
                else if (x.Shape.Count > MaxPoints) tp.Add($"\"shape\" has {x.Shape.Count} points; at most {MaxPoints}");
                else if (Math.Abs(Area(x.Shape)) < 1e-7) tp.Add("\"shape\" has no area");
                var c = Points(t, "centre", tp, single: true);
                if (c.Count == 1) x.Centre = new[] { c[0].x, c[0].y };
                if (t.TryGetProperty("neighbours", out var nb) && nb.ValueKind == JsonValueKind.Array)
                    foreach (var n in nb.EnumerateArray())
                        if (n.ValueKind == JsonValueKind.String) x.Neighbours.Add(n.GetString());
                        else if (n.ValueKind == JsonValueKind.Number) x.Neighbours.Add(n.GetRawText());
                return (x.Name, x);
            });
            // A bad tile is left out and said; the map still loads with the rest.
            foreach (var tp in tileProblems) problems.Add($"war map '{m.Name}': {tp}");
            // Neighbours: only tiles of the map, and both ways (a tile next to another is next to it).
            var byName = new Dictionary<string, WarMapTile>(StringComparer.Ordinal);
            foreach (var t in m.Tiles) byName[t.Name] = t;
            foreach (var t in m.Tiles)
                foreach (var n in t.Neighbours.ToList())
                    if (n == t.Name || !byName.ContainsKey(n)) { t.Neighbours.Remove(n); if (n != t.Name) problems.Add($"war map '{m.Name}': tile {t.Name}: neighbour '{n}' is not a tile of the map; left out"); }
            foreach (var t in m.Tiles) foreach (var n in t.Neighbours) if (!byName[n].Neighbours.Contains(t.Name)) byName[n].Neighbours.Add(t.Name);
            if (m.Tiles.Count == 0) p.Add("has no usable tiles");
            return (m.Name, m);
        });

    static List<(double x, double y)> Points(JsonElement t, string name, List<string> p, bool single = false)
    {
        var r = new List<(double, double)>();
        if (!t.TryGetProperty(name, out var a) || a.ValueKind == JsonValueKind.Null) return r;
        bool Pt(JsonElement e, out (double, double) v)
        {
            v = default;
            if (e.ValueKind != JsonValueKind.Array || e.GetArrayLength() != 2) return false;
            var x = e[0]; var y = e[1];
            if (x.ValueKind != JsonValueKind.Number || y.ValueKind != JsonValueKind.Number) return false;
            v = (x.GetDouble(), y.GetDouble());
            return v.Item1 >= 0 && v.Item1 <= 1 && v.Item2 >= 0 && v.Item2 <= 1;
        }
        if (single) { if (Pt(a, out var v)) r.Add(v); else p.Add($"\"{name}\" must be one point [x, y], fractions of the picture from 0 to 1"); return r; }
        if (a.ValueKind != JsonValueKind.Array) { p.Add($"\"{name}\" must be a list of points [x, y]"); return r; }
        foreach (var e in a.EnumerateArray())
            if (Pt(e, out var v)) r.Add(v); else { p.Add($"\"{name}\" has a point that is not [x, y] with fractions of the picture from 0 to 1"); return new(); }
        return r;
    }

    public static double Area(List<(double x, double y)> s)
    {
        double a = 0;
        for (int i = 0, j = s.Count - 1; i < s.Count; j = i++) a += (s[j].x * s[i].y) - (s[i].x * s[j].y);
        return a / 2;
    }

    /// <summary>The operation a mod map starts from: every tile, set up as the map says (no units, no supply lines).</summary>
    public static WarOpSpec AsTemplate(WarMapSpec m) => new()
    {
        Operation = "map:" + m.Name, Template = null, Mod = m.Mod,
        Tiles = m.Tiles.Select(t => t.Name).ToList(), SupplyLines = new(),
        TileSetups = new() { new TileGroup { When = "", Tiles = m.Tiles.Select(t => new TileSetup
        {
            Tile = t.Name, Type = t.Type, Ground = t.Ground, Defence = t.Defence, Fort = t.Fort, Flags = t.Shore ? new List<string> { "shore" } : new(),
        }).ToList() } },
        TileOverrides = new(), EnemyUnits = new(), EnemyUnitOverrides = new(), PlayerCities = new(), EnemyCities = new(),
    };

    static bool Inside(List<(double x, double y)> s, double px, double py)
    {
        bool c = false;
        for (int i = 0, j = s.Count - 1; i < s.Count; j = i++)
            if ((s[i].y > py) != (s[j].y > py) && px < (s[j].x - s[i].x) * (py - s[i].y) / (s[j].y - s[i].y) + s[i].x) c = !c;
        return c;
    }

    /// <summary>The square a tile's mask covers, in units of the picture's height (x from 0 to the picture's aspect,
    /// y down from 0 to 1): centred where the token stands (the tile's own centre, else its deepest inside point).</summary>
    public static (double cx, double cy, double side) Quad(WarMapTile t, double aspect)
    {
        var s = t.Shape.Select(p => (x: p.x * aspect, y: p.y)).ToList();
        double cx, cy;
        if (t.Centre != null && Inside(s, t.Centre[0] * aspect, t.Centre[1])) { cx = t.Centre[0] * aspect; cy = t.Centre[1]; }
        else (cx, cy) = Deepest(s);
        double far = 0;
        foreach (var p in s) far = Math.Max(far, Math.Max(Math.Abs(p.x - cx), Math.Abs(p.y - cy)));
        return (cx, cy, Math.Max(2 * far * QuadMargin, 1e-4));
    }

    /// <summary>The inside point farthest from the outline (the tile's visual centre), on a 64-cell raster.</summary>
    static (double x, double y) Deepest(List<(double x, double y)> s)
    {
        double x0 = s.Min(p => p.x), x1 = s.Max(p => p.x), y0 = s.Min(p => p.y), y1 = s.Max(p => p.y);
        const int n = 64;
        double step = Math.Max(x1 - x0, y1 - y0) / n;
        // One empty cell around the outline, so a tile that fills its box still has an outside to measure from.
        x0 -= step; y0 -= step;
        int w = Math.Max(1, (int)Math.Ceiling((x1 - x0) / step) + 1), h = Math.Max(1, (int)Math.Ceiling((y1 - y0) / step) + 1);
        var inside = new bool[w * h];
        for (int j = 0; j < h; j++) for (int i = 0; i < w; i++) inside[j * w + i] = Inside(s, x0 + (i + 0.5) * step, y0 + (j + 0.5) * step);
        var d = Edt(inside, w, h, outside: false);
        int best = -1;
        for (int k = 0; k < d.Length; k++) if (inside[k] && (best < 0 || d[k] > d[best])) best = k;
        if (best < 0) return ((x0 + x1) / 2, (y0 + y1) / 2);
        return (x0 + (best % w + 0.5) * step, y0 + (best / w + 0.5) * step);
    }

    /// <summary>
    /// A tile's mask, <see cref="MaskSize"/> square, RGBA rows from the top, in the encoding of the game's tile masks
    /// (fitted against its Pales masks): A is the tile (smooth edge), B is 0 in a band around it, G rises from 0 deep
    /// inside to 255 at the edge, R is the inside fade within the band.
    /// </summary>
    public static byte[] Mask(WarMapTile t, double aspect, (double cx, double cy, double side) q, int size = MaskSize)
    {
        var s = t.Shape.Select(p => (x: p.x * aspect, y: p.y)).ToList();
        double half = q.side / 2, px = q.side / size;
        // Coverage with 4x4 samples per pixel.
        var cover = new float[size * size];
        double xmin = s.Min(p => p.x), xmax = s.Max(p => p.x), ymin = s.Min(p => p.y), ymax = s.Max(p => p.y);
        for (int j = 0; j < size; j++)
        {
            double y = q.cy - half + (j + 0.5) * px;
            if (y < ymin - px || y > ymax + px) continue;
            for (int i = 0; i < size; i++)
            {
                double x = q.cx - half + (i + 0.5) * px;
                if (x < xmin - px || x > xmax + px) continue;
                int c = 0;
                for (int sy = 0; sy < 4; sy++) for (int sx = 0; sx < 4; sx++)
                    if (Inside(s, x + (sx - 1.5) / 4 * px, y + (sy - 1.5) / 4 * px)) c++;
                cover[j * size + i] = c / 16f;
            }
        }
        int dilate = (int)Math.Round(30.0 * size / 512), erode = (int)Math.Round(24.0 * size / 512);
        double sigma = 10.0 * size / 512;
        var hard = new bool[size * size];
        for (int k = 0; k < hard.Length; k++) hard[k] = cover[k] > 0.5f;
        var outD = Edt(hard, size, size, outside: true);    // distance from the tile, outside it
        var inD = Edt(hard, size, size, outside: false);    // distance from the edge, inside it
        var core = new float[size * size];
        for (int k = 0; k < core.Length; k++) core[k] = inD[k] > erode ? 1f : 0f;
        var inner = Blur(core, size, sigma);
        var rgba = new byte[size * size * 4];
        for (int k = 0; k < core.Length; k++)
        {
            bool pad = outD[k] <= dilate;
            double a = cover[k] * 255, b = pad ? 0 : 255, g = 255 - inner[k] * 255, r = pad ? inner[k] * 255 : 255;
            rgba[k * 4] = B(r); rgba[k * 4 + 1] = B(g); rgba[k * 4 + 2] = B(b); rgba[k * 4 + 3] = B(a);
        }
        return rgba;
    }

    static byte B(double v) => (byte)Math.Clamp(Math.Round(v), 0, 255);

    /// <summary>Exact Euclidean distance (in pixels) of each pixel to the nearest pixel of the other kind: with
    /// <paramref name="outside"/>, for pixels outside the set (0 inside it); else for pixels inside (0 outside).</summary>
    public static double[] Edt(bool[] set, int w, int h, bool outside)
    {
        const double Inf = 1e20;
        var f = new double[w * h];
        for (int k = 0; k < f.Length; k++) f[k] = (outside ? set[k] : !set[k]) ? 0 : Inf;
        var tmp = new double[Math.Max(w, h)];
        var res = new double[Math.Max(w, h)];
        void Pass(int n, Func<int, int> at)
        {
            for (int i = 0; i < n; i++) tmp[i] = f[at(i)];
            Dt1(tmp, n, res);
            for (int i = 0; i < n; i++) f[at(i)] = res[i];
        }
        for (int x = 0; x < w; x++) { int xx = x; Pass(h, y => y * w + xx); }
        for (int y = 0; y < h; y++) { int yy = y; Pass(w, x => yy * w + x); }
        for (int k = 0; k < f.Length; k++) f[k] = Math.Sqrt(f[k]);
        return f;
    }

    // Felzenszwalb & Huttenlocher's 1-D squared distance transform.
    static void Dt1(double[] f, int n, double[] d)
    {
        var v = new int[n]; var z = new double[n + 1];
        int k = 0; v[0] = 0; z[0] = double.NegativeInfinity; z[1] = double.PositiveInfinity;
        for (int q = 1; q < n; q++)
        {
            double s = ((f[q] + (double)q * q) - (f[v[k]] + (double)v[k] * v[k])) / (2.0 * q - 2.0 * v[k]);
            while (s <= z[k])
            {
                k--;
                s = ((f[q] + (double)q * q) - (f[v[k]] + (double)v[k] * v[k])) / (2.0 * q - 2.0 * v[k]);
            }
            k++; v[k] = q; z[k] = s; z[k + 1] = double.PositiveInfinity;
        }
        k = 0;
        for (int q = 0; q < n; q++)
        {
            while (z[k + 1] < q) k++;
            d[q] = (double)(q - v[k]) * (q - v[k]) + f[v[k]];
        }
    }

    static float[] Blur(float[] a, int n, double sigma)
    {
        int r = (int)Math.Ceiling(sigma * 3);
        var kern = new double[2 * r + 1];
        double sum = 0;
        for (int i = -r; i <= r; i++) sum += kern[i + r] = Math.Exp(-i * i / (2 * sigma * sigma));
        for (int i = 0; i < kern.Length; i++) kern[i] /= sum;
        var t = new float[a.Length]; var o = new float[a.Length];
        for (int y = 0; y < n; y++) for (int x = 0; x < n; x++)
        {
            double v = 0;
            for (int i = -r; i <= r; i++) v += kern[i + r] * a[y * n + Math.Clamp(x + i, 0, n - 1)];
            t[y * n + x] = (float)v;
        }
        for (int y = 0; y < n; y++) for (int x = 0; x < n; x++)
        {
            double v = 0;
            for (int i = -r; i <= r; i++) v += kern[i + r] * t[Math.Clamp(y + i, 0, n - 1) * n + x];
            o[y * n + x] = (float)v;
        }
        return o;
    }
}
