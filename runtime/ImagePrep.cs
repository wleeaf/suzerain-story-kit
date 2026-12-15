using System.IO.Compression;
using System.Threading.Tasks;

namespace ModKit.Runtime;

/// <summary>
/// Big mod pictures decoded off the main thread once the mods load, so the moment that needs one only uploads it: a war
/// map's picture (the Zille map, 4096x1942, took about 400 ms of the main thread to decode when an operation began)
/// and the map paints' region pictures (2048x2048, about 500 ms at the first map show after a load: after a war, say).
/// Each is kept until it is taken, then let go: the texture made from it is what stays.
/// </summary>
static class ImagePrep
{
    /// <summary>A decoded picture: RGBA (4 bytes a pixel) or RGB (3), rows from the bottom as Unity keeps them.</summary>
    public sealed class Pixels
    {
        public int W, H, Channels;
        public byte[] Data;
    }
    static readonly Dictionary<string, (string path, Task<Pixels> task)> _jobs = new(StringComparer.Ordinal);
    /// <summary>Pictures asked for already: their textures (or the pixels made from them) are kept for the session.</summary>
    static readonly HashSet<string> _taken = new(StringComparer.Ordinal);

    /// <summary>Starts decoding these mod pictures ("mod:&lt;mod&gt;/&lt;name&gt;") unless one is under way or taken already.</summary>
    public static void Start(IEnumerable<string> keys)
    {
        foreach (var key in keys)
        {
            if (key == null || _taken.Contains(key) || !Kit.Images.TryGetValue(key, out var path)) continue;
            if (_jobs.TryGetValue(key, out var have) && have.path == path) continue;
            var p = path;
            _jobs[key] = (p, Task.Run(() =>
            {
                var sw = System.Diagnostics.Stopwatch.StartNew();
                var px = Png.Decode(File.ReadAllBytes(p));
                Plugin.Log.Msg(px != null ? $"Images: {key} decoded in the background ({px.W}x{px.H}) in {sw.ElapsedMilliseconds} ms."
                    : $"Images: {key} is a PNG kind the background decoder leaves to the game.");
                return px;
            }));
        }
    }

    /// <summary>The picture is being decoded, or decoded and waiting to be taken.</summary>
    public static bool Pending(string key) => _jobs.ContainsKey(key);

    /// <summary>The picture is decoded and waiting to be taken.</summary>
    public static bool Ready(string key) => _jobs.TryGetValue(key, out var j) && j.task.IsCompleted;

    /// <summary>The decoded picture (waiting for it if it is still being decoded), or null: not started, failed, or a
    /// kind of PNG left to the game's decoder. Taken: let go here.</summary>
    public static Pixels Take(string key)
    {
        _taken.Add(key);
        if (!_jobs.TryGetValue(key, out var job)) return null;
        _jobs.Remove(key);
        try
        {
            if (!job.task.IsCompleted) Plugin.Log.Msg($"Images: waiting for {key} being decoded in the background.");
            return job.task.Result;
        }
        catch (Exception e) { Plugin.Log.Warning($"Images: {key}: the background decode failed ({e.GetBaseException().Message}); the game decodes it."); return null; }
    }

    /// <summary>A texture of the decoded pixels, as the game's decoder makes it (RGBA32 or RGB24, no mipmaps, readable).</summary>
    public static UnityEngine.Texture2D Texture(Pixels p)
    {
        var tex = new UnityEngine.Texture2D(p.W, p.H, p.Channels == 4 ? UnityEngine.TextureFormat.RGBA32 : UnityEngine.TextureFormat.RGB24, false);
        // straight from the pinned array: no copy into a game-side array first
        var pin = System.Runtime.InteropServices.GCHandle.Alloc(p.Data, System.Runtime.InteropServices.GCHandleType.Pinned);
        try { tex.LoadRawTextureData(pin.AddrOfPinnedObject(), p.Data.Length); }
        finally { pin.Free(); }
        tex.Apply(false, false);
        return tex;
    }
}

/// <summary>
/// A PNG decoder for the kinds the editor writes: 8 bits a channel, RGB or RGBA, not interlaced. Anything else gives
/// null (the game's own decoder takes it, on the main thread).
/// </summary>
static class Png
{
    public static ImagePrep.Pixels Decode(byte[] f)
    {
        if (f.Length < 33 || f[0] != 0x89 || f[1] != (byte)'P' || f[2] != (byte)'N' || f[3] != (byte)'G') return null;
        int U(int o) => f[o] << 24 | f[o + 1] << 16 | f[o + 2] << 8 | f[o + 3];
        int w = 0, h = 0, ch = 0;
        using var idat = new MemoryStream();
        for (int o = 8; o + 8 <= f.Length;)
        {
            int len = U(o); string type = System.Text.Encoding.ASCII.GetString(f, o + 4, 4);
            if (len < 0 || o + 12 + len > f.Length) return null;
            if (type == "IHDR")
            {
                w = U(o + 8); h = U(o + 12);
                byte depth = f[o + 16], colour = f[o + 17], interlace = f[o + 20];
                if (depth != 8 || interlace != 0 || (colour != 2 && colour != 6)) return null;
                ch = colour == 6 ? 4 : 3;
            }
            else if (type == "IDAT") idat.Write(f, o + 8, len);
            else if (type == "IEND") break;
            o += 12 + len;
        }
        if (w <= 0 || h <= 0 || ch == 0) return null;
        int stride = w * ch;
        var raw = new byte[(long)(stride + 1) * h];
        idat.Position = 0;
        using (var z = new ZLibStream(idat, CompressionMode.Decompress))
        {
            int got = 0, n;
            while (got < raw.Length && (n = z.Read(raw, got, raw.Length - got)) > 0) got += n;
            if (got < raw.Length) return null;
        }
        // Unfiltered row by row, written bottom row first (Unity's order).
        var px = new byte[(long)stride * h];
        var prev = new byte[stride];
        var cur = new byte[stride];
        for (int y = 0; y < h; y++)
        {
            int at = y * (stride + 1), filter = raw[at];
            Buffer.BlockCopy(raw, at + 1, cur, 0, stride);
            switch (filter)
            {
                case 0: break;
                case 1: for (int i = ch; i < stride; i++) cur[i] += cur[i - ch]; break;
                case 2: for (int i = 0; i < stride; i++) cur[i] += prev[i]; break;
                case 3:
                    for (int i = 0; i < stride; i++) cur[i] += (byte)(((i >= ch ? cur[i - ch] : 0) + prev[i]) >> 1);
                    break;
                case 4:
                    for (int i = 0; i < stride; i++)
                    {
                        int a = i >= ch ? cur[i - ch] : 0, b = prev[i], c = i >= ch ? prev[i - ch] : 0;
                        int p = a + b - c, pa = Math.Abs(p - a), pb = Math.Abs(p - b), pc = Math.Abs(p - c);
                        cur[i] += (byte)(pa <= pb && pa <= pc ? a : pb <= pc ? b : c);
                    }
                    break;
                default: return null;
            }
            Buffer.BlockCopy(cur, 0, px, (h - 1 - y) * stride, stride);
            (prev, cur) = (cur, prev);
        }
        return new ImagePrep.Pixels { W = w, H = h, Channels = ch, Data = px };
    }
}
