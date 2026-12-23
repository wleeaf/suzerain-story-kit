using System.Collections;
using System.Runtime.InteropServices;
using Il2Cpp;
using Il2CppInterop.Runtime.InteropTypes.Arrays;
using Il2CppTMPro;
using StoryKit;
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
sealed class Scene3DStage : ISceneView
{
    const int Layer = 31, UiLayer = 5;   // 5: what the game asks for before its map takes a click (CameraManager.IsPointerOverUi)
    static readonly Vector3 Away = new(0, -1000, 0);   // no further: places so far out lose the small movements of a hand

    /// <summary>An object: one of the file's, a copy of one, or a disc the mod's code laid down.</summary>
    sealed class Thing
    {
        public int Id; public string Name; public Transform At; public Thing Up; public readonly List<Shown> Shapes = new();
        public Quaternion Made; public double Turned; public bool Gone;
        /// <summary>What a click does: the scene's own entry for it, and whether the mod's code takes it.</summary>
        public SceneRule Rule; public bool Code, Kept, Lit, Plain; public string Label;
        public bool Is(Thing o) { for (var t = this; t != null; t = t.Up) if (t == o) return true; return false; }
    }
    sealed class Shown { public Glb.Part Part; public Transform At; public Renderer Draw; public Material Mat; public Glb.Material Of; public bool Own; }
    sealed class Going { public Thing What; public Arm Arm; public Vector3 From, To; public float Since, Time, Lift, TurnFrom, TurnTo, TipFrom, Joins; public N.Vector3 Speed; public Func<double, StoryKit.Held> Own; public Action Done; }
    /// <summary>A model held by bones, bent by the kit whenever they moved (<see cref="Bent"/>).</summary>
    sealed class Held { public Thing Of; public Transform At; public Mesh Mesh; public Glb.Part Part; public Transform[] Bones; public N.Matrix4x4[] Into, Now, Was; public N.Vector3[] Points, Normals; public N.Vector4[] Tangents; public Il2CppStructArray<Vector3> P, Q; public Il2CppStructArray<Vector4> T; }
    /// <summary>An arm once it has reached for something: from then on what it holds things with stays at its place.</summary>
    sealed class Arm { public Thing Owner, Upper, Lower, Hand, Grip; public Limb Limb; public N.Quaternion LowerMade; public Quaternion HandTurn; public N.Vector3 Way, Speed; public Vector3 At; public float Turn, Tip, Moved; }
    /// <summary>Things on their way to how a movement has them.</summary>
    sealed class Posing { public List<(Glb.Track track, Vector4 from, Vector4 to)> Tracks = new(); public float Since, Time; public Action Done; }
    sealed class Following { public Thing What, Of; public Vector3 At; public Quaternion Turn; public bool Upright; }
    sealed class Pressable { public SceneButton Button; public int Answer = -1; public RectTransform Box; public RawImage Back; public TextMeshProUGUI Words; }
    sealed class Playing { public Glb.Clip Clip; public float Since; public Action Done; }

    readonly Scene3DSpec _spec;
    readonly Action<string> _ended;
    readonly GameObject _root, _screen;
    readonly Canvas _canvas;
    readonly Image _fade;
    readonly System.Threading.Tasks.Task<Glb> _reading;
    readonly List<UnityEngine.Object> _made = new();
    readonly List<Light> _dimmed = new();
    readonly HashSet<int> _mine = new();
    readonly List<Playing> _playing = new();
    readonly Dictionary<SceneRule, int> _clicked = new();
    readonly List<Thing> _things = new();
    readonly List<Going> _going = new();
    readonly List<Held> _held = new();
    readonly Dictionary<Thing, Arm> _arms = new();   // by the hand
    readonly List<Posing> _posing = new();
    readonly List<Following> _following = new();
    readonly List<(float at, Action done)> _later = new();
    readonly List<Pressable> _buttons = new(), _options = new();
    Action<int> _answer; Pressable _on; TMP_FontAsset _font;
    Scene3D _code; int _errors;
    Glb _glb;
    Camera _cam; Glb.Camera _lens;
    RenderTexture _picture; RawImage _view;
    TextMeshProUGUI _caption, _hint; GameObject _shade;
    IEnumerator _build;
    (AmbientMode mode, Color light, bool fog, float reflections) _was; bool _set;
    float _shadowsWere = -1, _lightsAt, _fadeFrom, _fadeTo, _fadeAt, _fadeTime; Action _faded;
    Thing _over; string _result; bool _open, _gone;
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
        var font = _font = UnityEngine.Object.FindObjectsOfType<TextMeshProUGUI>().Where(x => x.font != null && x.isActiveAndEnabled && (x.text?.Length ?? 0) > 20).GroupBy(x => x.font.name).OrderByDescending(g => g.Count()).FirstOrDefault()?.First().font;
        TextMeshProUGUI Words(string name, float size, float low, float high)
        {
            var w = Full(name, 0.16f, low, 0.84f, high).AddComponent<TextMeshProUGUI>(); if (font != null) w.font = font;
            w.fontSize = size; w.enableAutoSizing = true; w.fontSizeMax = size; w.fontSizeMin = size * .6f; w.alignment = TextAlignmentOptions.Center; w.raycastTarget = false; w.text = ""; return w;
        }
        _caption = Words("caption", 34, 0.025f, 0.115f); _caption.color = new Color(0.95f, 0.93f, 0.88f);
        _hint = Words("hint", 27, 0.115f, 0.16f); _hint.color = new Color(1f, 0.85f, 0.58f);
    }

    void Fade(float from, float to, float time, Action then) { _fadeFrom = from; _fadeTo = to; _fadeAt = Now; _fadeTime = time; _faded = then; }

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
    static Shader Glass => Find("Shader Graphs/S_PBRTransparent", "Assets/Shaders/S_PBRTransparent.shadergraph");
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
            var a = new Material(glows ? Glowing : m.Alpha == Glb.Alpha.Blend ? Glass : Solid) { name = m.Name }; _made.Add(a); mats.Add(a);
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
        foreach (var n in _glb.Nodes) _things.Add(new Thing { Id = _things.Count, Name = n.Name, At = new GameObject(n.Name) { layer = Layer }.transform });
        for (int i = 0; i < _glb.Nodes.Count; i++)
        {
            var n = _glb.Nodes[i]; var o = _things[i]; var t = o.At; o.Up = n.Parent < 0 ? null : _things[n.Parent]; t.SetParent(o.Up == null ? _root.transform : o.Up.At, false);
            t.localPosition = V(n.At); t.localRotation = new Quaternion(n.Turn.X, n.Turn.Y, n.Turn.Z, n.Turn.W); t.localScale = V(n.Scale);
            o.Rule = _spec.Clicks.FirstOrDefault(c => c.Object == n.Name); o.Label = o.Rule?.Label;
        }
        for (int i = 0; i < _glb.Nodes.Count; i++)
        {
            var n = _glb.Nodes[i]; _things[i].Made = _things[i].At.rotation;
            if (n.Model >= 0) foreach (var p in _glb.Models[n.Model].Parts) { var mat = mats[p.Material >= 0 ? p.Material : ^1]; var of = p.Material >= 0 ? _glb.Materials[p.Material] : Plain; if (n.Skin >= 0 && p.Joints != null) Hold(_things[i], p, mat, of, _glb.Skins[n.Skin]); else Shape(_things[i], p, meshes[p], mat, of); }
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
            float far = 0; foreach (var s in _things.SelectMany(t => t.Shapes)) far = Math.Max(far, (s.Draw.bounds.center - _cam.transform.position).magnitude + s.Draw.bounds.extents.magnitude);
            _shadowsWere = urp.shadowDistance; urp.shadowDistance = Math.Clamp(far, 3, 60); Finer(urp);
        }
        KeepGameLightsOut(); Size();
        _open = true; Do(_spec.Start);
        _errors = Scenes.Errors(_spec.Mod); _code = Scenes.Open(this, Name);   // the mod's code sets it up while it is dark
        if (_spec.Code && !Scenes.Heard(_spec.Mod)) throw new InvalidOperationException("the mod's code runs this scene, and none of it is listening (Scenes.Opened)");
        if (_result != null) { _build = null; yield break; }   // the code ended it before it was shown
        yield return null; yield return null;
        _view.color = Color.white; _build = null;
        Plugin.Log.Msg($"3D scene {Name}: {_glb.Nodes.Count} objects, {_glb.TriangleCount} triangles, {_glb.Materials.Count} materials, {pictures.Count} pictures, {_glb.Lights.Count} lights.");
        Fade(1, 0, 0.8f, null);
    }

    static Il2CppStructArray<TTo> Copy<TFrom, TTo>(TFrom[] from) where TFrom : unmanaged where TTo : unmanaged
    { var r = new Il2CppStructArray<TTo>(from.Length); MemoryMarshal.Cast<TFrom, TTo>(from.AsSpan()).CopyTo(r.AsSpan()); return r; }

    Shown Shape(Thing o, Glb.Part p, Mesh mesh, Material mat, Glb.Material of)
    {
        var g = new GameObject(o.Name) { layer = Layer }; g.transform.SetParent(o.At, false); g.AddComponent<MeshFilter>().sharedMesh = mesh;
        var r = g.AddComponent<MeshRenderer>(); r.sharedMaterial = mat; r.shadowCastingMode = of.Alpha == Glb.Alpha.Blend ? ShadowCastingMode.Off : ShadowCastingMode.TwoSided; r.receiveShadows = true;
        var s = new Shown { Part = p, At = g.transform, Draw = r, Mat = mat, Of = of }; o.Shapes.Add(s); return s;
    }

    /// <summary>A model on bones: a mesh of its own, which changes. Clicks go through it.</summary>
    void Hold(Thing o, Glb.Part p, Material mat, Glb.Material of, Glb.Skin skin)
    {
        int n = p.Points.Length; var me = new Mesh { name = o.Name }; _made.Add(me); if (n > 65535) me.indexFormat = IndexFormat.UInt32;
        me.vertices = Copy<N.Vector3, Vector3>(p.Points); me.normals = Copy<N.Vector3, Vector3>(p.Normals); me.uv = Copy<N.Vector2, Vector2>(p.Uv); if (p.Tangents != null) me.tangents = Copy<N.Vector4, Vector4>(p.Tangents); me.triangles = new Il2CppStructArray<int>(p.Triangles);
        var s = Shape(o, null, me, mat, of);
        _held.Add(new Held
        {
            Of = o, At = s.At, Mesh = me, Part = p, Bones = skin.Bones.Select(b => _things[b].At).ToArray(), Into = skin.Into, Now = new N.Matrix4x4[skin.Bones.Length], Points = new N.Vector3[n], Normals = new N.Vector3[n], Tangents = p.Tangents == null ? null : new N.Vector4[n],
            P = new(n), Q = new(n), T = p.Tangents == null ? null : new(n),
        });
        Bend(_held[^1]);
    }

    static void Bend(Held h)
    {
        if (!h.At.gameObject.activeInHierarchy) return;
        var home = h.At.worldToLocalMatrix; bool same = h.Was != null;
        for (int i = 0; i < h.Bones.Length; i++)
        {
            var m = home * h.Bones[i].localToWorldMatrix;   // written for points as columns there, as rows here
            var k = h.Into[i] * new N.Matrix4x4(m.m00, m.m10, m.m20, m.m30, m.m01, m.m11, m.m21, m.m31, m.m02, m.m12, m.m22, m.m32, m.m03, m.m13, m.m23, m.m33);
            h.Now[i] = k; same = same && k == h.Was[i];
        }
        if (same) return; h.Was ??= new N.Matrix4x4[h.Now.Length]; Array.Copy(h.Now, h.Was, h.Now.Length);
        Bent.Bend(h.Part, h.Now, h.Points, h.Normals, h.Tangents);
        MemoryMarshal.Cast<N.Vector3, Vector3>(h.Points.AsSpan()).CopyTo(h.P.AsSpan()); h.Mesh.vertices = h.P; MemoryMarshal.Cast<N.Vector3, Vector3>(h.Normals.AsSpan()).CopyTo(h.Q.AsSpan()); h.Mesh.normals = h.Q;
        if (h.T != null) { MemoryMarshal.Cast<N.Vector4, Vector4>(h.Tangents.AsSpan()).CopyTo(h.T.AsSpan()); h.Mesh.tangents = h.T; }
        h.Mesh.RecalculateBounds();
    }

    /// <summary>Lights and cameras look the other way along Z in the file.</summary>
    GameObject Back(string name, int node) { var g = new GameObject(name) { layer = Layer }; g.transform.SetParent(_things[node].At, false); g.transform.localRotation = Quaternion.Euler(0, 180, 0); return g; }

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
        u.cullingMask = 1 << Layer; u.shadows = _glb.Nodes[node].Shadows ? LightShadows.Soft : LightShadows.None; u.shadowStrength = 1; u.shadowBias = 0.02f; u.shadowNormalBias = 0.3f; u.shadowNearPlane = 0.02f;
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

    /// <summary>The game draws few shadows, coarsely: a table seen from close by needs finer ones, and room for more lights.</summary>
    void Finer(UniversalRenderPipelineAsset urp)
    {
        try
        {
            _shadowsGame = (urp.m_AdditionalLightsShadowmapResolution, urp.m_AdditionalLightsShadowResolutionTierHigh, urp.m_AdditionalLightsPerObjectLimit, urp.m_SoftShadowQuality);
            int maps = _glb.Nodes.Where(n => n.Light >= 0 && n.Shadows).Sum(n => _glb.Lights[n.Light].Kind switch { Glb.LightKind.Point => 6, Glb.LightKind.Spot => 1, _ => 0 });
            urp.m_AdditionalLightsShadowmapResolution = (UnityEngine.Rendering.Universal.ShadowResolution)4096; urp.m_AdditionalLightsShadowResolutionTierHigh = maps <= 4 ? 2048 : maps <= 16 ? 1024 : 512; urp.m_AdditionalLightsPerObjectLimit = 8; urp.m_SoftShadowQuality = SoftShadowQuality.High;
            Plugin.Log.Msg($"3D scene {Name}: shadows in a map of 4096 (the game's: {(int)_shadowsGame.Value.atlas}), {urp.m_AdditionalLightsShadowResolutionTierHigh} each (the game's: {_shadowsGame.Value.each}), up to 8 lights (the game's: {_shadowsGame.Value.lights}), softness {_shadowsGame.Value.soft} -> High.");
        }
        catch (Exception e) { Plugin.Log.Msg($"3D scene {Name}: the shadows stay as the game has them ({e.Message})."); }
    }
    (UnityEngine.Rendering.Universal.ShadowResolution atlas, int each, int lights, SoftShadowQuality soft)? _shadowsGame;

    void KeepGameLightsOut()
    {
        foreach (var l in UnityEngine.Object.FindObjectsOfType<Light>()) if (l.enabled && !_mine.Contains(l.GetInstanceID())) { l.enabled = false; _dimmed.Add(l); }
    }

    // ---- while it is open
    /// <summary>The scene's own time: it stands still while the pause menu is over it.</summary>
    float Now => Time.unscaledTime - _asideFor; float _asideFor;
    public void Update()
    {
        if (_gone) return;
        // A scene its code no longer runs would never end: the conversation goes on without it instead.
        if (_open && _spec.Code && _result == null) { if (_code?.Failed is { } bad) throw new InvalidOperationException("its code failed: " + bad.Message, bad); if (!Scenes.Heard(_spec.Mod) || Scenes.Errors(_spec.Mod) > _errors) throw new InvalidOperationException("its code failed (above in this log)"); }
        if (_build != null) { long until = System.Diagnostics.Stopwatch.GetTimestamp() + System.Diagnostics.Stopwatch.Frequency / 80; while (_build != null && _build.MoveNext() && _build.Current == null && System.Diagnostics.Stopwatch.GetTimestamp() < until) { } }
        if (_fadeTime > 0)
        {
            float k = Math.Min(1, (Now - _fadeAt) / _fadeTime); _fade.color = new Color(0, 0, 0, _fadeFrom + (_fadeTo - _fadeFrom) * k);
            if (k >= 1) { _fadeTime = 0; var f = _faded; _faded = null; f?.Invoke(); if (_gone) return; }
        }
        if (_menu == null) _menu = UnityEngine.Object.FindObjectOfType<EscapeMenuPanel>();
        bool aside = _menu != null && _menu.IsShowing(); if (_canvas.enabled == aside) { _canvas.enabled = !aside; foreach (var s in _sounds) if (aside) s.From.Pause(); else s.From.UnPause(); }
        if (aside) _asideFor += Time.unscaledDeltaTime; Quieter();
        if (!_open || _build != null || aside) return;
        if (Now > _lightsAt) { _lightsAt = Now + 0.25f; KeepGameLightsOut(); }
        Size(); Move(); Listen(); if (_gone) return;
        for (int i = 0; i < _later.Count; i++) if (Now >= _later[i].at) { var d = _later[i].done; _later.RemoveAt(i--); d(); if (_gone) return; }
        var m = Mouse.current; if (m == null) return; var at = m.position.ReadValue(); bool press = m.leftButton.wasPressedThisFrame;
        var on = _result != null ? null : Pressed(at);
        if (on != _on) { Paint(_on, false); Paint(on, true); _on = on; }
        // While a question is open only its answers can be clicked.
        Vector3 point = default; var over = _result != null || on != null || _answer != null ? null : Under(at, out point);
        if (over != _over) { var was = _over; _over = over; if (was != null) Light(was); if (over != null) Light(over); }
        var hint = over?.Label ?? ""; if (_hint.text != hint) { _hint.text = hint; Shade(); }
        if (press && on != null) Press(on); else if (press && over != null) Click(over, point);
    }

    void Shade() { bool on = _caption.text.Length > 0 || _hint.text.Length > 0; if (_shade.activeSelf != on) _shade.SetActive(on); }

    bool Spent(SceneRule c) => c.Then == "stop" && _clicked.TryGetValue(c, out var n) && n >= c.Turns.Count;

    /// <summary>The object that answers for this one when it is clicked: itself, or what it is part of.</summary>
    Thing Answers(Thing o)
    {
        for (var t = o; t != null; t = t.Up) if (t.Code) return t; else if (t.Rule != null) return Spent(t.Rule) ? null : t;
        return null;
    }

    /// <summary>The nearest object at a point of the screen, by its own triangles, and what answers for it.</summary>
    Thing Under(Vector2 at, out Vector3 point)
    {
        var ray = _cam.ScreenPointToRay(new Vector3(at.x, at.y, 0)); Thing best = null; float near = float.MaxValue; point = default;
        foreach (var o in _things)
        {
            if (o.Shapes.Count == 0 || o.Gone || !o.At.gameObject.activeInHierarchy) continue;
            foreach (var s in o.Shapes)
            {
                if (s.Part == null || !Meets(ray, s.Draw.bounds)) continue;
                var a = s.At.InverseTransformPoint(ray.origin); var d = s.At.InverseTransformVector(ray.direction);   // not made one long, so distances stay the scene's
                if (s.Part.Hit(new N.Vector3(a.x, a.y, a.z), new N.Vector3(d.x, d.y, d.z), out var far) && far < near) { near = far; best = o; }
            }
        }
        if (best == null) return null; point = ray.origin + ray.direction * near; return Answers(best);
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

    /// <summary>An object and its parts in their own colours, or brighter: under the pointer, or because the code says so.</summary>
    void Light(Thing o)
    {
        foreach (var t in _things)
        {
            if (t.Gone || !t.Is(o)) continue;
            bool on = false; for (var u = t; u != null; u = u.Up) on |= u.Kept || u == _over && !u.Plain;
            if (t.Lit == on) continue; t.Lit = on;
            foreach (var s in t.Shapes)
            {
                if (s.Of.Glow != N.Vector3.Zero) continue; var col = Tint(s.Of);
                if (!s.Own) { s.Own = true; s.Mat = new Material(s.Mat); _made.Add(s.Mat); s.Draw.sharedMaterial = s.Mat; }   // the others that share it stay as they are
                s.Mat.SetColor("_Base_Colour", on ? new Color(col.r * 1.3f + .04f, col.g * 1.3f + .04f, col.b * 1.3f + .04f, col.a) : col);
            }
        }
    }

    void Click(Thing o, Vector3 at)
    {
        if (o.Rule is { } c && !Spent(c)) { _clicked.TryGetValue(c, out int n); _clicked[c] = n + 1; Do(c.Turns[n < c.Turns.Count ? n : c.Then == "cycle" ? n % c.Turns.Count : c.Turns.Count - 1]); }
        if (_result == null) _code?.FireClicked(o.Id, o.Name, Out(at));
    }

    void Do(List<SceneAct> acts)
    {
        foreach (var a in acts)
            switch (a.Kind)
            {
                case "say": Say(a.Value, null); break;
                case "play": Play(a.Value, null); break;
                case "show": case "hide": case "toggle":
                    for (int i = 0; i < _glb.Nodes.Count; i++) if (_things[i].Name == a.Value && !_things[i].Gone) { var g = _things[i].At.gameObject; g.SetActive(a.Kind == "show" || a.Kind == "toggle" && !g.activeSelf); }
                    break;
                case "set": Scene3DBridge.Set(Name, a.Value, a.To); break;
                case "end": Close(a.Value); return;
            }
    }

    public bool Play(string name, Action done)
    {
        var c = _glb.Clips.FirstOrDefault(x => x.Name == name); if (c == null) return false;
        var was = _playing.Find(p => p.Clip == c); if (was != null) { _playing.Remove(was); was.Done?.Invoke(); }
        _playing.Add(new Playing { Clip = c, Since = Now, Done = done }); return true;
    }

    void Move()
    {
        List<Action> done = null;
        for (int i = _playing.Count - 1; i >= 0; i--)
        {
            var p = _playing[i]; float t = Now - p.Since;
            foreach (var k in p.Clip.Tracks)
            {
                if (_things[k.Node].Gone) continue; var v = Glb.Clip.At(k, t); Set(k, new Vector4(v.X, v.Y, v.Z, v.W));
            }
            if (t >= p.Clip.Length) { _playing.RemoveAt(i); if (p.Done != null) (done ??= new()).Add(p.Done); }
        }
        for (int i = _posing.Count - 1; i >= 0; i--)
        {
            var p = _posing[i]; float k = p.Time <= 0 ? 1 : Math.Min(1, (Now - p.Since) / p.Time), e = k * k * (3 - 2 * k);
            foreach (var (t, from, to) in p.Tracks)
            {
                if (_things[t.Node].Gone) continue; if (t.What != Glb.What.Turn) { Set(t, Vector4.Lerp(from, to, e)); continue; }
                var q = Quaternion.Slerp(new Quaternion(from.x, from.y, from.z, from.w), new Quaternion(to.x, to.y, to.z, to.w), e); Set(t, new Vector4(q.x, q.y, q.z, q.w));
            }
            if (k >= 1) { _posing.RemoveAt(i); (done ??= new()).Add(p.Done); }
        }
        for (int i = _going.Count - 1; i >= 0; i--)
        {
            var g = _going[i]; float k = g.Time <= 0 ? 1 : Math.Min(1, (Now - g.Since) / g.Time), e = k * k * (3 - 2 * k);
            if (g.Own != null) Along(g);
            else if (g.Arm != null) { var w = Limb.Way(new(g.From.x, g.From.y, g.From.z), new(g.To.x, g.To.y, g.To.z), g.Lift, k) + Limb.Carried(g.Speed, g.Time, k); g.Arm.At = V(w); g.Arm.Turn = g.TurnFrom + (g.TurnTo - g.TurnFrom) * e; g.Arm.Tip = g.TipFrom * (1 - e); }
            else g.What.At.position = Vector3.Lerp(g.From, g.To, e) + new Vector3(0, g.Lift * MathF.Sin(MathF.PI * e), 0);
            if (k >= 1) { if (g.Arm == null) g.What.At.position = g.To; _going.RemoveAt(i); (done ??= new()).Add(g.Done); }
        }
        foreach (var a in _arms.Values) Solve(a);
        foreach (var f in _following)
        {
            if (f.What.Gone || f.Of.Gone) continue; f.What.At.position = f.Of.At.position + f.Of.At.rotation * f.At; if (!f.Upright) f.What.At.rotation = f.Of.At.rotation * f.Turn;
        }
        foreach (var h in _held) Bend(h);
        if (done != null) foreach (var d in done) d?.Invoke();
    }

    /// <summary>Puts one thing where a movement has it. An arm's hand is turned from how its arm was made, wherever the arm is now.</summary>
    void Set(Glb.Track k, Vector4 v)
    {
        var t = _things[k.Node];
        if (k.What == Glb.What.Place) t.At.localPosition = new Vector3(v.x, v.y, v.z); else if (k.What == Glb.What.Size) t.At.localScale = new Vector3(v.x, v.y, v.z);
        else { var q = new Quaternion(v.x, v.y, v.z, v.w); if (_arms.TryGetValue(t, out var a)) a.HandTurn = q; else t.At.localRotation = q; }
    }
    Vector4 Get(Glb.Track k)
    {
        var t = _things[k.Node]; if (k.What == Glb.What.Place) return t.At.localPosition; if (k.What == Glb.What.Size) return t.At.localScale;
        var q = _arms.TryGetValue(t, out var a) ? a.HandTurn : t.At.localRotation; return new Vector4(q.x, q.y, q.z, q.w);
    }

    void Solve(Arm a)
    {
        if (a.Hand.Gone || a.Upper.Gone) return;
        var o = OwnerOf(a); var made = o.Turned * a.LowerMade; var tip = Limb.Tip(o.Way(a.Way), a.Tip); var hand = Quaternion.AngleAxis(-a.Turn, Vector3.up) * new Quaternion(tip.X, tip.Y, tip.Z, tip.W) * new Quaternion(made.X, made.Y, made.Z, made.W) * a.HandTurn;
        var wrist = a.At - hand * a.Grip.At.localPosition; var b = a.Limb.To(new(wrist.x, wrist.y, wrist.z), o);
        a.Upper.At.position = Away + V(b.Shoulder); a.Upper.At.rotation = new Quaternion(b.Upper.X, b.Upper.Y, b.Upper.Z, b.Upper.W); a.Lower.At.rotation = new Quaternion(b.Lower.X, b.Lower.Y, b.Lower.Z, b.Lower.W); a.Hand.At.rotation = hand;
    }

    /// <summary>The arm goes along when the object its shoulder belongs to is moved or turned.</summary>
    Limb.Owner OwnerOf(Arm a)
    {
        if (a.Owner == null) return Limb.Owner.Still; var (at, turn) = MadeAt(a.Owner.Id); var p = a.Owner.At.position - Away; var q = a.Owner.At.rotation; return new(at, turn, new(p.x, p.y, p.z), new(q.x, q.y, q.z, q.w));
    }

    /// <summary>Where an object of the file is as the file has it, in the scene's own space.</summary>
    (N.Vector3 at, N.Quaternion turn) MadeAt(int node)
    {
        var n = _glb.Nodes[node]; if (n.Parent < 0) return (n.At, n.Turn); var (at, turn) = MadeAt(n.Parent); return (at + N.Vector3.Transform(n.At, turn), turn * n.Turn);
    }

    Arm ArmOf(Thing grip)
    {
        var hand = grip.Up; if (hand != null && _arms.TryGetValue(hand, out var a)) return a; var lower = hand?.Up; var upper = lower?.Up;
        if (upper == null || hand.Id >= _glb.Nodes.Count) throw new ArgumentException($"\"{grip.Name}\" can't reach: it has to belong to a hand, at the end of two bones (shoulder, elbow, wrist)");
        var (s, su) = MadeAt(upper.Id); var (e, el) = MadeAt(lower.Id); var (w, _) = MadeAt(hand.Id); var made = MadeAt(grip.Id).at - s;
        return _arms[hand] = new Arm { Owner = upper.Up, Upper = upper, Lower = lower, Hand = hand, Grip = grip, Limb = new Limb(s, e, w, su, el), LowerMade = el, HandTurn = hand.At.localRotation, Way = made, At = grip.At.position - Away };
    }

    // ---- what the mod's code asks for (StoryKit.Scene3D). Places are given as Blender has them: the file turns its up
    // and mirrors, so what is right, away and up there is -x, -z and y here.
    static Spot Out(Vector3 v) { v -= Away; return new(-v.x, -v.z, v.y); }
    static Vector3 In(Spot s) => Away + new Vector3(-(float)s.X, (float)s.Z, -(float)s.Y);
    Thing T(int id) => _things[id];

    public bool Open => Ready;
    public int Find(string name) { var t = _things.Find(x => x.Name == name && !x.Gone); return t?.Id ?? -1; }
    public Spot Place(int id) => Out(T(id).At.position);
    void Halt(Thing t) { for (int i = _going.Count - 1; i >= 0; i--) if (_going[i].What == t) { var g = _going[i]; _going.RemoveAt(i); g.Done(); } }
    public void Put(int id, Spot at) { if (T(id).Gone) return; Halt(T(id)); _following.RemoveAll(f => f.What == T(id)); T(id).At.position = In(at); }
    public double Turned(int id) => T(id).Turned;
    public void Turn(int id, double degrees) { var t = T(id); if (t.Gone) return; t.Turned = degrees; t.At.rotation = Quaternion.AngleAxis(-(float)degrees, Vector3.up) * t.Made; }
    public bool Shown3D(int id) => !T(id).Gone && T(id).At.gameObject.activeInHierarchy;
    bool ISceneView.Shown(int id) => Shown3D(id);
    public void Show(int id, bool on) { if (!T(id).Gone) T(id).At.gameObject.SetActive(on); }
    public void Clickable(int id, bool on, string label) { var t = T(id); t.Code = on; t.Label = label ?? t.Rule?.Label; }
    public void Brightens(int id, bool on) { T(id).Plain = !on; Light(T(id)); }
    public void Bright(int id, bool on) { T(id).Kept = on; Light(T(id)); }
    public void Remove(int id) { var t = T(id); if (t.Gone) return; Halt(t); foreach (var x in _things) if (x != t && x.Is(t)) { Halt(x); x.Gone = true; } t.Gone = true; if (_over != null && _over.Gone) _over = null; UnityEngine.Object.Destroy(t.At.gameObject); }
    public void Move(int id, Spot to, double seconds, double lift, Action done) { var t = T(id); if (t.Gone) { done(); return; } Halt(t); _following.RemoveAll(f => f.What == t); _going.Add(new Going { What = t, From = t.At.position, To = In(to), Since = Now, Time = (float)seconds, Lift = (float)lift, Done = done }); }
    public void Reach(int id, Spot to, double seconds, double lift, double? turn, double aside, Action done)
    {
        var t = T(id); if (t.Gone) { done(); return; } var a = ArmOf(t); var from = t.At.position - Away; for (int i = _going.Count - 1; i >= 0; i--) if (_going[i].Arm == a) { var g = _going[i]; _going.RemoveAt(i); g.Done?.Invoke(); }
        a.Grip = t; a.At = from; var at = In(to) - Away; var o = OwnerOf(a); var s = o.Out(a.Limb.Shoulder); var made = o.Way(a.Way);
        // Left to itself the hand points partly the way the arm does.
        double Angle(double x, double z) => Math.Atan2(-z, -x) * 180 / Math.PI; double by = turn ?? .6 * Math.IEEERemainder(Angle(at.x - s.X, at.z - s.Z) - Angle(made.X, made.Z), 360); by += aside;
        _going.Add(new Going { What = t, Arm = a, From = from, To = at, TurnFrom = a.Turn, TurnTo = (float)by, TipFrom = a.Tip, Speed = Now - a.Moved < .1f ? a.Speed : default, Since = Now, Time = (float)seconds, Lift = (float)lift, Done = done }); a.Speed = default;
    }
    public void Reach(int id, Func<double, StoryKit.Held> way, double seconds, double joins, Action done)
    {
        var t = T(id); if (t.Gone) { done(); return; } var a = ArmOf(t); var from = t.At.position - Away; for (int i = _going.Count - 1; i >= 0; i--) if (_going[i].Arm == a) { var g = _going[i]; _going.RemoveAt(i); g.Done?.Invoke(); }
        a.Grip = t; a.At = from; a.Speed = default; a.Moved = Now; _going.Add(new Going { What = t, Arm = a, Own = way, From = from, TurnFrom = a.Turn, TipFrom = a.Tip, Joins = (float)joins, Since = Now, Time = (float)seconds, Done = done });
    }
    /// <summary>A hand on a way of the mod's own, and how fast it goes.</summary>
    void Along(Going g)
    {
        float t = Math.Min(Now - g.Since, g.Time), k = g.Joins <= 0 ? 1 : Limb.Smooth(t / g.Joins); var a = g.Arm; StoryKit.Held h; try { h = g.Own(t); } catch (Exception e) { KitCore.RuntimeError("a way of a hand: " + e); g.Time = 0; return; }
        var at = Vector3.Lerp(g.From, In(h.Place) - Away, k); float dt = Now - a.Moved; if (dt > 1e-4f) { var by = (at - a.At) / dt; a.Speed = new(by.x, by.y, by.z); a.Moved = Now; }
        a.At = at; a.Turn = g.TurnFrom + ((float)h.Turn - g.TurnFrom) * k; a.Tip = g.TipFrom + ((float)h.Tip - g.TipFrom) * k;
    }

    public bool Pose(string movement, double seconds, double at, Action done)
    {
        var c = _glb.Clips.FirstOrDefault(x => x.Name == movement); if (c == null) return false;
        var p = new Posing { Since = Now, Time = (float)seconds, Done = done };
        foreach (var k in c.Tracks)
        {
            foreach (var o in _posing) o.Tracks.RemoveAll(x => x.track.Node == k.Node && x.track.What == k.What);   // the newest has its way
            var v = Glb.Clip.At(k, (float)(c.Length * Math.Clamp(at, 0, 1))); if (!_things[k.Node].Gone) p.Tracks.Add((k, Get(k), new Vector4(v.X, v.Y, v.Z, v.W)));
        }
        _posing.Add(p); return true;
    }

    public void Follow(int id, int other, bool upright)
    {
        var t = T(id); _following.RemoveAll(f => f.What == t); if (other < 0 || t.Gone || T(other).Gone) return; Halt(t); var o = T(other).At; var back = Quaternion.Inverse(o.rotation);
        _following.Add(new Following { What = t, Of = T(other), At = back * (t.At.position - o.position), Turn = back * t.At.rotation, Upright = upright });
    }

    public double Height(int id)
    {
        var t = T(id); float top = t.At.position.y; foreach (var o in _things) if (!o.Gone && o.Is(t)) foreach (var s in o.Shapes) top = Math.Max(top, s.Draw.bounds.max.y); return top - t.At.position.y;
    }

    public void After(double seconds, Action done) => _later.Add((Now + (float)seconds, done));

    public int Copy(int id, string name)
    {
        var from = T(id); if (from.Gone) return -1; if (_held.Any(h => h.Of.Is(from))) throw new ArgumentException($"\"{from.Name}\" is moved by bones, so it can't be copied");
        Thing One(Thing f, Thing up)
        {
            var t = new Thing { Id = _things.Count, Name = up == null ? name : f.Name, Up = up, Made = f.Made, Turned = f.Turned, At = new GameObject(up == null ? name : f.Name) { layer = Layer }.transform }; _things.Add(t);
            t.At.SetParent(up == null ? _root.transform : up.At, false);
            if (up == null) { t.At.position = f.At.position; t.At.rotation = f.At.rotation; t.At.localScale = f.At.lossyScale; } else { t.At.localPosition = f.At.localPosition; t.At.localRotation = f.At.localRotation; t.At.localScale = f.At.localScale; }
            if (up != null) t.At.gameObject.SetActive(f.At.gameObject.activeSelf);
            foreach (var s in f.Shapes) { var mat = s.Mat; if (s.Own && s.Of.Glow == N.Vector3.Zero) { mat = new Material(mat); _made.Add(mat); mat.SetColor("_Base_Colour", Tint(s.Of)); } Shape(t, s.Part, s.At.GetComponent<MeshFilter>().sharedMesh, mat, s.Of).Own = s.Own; }
            foreach (var c in _things.Where(x => x.Up == f && !x.Gone).ToArray()) One(c, t);
            return t;
        }
        return One(from, null).Id;
    }

    public int Disc(Spot at, double radius, string colour, double hole)
    {
        var h = (colour ?? "").TrimStart('#'); if (h.Length is not (6 or 8) || !uint.TryParse(h, System.Globalization.NumberStyles.HexNumber, null, out var c)) throw new ArgumentException($"\"{colour}\" is not a colour like \"#ffcc66\" or \"#ffcc6680\"");
        if (h.Length == 6) c = c << 8 | 255;
        const int n = 48; var pts = new Vector3[n * 2]; var tri = new int[n * 6];
        for (int i = 0; i < n; i++)
        {
            float a = i * 2 * MathF.PI / n, x = MathF.Cos(a), z = MathF.Sin(a); pts[i * 2] = new Vector3(x, 0, z); pts[i * 2 + 1] = new Vector3(x * (float)hole, 0, z * (float)hole);
            int o = i * 2, q = (i + 1) % n * 2; (tri[i * 6], tri[i * 6 + 1], tri[i * 6 + 2], tri[i * 6 + 3], tri[i * 6 + 4], tri[i * 6 + 5]) = (o, o + 1, q, q, o + 1, q + 1);
        }
        var me = new Mesh { name = "disc" }; _made.Add(me); me.vertices = new Il2CppStructArray<Vector3>(pts); me.triangles = new Il2CppStructArray<int>(tri); me.RecalculateBounds();
        var m = new Material(Glowing) { name = "disc", renderQueue = 3000 }; _made.Add(m); m.SetColor("_BaseColor", new Color32((byte)(c >> 24), (byte)(c >> 16), (byte)(c >> 8), (byte)c)); m.SetFloat("_Cull", 0);
        if ((c & 255) < 255) { m.SetFloat("_Surface", 1); m.SetFloat("_SrcBlend", 5); m.SetFloat("_DstBlend", 10); m.SetFloat("_ZWrite", 0); }
        var t = new Thing { Id = _things.Count, Name = "", Made = Quaternion.identity, At = new GameObject("disc") { layer = Layer }.transform }; _things.Add(t); t.At.SetParent(_root.transform, false); t.At.position = In(at); t.At.localScale = new Vector3((float)radius, 1, (float)radius);
        var s = Shape(t, null, me, m, Shining); s.Draw.shadowCastingMode = ShadowCastingMode.Off; s.Draw.receiveShadows = false; return t.Id;   // no part of its own: clicks go through it
    }
    // ---- sounds
    sealed class Noise { public int Id; public AudioSource From; public Action Done; public float Loud, Since, Fade = -1; }
    readonly List<Noise> _sounds = new(); int _soundIds; static AudioManager _audio;
    /// <summary>Unity keeps four buffers and mixes ahead by about three and a half of them; how long one is shows in how its
    /// clock steps. What Windows adds after that is about what a picture takes to be seen.</summary>
    public double SoundTakes => 3.5 * _buffer;
    static double _buffer = 1024 / 48000.0, _clock, _step = 1; static int _steps;
    static void Paces()
    {
        if (_steps > 60) return; double now = AudioSettings.dspTime, by = now - _clock; _clock = now; if (by <= .001 || by > .2) return; _step = Math.Min(_step, by);
        if (++_steps > 60) { _buffer = _step; Plugin.Log.Msg($"3D scenes: a sound takes {3.5 * _buffer * 1000:0} ms to be heard (buffers of {_buffer * 1000:0.0} ms)."); }
    }
    public int Sound(string key, double volume, double pitch, double wait, Action done)
    {
        var clip = AudioBridge.Clip(key); if (clip == null) return -1;
        var a = new GameObject("sound") { layer = Layer }.AddComponent<AudioSource>(); a.transform.SetParent(_root.transform, false); a.playOnAwake = false; a.spatialBlend = 0; a.loop = false; a.clip = clip; a.volume = (float)volume; a.pitch = (float)pitch;
        // Through the game's own sound effects, so the player's volume holds.
        try { if (_audio == null) _audio = UnityEngine.Object.FindObjectOfType<AudioManager>(); if (_audio != null) a.outputAudioMixerGroup = _audio.sfxAudioMixerGroup; } catch (Exception e) { Plugin.Log.Warning("3D scenes: the game's sound volume: " + e.Message); }
        if (wait > .002) a.PlayDelayed((float)wait); else a.Play(); Playtest.Cue($"sound {key}"); _sounds.Add(new Noise { Id = ++_soundIds, From = a, Done = done, Loud = (float)volume, Since = Now + (float)wait }); return _soundIds;
    }
    // The game's music, quieter while the scene is open: through its mixer, so what the player sets meanwhile still counts.
    const string MusicVolume = "MusicVolume"; UnityEngine.Audio.AudioMixer _mixer; float _musicOwn, _musicSet, _musicFrom = 1, _musicTo = 1, _musicNow = 1, _musicSince, _musicTime;
    public void Music(double volume, double seconds)
    {
        try
        {
            if (_mixer == null)
            {
                if (_audio == null) _audio = UnityEngine.Object.FindObjectOfType<AudioManager>(); _mixer = _audio?.musicAudioMixerGroup?.audioMixer;
                if (_mixer == null || !_mixer.GetFloat(MusicVolume, out _musicOwn)) { _mixer = null; Plugin.Log.Warning("3D scenes: the game's music volume was not found; it stays as it is."); return; }
                _musicSet = _musicOwn; Plugin.Log.Msg($"3D scene {Name}: the music goes to {volume:0.##} of the player's own volume ({_musicOwn:0.#} dB).");
            }
            _musicFrom = _musicNow; _musicTo = (float)volume; _musicSince = Now; _musicTime = (float)seconds;
        }
        catch (Exception e) { _mixer = null; Plugin.Log.Warning("3D scenes: the game's music volume: " + e.Message); }
    }
    void Quieter()
    {
        if (_mixer == null) return; if (_mixer.GetFloat(MusicVolume, out var is_) && Math.Abs(is_ - _musicSet) > .05f) _musicOwn = is_;   // the player moved the slider
        _musicNow = _musicTime <= 0 ? _musicTo : _musicFrom + (_musicTo - _musicFrom) * Math.Min(1, (Now - _musicSince) / _musicTime);
        _mixer.SetFloat(MusicVolume, _musicSet = Math.Max(-80, _musicOwn + 20 * MathF.Log10(Math.Max(_musicNow, 1e-4f))));
    }
    void MusicBack() { if (_mixer == null) return; try { if (_mixer.GetFloat(MusicVolume, out var is_) && Math.Abs(is_ - _musicSet) > .05f) _musicOwn = is_; _mixer.SetFloat(MusicVolume, _musicOwn); } catch (Exception e) { Plugin.Log.Warning("3D scenes: the game's music volume: " + e.Message); } _mixer = null; }
    public void Hush(int id) { var s = _sounds.Find(x => x.Id == id); if (s != null && s.Fade < 0) s.Fade = Now; }
    void Listen()
    {
        List<Action> done = null;
        Paces();
        for (int i = _sounds.Count - 1; i >= 0; i--)
        {
            var s = _sounds[i]; float k = s.Fade < 0 ? 1 : 1 - (Now - s.Fade) / .12f; if (s.Fade >= 0) s.From.volume = s.Loud * Math.Max(0, k);
            if (k > 0 && (s.From.isPlaying || Now - s.Since < .1f)) continue; UnityEngine.Object.Destroy(s.From.gameObject); _sounds.RemoveAt(i); (done ??= new()).Add(s.Done);
        }
        if (done != null) foreach (var d in done) d?.Invoke();
    }

    static readonly Glb.Material Shining = new() { Name = "disc", Glow = N.Vector3.One };

    public void Say(string text, string speaker) { _caption.text = string.IsNullOrEmpty(speaker) || text == "" ? text : $"<size=78%><color=#ffd994>{speaker}</color></size>\n{text}"; Shade(); }

    Pressable Box(string text, float width, float right, float up, bool centre)
    {
        var g = new GameObject("button") { layer = UiLayer }; g.transform.SetParent(_screen.transform, false); var r = g.AddComponent<RectTransform>();
        r.anchorMin = r.anchorMax = new Vector2(centre ? .5f : 1, 0); r.pivot = new Vector2(centre ? .5f : 1, 0); r.anchoredPosition = new Vector2(-right, up); r.sizeDelta = new Vector2(width, 54);
        var b = new Pressable { Box = r, Back = g.AddComponent<RawImage>() }; b.Back.raycastTarget = false;
        var line = new GameObject("line") { layer = UiLayer }; line.transform.SetParent(g.transform, false); var lr = line.AddComponent<RectTransform>(); lr.anchorMin = Vector2.zero; lr.anchorMax = new Vector2(1, 0); lr.offsetMin = Vector2.zero; lr.offsetMax = new Vector2(0, 2); var li = line.AddComponent<RawImage>(); li.color = new Color(.78f, .62f, .36f, .9f); li.raycastTarget = false;
        var w = new GameObject("words") { layer = UiLayer }; w.transform.SetParent(g.transform, false); var wr = w.AddComponent<RectTransform>(); wr.anchorMin = Vector2.zero; wr.anchorMax = Vector2.one; wr.offsetMin = new Vector2(14, 4); wr.offsetMax = new Vector2(-14, -2);
        b.Words = w.AddComponent<TextMeshProUGUI>(); if (_font != null) b.Words.font = _font; b.Words.enableAutoSizing = true; b.Words.fontSizeMax = 27; b.Words.fontSizeMin = 15; b.Words.alignment = TextAlignmentOptions.Center; b.Words.raycastTarget = false; b.Words.text = text;
        Paint(b, false); _fade.transform.SetAsLastSibling(); return b;
    }
    static void Paint(Pressable b, bool on) { if (b == null || b.Back == null) return; b.Back.color = on ? new Color(.27f, .2f, .12f, .95f) : new Color(.05f, .045f, .04f, .82f); b.Words.color = on ? new Color(1, .93f, .78f) : new Color(.95f, .86f, .68f); }
    void Clear(List<Pressable> l) { foreach (var b in l) { if (b == _on) _on = null; UnityEngine.Object.Destroy(b.Box.gameObject); } l.Clear(); }

    public void Buttons(IReadOnlyList<SceneButton> all)
    {
        Clear(_buttons); var shown = all.Where(b => b.Visible).ToList();
        for (int i = 0; i < shown.Count; i++) { var b = Box(shown[i].Text, 224, 28, 34 + (shown.Count - 1 - i) * 64, false); b.Button = shown[i]; _buttons.Add(b); }
    }

    public void Ask(string question, string[] options, Action<int> answer)
    {
        Clear(_options); _answer = answer; if (question != "") Say(question, null);
        for (int i = 0; i < options.Length; i++) { var b = Box(options[i], 560, 0, 180 + (options.Length - 1 - i) * 64, true); b.Answer = i; _options.Add(b); }
    }

    Pressable Pressed(Vector2 at) => (_answer != null ? _options : _buttons).Find(b => RectTransformUtility.RectangleContainsScreenPoint(b.Box, at, null));
    void Press(Pressable b)
    {
        if (b.Button != null) { b.Button.Press(); return; }
        var a = _answer; _answer = null; Clear(_options); a?.Invoke(b.Answer);
    }

    public void End(string result) => Close(result);

    // ---- the end
    /// <summary>Fades out and ends with this word.</summary>
    public void Close(string result) { if (_result != null || _gone) return; _result = result; _hint.text = ""; Clear(_options); Clear(_buttons); _answer = null; Fade(0, 1, 0.7f, () => { Remove(); _ended(result); }); }

    /// <summary>Takes the scene away at once and puts the game's screen back as it was.</summary>
    public void Remove()
    {
        if (_gone) return; _gone = true; _build = null; Scenes.Gone(_code); MusicBack();
        foreach (var l in _dimmed) if (l != null) l.enabled = true;
        if (_set) { RenderSettings.ambientMode = _was.mode; RenderSettings.ambientLight = _was.light; RenderSettings.fog = _was.fog; RenderSettings.reflectionIntensity = _was.reflections; }
        if (_shadowsWere >= 0 && GraphicsSettings.currentRenderPipeline?.TryCast<UniversalRenderPipelineAsset>() is { } urp)
        {
            urp.shadowDistance = _shadowsWere; if (_shadowsGame is { } g) { urp.m_AdditionalLightsShadowmapResolution = g.atlas; urp.m_AdditionalLightsShadowResolutionTierHigh = g.each; urp.m_AdditionalLightsPerObjectLimit = g.lights; urp.m_SoftShadowQuality = g.soft; _shadowsGame = null; }
        }
        if (_cam != null) _cam.targetTexture = null; if (_picture != null) { _picture.Release(); UnityEngine.Object.Destroy(_picture); }
        UnityEngine.Object.Destroy(_root); UnityEngine.Object.Destroy(_screen);
        foreach (var o in _made) if (o != null) UnityEngine.Object.Destroy(o);
        _made.Clear(); _things.Clear(); _going.Clear(); _held.Clear(); _arms.Clear(); _posing.Clear(); _following.Clear(); _later.Clear(); _sounds.Clear(); _buttons.Clear(); _options.Clear();
    }

    // ---- for the playtest
    /// <summary>A point of the screen where a click reaches this object, the most central one, or null.</summary>
    public Vector2? PointOn(string name)
    {
        var b = _options.Concat(_answer == null ? _buttons : new()).FirstOrDefault(x => x.Words.text == name); if (b != null) { var c = b.Box.TransformPoint(b.Box.rect.center); return new Vector2(c.x, c.y); }
        var want = _things.Find(t => t.Name == name && !t.Gone); if (want == null) return null;
        // Only where the object is on the screen: looking everywhere takes seconds.
        float l = Screen.width, r = 0, lo = Screen.height, hi = 0;
        foreach (var s in _things.Where(t => !t.Gone && t.Is(want)).SelectMany(t => t.Shapes)) for (int i = 0; i < 8; i++)
            { var b8 = s.Draw.bounds; var q = _cam.WorldToScreenPoint(new Vector3((i & 1) == 0 ? b8.min.x : b8.max.x, (i & 2) == 0 ? b8.min.y : b8.max.y, (i & 4) == 0 ? b8.min.z : b8.max.z)); if (q.z <= 0) continue; l = Math.Min(l, q.x); r = Math.Max(r, q.x); lo = Math.Min(lo, q.y); hi = Math.Max(hi, q.y); }
        l = Math.Max(l, 1); lo = Math.Max(lo, 1); r = Math.Min(r, Screen.width - 1); hi = Math.Min(hi, Screen.height - 1); if (l >= r || lo >= hi) return null;
        var hits = new List<Vector2>(); for (int y = 1; y < 24; y++) for (int x = 1; x < 24; x++) { var p = new Vector2(l + (r - l) * x / 24f, lo + (hi - lo) * y / 24f); if (Under(p, out _) is { } t && t.Name == name) hits.Add(p); }
        if (hits.Count == 0) return null; float mx = hits.Average(p => p.x), my = hits.Average(p => p.y);
        return hits.OrderBy(p => (p.x - mx) * (p.x - mx) + (p.y - my) * (p.y - my)).First();
    }
    /// <summary>Where a place of the scene is on the screen.</summary>
    public Vector2 PointAt(Spot at) { var p = _cam.WorldToScreenPoint(In(at)); return new Vector2(p.x, p.y); }
    public string OverName => _over?.Name ?? _on?.Words.text;
}
