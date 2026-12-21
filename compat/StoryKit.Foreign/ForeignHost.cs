using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Reflection;

namespace StoryKit.Foreign;

/// <summary>
/// One DLL found under StoryMods that isn't a story mod's own code: a MelonLoader mod, a BepInEx plugin or a library
/// one of them needs. The runtime finds it, retargets it to this game's interop assemblies and loads it; a stand-in
/// loader (<see cref="IForeignLoader"/>) runs it.
/// </summary>
public sealed class ForeignModule
{
    /// <summary>The file the player put under StoryMods.</summary>
    public string Original { get; set; }
    /// <summary>The file that was loaded: the retargeted copy in StoryMods/.code/foreign, or <see cref="Original"/>.</summary>
    public string Loaded { get; set; }
    /// <summary>The folder the mod was unpacked into: StoryMods/&lt;folder&gt; (for a MelonLoader layout the folder holding
    /// Mods/ and UserLibs/, for a BepInEx layout the folder holding BepInEx/), or StoryMods for a loose file.</summary>
    public string Root { get; set; }
    /// <summary>"melonloader", "bepinex" or "library".</summary>
    public string Kind { get; set; }
    public Assembly Assembly { get; set; }
    /// <summary>The mod's name and version as its loader reads them (MelonInfo, BepInPlugin); null for a library.</summary>
    public string Name { get; set; }
    public string Version { get; set; }
    /// <summary>What the game no longer has that this DLL refers to ("Il2Cpp.Foo::Bar(...)", used by "Mod.Method").</summary>
    public IReadOnlyList<string> Missing { get; set; } = Array.Empty<string>();
    /// <summary>The path relative to StoryMods, with forward slashes, for messages.</summary>
    public string Display => ForeignHost.Relative(Original);
    public override string ToString() => Display;
}

/// <summary>A mod as the load report shows it.</summary>
public sealed class ForeignStatus
{
    public string Name, Version, Author, Kind, File;
    /// <summary>Null while it runs; otherwise why it doesn't (or stopped).</summary>
    public string Problem;
    public ForeignStatus(string name, string version, string author, string kind, string file) { Name = name; Version = version; Author = author; Kind = kind; File = file; }
}

/// <summary>A stand-in loader. Named by <see cref="ForeignLoaderAttribute"/> in its assembly; the runtime makes one,
/// hands it the modules of its kind and drives it.</summary>
public interface IForeignLoader
{
    /// <summary>"MelonLoader 0.7.3 (Story Kit stand-in)".</summary>
    string Name { get; }
    /// <summary>At the moment the original loader would start its mods (KitLoader's OnInitialize: the first scene is
    /// active), with the modules of this loader's kind in load order. Libraries are loaded on demand, not passed.</summary>
    void Start(IReadOnlyList<ForeignModule> modules);
    /// <summary>The first frame.</summary>
    void LateStart();
    void Update();
    void LateUpdate();
    void FixedUpdate();
    /// <summary>Unity's OnGUI; only called while <see cref="WantsGui"/>.</summary>
    void Gui();
    bool WantsGui { get; }
    void SceneLoaded(int buildIndex, string name);
    void SceneInitialized(int buildIndex, string name);
    void SceneUnloaded(int buildIndex, string name);
    void Quit();
    IReadOnlyList<ForeignStatus> Status { get; }
}

/// <summary>Names the <see cref="IForeignLoader"/> of a stand-in assembly and the kind of module it runs.</summary>
[AttributeUsage(AttributeTargets.Assembly, AllowMultiple = true)]
public sealed class ForeignLoaderAttribute : Attribute
{
    public string Kind { get; }
    public Type LoaderType { get; }
    public ForeignLoaderAttribute(string kind, Type loaderType) { Kind = kind; LoaderType = loaderType; }
}

public interface IForeignLog
{
    void Msg(string message);
    void Warning(string message);
    void Error(string message);
}

/// <summary>What only the game side can do (the runtime implements it against the game's interop assemblies).</summary>
public interface IForeignUnity
{
    /// <summary>Registers a managed class in IL2CPP once (Il2CppInterop's ClassInjector), with extra interfaces.</summary>
    void RegisterType(Type type, Type[] interfaces, bool logSuccess);
    /// <summary>Adds a component of an IL2CPP-registered type (registered first if needed) to the kit's hidden,
    /// scene-independent object, as BepInEx's chainloader does. Returns the component (an Il2CppObjectBase).</summary>
    object AddComponent(Type type);
    /// <summary>What a coroutine that yielded this value waits for.</summary>
    CoroutineWait Classify(object yielded);
    /// <summary>Unity's scaled time (Time.time).</summary>
    float Time { get; }
    /// <summary>The game's version as Application.version gives it.</summary>
    string GameVersion { get; }
}

/// <summary>The Story Kit runtime's side of the stand-ins: folders, logs and the modules found.</summary>
public static class ForeignHost
{
    /// <summary>The game folder (where Suzerain.exe is).</summary>
    public static string GameRoot { get; set; } = "";
    /// <summary>&lt;game&gt;/StoryMods.</summary>
    public static string StoryMods { get; set; } = "";
    /// <summary>The Story Kit's version.</summary>
    public static string KitVersion { get; set; } = "";
    /// <summary>The game's executable name without .exe.</summary>
    public static string ProcessName { get; set; } = "Suzerain";
    public const string GameDeveloper = "Torpor Games";
    public const string GameName = "Suzerain";

    /// <summary>A log under a name (one per mod); set by the runtime.</summary>
    public static Func<string, IForeignLog> LogFactory { get; set; }
    /// <summary>The game-side services; set by the runtime before any loader starts.</summary>
    public static IForeignUnity Unity { get; set; }

    static readonly Dictionary<Assembly, ForeignModule> ByAssembly = new();
    static readonly List<ForeignModule> All = new();
    static readonly Dictionary<Assembly, Fence> Fences = new();

    public static IReadOnlyList<ForeignModule> Modules => All;

    static readonly List<string> NativeDirs = new();
    /// <summary>Extra folders native DLLs are looked up in (MelonUtils.AddNativeDLLDirectory).</summary>
    public static IReadOnlyList<string> NativeDirectories { get { lock (NativeDirs) return NativeDirs.ToArray(); } }
    public static void AddNativeDirectory(string path)
    {
        if (string.IsNullOrEmpty(path)) return;
        lock (NativeDirs) if (!NativeDirs.Contains(path)) NativeDirs.Add(path);
    }

    public static IForeignLog Log(string name) => LogFactory?.Invoke(name) ?? ConsoleLog.For(name);

    /// <summary>From the runtime: a module has been loaded.</summary>
    public static void Register(ForeignModule m)
    {
        if (m?.Assembly == null) return;
        lock (All)
        {
            ByAssembly[m.Assembly] = m;
            if (!All.Contains(m)) All.Add(m);
        }
    }

    public static ForeignModule ModuleOf(Assembly a)
    {
        if (a == null) return null;
        lock (All) return ByAssembly.TryGetValue(a, out var m) ? m : null;
    }

    /// <summary>The fence of the mod an assembly belongs to (a loader sets one per mod assembly), or null.</summary>
    public static Fence FenceOf(Assembly a)
    {
        if (a == null) return null;
        lock (Fences) return Fences.TryGetValue(a, out var f) ? f : null;
    }

    [ThreadStatic] static ForeignContext _current;
    [ThreadStatic] static string _currentWhere;

    /// <summary>The foreign mod whose callback is running on this thread (a lifecycle callback, Load, a coroutine
    /// step, an event handler), or null. Its <see cref="ForeignContext.Where"/> names the callback.</summary>
    public static ForeignContext Current => _current;

    /// <summary>The context of the mod an assembly belongs to, for code a mod runs outside its loader's callbacks (its
    /// Harmony patches, its Unity components): <c>ForeignHost.ContextOf(Assembly.GetCallingAssembly())</c>. Null for an
    /// assembly that isn't a foreign mod's.</summary>
    public static ForeignContext ContextOf(Assembly a)
    {
        var f = FenceOf(a);
        if (f != null) return f.Context;
        var m = ModuleOf(a);
        return m == null ? null : new ForeignContext(null, m, a);
    }

    /// <summary>From the runtime: called on the way into and out of a mod's code, to give the mod's <c>await</c>s a way
    /// back to the main thread behind its fence (StoryKit.MainThread). Enter's result goes to Leave.</summary>
    internal static Func<Fence, object> EnterAsync = null;
    internal static Action<object> LeaveAsync = null;

    /// <summary>Makes <paramref name="fence"/>'s mod the current one; returns what to hand back to <see cref="Leave"/>.
    /// The stand-in loaders do this around each call into a mod (Fence.Run does it).</summary>
    public static object Enter(Fence fence, string where)
    {
        var outer = (_current, _currentWhere, fence == null ? null : EnterAsync?.Invoke(fence));
        _current = fence?.Context;
        _currentWhere = where;
        if (_current != null) _current.Where = where;
        return outer;
    }

    public static void Leave(object outer)
    {
        if (outer is not ValueTuple<ForeignContext, string, object> o) { _current = null; _currentWhere = null; return; }
        _current = o.Item1;
        _currentWhere = o.Item2;
        if (o.Item3 != null) LeaveAsync?.Invoke(o.Item3);
        if (_current != null) _current.Where = o.Item2;
    }

    /// <summary>A name made safe for a file or folder name.</summary>
    public static string SafeName(string name)
    {
        var bad = Path.GetInvalidFileNameChars();
        var chars = (name ?? "").Trim().Select(c => bad.Contains(c) || c == '/' || c == '\\' || c == ':' ? '_' : c).ToArray();
        var s = new string(chars).Trim('.', ' ');
        return s.Length == 0 ? "_" : s;
    }

    public static void SetFence(Assembly a, Fence f)
    {
        if (a == null) return;
        lock (Fences) Fences[a] = f;
    }

    /// <summary>The folder a module was unpacked into (<see cref="ForeignModule.Root"/>), or StoryMods for code that
    /// isn't a module's (the stand-ins themselves).</summary>
    public static string RootOf(Assembly a) => ModuleOf(a)?.Root ?? StoryMods;

    /// <summary>The folder of a module's DLL as the player put it (not the cache's).</summary>
    public static string DirectoryOf(Assembly a)
    {
        var m = ModuleOf(a);
        return m != null ? Path.GetDirectoryName(m.Original) : StoryMods;
    }

    public static string Relative(string path)
    {
        if (string.IsNullOrEmpty(path)) return path;
        try
        {
            if (!string.IsNullOrEmpty(StoryMods)) return "StoryMods/" + Path.GetRelativePath(StoryMods, path).Replace('\\', '/');
        }
        catch { }
        return path;
    }

    /// <summary>Takes back every Harmony patch whose patch method lives in <paramref name="a"/> (a mod switched off).
    /// Returns how many.</summary>
    public static int Unpatch(Assembly a) => a == null ? 0 : Unpatch(m => m.DeclaringType?.Assembly == a);

    /// <summary>Takes back the patches of one patch class (and its nested classes), after part of it failed to apply,
    /// so a mod doesn't run with half a patch class. (The patch that failed is taken back by <see cref="PatchGuard"/>.)</summary>
    public static int UnpatchClass(Type patchClass)
    {
        if (patchClass == null) return 0;
        bool In(Type t)
        {
            for (; t != null; t = t.DeclaringType) if (t == patchClass) return true;
            return false;
        }
        return Unpatch(m => In(m.DeclaringType));
    }

    static int Unpatch(Func<MethodInfo, bool> which)
    {
        int n = 0;
        foreach (var original in HarmonyLib.Harmony.GetAllPatchedMethods().ToList())
        {
            HarmonyLib.Patches info;
            try { info = HarmonyLib.Harmony.GetPatchInfo(original); } catch { continue; }
            if (info == null) continue;
            var mine = info.Prefixes.Concat(info.Postfixes).Concat(info.Transpilers).Concat(info.Finalizers).Concat(info.ILManipulators)
                .Where(p => p.PatchMethod != null && which(ForeignAdapters.OriginalOf(p.PatchMethod))).ToList();
            foreach (var p in mine)
            {
                try { new HarmonyLib.Harmony(p.owner).Unpatch(original, p.PatchMethod); n++; }
                catch { }
            }
        }
        return n;
    }

    /// <summary>The types of an assembly that can be loaded (a type that refers to something the game no longer has is
    /// left out instead of failing the whole list).</summary>
    public static Type[] LoadableTypes(Assembly a)
    {
        try { return a.GetTypes(); }
        catch (ReflectionTypeLoadException e) { return e.Types.Where(t => t != null).ToArray(); }
    }

    sealed class ConsoleLog : IForeignLog
    {
        readonly string _name;
        ConsoleLog(string name) => _name = name;
        public static IForeignLog For(string name) => new ConsoleLog(name);
        public void Msg(string message) => Console.WriteLine($"[{_name}] {message}");
        public void Warning(string message) => Console.WriteLine($"[{_name}] WARN {message}");
        public void Error(string message) => Console.WriteLine($"[{_name}] ERROR {message}");
    }
}

/// <summary>Where code finds its own file: <c>Assembly.Location</c> calls in a retargeted DLL are rewritten to this, so a
/// mod that reads files next to its DLL finds them in its folder under StoryMods, not in the kit's cache.</summary>
public static class ForeignPaths
{
    public static string AssemblyLocation(Assembly a)
    {
        if (a == null) throw new NullReferenceException();
        return ForeignHost.ModuleOf(a)?.Original ?? a.Location;
    }
}
