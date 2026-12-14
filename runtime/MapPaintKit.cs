using System.Text.Json;

namespace ModKit.Runtime;

// Map paint (kit/MapPaint.json): part of a national-map region painted in another colour while rules hold, with a front
// band along the edge of what is painted. Game-independent (the parsing and the picture are worked out on plain arrays),
// so MergeTest checks both; MapPaintBridge lays the picture over the game's map.

/// <summary>One part of a map paint: the pixels of the region picture with this number, painted while its rule holds
/// and, when it names war tiles, while the player holds any of them.</summary>
public sealed class PaintPart
{
    public string Name = "", When = "";
    public int Index;
    public List<string> Tiles = new();
}

/// <summary>The band drawn along the edge of what is painted, on the region's pixels not painted, while its rule holds.</summary>
public sealed class PaintBand
{
    public byte R = 242, G = 132, B = 52;
    public int Width = 6;
    public string When = "";
}

public sealed class MapPaintSpec
{
    public string Name, Mod;
    /// <summary>The game's map layer (MapLayerData name) whose shape and texture the paint is drawn in.</summary>
    public string Layer;
    /// <summary>The region picture ("mod:&lt;mod&gt;/&lt;name&gt;"): each part's pixels carry its number in the red channel
    /// (0: no part), in the layer's texture space (stretched to it).</summary>
    public string Regions;
    /// <summary>"layer": the layer's own colours; "average": the layer's average colour; "#rrggbb": that colour.</summary>
    public string Fill = "layer";
    /// <summary>Pixels outside every part: "clear" (not drawn) or "layer" (drawn as the layer has them).</summary>
    public string Outside = "clear";
    /// <summary>The paint is shown while this holds (empty: always) and at least one part is painted.</summary>
    public string When = "";
    /// <summary>A text memory item listing the war tiles the player holds ("1,4,17": a war operation's "held tiles").</summary>
    public string HeldTiles;
    public List<PaintPart> Parts = new();
    public PaintBand Band;
    /// <summary>Draw order among paints on the same layer (higher is drawn above).</summary>
    public int Order;
    /// <summary>The paint drawn moved by this many pixels of the region picture, right and up (negative: left and down):
    /// for a part of the region just beyond the layer's own picture (the Kreleck isles lie west of the world map's
    /// Zille layer). The region picture holds the part moved the other way, inside its frame.</summary>
    public int OffsetX, OffsetY;
}

public static class MapPaintKit
{
    public const int Format = 1;
    public const string FileType = "MapPaint";
    public static readonly string[] Fills = { "layer", "average" }, Outsides = { "clear", "layer" };

    public static bool Colour(string s, out byte r, out byte g, out byte b)
    {
        r = g = b = 0;
        if (s == null || !System.Text.RegularExpressions.Regex.IsMatch(s, "^#[0-9A-Fa-f]{6}$")) return false;
        r = Convert.ToByte(s.Substring(1, 2), 16); g = Convert.ToByte(s.Substring(3, 2), 16); b = Convert.ToByte(s.Substring(5, 2), 16);
        return true;
    }

    public static List<MapPaintSpec> Parse(JsonElement root, string modId, List<string> problems) =>
        KitDoc.Each(KitDoc.Items(root, FileType, Format), "map paint", modId, problems, (o, p) =>
        {
            var x = new MapPaintSpec
            {
                Name = WarKit.Str(o, "name"), Mod = modId, Layer = WarKit.Str(o, "layer"), Regions = WarKit.Str(o, "regions"),
                Fill = WarKit.Str(o, "fill") ?? "layer", Outside = WarKit.Str(o, "outside") ?? "clear", When = WarKit.Str(o, "when") ?? "",
                HeldTiles = WarKit.Str(o, "heldTiles"), Order = WarKit.Int(o, "order", -100, 100, p) ?? 0,
            };
            if (string.IsNullOrWhiteSpace(x.Layer)) p.Add("has no \"layer\" (the game's map layer it is drawn in)");
            if (string.IsNullOrWhiteSpace(x.Regions)) p.Add("has no \"regions\" (the region picture, \"mod:<mod>/<name>\")");
            if (!Fills.Contains(x.Fill) && !Colour(x.Fill, out _, out _, out _)) { p.Add($"\"fill\" is {x.Fill}; use layer, average or a colour like #a1b2c3"); x.Fill = "layer"; }
            if (!Outsides.Contains(x.Outside)) { p.Add($"\"outside\" is {x.Outside}; use clear or layer"); x.Outside = "clear"; }
            if (x.HeldTiles != null && !WarKit.VarRx.IsMatch(x.HeldTiles)) { p.Add("\"heldTiles\" must be a memory item name (Set.Name)"); x.HeldTiles = null; }
            if (o.TryGetProperty("parts", out var ps) && ps.ValueKind == JsonValueKind.Array)
                foreach (var e in ps.EnumerateArray())
                {
                    var part = new PaintPart { Name = WarKit.Str(e, "name") ?? "", When = WarKit.Str(e, "when") ?? "", Index = WarKit.Int(e, "index", 1, 255, p) ?? 0 };
                    if (part.Index == 0) { p.Add($"part {part.Name} has no \"index\" (its number in the region picture, 1 to 255)"); continue; }
                    if (e.TryGetProperty("tiles", out var ts)) part.Tiles = WarKit.StrList(ts, $"the tiles of part {part.Name}", p) ?? new();
                    if (x.Parts.Any(q => q.Index == part.Index)) p.Add($"two parts have the number {part.Index}; the second is used too");
                    x.Parts.Add(part);
                }
            if (x.Parts.Count == 0) p.Add("has no \"parts\", so nothing is ever painted");
            if (x.Parts.Any(q => q.Tiles.Count > 0) && x.HeldTiles == null) p.Add("parts follow war tiles but there is no \"heldTiles\" memory item to read them from; they are never painted");
            if (o.TryGetProperty("offset", out var off))
            {
                if (off.ValueKind != JsonValueKind.Object) p.Add("\"offset\" must be an object like {\"x\": -64, \"y\": 0}");
                else { x.OffsetX = WarKit.Int(off, "x", -4096, 4096, p) ?? 0; x.OffsetY = WarKit.Int(off, "y", -4096, 4096, p) ?? 0; }
            }
            if (o.TryGetProperty("band", out var bd) && bd.ValueKind == JsonValueKind.Object)
            {
                var band = new PaintBand { Width = WarKit.Int(bd, "width", 1, 64, p) ?? 6, When = WarKit.Str(bd, "when") ?? "" };
                var c = WarKit.Str(bd, "colour");
                if (c != null) { if (Colour(c, out var r, out var g, out var b)) { band.R = r; band.G = g; band.B = b; } else p.Add($"the band's \"colour\" is {c}; use a colour like #f28434"); }
                x.Band = band;
            }
            return (x.Name, x);
        });

    /// <summary>The parts painted now: those whose rule holds and, when they name war tiles, the player holds one.</summary>
    public static HashSet<int> Painted(MapPaintSpec s, Func<string, bool> holds, ISet<string> held)
    {
        var on = new HashSet<int>();
        foreach (var p in s.Parts)
            if ((p.Tiles.Count == 0 || p.Tiles.Any(held.Contains)) && holds(p.When)) on.Add(p.Index);
        return on;
    }

    /// <summary>
    /// The paint's picture, w × h RGBA (4 bytes a pixel, rows from the bottom as Unity keeps them). <paramref name="layer"/>
    /// is the layer's own texture at the same size (or null when it can't be read: "layer" then paints a mid grey);
    /// <paramref name="regions"/> the part number of each pixel. A painted part's pixels take the fill, but only where
    /// the layer is drawn (its alpha) when the layer is known; the band goes on the region's pixels not painted within
    /// <c>Width</c> pixels of painted ones.
    /// </summary>
    public static byte[] Compose(int w, int h, byte[] layer, byte[] regions, ISet<int> painted, string fill, string outside, PaintBand band)
    {
        var px = new byte[w * h * 4];
        byte fr = 128, fg = 128, fb = 128;
        bool flat = fill != "layer" || layer == null;
        if (fill == "average" && layer != null)
        {
            long r = 0, g = 0, b = 0, n = 0;
            for (int i = 0; i < w * h; i++) if (layer[i * 4 + 3] > 127) { r += layer[i * 4]; g += layer[i * 4 + 1]; b += layer[i * 4 + 2]; n++; }
            if (n > 0) { fr = (byte)(r / n); fg = (byte)(g / n); fb = (byte)(b / n); }
        }
        else if (fill != "layer") Colour(fill, out fr, out fg, out fb);
        var on = new bool[w * h];
        var other = new bool[w * h];   // pixels of a part not painted, where the layer is drawn
        for (int i = 0; i < w * h; i++)
        {
            int k = regions[i];
            byte a = layer == null ? (byte)255 : layer[i * 4 + 3];
            if (k == 0)
            {
                if (outside == "layer" && layer != null) Buffer.BlockCopy(layer, i * 4, px, i * 4, 4);
                continue;
            }
            // a flat fill takes the region picture's shape (a part may lie where the layer draws nothing, like an isle the
            // layer leaves to its neighbour); the layer's own colours keep the layer's shape
            if (!painted.Contains(k)) { other[i] = flat || a > 0; continue; }
            on[i] = true;
            if (flat) { px[i * 4] = fr; px[i * 4 + 1] = fg; px[i * 4 + 2] = fb; px[i * 4 + 3] = 255; }
            else Buffer.BlockCopy(layer, i * 4, px, i * 4, 4);
        }
        if (band != null && band.Width > 0)
        {
            var near = Dilate(on, w, h, band.Width);
            for (int i = 0; i < w * h; i++)
                if (other[i] && near[i]) { px[i * 4] = band.R; px[i * 4 + 1] = band.G; px[i * 4 + 2] = band.B; px[i * 4 + 3] = 255; }
        }
        return px;
    }

    /// <summary>
    /// The layer's picture (w × h RGBA, rows from the bottom) as a paint moved by (<paramref name="dx"/>,
    /// <paramref name="dy"/>) layer pixels (right, up) sees it: the paint's pixel (x, y) lies over the layer's
    /// (x + dx, y + dy); beyond the layer's picture it is clear. The region picture's offset is in its own pixels:
    /// <see cref="LayerShift"/> turns it into the layer's.
    /// </summary>
    public static byte[] Shift(byte[] layer, int w, int h, int dx, int dy)
    {
        if (layer == null || (dx == 0 && dy == 0)) return layer;
        var o = new byte[w * h * 4];
        for (int y = 0; y < h; y++)
        {
            int sy = y + dy;
            if (sy < 0 || sy >= h) continue;
            for (int x = 0; x < w; x++)
            {
                int sx = x + dx;
                if (sx >= 0 && sx < w) Buffer.BlockCopy(layer, (sy * w + sx) * 4, o, (y * w + x) * 4, 4);
            }
        }
        return o;
    }

    /// <summary>An offset in pixels of the region picture (rw × rh) as whole pixels of the layer's picture (w × h).</summary>
    public static (int dx, int dy) LayerShift(int ox, int oy, int rw, int rh, int w, int h) =>
        ((int)Math.Round((double)ox * w / Math.Max(1, rw)), (int)Math.Round((double)oy * h / Math.Max(1, rh)));

    /// <summary>Pixels within <paramref name="r"/> of a set pixel (a square, done as two running sums).</summary>
    public static bool[] Dilate(bool[] m, int w, int h, int r)
    {
        var row = new bool[m.Length];
        for (int y = 0; y < h; y++)
        {
            int run = 0, o = y * w;
            for (int x = 0; x < Math.Min(r, w); x++) if (m[o + x]) run++;
            for (int x = 0; x < w; x++)
            {
                if (x + r < w && m[o + x + r]) run++;
                if (x - r - 1 >= 0 && m[o + x - r - 1]) run--;
                row[o + x] = run > 0;
            }
        }
        var outp = new bool[m.Length];
        for (int x = 0; x < w; x++)
        {
            int run = 0;
            for (int y = 0; y < Math.Min(r, h); y++) if (row[y * w + x]) run++;
            for (int y = 0; y < h; y++)
            {
                if (y + r < h && row[(y + r) * w + x]) run++;
                if (y - r - 1 >= 0 && row[(y - r - 1) * w + x]) run--;
                outp[y * w + x] = run > 0;
            }
        }
        return outp;
    }

    /// <summary>A region picture's part numbers resized to w × h (nearest pixel), from its RGBA bytes (sw × sh).</summary>
    public static byte[] Resample(byte[] rgba, int sw, int sh, int w, int h)
    {
        var o = new byte[w * h];
        for (int y = 0; y < h; y++)
        {
            int sy = Math.Min(sh - 1, (int)((y + 0.5) * sh / h));
            for (int x = 0; x < w; x++)
            {
                int sx = Math.Min(sw - 1, (int)((x + 0.5) * sw / w));
                int i = (sy * sw + sx) * 4;
                o[y * w + x] = rgba[i + 3] < 128 ? (byte)0 : rgba[i];
            }
        }
        return o;
    }
}
