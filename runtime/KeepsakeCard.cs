using HarmonyLib;
using Il2Cpp;
using UnityEngine;

namespace ModKit.Runtime;

/// <summary>
/// A mod's keepsake in the Collections page's 3D view. The game shows each keepsake there as a model: the inspect room
/// (<c>InspectRoom.Setup(name, unlocked)</c>) loads the asset "Scene Collection Items/&lt;name&gt;" (a
/// SceneCollectionItemData: mesh, material, position, rotation, scale) and puts it on its inspected item. A mod's
/// keepsake has no such asset, so the game logs that it can't find one and the view keeps a blank stand-in shape.
/// Here, when the room has loaded nothing for a keepsake of the database, the inspected item is given a card instead:
/// a thin double-sided plane with the keepsake's picture (its ImagePath: a mod image or one of the game's), cut to the
/// picture's shape when it has a clear background (<see cref="KeepsakeShape"/>), or a plain paper card when it has
/// none. It is drawn in the room's own material, turned to face the room's camera, and sized to the camera's view as
/// the game's own models are. A keepsake not yet given shows in the game's plain locked material, as its own locked
/// ones do (a cut card as its silhouette).
/// </summary>
static class KeepsakeCard
{
    static Mesh _mesh;
    static readonly Dictionary<string, Mesh> _shapes = new(StringComparer.Ordinal);
    /// <summary>By mesh name: the part of the picture its shape spans, across and up.</summary>
    static readonly Dictionary<string, Vector2> _extents = new(StringComparer.Ordinal);
    static Texture2D _plain;
    static readonly Dictionary<string, (Material mat, float aspect, Mesh mesh, Vector2 extent)> _cards = new(StringComparer.Ordinal);
    static readonly Dictionary<string, SceneCollectionItemData> _data = new(StringComparer.Ordinal);
    /// <summary>The room's stand-in as the scene has it, before the first keepsake is shown: where the card goes and
    /// how big it is.</summary>
    static bool _haveRest, _sized;
    static Vector3 _restPosition;
    static float _restHeight;
    static Material _restMaterial;

    /// <summary>Before the game sets the room up: the first time, the stand-in's place, size and material.</summary>
    public static void Before(InspectRoom room)
    {
        if (_haveRest) return;
        var it = room?.inspectedCollectionItem;
        if (it?.modelTransform == null || it.meshRenderer == null) return;
        _haveRest = true;
        _restPosition = it.modelTransform.localPosition;
        var b = it.meshRenderer.bounds.size;
        _restHeight = Math.Max(b.x, b.y);
        _restMaterial = it.meshRenderer.sharedMaterial;
    }

    public static void After(InspectRoom room, string name, bool unlocked)
    {
        if (room == null || string.IsNullOrEmpty(name) || room.loadedCollectionItemData != null) return;
        CollectionItemData item = null;
        foreach (var c in EntityDataManager.CollectionItemData) if (c?.NameInDatabase == name) { item = c; break; }
        if (item == null) return;
        var it = room.inspectedCollectionItem;
        if (it?.modelTransform == null || it.meshRenderer == null) return;

        var (mat, aspect, mesh, extent) = Card(item, _restMaterial != null ? _restMaterial : it.meshRenderer.sharedMaterial);   // (not ??: Unity's own null check, as a material goes with its scene)
        if (!_data.TryGetValue(name, out var data) || data == null)
        {
            data = ScriptableObject.CreateInstance<SceneCollectionItemData>();
            data.hideFlags = HideFlags.DontUnloadUnusedAsset;
            data.collectionItemNameInDatabase = name;
            _data[name] = data;
        }
        data.mesh = mesh;
        data.material = mat;
        data.position = _haveRest ? _restPosition : it.modelTransform.localPosition;
        data.rotation = Vector3.zero;
        data.scale = Vector3.one;
        it.Setup(data);
        it.SetUnlitState(!unlocked);
        Face(room, it.modelTransform);
        Size(room, it.modelTransform, aspect, extent);
        Plugin.Log.Msg($"Keepsakes: {name} shown in the Collections view as a card ({(HasPicture(item) ? item.CollectionItemProperties.ImagePath : "no picture: a plain card")}{(unlocked ? "" : ", not given yet: locked")}).");
    }

    /// <summary>The share of the view's height the card's longer side takes (the game's whiskey bottle takes about
    /// seven tenths).</summary>
    const float Fill = 0.62f;

    /// <summary>Sizes the card to the room's camera: its longer side <see cref="Fill"/> of what the camera sees at
    /// the card's distance.</summary>
    static void Size(InspectRoom room, Transform model, float aspect, Vector2 extent)
    {
        var cam = room.inspectCamera;
        float span;
        if (cam == null) span = _restHeight > 0 ? _restHeight : 1f;
        else if (cam.orthographic) span = 2f * cam.orthographicSize;
        else
        {
            float d = Vector3.Dot(model.position - cam.transform.position, cam.transform.forward);
            span = 2f * Math.Max(d, 0.01f) * (float)Math.Tan(cam.fieldOfView * Math.PI / 360.0);
        }
        float longest = span * Fill;
        float w = aspect >= 1 ? longest : longest * aspect, h = aspect >= 1 ? longest / aspect : longest;
        // A cut card: its shape's longer side, not the picture's, is the one that fills the view.
        float sw = w * Math.Max(1e-3f, extent.x), sh = h * Math.Max(1e-3f, extent.y), k = longest / Math.Max(sw, sh);
        w *= k; h *= k;
        var parent = model.parent;
        float ps = parent != null ? Math.Max(1e-5f, Math.Abs(parent.lossyScale.x)) : 1f;
        model.localScale = new Vector3(w / ps, h / ps, Math.Min(w, h) / ps);
        if (!_sized) { _sized = true; Plugin.Log.Msg($"Keepsakes: the view sees {span:0.###} units at the card ({(cam == null ? "no camera" : cam.orthographic ? "orthographic" : $"field of view {cam.fieldOfView:0.#}")}); a card is {w:0.###} x {h:0.###}."); }
    }

    /// <summary>Turns the card to the room's camera, as it will be once the room has turned its items back to rest
    /// (the container the player turns goes back to no rotation when an item is set up).</summary>
    static void Face(InspectRoom room, Transform model)
    {
        var cam = room.inspectCamera;
        if (cam == null) return;
        var toCard = model.position - cam.transform.position;
        if (toCard.sqrMagnitude < 1e-8f) return;
        var want = Quaternion.LookRotation(toCard, cam.transform.up);
        var parent = model.parent;
        if (parent == null) { model.rotation = want; return; }
        // The parent's rotation at rest: the turning container back at no rotation.
        var turner = room.itemContainer;
        var parentAtRest = turner != null && model.IsChildOf(turner) ? Quaternion.Inverse(turner.rotation) * parent.rotation : parent.rotation;
        model.localRotation = Quaternion.Inverse(parentAtRest) * want;
    }

    static bool HasPicture(CollectionItemData item) => !string.IsNullOrWhiteSpace(item.CollectionItemProperties?.ImagePath);

    /// <summary>The keepsake's card material (a copy of the room's, with the picture) and its picture's width over
    /// height.</summary>
    static (Material, float, Mesh, Vector2) Card(CollectionItemData item, Material from)
    {
        var name = item.NameInDatabase;
        if (_cards.TryGetValue(name, out var have) && have.mat != null) return have;
        Texture tex = null;
        Rect uv = new(0, 0, 1, 1);
        float aspect = 0.75f;
        var path = item.CollectionItemProperties?.ImagePath;
        if (!string.IsNullOrWhiteSpace(path))
        {
            Sprite sprite = null;
            try { sprite = path.StartsWith(ImageKit.Prefix, StringComparison.Ordinal) ? ImageBridge.Sprite(path) : AssetLoader.LoadAsset<Sprite>(path, FileExtension.PNG); }
            catch (Exception e) { Plugin.Log.Warning($"Keepsakes: {name}: its picture {path} did not load ({e.Message}); a plain card instead."); }
            if (sprite?.texture != null)
            {
                tex = sprite.texture;
                // The sprite's whole rect: its textureRect leaves out a clear border (Unity trims tight sprites), which
                // would stretch the picture over the card and off the cut shape.
                var r = sprite.rect;
                uv = new Rect(r.x / tex.width, r.y / tex.height, r.width / tex.width, r.height / tex.height);
                if (r.height > 0) aspect = r.width / r.height;
            }
        }
        tex ??= Plain();
        var mat = from != null ? new Material(from) : new Material(Shader.Find("Universal Render Pipeline/Lit"));
        mat.name = "ModKit keepsake " + name;
        mat.hideFlags = HideFlags.DontUnloadUnusedAsset;
        // Only the picture: the stand-in material's other maps would show through it.
        foreach (var p in new[] { "_BumpMap", "_NormalMap", "_MetallicGlossMap", "_SpecGlossMap", "_OcclusionMap", "_EmissionMap", "_ParallaxMap", "_DetailAlbedoMap", "_DetailNormalMap", "_DetailMask" })
            if (mat.HasProperty(p)) mat.SetTexture(p, null);
        foreach (var p in new[] { "_BaseColor", "_Color" }) if (mat.HasProperty(p)) mat.SetColor(p, Color.white);
        foreach (var p in new[] { "_BaseMap", "_MainTex" })
            if (mat.HasProperty(p)) { mat.SetTexture(p, tex); mat.SetTextureOffset(p, uv.position); mat.SetTextureScale(p, uv.size); }
        mat.mainTexture = tex;
        if (mat.HasProperty("_Smoothness")) mat.SetFloat("_Smoothness", 0.2f);
        if (mat.HasProperty("_Metallic")) mat.SetFloat("_Metallic", 0f);
        Plugin.Log.Msg($"Keepsakes: {name}: a card in {(from != null ? $"the room's material ({from.shader?.name})" : "a lit material")}, picture {tex.width}x{tex.height}.");
        // A mod picture on a clear background: the card is cut to its shape (KeepsakeShape).
        Mesh mesh = null;
        if (!string.IsNullOrWhiteSpace(path) && path.StartsWith(ImageKit.Prefix, StringComparison.Ordinal) && Kit.Images.TryGetValue(path, out var file))
        {
            try
            {
                var px = Png.Decode(File.ReadAllBytes(file));
                var parts = px == null ? null : KeepsakeShape.Parts(px.W, px.H, px.Channels, px.Data);
                if (parts != null) { mesh = Shape(name, parts); Plugin.Log.Msg($"Keepsakes: {name}: its picture has a clear background; the card is cut to its shape ({parts.Count} part(s))."); }
            }
            catch (Exception e) { Plugin.Log.Warning($"Keepsakes: {name}: its picture's shape could not be read ({e.Message}); a whole card instead."); }
        }
        mesh ??= Mesh();
        var extent = _extents.TryGetValue(mesh.name, out var ext) ? ext : Vector2.one;
        _cards[name] = (mat, aspect, mesh, extent);
        return (mat, aspect, mesh, extent);
    }

    /// <summary>A plain card: paper with a darker edge.</summary>
    static Texture2D Plain()
    {
        if (_plain != null) return _plain;
        const int w = 96, h = 128, edge = 4;
        var t = new Texture2D(w, h, TextureFormat.RGBA32, false) { name = "ModKit plain keepsake", hideFlags = HideFlags.DontUnloadUnusedAsset, wrapMode = TextureWrapMode.Clamp };
        Color paper = new(0.85f, 0.80f, 0.69f), ink = new(0.42f, 0.34f, 0.24f);
        for (int y = 0; y < h; y++)
            for (int x = 0; x < w; x++)
            {
                bool rim = x < edge || y < edge || x >= w - edge || y >= h - edge;
                bool inner = !rim && (x == edge * 3 || y == edge * 3 || x == w - 1 - edge * 3 || y == h - 1 - edge * 3);
                t.SetPixel(x, y, rim || inner ? ink : paper);
            }
        t.Apply();
        return _plain = t;
    }

    /// <summary>A whole unit card facing -Z, the picture on both faces.</summary>
    static Mesh Mesh() => _mesh ??= Shape("\0whole card", new List<KeepsakeShape.Part> { new(0, 0, 1, 1) });

    /// <summary>A card cut to these parts of the picture (each a rectangle, both faces), in a unit square around 0.</summary>
    static Mesh Shape(string name, List<KeepsakeShape.Part> parts)
    {
        if (_shapes.TryGetValue(name, out var have) && have != null) return have;
        var m = new Mesh { name = "ModKit keepsake " + name, hideFlags = HideFlags.DontUnloadUnusedAsset };
        int count = parts.Count * 8;
        // Centred on the shape, not on the picture: a cut object sits in the middle of the view.
        float u0 = parts.Min(q => q.U0), u1 = parts.Max(q => q.U1), v0 = parts.Min(q => q.V0), v1 = parts.Max(q => q.V1);
        float cu = (u0 + u1) / 2, cv = (v0 + v1) / 2;
        _extents[m.name] = new Vector2(u1 - u0, v1 - v0);
        var v = new Il2CppInterop.Runtime.InteropTypes.Arrays.Il2CppStructArray<Vector3>(count);
        var nm = new Il2CppInterop.Runtime.InteropTypes.Arrays.Il2CppStructArray<Vector3>(count);
        var uv = new Il2CppInterop.Runtime.InteropTypes.Arrays.Il2CppStructArray<Vector2>(count);
        var tri = new int[parts.Count * 12];
        for (int p = 0; p < parts.Count; p++)
        {
            var q = parts[p];
            Vector2[] at = { new(q.U0, q.V0), new(q.U0, q.V1), new(q.U1, q.V1), new(q.U1, q.V0) };
            int o = p * 8;
            for (int i = 0; i < 4; i++)
            {
                var pos = new Vector3(at[i].x - cu, at[i].y - cv, 0);
                // The front faces -Z (the camera); the back is the same picture seen from behind.
                v[o + i] = pos; nm[o + i] = new Vector3(0, 0, -1); uv[o + i] = at[i];
                v[o + 4 + i] = pos; nm[o + 4 + i] = new Vector3(0, 0, 1); uv[o + 4 + i] = at[i];
            }
            int[] t = { 0, 1, 2, 0, 2, 3, 4, 6, 5, 4, 7, 6 };
            for (int i = 0; i < 12; i++) tri[p * 12 + i] = o + t[i];
        }
        if (count > 65000) m.indexFormat = UnityEngine.Rendering.IndexFormat.UInt32;
        m.vertices = v; m.normals = nm; m.uv = uv; m.triangles = new Il2CppInterop.Runtime.InteropTypes.Arrays.Il2CppStructArray<int>(tri);
        m.RecalculateBounds();
        _shapes[name] = m;
        return m;
    }
}

[HarmonyPatch(typeof(InspectRoom), nameof(InspectRoom.Setup))]
static class KeepsakeCardOnInspect
{
    static void Prefix(InspectRoom __instance)
    {
        try { KeepsakeCard.Before(__instance); } catch (Exception e) { Plugin.Log.Warning("Keepsakes: " + e.Message); }
    }

    static void Postfix(InspectRoom __instance, string __0, bool __1)
    {
        try { KeepsakeCard.After(__instance, __0, __1); } catch (Exception e) { Plugin.Log.Warning("Keepsakes: " + e); }
    }
}
