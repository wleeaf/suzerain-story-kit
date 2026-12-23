using System.Numerics;
using System.Text;
using System.Text.Json;

namespace ModKit.Runtime;

/// <summary>
/// A 3D scene file (.glb, glTF 2.0 in one file) as Blender and most 3D programs export it: objects with their names and
/// places, models, materials with their pictures, lights, cameras and movements. Read into the game's own terms: Y up,
/// Z forward, the X axis mirrored from the file's, triangles turned to match, texture rows from the bottom. What a file
/// asks for that isn't read is said in <see cref="Problems"/>; a file that can't be used at all throws a
/// FormatException that says what to do. Game-independent, so MergeTest runs it too.
/// </summary>
public sealed class Glb
{
    public sealed class Node { public string Name; public int Parent = -1, Model = -1, Light = -1, Camera = -1, Skin = -1; public bool Shadows = true; public Vector3 At, Scale = Vector3.One; public Quaternion Turn = Quaternion.Identity; }
    public sealed class Part
    {
        public Vector3[] Points, Normals; public Vector2[] Uv; public Vector4[] Tangents; public int[] Triangles; public int Material = -1;
        /// <summary>For a model held by bones: each point's four, by their place in the <see cref="Skin"/>, and how much each holds it.</summary>
        public int[] Joints; public Vector4[] Weights;
        /// <summary>Whether a ray in the model's own space meets it (either side), and how far along.</summary>
        public bool Hit(Vector3 o, Vector3 d, out float far)
        {
            far = float.MaxValue;
            var p = Points; var t = Triangles;
            for (int i = 0; i + 2 < t.Length; i += 3)
            {
                var a = p[t[i]]; var e1 = p[t[i + 1]] - a; var e2 = p[t[i + 2]] - a;
                var h = Vector3.Cross(d, e2); float det = Vector3.Dot(e1, h);
                if (det > -1e-12f && det < 1e-12f) continue;
                float f = 1 / det; var s = o - a; float u = f * Vector3.Dot(s, h); if (u < 0 || u > 1) continue;
                var q = Vector3.Cross(s, e1); float v = f * Vector3.Dot(d, q); if (v < 0 || u + v > 1) continue;
                float w = f * Vector3.Dot(e2, q); if (w > 1e-6f && w < far) far = w;
            }
            return far < float.MaxValue;
        }
    }
    public sealed class Model { public string Name; public List<Part> Parts = new(); }
    /// <summary>The bones that hold a model: objects of the file, and for each what takes the model as made into the bone's own space.</summary>
    public sealed class Skin { public int[] Bones; public Matrix4x4[] Into; }
    public enum Alpha { Solid, Cut, Blend }
    public sealed class Material
    {
        public string Name; public Vector4 Colour = Vector4.One; public Vector3 Glow; public float Metal = 1, Rough = 1, Cutoff = .5f, Bump = 1; public Alpha Alpha; public bool TwoSided;
        /// <summary>Pictures by index in <see cref="Images"/>, or -1. Surface holds roughness (green) and metal (blue).</summary>
        public int ColourMap = -1, SurfaceMap = -1, BumpMap = -1, GlowMap = -1;
    }
    public enum LightKind { Point, Spot, Sun }
    /// <summary>Power as the file has it: candela, or lux for a sun. Range 0: no limit given. Angles in degrees, whole cone.</summary>
    public sealed class Light { public LightKind Kind; public Vector3 Colour = Vector3.One; public float Power = 1, Range, Inner, Outer = 90; }
    public sealed class Camera { public float Height, Shape, Near = .05f, Far = 100; public bool Flat; }
    public enum What { Place, Turn, Size }
    public sealed class Track { public int Node; public What What; public float[] Times; public Vector4[] Values; public bool Step, Curve; }
    public sealed class Clip
    {
        public string Name; public float Length; public List<Track> Tracks = new();
        public static Vector4 At(Track k, float t)
        {
            var ts = k.Times; int n = ts.Length, m = k.Curve ? 3 : 1, c = k.Curve ? 1 : 0;
            if (t <= ts[0]) return k.Values[c]; if (t >= ts[n - 1]) return k.Values[(n - 1) * m + c];
            int i = Array.BinarySearch(ts, t); if (i < 0) i = ~i - 1; if (i >= n - 1) i = n - 2;
            float len = ts[i + 1] - ts[i], x = len <= 0 ? 1 : (t - ts[i]) / len; var a = k.Values[i * m + c]; var b = k.Values[(i + 1) * m + c];
            if (k.Step) return a;
            if (k.Curve)
            {
                float x2 = x * x, x3 = x2 * x; var r = (2 * x3 - 3 * x2 + 1) * a + len * (x3 - 2 * x2 + x) * k.Values[i * 3 + 2] + (3 * x2 - 2 * x3) * b + len * (x3 - x2) * k.Values[(i + 1) * 3];
                return k.What == What.Turn ? Vector4.Normalize(r) : r;
            }
            if (k.What != What.Turn) return Vector4.Lerp(a, b, x);
            var q = Quaternion.Slerp(new(a.X, a.Y, a.Z, a.W), new(b.X, b.Y, b.Z, b.W), x); return new(q.X, q.Y, q.Z, q.W);
        }
    }
    public sealed class Image { public string Name; public byte[] Data; }

    public readonly List<Node> Nodes = new();
    public readonly List<Model> Models = new();
    public readonly List<Material> Materials = new();
    public readonly List<Image> Images = new();
    public readonly List<Light> Lights = new();
    public readonly List<Camera> Cameras = new();
    public readonly List<Clip> Clips = new();
    public readonly List<Skin> Skins = new();
    public readonly List<string> Problems = new();
    public int TriangleCount => Models.Sum(m => m.Parts.Sum(p => p.Triangles.Length / 3));

    /// <summary>What can be named in a file, read from its first part alone (a big file's pictures stay on the disk).</summary>
    public sealed class Outline { public List<string> Objects = new(), Clips = new(), Cameras = new(); }

    static readonly string[] Known = { "KHR_lights_punctual", "KHR_materials_emissive_strength", "KHR_texture_transform" };

    static FormatException Bad(string why) => new(why);

    static (int json, int length) Head(byte[] h, long size)
    {
        if (size < 20 || h.Length < 20 || BitConverter.ToUInt32(h, 0) != 0x46546C67) throw Bad("is not a .glb file (in Blender: File, Export, glTF 2.0, format \"glTF Binary (.glb)\")");
        if (BitConverter.ToUInt32(h, 4) != 2) throw Bad($"is glTF version {BitConverter.ToUInt32(h, 4)}; export it as glTF 2.0");
        long n = BitConverter.ToUInt32(h, 12);
        if (BitConverter.ToUInt32(h, 16) != 0x4E4F534A || 20 + n > size) throw Bad("is damaged or cut short; export it again");
        return (20, (int)n);
    }

    public static Outline ReadOutline(string path)
    {
        using var f = File.OpenRead(path);
        var h = new byte[20]; int got = f.Read(h, 0, 20); if (got < 20) h = new byte[0];
        var (_, n) = Head(h, f.Length);
        var json = new byte[n]; for (int at = 0; at < n;) { int r = f.Read(json, at, n - at); if (r <= 0) throw Bad("is damaged or cut short; export it again"); at += r; }
        using var doc = JsonDocument.Parse(json); var root = doc.RootElement; Usable(root);
        var o = new Outline(); int i = 0;
        foreach (var x in Arr(root, "nodes")) { var name = Text(x, "name") ?? "object " + i; o.Objects.Add(name); if (x.TryGetProperty("camera", out _)) o.Cameras.Add(name); i++; }
        i = 0; foreach (var x in Arr(root, "animations")) o.Clips.Add(Text(x, "name") ?? "movement " + i++);
        return o;
    }

    static void Usable(JsonElement root)
    {
        foreach (var e in Arr(root, "extensionsRequired"))
        {
            var x = e.GetString();
            if (Known.Contains(x)) continue;
            throw Bad(x is "KHR_draco_mesh_compression" or "EXT_meshopt_compression" ? "has compressed models; export it with Compression switched off"
                : x is "KHR_texture_basisu" or "EXT_texture_webp" ? "has its pictures in a format the game can't read; export them as PNG or JPEG" : $"needs {x}, which isn't supported");
        }
    }

    public static Glb Read(byte[] d)
    {
        var (at, n) = Head(d, d.Length);
        using var doc = JsonDocument.Parse(new ReadOnlyMemory<byte>(d, at, n)); var root = doc.RootElement; Usable(root);
        int bin = at + n, binLength = 0;
        if (bin + 8 <= d.Length && BitConverter.ToUInt32(d, bin + 4) == 0x004E4942) { binLength = (int)BitConverter.ToUInt32(d, bin); bin += 8; if (bin + (long)binLength > d.Length) throw Bad("is damaged or cut short; export it again"); }
        try { return new Glb().Load(root, d, bin, binLength); }
        catch (Exception e) when (e is IndexOutOfRangeException or ArgumentException or KeyNotFoundException or InvalidOperationException or OverflowException) { throw Bad($"doesn't hold together ({e.Message}); export it again"); }
    }

    // ---- the parts of the file
    static IEnumerable<JsonElement> Arr(JsonElement o, string k) => o.TryGetProperty(k, out var a) && a.ValueKind == JsonValueKind.Array ? a.EnumerateArray().ToArray() : Array.Empty<JsonElement>();
    static string Text(JsonElement o, string k) => o.TryGetProperty(k, out var v) && v.ValueKind == JsonValueKind.String && v.GetString().Trim().Length > 0 ? v.GetString() : null;
    static int Int(JsonElement o, string k, int or = -1) => o.TryGetProperty(k, out var v) ? v.GetInt32() : or;
    static float Num(JsonElement o, string k, float or) => o.TryGetProperty(k, out var v) ? v.GetSingle() : or;
    static float[] Nums(JsonElement o, string k) => o.TryGetProperty(k, out var v) ? v.EnumerateArray().Select(x => x.GetSingle()).ToArray() : null;
    static JsonElement? Ext(JsonElement o, string name) => o.TryGetProperty("extensions", out var e) && e.TryGetProperty(name, out var x) ? x : null;
    void Note(string s) { if (!Problems.Contains(s)) Problems.Add(s); }

    JsonElement[] _views, _accessors; byte[] _d; int _bin, _binLength;

    /// <summary>An accessor's numbers, one row after another.</summary>
    float[] Floats(int index, int width)
    {
        var a = _accessors[index]; int count = a.GetProperty("count").GetInt32(), type = a.GetProperty("componentType").GetInt32();
        int has = a.GetProperty("type").GetString() switch { "SCALAR" => 1, "VEC2" => 2, "VEC3" => 3, "VEC4" => 4, _ => 16 };
        if (has < width) throw Bad("doesn't hold together (a list of the wrong kind); export it again");
        if (a.TryGetProperty("sparse", out _)) throw Bad("stores models as differences (sparse accessors), which isn't supported; export it without shape keys");
        var r = new float[count * width]; if (!a.TryGetProperty("bufferView", out var bv)) return r;
        var (at, stride) = Place(a, bv.GetInt32(), Size(type) * has, count); bool norm = a.TryGetProperty("normalized", out var nm) && nm.GetBoolean();
        for (int i = 0; i < count; i++) for (int j = 0; j < width; j++)
            {
                int p = at + i * stride + j * Size(type);
                r[i * width + j] = type switch
                {
                    5126 => BitConverter.ToSingle(_d, p), 5121 => _d[p] / (norm ? 255f : 1), 5123 => BitConverter.ToUInt16(_d, p) / (norm ? 65535f : 1),
                    5120 => norm ? Math.Max((sbyte)_d[p] / 127f, -1) : (sbyte)_d[p], 5122 => norm ? Math.Max(BitConverter.ToInt16(_d, p) / 32767f, -1) : BitConverter.ToInt16(_d, p), _ => BitConverter.ToUInt32(_d, p),
                };
            }
        return r;
    }
    static int Size(int type) => type switch { 5120 or 5121 => 1, 5122 or 5123 => 2, _ => 4 };
    (int at, int stride) Place(JsonElement a, int view, int row, int count)
    {
        var v = _views[view]; if (Int(v, "buffer", 0) != 0) throw Bad("keeps its data in other files; export it as one .glb file");
        int off = Int(v, "byteOffset", 0) + Int(a, "byteOffset", 0), stride = Int(v, "byteStride", 0); if (stride == 0) stride = row;
        if (count > 0 && off + (long)stride * (count - 1) + row > _binLength) throw Bad("is damaged or cut short; export it again");
        return (_bin + off, stride);
    }
    int[] Indices(int index)
    {
        var a = _accessors[index]; int count = a.GetProperty("count").GetInt32(), type = a.GetProperty("componentType").GetInt32(), s = Size(type);
        var (at, stride) = Place(a, a.GetProperty("bufferView").GetInt32(), s, count); var r = new int[count];
        for (int i = 0; i < count; i++) { int p = at + i * stride; r[i] = s == 1 ? _d[p] : s == 2 ? BitConverter.ToUInt16(_d, p) : (int)BitConverter.ToUInt32(_d, p); }
        return r;
    }

    // The file's X runs the other way from the game's.
    static Vector3 Flip(float x, float y, float z) => new(-x, y, z);
    static Quaternion FlipTurn(float x, float y, float z, float w) => new(x, -y, -z, w);

    Glb Load(JsonElement root, byte[] d, int bin, int binLength)
    {
        _d = d; _bin = bin; _binLength = binLength; _views = Arr(root, "bufferViews").ToArray(); _accessors = Arr(root, "accessors").ToArray();
        foreach (var b in Arr(root, "buffers")) if (Text(b, "uri") != null) throw Bad("keeps its data in other files; export it as one .glb file");
        int i = 0;
        foreach (var x in Arr(root, "images"))
        {
            var im = new Image { Name = Text(x, "name") ?? "picture " + i++ };
            var mime = Text(x, "mimeType");
            if (!x.TryGetProperty("bufferView", out var bv)) Note($"the picture {im.Name} is in another file, so it is left out; export as one .glb file");
            else if (mime is not (null or "image/png" or "image/jpeg")) Note($"the picture {im.Name} is {mime}, which the game can't read; use PNG or JPEG");
            else { var v = _views[bv.GetInt32()]; int len = v.GetProperty("byteLength").GetInt32(); var (at, _) = Place(x, bv.GetInt32(), len, 1); im.Data = new byte[len]; Array.Copy(d, at, im.Data, 0, len); }
            Images.Add(im);
        }
        var textures = Arr(root, "textures").Select(t => Int(t, "source")).ToArray();
        var shifts = new Dictionary<int, (Vector2 off, Vector2 scale, float turn, int set)>();
        foreach (var x in Arr(root, "materials"))
        {
            var m = new Material { Name = Text(x, "name") ?? "material " + Materials.Count, TwoSided = x.TryGetProperty("doubleSided", out var ds) && ds.GetBoolean(), Cutoff = Num(x, "alphaCutoff", .5f) };
            (Vector2, Vector2, float, int)? first = null;
            int Map(JsonElement o, string k)
            {
                if (!o.TryGetProperty(k, out var t)) return -1;
                var s = (off: Vector2.Zero, scale: Vector2.One, turn: 0f, set: Int(t, "texCoord", 0));
                if (Ext(t, "KHR_texture_transform") is { } tr)
                {
                    if (Nums(tr, "offset") is { } of) s.off = new(of[0], of[1]); if (Nums(tr, "scale") is { } sc) s.scale = new(sc[0], sc[1]);
                    s.turn = Num(tr, "rotation", 0); s.set = Int(tr, "texCoord", s.set);
                }
                if (first == null) first = s; else if (!first.Value.Equals(s)) Note($"the material {m.Name} places its pictures differently from each other; all are placed as the first");
                int im = textures[t.GetProperty("index").GetInt32()]; return im >= 0 && Images[im].Data != null ? im : -1;
            }
            if (x.TryGetProperty("pbrMetallicRoughness", out var p))
            {
                if (Nums(p, "baseColorFactor") is { } c) m.Colour = new(c[0], c[1], c[2], c[3]);
                m.Metal = Num(p, "metallicFactor", 1); m.Rough = Num(p, "roughnessFactor", 1); m.ColourMap = Map(p, "baseColorTexture"); m.SurfaceMap = Map(p, "metallicRoughnessTexture");
            }
            m.BumpMap = Map(x, "normalTexture"); if (m.BumpMap >= 0) m.Bump = Num(x.GetProperty("normalTexture"), "scale", 1);
            m.GlowMap = Map(x, "emissiveTexture");
            if (Nums(x, "emissiveFactor") is { } g) m.Glow = new Vector3(g[0], g[1], g[2]) * (Ext(x, "KHR_materials_emissive_strength") is { } es ? Num(es, "emissiveStrength", 1) : 1);
            m.Alpha = Text(x, "alphaMode") switch { "BLEND" => Alpha.Blend, "MASK" => Alpha.Cut, _ => Alpha.Solid };
            if (first != null) shifts[Materials.Count] = first.Value;
            Materials.Add(m);
        }
        foreach (var x in Arr(root, "meshes"))
        {
            var m = new Model { Name = Text(x, "name") ?? "model " + Models.Count };
            foreach (var p in Arr(x, "primitives"))
            {
                if (Int(p, "mode", 4) != 4) { Note($"the model {m.Name} has loose points or lines, which aren't shown"); continue; }
                if (p.TryGetProperty("targets", out _)) Note($"the model {m.Name} has shape keys, which don't move here");
                var at = p.GetProperty("attributes"); var part = new Part { Material = Int(p, "material") };
                var v = Floats(at.GetProperty("POSITION").GetInt32(), 3); int n = v.Length / 3; part.Points = new Vector3[n];
                for (int k = 0; k < n; k++) part.Points[k] = Flip(v[k * 3], v[k * 3 + 1], v[k * 3 + 2]);
                part.Triangles = p.TryGetProperty("indices", out var ix) ? Indices(ix.GetInt32()) : Enumerable.Range(0, n - n % 3).ToArray();
                foreach (var t in part.Triangles) if (t < 0 || t >= n) throw Bad("is damaged (a model names a point it doesn't have); export it again");
                for (int k = 0; k + 2 < part.Triangles.Length; k += 3) (part.Triangles[k + 1], part.Triangles[k + 2]) = (part.Triangles[k + 2], part.Triangles[k + 1]);
                if (at.TryGetProperty("NORMAL", out var no)) { var q = Floats(no.GetInt32(), 3); part.Normals = new Vector3[n]; for (int k = 0; k < n; k++) part.Normals[k] = Flip(q[k * 3], q[k * 3 + 1], q[k * 3 + 2]); }
                else Shade(part);
                var sh = shifts.TryGetValue(part.Material, out var s0) ? s0 : (off: Vector2.Zero, scale: Vector2.One, turn: 0f, set: 0);
                part.Uv = new Vector2[n];
                if (at.TryGetProperty("TEXCOORD_" + sh.set, out var tc))
                {
                    var q = Floats(tc.GetInt32(), 2); float co = MathF.Cos(sh.turn), si = MathF.Sin(sh.turn);
                    for (int k = 0; k < n; k++) { float a = q[k * 2] * sh.scale.X, b = q[k * 2 + 1] * sh.scale.Y; part.Uv[k] = new(a * co + b * si + sh.off.X, 1 - (b * co - a * si + sh.off.Y)); }
                }
                else if (shifts.ContainsKey(part.Material)) Note($"the model {m.Name} has a material with a picture but no UV map, so the picture isn't placed; unwrap it");
                if (at.TryGetProperty("JOINTS_0", out var jo) && at.TryGetProperty("WEIGHTS_0", out var we))
                {
                    if (at.TryGetProperty("JOINTS_1", out _)) Note($"the model {m.Name} has points held by more than four bones; the first four count");
                    part.Joints = Floats(jo.GetInt32(), 4).Select(q => (int)q).ToArray(); var q4 = Floats(we.GetInt32(), 4); part.Weights = new Vector4[n];
                    for (int k = 0; k < n; k++) { var q = new Vector4(q4[k * 4], q4[k * 4 + 1], q4[k * 4 + 2], q4[k * 4 + 3]); float all = q.X + q.Y + q.Z + q.W; part.Weights[k] = all > 1e-6f ? q / all : Vector4.UnitX; }
                }
                if (part.Material >= 0 && Materials[part.Material].BumpMap >= 0) Along(part);
                if (part.Material >= 0 && Materials[part.Material].TwoSided && Open(part)) Back(part);
                m.Parts.Add(part);
            }
            Models.Add(m);
        }
        if (Ext(root, "KHR_lights_punctual") is { } le)
            foreach (var x in Arr(le, "lights"))
            {
                var l = new Light { Power = Num(x, "intensity", 1), Range = Num(x, "range", 0), Kind = Text(x, "type") switch { "directional" => LightKind.Sun, "spot" => LightKind.Spot, _ => LightKind.Point } };
                if (Nums(x, "color") is { } c) l.Colour = new(c[0], c[1], c[2]);
                if (x.TryGetProperty("spot", out var sp)) { l.Inner = Num(sp, "innerConeAngle", 0) * 360 / MathF.PI; l.Outer = Num(sp, "outerConeAngle", MathF.PI / 4) * 360 / MathF.PI; }
                Lights.Add(l);
            }
        foreach (var x in Arr(root, "cameras"))
        {
            var c = new Camera();
            if (x.TryGetProperty("perspective", out var p)) { c.Height = p.GetProperty("yfov").GetSingle() * 180 / MathF.PI; c.Shape = Num(p, "aspectRatio", 0); c.Near = Num(p, "znear", .05f); c.Far = Num(p, "zfar", 100); }
            else if (x.TryGetProperty("orthographic", out var o)) { c.Flat = true; c.Height = o.GetProperty("ymag").GetSingle(); c.Shape = o.GetProperty("xmag").GetSingle() / c.Height; c.Near = Num(o, "znear", .05f); c.Far = Num(o, "zfar", 100); }
            Cameras.Add(c);
        }
        var nodes = Arr(root, "nodes").ToArray();
        foreach (var x in nodes)
        {
            var o = new Node { Name = Text(x, "name") ?? "object " + Nodes.Count, Model = Int(x, "mesh"), Camera = Int(x, "camera"), Light = Ext(x, "KHR_lights_punctual") is { } l ? Int(l, "light") : -1 };
            if (x.TryGetProperty("extras", out var more) && more.ValueKind == JsonValueKind.Object && more.TryGetProperty("shadows", out var sh)) o.Shadows = !(sh.ValueKind == JsonValueKind.False || sh.ValueKind == JsonValueKind.Number && sh.GetDouble() == 0);   // a light with the custom property "shadows" = 0 casts none
            if (Nums(x, "matrix") is { } m)
            {
                var mx = new Matrix4x4(m[0], m[1], m[2], m[3], m[4], m[5], m[6], m[7], m[8], m[9], m[10], m[11], m[12], m[13], m[14], m[15]);
                if (!Matrix4x4.Decompose(mx, out var sc, out var ro, out var tr)) Note($"the object {o.Name} is skewed, which isn't kept; apply its transforms");
                o.At = Flip(tr.X, tr.Y, tr.Z); o.Turn = FlipTurn(ro.X, ro.Y, ro.Z, ro.W); o.Scale = sc;
            }
            if (Nums(x, "translation") is { } t) o.At = Flip(t[0], t[1], t[2]);
            if (Nums(x, "rotation") is { } r) o.Turn = FlipTurn(r[0], r[1], r[2], r[3]);
            if (Nums(x, "scale") is { } s) o.Scale = new(s[0], s[1], s[2]);
            o.Skin = o.Model >= 0 ? Int(x, "skin") : -1;
            Nodes.Add(o);
        }
        for (int k = 0; k < nodes.Length; k++) if (nodes[k].TryGetProperty("children", out var ch)) foreach (var c in ch.EnumerateArray()) Nodes[c.GetInt32()].Parent = k;
        for (int k = 0; k < Nodes.Count; k++) { int up = k, steps = 0; while ((up = Nodes[up].Parent) >= 0) if (++steps > Nodes.Count) throw Bad("is damaged (an object is inside itself); export it again"); }
        foreach (var x in Arr(root, "skins"))
        {
            var k = new Skin { Bones = x.GetProperty("joints").EnumerateArray().Select(q => q.GetInt32()).ToArray() }; k.Into = Enumerable.Repeat(Matrix4x4.Identity, k.Bones.Length).ToArray();
            if (x.TryGetProperty("inverseBindMatrices", out var ib))
            {
                // Sixteen numbers, a column after another: read as rows they are the same matrix for points written as rows.
                var f = Floats(ib.GetInt32(), 16); for (int q = 0; q < k.Bones.Length; q++) { int o = q * 16; k.Into[q] = new(f[o], -f[o + 1], -f[o + 2], 0, -f[o + 4], f[o + 5], f[o + 6], 0, -f[o + 8], f[o + 9], f[o + 10], 0, -f[o + 12], f[o + 13], f[o + 14], 1); }
            }
            Skins.Add(k);
        }
        foreach (var o in Nodes)
        {
            if (o.Skin < 0) continue; var k = Skins[o.Skin]; if (k.Bones.Any(b => b < 0 || b >= Nodes.Count)) throw Bad("is damaged (a bone that isn't there); export it again");
            foreach (var p in Models[o.Model].Parts) if (p.Joints != null && p.Joints.Any(j => j < 0 || j >= k.Bones.Length)) throw Bad("is damaged (a model names a bone it doesn't have); export it again");
        }
        foreach (var x in Arr(root, "animations"))
        {
            var c = new Clip { Name = Text(x, "name") ?? "movement " + Clips.Count }; var sm = Arr(x, "samplers").ToArray();
            foreach (var ch in Arr(x, "channels"))
            {
                var tg = ch.GetProperty("target"); int node = Int(tg, "node"); var path = Text(tg, "path"); if (node < 0) continue;
                if (path is not ("translation" or "rotation" or "scale")) { Note($"the movement {c.Name} changes {path}, which isn't supported"); continue; }
                var s = sm[ch.GetProperty("sampler").GetInt32()]; var how = Text(s, "interpolation");
                var k = new Track { Node = node, What = path == "translation" ? What.Place : path == "rotation" ? What.Turn : What.Size, Step = how == "STEP", Curve = how == "CUBICSPLINE", Times = Floats(s.GetProperty("input").GetInt32(), 1) };
                int w = path == "rotation" ? 4 : 3; var v = Floats(s.GetProperty("output").GetInt32(), w); k.Values = new Vector4[v.Length / w];
                for (int q = 0; q < k.Values.Length; q++)
                {
                    if (w == 4) { var f = FlipTurn(v[q * 4], v[q * 4 + 1], v[q * 4 + 2], v[q * 4 + 3]); k.Values[q] = new(f.X, f.Y, f.Z, f.W); }
                    else k.Values[q] = new(path == "translation" ? -v[q * 3] : v[q * 3], v[q * 3 + 1], v[q * 3 + 2], 0);
                }
                if (k.Times.Length == 0 || k.Values.Length < k.Times.Length * (k.Curve ? 3 : 1)) throw Bad($"is damaged (the movement {c.Name}); export it again");
                c.Length = Math.Max(c.Length, k.Times[^1]); c.Tracks.Add(k);
            }
            Clips.Add(c);
        }
        _d = null; _views = _accessors = null;
        return this;
    }

    /// <summary>Whether a model has edges with a surface on one side only (a sheet, a lampshade), so its back can be seen.
    /// A closed one's never is, though Blender marks every material two-sided.</summary>
    static bool Open(Part p)
    {
        var spot = new Dictionary<(int, int, int), int>(); var at = new int[p.Points.Length];
        for (int i = 0; i < at.Length; i++) { var v = p.Points[i]; var k = ((int)MathF.Round(v.X * 20000), (int)MathF.Round(v.Y * 20000), (int)MathF.Round(v.Z * 20000)); if (!spot.TryGetValue(k, out at[i])) spot[k] = at[i] = spot.Count; }
        var edges = new Dictionary<(int, int), int>(); var t = p.Triangles;
        for (int i = 0; i + 2 < t.Length; i += 3) for (int k = 0; k < 3; k++) { int a = at[t[i + k]], b = at[t[i + (k + 1) % 3]]; if (a == b) continue; var e = a < b ? (a, b) : (b, a); edges[e] = edges.GetValueOrDefault(e) + 1; }
        return edges.Values.Any(n => n == 1);
    }

    /// <summary>The same surface again, facing the other way: the game draws only what faces the camera.</summary>
    static void Back(Part p)
    {
        int n = p.Points.Length, m = p.Triangles.Length;
        p.Points = p.Points.Concat(p.Points).ToArray(); p.Uv = p.Uv.Concat(p.Uv).ToArray(); p.Normals = p.Normals.Concat(p.Normals.Select(v => -v)).ToArray();
        if (p.Tangents != null) p.Tangents = p.Tangents.Concat(p.Tangents.Select(v => new Vector4(v.X, v.Y, v.Z, -v.W))).ToArray();
        if (p.Joints != null) { p.Joints = p.Joints.Concat(p.Joints).ToArray(); p.Weights = p.Weights.Concat(p.Weights).ToArray(); }
        var t = new int[m * 2]; Array.Copy(p.Triangles, t, m); for (int i = 0; i + 2 < m; i += 3) { t[m + i] = p.Triangles[i] + n; t[m + i + 1] = p.Triangles[i + 2] + n; t[m + i + 2] = p.Triangles[i + 1] + n; }
        p.Triangles = t;
    }

    /// <summary>Normals for a model that came without: each point's faces, averaged.</summary>
    static void Shade(Part p)
    {
        p.Normals = new Vector3[p.Points.Length]; var t = p.Triangles;
        for (int i = 0; i + 2 < t.Length; i += 3) { var n = Vector3.Cross(p.Points[t[i + 1]] - p.Points[t[i]], p.Points[t[i + 2]] - p.Points[t[i]]); for (int k = 0; k < 3; k++) p.Normals[t[i + k]] += n; }
        for (int i = 0; i < p.Normals.Length; i++) p.Normals[i] = p.Normals[i].LengthSquared() > 1e-20f ? Vector3.Normalize(p.Normals[i]) : Vector3.UnitY;
    }

    /// <summary>Which way the picture runs over the surface at each point: what a bump picture needs.</summary>
    static void Along(Part p)
    {
        int n = p.Points.Length; var a = new Vector3[n]; var b = new Vector3[n]; var t = p.Triangles;
        for (int i = 0; i + 2 < t.Length; i += 3)
        {
            int x = t[i], y = t[i + 1], z = t[i + 2]; var e1 = p.Points[y] - p.Points[x]; var e2 = p.Points[z] - p.Points[x]; var u1 = p.Uv[y] - p.Uv[x]; var u2 = p.Uv[z] - p.Uv[x];
            float r = u1.X * u2.Y - u2.X * u1.Y; if (Math.Abs(r) < 1e-12f) continue; r = 1 / r;
            var s = (e1 * u2.Y - e2 * u1.Y) * r; var q = (e2 * u1.X - e1 * u2.X) * r;
            foreach (var k in new[] { x, y, z }) { a[k] += s; b[k] += q; }
        }
        p.Tangents = new Vector4[n];
        for (int i = 0; i < n; i++)
        {
            var no = p.Normals[i]; var s = a[i] - no * Vector3.Dot(no, a[i]);
            if (s.LengthSquared() < 1e-20f) s = Vector3.Cross(no, Math.Abs(no.Y) < .9f ? Vector3.UnitY : Vector3.UnitX);
            s = Vector3.Normalize(s); p.Tangents[i] = new(s, Vector3.Dot(Vector3.Cross(no, s), b[i]) < 0 ? -1 : 1);
        }
    }
}
