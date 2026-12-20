using System;
using System.Collections.Generic;
using System.Collections.ObjectModel;
using System.IO;
using System.Linq;
using System.Reflection;
using MelonLoader.Logging;
using StoryKit.Foreign;

namespace MelonLoader;

/// <summary>A MelonLoader mod or plugin. The stand-in loader (<see cref="StandIn"/>) makes one per MelonInfo, registers
/// it and calls its callbacks behind its fence.</summary>
public abstract class MelonBase
{
    public enum Incompatibility { MLVersion, MLBuild, Game, GameVersion, ProcessName, Domain, Platform }

    public static readonly MelonEvent<MelonBase> OnMelonRegistered = new();
    public static readonly MelonEvent<MelonBase> OnMelonUnregistered = new();
    public static readonly MelonEvent<MelonBase> OnMelonInitializing = new();

    public readonly MelonEvent OnRegister = new();
    public readonly MelonEvent OnUnregister = new();

    static readonly List<MelonBase> Registered_ = new();
    public static ReadOnlyCollection<MelonBase> RegisteredMelons { get { lock (Registered_) return Registered_.ToList().AsReadOnly(); } }

    protected MelonBase() { }

    public MelonAssembly MelonAssembly { get; internal set; }
    public int Priority { get; internal set; }
    public ColorARGB ConsoleColor { get; internal set; } = MelonLogger.DefaultMelonColor;
    public ColorARGB AuthorConsoleColor { get; internal set; } = MelonLogger.DefaultTextColor;
    public MelonInfoAttribute Info { get; internal set; }
    public MelonAdditionalCreditsAttribute AdditionalCredits { get; internal set; }
    public MelonProcessAttribute[] SupportedProcesses { get; internal set; } = Array.Empty<MelonProcessAttribute>();
    public MelonGameAttribute[] Games { get; internal set; } = Array.Empty<MelonGameAttribute>();
    public MelonGameVersionAttribute[] SupportedGameVersions { get; internal set; } = Array.Empty<MelonGameVersionAttribute>();
    public MelonOptionalDependenciesAttribute OptionalDependencies { get; internal set; }
    public MelonPlatformAttribute SupportedPlatforms { get; internal set; }
    public MelonPlatformDomainAttribute SupportedDomain { get; internal set; }
    public VerifyLoaderVersionAttribute SupportedMLVersion { get; internal set; }
    public VerifyLoaderBuildAttribute SupportedMLBuild { get; internal set; }
    public HarmonyLib.Harmony HarmonyInstance { get; internal set; }
    public MelonLogger.Instance LoggerInstance { get; internal set; }
    public string ID { get; internal set; }
    public bool Registered { get; private set; }
    public abstract string MelonTypeName { get; }

    /// <summary>The fence every call into this melon goes through.</summary>
    internal Fence Fence;

    public virtual void OnPreSupportModule() { }
    public virtual void OnUpdate() { }
    public virtual void OnFixedUpdate() { }
    public virtual void OnLateUpdate() { }
    public virtual void OnGUI() { }
    public virtual void OnApplicationQuit() { }
    public virtual void OnPreferencesSaved() { }
    public virtual void OnPreferencesSaved(string filepath) { }
    public virtual void OnPreferencesLoaded() { }
    public virtual void OnPreferencesLoaded(string filepath) { }
    public virtual void OnEarlyInitializeMelon() { }
    public virtual void OnInitializeMelon() { }
    public virtual void OnLateInitializeMelon() { }
    public virtual void OnDeinitializeMelon() { }
    [Obsolete("Override OnLateInitializeMelon instead.")] public virtual void OnApplicationLateStart() { }
    [Obsolete("Override OnInitializeMelon instead.")] public virtual void OnApplicationStart() { }
    [Obsolete("Override OnPreferencesSaved instead.")] public virtual void OnModSettingsApplied() { }

    [Obsolete] public Assembly Assembly => MelonAssembly?.Assembly;
    [Obsolete] public bool HarmonyDontPatchAll => MelonAssembly?.HarmonyDontPatchAll ?? false;
    [Obsolete] public string Hash => MelonAssembly?.Hash;
    [Obsolete] public string Location => MelonAssembly?.Location;

    public static T CreateWrapper<T>(string name, string author, string version, MelonGameAttribute[] games = null, MelonProcessAttribute[] processes = null,
        int priority = 0, ColorARGB? color = null, ColorARGB? authorColor = null, string id = null) where T : MelonBase, new()
    {
        var m = new T
        {
            Info = new MelonInfoAttribute(typeof(T), name, version, author),
            Games = games ?? Array.Empty<MelonGameAttribute>(),
            SupportedProcesses = processes ?? Array.Empty<MelonProcessAttribute>(),
            Priority = priority,
            ConsoleColor = color ?? MelonLogger.DefaultMelonColor,
            AuthorConsoleColor = authorColor ?? MelonLogger.DefaultTextColor,
            ID = id,
        };
        m.MelonAssembly = MelonAssembly.Of(typeof(T).Assembly);
        return m;
    }

    public static void RegisterSorted<T>(IEnumerable<T> melons) where T : MelonBase
    {
        if (melons == null) return;
        foreach (var m in melons.OrderBy(x => x.Priority)) m.Register();
    }

    public Incompatibility[] FindIncompatiblities(MelonGameAttribute game, string processName, string gameVersion, string mlVersion, string mlBuildHashCode,
        MelonPlatformAttribute.CompatiblePlatforms platform, MelonPlatformDomainAttribute.CompatibleDomains domain)
        => FindIncompatiblities(game, processName, gameVersion, Semver.SemVersion.TryParse(mlVersion, out var v) ? v : null, mlBuildHashCode, platform, domain);

    public Incompatibility[] FindIncompatiblities(MelonGameAttribute game, string processName, string gameVersion, Semver.SemVersion mlVersion, string mlBuildHashCode,
        MelonPlatformAttribute.CompatiblePlatforms platform, MelonPlatformDomainAttribute.CompatibleDomains domain)
    {
        var r = new List<Incompatibility>();
        if (Games.Length > 0 && !Games.Any(g => g.IsCompatible(game))) r.Add(Incompatibility.Game);
        if (SupportedGameVersions.Length > 0 && !SupportedGameVersions.Any(v => v.Universal || v.Version == gameVersion)) r.Add(Incompatibility.GameVersion);
        if (SupportedProcesses.Length > 0 && !SupportedProcesses.Any(p => p.IsCompatible(processName))) r.Add(Incompatibility.ProcessName);
        if (SupportedPlatforms != null && !SupportedPlatforms.IsCompatible(platform)) r.Add(Incompatibility.Platform);
        if (SupportedDomain != null && !SupportedDomain.IsCompatible(domain)) r.Add(Incompatibility.Domain);
        if (SupportedMLVersion != null && !SupportedMLVersion.IsCompatible(mlVersion)) r.Add(Incompatibility.MLVersion);
        return r.ToArray();
    }

    public Incompatibility[] FindIncompatiblitiesFromContext() =>
        FindIncompatiblities(MelonUtils.CurrentGameAttribute, ForeignHost.ProcessName, MelonUtils.GameVersion, BuildInfo.VersionNumber, MelonUtils.HashCode,
            MelonUtils.CurrentPlatform, MelonUtils.CurrentDomain);

    public static void PrintIncompatibilities(Incompatibility[] incompatibilities, MelonBase melon)
    {
        if (incompatibilities == null || incompatibilities.Length == 0 || melon == null) return;
        MelonLogger.Write(1, melon.Info?.Name ?? melon.GetType().Name, $"{melon.Info?.Name} is not for this game or loader: {string.Join(", ", incompatibilities)}.");
    }

    /// <summary>Registers the melon: it joins the loop and gets its callbacks. Mods normally leave this to the loader.</summary>
    public bool Register()
    {
        if (Registered) return false;
        if (Info == null) return false;
        MelonAssembly ??= MelonAssembly.Of(GetType().Assembly);
        LoggerInstance ??= new MelonLogger.Instance(Info.Name, ConsoleColor);
        HarmonyInstance ??= new HarmonyLib.Harmony($"{MelonAssembly?.Assembly?.FullName}:{Info.Name}");
        Fence ??= StandIn.FenceFor(this);
        OnMelonInitializing.Invoke(this);
        lock (Registered_)
        {
            int i = Registered_.FindIndex(x => x.Priority > Priority);
            if (i < 0) Registered_.Add(this); else Registered_.Insert(i, this);
        }
        Registered = true;
        MelonAssembly?.Add(this);
        StandIn.Registered(this);
        OnRegister.Invoke();
        OnMelonRegistered.Invoke(this);
        return true;
    }

    public void Unregister(string reason = null, bool silent = false)
    {
        if (!Registered) return;
        Registered = false;
        lock (Registered_) Registered_.Remove(this);
        if (!silent) MelonLogger.Write(1, Info?.Name ?? "MelonLoader", $"{Info?.Name} unregistered" + (string.IsNullOrEmpty(reason) ? "." : $": {reason}"));
        Fence?.Run(nameof(OnDeinitializeMelon), OnDeinitializeMelon);
        try { HarmonyInstance?.UnpatchSelf(); } catch { }
        OnUnregister.Invoke();
        OnMelonUnregistered.Invoke(this);
        StandIn.Unregistered(this);
    }

    public static MelonBase FindMelon(string melonName, string melonAuthor)
    {
        lock (Registered_) return Registered_.FirstOrDefault(m => m.Info?.Name == melonName && m.Info?.Author == melonAuthor);
    }

    public static void ExecuteAll(LemonAction<MelonBase> func, bool unregisterOnFail = false, string unregistrationReason = null) =>
        ExecuteList(func, RegisteredMelons.ToList(), unregisterOnFail, unregistrationReason);

    public static void ExecuteList<T>(LemonAction<T> func, List<T> melons, bool unregisterOnFail = false, string unregistrationReason = null) where T : MelonBase
    {
        if (func == null || melons == null) return;
        foreach (var m in melons.ToList())
        {
            if (m == null || !m.Registered) continue;
            bool ok = m.Fence != null ? m.Fence.Run(func.Method?.Name ?? "call", () => func(m)) : TryRun(() => func(m));
            if (!ok && unregisterOnFail) m.Unregister(unregistrationReason);
        }
    }

    static bool TryRun(Action a)
    {
        try { a(); return true; } catch { return false; }
    }

    public static void SendMessageAll(string name, params object[] arguments)
    {
        foreach (var m in RegisteredMelons) m.SendMessage(name, arguments);
    }

    public object SendMessage(string name, params object[] arguments)
    {
        var method = GetType().GetMethod(name, BindingFlags.Public | BindingFlags.NonPublic | BindingFlags.Instance | BindingFlags.Static);
        if (method == null) return null;
        object result = null;
        Fence?.Run($"SendMessage {name}", () => result = method.Invoke(method.IsStatic ? null : this, arguments));
        return result;
    }

    public override string ToString() => Info?.Name ?? GetType().Name;
}

public abstract class MelonTypeBase<T> : MelonBase where T : MelonTypeBase<T>
{
    public static new ReadOnlyCollection<T> RegisteredMelons => MelonBase.RegisteredMelons.OfType<T>().ToList().AsReadOnly();
    public static string TypeName { get; protected internal set; } = typeof(T) == typeof(MelonPlugin) ? "Plugin" : "Mod";
    public override string MelonTypeName => TypeName;
    protected MelonTypeBase() { }

    public static void ExecuteAll(LemonAction<T> func, bool unregisterOnFail = false, string unregistrationReason = null) =>
        ExecuteList(func, RegisteredMelons.ToList(), unregisterOnFail, unregistrationReason);
}

public abstract class MelonMod : MelonTypeBase<MelonMod>
{
    static MelonMod() => TypeName = "Mod";
    protected MelonMod() { }
    public virtual void OnSceneWasLoaded(int buildIndex, string sceneName) { }
    public virtual void OnSceneWasInitialized(int buildIndex, string sceneName) { }
    public virtual void OnSceneWasUnloaded(int buildIndex, string sceneName) { }
    [Obsolete("Override OnSceneWasLoaded instead.")] public virtual void OnLevelWasLoaded(int level) { }
    [Obsolete("Override OnSceneWasInitialized instead.")] public virtual void OnLevelWasInitialized(int level) { }
    [Obsolete] public MelonModInfoAttribute InfoAttribute { get; internal set; }
    [Obsolete] public MelonModGameAttribute[] GameAttributes { get; internal set; }
}

public abstract class MelonPlugin : MelonTypeBase<MelonPlugin>
{
    static MelonPlugin() => TypeName = "Plugin";
    protected MelonPlugin() { }
    public virtual void OnPreInitialization() { }
    public virtual void OnApplicationEarlyStart() { }
    public virtual void OnPreModsLoaded() { }
    public virtual void OnApplicationStarted() { }
    [Obsolete] public MelonPluginInfoAttribute InfoAttribute { get; internal set; }
    [Obsolete] public MelonPluginGameAttribute[] GameAttributes { get; internal set; }
}

public static class Melon<T> where T : MelonBase
{
    public static T Instance => MelonBase.RegisteredMelons.OfType<T>().FirstOrDefault();
    public static MelonLogger.Instance Logger => Instance?.LoggerInstance;
}

/// <summary>An assembly that holds melons.</summary>
public sealed class MelonAssembly
{
    public static readonly MelonEvent<Assembly> OnAssemblyResolving = new();
    public readonly MelonEvent OnUnregister = new();
    public static event LemonFunc<Assembly, ResolvedMelons> CustomMelonResolvers;

    static readonly List<MelonAssembly> Loaded_ = new();
    public static ReadOnlyCollection<MelonAssembly> LoadedAssemblies { get { lock (Loaded_) return Loaded_.ToList().AsReadOnly(); } }

    readonly List<MelonBase> _melons = new();
    readonly List<RottenMelon> _rotten = new();

    MelonAssembly(Assembly assembly, string location)
    {
        Assembly = assembly;
        Location = location;
        HarmonyDontPatchAll = assembly.GetCustomAttribute<HarmonyDontPatchAllAttribute>() != null;
    }

    public bool HarmonyDontPatchAll { get; }
    public string Hash { get; private set; }
    public Assembly Assembly { get; }
    public string Location { get; }
    public ReadOnlyCollection<MelonBase> LoadedMelons { get { lock (_melons) return _melons.ToList().AsReadOnly(); } }
    public ReadOnlyCollection<RottenMelon> RottenMelons { get { lock (_rotten) return _rotten.ToList().AsReadOnly(); } }

    internal void Add(MelonBase m) { lock (_melons) if (!_melons.Contains(m)) _melons.Add(m); }
    internal void AddRotten(RottenMelon r) { lock (_rotten) _rotten.Add(r); }

    /// <summary>The MelonAssembly for an assembly (made on first use).</summary>
    internal static MelonAssembly Of(Assembly a)
    {
        if (a == null) return null;
        lock (Loaded_)
        {
            var m = Loaded_.FirstOrDefault(x => x.Assembly == a);
            if (m != null) return m;
            m = new MelonAssembly(a, ForeignHost.ModuleOf(a)?.Original ?? a.Location);
            try { if (File.Exists(m.Location)) m.Hash = MelonUtils.ComputeSimpleSHA256Hash(m.Location); } catch { }
            Loaded_.Add(m);
            return m;
        }
    }

    public static T FindMelonInstance<T>() where T : MelonBase => MelonBase.RegisteredMelons.OfType<T>().FirstOrDefault();

    public static MelonAssembly GetMelonAssemblyOfMember(MemberInfo member, object obj = null)
    {
        var a = (member as Type)?.Assembly ?? member?.DeclaringType?.Assembly ?? obj?.GetType().Assembly;
        lock (Loaded_) return Loaded_.FirstOrDefault(x => x.Assembly == a);
    }

    public static MelonAssembly LoadMelonAssembly(string path, bool loadMelons = true)
    {
        if (string.IsNullOrEmpty(path) || !File.Exists(path)) return null;
        var asm = System.Runtime.Loader.AssemblyLoadContext.Default.LoadFromAssemblyPath(Path.GetFullPath(path));
        return LoadMelonAssembly(path, asm, loadMelons);
    }

    public static MelonAssembly LoadRawMelonAssembly(string path, byte[] assemblyData, byte[] symbolsData = null, bool loadMelons = true)
    {
        if (assemblyData == null) return null;
        var asm = System.Runtime.Loader.AssemblyLoadContext.Default.LoadFromStream(new MemoryStream(assemblyData), symbolsData == null ? null : new MemoryStream(symbolsData));
        return LoadMelonAssembly(path, asm, loadMelons);
    }

    public static MelonAssembly LoadMelonAssembly(string path, Assembly assembly, bool loadMelons = true)
    {
        var m = Of(assembly);
        if (loadMelons) m.LoadMelons();
        return m;
    }

    public void LoadMelons()
    {
        if (LoadedMelons.Count > 0) return;
        foreach (LemonFunc<Assembly, ResolvedMelons> r in CustomMelonResolvers?.GetInvocationList() ?? Array.Empty<Delegate>())
        {
            try
            {
                var res = r(Assembly);
                if (res == null) continue;
                foreach (var x in res.loadedMelons ?? Array.Empty<MelonBase>()) Add(x);
                foreach (var x in res.rottenMelons ?? Array.Empty<RottenMelon>()) AddRotten(x);
            }
            catch { }
        }
        foreach (var made in StandIn.Create(this)) Add(made);
    }

    public void UnregisterMelons(string reason = null, bool silent = false)
    {
        foreach (var m in LoadedMelons) m.Unregister(reason, silent);
        OnUnregister.Invoke();
    }
}

public sealed class RottenMelon
{
    public Assembly assembly;
    public Type type;
    public string errorMessage;
    public string exception;
    public RottenMelon(MelonAssembly assembly, string errorMessage) : this(assembly?.Assembly, errorMessage, (string)null) { }
    public RottenMelon(MelonAssembly assembly, string errorMessage, string exception) : this(assembly?.Assembly, errorMessage, exception) { }
    public RottenMelon(MelonAssembly assembly, string errorMessage, Exception exception) : this(assembly?.Assembly, errorMessage, exception?.ToString()) { }
    public RottenMelon(Type type, string errorMessage) : this(type, errorMessage, (string)null) { }
    public RottenMelon(Type type, string errorMessage, string exception) { this.type = type; assembly = type?.Assembly; this.errorMessage = errorMessage; this.exception = exception; }
    public RottenMelon(Type type, string errorMessage, Exception exception) : this(type, errorMessage, exception?.ToString()) { }
    public RottenMelon(Assembly assembly, string errorMessage) : this(assembly, errorMessage, (string)null) { }
    public RottenMelon(Assembly assembly, string errorMessage, Exception exception) : this(assembly, errorMessage, exception?.ToString()) { }
    public RottenMelon(Assembly assembly, string errorMessage, string exception) { this.assembly = assembly; this.errorMessage = errorMessage; this.exception = exception; }
}

public sealed class ResolvedMelons
{
    public MelonBase[] loadedMelons;
    public RottenMelon[] rottenMelons;
    public ResolvedMelons(MelonBase[] loadedMelons, RottenMelon[] rottenMelons) { this.loadedMelons = loadedMelons; this.rottenMelons = rottenMelons; }
}

[Obsolete] public class MelonModInfoAttribute : MelonInfoAttribute
{
    public MelonModInfoAttribute(Type type, string name, string version, string author, string downloadLink = null) : base(type, name, version, author, downloadLink) { }
    public new Type SystemType => base.SystemType;
    public new string Name => base.Name;
    public new string Version => base.Version;
    public new string Author => base.Author;
    public new string DownloadLink => base.DownloadLink;
}

[Obsolete] public class MelonPluginInfoAttribute : MelonInfoAttribute
{
    public MelonPluginInfoAttribute(Type type, string name, string version, string author, string downloadLink = null) : base(type, name, version, author, downloadLink) { }
    public new Type SystemType => base.SystemType;
    public new string Name => base.Name;
    public new string Version => base.Version;
    public new string Author => base.Author;
    public new string DownloadLink => base.DownloadLink;
}

[Obsolete] public class MelonModGameAttribute : MelonGameAttribute
{
    public MelonModGameAttribute(string developer = null, string gameName = null) : base(developer, gameName) { }
    public new string Developer => base.Developer;
    public string GameName => Name;
}

[Obsolete] public class MelonPluginGameAttribute : MelonGameAttribute
{
    public MelonPluginGameAttribute(string developer = null, string gameName = null) : base(developer, gameName) { }
    public new string Developer => base.Developer;
    public string GameName => Name;
}

[Obsolete] public class MelonModLogger : MelonLogger { public MelonModLogger() { } }

/// <summary>The old way to find the loaded melons.</summary>
public static class MelonHandler
{
    public static string PluginsDirectory => Utils.MelonEnvironment.PluginsDirectory;
    public static string ModsDirectory => Utils.MelonEnvironment.ModsDirectory;
    public static List<MelonPlugin> Plugins => MelonTypeBase<MelonPlugin>.RegisteredMelons.ToList();
    public static List<MelonMod> Mods => MelonTypeBase<MelonMod>.RegisteredMelons.ToList();
    [Obsolete] public static bool IsMelonAlreadyLoaded(string name) => MelonBase.RegisteredMelons.Any(m => m.Info?.Name == name);
    [Obsolete] public static bool IsPluginAlreadyLoaded(string name) => Plugins.Any(m => m.Info?.Name == name);
    [Obsolete] public static bool IsModAlreadyLoaded(string name) => Mods.Any(m => m.Info?.Name == name);
    [Obsolete] public static string GetMelonHash(MelonBase melonBase) => melonBase?.MelonAssembly?.Hash;
    [Obsolete] public static void LoadFromFile(string filepath, string symbolspath = null) => MelonAssembly.LoadMelonAssembly(filepath);
    [Obsolete] public static void LoadFromFile(string filelocation, bool is_plugin) => MelonAssembly.LoadMelonAssembly(filelocation);
    [Obsolete] public static void LoadFromByteArray(byte[] filedata, byte[] symbolsdata = null, string filepath = null) => MelonAssembly.LoadRawMelonAssembly(filepath, filedata, symbolsdata);
    [Obsolete] public static void LoadFromByteArray(byte[] filedata, string filelocation) => MelonAssembly.LoadRawMelonAssembly(filelocation, filedata);
    [Obsolete] public static void LoadFromByteArray(byte[] filedata, string filelocation, bool is_plugin) => MelonAssembly.LoadRawMelonAssembly(filelocation, filedata);
    [Obsolete] public static void LoadFromAssembly(Assembly asm, string filepath = null) => MelonAssembly.LoadMelonAssembly(filepath, asm);
    [Obsolete] public static void LoadFromAssembly(Assembly asm, string filelocation, bool is_plugin) => MelonAssembly.LoadMelonAssembly(filelocation, asm);
}
