using System.Reflection;
using System.Reflection.Metadata;
using System.Reflection.PortableExecutable;
using System.Runtime.Loader;

namespace ModKit.Runtime;

/// <summary>
/// The DLLs story mods bring next to their code. The game's process holds one assembly of each name, so when two mods
/// bring different versions of the same library, the highest one is loaded and serves both (.NET lets code built against
/// an older version bind to a newer one), as with other loaders' mods (ForeignMods).
/// </summary>
sealed class CodeLibraries
{
    readonly Dictionary<string, (string path, Version version)> _best = new(StringComparer.OrdinalIgnoreCase);

    public CodeLibraries(IEnumerable<string> files)
    {
        foreach (var f in files)
        {
            var (name, version) = Identity(f);
            if (name == null) continue;
            if (!_best.TryGetValue(name, out var had) || version > had.version) _best[name] = (f, version);
        }
    }

    /// <summary>The file that serves for an assembly name; null when no mod brings it.</summary>
    public string FileOf(string assemblyName) => assemblyName != null && _best.TryGetValue(assemblyName, out var b) ? b.path : null;

    /// <summary>Loads a mod's library, or what serves in its place: another mod's higher version, or one of that name
    /// that is already loaded and at least as new (another loader's mod brought it). <paramref name="note"/> says so
    /// when the version isn't the mod's own; otherwise null.</summary>
    public Assembly Load(string file, AssemblyLoadContext ctx, out string note)
    {
        note = null;
        var (name, version) = Identity(file);
        var use = FileOf(name) ?? file;
        Assembly asm;
        try { asm = ctx.LoadFromAssemblyPath(use); }
        catch (FileLoadException) when (Loaded(ctx, name) is { } had && had.GetName().Version >= version) { asm = had; }
        var got = asm.GetName().Version;
        if (name != null && got != version) note = $"{Path.GetFileName(file)} {version}: version {got} is loaded for every mod that brings this library.";
        return asm;
    }

    static Assembly Loaded(AssemblyLoadContext ctx, string name) =>
        ctx.Assemblies.FirstOrDefault(a => string.Equals(a.GetName().Name, name, StringComparison.OrdinalIgnoreCase));

    /// <summary>An assembly file's name and version, without loading it; no name when it isn't one.</summary>
    static (string name, Version version) Identity(string file)
    {
        try
        {
            using var fs = File.OpenRead(file);
            using var pe = new PEReader(fs);
            if (!pe.HasMetadata) return (null, null);
            var md = pe.GetMetadataReader();
            if (!md.IsAssembly) return (null, null);
            var d = md.GetAssemblyDefinition();
            return (md.GetString(d.Name), d.Version);
        }
        catch (Exception e) when (e is IOException or BadImageFormatException or UnauthorizedAccessException) { return (null, null); }
    }
}
