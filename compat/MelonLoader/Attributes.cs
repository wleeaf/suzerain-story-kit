using System;
using System.Linq;
using System.Reflection;
using MelonLoader.Logging;

namespace MelonLoader;

[AttributeUsage(AttributeTargets.Assembly)]
public class MelonInfoAttribute : Attribute
{
    public Type SystemType { get; internal set; }
    public string Name { get; internal set; }
    public string Version { get; internal set; }
    public Semver.SemVersion SemanticVersion { get; internal set; }
    public string Author { get; internal set; }
    public string DownloadLink { get; internal set; }

    public MelonInfoAttribute(Type type, string name, string version, string author, string downloadLink = null)
    {
        SystemType = type;
        Name = name;
        Version = version;
        Author = author;
        DownloadLink = downloadLink;
        Semver.SemVersion.TryParse(version, out var v);
        SemanticVersion = v;
    }

    public MelonInfoAttribute(Type type, string name, int versionMajor, int versionMinor, int versionRevision, string versionIdentifier, string author, string downloadLink = null)
        : this(type, name, $"{versionMajor}.{versionMinor}.{versionRevision}" + (string.IsNullOrEmpty(versionIdentifier) ? "" : "-" + versionIdentifier), author, downloadLink) { }

    public MelonInfoAttribute(Type type, string name, int versionMajor, int versionMinor, int versionRevision, string author, string downloadLink = null)
        : this(type, name, versionMajor, versionMinor, versionRevision, null, author, downloadLink) { }
}

[AttributeUsage(AttributeTargets.Assembly, AllowMultiple = true)]
public class MelonGameAttribute : Attribute
{
    public string Developer { get; internal set; }
    public string Name { get; internal set; }
    public bool Universal => string.IsNullOrEmpty(Developer) || string.IsNullOrEmpty(Name);

    public MelonGameAttribute(string developer = null, string name = null)
    {
        Developer = developer;
        Name = name;
    }

    public bool IsCompatible(string developer, string gameName) =>
        Universal || (string.Equals(Developer, developer, StringComparison.OrdinalIgnoreCase) && string.Equals(Name, gameName, StringComparison.OrdinalIgnoreCase));

    public bool IsCompatible(MelonGameAttribute att) => att != null && (IsCompatibleBecauseUniversal(att) || IsCompatible(att.Developer, att.Name));
    public bool IsCompatibleBecauseUniversal(MelonGameAttribute att) => att != null && (Universal || att.Universal);
}

[AttributeUsage(AttributeTargets.Assembly, AllowMultiple = true)]
public class MelonProcessAttribute : Attribute
{
    public string EXE_Name { get; internal set; }
    public bool Universal => string.IsNullOrEmpty(EXE_Name);
    public MelonProcessAttribute(string exe_name = null) => EXE_Name = exe_name;

    public bool IsCompatible(string processName)
    {
        if (Universal) return true;
        static string Bare(string s) => s == null ? "" : s.EndsWith(".exe", StringComparison.OrdinalIgnoreCase) ? s[..^4] : s;
        return string.Equals(Bare(EXE_Name), Bare(processName), StringComparison.OrdinalIgnoreCase);
    }
}

[AttributeUsage(AttributeTargets.Assembly, AllowMultiple = true)]
public class MelonGameVersionAttribute : Attribute
{
    public string Version { get; internal set; }
    public bool Universal => string.IsNullOrEmpty(Version);
    public MelonGameVersionAttribute(string version = null) => Version = version;
}

[AttributeUsage(AttributeTargets.Assembly)]
public class MelonPriorityAttribute : Attribute
{
    public int Priority;
    public MelonPriorityAttribute(int priority = 0) => Priority = priority;
}

[AttributeUsage(AttributeTargets.Assembly)]
public class MelonIDAttribute : Attribute
{
    public string ID { get; internal set; }
    public MelonIDAttribute(string id) => ID = id;
    public MelonIDAttribute(int id) => ID = id.ToString();
}

[AttributeUsage(AttributeTargets.Assembly)]
public class MelonColorAttribute : Attribute
{
    public ConsoleColor Color { get; set; }
    public ColorARGB DrawingColor { get; internal set; }
    public MelonColorAttribute() => DrawingColor = ColorARGB.White;
    public MelonColorAttribute(int alpha, int red, int green, int blue) => DrawingColor = ColorARGB.FromArgb((byte)alpha, (byte)red, (byte)green, (byte)blue);
    [Obsolete] public MelonColorAttribute(ConsoleColor color) { Color = color; DrawingColor = ColorARGB.White; }
}

[AttributeUsage(AttributeTargets.Assembly)]
public class MelonAuthorColorAttribute : Attribute
{
    public ConsoleColor Color { get; set; }
    public ColorARGB DrawingColor { get; internal set; }
    public MelonAuthorColorAttribute() => DrawingColor = ColorARGB.White;
    public MelonAuthorColorAttribute(int alpha, int red, int green, int blue) => DrawingColor = ColorARGB.FromArgb((byte)alpha, (byte)red, (byte)green, (byte)blue);
    [Obsolete] public MelonAuthorColorAttribute(ConsoleColor color) { Color = color; DrawingColor = ColorARGB.White; }
}

[AttributeUsage(AttributeTargets.Assembly)]
public class MelonAdditionalDependenciesAttribute : Attribute
{
    public string[] AssemblyNames { get; internal set; }
    public MelonAdditionalDependenciesAttribute(params string[] assemblyNames) => AssemblyNames = assemblyNames ?? Array.Empty<string>();
}

[AttributeUsage(AttributeTargets.Assembly)]
public class MelonOptionalDependenciesAttribute : Attribute
{
    public string[] AssemblyNames { get; internal set; }
    public MelonOptionalDependenciesAttribute(params string[] assemblyNames) => AssemblyNames = assemblyNames ?? Array.Empty<string>();
}

[AttributeUsage(AttributeTargets.Assembly)]
public class MelonIncompatibleAssembliesAttribute : Attribute
{
    public string[] AssemblyNames { get; internal set; }
    public MelonIncompatibleAssembliesAttribute(params string[] assemblyNames) => AssemblyNames = assemblyNames ?? Array.Empty<string>();
}

[AttributeUsage(AttributeTargets.Assembly)]
public class MelonAdditionalCreditsAttribute : Attribute
{
    public string Credits { get; internal set; }
    public MelonAdditionalCreditsAttribute(string credits) => Credits = credits;
}

[AttributeUsage(AttributeTargets.Assembly)]
public class MelonPlatformAttribute : Attribute
{
    public enum CompatiblePlatforms { UNIVERSAL, WINDOWS_X86, WINDOWS_X64, ANDROID, LINUX, MAC }
    public CompatiblePlatforms[] Platforms { get; internal set; }
    public MelonPlatformAttribute(params CompatiblePlatforms[] platforms) => Platforms = platforms ?? Array.Empty<CompatiblePlatforms>();
    public bool IsCompatible(CompatiblePlatforms platform) =>
        Platforms.Length == 0 || Platforms.Contains(CompatiblePlatforms.UNIVERSAL) || Platforms.Contains(platform);
}

[AttributeUsage(AttributeTargets.Assembly)]
public class MelonPlatformDomainAttribute : Attribute
{
    public enum CompatibleDomains { UNIVERSAL, MONO, IL2CPP }
    public CompatibleDomains Domain { get; internal set; }
    public MelonPlatformDomainAttribute(CompatibleDomains domain = CompatibleDomains.UNIVERSAL) => Domain = domain;
    public bool IsCompatible(CompatibleDomains domain) => Domain == CompatibleDomains.UNIVERSAL || domain == CompatibleDomains.UNIVERSAL || Domain == domain;
}

[AttributeUsage(AttributeTargets.Assembly)]
public class VerifyLoaderVersionAttribute : Attribute
{
    public Semver.SemVersion SemVer { get; private set; }
    public int Major => SemVer?.Major ?? 0;
    public int Minor => SemVer?.Minor ?? 0;
    public int Patch => SemVer?.Patch ?? 0;
    public string Prerelease => SemVer?.Prerelease ?? "";
    public bool IsMinimum { get; private set; }

    public VerifyLoaderVersionAttribute(Semver.SemVersion semver, bool is_minimum) { SemVer = semver; IsMinimum = is_minimum; }
    public VerifyLoaderVersionAttribute(int major, int minor, int patch) : this(new Semver.SemVersion(major, minor, patch), false) { }
    public VerifyLoaderVersionAttribute(int major, int minor, int patch, string prerelease, bool is_minimum = false) : this(new Semver.SemVersion(major, minor, patch, prerelease), is_minimum) { }
    public VerifyLoaderVersionAttribute(int major, int minor, int patch, bool is_minimum) : this(new Semver.SemVersion(major, minor, patch), is_minimum) { }
    public VerifyLoaderVersionAttribute(string version) : this(version, false) { }
    public VerifyLoaderVersionAttribute(string version, bool is_minimum) : this(Semver.SemVersion.Parse(version), is_minimum) { }

    public bool IsCompatible(Semver.SemVersion version) => SemVer == null || version == null || (IsMinimum ? SemVer <= version : SemVer == version);
    public bool IsCompatible(string version) => !Semver.SemVersion.TryParse(version, out var v) || IsCompatible(v);
}

[AttributeUsage(AttributeTargets.Assembly)]
public class VerifyLoaderBuildAttribute : Attribute
{
    public string HashCode { get; internal set; }
    public VerifyLoaderBuildAttribute(string hashcode) => HashCode = hashcode;
    public bool IsCompatible(string hashCode) => true;
}

/// <summary>MelonLoader patches every Harmony class of a mod's assembly unless the assembly carries this.</summary>
[AttributeUsage(AttributeTargets.Assembly)]
public class HarmonyDontPatchAllAttribute : Attribute
{
    public HarmonyDontPatchAllAttribute() { }
}

[AttributeUsage(AttributeTargets.Class | AttributeTargets.Method)]
public class PatchShield : Attribute
{
    public PatchShield() { }
}

/// <summary>Classes marked with this are registered in IL2CPP before the mod starts.</summary>
[AttributeUsage(AttributeTargets.Class)]
public class RegisterTypeInIl2Cpp : Attribute
{
    internal bool LogSuccess = true;
    public RegisterTypeInIl2Cpp() { }
    public RegisterTypeInIl2Cpp(bool logSuccess) => LogSuccess = logSuccess;

    /// <summary>Registers every class of the assembly marked with this attribute (or with interfaces).</summary>
    public static void RegisterAssembly(Assembly asm)
    {
        if (asm == null) return;
        foreach (var t in StoryKit.Foreign.ForeignHost.LoadableTypes(asm))
        {
            var withInterfaces = t.GetCustomAttribute<RegisterTypeInIl2CppWithInterfaces>(false);
            var plain = t.GetCustomAttribute<RegisterTypeInIl2Cpp>(false);
            if (withInterfaces == null && plain == null) continue;
            var interfaces = withInterfaces?.Interfaces ?? Array.Empty<Type>();
            StoryKit.Foreign.ForeignHost.Unity?.RegisterType(t, interfaces, withInterfaces?.LogSuccess ?? plain.LogSuccess);
        }
    }
}

[AttributeUsage(AttributeTargets.Class)]
public class RegisterTypeInIl2CppWithInterfaces : Attribute
{
    internal bool LogSuccess = true;
    internal Type[] Interfaces;
    public RegisterTypeInIl2CppWithInterfaces() => Interfaces = Array.Empty<Type>();
    public RegisterTypeInIl2CppWithInterfaces(bool logSuccess) : this() => LogSuccess = logSuccess;
    public RegisterTypeInIl2CppWithInterfaces(params Type[] interfaces) => Interfaces = interfaces ?? Array.Empty<Type>();
    public RegisterTypeInIl2CppWithInterfaces(bool logSuccess, params Type[] interfaces) : this(interfaces) => LogSuccess = logSuccess;
    public static void RegisterAssembly(Assembly asm) => RegisterTypeInIl2Cpp.RegisterAssembly(asm);
}
