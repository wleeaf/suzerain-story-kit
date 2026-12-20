using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Reflection;
using System.Runtime.CompilerServices;
using System.Text;
using BepInEx.Bootstrap;
using StoryKit.Foreign;

namespace BepInEx
{
    [AttributeUsage(AttributeTargets.Class)]
    public class BepInPlugin : Attribute
    {
        public BepInPlugin(string GUID, string Name, string Version)
        {
            this.GUID = GUID;
            this.Name = Name;
            this.Version = SemanticVersioning.Version.TryParse(Version, true, out var v) ? v : null;
        }

        public string GUID { get; protected set; }
        public string Name { get; protected set; }
        public SemanticVersioning.Version Version { get; protected set; }
    }

    [AttributeUsage(AttributeTargets.Class, AllowMultiple = true)]
    public class BepInDependency : Attribute, ICacheable
    {
        [Flags]
        public enum DependencyFlags { HardDependency = 1, SoftDependency = 2 }

        public BepInDependency(string DependencyGUID, DependencyFlags Flags = DependencyFlags.HardDependency)
        {
            this.DependencyGUID = DependencyGUID;
            this.Flags = Flags;
            VersionRange = null;
        }

        public BepInDependency(string guid, string version) : this(guid)
        {
            VersionRange = SemanticVersioning.Range.TryParse(version, true, out var r) ? r : null;
        }

        public string DependencyGUID { get; protected set; }
        public DependencyFlags Flags { get; protected set; }
        public SemanticVersioning.Range VersionRange { get; protected set; }

        void ICacheable.Save(BinaryWriter bw) { bw.Write(DependencyGUID ?? ""); bw.Write((int)Flags); bw.Write(VersionRange?.ToString() ?? ""); }
        void ICacheable.Load(BinaryReader br)
        {
            DependencyGUID = br.ReadString();
            Flags = (DependencyFlags)br.ReadInt32();
            var r = br.ReadString();
            VersionRange = r.Length == 0 ? null : SemanticVersioning.Range.Parse(r);
        }
    }

    [AttributeUsage(AttributeTargets.Class, AllowMultiple = true)]
    public class BepInIncompatibility : Attribute, ICacheable
    {
        public BepInIncompatibility(string IncompatibilityGUID) => this.IncompatibilityGUID = IncompatibilityGUID;
        public string IncompatibilityGUID { get; protected set; }
        void ICacheable.Save(BinaryWriter bw) => bw.Write(IncompatibilityGUID ?? "");
        void ICacheable.Load(BinaryReader br) => IncompatibilityGUID = br.ReadString();
    }

    [AttributeUsage(AttributeTargets.Class, AllowMultiple = true)]
    public class BepInProcess : Attribute
    {
        public BepInProcess(string ProcessName) => this.ProcessName = ProcessName;
        public string ProcessName { get; protected set; }
    }

    public static class MetadataHelper
    {
        public static BepInPlugin GetMetadata(Type pluginType) => pluginType?.GetCustomAttributes(typeof(BepInPlugin), false).OfType<BepInPlugin>().FirstOrDefault();
        public static BepInPlugin GetMetadata(object plugin) => GetMetadata(plugin?.GetType());
        public static T[] GetAttributes<T>(Type pluginType) where T : Attribute => pluginType?.GetCustomAttributes(typeof(T), true).OfType<T>().ToArray() ?? Array.Empty<T>();
        public static T[] GetAttributes<T>(Assembly assembly) where T : Attribute => assembly?.GetCustomAttributes(typeof(T)).OfType<T>().ToArray() ?? Array.Empty<T>();
        public static IEnumerable<T> GetAttributes<T>(object plugin) where T : Attribute => GetAttributes<T>(plugin?.GetType());
        public static T[] GetAttributes<T>(MemberInfo member) where T : Attribute => member?.GetCustomAttributes(typeof(T), true).OfType<T>().ToArray() ?? Array.Empty<T>();
        public static IEnumerable<BepInDependency> GetDependencies(Type plugin) => GetAttributes<BepInDependency>(plugin);
    }

    public class PluginInfo : ICacheable
    {
        public PluginInfo() { }
        public BepInPlugin Metadata { get; internal set; }
        public IEnumerable<BepInProcess> Processes { get; internal set; } = Array.Empty<BepInProcess>();
        public IEnumerable<BepInDependency> Dependencies { get; internal set; } = Array.Empty<BepInDependency>();
        public IEnumerable<BepInIncompatibility> Incompatibilities { get; internal set; } = Array.Empty<BepInIncompatibility>();
        public string Location { get; internal set; }
        public object Instance { get; internal set; }
        public string TypeName { get; internal set; }
        internal Version TargettedBepInExVersion { get; set; }
        public override string ToString() => $"{Metadata?.Name} {Metadata?.Version}";
        void ICacheable.Save(BinaryWriter bw) { bw.Write(TypeName ?? ""); bw.Write(Location ?? ""); }
        void ICacheable.Load(BinaryReader br) { TypeName = br.ReadString(); Location = br.ReadString(); }
    }

    /// <summary>
    /// BepInEx's folders, mapped onto StoryMods. A plugin unpacked as StoryMods/&lt;folder&gt;/BepInEx/plugins/... (BepInEx's
    /// own layout) has &lt;folder&gt;/BepInEx/plugins as its PluginPath; any other plugin has its StoryMods/&lt;folder&gt;. The
    /// plugin-specific paths answer for the plugin that asks.
    /// </summary>
    public static class Paths
    {
        public static SemanticVersioning.Version BepInExVersion { get; } = new(6, 0, 0, "be.storykit");
        public static SemanticVersioning.Version DisplayBepInExVersion => BepInExVersion;
        public static string ManagedPath => Path.Combine(ForeignHost.GameRoot, "KitLoader", "Interop");
        public static string GameDataPath => Path.Combine(ForeignHost.GameRoot, ForeignHost.ProcessName + "_Data");
        public static string BepInExAssemblyDirectory => Path.Combine(ForeignHost.GameRoot, "KitLoader", "Mods", "libs", "compat");
        public static string BepInExAssemblyPath => Path.Combine(BepInExAssemblyDirectory, "BepInEx.Core.dll");
        public static string BepInExRootPath { [MethodImpl(MethodImplOptions.NoInlining)] get => Layout.BepInExRoot(Assembly.GetCallingAssembly()); }
        public static string ExecutablePath => Path.Combine(ForeignHost.GameRoot, ForeignHost.ProcessName + ".exe");
        public static string GameRootPath => ForeignHost.GameRoot;
        public static string ConfigPath { [MethodImpl(MethodImplOptions.NoInlining)] get => Layout.ConfigDir(Assembly.GetCallingAssembly()); }
        public static string BepInExConfigPath => Path.Combine(Layout.SharedRoot, "config", "BepInEx.cfg");
        public static string CachePath => Path.Combine(Layout.SharedRoot, "cache");
        public static string PatcherPluginPath { [MethodImpl(MethodImplOptions.NoInlining)] get => Path.Combine(Layout.BepInExRoot(Assembly.GetCallingAssembly()), "patchers"); }
        public static string PluginPath { [MethodImpl(MethodImplOptions.NoInlining)] get => Layout.PluginDir(Assembly.GetCallingAssembly()); }
        public static string ProcessName => ForeignHost.ProcessName;
        public static string[] DllSearchPaths => new[] { ManagedPath };

        public static void SetExecutablePath(string executablePath, string bepinRootPath = null, string managedPath = null, bool gameDataRelativeToManaged = false, string[] dllSearchPath = null) { }
    }

    /// <summary>Where a plugin's folders are (see <see cref="Paths"/>).</summary>
    internal static class Layout
    {
        /// <summary>StoryMods/BepInEx: for files no one plugin owns.</summary>
        public static string SharedRoot => Path.Combine(ForeignHost.StoryMods, "BepInEx");

        /// <summary>The plugin's own BepInEx folder if it was unpacked with one, else StoryMods/BepInEx.</summary>
        public static string BepInExRoot(Assembly a)
        {
            var root = ForeignHost.ModuleOf(a)?.Root;
            if (root != null && Directory.Exists(Path.Combine(root, "BepInEx"))) return Path.Combine(root, "BepInEx");
            return SharedRoot;
        }

        public static string PluginDir(Assembly a)
        {
            var root = ForeignHost.ModuleOf(a)?.Root;
            if (root == null) return Path.Combine(SharedRoot, "plugins");
            var own = Path.Combine(root, "BepInEx", "plugins");
            return Directory.Exists(own) ? own : root;
        }

        /// <summary>Where a new .cfg of this plugin goes: its BepInEx/config if it has one, else its folder under StoryMods,
        /// else StoryMods/BepInEx/config.</summary>
        public static string ConfigDir(Assembly a)
        {
            var root = ForeignHost.ModuleOf(a)?.Root;
            if (root != null && Directory.Exists(Path.Combine(root, "BepInEx"))) return Path.Combine(root, "BepInEx", "config");
            if (root != null && !SamePath(root, ForeignHost.StoryMods)) return root;
            return Path.Combine(SharedRoot, "config");
        }

        /// <summary>The .cfg a plugin uses: an existing &lt;guid&gt;.cfg next to the plugin or in a folder above it (up to
        /// StoryMods, also in BepInEx/config there), else a new one in <see cref="ConfigDir"/>.</summary>
        public static string ConfigFileFor(Assembly a, string guid)
        {
            var name = guid + ".cfg";
            var candidates = new List<string> { Path.Combine(ConfigDir(a), name) };
            var original = ForeignHost.ModuleOf(a)?.Original;
            if (original != null)
            {
                var dir = Path.GetDirectoryName(original);
                while (dir != null)
                {
                    candidates.Add(Path.Combine(dir, name));
                    candidates.Add(Path.Combine(dir, "BepInEx", "config", name));
                    candidates.Add(Path.Combine(dir, "config", name));
                    if (SamePath(dir, ForeignHost.StoryMods) || string.IsNullOrEmpty(ForeignHost.StoryMods)) break;
                    dir = Path.GetDirectoryName(dir);
                }
            }
            candidates.Add(Path.Combine(SharedRoot, "config", name));
            return candidates.FirstOrDefault(File.Exists) ?? candidates[0];
        }

        static bool SamePath(string a, string b)
        {
            if (string.IsNullOrEmpty(a) || string.IsNullOrEmpty(b)) return false;
            return string.Equals(Path.GetFullPath(a).TrimEnd('/', '\\'), Path.GetFullPath(b).TrimEnd('/', '\\'), StringComparison.OrdinalIgnoreCase);
        }
    }

    public static class Utility
    {
        public static bool CLRSupportsDynamicAssemblies => true;
        public static Encoding UTF8NoBom { get; } = new UTF8Encoding(false);

        public static bool TryDo(Action action, out Exception exception)
        {
            try { action(); exception = null; return true; }
            catch (Exception e) { exception = e; return false; }
        }

        public static string CombinePaths(params string[] parts) => parts == null || parts.Length == 0 ? null : Path.Combine(parts);

        public static string ParentDirectory(string path, int levels = 1)
        {
            for (int i = 0; i < levels && path != null; i++) path = Path.GetDirectoryName(path);
            return path;
        }

        public static bool SafeParseBool(string input, bool defaultValue = false) => bool.TryParse(input, out var r) ? r : defaultValue;
        public static string ConvertToWWWFormat(string path) => "file://" + path;
        public static bool IsNullOrWhiteSpace(this string self) => string.IsNullOrWhiteSpace(self);

        public static IEnumerable<TNode> TopologicalSort<TNode>(IEnumerable<TNode> nodes, Func<TNode, IEnumerable<TNode>> dependencySelector)
        {
            var sorted = new List<TNode>();
            var visited = new HashSet<TNode>();
            var visiting = new HashSet<TNode>();
            void Visit(TNode n, Stack<TNode> path)
            {
                if (visited.Contains(n)) return;
                if (!visiting.Add(n)) throw new Exception("Cyclic Dependency:\r\n" + string.Join("\r\n", path.Reverse().Select(x => x.ToString())) + "\r\n" + n);
                path.Push(n);
                foreach (var d in dependencySelector(n) ?? Enumerable.Empty<TNode>()) Visit(d, path);
                path.Pop();
                visiting.Remove(n);
                visited.Add(n);
                sorted.Add(n);
            }
            foreach (var n in nodes) Visit(n, new Stack<TNode>());
            return sorted;
        }

        public static bool TryResolveDllAssembly<T>(AssemblyName assemblyName, string directory, Func<string, T> loader, out T assembly) where T : class
        {
            assembly = null;
            if (!Directory.Exists(directory)) return false;
            var file = Directory.EnumerateFiles(directory, assemblyName.Name + ".dll", SearchOption.AllDirectories).FirstOrDefault();
            if (file == null) return false;
            try { assembly = loader(file); return assembly != null; } catch { return false; }
        }

        public static bool TryResolveDllAssembly(AssemblyName assemblyName, string directory, out Assembly assembly) =>
            TryResolveDllAssembly(assemblyName, directory, p => System.Runtime.Loader.AssemblyLoadContext.Default.LoadFromAssemblyPath(Path.GetFullPath(p)), out assembly);

        public static bool TryOpenFileStream(string path, FileMode mode, out FileStream fileStream, FileAccess access = FileAccess.ReadWrite, FileShare share = FileShare.Read)
        {
            try { fileStream = new FileStream(path, mode, access, share); return true; }
            catch (IOException) { fileStream = null; return false; }
        }

        public static string HashStream(Stream stream)
        {
            using var md5 = System.Security.Cryptography.MD5.Create();
            return ByteArrayToString(md5.ComputeHash(stream));
        }

        public static string HashStrings(params string[] strings)
        {
            using var md5 = System.Security.Cryptography.MD5.Create();
            return ByteArrayToString(md5.ComputeHash(Encoding.UTF8.GetBytes(string.Concat(strings ?? Array.Empty<string>()))));
        }

        public static string ByteArrayToString(byte[] data) => string.Concat((data ?? Array.Empty<byte>()).Select(b => b.ToString("x2")));

        public static string GetCommandLineArgValue(string arg)
        {
            var args = Environment.GetCommandLineArgs();
            for (int i = 0; i < args.Length - 1; i++)
                if (args[i] == arg) return args[i + 1];
            return null;
        }

        public static bool TryParseAssemblyName(string fullName, out AssemblyName assemblyName)
        {
            try { assemblyName = new AssemblyName(fullName); return true; }
            catch { assemblyName = null; return false; }
        }

        public static IEnumerable<string> GetUniqueFilesInDirectories(IEnumerable<string> directories, string pattern = "*")
        {
            var seen = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
            foreach (var d in directories ?? Enumerable.Empty<string>())
            {
                if (!Directory.Exists(d)) continue;
                foreach (var f in Directory.EnumerateFiles(d, pattern, SearchOption.AllDirectories))
                    if (seen.Add(Path.GetFileName(f))) yield return f;
            }
        }
    }
}

namespace BepInEx.Bootstrap
{
    public interface ICacheable
    {
        void Save(BinaryWriter bw);
        void Load(BinaryReader br);
    }

    /// <summary>The base of BepInEx's chainloaders: the plugins found, in load order, and what kept some from loading.
    /// The stand-in's chainloader (IL2CPPChainloader) fills it as it starts the plugins.</summary>
    public abstract class BaseChainloader<TPlugin>
    {
        public static readonly string CurrentAssemblyName = "BepInEx";
        public static readonly Version CurrentAssemblyVersion = new(6, 0, 0, 0);

        protected BaseChainloader() { }

        protected virtual string ConsoleTitle => $"BepInEx {Paths.BepInExVersion} - {Paths.ProcessName}";
        public Dictionary<string, PluginInfo> Plugins { get; } = new();
        public List<string> DependencyErrors { get; } = new();
        public event Action<PluginInfo> PluginLoaded;
        public event Action Finished;

        public virtual void Initialize(string gameExePath = null) => InitializeLoggers();
        protected virtual void InitializeLoggers() { }
        protected virtual IList<PluginInfo> DiscoverPlugins() => new List<PluginInfo>();
        protected virtual IList<PluginInfo> ModifyLoadOrder(IList<PluginInfo> plugins) => plugins;
        public virtual void Execute() { }

        public IList<PluginInfo> LoadPlugins(params string[] pluginsPaths) => new List<PluginInfo>();
        protected IList<PluginInfo> DiscoverPluginsFrom(string path, string cacheName = "chainloader") => new List<PluginInfo>();
        protected static bool PluginTargetsWrongBepin(PluginInfo pluginInfo) => pluginInfo?.TargettedBepInExVersion is { Major: not 6 };
        public abstract TPlugin LoadPlugin(PluginInfo pluginInfo, Assembly pluginAssembly);

        protected void RaisePluginLoaded(PluginInfo info) => PluginLoaded?.Invoke(info);
        protected void RaiseFinished() => Finished?.Invoke();
    }
}
