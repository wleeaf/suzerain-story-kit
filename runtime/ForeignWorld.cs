using System.Reflection.Metadata;
using System.Reflection.PortableExecutable;

namespace ModKit.Runtime;

/// <summary>
/// The assemblies a foreign DLL can bind to: the game's interop assemblies, KitLoader's libraries, the stand-ins in
/// Mods/libs/compat, the .NET framework and the libraries other foreign mods ship. Indexed by name, with each
/// assembly's top-level type names read on demand (System.Reflection.Metadata, no loading).
/// </summary>
sealed class ForeignWorld
{
    public enum Kinds { Framework, Interop, Core, Compat, Library }

    public sealed class Asm
    {
        public string Name, Path;
        public Version Version;
        public byte[] Token;
        public Kinds Kind;
        HashSet<string> _types;

        /// <summary>Full names of its top-level types, and of the types it forwards elsewhere.</summary>
        public HashSet<string> Types => _types ??= ReadTypes(Path);

        static HashSet<string> ReadTypes(string path)
        {
            var set = new HashSet<string>(StringComparer.Ordinal);
            try
            {
                using var fs = File.OpenRead(path);
                using var pe = new PEReader(fs);
                if (!pe.HasMetadata) return set;
                var md = pe.GetMetadataReader();
                foreach (var h in md.TypeDefinitions)
                {
                    var t = md.GetTypeDefinition(h);
                    if (t.GetDeclaringType().IsNil) set.Add(Full(md.GetString(t.Namespace), md.GetString(t.Name)));
                }
                foreach (var h in md.ExportedTypes)
                {
                    var t = md.GetExportedType(h);
                    if (t.Implementation.Kind != HandleKind.ExportedType) set.Add(Full(md.GetString(t.Namespace), md.GetString(t.Name)));
                }
            }
            catch { }
            return set;
        }
    }

    readonly Dictionary<string, Asm> _byName = new(StringComparer.OrdinalIgnoreCase);
    Dictionary<string, Asm> _typeIndex;

    public IEnumerable<Asm> All => _byName.Values;

    public static string Full(string ns, string name) => string.IsNullOrEmpty(ns) ? name : ns + "." + name;

    /// <summary>Adds every managed DLL of a folder (top level only). The first of a name wins, except a library, where the
    /// highest version wins.</summary>
    public void AddDir(string dir, Kinds kind)
    {
        if (!Directory.Exists(dir)) return;
        foreach (var f in Directory.EnumerateFiles(dir, "*.dll").OrderBy(f => f, StringComparer.Ordinal)) AddFile(f, kind);
    }

    public Asm AddFile(string path, Kinds kind)
    {
        var name = ReadName(path);
        if (name == null) return null;
        var a = new Asm { Name = name.Name, Path = path, Version = name.Version ?? new Version(0, 0, 0, 0), Token = name.GetPublicKeyToken() ?? Array.Empty<byte>(), Kind = kind };
        if (_byName.TryGetValue(a.Name, out var had))
        {
            if (had.Kind != Kinds.Library || kind != Kinds.Library || had.Version >= a.Version) return had;
        }
        _byName[a.Name] = a;
        _typeIndex = null;
        return a;
    }

    public Asm Find(string name) => name != null && _byName.TryGetValue(name, out var a) ? a : null;

    /// <summary>The assembly that has a type of this full name (first by kind: interop, compat, core, framework,
    /// libraries).</summary>
    public Asm FindType(string fullName)
    {
        if (_typeIndex == null)
        {
            _typeIndex = new Dictionary<string, Asm>(StringComparer.Ordinal);
            foreach (var a in _byName.Values.OrderBy(a => a.Kind switch { Kinds.Interop => 0, Kinds.Compat => 1, Kinds.Core => 2, Kinds.Framework => 3, _ => 4 }).ThenBy(a => a.Name, StringComparer.Ordinal))
                foreach (var t in a.Types) _typeIndex.TryAdd(t, a);
        }
        return _typeIndex.TryGetValue(fullName, out var r) ? r : null;
    }

    public static System.Reflection.AssemblyName ReadName(string path)
    {
        try
        {
            using var fs = File.OpenRead(path);
            using var pe = new PEReader(fs);
            if (!pe.HasMetadata) return null;
            var md = pe.GetMetadataReader();
            if (!md.IsAssembly) return null;
            return md.GetAssemblyDefinition().GetAssemblyName();
        }
        catch { return null; }
    }

    /// <summary>What a foreign DLL is: a MelonLoader mod (MelonInfo on the assembly), a BepInEx 6 plugin (a BepInPlugin
    /// class), something that can't run here (BepInEx 5, a patcher), or a library.</summary>
    public static string Classify(string path)
    {
        try
        {
            using var fs = File.OpenRead(path);
            using var pe = new PEReader(fs);
            if (!pe.HasMetadata) return "native";
            var md = pe.GetMetadataReader();
            if (!md.IsAssembly) return "native";
            var refs = new HashSet<string>(md.AssemblyReferences.Select(h => md.GetString(md.GetAssemblyReference(h).Name)), StringComparer.OrdinalIgnoreCase);
            string AttrName(CustomAttributeHandle h)
            {
                var ca = md.GetCustomAttribute(h);
                EntityHandle t = ca.Constructor.Kind switch
                {
                    HandleKind.MemberReference => md.GetMemberReference((MemberReferenceHandle)ca.Constructor).Parent,
                    HandleKind.MethodDefinition => md.GetMethodDefinition((MethodDefinitionHandle)ca.Constructor).GetDeclaringType(),
                    _ => default,
                };
                if (t.Kind == HandleKind.TypeReference) { var r = md.GetTypeReference((TypeReferenceHandle)t); return Full(md.GetString(r.Namespace), md.GetString(r.Name)); }
                if (t.Kind == HandleKind.TypeDefinition) { var d = md.GetTypeDefinition((TypeDefinitionHandle)t); return Full(md.GetString(d.Namespace), md.GetString(d.Name)); }
                return "";
            }
            foreach (var h in md.GetAssemblyDefinition().GetCustomAttributes())
            {
                var n = AttrName(h);
                if (n is "MelonLoader.MelonInfoAttribute" or "MelonLoader.MelonModInfoAttribute" or "MelonLoader.MelonPluginInfoAttribute") return "melonloader";
            }
            bool plugin = false;
            foreach (var th in md.TypeDefinitions)
                foreach (var h in md.GetTypeDefinition(th).GetCustomAttributes())
                    if (AttrName(h) == "BepInEx.BepInPlugin") plugin = true;
            if (plugin) return refs.Contains("BepInEx.Unity.IL2CPP") || refs.Contains("BepInEx.Core") && !refs.Contains("BepInEx") ? "bepinex" : "bepinex5";
            if (refs.Contains("BepInEx.Preloader.Core") || refs.Contains("BepInEx.Preloader")) return "patcher";
            return "library";
        }
        catch { return "unreadable"; }
    }

    /// <summary>The module version ID, to tell builds apart.</summary>
    public static string Mvid(string path)
    {
        try
        {
            using var fs = File.OpenRead(path);
            using var pe = new PEReader(fs);
            var md = pe.GetMetadataReader();
            return md.GetGuid(md.GetModuleDefinition().Mvid).ToString("N");
        }
        catch { return "none"; }
    }
}
