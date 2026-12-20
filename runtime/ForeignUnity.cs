using Il2CppInterop.Runtime;
using Il2CppInterop.Runtime.Injection;
using Il2CppInterop.Runtime.InteropTypes;
using StoryKit.Foreign;
using UnityEngine;
using UnityEngine.SceneManagement;

namespace ModKit.Runtime;

/// <summary>
/// The game side of the stand-in loaders: a hidden object that drives LateUpdate, FixedUpdate and (when a mod wants it)
/// OnGUI, the scene events, and the IL2CPP services the stand-ins ask for (registering classes, adding components,
/// reading Unity's yield instructions for coroutines).
/// </summary>
static class ForeignUnity
{
    static GameObject _host;
    static bool _installed, _gui;
    static readonly List<(int index, string name)> Initialize = new();

    public static void Install()
    {
        if (_installed) return;
        _installed = true;
        ForeignHost.Unity = new Services();
        try
        {
            Register(typeof(ForeignDriver), Array.Empty<Type>(), false);
            Register(typeof(ForeignGuiDriver), Array.Empty<Type>(), false);
            Host();
        }
        catch (Exception e) { Plugin.Log.Error("Other loaders' mods: the update driver couldn't be set up (LateUpdate, FixedUpdate and OnGUI won't reach them): " + e.Message); }
        try
        {
            SceneManager.add_sceneLoaded(new Action<Scene, LoadSceneMode>(OnLoaded));
            SceneManager.add_sceneUnloaded(new Action<Scene>(OnUnloaded));
        }
        catch (Exception e) { Plugin.Log.Error("Other loaders' mods: scene events unavailable: " + e.Message); }
    }

    /// <summary>The scene that was up when the mods started gets its "loaded" now, as MelonLoader gives it.</summary>
    public static void FirstScene()
    {
        try
        {
            var s = SceneManager.GetActiveScene();
            OnLoaded(s, LoadSceneMode.Single);
        }
        catch (Exception e) { Plugin.Log.Warning("Other loaders' mods: the first scene: " + e.Message); }
    }

    static void OnLoaded(Scene scene, LoadSceneMode mode)
    {
        string name = scene.name;
        int index = IndexOf(name);
        ForeignMods.SceneLoaded(index, name);
        lock (Initialize) Initialize.Add((index, name));
    }

    static void OnUnloaded(Scene scene) => ForeignMods.SceneUnloaded(IndexOf(scene.name), scene.name);

    static readonly Dictionary<string, int> Indexes = new(StringComparer.Ordinal);

    /// <summary>This game's Unity build strips Scene.buildIndex: scenes are numbered in the order they first load
    /// (the first scene is 0), which keeps a mod's "same scene as before" checks working. Mods that test names, as
    /// most do, see the real names.</summary>
    static int IndexOf(string name)
    {
        name ??= "";
        if (!Indexes.TryGetValue(name, out var i)) Indexes[name] = i = Indexes.Count;
        return i;
    }

    /// <summary>Every frame from ForeignMods.Update: the scenes loaded last frame are initialised now (their objects'
    /// Start has run), and the GUI driver is added once a mod wants OnGUI.</summary>
    public static void Pending()
    {
        (int, string)[] list = null;
        lock (Initialize)
            if (Initialize.Count > 0) { list = Initialize.ToArray(); Initialize.Clear(); }
        if (list != null) foreach (var (i, n) in list) ForeignMods.SceneInitialized(i, n);
        if (!_gui && ForeignMods.WantsGui && _host != null)
        {
            _gui = true;
            try { _host.AddComponent(Il2CppType.Of<ForeignGuiDriver>()); }
            catch (Exception e) { Plugin.Log.Error("Other loaders' mods: OnGUI driver: " + e.Message); }
        }
    }

    internal static GameObject Host()
    {
        if (_host != null) return _host;
        _host = new GameObject("StoryKit Foreign");
        UnityEngine.Object.DontDestroyOnLoad(_host);
        _host.hideFlags = HideFlags.HideAndDontSave;
        _host.AddComponent(Il2CppType.Of<ForeignDriver>());
        if (_gui) _host.AddComponent(Il2CppType.Of<ForeignGuiDriver>());
        return _host;
    }

    internal static void Register(Type type, Type[] interfaces, bool log)
    {
        if (ClassInjector.IsTypeRegisteredInIl2Cpp(type)) return;
        var options = new RegisterTypeOptions { LogSuccess = log };
        if (interfaces != null && interfaces.Length > 0) options = new RegisterTypeOptions { LogSuccess = log, Interfaces = new Il2CppInterfaceCollection(interfaces) };
        ClassInjector.RegisterTypeInIl2Cpp(type, options);
    }

    internal static void Lost() => _host = null;

    sealed class Services : IForeignUnity
    {
        public void RegisterType(Type type, Type[] interfaces, bool logSuccess) => Register(type, interfaces, logSuccess);

        public object AddComponent(Type type)
        {
            if (!IsInterop(type)) Register(type, Array.Empty<Type>(), false);
            var c = Host().AddComponent(Il2CppType.From(type));
            if (c == null) return null;
            if (type.IsInstanceOfType(c)) return c;
            // The component as its own class (an injected class's managed object).
            var cast = typeof(Il2CppObjectBase).GetMethod(nameof(Il2CppObjectBase.TryCast))!.MakeGenericMethod(type);
            return cast.Invoke(c, null) ?? c;
        }

        static bool IsInterop(Type t)
        {
            var path = t.Assembly.Location;
            return !string.IsNullOrEmpty(path) && path.Replace('\\', '/').Contains("/KitLoader/Interop/", StringComparison.OrdinalIgnoreCase);
        }

        public CoroutineWait Classify(object yielded)
        {
            if (yielded is not Il2CppObjectBase o) return CoroutineWait.NextFrame;
            var w = o.TryCast<WaitForSeconds>();
            if (w != null) return CoroutineWait.For(w.m_Seconds);
            if (o.TryCast<WaitForEndOfFrame>() != null) return CoroutineWait.EndOfFrame;
            if (o.TryCast<WaitForFixedUpdate>() != null) return CoroutineWait.FixedUpdate;
            var op = o.TryCast<AsyncOperation>();
            if (op != null) return CoroutineWait.Until(() => op.isDone);
            var custom = o.TryCast<CustomYieldInstruction>();
            if (custom != null) return CoroutineWait.Until(() => !custom.keepWaiting);
            return CoroutineWait.NextFrame;
        }

        public float Time => UnityEngine.Time.time;
        public string GameVersion => Application.version;
    }
}

/// <summary>LateUpdate and FixedUpdate for the stand-in loaders' mods.</summary>
public sealed class ForeignDriver : MonoBehaviour
{
    public ForeignDriver(IntPtr pointer) : base(pointer) { }
    void LateUpdate() => ForeignMods.LateUpdate();
    void FixedUpdate() => ForeignMods.FixedUpdate();
    void OnDestroy() => ForeignUnity.Lost();
}

/// <summary>OnGUI for mods that draw with IMGUI; added only when one does (OnGUI costs every frame).</summary>
public sealed class ForeignGuiDriver : MonoBehaviour
{
    public ForeignGuiDriver(IntPtr pointer) : base(pointer) { }
    void OnGUI() => ForeignMods.Gui();
}
