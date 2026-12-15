using HarmonyLib;
using Il2Cpp;
using UnityEngine;
using IlList = Il2CppSystem.Collections.Generic;

namespace ModKit.Runtime;

/// <summary>
/// Mod war maps (kit/WarMap.json) on the game's war table. The game has one war map, the Pales prefab: six picture
/// panels, a reference picture and a "Tile Map" of tile objects, which the tile manager collects when a phase is set
/// up (inactive ones too), switching on each tile whose name ("Tile_" and the tile's name) the operation includes.
/// Just before it does, for an operation on a mod map this hides the panels and the Pales tiles (and renames them, so
/// a Pales tile that shares a name with a mod tile isn't switched back on and counted twice), lays the mod's picture over the same table, makes a tile object for each mod tile from one of the game's
/// (shader, collider, token anchor) with a mask drawn from its outline, links neighbours, widens the camera bounds to
/// the picture and moves the operation's object (where the camera opens) over the tiles. A Pales war on the same
/// loaded table puts everything back.
/// </summary>
static class WarMapBridge
{
    /// <summary>The mod map of the phase being set up, or null.</summary>
    public static WarMapSpec Active { get; private set; }
    /// <summary>The mod operation object of that phase (the camera opens over it).</summary>
    public static WarOperation Operation;

    const string Mark = " [ModKit map]";
    static GameObject _root, _panel, _tiles, _tileMap;
    static readonly List<GameObject> _hidden = new();
    /// <summary>The Pales tiles renamed while a mod map is on the table, with their names.</summary>
    static readonly List<(GameObject go, string name)> _renamed = new();
    static MapConfiguration _config;
    static Bounds? _bounds;
    static readonly Dictionary<string, Texture2D> _masks = new(StringComparer.Ordinal);

    static void Log(string s) => Plugin.Log.Msg("War map: " + s);

    /// <summary>Each war phase's setup (its first step): the mod map of the phase, or null. The camera's opening
    /// centre is due again.</summary>
    public static void Prepare(WarMapSpec map) { Active = map; if (map == null) Operation = null; WarMapCamera.NewPhase(); }

    /// <summary>Called on each step of the tile manager's setup and of the phase setup, before tiles are collected.</summary>
    public static void BeforeTiles()
    {
        var root = Managers.Instance?.mapManager?.CurrentlyLoadedMap?.mapGameObject;
        if (root == null) return;
        // Built once per phase: the root's name carries " [ModKit map] <map>" while the mod map is on the table.
        var built = _root != null && _root == root && root.name.Contains(Mark, StringComparison.Ordinal);
        if (built && Active != null && root.name.EndsWith(Mark + " " + Active.Name, StringComparison.Ordinal)) { Aim(); return; }
        if (built) Restore();
        if (Active == null) return;
        if (!root.name.StartsWith("Map_", StringComparison.Ordinal) || root.transform.Find("Tile Map") == null) return;   // not the war table yet
        Build(root);
    }

    /// <summary>A mesh's extent in the root's space (x, y: the table's plane), from the corners of its own bounds
    /// (a world box would grow with the table's turn: the root is turned about 9 degrees).</summary>
    static (float x0, float y0, float x1, float y1) RootRect(Transform root, Renderer r)
    {
        var mf = r.GetComponent<MeshFilter>();
        var b = mf != null && mf.sharedMesh != null ? mf.sharedMesh.bounds : new Bounds(Vector3.zero, Vector3.one);
        float x0 = float.MaxValue, y0 = float.MaxValue, x1 = float.MinValue, y1 = float.MinValue;
        for (int k = 0; k < 8; k++)
        {
            var c = new Vector3((k & 1) == 0 ? b.min.x : b.max.x, (k & 2) == 0 ? b.min.y : b.max.y, (k & 4) == 0 ? b.min.z : b.max.z);
            var l = root.InverseTransformPoint(r.transform.TransformPoint(c));
            x0 = Math.Min(x0, l.x); x1 = Math.Max(x1, l.x); y0 = Math.Min(y0, l.y); y1 = Math.Max(y1, l.y);
        }
        return (x0, y0, x1, y1);
    }
    static string V(Vector3 v) => $"({v.x:0.###}, {v.y:0.###}, {v.z:0.###})";
    static string R((float x0, float y0, float x1, float y1) r) => $"[{r.x0:0.###}, {r.y0:0.###} .. {r.x1:0.###}, {r.y1:0.###}]";

    static void Build(GameObject root)
    {
        var map = Active;
        var t = root.transform;
        _root = root; _hidden.Clear();
        Transform panel1 = null;
        float x0 = float.MaxValue, x1 = float.MinValue, y0 = float.MaxValue, y1 = float.MinValue;
        var panels = new List<Transform>();
        for (int i = 0; i < t.childCount; i++)
        {
            var c = t.GetChild(i);
            var n = c.name.Trim();
            if (n == "PalesReferenceMap") { if (c.gameObject.activeSelf) { _hidden.Add(c.gameObject); c.gameObject.SetActive(false); } continue; }
            if (!n.StartsWith("Pales Map_", StringComparison.Ordinal)) continue;
            var pr = c.GetComponent<Renderer>();
            if (pr == null) continue;
            var rr = RootRect(t, pr);
            x0 = Math.Min(x0, rr.x0); x1 = Math.Max(x1, rr.x1); y0 = Math.Min(y0, rr.y0); y1 = Math.Max(y1, rr.y1);
            panels.Add(c);
            if (n == "Pales Map_1" || panel1 == null) panel1 = c;
        }
        if (panel1 == null) { Plugin.Log.Warning($"War map: {map.Name}: the war table has no Pales picture panels; the Pales map stays."); return; }

        // The picture: as tall as the Pales sheet, as wide as its own shape asks, over the same centre (in the root's
        // space, measured from the panels' renderers, so the panels' mesh size and rotation don't matter).
        Sprite sprite;
        using (Perf.Time("WarMap/image")) sprite = map.Image.StartsWith(ImageKit.Prefix, StringComparison.Ordinal) ? ImageBridge.Sprite(map.Image) : null;
        var tex = sprite?.texture;
        double aspect = tex != null ? (double)tex.width / tex.height : (x1 - x0) / (y1 - y0);
        // As tall as makes its tiles about the size of the game's (the units, labels and zoom are made for those).
        float h = (float)WarMapKit.TableHeight(map, aspect, y1 - y0, x1 - x0), w = (float)(h * aspect), cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
        float left = cx - w / 2, top = cy + h / 2;
        var p1 = RootRect(t, panel1.GetComponent<Renderer>());
        Log($"{map.Name}: table root {root.name} at {V(t.position)} rotation {V(t.eulerAngles)} scale {V(t.lossyScale)}; Pales sheet {R((x0, y0, x1, y1))} " +
            $"from {panels.Count} panels; panel 1 {R(p1)} local {V(panel1.localPosition)} rotation {V(panel1.localEulerAngles)} scale {V(panel1.localScale)}.");
        var panelScope = Perf.Time("WarMap/panel");
        _panel = UnityEngine.Object.Instantiate(panel1.gameObject, t);
        _panel.name = "ModKit Map " + map.Name;
        var pc = panel1.localPosition;
        // The panel's own centre in the root's space may sit off its pivot: move by the difference.
        float p1cx = (p1.x0 + p1.x1) / 2, p1cy = (p1.y0 + p1.y1) / 2, fx = w / Math.Max(1e-6f, p1.x1 - p1.x0), fy = h / Math.Max(1e-6f, p1.y1 - p1.y0);
        var ls = panel1.localScale;
        // Which local axis of the panel runs along the root's x: compare the measured extent with the scale.
        bool swap = Math.Abs(panel1.localEulerAngles.z % 180 - 90) < 1;
        _panel.transform.localScale = swap ? new Vector3(ls.x * fy, ls.y * fx, ls.z) : new Vector3(ls.x * fx, ls.y * fy, ls.z);
        _panel.transform.localPosition = new Vector3(cx + (pc.x - p1cx) * fx, cy + (pc.y - p1cy) * fy, pc.z);
        var mr = _panel.GetComponent<MeshRenderer>();
        int swapped = 0;
        if (mr != null && tex != null)
        {
            var mat = mr.material;
            foreach (var prop in mat.GetTexturePropertyNames())
            {
                var old = mat.GetTexture(prop);
                if (old != null && (old.width >= 1024 || prop == "_MainTex" || prop == "_BaseMap")) { mat.SetTexture(prop, tex); mat.SetTextureScale(prop, Vector2.one); mat.SetTextureOffset(prop, Vector2.zero); swapped++; }
            }
        }
        foreach (var c in panels) if (c.gameObject.activeSelf) { _hidden.Add(c.gameObject); c.gameObject.SetActive(false); }
        panelScope.Dispose();

        // The tiles: copies of one of the game's, in a holder at the root's origin; the Pales "Tile Map" is switched off.
        var tileMap = t.Find("Tile Map");
        _tileMap = tileMap.gameObject;
        WarTile template = null;
        for (int i = 0; i < tileMap.childCount && template == null; i++) template = tileMap.GetChild(i).GetComponent<WarTile>();
        if (template == null) { Plugin.Log.Warning($"War map: {map.Name}: the war table has no tile to copy; the Pales map stays."); Restore(); return; }
        var tpl = template.transform;
        var tr = RootRect(t, template.GetComponent<Renderer>());
        float tplSide = Math.Max(tr.x1 - tr.x0, tr.y1 - tr.y0);
        var tplAt = t.InverseTransformPoint(tpl.position);
        // Where the quad's middle is from its pivot, in tile sizes (zero for a centred mesh).
        float offX = ((tr.x0 + tr.x1) / 2 - tplAt.x) / tplSide, offY = ((tr.y0 + tr.y1) / 2 - tplAt.y) / tplSide;
        float rel = tileMap.lossyScale.x / Math.Max(1e-6f, t.lossyScale.x);
        Log($"{map.Name}: Tile Map local {V(tileMap.localPosition)} rotation {V(tileMap.localEulerAngles)} scale {V(tileMap.localScale)}; tile {tpl.name} " +
            $"{R(tr)} (side {tplSide:0.####}) local scale {V(tpl.localScale)} rotation {V(tpl.localEulerAngles)}, centre offset ({offX:0.###}, {offY:0.###}).");
        _tiles = new GameObject("ModKit Tile Map " + map.Name);
        _tiles.transform.SetParent(t, false);
        _tiles.transform.localPosition = Vector3.zero; _tiles.transform.localRotation = Quaternion.identity; _tiles.transform.localScale = Vector3.one;
        var made = new Dictionary<string, WarTile>(StringComparer.Ordinal);
        var tilesScope = Perf.Time("WarMap/tiles");
        foreach (var spec in map.Tiles)
        {
            var q = WarMapPrep.Quad(map, spec, aspect);
            float side = (float)(q.side * h), f = side / Math.Max(1e-6f, tplSide);
            var go = UnityEngine.Object.Instantiate(template.gameObject, _tiles.transform);
            go.name = "Tile_" + spec.Name;
            go.SetActive(true);
            go.transform.localRotation = tileMap.localRotation * tpl.localRotation;
            go.transform.localScale = tpl.localScale * (rel * f);
            go.transform.localPosition = new Vector3((float)(left + q.cx * h) - offX * side, (float)(top - q.cy * h) - offY * side, tplAt.z);
            var wt = go.GetComponent<WarTile>();
            wt.adjacentWarTiles = new IlList.List<WarTile>();
            wt.tokenCenterPositionOverride = null;
            Texture2D mask;
            using (Perf.Time("WarMap/masks")) mask = MaskTexture(map, spec, null, aspect, q);
            var r = go.GetComponent<MeshRenderer>();
            if (r != null) r.material.SetTexture(WarTileManager.tileTextureReference, mask);
            made[spec.Name] = wt;
        }
        tilesScope.Dispose();
        WarMapPrep.Built(map);
        foreach (var spec in map.Tiles)
            foreach (var nb in spec.Neighbours)
                if (made.TryGetValue(nb, out var other)) made[spec.Name].adjacentWarTiles.Add(other);
        var hideScope = Perf.Time("WarMap/hide");
        _tileMap.SetActive(false);
        // The tile manager collects inactive tiles too and switches on every tile the operation names, so a Pales
        // tile named like a mod tile ("Tile_12") would come back as a second, invisible tile 12: an empty front tile
        // that keeps the deployment from starting, a second tile for lookups by name. Renamed, no operation names it.
        _renamed.Clear();
        for (int i = 0; i < tileMap.childCount; i++)
        {
            var c = tileMap.GetChild(i);
            if (c.GetComponent<WarTile>() == null) continue;
            _renamed.Add((c.gameObject, c.name));
            c.name = "ModKit hidden " + c.name.Replace("Tile_", "", StringComparison.Ordinal);
        }
        hideScope.Dispose();
        var first = made.Values.FirstOrDefault();
        if (first != null) Log($"{map.Name}: tile {first.name} lies at {R(RootRect(t, first.GetComponent<Renderer>()))}; the picture at {R(RootRect(t, _panel.GetComponent<Renderer>()))}.");

        // The camera: over the picture's camera box (the four corners, in the world), at the height the game keeps.
        _config = Managers.Instance.mapManager.CurrentlyLoadedMap.GetMapConfiguration();
        if (_config != null)
        {
            _bounds ??= _config.bounds;
            var o = _bounds.Value;
            Vector3 W(double u, double v) => t.TransformPoint(new Vector3((float)(left + u * w), (float)(top - v * h), tplAt.z));
            // These are bounds of what the camera looks at (the scroller, its look-at point, is clamped to them;
            // MapScroller.SetBounds hands the camera the same box moved by its offset). The game keeps its bounds inside
            // the Pales sheet by a margin on each side, so the view stays on the map; a mod map keeps the same margins
            // inside the picture's camera box (WarMapKit.CameraBounds). The table is turned, so the boxes are the parts
            // inside the turned pictures: 2.0.0 took the outer box of the corners and let the view slide off the picture.
            var cs = new[] { W(map.Camera[0], map.Camera[1]), W(map.Camera[2], map.Camera[1]), W(map.Camera[0], map.Camera[3]), W(map.Camera[2], map.Camera[3]) };
            Vector3 S(float x, float y) => t.TransformPoint(new Vector3(x, y, tplAt.z));
            var ss = new[] { S(x0, y0), S(x1, y0), S(x0, y1), S(x1, y1) };
            var cb = WarMapKit.CameraBounds(cs.Select(c => ((double)c.x, (double)c.z)).ToList(), ss.Select(c => ((double)c.x, (double)c.z)).ToList(),
                (o.min.x, o.max.x, o.min.z, o.max.z));
            float bx0 = (float)cb.x0, bx1 = (float)cb.x1, bz0 = (float)cb.z0, bz1 = (float)cb.z1;
            var nb = new Bounds(new Vector3((bx0 + bx1) / 2, o.center.y, (bz0 + bz1) / 2), new Vector3(bx1 - bx0, o.size.y, bz1 - bz0));
            _config.bounds = nb;
            try { Managers.Instance.cameraManager.SetBounds(nb); } catch { }
            Log($"{map.Name}: camera bounds {o.center}/{o.size} → {nb.center}/{nb.size}.");
        }
        root.name = root.name + Mark + " " + map.Name;
        Aim();
        Log($"{map.Mod}: {map.Name} laid on the war table: picture {(tex != null ? $"{tex.width}x{tex.height}" : "missing")} over {w:0.##}x{h:0.##} table units ({swapped} texture slot(s)), " +
            $"{made.Count} tiles, {map.Tiles.Sum(x => x.Neighbours.Count) / 2} borders; {_hidden.Count} Pales panel(s) and the {_renamed.Count} Pales tiles hidden; " +
            $"operation at {(Operation != null ? V(Operation.transform.position) : "?")}, camera at {(Camera.main != null ? V(Camera.main.transform.position) : "?")}.");
    }

    /// <summary>A tile's mask texture, kept for the session: made from <paramref name="px"/> (rows from the bottom) or
    /// from the masks made in the background once the mods loaded (<see cref="WarMapPrep"/>), else worked out now.</summary>
    public static Texture2D MaskTexture(WarMapSpec map, WarMapTile spec, byte[] px, double aspect = 0, (double cx, double cy, double side) q = default)
    {
        var key = map.Mod + "/" + map.Name + "/" + spec.Name;
        if (_masks.TryGetValue(key, out var mask) && mask != null) return mask;
        px ??= WarMapPrep.Mask(map, spec, aspect, q);
        int n = WarMapKit.MaskSize;
        mask = new Texture2D(n, n, TextureFormat.RGBA32, false, true) { name = "ModKit tile " + key, wrapMode = TextureWrapMode.Clamp, filterMode = FilterMode.Bilinear };
        var pin = System.Runtime.InteropServices.GCHandle.Alloc(px, System.Runtime.InteropServices.GCHandleType.Pinned);
        try { mask.LoadRawTextureData(pin.AddrOfPinnedObject(), px.Length); }
        finally { pin.Free(); }
        mask.Apply(false, false);
        mask.hideFlags = HideFlags.DontUnloadUnusedAsset;
        _masks[key] = mask;
        return mask;
    }

    /// <summary>The mod map picture's four corners on the table (x, z), in order round its edge, while a mod map is
    /// on the table; null otherwise.</summary>
    public static List<(float x, float z)> PictureCorners()
    {
        var mf = _panel != null ? _panel.GetComponent<MeshFilter>() : null;
        if (mf == null || mf.sharedMesh == null) return null;
        var b = mf.sharedMesh.bounds;
        // The panel is a quad: its two widest axes span the picture.
        var e = b.extents;
        int thin = e.x <= e.y && e.x <= e.z ? 0 : e.y <= e.z ? 1 : 2;
        var pts = new List<(float x, float z)>();
        foreach (var (u, v) in new[] { (-1, -1), (1, -1), (1, 1), (-1, 1) })
        {
            var l = b.center;
            if (thin == 0) l += new Vector3(0, u * e.y, v * e.z);
            else if (thin == 1) l += new Vector3(u * e.x, 0, v * e.z);
            else l += new Vector3(u * e.x, v * e.y, 0);
            var w = _panel.transform.TransformPoint(l);
            pts.Add((w.x, w.z));
        }
        return pts;
    }

    /// <summary>The mod tile nearest the middle of the mod tiles, or null.</summary>
    public static WarTile Middle()
    {
        if (_tiles == null) return null;
        var c = Vector3.zero; int n = _tiles.transform.childCount;
        if (n == 0) return null;
        for (int i = 0; i < n; i++) c += _tiles.transform.GetChild(i).position;
        c /= n;
        WarTile best = null; float bd = float.MaxValue;
        for (int i = 0; i < n; i++)
        {
            var ch = _tiles.transform.GetChild(i);
            var d = (ch.position - c).sqrMagnitude;
            if (d < bd) { bd = d; best = ch.GetComponent<WarTile>(); }
        }
        return best;
    }

    /// <summary>Moves the operation's object (where the camera opens the phase) over the middle of the mod tiles.</summary>
    static void Aim()
    {
        if (Operation == null || _tiles == null) return;
        var c = Vector3.zero; int n = 0;
        for (int i = 0; i < _tiles.transform.childCount; i++) { c += _tiles.transform.GetChild(i).position; n++; }
        // The camera opens standing over the operation's object, so the object goes where the camera should stand.
        if (n > 0) Operation.transform.position = c / n;
    }

    static void Restore()
    {
        foreach (var g in _hidden) if (g != null) g.SetActive(true);
        _hidden.Clear();
        foreach (var (go, name) in _renamed) if (go != null) go.name = name;
        _renamed.Clear();
        if (_tileMap != null) _tileMap.SetActive(true);
        if (_panel != null) UnityEngine.Object.Destroy(_panel);
        if (_tiles != null) UnityEngine.Object.DestroyImmediate(_tiles);
        if (_config != null && _bounds != null)
        {
            _config.bounds = _bounds.Value;
            try { Managers.Instance.cameraManager.SetBounds(_bounds.Value); } catch { }
        }
        if (_root != null)
        {
            var i = _root.name.IndexOf(Mark, StringComparison.Ordinal);
            if (i >= 0) _root.name = _root.name.Substring(0, i);
            Log("the Pales map is back on the war table.");
        }
        _root = _panel = _tiles = _tileMap = null;
    }

    /// <summary>Leaving the war map: the camera bounds of the war map configuration go back to the game's.</summary>
    public static void OnMapLoad(MapConfiguration.MapType type)
    {
        if (type == MapConfiguration.MapType.War) return;
        if (_config != null && _bounds != null) _config.bounds = _bounds.Value;
        _root = _panel = _tiles = _tileMap = null;
        _hidden.Clear();
        _renamed.Clear();
    }
}

// The tile manager's setup coroutine collects the tiles on its first step; IL2CPP inlines the Setup wrapper, so the
// iterator's MoveNext is hooked.
[HarmonyPatch(typeof(WarTileManager._SetupCoroutine_d__61), nameof(WarTileManager._SetupCoroutine_d__61.MoveNext))]
static class WarMapBeforeTiles
{
    static void Prefix(WarTileManager._SetupCoroutine_d__61 __instance)
    {
        if (__instance.__1__state != 0) return;
        using var _ = Perf.Time("WarMap.beforeTiles");
        try { WarMapBridge.BeforeTiles(); }
        catch (Exception e) { Plugin.Log.Error("War map: building the map failed; the game goes on with the Pales map. " + e); }
    }
}

// The war map opens with the camera where the game puts it for the Pales sheet (the west edge, where the deployment
// is); a mod map is smaller and elsewhere on the table, so when the phase opens the camera goes to the middle tile, once
// per phase. "Opens": the game centres the camera on the war map (CameraManager.GoToWarMapCenter, called only by the
// phase setup, WarFlowManager.SetupWarFragmentCoroutine), or the deployment panel shows for the first time in the
// phase. WarDeploymentPanel.Setup ends by calling Show (a tail call in the game's code), and Setup runs again after
// every unit deployed or refunded (DeployToken, RefundToken), on a reset, and for reinforcements on a war turn
// (WarPlayerActionsPanel); a centre on every Show put the camera back on the middle tile after each deployment
// (0.1.0, modkit 3b2cd76: the player's report). The phase's setup (WarMapBridge.Prepare) makes the centre due again.
// It goes there as the game's own WarTileManager.LookAtTile does: CameraManager.GoToWarTileCentered(tile) makes the
// map scroller follow the tile (MapScroller.GoToTarget: every LateUpdate puts the scroller on its target and skips
// all movement: keys, drag, screen edge), then GoToWarTileCentered(null) lets it go at once. Without the second call
// the camera stayed fixed on the tile for the whole deployment (2.0.0: no way to reach the front tiles).
static class WarMapCamera
{
    static WarTile _said;
    /// <summary>The phase's opening centre is done.</summary>
    static bool _opened;
    /// <summary>Playtest only ("recentre": "0.1.0"): centre on every deployment panel show, as 0.1.0 did, so the
    /// camera check can show it catches that bug.</summary>
    internal static bool EveryShow;

    /// <summary>A war phase is being set up: its opening centre is due.</summary>
    public static void NewPhase() => _opened = false;

    /// <summary>The phase opens (the game centres the war map) or the deployment panel shows: the camera goes to the
    /// middle tile the first time in the phase only, so the view stays where the player leaves it afterwards.</summary>
    public static void Open(string why, bool gameCentre)
    {
        // The game's own centre (phase setup only) always moves the camera, so the mod map's centre follows it.
        if (_opened && !gameCentre && !EveryShow) return;
        if (Centre(why)) _opened = true;
    }

    /// <summary>Puts the camera on the mod map's middle tile; false when there is no mod map or tile yet.</summary>
    public static bool Centre(string why)
    {
        try
        {
            if (WarMapBridge.Active == null) return false;
            var t = WarMapBridge.Middle();
            var cam = Managers.Instance?.cameraManager;
            if (t == null || cam == null) return false;
            var tm = Managers.Instance.WarTileManager;
            if (tm != null) tm.LookAtTile(t);
            else { cam.GoToWarTileCentered(t); cam.GoToWarTileCentered(null); }
            var held = cam.mapScroller != null ? cam.mapScroller.currentTargetTransform : null;
            if (held != null) { Plugin.Log.Warning($"War map: the camera still follows {held.name} after centring; let go."); cam.mapScroller.GoToTarget(null); }
            if (_said != t) Plugin.Log.Msg($"War map: the camera opens on tile {t.name} ({why}).");
            _said = t;
            return true;
        }
        catch (Exception e) { Plugin.Log.Warning("War map: camera: " + e.Message); return false; }
    }
}
[HarmonyPatch(typeof(CameraManager), nameof(CameraManager.GoToWarMapCenter))]
static class WarMapCameraCentre { static void Postfix() { using var _ = Perf.Time("WarMap.camera"); WarMapCamera.Open("war map centre", gameCentre: true); } }
[HarmonyPatch(typeof(WarDeploymentPanel), nameof(WarDeploymentPanel.Show))]
static class WarMapCameraDeploy { static void Postfix() { Perf.Mark("deployment panel"); using var _ = Perf.Time("WarMap.camera"); WarMapCamera.Open("deployment", gameCentre: false); } }
