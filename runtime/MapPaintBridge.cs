using HarmonyLib;
using Il2Cpp;
using Il2CppInterop.Runtime.InteropTypes.Arrays;
using UnityEngine;

namespace ModKit.Runtime;

/// <summary>
/// Map paints (kit/MapPaint.json) on the national map. The game's map layers are objects in the map scene (a MapLayer
/// with a model whose material draws one texture over the base map), switched on and off by their MapLayerData rule.
/// A paint is a copy of one of them, drawn above it, whose texture is made here: the parts of the mod's region picture
/// that are painted now take the layer's own colours (or a colour), the rest of the region is left clear, and a band runs
/// along the edge of what is painted. The layer's texture is read back through the GPU (the game's textures are not
/// readable), so the mod never holds a copy of the game's art. Checked when the map's layers are set up and after every
/// story fragment; the picture is made again only when what is painted changes.
/// </summary>
static class MapPaintBridge
{
    static void Log(string s) => Plugin.Log.Msg("Map paint: " + s);
    static void Warn(string s) => Plugin.Log.Warning("Map paint: " + s);

    sealed class Drawn
    {
        public GameObject Clone;
        public Texture2D Tex;
        public string Key;
        public string State;
        public bool Assigned;
        public Material[] Mats;   // the copy's own materials, one per renderer, carrying the paint's texture
    }
    static readonly Dictionary<string, Drawn> _drawn = new(StringComparer.Ordinal);
    static readonly Dictionary<string, (byte[] px, int w, int h)> _layers = new(StringComparer.Ordinal);
    static readonly Dictionary<string, (byte[] px, int w, int h)> _regions = new(StringComparer.Ordinal);
    static readonly HashSet<string> _told = new(StringComparer.Ordinal);
    /// <summary>What each paint shows now, for the playtest's probes ("parts 1,3 painted, band on").</summary>
    public static readonly Dictionary<string, string> Shown = new(StringComparer.Ordinal);
    static string LastStats = "";

    static bool Holds(string rule)
    {
        if (string.IsNullOrWhiteSpace(rule)) return true;
        try { return VeinsLuaHelper.IsTrue(rule); } catch (Exception x) { Once("rule:" + rule, $"the rule {rule} can't be run: {x.Message}"); return false; }
    }
    static void Once(string key, string text) { if (_told.Add(key)) Warn(text); }

    public static void Refresh(string why)
    {
        if (Kit.Paints.Count == 0) return;
        MapLayerManager mgr = null;
        try { mgr = Managers.Instance?.MapLayerManager; } catch { }
        if (mgr?.mapLayers == null) return;
        foreach (var spec in Kit.Paints.Values.OrderBy(p => p.Order).ThenBy(p => p.Name, StringComparer.Ordinal))
        {
            try { Apply(mgr, spec, why); }
            catch (Exception e) { Once("fail:" + spec.Name, $"{spec.Mod}: {spec.Name} could not be drawn: {e}"); }
        }
    }

    static void Apply(MapLayerManager mgr, MapPaintSpec spec, string why)
    {
        MapLayer template = null;
        foreach (var l in mgr.mapLayers) if (l != null && l.GetMapLayerNameInDatabase() == spec.Layer) { template = l; break; }
        _drawn.TryGetValue(spec.Name, out var d);
        if (d != null && d.Clone == null) { d = null; _drawn.Remove(spec.Name); }   // the map scene was loaded again
        if (template == null) { Once("layer:" + spec.Name, $"{spec.Mod}: {spec.Name}: the map has no layer {spec.Layer}; not drawn."); return; }

        var held = new HashSet<string>(StringComparer.Ordinal);
        if (spec.HeldTiles != null)
            try { foreach (var t in (VeinsLuaHelper.GetVariable(spec.HeldTiles).AsString ?? "").Split(',', StringSplitOptions.RemoveEmptyEntries)) held.Add(t.Trim()); } catch { }
        var painted = Holds(spec.When) ? MapPaintKit.Painted(spec, Holds, held) : new HashSet<int>();
        bool band = spec.Band != null && Holds(spec.Band.When);
        if (painted.Count == 0)
        {
            if (d != null) SetShown(d, false);
            Shown[spec.Name] = "not shown";
            return;
        }
        var key = string.Join(",", painted.OrderBy(i => i)) + (band ? "|band" : "");
        if (d == null)
        {
            var go = UnityEngine.Object.Instantiate(template.gameObject, template.transform.parent);
            go.name = "ModKit paint " + spec.Name;
            // Not one of the game's layers: the copy answers to its own name, so nothing that looks layers up by name
            // (the template search above included) takes it for the layer it was copied from.
            var cml = go.GetComponent<MapLayer>();
            if (cml != null) cml.mapLayerNameInDatabase = "ModKitPaint_" + spec.Name;
            var tc = template.modelContainer;
            Log($"{spec.Name}: the layer's model {(tc == null ? "is missing" : tc.name + (tc.IsChildOf(template.transform) ? " (inside the layer)" : " (outside the layer, under " + tc.parent?.name + ")"))}; "
                + $"the copy's model {(cml?.modelContainer == null ? "is missing" : cml.modelContainer.IsChildOf(go.transform) ? "is its own" : "is the layer's")}; "
                + $"{go.GetComponentsInChildren<Renderer>(true).Length} renderer(s) in the copy.");
            // Drawn a hair above the game's layers, later paints above earlier ones.
            go.transform.localPosition += new Vector3(0, 0, -0.00002f * (1 + _drawn.Count));
            d = new Drawn { Clone = go };
            _drawn[spec.Name] = d;
        }
        if (d.Key != key || d.Tex == null)
        {
            var tex = Compose(template, spec, painted, band);
            if (tex == null) return;
            if (d.Mats == null)
            {
                var rs = d.Clone.GetComponentsInChildren<Renderer>(true);
                d.Mats = new Material[rs.Length];
                for (int i = 0; i < rs.Length; i++)
                    if (rs[i].sharedMaterial != null) d.Mats[i] = new Material(rs[i].sharedMaterial) { name = "ModKit paint " + spec.Name };
            }
            foreach (var mat in d.Mats)
                if (mat != null) foreach (var prop in TextureProps) if (mat.HasProperty(prop)) mat.SetTexture(prop, tex);
            if (d.Tex != null) UnityEngine.Object.Destroy(d.Tex);
            d.Tex = tex;
            d.Key = key;
            var names = spec.Parts.Where(p => painted.Contains(p.Index)).Select(p => p.Name.Length > 0 ? p.Name : p.Index.ToString());
            Log($"{spec.Mod}: {spec.Name} drawn on {spec.Layer} ({why}): {painted.Count} of {spec.Parts.Count} part(s) painted ({string.Join(", ", names)}){(band ? ", with the band" : "")}; {LastStats}.");
        }
        SetShown(d, true);
        Ensure(d, spec.Name);
        _verify = 30;
        Shown[spec.Name] = $"parts {key}";
        var tm = template.modelContainer; var cm = d.Clone.GetComponent<MapLayer>()?.modelContainer;
        var state = $"layer {(tm != null && tm.gameObject.activeInHierarchy ? "on" : "off")}, paint {(cm != null && cm.gameObject.activeInHierarchy ? "on" : "off")}";
        if (d.State != state) { d.State = state; Log($"{spec.Name} ({why}): {state}."); }
    }

    static readonly string[] TextureProps = { "_Diffuse", "_MainTex", "_BaseMap" };

    static int _verify;

    /// <summary>The paint's materials go on the copy once it is shown, and are checked for a few frames after: a copy
    /// given its material before it was first switched on showed the layer's own picture.</summary>
    static void Ensure(Drawn d, string name)
    {
        if (d.Clone == null || d.Mats == null) return;
        var rs = d.Clone.GetComponentsInChildren<Renderer>(true);
        for (int i = 0; i < rs.Length && i < d.Mats.Length; i++)
        {
            if (d.Mats[i] == null || rs[i].sharedMaterial == d.Mats[i]) continue;
            rs[i].sharedMaterial = d.Mats[i];
            if (d.Assigned && _told.Add("reset:" + name)) Log($"{name}: the copy's model had put the layer's own material back; the paint's is set again.");
        }
        d.Assigned = true;
    }

    /// <summary>Called every frame: for a few frames after a paint is shown, its materials are checked.</summary>
    public static void Update()
    {
        if (_verify <= 0) return;
        _verify--;
        foreach (var kv in _drawn) if (kv.Value.Key != null && Shown.TryGetValue(kv.Key, out var s) && s.StartsWith("parts", StringComparison.Ordinal)) Ensure(kv.Value, kv.Key);
    }

    static void SetShown(Drawn d, bool on)
    {
        var ml = d.Clone.GetComponent<MapLayer>();
        if (ml != null) ml.SetMapLayerState(on); else d.Clone.SetActive(on);
    }

    static Texture2D Compose(MapLayer template, MapPaintSpec spec, HashSet<int> painted, bool band)
    {
        var layer = LayerPixels(template, spec);
        int w = layer.w, h = layer.h;
        if (w <= 0) return null;
        var regions = RegionPixels(spec, w, h);
        if (regions == null) return null;
        var px = MapPaintKit.Compose(w, h, layer.px, regions, painted, spec.Fill, spec.Outside, band ? spec.Band : null);
        // What the picture holds, for the log: drawn pixels, of which in a painted part, and the layer's own drawn pixels.
        int drawn = 0, inParts = 0, layerDrawn = 0;
        for (int i = 0; i < w * h; i++)
        {
            if (px[i * 4 + 3] > 0) { drawn++; if (regions[i] != 0 && painted.Contains(regions[i])) inParts++; }
            if (layer.px != null && layer.px[i * 4 + 3] > 0) layerDrawn++;
        }
        LastStats = $"{drawn} px drawn ({inParts} in painted parts), the layer draws {layerDrawn}";
        var tex = new Texture2D(w, h, TextureFormat.RGBA32, false) { name = "ModKit paint " + spec.Name, wrapMode = TextureWrapMode.Clamp };
        tex.LoadRawTextureData(new Il2CppStructArray<byte>(px));
        tex.Apply(false, false);
        return tex;
    }

    /// <summary>The layer's own texture, read back through the GPU once per layer.</summary>
    static (byte[] px, int w, int h) LayerPixels(MapLayer template, MapPaintSpec spec)
    {
        if (_layers.TryGetValue(spec.Layer, out var have)) return have;
        Texture src = null;
        foreach (var r in template.GetComponentsInChildren<Renderer>(true))
        {
            var m = r.sharedMaterial;
            if (m == null) continue;
            foreach (var prop in TextureProps) if (m.HasProperty(prop) && m.GetTexture(prop) != null) { src = m.GetTexture(prop); break; }
            if (src != null) break;
        }
        if (src == null) { Once("tex:" + spec.Layer, $"the layer {spec.Layer} has no texture to read; a paint on it uses a plain grey."); return _layers[spec.Layer] = (null, 1024, 1024); }
        int w = src.width, h = src.height;
        var rt = RenderTexture.GetTemporary(w, h, 0, RenderTextureFormat.ARGB32, RenderTextureReadWrite.Default);
        var prev = RenderTexture.active;
        try
        {
            Graphics.Blit(src, rt);
            RenderTexture.active = rt;
            var read = new Texture2D(w, h, TextureFormat.RGBA32, false);
            read.ReadPixels(new Rect(0, 0, w, h), 0, 0);
            read.Apply(false);
            byte[] px = read.GetRawTextureData();
            UnityEngine.Object.Destroy(read);
            Log($"the layer {spec.Layer} read: {w}x{h}.");
            return _layers[spec.Layer] = (px, w, h);
        }
        finally { RenderTexture.active = prev; RenderTexture.ReleaseTemporary(rt); }
    }

    /// <summary>The region picture's part numbers at the layer's size.</summary>
    static byte[] RegionPixels(MapPaintSpec spec, int w, int h)
    {
        var k = spec.Regions + "@" + w + "x" + h;
        if (_regions.TryGetValue(k, out var have)) return have.px;
        if (!Kit.Images.TryGetValue(spec.Regions, out var path)) { Once("img:" + spec.Name, $"{spec.Mod}: {spec.Name}: no loaded mod has the region picture {spec.Regions}; not drawn."); return null; }
        var t = new Texture2D(2, 2, TextureFormat.RGBA32, false);
        try
        {
            if (!ImageConversion.LoadImage(t, new Il2CppStructArray<byte>(File.ReadAllBytes(path)), false)) { Once("img:" + spec.Name, $"{spec.Mod}: {spec.Name}: the region picture can't be read."); return null; }
            var c = t.GetPixels32();
            int sw = t.width, sh = t.height;
            var rgba = new byte[sw * sh * 4];
            for (int i = 0; i < c.Length; i++) { var p = c[i]; rgba[i * 4] = p.r; rgba[i * 4 + 1] = p.g; rgba[i * 4 + 2] = p.b; rgba[i * 4 + 3] = p.a; }
            var px = MapPaintKit.Resample(rgba, sw, sh, w, h);
            _regions[k] = (px, w, h);
            if (sw != w || sh != h) Log($"{spec.Mod}: {spec.Name}: the region picture ({sw}x{sh}) is stretched to the layer's {w}x{h}.");
            return px;
        }
        finally { UnityEngine.Object.Destroy(t); }
    }
}

/// <summary>The map's layers are set up when the national map loads: the paints are drawn alongside.</summary>
[HarmonyPatch(typeof(MapLayerManager), nameof(MapLayerManager.Setup))]
static class MapPaintOnLayers
{
    static void Postfix() { try { MapPaintBridge.Refresh("the map's layers set up"); } catch (Exception e) { Plugin.Log.Error("Map paint: " + e.Message); } }
}

/// <summary>After every story fragment the paints follow the story (a phase settled, a treaty signed).</summary>
[HarmonyPatch(typeof(GameFlowManager), nameof(GameFlowManager.FinishStoryFragment))]
static class MapPaintOnFragment
{
    static void Postfix() { try { MapPaintBridge.Refresh("a story fragment finished"); } catch (Exception e) { Plugin.Log.Error("Map paint: " + e.Message); } }
}
