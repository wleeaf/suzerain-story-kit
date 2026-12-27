using System.Reflection;
using System.Runtime.InteropServices;
using System.Runtime.Loader;
using StoryKit.Foreign;

namespace ModKit.Runtime;

/// <summary>
/// Mods made for MelonLoader or BepInEx 6, dropped into StoryMods as they ship: found (ForeignScan), retargeted to this
/// game's interop assemblies (ForeignRetarget, cached in StoryMods/.code/foreign), loaded, and run by the stand-in
/// loaders in KitLoader/Mods/libs/compat at the moment the real loaders would run them. Every call into them is
/// fenced. Nothing here runs, and nothing is loaded, when StoryMods has no such DLLs.
/// </summary>
static class ForeignMods
{
    /// <summary>Changes when the rewrite changes, so old cached copies are made again.</summary>
    const string Scheme = "foreign 3";

    static readonly List<ForeignModule> Modules = new();
    static readonly List<IForeignLoader> Loaders = new();
    static readonly Dictionary<string, string> Libraries = new(StringComparer.OrdinalIgnoreCase);
    static readonly Dictionary<string, string> Compat = new(StringComparer.OrdinalIgnoreCase);
    static readonly Dictionary<string, string> Native = new(StringComparer.OrdinalIgnoreCase);
    static readonly Dictionary<string, ForeignFile> LibraryFiles = new(StringComparer.OrdinalIgnoreCase);
    static readonly Dictionary<string, List<string>> MissingOf = new(StringComparer.OrdinalIgnoreCase);
    static readonly List<(string file, string why)> Skipped = new();
    static ForeignWorld _world;
    static ForeignRetarget _retarget;
    static string _stamp, _cache;
    static bool _started, _lateStarted;
    /// <summary>Every MelonLoader mod and BepInEx plugin found that this game can run, those switched off too.</summary>
    static readonly List<ForeignFile> Found = new();
    internal static IReadOnlyList<ForeignFile> All => Found;
    /// <summary>The mods the player switched off, by the file they put in StoryMods.</summary>
    static readonly HashSet<string> Off = new(StringComparer.OrdinalIgnoreCase);
    static IKitLog Log => Plugin.Log;

    /// <summary>Foreign mods are running (the API bridges and hooks are on for them).</summary>
    internal static bool Any => Modules.Count > 0;

    /// <summary>For the load report and the main menu: every MelonLoader mod and BepInEx plugin found.</summary>
    internal static IEnumerable<ForeignStatus> Status => Loaders.SelectMany(l => l.Status).Where(s => !Off.Any(f => ForeignScan.Rel(Plugin.ModsDir, f) == s.File || Path.GetFileName(f) == s.File))
        .Concat(Skipped.Select(s => new ForeignStatus(Path.GetFileNameWithoutExtension(s.file), "", "", "", ForeignScan.Rel(Plugin.ModsDir, s.file)) { Problem = s.why }));

    internal static IReadOnlyList<string> MissingFor(string display) => MissingOf.TryGetValue(display, out var l) ? l : Array.Empty<string>();

    /// <summary>From Plugin.Initialize: the first scene is up, which is when MelonLoader starts its mods
    /// (OnInitializeMelon); BepInEx's IL2CPP chainloader starts plugins about then too.</summary>
    /// <param name="on">Whether the player has a mod switched on; the others are found, not loaded.</param>
    public static void Begin(Func<ForeignFile, bool> on)
    {
        var game = Plugin.Host.GameRoot;
        WarnAboutRealLoaders(game);
        var notes = new List<string>();
        List<ForeignFile> files;
        try { files = ForeignScan.Find(Plugin.ModsDir, notes); }
        catch (Exception e) { Log.Error("Other loaders' mods: looking in StoryMods failed: " + e.Message); return; }
        foreach (var n in notes) Log.Warning(n);
        if (files.Count == 0) return;

        var sw = System.Diagnostics.Stopwatch.StartNew();
        ForeignHost.GameRoot = game;
        ForeignHost.StoryMods = Plugin.ModsDir;
        ForeignHost.KitVersion = Plugin.Version;
        ForeignHost.ProcessName = "Suzerain";
        _cache = Path.Combine(Plugin.ModsDir, ".code", "foreign");
        GuardPatches();

        // What this game and kit provide; a player's copy of one of those (MelonLoader.dll, 0Harmony.dll, an old
        // SuzerainModdingKit.dll) is never loaded over ours.
        var kit = Path.Combine(game, "KitLoader");
        var compatDir = Path.Combine(kit, "Mods", "libs", "compat");
        _world = new ForeignWorld();
        _world.AddDir(Path.Combine(kit, "Interop"), ForeignWorld.Kinds.Interop);
        _world.AddDir(compatDir, ForeignWorld.Kinds.Compat);
        _world.AddDir(Path.Combine(kit, "Mods", "libs"), ForeignWorld.Kinds.Compat);
        _world.AddDir(Path.Combine(kit, "core"), ForeignWorld.Kinds.Core);
        foreach (var p in (AppContext.GetData("TRUSTED_PLATFORM_ASSEMBLIES") as string ?? "").Split(Path.PathSeparator, StringSplitOptions.RemoveEmptyEntries))
            _world.AddFile(p, ForeignWorld.Kinds.Framework);
        // The stand-ins: KitLoader/Mods/libs/compat, and a stand-in shipped in KitLoader/Mods/libs (compat wins).
        foreach (var dir in new[] { Path.Combine(kit, "Mods", "libs"), compatDir })
            if (Directory.Exists(dir))
                foreach (var f in Directory.EnumerateFiles(dir, "*.dll"))
                    Compat[Path.GetFileNameWithoutExtension(f)] = f;

        var mods = new List<ForeignFile>();
        foreach (var f in files)
        {
            var rel = ForeignScan.Rel(Plugin.ModsDir, f.Path);
            switch (f.Kind)
            {
                case "native":
                    Native.TryAdd(f.Name, f.Path);
                    continue;
                case "bepinex5":
                    Skip(f.Path, "it is a BepInEx 5 plugin, made for Mono games; Suzerain is an IL2CPP game, which needs BepInEx 6 plugins");
                    continue;
                case "patcher":
                    Skip(f.Path, "it is a BepInEx patcher, which changes the game's files before it starts; the Story Kit can't run those");
                    continue;
                case "unreadable":
                    Skip(f.Path, "it couldn't be read");
                    continue;
            }
            var provider = _world.ProvidedBy(f.Name);
            if (provider != null)
            {
                Log.Msg($"{rel}: {f.Name} is {provider}; this copy isn't used.");
                continue;
            }
            if (f.Kind == "library")
            {
                if (LibraryFiles.TryGetValue(f.Name, out var had) && had.Version >= f.Version) { Log.Msg($"{rel}: {f.Name} {f.Version} is here more than once; {ForeignScan.Rel(Plugin.ModsDir, had.Path)} ({had.Version}) is used."); continue; }
                LibraryFiles[f.Name] = f;
            }
            else
            {
                var same = mods.FindIndex(m => string.Equals(m.Name, f.Name, StringComparison.OrdinalIgnoreCase));
                if (same >= 0)
                {
                    var keep = mods[same].Version >= f.Version ? mods[same] : f;
                    var drop = keep == f ? mods[same] : f;
                    Skip(drop.Path, $"{ForeignScan.Rel(Plugin.ModsDir, keep.Path)} is the same mod ({keep.Name} {keep.Version}); one copy runs");
                    mods[same] = keep;
                    continue;
                }
                mods.Add(f);
            }
            _world.AddFile(f.Path, ForeignWorld.Kinds.Library);
        }
        if (mods.Count == 0 && LibraryFiles.Count == 0) return;

        _stamp = Stamp(game, compatDir);
        AssemblyLoadContext.Default.Resolving += ResolveManaged;
        AssemblyLoadContext.Default.ResolvingUnmanagedDll += ResolveNative;

        // The libraries mods need: prepared now, loaded when first asked for.
        foreach (var lib in LibraryFiles.Values) Libraries[lib.Name] = Prepare(lib, out _);

        Found.AddRange(mods);
        foreach (var f in mods.Where(f => !on(f))) Off.Add(f.Path);
        LoadModules(mods.Where(on));

        sw.Stop(); // the kit's own hooks go on between Begin and Start: not counted
        _sw = sw;
    }

    /// <summary>Loads mods' assemblies (retargeted when needed), with the stand-ins they refer to; <see cref="StartModules"/>
    /// starts them. Returns the new modules in the order they start.</summary>
    static List<ForeignModule> LoadModules(IEnumerable<ForeignFile> files)
    {
        var fresh = new List<ForeignModule>();
        foreach (var f in files)
        {
            var rel = ForeignScan.Rel(Plugin.ModsDir, f.Path);
            var path = Prepare(f, out var missing);
            if (path == null) continue;
            Assembly asm;
            try { asm = AssemblyLoadContext.Default.LoadFromAssemblyPath(path); }
            catch (Exception e) { Skip(f.Path, $"it couldn't be loaded: {e.Message}"); continue; }
            var m = new ForeignModule { Original = f.Path, Loaded = path, Root = f.Root, Kind = f.Kind, Assembly = asm, Missing = missing };
            ForeignHost.Register(m);
            fresh.Add(m);
            if (missing.Count > 0)
            {
                MissingOf[m.Display] = missing;
                Log.Warning($"{rel} refers to {missing.Count} thing(s) this game or kit doesn't have; the parts that use them will fail (and are fenced):\n  " + string.Join("\n  ", missing.Take(12)) + (missing.Count > 12 ? $"\n  and {missing.Count - 12} more" : ""));
            }
        }
        _retarget?.Dispose();
        _retarget = null;
        if (fresh.Count == 0) return fresh;

        // The API bridges, for compat code that uses the Story Kit (a SuzerainModdingKit stand-in).
        try { CodeMods.WireApi(); } catch (Exception e) { Log.Error("Other loaders' mods: the Story Kit API: " + e.Message); }
        foreach (var m in fresh) CodeMods.Adopt(m.Assembly, m.Display, Path.GetFileNameWithoutExtension(m.Original), "", m.Root);

        // A stand-in in compat that the mods refer to and that is itself a mod (a SuzerainModdingKit stand-in) runs first.
        foreach (var name in fresh.SelectMany(m => m.Assembly.GetReferencedAssemblies()).Select(n => n.Name).Distinct(StringComparer.OrdinalIgnoreCase).ToList())
        {
            if (!Compat.TryGetValue(name, out var path) || Modules.Any(m => m.Loaded == path)) continue;
            var kind = ForeignWorld.Classify(path);
            if (kind is not ("melonloader" or "bepinex")) continue;
            try
            {
                var asm = AssemblyLoadContext.Default.LoadFromAssemblyPath(path);
                var m = new ForeignModule { Original = path, Loaded = path, Root = Plugin.ModsDir, Kind = kind, Assembly = asm };
                ForeignHost.Register(m);
                fresh.Insert(0, m);
                CodeMods.Adopt(asm, name, name, asm.GetName().Version?.ToString(3) ?? "", Plugin.ModsDir);
                Log.Msg($"{name} (the Story Kit's stand-in) runs for the mods that use it.");
            }
            catch (Exception e) { Log.Error($"{name} (the Story Kit's stand-in) couldn't be loaded: {e.Message}"); }
        }

        Modules.AddRange(fresh);
        return fresh;
    }

    // ---- Switched off and on by the player (ModSwitch) ----

    internal static ForeignModule ModuleOf(ForeignFile f) => Modules.Find(m => m.Original == f.Path);
    internal static bool IsPaused(Assembly a) => ForeignHost.FenceOf(a)?.Paused == true;

    /// <summary>Whether what the mod registers is merged as data (a Suzerain Modding Kit mod), so switching it means
    /// reading the database again.</summary>
    internal static bool HasData(ForeignFile f)
    {
        try { return ModuleOf(f) is { } m ? SmkBridge.IsSmk(m.Assembly) : ForeignWorld.References(f.Path).Contains("SuzerainModdingKit"); }
        catch { return true; }
    }

    /// <summary>Nothing of the mod runs until it is switched on again: no callbacks, coroutines, Harmony patches or
    /// components, and no Story Kit events.</summary>
    internal static void SwitchOff(ForeignFile f)
    {
        if (!Off.Add(f.Path) || ModuleOf(f) is not { } m) return;
        int patches = PatchShelf.Take(m.Assembly), components = ModComponents.Stop(m.Assembly);
        if (ForeignHost.FenceOf(m.Assembly) is { } fence) fence.Paused = true;
        CodeMods.Pause(m.Assembly, true);
        Log.Msg($"{m.Name ?? f.Name} is off ({patches} Harmony patch(es) and {components} component(s) with it).");
    }

    /// <summary>The mod goes on where it was, or is loaded and started now, as its loader would.</summary>
    internal static void SwitchOn(ForeignFile f)
    {
        if (!Off.Remove(f.Path)) return;
        if (ModuleOf(f) is { } m)
        {
            var problems = new List<string>();
            int patches = PatchShelf.PutBack(m.Assembly, problems);
            ModComponents.Go(m.Assembly);
            if (ForeignHost.FenceOf(m.Assembly) is { } fence) fence.Paused = false;
            CodeMods.Pause(m.Assembly, false);
            foreach (var why in problems) Log.Warning($"{m.Name ?? f.Name}: a Harmony patch of it couldn't be put back: {why}");
            Log.Msg($"{m.Name ?? f.Name} is on again ({patches} Harmony patch(es) put back).");
            return;
        }
        SmkBridge.Register();
        var fresh = LoadModules(new[] { f });
        Plugin.PatchCodeHooks();
        StartModules(fresh);
    }

    static bool _patchesGuarded;

    /// <summary>Before any mod can patch (a story mod's code or another loader's mod): a Harmony patch that fails, even one
    /// the mod catches itself, is taken back whole, so it can't break later patches of the same method by other mods or by
    /// the kit. Once.</summary>
    internal static void GuardPatches()
    {
        if (_patchesGuarded) return;
        _patchesGuarded = true;
        ForeignHost.LogFactory = name => new HostLog(Plugin.Host.CreateLog(name));
        if (PatchGuard.Install(out var error) && error != null) Log.Warning("Mods' Harmony patches: " + error);
        else if (error != null) Log.Warning("Mods' Harmony patches: one that fails can't be taken back (" + error + "); it may break later patches of the same method.");
    }

    static System.Diagnostics.Stopwatch _sw;
    static readonly Dictionary<string, IForeignLoader> _loaderOf = new();

    /// <summary>The loaders have started their mods: every OnInitializeMelon and BepInEx Load has run.</summary>
    internal static bool Started => _started;

    /// <summary>From the database merge (MergeBeforeParse): the mods' start must come before it, so what they register
    /// at start can be merged as data. Plugin.Initialize starts them first; this is the safety net.</summary>
    internal static void EnsureStarted()
    {
        if (_started || Modules.Count == 0) return;
        Log.Warning("Other loaders' mods: starting them at the database merge (they hadn't started yet).");
        Start();
    }

    /// <summary>From Plugin.Initialize, after the kit's own hooks are on (so a mod's patch that fails can't take a hook
    /// of the kit's with it): the loaders start their mods.</summary>
    public static void Start()
    {
        if (Modules.Count == 0 || _started) return;
        StartModules(Modules);
    }

    /// <summary>The loaders start these modules: all of them when the game starts, one that the player switches on later.</summary>
    static void StartModules(List<ForeignModule> modules)
    {
        if (modules.Count == 0) return;
        bool first = !_started;
        var sw = first ? null : new System.Diagnostics.Stopwatch();
        sw ??= _sw ?? new System.Diagnostics.Stopwatch();
        sw.Start();
        // The game side, then the loaders: BepInEx's chainloader first (it starts before MelonLoader's mods would
        // initialise in a real install), then MelonLoader.
        if (first) ForeignUnity.Install();
        var lateLoaders = new List<IForeignLoader>();
        foreach (var kind in new[] { "bepinex", "melonloader" })
        {
            var mine = modules.Where(m => m.Kind == kind).ToList();
            if (mine.Count == 0) continue;
            bool made = _loaderOf.TryGetValue(kind, out var loader);
            if (!made) loader = MakeLoader(kind);
            if (loader == null)
            {
                foreach (var m in mine) Skip(m.Original, $"the Story Kit's {kind} stand-in is missing from KitLoader/Mods/libs/compat; reinstall the Story Kit");
                continue;
            }
            if (!made) { _loaderOf[kind] = loader; Loaders.Add(loader); if (_lateStarted) lateLoaders.Add(loader); }
            try { loader.Start(mine); }
            catch (Exception e) { Log.Error($"{loader.Name} failed to start its mods: {e}"); }
        }
        _started = true;
        // A loader first needed now: its mods' late start is due as well.
        foreach (var l in lateLoaders) Call(l, "late start", l.LateStart);
        foreach (var m in modules)
        {
            var fence = ForeignHost.FenceOf(m.Assembly);
            var asm = m.Assembly;
            if (fence != null) fence.SwitchedOff += _ => CodeMods.Disown(asm);
        }
        CodeHooks.Active = true;
        if (first) ForeignUnity.FirstScene();
        var running = Status.Count(s => s.Problem == null);
        Log.Msg($"Other loaders' mods: {running} running, {Status.Count() - running} not ({sw.ElapsedMilliseconds} ms): {string.Join(", ", Status.Select(s => $"{s.Name} {s.Version}{(s.Problem == null ? "" : " (not running)")}"))}");
    }

    static void Skip(string file, string why)
    {
        Skipped.Add((file, why));
        Log.Error($"{ForeignScan.Rel(Plugin.ModsDir, file)} doesn't run: {why}.");
    }

    static IForeignLoader MakeLoader(string kind)
    {
        var asmName = kind == "melonloader" ? "MelonLoader" : "BepInEx.Unity.IL2CPP";
        if (!Compat.TryGetValue(asmName, out var path)) return null;
        var asm = AssemblyLoadContext.Default.LoadFromAssemblyPath(path);
        var attr = asm.GetCustomAttributes<ForeignLoaderAttribute>().FirstOrDefault(a => a.Kind == kind);
        return attr == null ? null : (IForeignLoader)Activator.CreateInstance(attr.LoaderType);
    }

    /// <summary>The file to load for a foreign DLL: its retargeted copy in the cache, or the original when nothing had to
    /// change. Missing references come back in <paramref name="missing"/>.</summary>
    static string Prepare(ForeignFile f, out List<string> missing)
    {
        missing = new List<string>();
        var rel = ForeignScan.Rel(Plugin.ModsDir, f.Path);
        string key;
        try { key = ForeignRetarget.CacheKey(f.Path, _stamp); }
        catch (Exception e) { Skip(f.Path, "it couldn't be read: " + e.Message); return null; }
        var baseName = Path.Combine(_cache, $"{f.Name}.{key}");
        var info = baseName + ".info";
        if (File.Exists(info))
        {
            var lines = File.ReadAllLines(info);
            missing.AddRange(lines.Where(l => l.StartsWith("missing ")).Select(l => l.Substring(8)));
            var copy = baseName + ".dll";
            if (lines.Contains("changed") && File.Exists(copy)) return copy;
            if (lines.Contains("unchanged")) return f.Path;
        }
        try
        {
            _retarget ??= new ForeignRetarget(_world);
            var sw = System.Diagnostics.Stopwatch.StartNew();
            var r = _retarget.Run(f.Path, baseName + ".dll");
            missing.AddRange(r.MissingLines());
            Directory.CreateDirectory(_cache);
            CodeCache.DropOthers(_cache, f.Name, Path.GetFileName(baseName));
            var text = new List<string> { r.Changed ? "changed" : "unchanged", "file " + rel };
            text.AddRange(r.Notes.Select(n => "note " + n));
            text.AddRange(missing.Select(m => "missing " + m));
            Files.WriteAtomic(info, string.Join("\n", text) + "\n");
            Log.Msg($"{rel}: {(r.Changed ? $"retargeted to this game ({r.Notes.Count} change(s))" : "binds as it is")} in {sw.ElapsedMilliseconds} ms.");
            return r.Changed ? baseName + ".dll" : f.Path;
        }
        catch (Exception e)
        {
            Log.Error($"{rel}: retargeting failed ({e.GetType().Name}: {e.Message}); loading it as it is.");
            return f.Path;
        }
    }

    /// <summary>What a cached rewrite depends on: the kit, its stand-ins and the game's interop assemblies.</summary>
    static string Stamp(string game, string compatDir)
    {
        var interop = Path.Combine(game, "KitLoader", "Interop");
        var parts = new List<string> { Scheme, "kit " + Plugin.Version };
        foreach (var n in new[] { "Assembly-CSharp", "Il2Cppmscorlib", "UnityEngine.CoreModule", "Il2CppSuzerain.Runtime", "Il2CppSuzerain.Data" })
            parts.Add(n + " " + ForeignWorld.Mvid(Path.Combine(interop, n + ".dll")));
        // The stand-ins (and their type maps): libs/compat and libs.
        foreach (var dir in new[] { compatDir, Path.GetDirectoryName(compatDir) })
            if (Directory.Exists(dir))
                foreach (var f in Directory.EnumerateFiles(dir, "*.dll").OrderBy(f => f, StringComparer.Ordinal))
                    parts.Add(Path.GetFileName(f) + " " + ForeignWorld.Mvid(f));
        return string.Join("\n", parts);
    }

    static Assembly ResolveManaged(AssemblyLoadContext ctx, AssemblyName name)
    {
        if (name.Name == null) return null;
        try
        {
            if (Compat.TryGetValue(name.Name, out var c)) return ctx.LoadFromAssemblyPath(c);
            if (Libraries.TryGetValue(name.Name, out var lib) && lib != null)
            {
                var asm = ctx.LoadFromAssemblyPath(lib);
                if (LibraryFiles.TryGetValue(name.Name, out var f) && ForeignHost.ModuleOf(asm) == null)
                    ForeignHost.Register(new ForeignModule { Original = f.Path, Loaded = lib, Root = f.Root, Kind = "library", Assembly = asm });
                return asm;
            }
        }
        catch (Exception e) { Log.Error($"Loading {name.Name} for another loader's mod failed: {e.Message}"); }
        return null;
    }

    /// <summary>Native DLLs a mod ships (MelonLoader's UserLibs, or next to it) are found where the mod put them.</summary>
    static IntPtr ResolveNative(Assembly asm, string name)
    {
        var bare = Path.GetFileNameWithoutExtension(name);
        var candidates = new List<string>();
        if (Native.TryGetValue(bare, out var p)) candidates.Add(p);
        var m = ForeignHost.ModuleOf(asm);
        if (m != null)
        {
            candidates.Add(Path.Combine(m.Root, "UserLibs", bare + ".dll"));
            candidates.Add(Path.Combine(Path.GetDirectoryName(m.Original)!, bare + ".dll"));
        }
        foreach (var d in ForeignHost.NativeDirectories) candidates.Add(Path.Combine(d, bare + ".dll"));
        foreach (var c in candidates)
            if (File.Exists(c) && NativeLibrary.TryLoad(c, out var h)) return h;
        return IntPtr.Zero;
    }

    /// <summary>A real MelonLoader or BepInEx in the game folder would run the same mods a second time, or fight over
    /// the game's start-up.</summary>
    static void WarnAboutRealLoaders(string game)
    {
        try
        {
            if (Directory.Exists(Path.Combine(game, "MelonLoader")))
                Log.Warning("A MelonLoader install is in the game folder (MelonLoader/). The Story Kit runs MelonLoader mods itself; remove MelonLoader (its folder, and its version.dll if the Story Kit's was replaced) so mods don't run twice.");
            if (Directory.Exists(Path.Combine(game, "BepInEx", "core")) || File.Exists(Path.Combine(game, "winhttp.dll")) || File.Exists(Path.Combine(game, "doorstop_config.ini")))
                Log.Warning("A BepInEx install is in the game folder (BepInEx/core, winhttp.dll or doorstop_config.ini). The Story Kit runs BepInEx 6 plugins itself; remove BepInEx's winhttp.dll and doorstop_config.ini so plugins don't run twice.");
        }
        catch { }
    }

    public static void LateInitialize()
    {
        if (!_started || _lateStarted) return;
        _lateStarted = true;
        foreach (var l in Loaders) Call(l, "late start", l.LateStart);
    }

    public static void Update()
    {
        if (!_started) return;
        if (!_lateStarted) LateInitialize();
        ForeignUnity.Pending();
        foreach (var l in Loaders) Call(l, "update", l.Update);
        ForeignCoroutines.Tick(ForeignCoroutines.Phase.Update);
    }

    internal static void LateUpdate()
    {
        foreach (var l in Loaders) Call(l, "late update", l.LateUpdate);
        ForeignCoroutines.Tick(ForeignCoroutines.Phase.LateUpdate);
    }

    internal static void FixedUpdate()
    {
        foreach (var l in Loaders) Call(l, "fixed update", l.FixedUpdate);
        ForeignCoroutines.Tick(ForeignCoroutines.Phase.FixedUpdate);
    }

    internal static bool WantsGui => Loaders.Any(l => l.WantsGui);

    internal static void Gui()
    {
        foreach (var l in Loaders) if (l.WantsGui) Call(l, "GUI", l.Gui);
    }

    internal static void SceneLoaded(int index, string name) { foreach (var l in Loaders) Call(l, "scene loaded", () => l.SceneLoaded(index, name)); }
    internal static void SceneInitialized(int index, string name) { foreach (var l in Loaders) Call(l, "scene initialized", () => l.SceneInitialized(index, name)); }
    internal static void SceneUnloaded(int index, string name) { foreach (var l in Loaders) Call(l, "scene unloaded", () => l.SceneUnloaded(index, name)); }

    public static void Quit()
    {
        if (!_started) return;
        foreach (var l in Loaders) Call(l, "quit", l.Quit);
    }

    static int _loaderErrors;

    /// <summary>The stand-ins fence each mod themselves; this only keeps a stand-in's own bug from reaching the game.</summary>
    static void Call(IForeignLoader l, string what, Action a)
    {
        try { a(); }
        catch (Exception e)
        {
            if (++_loaderErrors <= 20) Log.Error($"{l.Name} ({what}): {e}");
        }
    }

    sealed class HostLog : IForeignLog
    {
        readonly IKitLog _log;
        public HostLog(IKitLog log) => _log = log;
        public void Msg(string message) => _log.Msg(message);
        public void Warning(string message) => _log.Warning(message);
        public void Error(string message) => _log.Error(message);
    }
}
