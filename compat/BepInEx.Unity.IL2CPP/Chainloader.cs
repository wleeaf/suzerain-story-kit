using System;
using System.Collections.Generic;
using System.Linq;
using System.Reflection;
using BepInEx.Bootstrap;
using BepInEx.Configuration;
using BepInEx.Logging;
using BepInEx.Unity.IL2CPP.Configuration;
using Il2CppInterop.Runtime.InteropTypes;
using StoryKit.Foreign;

[assembly: ForeignLoader("bepinex", typeof(BepInEx.Unity.IL2CPP.ChainloaderStandIn))]

namespace BepInEx.Unity.IL2CPP
{
    /// <summary>A BepInEx IL2CPP plugin: Load() sets it up (config, Harmony patches, components).</summary>
    public abstract class BasePlugin
    {
        protected BasePlugin()
        {
            var metadata = MetadataHelper.GetMetadata(this) ?? throw new InvalidOperationException($"{GetType().FullName} has no BepInPlugin attribute.");
            Log = Logger.CreateLogSource(metadata.Name);
            Config = new ConfigFile(Layout.ConfigFileFor(GetType().Assembly, metadata.GUID), false, metadata);
        }

        public ManualLogSource Log { get; }
        public ConfigFile Config { get; }
        public abstract void Load();
        public virtual bool Unload() => false;

        /// <summary>Adds a component (registered in IL2CPP first if needed) to the chainloader's hidden object, which
        /// lives for the whole session.</summary>
        public T AddComponent<T>() where T : Il2CppObjectBase => IL2CPPChainloader.AddUnityComponent<T>();
    }

    public class IL2CPPChainloader : BaseChainloader<BasePlugin>
    {
        public IL2CPPChainloader() { }
        public static IL2CPPChainloader Instance { get; set; }

        public event Action<PluginInfo, Assembly, BasePlugin> PluginLoad;

        public static T AddUnityComponent<T>() where T : Il2CppObjectBase
        {
            var c = AddUnityComponent(typeof(T));
            return c as T ?? c?.TryCast<T>();
        }

        public static Il2CppObjectBase AddUnityComponent(Type t)
        {
            var unity = ForeignHost.Unity ?? throw new InvalidOperationException("The game isn't ready yet.");
            return (Il2CppObjectBase)unity.AddComponent(t);
        }

        public override void Initialize(string gameExePath = null) => InitializeLoggers();
        protected override void InitializeLoggers() { }

        public override BasePlugin LoadPlugin(PluginInfo pluginInfo, Assembly pluginAssembly)
        {
            var type = pluginAssembly.GetType(pluginInfo.TypeName, true);
            var plugin = (BasePlugin)Activator.CreateInstance(type, true);
            pluginInfo.Instance = plugin;
            PluginLoad?.Invoke(pluginInfo, pluginAssembly, plugin);
            plugin.Load();
            return plugin;
        }

        internal void Loaded(PluginInfo info) => RaisePluginLoaded(info);
        internal void Done() => RaiseFinished();
    }

    /// <summary>
    /// Runs BepInEx plugins on the Story Kit as BepInEx's IL2CPP chainloader does: every BepInPlugin class found, the
    /// ones for another game left out, the rest sorted so dependencies load first, then each made and its Load() called
    /// behind its fence. BepInEx plugins have no per-frame callbacks of their own; they add components.
    /// </summary>
    public sealed class ChainloaderStandIn : IForeignLoader
    {
        readonly List<ForeignStatus> _status = new();
        static IForeignLog Log => ForeignHost.Log("BepInEx");

        public string Name => "BepInEx 6 IL2CPP (Story Kit stand-in)";
        public IReadOnlyList<ForeignStatus> Status => _status;
        public bool WantsGui => false;

        public void Start(IReadOnlyList<ForeignModule> modules)
        {
            KeyboardShortcut.RegisterConverter();
            // Called again for a plugin the player switches on later: what runs already counts as installed.
            bool first = IL2CPPChainloader.Instance == null;
            var chain = IL2CPPChainloader.Instance ??= new IL2CPPChainloader();

            var found = new List<(PluginInfo info, ForeignModule module, Type type, ForeignStatus status)>();
            foreach (var m in modules)
            {
                foreach (var t in ForeignHost.LoadableTypes(m.Assembly))
                {
                    BepInPlugin meta;
                    try
                    {
                        if (t.IsAbstract || !typeof(BasePlugin).IsAssignableFrom(t)) continue;
                        meta = MetadataHelper.GetMetadata(t);
                    }
                    catch { continue; }
                    if (meta == null) continue;
                    var info = new PluginInfo
                    {
                        Metadata = meta,
                        Processes = MetadataHelper.GetAttributes<BepInProcess>(t),
                        Dependencies = MetadataHelper.GetDependencies(t).ToList(),
                        Incompatibilities = MetadataHelper.GetAttributes<BepInIncompatibility>(t),
                        Location = m.Original,
                        TypeName = t.FullName,
                    };
                    var st = new ForeignStatus(meta.Name, meta.Version?.ToString(), null, "BepInEx", m.Display);
                    m.Name ??= meta.Name; m.Version ??= meta.Version?.ToString();
                    _status.Add(st);
                    found.Add((info, m, t, st));
                }
            }

            // Not for this game, duplicates, missing or incompatible dependencies: left out with the reason.
            var usable = new List<(PluginInfo info, ForeignModule module, Type type, ForeignStatus status)>();
            foreach (var p in found)
            {
                if (chain.Plugins.ContainsKey(p.info.Metadata.GUID)) { Skip(p.status, $"another copy of {p.info.Metadata.GUID} is running already"); continue; }
                var procs = p.info.Processes.ToList();
                if (procs.Count > 0 && !procs.Any(x => string.Equals(Bare(x.ProcessName), ForeignHost.ProcessName, StringComparison.OrdinalIgnoreCase)))
                {
                    Skip(p.status, $"it is for {string.Join(" or ", procs.Select(x => x.ProcessName))}");
                    continue;
                }
                var same = usable.FindIndex(x => x.info.Metadata.GUID == p.info.Metadata.GUID);
                if (same >= 0)
                {
                    var other = usable[same];
                    var keepNew = (p.info.Metadata.Version ?? new SemanticVersioning.Version(0, 0, 0)) > (other.info.Metadata.Version ?? new SemanticVersioning.Version(0, 0, 0));
                    var dropped = keepNew ? other : p;
                    Skip(dropped.status, $"another copy of {p.info.Metadata.GUID} is here too ({(keepNew ? p : other).status.File}); the newer one runs");
                    if (keepNew) usable[same] = p;
                    continue;
                }
                usable.Add(p);
            }

            var byGuid = usable.ToDictionary(x => x.info.Metadata.GUID);
            // Plugins that are here but don't run: what needs one of them doesn't run either.
            var notRunning = new HashSet<string>();
            var ok = new List<(PluginInfo info, ForeignModule module, Type type, ForeignStatus status)>();
            foreach (var p in usable)
            {
                string why = null;
                foreach (var d in p.info.Dependencies)
                {
                    bool hard = (d.Flags & BepInDependency.DependencyFlags.HardDependency) != 0;
                    if (!byGuid.TryGetValue(d.DependencyGUID, out var dep))
                    {
                        if (hard && !IsProvided(d.DependencyGUID) && !chain.Plugins.ContainsKey(d.DependencyGUID)) { why = $"it needs {d.DependencyGUID}, which isn't installed"; break; }
                        continue;
                    }
                    if (d.VersionRange != null && dep.info.Metadata.Version != null && !d.VersionRange.IsSatisfied(dep.info.Metadata.Version))
                    {
                        if (hard) { why = $"it needs {d.DependencyGUID} {d.VersionRange}, and {dep.info.Metadata.Version} is installed"; break; }
                    }
                }
                var clash = p.info.Incompatibilities.FirstOrDefault(i => byGuid.ContainsKey(i.IncompatibilityGUID) || chain.Plugins.ContainsKey(i.IncompatibilityGUID));
                if (why == null && clash != null) why = $"it doesn't work alongside {clash.IncompatibilityGUID}";
                if (why != null)
                {
                    chain.DependencyErrors.Add($"Could not load [{p.info}] because {why}");
                    notRunning.Add(p.info.Metadata.GUID);
                    Skip(p.status, why);
                    continue;
                }
                ok.Add(p);
            }

            List<(PluginInfo info, ForeignModule module, Type type, ForeignStatus status)> order;
            try
            {
                var okGuids = ok.ToDictionary(x => x.info.Metadata.GUID);
                order = Utility.TopologicalSort(ok, x => x.info.Dependencies
                        .Where(d => okGuids.ContainsKey(d.DependencyGUID)).Select(d => okGuids[d.DependencyGUID]))
                    .ToList();
            }
            catch (Exception e)
            {
                Log.Error($"Plugin dependencies form a loop; loading in file order. {e.Message}");
                order = ok;
            }

            foreach (var p in order)
            {
                var needs = p.info.Dependencies.FirstOrDefault(d => (d.Flags & BepInDependency.DependencyFlags.HardDependency) != 0 && notRunning.Contains(d.DependencyGUID));
                if (needs != null)
                {
                    var why = $"it needs {needs.DependencyGUID}, which is installed but isn't running (see its error above)";
                    chain.DependencyErrors.Add($"Could not load [{p.info}] because {why}");
                    notRunning.Add(p.info.Metadata.GUID);
                    Skip(p.status, why);
                    continue;
                }
                var asm = p.module.Assembly;
                var fence = ForeignHost.FenceOf(asm);
                if (fence == null)
                {
                    fence = new Fence(p.info.Metadata.Name, ForeignHost.Log(p.info.Metadata.Name), asm);
                    var st = p.status;
                    fence.SwitchedOff += f => { st.Problem ??= "switched off: " + f.Reason; ForeignCoroutines.StopAll(f); };
                    ForeignHost.SetFence(asm, fence);
                }
                chain.Plugins[p.info.Metadata.GUID] = p.info;
                bool loaded = fence.Run($"{p.info.Metadata.Name} Load", () => chain.LoadPlugin(p.info, asm));
                if (!loaded)
                {
                    // As BepInEx does: a plugin that failed isn't in the list other plugins look in.
                    notRunning.Add(p.info.Metadata.GUID);
                    chain.Plugins.Remove(p.info.Metadata.GUID);
                    p.status.Problem ??= "its Load() failed (see the error above); whatever it set up before that stays on";
                    continue;
                }
                Log.Msg($"Loaded plugin {p.info.Metadata.Name} {p.info.Metadata.Version} ({p.status.File}).");
                try { chain.Loaded(p.info); } catch { }
            }
            if (first) try { chain.Done(); } catch { }
            if (found.Count > 0) Log.Msg($"{order.Count(x => x.status.Problem == null)} of {found.Count} BepInEx plugin(s) running.");
        }

        static string Bare(string s) => s != null && s.EndsWith(".exe", StringComparison.OrdinalIgnoreCase) ? s[..^4] : s;

        /// <summary>GUIDs of things BepInEx itself would provide.</summary>
        static bool IsProvided(string guid) => guid is "BepInEx" or "com.bepinex.core";

        void Skip(ForeignStatus s, string why)
        {
            s.Problem ??= why;
            Log.Error($"{s.Name} {s.Version} ({s.File}) doesn't run: {why}.");
        }

        public void LateStart() { }
        public void Update() { }
        public void LateUpdate() { }
        public void FixedUpdate() { }
        public void Gui() { }
        public void SceneLoaded(int buildIndex, string name) { }
        public void SceneInitialized(int buildIndex, string name) { }
        public void SceneUnloaded(int buildIndex, string name) { }
        public void Quit() { }
    }
}
