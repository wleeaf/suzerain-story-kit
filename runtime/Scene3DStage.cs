using System.Collections;
using System.Runtime.InteropServices;
using Il2Cpp;
using Il2CppInterop.Runtime.InteropTypes.Arrays;
using Il2CppTMPro;
using UnityEngine;
using UnityEngine.InputSystem;
using UnityEngine.Rendering;
using UnityEngine.Rendering.Universal;
using UnityEngine.UI;
using N = System.Numerics;

namespace ModKit.Runtime;

/// <summary>
/// A 3D scene over the game: a .glb file's objects, lights and camera far off the game's own, drawn into a picture that
/// covers the screen, and what clicking them does. It fades the game out, builds the scene a little each frame while the
/// screen is dark, and fades it in; <see cref="Close"/> fades back and gives the word it ended with. The game goes on
/// under it and may change its room meanwhile, so its lights are kept out for as long as the scene is open. It steps
/// aside while the escape menu shows.
/// </summary>
sealed class Scene3DStage
{
    const int Layer = 31, UiLayer = 5;   // 5: what the game asks for before its map takes a click (CameraManager.IsPointerOverUi)
    static readonly Vector3 Away = new(0, -4000, 0);

    sealed class Shown { public Glb.Part Part; public Transform At; public Renderer Draw; public Material Mat; public int Node; }
    sealed class Playing { public Glb.Clip Clip; public float Since; }

    readonly Scene3DSpec _spec;
    readonly Action<string> _ended;
    readonly GameObject _root, _screen;
    readonly Canvas _canvas;
    readonly Image _fade;
    readonly System.Threading.Tasks.Task<Glb> _reading;
    readonly List<UnityEngine.Object> _made = new();
    readonly List<Light> _dimmed = new();
    readonly HashSet<int> _mine = new();
    readonly List<Shown> _shown = new();
    readonly List<Playing> _playing = new();
    readonly Dictionary<SceneClick, int> _clicked = new();
    Glb _glb;
    GameObject[] _objects;
    Camera _cam; Glb.Camera _lens;
    RenderTexture _picture; RawImage _view;
    TextMeshProUGUI _caption, _hint; GameObject _shade;
    IEnumerator _build;
    (AmbientMode mode, Color light, bool fog, float reflections) _was; bool _set;
    float _shadowsWere = -1, _lightsAt, _fadeFrom, _fadeTo, _fadeAt, _fadeTime; Action _faded;
    SceneClick _over; string _result; bool _open, _gone;
    static EscapeMenuPanel _menu;

    public string Name => _spec.Name;
    /// <summary>Shown, and taking clicks.</summary>
    public bool Ready => _open && _result == null && !_gone;
    public string Caption => _caption?.text;

    public Scene3DStage(Scene3DSpec spec, Action<string> ended)
    {
        _spec = spec; _ended = ended;
        var path = spec.Path; _reading = System.Threading.Tasks.Task.Run(() => Glb.Read(File.ReadAllBytes(path)));
        _root = new GameObject("StoryKit 3D scene"); _root.transform.position = Away; UnityEngine.Object.DontDestroyOnLoad(_root);
        _screen = new GameObject("StoryKit 3D scene screen") { layer = UiLayer }; UnityEngine.Object.DontDestroyOnLoad(_screen);
        _canvas = _screen.AddComponent<Canvas>(); _canvas.renderMode = RenderMode.ScreenSpaceOverlay; _canvas.sortingOrder = 31000;
        var sc = _screen.AddComponent<CanvasScaler>(); sc.uiScaleMode = CanvasScaler.ScaleMode.ScaleWithScreenSize; sc.referenceResolution = new Vector2(1920, 1080); sc.matchWidthOrHeight = 1;
        _screen.AddComponent<GraphicRaycaster>();   // the game's buttons under it get no clicks
        _view = Full("picture").AddComponent<RawImage>(); _view.color = new Color(0, 0, 0, 0);
        Texts();
        _fade = Full("fade").AddComponent<Image>(); _fade.raycastTarget = false; _fade.color = new Color(0, 0, 0, 0);
        Fade(0, 1, 0.45f, () => { _view.color = Color.black; _build = Build(); });
    }

    GameObject Full(string name, float left = 0, float low = 0, float right = 1, float high = 1)
    {
        var g = new GameObject(name) { layer = UiLayer }; g.transform.SetParent(_screen.transform, false);
        var r = g.AddComponent<RectTransform>(); r.anchorMin = new Vector2(left, low); r.anchorMax = new Vector2(right, high); r.offsetMin = r.offsetMax = Vector2.zero;
        return g;
    }

    void Texts()
    {
        _shade = Full("shade", 0, 0, 1, 0.2f); var im = _shade.AddComponent<RawImage>(); im.raycastTarget = false;
        // Darker towards the bottom, so the words read over any scene.
        var t = new Texture2D(1, 32, TextureFormat.RGBA32, false) { wrapMode = TextureWrapMode.Clamp }; var px = new Color32[32]; for (int i = 0; i < 32; i++) { float k = 1 - i / 31f; px[i] = new Color32(0, 0, 0, (byte)(200 * k * k * (3 - 2 * k))); }
        t.SetPixels32(new Il2CppStructArray<Color32>(px)); t.Apply(false, true); _made.Add(t); im.texture = t; _shade.SetActive(false);
        var font = UnityEngine.Object.FindObjectsOfType<TextMeshProUGUI>().Where(x => x.font != null && x.isActiveAndEnabled && (x.text?.Length ?? 0) > 20).GroupBy(x => x.font.name).OrderByDescending(g => g.Count()).FirstOrDefault()?.First().font;
        TextMeshProUGUI Words(string name, float size, float low, float high)
        {
            var w = Full(name, 0.16f, low, 0.84f, high).AddComponent<TextMeshProUGUI>(); if (font != null) w.font = font;
            w.fontSize = size; w.alignment = TextAlignmentOptions.Center; w.raycastTarget = false; w.text = ""; return w;
        }
        _caption = Words("caption", 34, 0.025f, 0.115f); _caption.color = new Color(0.95f, 0.93f, 0.88f);
        _hint = Words("hint", 27, 0.115f, 0.16f); _hint.color = new Color(1f, 0.85f, 0.58f);
    }

    void Fade(float from, float to, float time, Action then) { _fadeFrom = from; _fadeTo = to; _fadeAt = Time.unscaledTime; _fadeTime = time; _faded = then; }

    // ---- building it, a little each frame
    /// <summary>One of the shaders the game ships. Its own standard one (Universal Render Pipeline/Lit) comes without
    /// the variants for pictures, so a scene uses what the game's own objects use: S_PBR and its see-through sibling
    /// (_Diffuse, _Normal, and _Packed: roughness in red, metal in green, the shade of corners in blue).</summary>
    static readonly Dictionary<string, Shader> _shaders = new();
    static Shader Find(string name, string address)
    {
        if (_shaders.TryGetValue(name, out var have) && have != null) return have;
        Shader s = null;
        try { s = AssetLoader.LoadAssetAtAddress<Shader>(address); } catch (Exception e) { Plugin.Log.Warning($"3D scenes: {address}: {e.Message}"); }
        if (s == null) foreach (var x in Resources.FindObjectsOfTypeAll<Shader>()) if (x != null && x.name == name) { s = x; break; }
        if (s == null) throw new InvalidOperationException($"the game has no {name} any more; this game version may need a newer Story Kit");
        return _shaders[name] = s;
    }
    static Shader Solid => Find("Shader Graphs/S_PBR", "Assets/Shaders/S_PBR.shadergraph");
    static Shader Clear => Find("Shader Graphs/S_PBRTransparent", "Assets/Shaders/S_PBRTransparent.shadergraph");
    static Shader Glowing => Find("Universal Render Pipeline/Unlit", "Packages/com.unity.render-pipelines.universal/Shaders/Unlit.shader");

    static readonly Glb.Material Plain = new() { Name = "plain", Colour = new(.6f, .6f, .6f, 1), Metal = 0, Rough = .6f };
    static Color Tint(Glb.Material m) => new Color(m.Colour.X, m.Colour.Y, m.Colour.Z, 1).gamma;
    static Vector3 V(N.Vector3 v) => new(v.X, v.Y, v.Z);

    Texture2D Picture(int index, bool colour)
    {
        var im = _glb.Images[index]; var t = new Texture2D(2, 2, TextureFormat.RGBA32, true, !colour) { name = im.Name };
        if (!ImageConversion.LoadImage(t, new Il2CppStructArray<byte>(im.Data))) { UnityEngine.Object.Destroy(t); Plugin.Log.Warning($"3D scene {Name}: the picture {im.Name} could not be read"); return null; }
        t.wrapMode = TextureWrapMode.Repeat; t.filterMode = FilterMode.Trilinear; t.anisoLevel = 8; _made.Add(t); return t;
    }

    Texture2D Made(string name, int w, int h, byte[] px, bool colour = false)
    {
        var t = new Texture2D(w, h, TextureFormat.RGBA32, true, !colour) { name = name, wrapMode = TextureWrapMode.Repeat, filterMode = FilterMode.Trilinear, anisoLevel = 8 };
        var top = new Il2CppStructArray<Color32>(w * h); MemoryMarshal.Cast<byte, Color32>(px).CopyTo(top.AsSpan()); t.SetPixels32(top); t.Apply(true, true); _made.Add(t); return t;
    }

    /// <summary>A picture of the file with each point changed.</summary>
    Texture2D Changed(int index, Func<Color32, (int r, int g, int b)> change, float clear = 1, bool colour = false)
    {
        var from = Picture(index, colour); if (from == null) return null;
        int w = from.width, h = from.height; var px = new byte[w * h * 4]; var src = from.GetPixels32().AsSpan();
        for (int i = 0; i < src.Length; i++) { var (a, b, c) = change(src[i]); px[i * 4] = (byte)Math.Clamp(a, 0, 255); px[i * 4 + 1] = (byte)Math.Clamp(b, 0, 255); px[i * 4 + 2] = (byte)Math.Clamp(c, 0, 255); px[i * 4 + 3] = clear < 1 ? (byte)(src[i].a * clear) : (byte)255; }
        _made.Remove(from); UnityEngine.Object.Destroy(from); return Made(from.name, w, h, px, colour);
    }

    IEnumerator Build()
    {
        while (!_reading.IsCompleted) yield return null;
        _glb = _reading.GetAwaiter().GetResult();   // a file that can't be read throws here, and the conversation goes on without the scene
        foreach (var p in _glb.Problems) Plugin.Log.Warning($"3D scene {Name}: {p}");
        var pictures = new Dictionary<(int, string), Texture2D>();
        Texture2D Once(int i, string kind, Func<Texture2D> make) { if (i < 0) return null; if (!pictures.TryGetValue((i, kind), out var t)) pictures[(i, kind)] = t = make(); return t; }
        var mats = new List<Material>();
        var white = Made("white", 1, 1, new byte[] { 255, 255, 255, 255 }, true); var flat = Made("flat", 1, 1, new byte[] { 128, 128, 255, 255 });
        foreach (var m in _glb.Materials.Append(Plain))
        {
            // What glows is drawn in its own light alone: the game ships no material that is both lit and glowing.
            bool glows = m.Glow != N.Vector3.Zero;
            var a = new Material(glows ? Glowing : m.Alpha == Glb.Alpha.Blend ? Clear : Solid) { name = m.Name }; _made.Add(a); mats.Add(a);
            if (glows)
            {
                a.SetColor("_BaseColor", new Color(m.Glow.X, m.Glow.Y, m.Glow.Z).gamma); a.SetFloat("_Cull", 0);
                if (Once(m.GlowMap, "colour", () => Picture(m.GlowMap, true)) is { } g) { a.SetTexture("_BaseMap", g); yield return null; }
                continue;
            }
            a.SetColor("_Base_Colour", Tint(m)); a.SetFloat("_Metallic", 1); a.SetFloat("_Roughness", 1); a.SetFloat("_AO_Multiplier", 1); a.SetFloat("_Brightness_Multiplier", 1); a.SetFloat("_Fake_Specular_Toggle", 0); a.SetVector("_Tiling", new Vector4(1, 1, 0, 0));
            a.SetFloat("_Alpha_Clip_Threshold", m.Alpha == Glb.Alpha.Cut ? m.Cutoff : 0);
            // How clear it is comes from the picture's alpha alone in the game's material, so the file's own amount goes in there.
            float clear = m.Alpha == Glb.Alpha.Blend ? m.Colour.W : 1;
            a.SetTexture("_Diffuse", Once(m.ColourMap, clear < 1 ? $"colour {clear}" : "colour", () => clear < 1 ? Changed(m.ColourMap, c => (c.r, c.g, c.b), clear, true) : Picture(m.ColourMap, true)) ?? (clear < 1 ? Made("clear", 1, 1, new byte[] { 255, 255, 255, (byte)(clear * 255) }, true) : white)); if (m.ColourMap >= 0) yield return null;
            a.SetTexture("_Normal", Once(m.BumpMap, $"bump {m.Bump}", () => m.Bump == 1 ? Picture(m.BumpMap, false) : Changed(m.BumpMap, c => (128 + (int)((c.r - 128) * m.Bump), 128 + (int)((c.g - 128) * m.Bump), c.b))) ?? flat); if (m.BumpMap >= 0) yield return null;
            // The file has roughness in green and metal in blue.
            a.SetTexture("_Packed", Once(m.SurfaceMap, $"surface {m.Metal} {m.Rough}", () => Changed(m.SurfaceMap, c => ((int)(c.g * m.Rough), (int)(c.b * m.Metal), 255))) ?? Made("surface", 1, 1, new byte[] { (byte)(m.Rough * 255), (byte)(m.Metal * 255), 255, 255 })); if (m.SurfaceMap >= 0) yield return null;
        }
        var meshes = new Dictionary<Glb.Part, Mesh>();
        foreach (var m in _glb.Models)
        {
            foreach (var p in m.Parts)
            {
                var me = new Mesh { name = m.Name }; _made.Add(me); if (p.Points.Length > 65535) me.indexFormat = IndexFormat.UInt32;
                me.vertices = Copy<N.Vector3, Vector3>(p.Points); me.normals = Copy<N.Vector3, Vector3>(p.Normals); me.uv = Copy<N.Vector2, Vector2>(p.Uv); if (p.Tangents != null) me.tangents = Copy<N.Vector4, Vector4>(p.Tangents);
                me.triangles = new Il2CppStructArray<int>(p.Triangles); me.RecalculateBounds(); meshes[p] = me;
            }
            yield return null;
        }
        _objects = _glb.Nodes.Select(n => new GameObject(n.Name) { layer = Layer }).ToArray();
        for (int i = 0; i < _objects.Length; i++)
        {
            var n = _glb.Nodes[i]; var t = _objects[i].transform; t.SetParent(n.Parent < 0 ? _root.transform : _objects[n.Parent].transform, false);
            t.localPosition = V(n.At); t.localRotation = new Quaternion(n.Turn.X, n.Turn.Y, n.Turn.Z, n.Turn.W); t.localScale = V(n.Scale);
        }
        for (int i = 0; i < _objects.Length; i++)
        {
            var n = _glb.Nodes[i]; bool clicks = Rule(i) != null;
            if (n.Model >= 0) foreach (var p in _glb.Models[n.Model].Parts)
                {
                    var g = new GameObject(n.Name) { layer = Layer }; g.transform.SetParent(_objects[i].transform, false); g.AddComponent<MeshFilter>().sharedMesh = meshes[p];
                    var mat = mats[p.Material >= 0 ? p.Material : ^1]; if (clicks) { mat = new Material(mat); _made.Add(mat); }   // its own, to brighten under the pointer
                    var r = g.AddComponent<MeshRenderer>(); r.sharedMaterial = mat; bool clear = p.Material >= 0 && _glb.Materials[p.Material].Alpha == Glb.Alpha.Blend;
                    r.shadowCastingMode = clear ? ShadowCastingMode.Off : ShadowCastingMode.On; r.receiveShadows = true;
                    _shown.Add(new Shown { Part = p, At = g.transform, Draw = r, Mat = mat, Node = i });
                }
            if (n.Light >= 0) Shine(_glb.Lights[n.Light], i);
            if (n.Camera >= 0 && (_cam == null || n.Name == _spec.Camera) && (_spec.Camera == null || n.Name == _spec.Camera)) See(_glb.Cameras[n.Camera], i);
        }
        if (_cam == null) throw new InvalidOperationException("the file has no camera");
        yield return null;

        _was = (RenderSettings.ambientMode, RenderSettings.ambientLight, RenderSettings.fog, RenderSettings.reflectionIntensity); _set = true;
        RenderSettings.ambientMode = AmbientMode.Flat; RenderSettings.fog = false; var am = _spec.Ambient; RenderSettings.ambientLight = new Color(am[0], am[1], am[2]).gamma;
        // Shiny things mirror the game's own sky, a bright day: as much of it as the scene's own light everywhere asks for.
        RenderSettings.reflectionIntensity = Math.Clamp(6 * Math.Max(am[0], Math.Max(am[1], am[2])), 0.05f, 1);
        var urp = GraphicsSettings.currentRenderPipeline?.TryCast<UniversalRenderPipelineAsset>();
        if (urp != null)
        {
            float far = 0; foreach (var s in _shown) far = Math.Max(far, (s.Draw.bounds.center - _cam.transform.position).magnitude + s.Draw.bounds.extents.magnitude);
            _shadowsWere = urp.shadowDistance; urp.shadowDistance = Math.Clamp(far, 3, 60);
        }
        KeepGameLightsOut(); Size();
        Do(_spec.Start); yield return null; yield return null;
        _view.color = Color.white; _open = true; _build = null;
        Plugin.Log.Msg($"3D scene {Name}: {_glb.Nodes.Count} objects, {_glb.TriangleCount} triangles, {_glb.Materials.Count} materials, {pictures.Count} pictures, {_glb.Lights.Count} lights.");
        Fade(1, 0, 0.8f, null);
    }

    static Il2CppStructArray<TTo> Copy<TFrom, TTo>(TFrom[] from) where TFrom : unmanaged where TTo : unmanaged
    { var r = new Il2CppStructArray<TTo>(from.Length); MemoryMarshal.Cast<TFrom, TTo>(from.AsSpan()).CopyTo(r.AsSpan()); return r; }

    /// <summary>Lights and cameras look the other way along Z in the file.</summary>
    GameObject Back(string name, int node) { var g = new GameObject(name) { layer = Layer }; g.transform.SetParent(_objects[node].transform, false); g.transform.localRotation = Quaternion.Euler(0, 180, 0); return g; }

    void Shine(Glb.Light l, int node)
    {
        var u = Back("light", node).AddComponent<Light>(); _mine.Add(u.GetInstanceID());
        u.type = l.Kind switch { Glb.LightKind.Spot => LightType.Spot, Glb.LightKind.Sun => LightType.Directional, _ => LightType.Point };
        u.color = new Color(l.Colour.X, l.Colour.Y, l.Colour.Z).gamma;
        // Blender writes a lamp's watts as candela at 683 lumens a watt; back by that, and by pi, which the game's
        // materials leave out, the scene is lit as Blender shows it.
        float watts = l.Power / 683f; u.intensity = (l.Kind == Glb.LightKind.Sun ? l.Power / MathF.PI : watts / MathF.PI) * (float)_spec.Brightness;
        u.range = l.Range > 0 ? l.Range : Math.Clamp((float)Math.Sqrt(u.intensity / 0.002f), 1, 100);
        if (l.Kind == Glb.LightKind.Spot) { u.spotAngle = Math.Min(l.Outer, 179); u.innerSpotAngle = Math.Min(l.Inner, u.spotAngle); }
        u.cullingMask = 1 << Layer; u.shadows = LightShadows.Soft; u.shadowStrength = 1; u.shadowBias = 0.02f; u.shadowNormalBias = 0.3f; u.shadowNearPlane = 0.02f;
    }

    void See(Glb.Camera c, int node)
    {
        if (_cam != null) UnityEngine.Object.Destroy(_cam.gameObject);
        _lens = c; _cam = Back("camera", node).AddComponent<Camera>(); _cam.enabled = true; _cam.cullingMask = 1 << Layer; _cam.clearFlags = CameraClearFlags.SolidColor; _cam.backgroundColor = Color.black;
        _cam.nearClipPlane = Math.Max(c.Near * .2f, .01f); _cam.farClipPlane = Math.Min(c.Far, 500); _cam.orthographic = c.Flat; _cam.allowHDR = true;
    }

    /// <summary>The picture is the screen's size, and the view as wide as the file's camera on any screen.</summary>
    void Size()
    {
        int w = Math.Max(Screen.width, 16), h = Math.Max(Screen.height, 16);
        if (_picture != null && _picture.width == w && _picture.height == h) return;
        var old = _picture; _picture = new RenderTexture(w, h, 24, RenderTextureFormat.ARGB32) { antiAliasing = 4, name = "StoryKit 3D scene" }; _picture.Create();
        _cam.targetTexture = _picture; _view.texture = _picture; if (old != null) { old.Release(); UnityEngine.Object.Destroy(old); }
        float shape = (float)w / h, k = _lens.Shape > 0 && shape < _lens.Shape ? _lens.Shape / shape : 1;
        if (_lens.Flat) _cam.orthographicSize = _lens.Height * k; else _cam.fieldOfView = (float)(2 * Math.Atan(Math.Tan(_lens.Height * Math.PI / 360) * k) * 180 / Math.PI);
    }

    void KeepGameLightsOut()
    {
        foreach (var l in UnityEngine.Object.FindObjectsOfType<Light>()) if (l.enabled && !_mine.Contains(l.GetInstanceID())) { l.enabled = false; _dimmed.Add(l); }
    }

    // ---- while it is open
    public void Update()
    {
        if (_gone) return;
        if (_build != null) { long until = System.Diagnostics.Stopwatch.GetTimestamp() + System.Diagnostics.Stopwatch.Frequency / 80; while (_build != null && _build.MoveNext() && _build.Current == null && System.Diagnostics.Stopwatch.GetTimestamp() < until) { } }
        if (_fadeTime > 0)
        {
            float k = Math.Min(1, (Time.unscaledTime - _fadeAt) / _fadeTime); _fade.color = new Color(0, 0, 0, _fadeFrom + (_fadeTo - _fadeFrom) * k);
            if (k >= 1) { _fadeTime = 0; var f = _faded; _faded = null; f?.Invoke(); if (_gone) return; }
        }
        if (_menu == null) _menu = UnityEngine.Object.FindObjectOfType<EscapeMenuPanel>();
        bool aside = _menu != null && _menu.IsShowing(); if (_canvas.enabled == aside) _canvas.enabled = !aside;
        if (!_open || aside) return;
        if (Time.unscaledTime > _lightsAt) { _lightsAt = Time.unscaledTime + 0.25f; KeepGameLightsOut(); }
        Size(); Move();
        var m = Mouse.current; var over = m == null || _result != null ? null : Under(m.position.ReadValue());
        if (over != _over) { Mark(_over, false); Mark(over, true); _over = over; _hint.text = over?.Label ?? ""; Shade(); }
        if (over != null && m.leftButton.wasPressedThisFrame) Click(over);
    }

    void Shade() { bool on = _caption.text.Length > 0 || _hint.text.Length > 0; if (_shade.activeSelf != on) _shade.SetActive(on); }

    /// <summary>What a click on an object of the file does: its own rule, or that of what it is part of.</summary>
    SceneClick Rule(int node)
    {
        for (int i = node; i >= 0; i = _glb.Nodes[i].Parent) if (_spec.Clicks.FirstOrDefault(c => c.Object == _glb.Nodes[i].Name) is { } r) return r;
        return null;
    }
    bool Spent(SceneClick c) => c.Then == "stop" && _clicked.TryGetValue(c, out var n) && n >= c.Turns.Count;

    /// <summary>The nearest object at a point of the screen, by its own triangles, and the rule it answers to.</summary>
    public SceneClick Under(Vector2 at)
    {
        var ray = _cam.ScreenPointToRay(new Vector3(at.x, at.y, 0)); Shown best = null; float near = float.MaxValue;
        foreach (var s in _shown)
        {
            if (!s.Draw.gameObject.activeInHierarchy || !Meets(ray, s.Draw.bounds)) continue;
            var o = s.At.InverseTransformPoint(ray.origin); var d = s.At.InverseTransformVector(ray.direction);   // not made one long, so distances stay the scene's
            if (s.Part.Hit(new N.Vector3(o.x, o.y, o.z), new N.Vector3(d.x, d.y, d.z), out var far) && far < near) { near = far; best = s; }
        }
        var r = best == null ? null : Rule(best.Node); return r != null && !Spent(r) ? r : null;
    }

    static bool Meets(Ray ray, Bounds b)
    {
        float a = 0, z = float.MaxValue; var o = ray.origin; var v = ray.direction; var lo = b.min; var hi = b.max;
        for (int i = 0; i < 3; i++)
        {
            if (Math.Abs(v[i]) < 1e-7f) { if (o[i] < lo[i] || o[i] > hi[i]) return false; continue; }
            float p = (lo[i] - o[i]) / v[i], q = (hi[i] - o[i]) / v[i]; if (p > q) (p, q) = (q, p); a = Math.Max(a, p); z = Math.Min(z, q);
        }
        return a <= z;
    }

    void Mark(SceneClick c, bool on)
    {
        if (c == null) return;
        foreach (var s in _shown)
            if (Rule(s.Node) == c)
            {
                var m = s.Part.Material >= 0 ? _glb.Materials[s.Part.Material] : Plain; if (m.Glow != N.Vector3.Zero) continue; var col = Tint(m);
                s.Mat.SetColor("_Base_Colour", on ? new Color(col.r * 1.3f + .04f, col.g * 1.3f + .04f, col.b * 1.3f + .04f, col.a) : col);
            }
    }

    public void Click(SceneClick c)
    {
        _clicked.TryGetValue(c, out int n); _clicked[c] = n + 1;
        Do(c.Turns[n < c.Turns.Count ? n : c.Then == "cycle" ? n % c.Turns.Count : c.Turns.Count - 1]);
    }

    void Do(List<SceneAct> acts)
    {
        foreach (var a in acts)
            switch (a.Kind)
            {
                case "say": _caption.text = a.Value; Shade(); break;
                case "play": Play(a.Value); break;
                case "show": case "hide": case "toggle":
                    for (int i = 0; i < _objects.Length; i++) if (_glb.Nodes[i].Name == a.Value) _objects[i].SetActive(a.Kind == "show" || a.Kind == "toggle" && !_objects[i].activeSelf);
                    break;
                case "set": Scene3DBridge.Set(Name, a.Value, a.To); break;
                case "end": Close(a.Value); return;
            }
    }

    void Play(string name) { var c = _glb.Clips.FirstOrDefault(x => x.Name == name); if (c == null) return; _playing.RemoveAll(p => p.Clip == c); _playing.Add(new Playing { Clip = c, Since = Time.unscaledTime }); }

    void Move()
    {
        for (int i = _playing.Count - 1; i >= 0; i--)
        {
            var p = _playing[i]; float t = Time.unscaledTime - p.Since;
            foreach (var k in p.Clip.Tracks)
            {
                var v = Glb.Clip.At(k, t); var o = _objects[k.Node].transform;
                if (k.What == Glb.What.Place) o.localPosition = new Vector3(v.X, v.Y, v.Z); else if (k.What == Glb.What.Turn) o.localRotation = new Quaternion(v.X, v.Y, v.Z, v.W); else o.localScale = new Vector3(v.X, v.Y, v.Z);
            }
            if (t >= p.Clip.Length) _playing.RemoveAt(i);
        }
    }

    // ---- the end
    /// <summary>Fades out and ends with this word.</summary>
    public void Close(string result) { if (_result != null || _gone) return; _result = result; _hint.text = ""; Fade(0, 1, 0.7f, () => { Remove(); _ended(result); }); }

    /// <summary>Takes the scene away at once and puts the game's screen back as it was.</summary>
    public void Remove()
    {
        if (_gone) return; _gone = true; _build = null;
        foreach (var l in _dimmed) if (l != null) l.enabled = true;
        if (_set) { RenderSettings.ambientMode = _was.mode; RenderSettings.ambientLight = _was.light; RenderSettings.fog = _was.fog; RenderSettings.reflectionIntensity = _was.reflections; }
        if (_shadowsWere >= 0 && GraphicsSettings.currentRenderPipeline?.TryCast<UniversalRenderPipelineAsset>() is { } urp) urp.shadowDistance = _shadowsWere;
        if (_cam != null) _cam.targetTexture = null; if (_picture != null) { _picture.Release(); UnityEngine.Object.Destroy(_picture); }
        UnityEngine.Object.Destroy(_root); UnityEngine.Object.Destroy(_screen);
        foreach (var o in _made) if (o != null) UnityEngine.Object.Destroy(o);
        _made.Clear(); _shown.Clear();
    }

    // ---- for the playtest
    /// <summary>A point of the screen where a click reaches this object's rule, the most central one, or null.</summary>
    public Vector2? PointOn(string name)
    {
        var rule = _spec.Clicks.FirstOrDefault(c => c.Object == name); if (rule == null) return null;
        var hits = new List<Vector2>(); for (int y = 1; y < 60; y++) for (int x = 1; x < 100; x++) { var p = new Vector2(Screen.width * x / 100f, Screen.height * y / 60f); if (Under(p) == rule) hits.Add(p); }
        if (hits.Count == 0) return null; float mx = hits.Average(p => p.x), my = hits.Average(p => p.y);
        return hits.OrderBy(p => (p.x - mx) * (p.x - mx) + (p.y - my) * (p.y - my)).First();
    }
    public string OverName => _over?.Object;
}
