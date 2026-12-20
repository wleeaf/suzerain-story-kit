using System;
using System.Collections;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Reflection;
using System.Runtime.CompilerServices;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using StoryKit.Foreign;

namespace MelonLoader.Utils
{
    /// <summary>
    /// MelonLoader's folders, mapped onto StoryMods. A mod unpacked as StoryMods/&lt;folder&gt;/Mods/X.dll (MelonLoader's own
    /// layout) gets &lt;folder&gt; as its base, so its Mods/, Plugins/ and UserLibs/ are where it put them; UserData is
    /// shared, StoryMods/UserData, as MelonLoader shares one UserData folder.
    /// </summary>
    public static class MelonEnvironment
    {
        public static bool IsDotnetRuntime => true;
        public static bool IsMonoRuntime => false;

        /// <summary>The calling mod's base folder.</summary>
        public static string MelonBaseDirectory { [MethodImpl(MethodImplOptions.NoInlining)] get => ForeignHost.RootOf(Assembly.GetCallingAssembly()); }
        public static string GameExecutablePath => Path.Combine(GameRootDirectory, GameExecutableName + ".exe");
        public static string MelonLoaderDirectory => Path.Combine(ForeignHost.GameRoot, "KitLoader");
        public static string GameRootDirectory => ForeignHost.GameRoot;
        public static string DependenciesDirectory => Path.Combine(MelonLoaderDirectory, "core");
        public static string SupportModuleDirectory => Path.Combine(MelonLoaderDirectory, "core");
        public static string CompatibilityLayerDirectory => Path.Combine(MelonLoaderDirectory, "Mods", "libs", "compat");
        public static string Il2CppAssemblyGeneratorDirectory => Path.Combine(MelonLoaderDirectory, "gen");
        public static string ModsDirectory { [MethodImpl(MethodImplOptions.NoInlining)] get => Path.Combine(ForeignHost.RootOf(Assembly.GetCallingAssembly()), "Mods"); }
        public static string PluginsDirectory { [MethodImpl(MethodImplOptions.NoInlining)] get => Path.Combine(ForeignHost.RootOf(Assembly.GetCallingAssembly()), "Plugins"); }
        public static string UserLibsDirectory { [MethodImpl(MethodImplOptions.NoInlining)] get => Path.Combine(ForeignHost.RootOf(Assembly.GetCallingAssembly()), "UserLibs"); }
        public static string UserDataDirectory => Path.Combine(ForeignHost.StoryMods, "UserData");
        public static string MelonLoaderLogsDirectory => ForeignHost.GameRoot;
        public static string OurRuntimeDirectory => Path.Combine(MelonLoaderDirectory, "dotnet");
        public static string GameExecutableName => ForeignHost.ProcessName;
        public static string UnityGameDataDirectory => Path.Combine(GameRootDirectory, GameExecutableName + "_Data");
        public static string UnityGameManagedDirectory => Path.Combine(UnityGameDataDirectory, "Managed");
        public static string Il2CppDataDirectory => Path.Combine(UnityGameDataDirectory, "il2cpp_data");
        public static string UnityPlayerPath => Path.Combine(GameRootDirectory, "UnityPlayer.dll");
        public static string MelonManagedDirectory => Path.Combine(MelonLoaderDirectory, "core");
        public static string Il2CppAssembliesDirectory => Path.Combine(MelonLoaderDirectory, "Interop");
    }
}

namespace MelonLoader
{
    using MelonLoader.Utils;

    public static class BuildInfo
    {
        public static string Name => "MelonLoader";
        public static string Description => "MelonLoader stand-in for the Suzerain Story Kit";
        public static string Author => "Suzerain Story Kit";
        public static string Company => "Suzerain Story Kit";
        public static string Version => "0.7.3";
        public static Semver.SemVersion VersionNumber => new(0, 7, 3);
    }

    /// <summary>Coroutines stepped by the kit every frame (see <see cref="ForeignCoroutines"/>).</summary>
    public class MelonCoroutines
    {
        public MelonCoroutines() { }
        public static object Start(IEnumerator routine) => ForeignCoroutines.Start(routine);
        public static void Stop(object coroutineToken) => ForeignCoroutines.Stop(coroutineToken);
    }

    public static class MelonUtils
    {
        public static MelonPlatformAttribute.CompatiblePlatforms CurrentPlatform => MelonPlatformAttribute.CompatiblePlatforms.WINDOWS_X64;
        public static MelonPlatformDomainAttribute.CompatibleDomains CurrentDomain => MelonPlatformDomainAttribute.CompatibleDomains.IL2CPP;
        public static MelonGameAttribute CurrentGameAttribute => new(ForeignHost.GameDeveloper, ForeignHost.GameName);
        public static string HashCode => "storykit";
        public static T Clamp<T>(T value, T min, T max) where T : IComparable<T> => value.CompareTo(min) < 0 ? min : value.CompareTo(max) > 0 ? max : value;
        public static bool IsGame32Bit() => false;
        public static bool IsGameIl2Cpp() => true;
        public static bool IsOldMono() => false;
        public static bool IsUnderWineOrSteamProton() => Environment.GetEnvironmentVariable("WINEPREFIX") != null || File.Exists("Z:\\bin\\sh");
        public static PlatformID GetPlatform => Environment.OSVersion.Platform;
        public static bool IsUnix => false;
        public static bool IsWindows => true;
        public static bool IsMac => false;

        public static string BaseDirectory { [MethodImpl(MethodImplOptions.NoInlining)] get => ForeignHost.RootOf(Assembly.GetCallingAssembly()); }
        public static string GameDirectory => ForeignHost.GameRoot;
        public static string MelonLoaderDirectory => MelonEnvironment.MelonLoaderDirectory;
        public static string UserDataDirectory => MelonEnvironment.UserDataDirectory;
        public static string UserLibsDirectory { [MethodImpl(MethodImplOptions.NoInlining)] get => Path.Combine(ForeignHost.RootOf(Assembly.GetCallingAssembly()), "UserLibs"); }
        public static string GameDeveloper => ForeignHost.GameDeveloper;
        public static string GameName => ForeignHost.GameName;
        public static string GameVersion
        {
            get { try { return ForeignHost.Unity?.GameVersion ?? ""; } catch { return ""; } }
        }

        [Obsolete] public static string GetUnityVersion() => "";
        [Obsolete] public static string GetApplicationPath() => MelonEnvironment.GameExecutablePath;
        [Obsolete] public static string GetGameDataDirectory() => MelonEnvironment.UnityGameDataDirectory;
        [Obsolete] public static string GetManagedDirectory() => MelonEnvironment.MelonManagedDirectory;

        public static string GetPathAncestor(string path, int parentLevel)
        {
            for (int i = 0; i < parentLevel && path != null; i++) path = Path.GetDirectoryName(path);
            return path;
        }

        public static void SetCurrentDomainBaseDirectory(string dirpath, AppDomain domain = null) { }

        public static MelonBase GetMelonFromStackTrace() => GetMelonFromStackTrace(new StackTrace(1), false);

        public static MelonBase GetMelonFromStackTrace(StackTrace st, bool allFrames = false)
        {
            foreach (var f in st.GetFrames() ?? Array.Empty<StackFrame>())
            {
                var a = f.GetMethod()?.DeclaringType?.Assembly;
                if (a == null || a == typeof(MelonUtils).Assembly) continue;
                var m = MelonBase.RegisteredMelons.FirstOrDefault(x => x.MelonAssembly?.Assembly == a);
                if (m != null) return m;
                if (!allFrames) break;
            }
            return null;
        }

        public static string ComputeSimpleSHA256Hash(string filePath)
        {
            if (!File.Exists(filePath)) return "null";
            using var s = File.OpenRead(filePath);
            using var h = SHA256.Create(); return ToString(h.ComputeHash(s));
        }

        public static string ComputeSimpleSHA512Hash(string filePath)
        {
            if (!File.Exists(filePath)) return "null";
            using var s = File.OpenRead(filePath);
            using var h = SHA512.Create(); return ToString(h.ComputeHash(s));
        }

        public static string ToString(byte[] data) => data == null ? "" : string.Concat(data.Select(b => b.ToString("X2")));
        public static string ToString(byte[] data, string format) => data == null ? "" : string.Concat(data.Select(b => b.ToString(format)));
        public static string ToString(byte[] data, IFormatProvider provider) => data == null ? "" : string.Concat(data.Select(b => b.ToString(provider)));
        public static string ToString(byte[] data, string format, IFormatProvider provider) => data == null ? "" : string.Concat(data.Select(b => b.ToString(format, provider)));

        [Obsolete] public static T ParseJSONStringtoStruct<T>(string jsonstr) => System.Text.Json.JsonSerializer.Deserialize<T>(jsonstr, new System.Text.Json.JsonSerializerOptions { IncludeFields = true });

        public static T PullAttributeFromAssembly<T>(Assembly asm, bool inherit = false) where T : Attribute => PullAttributesFromAssembly<T>(asm, inherit).FirstOrDefault();

        public static T[] PullAttributesFromAssembly<T>(Assembly asm, bool inherit = false) where T : Attribute
        {
            if (asm == null) return Array.Empty<T>();
            try { return asm.GetCustomAttributes(typeof(T), inherit).OfType<T>().ToArray(); }
            catch { return Array.Empty<T>(); }
        }

        public static bool IsTypeEqualToName(Type type1, string type2) => type1 != null && (type1.Name == type2 || IsTypeEqualToName(type1.BaseType, type2));
        public static bool IsTypeEqualToFullName(Type type1, string type2) => type1 != null && (type1.FullName == type2 || IsTypeEqualToFullName(type1.BaseType, type2));
        public static string MakePlural(string str, int amount) => amount == 1 ? str : str + "s";

        public static IEnumerable<Type> GetValidTypes(Assembly asm) => GetValidTypes(asm, null);
        public static IEnumerable<Type> GetValidTypes(Assembly asm, LemonFunc<Type, bool> predicate) =>
            ForeignHost.LoadableTypes(asm).Where(t => { try { return predicate == null || predicate(t); } catch { return false; } });
        public static Type GetValidType(Assembly asm, string typeName) => GetValidType(asm, typeName, null);
        public static Type GetValidType(Assembly asm, string typeName, LemonFunc<Type, bool> predicate) =>
            GetValidTypes(asm, predicate).FirstOrDefault(t => t.FullName == typeName || t.Name == typeName);

        public static bool IsNotImplemented(MethodBase methodBase)
        {
            try
            {
                var il = methodBase?.GetMethodBody()?.GetILAsByteArray();
                return il == null || il.Length == 0;
            }
            catch { return true; }
        }

        public static bool IsManagedDLL(string path)
        {
            try
            {
                using var s = File.OpenRead(path);
                using var pe = new System.Reflection.PortableExecutable.PEReader(s);
                return pe.HasMetadata;
            }
            catch { return false; }
        }

        public static void TryPatchAll(HarmonyLib.Harmony harmony, Assembly assembly) => TryPatchAll(harmony, assembly, false);

        public static List<MethodInfo> TryPatchAll(HarmonyLib.Harmony harmony, Assembly assembly, bool allowUnannotatedType)
        {
            var r = new List<MethodInfo>();
            foreach (var t in ForeignHost.LoadableTypes(assembly)) r.AddRange(TryPatchAll(harmony, t, allowUnannotatedType));
            return r;
        }

        public static void TryPatchAll(HarmonyLib.Harmony harmony, Type type) => TryPatchAll(harmony, type, false);

        public static List<MethodInfo> TryPatchAll(HarmonyLib.Harmony harmony, Type type, bool allowUnannotatedType)
        {
            try { return harmony.CreateClassProcessor(type, allowUnannotatedType).Patch() ?? new List<MethodInfo>(); }
            catch (Exception e)
            {
                MelonLogger.Write(1, MelonLogger.NameOf(type.Assembly), $"Harmony patch {type.FullName} failed: {Fence.Describe(e)}");
                return new List<MethodInfo>();
            }
        }

        public static HarmonyLib.HarmonyMethod ToNewHarmonyMethod(MethodInfo methodInfo) => methodInfo == null ? null : new HarmonyLib.HarmonyMethod(methodInfo);
        public static MonoMod.Utils.DynamicMethodDefinition ToNewDynamicMethodDefinition(MethodBase methodBase) => methodBase == null ? null : new MonoMod.Utils.DynamicMethodDefinition(methodBase);
        public static bool ContainsExtension(string path) => !string.IsNullOrEmpty(Path.GetExtension(path));
        public static void GetDelegate<T>(IntPtr ptr, out T output) where T : Delegate => output = GetDelegate<T>(ptr);
        public static T GetDelegate<T>(IntPtr ptr) where T : Delegate => ptr == IntPtr.Zero ? null : Marshal.GetDelegateForFunctionPointer<T>(ptr);
        public static Delegate GetDelegate(IntPtr ptr, Type type) => ptr == IntPtr.Zero ? null : Marshal.GetDelegateForFunctionPointer(ptr, type);
        public static IntPtr GetFunctionPointer(Delegate del) => Marshal.GetFunctionPointerForDelegate(del);
        public static IntPtr GetNativeLibraryExport(IntPtr ptr, string name) => System.Runtime.InteropServices.NativeLibrary.TryGetExport(ptr, name, out var p) ? p : IntPtr.Zero;
        public static void SetConsoleTitle(string title) { }
        public static string GetFileProductName(string filepath)
        {
            try { return FileVersionInfo.GetVersionInfo(filepath).ProductName; } catch { return null; }
        }
        public static void AddNativeDLLDirectory(string path) => ForeignHost.AddNativeDirectory(path);
    }
}
