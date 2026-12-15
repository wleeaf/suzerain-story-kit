using System.Threading.Tasks;

namespace ModKit.Runtime;

/// <summary>
/// The mod war maps' tile masks, worked out off the main thread once the mods have loaded, so laying a mod map on the
/// war table only uploads them. Worked out when the phase was set up (WarMapKit.Mask: a 256x256 coverage raster, two
/// distance transforms and a blur per tile), the Zille map's 134 tiles took about 5 s of the main thread: the freeze
/// when an operation began. The masks depend only on the tile outlines and the picture's shape (its width over its
/// height, read from the PNG's header), so they are made from the mod's files alone. Kept until the map is built
/// (its mask textures are kept for the session from then on, <see cref="WarMapBridge"/>), then let go.
/// </summary>
static class WarMapPrep
{
    sealed class Job
    {
        public WarMapSpec Map;
        public double Aspect;
        public Task<Dictionary<string, ((double cx, double cy, double side) q, byte[] px)>> Masks;
        /// <summary>Main thread, once the masks are made: the picture's texture made, then this many tiles' masks.</summary>
        public bool Picture;
        public int Uploaded;
    }
    static readonly Dictionary<string, Job> _jobs = new(StringComparer.Ordinal);
    /// <summary>Maps whose masks are on the table already (textures kept for the session): not worked out again.</summary>
    static readonly HashSet<string> _built = new(StringComparer.Ordinal);
    /// <summary>The tiles' squares of the maps built, kept (small) for the phases after the first.</summary>
    static readonly Dictionary<string, (double aspect, WarMapSpec map, Dictionary<string, (double cx, double cy, double side)> q)> _quads = new(StringComparer.Ordinal);

    static string Key(WarMapSpec m) => m.Mod + "/" + m.Name;

    /// <summary>After the mods load (game start, each save loaded): the masks of every mod war map not built yet.</summary>
    /// <summary>Playtest only ("noPrep"): nothing made ahead, as before (to time against).</summary>
    internal static bool Disabled;

    public static void Start()
    {
        if (Disabled) return;
        // the big pictures: the war maps' and the map paints' region pictures
        ImagePrep.Start(Kit.WarMaps.Values.Select(m => m.Image).Concat(Kit.Paints.Values.Select(p => p.Regions)).Distinct());
        foreach (var map in Kit.WarMaps.Values)
        {
            var key = Key(map);
            if (_built.Contains(key)) continue;
            var aspect = Aspect(map.Image);
            if (aspect == null) continue;
            // The mods are read again with every save loaded: a job of the same map and shape goes on.
            if (_jobs.TryGetValue(key, out var have) && have.Aspect == aspect.Value && Same(have.Map, map)) { have.Map = map; continue; }
            var m = map; double a = aspect.Value;
            var sw = System.Diagnostics.Stopwatch.StartNew();
            var job = new Job { Map = m, Aspect = a };
            job.Masks = Task.Run(() =>
            {
                var made = new System.Collections.Concurrent.ConcurrentDictionary<string, ((double, double, double), byte[])>(StringComparer.Ordinal);
                // two threads: the game is loading alongside
                Parallel.ForEach(m.Tiles, new ParallelOptions { MaxDegreeOfParallelism = 2 }, t => { var q = WarMapKit.Quad(t, a); made[t.Name] = (q, Flipped(WarMapKit.Mask(t, a, q))); });
                var d = new Dictionary<string, ((double, double, double), byte[])>(made, StringComparer.Ordinal);
                Plugin.Log.Msg($"War map: {m.Mod}: {m.Name}: {d.Count} tile masks made in the background in {sw.ElapsedMilliseconds} ms.");
                return d;
            });
            _jobs[key] = job;
        }
    }

    /// <summary>A tile's square on the picture (<see cref="WarMapKit.Quad"/>): the one worked out in the background
    /// when it is of this map and shape (waiting for the job if it is still running), else worked out now.</summary>
    public static (double cx, double cy, double side) Quad(WarMapSpec map, WarMapTile t, double aspect)
    {
        if (_quads.TryGetValue(Key(map), out var kept) && kept.aspect == aspect && Same(kept.map, map) && kept.q.TryGetValue(t.Name, out var q)) return q;
        return Ready(map, t, aspect, out var r) ? r.q : WarMapKit.Quad(t, aspect);
    }

    /// <summary>A tile's mask, rows from the bottom (as Unity keeps them): made in the background, or else now.</summary>
    public static byte[] Mask(WarMapSpec map, WarMapTile t, double aspect, (double cx, double cy, double side) q) =>
        Ready(map, t, aspect, out var r) && r.q == q ? r.px : Flipped(WarMapKit.Mask(t, aspect, q));

    static bool Ready(WarMapSpec map, WarMapTile t, double aspect, out ((double cx, double cy, double side) q, byte[] px) r)
    {
        r = default;
        if (!_jobs.TryGetValue(Key(map), out var job) || job.Aspect != aspect || !Same(job.Map, map)) return false;
        try
        {
            if (!job.Masks.IsCompleted) { Plugin.Log.Msg($"War map: {map.Name}: waiting for the tile masks being made in the background."); job.Masks.Wait(); }
            return job.Masks.Result.TryGetValue(t.Name, out r);
        }
        catch (Exception e) { Plugin.Log.Warning($"War map: {map.Name}: the background masks failed ({e.GetBaseException().Message}); made now."); _jobs.Remove(Key(map)); return false; }
    }

    /// <summary>
    /// Called every frame. Once a map's masks are made, its picture's texture and the masks' textures are made on the
    /// main thread a little at a time (the picture in one frame, then 16 masks a frame), at the load or the main menu
    /// the masks were started at, so beginning an operation finds them made. They are the textures the map is built
    /// with (kept for the session either way: before, from the first operation on).
    /// </summary>
    public static void Update()
    {
        if (_jobs.Count == 0) return;
        foreach (var job in _jobs.Values)
        {
            if (!job.Masks.IsCompleted) continue;
            if (job.Masks.IsFaulted) { _jobs.Remove(Key(job.Map)); return; }   // made at the war start instead
            if (!job.Picture)
            {
                // the picture: once it is decoded (a game picture, or one not decoded here, is left to the war start)
                if (ImagePrep.Ready(job.Map.Image) || !ImagePrep.Pending(job.Map.Image))
                {
                    job.Picture = true;
                    if (ImagePrep.Ready(job.Map.Image)) { using var _ = Perf.Time("WarMap.prewarm"); ImageBridge.Sprite(job.Map.Image); }
                    return;
                }
                continue;
            }
            using (Perf.Time("WarMap.prewarm"))
            {
                var tiles = job.Map.Tiles;
                for (int n = 0; n < 16 && job.Uploaded < tiles.Count; n++, job.Uploaded++)
                {
                    var t = tiles[job.Uploaded];
                    var r = job.Masks.Result[t.Name];
                    WarMapBridge.MaskTexture(job.Map, t, r.px);
                }
            }
            if (job.Uploaded >= job.Map.Tiles.Count)
            {
                Plugin.Log.Msg($"War map: {job.Map.Mod}: {job.Map.Name}: its picture and {job.Uploaded} tile masks are ready for the war table.");
                Built(job.Map);
            }
            return;   // one step a frame
        }
    }

    /// <summary>The map is on the table and its mask textures are kept: the background masks are let go.</summary>
    public static void Built(WarMapSpec map)
    {
        var key = Key(map);
        _built.Add(key);
        if (_jobs.TryGetValue(key, out var job) && job.Masks.IsCompletedSuccessfully)
            _quads[key] = (job.Aspect, job.Map, job.Masks.Result.ToDictionary(kv => kv.Key, kv => kv.Value.q, StringComparer.Ordinal));
        _jobs.Remove(key);
    }

    /// <summary>The same map: the same tiles with the same outlines (the mods read again give new objects).</summary>
    static bool Same(WarMapSpec a, WarMapSpec b)
    {
        if (ReferenceEquals(a, b)) return true;
        if (a.Tiles.Count != b.Tiles.Count) return false;
        for (int i = 0; i < a.Tiles.Count; i++)
        {
            var x = a.Tiles[i]; var y = b.Tiles[i];
            if (x.Name != y.Name || x.Shape.Count != y.Shape.Count) return false;
            for (int k = 0; k < x.Shape.Count; k++) if (x.Shape[k] != y.Shape[k]) return false;
            if (!(x.Centre ?? Array.Empty<double>()).SequenceEqual(y.Centre ?? Array.Empty<double>())) return false;
        }
        return true;
    }

    static byte[] Flipped(byte[] px)
    {
        int n = WarMapKit.MaskSize;
        var o = new byte[px.Length];
        for (int row = 0; row < n; row++) Buffer.BlockCopy(px, row * n * 4, o, (n - 1 - row) * n * 4, n * 4);   // Unity rows start at the bottom
        return o;
    }

    /// <summary>A mod picture's width over its height, from its PNG header; null for a game picture or an unreadable file.</summary>
    internal static double? Aspect(string image)
    {
        if (image == null || !image.StartsWith(ImageKit.Prefix, StringComparison.Ordinal) || !Kit.Images.TryGetValue(image, out var path)) return null;
        try
        {
            var (w, h) = PngSize(path);
            return w > 0 && h > 0 ? (double)w / h : null;
        }
        catch { return null; }
    }

    internal static (int w, int h) PngSize(string path)
    {
        var b = new byte[24];
        using (var f = File.OpenRead(path)) if (f.Read(b, 0, 24) < 24) return (0, 0);
        // the signature, then the IHDR chunk: length, "IHDR", width, height (big-endian)
        if (b[0] != 0x89 || b[1] != (byte)'P' || b[12] != (byte)'I' || b[13] != (byte)'H') return (0, 0);
        int W(int o) => b[o] << 24 | b[o + 1] << 16 | b[o + 2] << 8 | b[o + 3];
        return (W(16), W(20));
    }
}
