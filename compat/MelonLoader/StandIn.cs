using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Reflection;
using StoryKit.Foreign;

[assembly: ForeignLoader("melonloader", typeof(MelonLoader.StandIn))]

namespace MelonLoader;

/// <summary>
/// Runs MelonLoader mods on the Story Kit, in MelonLoader's order: plugins' early callbacks, then every melon by
/// priority is registered (its IL2CPP types, its Harmony patches unless HarmonyDontPatchAll, OnEarlyInitializeMelon,
/// OnInitializeMelon), then preferences are saved; OnLateInitializeMelon on the first frame; the update, GUI and scene
/// callbacks every frame; OnApplicationQuit and OnDeinitializeMelon at quit. Every call goes through the mod's fence.
/// </summary>
public sealed class StandIn : IForeignLoader
{
    static StandIn _current;
    static readonly List<MelonBase> Live = new();
    static readonly Dictionary<Assembly, Fence> Fences = new();
    static readonly List<ForeignStatus> StatusList = new();
    static readonly Dictionary<MelonBase, ForeignStatus> StatusOf = new();
    static bool _lateStarted;
    bool _wantsGui;

    public string Name => $"MelonLoader {BuildInfo.Version} (Story Kit stand-in)";
    public IReadOnlyList<ForeignStatus> Status => StatusList;
    public bool WantsGui => _wantsGui;

    static IForeignLog Log => ForeignHost.Log("MelonLoader");

    /// <summary>Called again for a mod the player switches on later: only the new melons are started, and the events that
    /// come once in a game (OnPreInitialization and the like) aren't raised a second time for the others.</summary>
    public void Start(IReadOnlyList<ForeignModule> modules)
    {
        bool first = _current == null;
        _current = this;
        if (first) MelonPreferences.Load();
        var made = new List<MelonBase>();
        foreach (var m in modules)
        {
            var ma = MelonAssembly.Of(m.Assembly);
            made.AddRange(Create(ma, m));
        }
        made = made.OrderBy(x => x.Priority).ToList();
        var plugins = made.OfType<MelonPlugin>().ToList();
        var mods = made.OfType<MelonMod>().ToList();

        // Plugins: MelonLoader calls these before the game starts; here they all happen at once, before the mods.
        foreach (var p in plugins)
        {
            Call(p, nameof(MelonPlugin.OnPreInitialization), p.OnPreInitialization, true);
            Call(p, nameof(MelonPlugin.OnApplicationEarlyStart), p.OnApplicationEarlyStart, true);
        }
        if (first) MelonEvents.OnPreInitialization.Invoke();
        if (first) MelonEvents.OnApplicationEarlyStart.Invoke();
        foreach (var p in plugins) Call(p, nameof(MelonPlugin.OnPreModsLoaded), p.OnPreModsLoaded, true);
        if (first) MelonEvents.OnPreModsLoaded.Invoke();
        foreach (var p in plugins) Call(p, nameof(MelonPlugin.OnApplicationStarted), p.OnApplicationStarted, true);
        foreach (var m in made) Call(m, nameof(MelonBase.OnPreSupportModule), m.OnPreSupportModule, true);
        if (first) MelonEvents.OnPreSupportModule.Invoke();

        foreach (var m in plugins.Cast<MelonBase>().Concat(mods)) Start(m);
        if (first) MelonEvents.OnApplicationStart.Invoke();

        _wantsGui |= made.Any(m => Overrides(m, nameof(MelonBase.OnGUI))) || MelonEvents.OnGUI.Any;
        MelonPreferences.Save();
        int running = made.Count(m => m.Registered);
        if (made.Count > 0) Log.Msg($"{running} of {made.Count} MelonLoader mod(s) running.");
    }

    /// <summary>Makes the melons of an assembly (one per MelonInfo; MelonLoader allows one) and checks they are for this game.</summary>
    internal static List<MelonBase> Create(MelonAssembly ma, ForeignModule module = null)
    {
        var r = new List<MelonBase>();
        var asm = ma.Assembly;
        MelonInfoAttribute info;
        try { info = asm.GetCustomAttribute<MelonInfoAttribute>(); }
        catch (Exception e)
        {
            Problem(null, asm.GetName().Name, "", "", module?.Display ?? ma.Location, $"its MelonInfo couldn't be read: {Fence.Describe(e)}");
            return r;
        }
        if (info == null) return r;
        var file = module?.Display ?? ma.Location;
        var status = new ForeignStatus(info.Name, info.Version, info.Author, "MelonLoader", file);
        if (module != null) { module.Name = info.Name; module.Version = info.Version; }
        lock (StatusList) StatusList.Add(status);
        if (info.SystemType == null || !typeof(MelonBase).IsAssignableFrom(info.SystemType) || info.SystemType.IsAbstract)
        {
            Fail(status, $"its MelonInfo names {info.SystemType?.FullName ?? "no class"}, which isn't a MelonMod or MelonPlugin");
            return r;
        }

        MelonBase melon;
        try { melon = (MelonBase)Activator.CreateInstance(info.SystemType, true); }
        catch (Exception e)
        {
            Fail(status, $"it couldn't be created: {Fence.Describe(e)}");
            return r;
        }

        T Attr<T>() where T : Attribute { try { return asm.GetCustomAttribute<T>(); } catch { return null; } }
        T[] Attrs<T>() where T : Attribute { try { return asm.GetCustomAttributes<T>().ToArray(); } catch { return Array.Empty<T>(); } }

        melon.Info = info;
        melon.MelonAssembly = ma;
        melon.Priority = Attr<MelonPriorityAttribute>()?.Priority ?? 0;
        melon.Games = Attrs<MelonGameAttribute>();
        melon.SupportedProcesses = Attrs<MelonProcessAttribute>();
        melon.SupportedGameVersions = Attrs<MelonGameVersionAttribute>();
        melon.OptionalDependencies = Attr<MelonOptionalDependenciesAttribute>();
        melon.SupportedPlatforms = Attr<MelonPlatformAttribute>();
        melon.SupportedDomain = Attr<MelonPlatformDomainAttribute>();
        melon.SupportedMLVersion = Attr<VerifyLoaderVersionAttribute>();
        melon.SupportedMLBuild = Attr<VerifyLoaderBuildAttribute>();
        melon.AdditionalCredits = Attr<MelonAdditionalCreditsAttribute>();
        melon.ID = Attr<MelonIDAttribute>()?.ID;
        var color = Attr<MelonColorAttribute>();
        if (color != null) melon.ConsoleColor = color.DrawingColor;
        var authorColor = Attr<MelonAuthorColorAttribute>();
        if (authorColor != null) melon.AuthorConsoleColor = authorColor.DrawingColor;
        melon.LoggerInstance = new MelonLogger.Instance(info.Name, melon.ConsoleColor);
        melon.HarmonyInstance = new HarmonyLib.Harmony($"{asm.FullName}:{info.Name}");
        if (melon is MelonMod mod)
        {
            mod.InfoAttribute = new MelonModInfoAttribute(info.SystemType, info.Name, info.Version, info.Author, info.DownloadLink);
            mod.GameAttributes = melon.Games.Select(g => new MelonModGameAttribute(g.Developer, g.Name)).ToArray();
        }
        else if (melon is MelonPlugin plugin)
        {
            plugin.InfoAttribute = new MelonPluginInfoAttribute(info.SystemType, info.Name, info.Version, info.Author, info.DownloadLink);
            plugin.GameAttributes = melon.Games.Select(g => new MelonPluginGameAttribute(g.Developer, g.Name)).ToArray();
        }
        lock (StatusList) StatusOf[melon] = status;

        // MelonLoader refuses a mod made for another game or for Mono games; so does the stand-in, with the reason.
        var bad = melon.FindIncompatiblitiesFromContext().Where(i => i is MelonBase.Incompatibility.Game or MelonBase.Incompatibility.Domain or MelonBase.Incompatibility.ProcessName).ToArray();
        if (bad.Length > 0)
        {
            string why = string.Join("; ", bad.Select(i => i switch
            {
                MelonBase.Incompatibility.Game => $"it is for {string.Join(" or ", melon.Games.Select(g => $"{g.Developer} {g.Name}"))}",
                MelonBase.Incompatibility.Domain => "it is for Mono games, and Suzerain is an IL2CPP game",
                _ => $"it is for {string.Join(" or ", melon.SupportedProcesses.Select(p => p.EXE_Name))}",
            }));
            Fail(status, why);
            return r;
        }
        melon.Fence = FenceFor(melon);
        r.Add(melon);
        return r;
    }

    static void Problem(MelonBase m, string name, string version, string author, string file, string why)
    {
        var s = new ForeignStatus(name, version, author, "MelonLoader", file);
        lock (StatusList) StatusList.Add(s);
        Fail(s, why);
    }

    static void Fail(ForeignStatus s, string why)
    {
        s.Problem ??= why;
        Log.Error($"{s.Name} {s.Version} ({s.File}) doesn't run: {why}.");
    }

    internal static Fence FenceFor(MelonBase m)
    {
        var asm = m.GetType().Assembly;
        lock (Fences)
        {
            if (Fences.TryGetValue(asm, out var f)) return f;
            f = new Fence(m.Info?.Name ?? asm.GetName().Name, ForeignHost.Log(m.Info?.Name ?? asm.GetName().Name), asm);
            f.SwitchedOff += OnSwitchedOff;
            Fences[asm] = f;
            ForeignHost.SetFence(asm, f);
            return f;
        }
    }

    static void OnSwitchedOff(Fence f)
    {
        ForeignCoroutines.StopAll(f);
        foreach (var m in Live.ToList().Where(x => x.Fence == f))
        {
            lock (StatusList) if (StatusOf.TryGetValue(m, out var s)) s.Problem ??= "switched off: " + f.Reason;
            m.Unregister(f.Reason, true);
        }
    }

    /// <summary>Registers and starts one melon.</summary>
    static void Start(MelonBase m)
    {
        var f = m.Fence;
        if (!f.Run("registering", () =>
            {
                MelonBase.OnMelonInitializing.Invoke(m);
                RegisterTypeInIl2Cpp.RegisterAssembly(m.MelonAssembly.Assembly);
            }, true)) return;
        if (!f.Run(nameof(MelonBase.OnEarlyInitializeMelon), m.OnEarlyInitializeMelon, true)) return;
        if (!m.MelonAssembly.HarmonyDontPatchAll)
        {
            var outer = ForeignHost.Enter(f, "PatchAll");
            try { PatchAll(m); }
            finally { ForeignHost.Leave(outer); }
        }
        if (f.Off) return;
        m.Register();
        // A failure here is logged and counted, but the mod stays on, as MelonLoader keeps it: much of a mod (its
        // patches, its other callbacks) often works without the part that failed.
        f.Run(nameof(MelonBase.OnInitializeMelon), m.OnInitializeMelon);
        f.Run(nameof(MelonBase.OnApplicationStart), m.OnApplicationStart);
        if (f.Off) return;
        lock (StatusList)
            if (StatusOf.TryGetValue(m, out var s)) Log.Msg($"Started {m.MelonTypeName.ToLowerInvariant()} {s.Name} {s.Version}" + (string.IsNullOrEmpty(s.Author) ? "" : $" by {s.Author}") + $" ({s.File})" + (f.Errors > 0 ? $", with {f.Errors} error(s) above." : "."));
        if (_lateStarted) LateStart(m);
    }

    /// <summary>MelonLoader's PatchAll, class by class, so one patch whose target the game no longer has doesn't take
    /// the mod's other patches with it.</summary>
    static void PatchAll(MelonBase m)
    {
        int ok = 0, failed = 0;
        foreach (var t in ForeignHost.LoadableTypes(m.MelonAssembly.Assembly))
        {
            List<MethodInfo> patched;
            try
            {
                patched = m.HarmonyInstance.CreateClassProcessor(t).Patch();
            }
            catch (Exception e)
            {
                failed++;
                ForeignHost.UnpatchClass(t);
                m.LoggerInstance.Warning($"Harmony patch {t.FullName} couldn't be applied: {Fence.Describe(e)}");
                continue;
            }
            if (patched != null) ok += patched.Count;
        }
        if (failed > 0) Log.Warning($"{m.Info.Name}: {failed} of its Harmony patch classes couldn't be applied; the rest ({ok} method(s)) are on.");
    }

    internal static void Registered(MelonBase m)
    {
        lock (Live) if (!Live.Contains(m)) Live.Add(m);
        if (_current != null && Overrides(m, nameof(MelonBase.OnGUI))) _current._wantsGui = true;
    }

    internal static void Unregistered(MelonBase m)
    {
        lock (Live) Live.Remove(m);
    }

    static List<MelonBase> Snapshot()
    {
        lock (Live) return Live.ToList();
    }

    static bool Overrides(MelonBase m, string method)
    {
        try
        {
            var mi = m.GetType().GetMethod(method, BindingFlags.Public | BindingFlags.Instance, null, Type.EmptyTypes, null);
            return mi != null && mi.DeclaringType != typeof(MelonBase) && mi.DeclaringType != typeof(MelonMod) && mi.DeclaringType != typeof(MelonPlugin);
        }
        catch { return false; }
    }

    static void Call(MelonBase m, string where, Action a, bool fatal = false)
    {
        if (m.Fence == null) return;
        m.Fence.Run(where, a, fatal);
    }

    public void LateStart()
    {
        _lateStarted = true;
        foreach (var m in Snapshot()) LateStart(m);
        MelonEvents.OnApplicationLateStart.Invoke();
    }

    static void LateStart(MelonBase m)
    {
        Call(m, nameof(MelonBase.OnLateInitializeMelon), m.OnLateInitializeMelon);
        Call(m, nameof(MelonBase.OnApplicationLateStart), m.OnApplicationLateStart);
    }

    public void Update()
    {
        foreach (var m in Snapshot()) Call(m, nameof(MelonBase.OnUpdate), m.OnUpdate);
        MelonEvents.OnUpdate.Invoke();
    }

    public void LateUpdate()
    {
        foreach (var m in Snapshot()) Call(m, nameof(MelonBase.OnLateUpdate), m.OnLateUpdate);
        MelonEvents.OnLateUpdate.Invoke();
    }

    public void FixedUpdate()
    {
        foreach (var m in Snapshot()) Call(m, nameof(MelonBase.OnFixedUpdate), m.OnFixedUpdate);
        MelonEvents.OnFixedUpdate.Invoke();
    }

    public void Gui()
    {
        foreach (var m in Snapshot()) Call(m, nameof(MelonBase.OnGUI), m.OnGUI);
        MelonEvents.OnGUI.Invoke();
    }

    public void SceneLoaded(int buildIndex, string name)
    {
        foreach (var m in Snapshot().OfType<MelonMod>())
        {
            Call(m, nameof(MelonMod.OnSceneWasLoaded), () => m.OnSceneWasLoaded(buildIndex, name));
            Call(m, nameof(MelonMod.OnLevelWasLoaded), () => m.OnLevelWasLoaded(buildIndex));
        }
        MelonEvents.OnSceneWasLoaded.Invoke(buildIndex, name);
    }

    public void SceneInitialized(int buildIndex, string name)
    {
        foreach (var m in Snapshot().OfType<MelonMod>())
        {
            Call(m, nameof(MelonMod.OnSceneWasInitialized), () => m.OnSceneWasInitialized(buildIndex, name));
            Call(m, nameof(MelonMod.OnLevelWasInitialized), () => m.OnLevelWasInitialized(buildIndex));
        }
        MelonEvents.OnSceneWasInitialized.Invoke(buildIndex, name);
    }

    public void SceneUnloaded(int buildIndex, string name)
    {
        foreach (var m in Snapshot().OfType<MelonMod>()) Call(m, nameof(MelonMod.OnSceneWasUnloaded), () => m.OnSceneWasUnloaded(buildIndex, name));
        MelonEvents.OnSceneWasUnloaded.Invoke(buildIndex, name);
    }

    public void Quit()
    {
        var all = Snapshot();
        foreach (var m in all) Call(m, nameof(MelonBase.OnApplicationQuit), m.OnApplicationQuit);
        MelonEvents.OnApplicationQuit.Invoke();
        try { MelonPreferences.Save(); } catch (Exception e) { Log.Warning($"Saving preferences: {e.Message}"); }
        foreach (var m in all) Call(m, nameof(MelonBase.OnDeinitializeMelon), m.OnDeinitializeMelon);
        MelonEvents.OnApplicationDefiniteQuit.Invoke();
    }

    internal static void PreferencesLoaded(string path)
    {
        foreach (var m in Snapshot())
        {
            Call(m, nameof(MelonBase.OnPreferencesLoaded), m.OnPreferencesLoaded);
            Call(m, nameof(MelonBase.OnPreferencesLoaded), () => m.OnPreferencesLoaded(path));
        }
    }

    internal static void PreferencesSaved(string path)
    {
        foreach (var m in Snapshot())
        {
            Call(m, nameof(MelonBase.OnPreferencesSaved), m.OnPreferencesSaved);
            Call(m, nameof(MelonBase.OnPreferencesSaved), () => m.OnPreferencesSaved(path));
            Call(m, nameof(MelonBase.OnModSettingsApplied), m.OnModSettingsApplied);
        }
    }
}
