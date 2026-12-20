using Mono.Cecil;

/// <summary>
/// The facade against the real thing, by metadata only (nothing is loaded or run):
/// 1. every type and member a mod references in SuzerainModdingKit resolves against the facade, with the same signature;
/// 2. every public type and member of SMK 2.4 is in the facade with the same signature, apart from the Dialogue System
///    types in two signatures, which the facade replaces with SuzerainModdingKit.Legacy stand-ins.
/// </summary>
static class ApiCheck
{
    const string Smk = "SuzerainModdingKit";

    public static int Run(string originalSmk, IEnumerable<string> mods)
    {
        var facadePath = typeof(SuzerainModdingKit.Variables).Assembly.Location;
        var resolver = new Resolver(facadePath);
        var facade = ModuleDefinition.ReadModule(facadePath, new ReaderParameters { AssemblyResolver = resolver });
        int fail = 0, checkedRefs = 0;

        Console.WriteLine($"facade: {facade.Assembly.Name.FullName}");
        foreach (var path in mods)
        {
            var m = ModuleDefinition.ReadModule(path, new ReaderParameters { AssemblyResolver = resolver });
            var smkRef = m.AssemblyReferences.FirstOrDefault(a => a.Name == Smk);
            if (smkRef == null) { Console.WriteLine($"{Path.GetFileName(path)}: no reference to {Smk}"); continue; }
            if (smkRef.Version > facade.Assembly.Name.Version) { fail++; Console.WriteLine($"FAIL {Path.GetFileName(path)} wants {Smk} {smkRef.Version}, the facade is {facade.Assembly.Name.Version}"); }
            int n = 0;
            foreach (var t in m.GetTypeReferences().Where(t => ScopeName(t) == Smk))
            {
                n++;
                if (t.Resolve() == null) { fail++; Console.WriteLine($"FAIL {Path.GetFileName(path)}: type {t.FullName} is not in the facade"); }
            }
            foreach (var r in m.GetMemberReferences().Where(r => ScopeName(r.DeclaringType) == Smk))
            {
                n++;
                IMemberDefinition d = r switch { MethodReference mr => mr.Resolve(), FieldReference fr => fr.Resolve(), _ => null };
                if (d == null) { fail++; Console.WriteLine($"FAIL {Path.GetFileName(path)}: {r.FullName} is not in the facade"); }
            }
            checkedRefs += n;
            Console.WriteLine($"{Path.GetFileName(path)}: {n} reference(s) to {Smk}{(n > 0 ? ", all resolved" : "")}");
        }
        if (fail > 0) Console.WriteLine($"{fail} unresolved");

        // The public surface, member by member.
        var orig = ModuleDefinition.ReadModule(originalSmk, new ReaderParameters { AssemblyResolver = resolver });
        var mine = Surface(facade);
        var theirs = Surface(orig);
        foreach (var s in theirs.Where(s => !mine.Contains(Legacy(s))).OrderBy(s => s, StringComparer.Ordinal)) { fail++; Console.WriteLine("FAIL missing: " + s); }
        var extra = mine.Where(s => !theirs.Select(Legacy).Contains(s) && !s.StartsWith("SuzerainModdingKit.Legacy.", StringComparison.Ordinal)).OrderBy(s => s, StringComparer.Ordinal).ToList();
        foreach (var s in extra) { fail++; Console.WriteLine("FAIL extra: " + s); }
        Console.WriteLine($"public surface: SMK 2.4 {theirs.Count} member(s), facade {mine.Count} ({mine.Count(s => s.StartsWith("SuzerainModdingKit.Legacy.", StringComparison.Ordinal))} in Legacy)");
        Console.WriteLine(fail == 0 ? $"API check passed ({checkedRefs} mod reference(s))" : $"API check: {fail} failure(s)");
        return fail;
    }

    static string ScopeName(TypeReference t)
    {
        while (t.DeclaringType != null) t = t.DeclaringType;
        return t.Scope switch { AssemblyNameReference a => a.Name, ModuleDefinition md => md.Assembly.Name.Name, _ => t.Scope?.Name };
    }

    /// <summary>SMK's Dialogue System types, as the facade names them.</summary>
    static string Legacy(string s) => s
        .Replace("Il2CppPixelCrushers.DialogueSystem.DialogueEntry", "SuzerainModdingKit.Legacy.DialogueEntry")
        .Replace("Il2CppPixelCrushers.DialogueSystem.Conversation", "SuzerainModdingKit.Legacy.Conversation");

    /// <summary>Public (and protected) types and members, one line each with the full signature.</summary>
    static HashSet<string> Surface(ModuleDefinition m)
    {
        var set = new HashSet<string>(StringComparer.Ordinal);
        foreach (var t in m.GetTypes().Where(Visible))
        {
            set.Add($"{t.FullName} : {(t.BaseType?.FullName ?? "")}{(t.IsAbstract ? " abstract" : "")}{(t.IsSealed ? " sealed" : "")}");
            foreach (var f in t.Fields.Where(f => f.IsPublic || f.IsFamily || f.IsFamilyOrAssembly))
                set.Add($"{t.FullName}::{f.Name} {f.FieldType.FullName}{(f.IsStatic ? " static" : "")}{(f.HasConstant ? " = " + f.Constant : "")}");
            foreach (var me in t.Methods.Where(x => x.IsPublic || x.IsFamily || x.IsFamilyOrAssembly))
                set.Add($"{t.FullName}::{me.Name}({string.Join(", ", me.Parameters.Select(p => p.ParameterType.FullName + (p.HasDefault ? " = " + (p.Constant ?? "null") : "")))}) {me.ReturnType.FullName}{(me.IsStatic ? " static" : "")}{(me.IsVirtual ? " virtual" : "")}{(me.IsAbstract ? " abstract" : "")}");
            foreach (var e in t.Events) set.Add($"{t.FullName}::event {e.Name} {e.EventType.FullName}");
            foreach (var p in t.Properties.Where(p => (p.GetMethod ?? p.SetMethod) is { } a && (a.IsPublic || a.IsFamily)))
                set.Add($"{t.FullName}::property {p.Name} {p.PropertyType.FullName}");
        }
        return set;
    }

    static bool Visible(TypeDefinition t)
    {
        for (var c = t; c != null; c = c.DeclaringType)
            if (!(c.IsPublic || c.IsNestedPublic || c.IsNestedFamily)) return false;
        return true;
    }

    /// <summary>Finds the facade for SuzerainModdingKit, the game's interop assemblies and .NET's own.</summary>
    sealed class Resolver : DefaultAssemblyResolver
    {
        readonly string _facade;
        public Resolver(string facade)
        {
            _facade = facade;
            AddSearchDirectory(Path.GetDirectoryName(facade));
            AddSearchDirectory(Path.GetDirectoryName(typeof(object).Assembly.Location));
        }
        public override AssemblyDefinition Resolve(AssemblyNameReference name)
        {
            if (name.Name == Smk) return AssemblyDefinition.ReadAssembly(_facade, new ReaderParameters { AssemblyResolver = this });
            return base.Resolve(name);
        }
    }
}
