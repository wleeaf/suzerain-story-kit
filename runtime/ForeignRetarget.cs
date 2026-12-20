using System.Security.Cryptography;
using System.Text;
using Mono.Cecil;
using Mono.Cecil.Cil;

namespace ModKit.Runtime;

/// <summary>What retargeting found and did to one DLL.</summary>
sealed class RetargetResult
{
    /// <summary>The DLL was changed (it must be loaded from the rewritten copy).</summary>
    public bool Changed;
    /// <summary>Lines like "assembly Suzerain.Runtime -> Il2CppSuzerain.Runtime".</summary>
    public List<string> Notes = new();
    /// <summary>What the game (or the kit) doesn't have, each with the methods that use it.</summary>
    public SortedDictionary<string, SortedSet<string>> Missing = new(StringComparer.Ordinal);
    /// <summary>Assemblies it refers to that nothing provides.</summary>
    public SortedSet<string> MissingAssemblies = new(StringComparer.Ordinal);
    /// <summary>It names a type a stand-in replaces (ForeignTypeMap).</summary>
    public bool UsesStandInTypes;

    public IEnumerable<string> MissingLines() => Missing.Select(kv => kv.Value.Count == 0 ? kv.Key : $"{kv.Key} (used by {string.Join(", ", kv.Value.Take(4))}{(kv.Value.Count > 4 ? $" and {kv.Value.Count - 4} more" : "")})");
}

/// <summary>
/// Makes a DLL built for another loader's assemblies bind to this game's: every assembly reference is pointed at the
/// assembly that exists here (X, or Il2CppX as this kit's interop names it), every type reference at the namespace and
/// assembly that has the type (N, Il2CppN, Il2Cpp for the global namespace, or any assembly that has that full name),
/// versions lowered to what is here, and Assembly.Location answered with the DLL's place under StoryMods. Then every
/// type and member it uses is looked up, so what the game no longer has is known before the mod runs.
/// </summary>
sealed class ForeignRetarget : IDisposable
{
    readonly ForeignWorld _world;
    readonly WorldResolver _resolver;

    public ForeignRetarget(ForeignWorld world)
    {
        _world = world;
        _resolver = new WorldResolver(world);
    }

    /// <summary>Rewrites <paramref name="input"/> into <paramref name="output"/> when anything had to change.</summary>
    public RetargetResult Run(string input, string output)
    {
        var r = new RetargetResult();
        var rp = new ReaderParameters { AssemblyResolver = _resolver, MetadataResolver = new RetargetMetadataResolver(_resolver, this), ReadingMode = ReadingMode.Immediate, InMemory = true, ReadSymbols = false };
        using var asm = AssemblyDefinition.ReadAssembly(input, rp);
        var module = asm.MainModule;

        // Custom attributes are read lazily from blobs whose Type arguments are names; read them all now, while the
        // original names still resolve (through RetargetMetadataResolver), so they can be retargeted with the rest.
        var attrs = AllAttributes(asm).ToList();
        foreach (var ca in attrs)
        {
            try { _ = ca.ConstructorArguments; _ = ca.Fields; _ = ca.Properties; }
            catch (Exception e) { r.Notes.Add($"attribute {ca.AttributeType.FullName} unreadable: {e.Message}"); }
        }

        // 1. Assembly references.
        var refMap = new Dictionary<string, AssemblyNameReference>(StringComparer.OrdinalIgnoreCase);
        foreach (var ar in module.AssemblyReferences.ToList())
        {
            var target = _world.Find(ar.Name) ?? _world.Find("Il2Cpp" + ar.Name);
            if (target == null) { r.MissingAssemblies.Add(ar.Name); continue; }
            if (!string.Equals(target.Name, ar.Name, StringComparison.Ordinal))
            {
                r.Notes.Add($"assembly {ar.Name} -> {target.Name}");
                ar.Name = target.Name;
                r.Changed = true;
            }
            Pin(ar, target, r);
            refMap[ar.Name] = ar;
        }

        // 2. Type references: the top-level ones in the TypeRef table, and the Type values inside attributes.
        foreach (var tr in module.GetTypeReferences().ToList())
            if (tr.DeclaringType == null && tr.Scope is AssemblyNameReference) RetargetType(module, tr, refMap, r);
        foreach (var ca in attrs)
        {
            if (!ca.HasConstructorArguments && !ca.HasFields && !ca.HasProperties) continue;
            foreach (var arg in ca.ConstructorArguments) RetargetValue(module, arg, refMap, r);
            foreach (var na in ca.Fields) RetargetValue(module, na.Argument, refMap, r);
            foreach (var na in ca.Properties) RetargetValue(module, na.Argument, refMap, r);
        }

        // 3. Assembly.Location answers with the original file, not the cache copy.
        if (RewriteLocation(module)) { r.Changed = true; r.Notes.Add("Assembly.Location -> StoryKit.Foreign.ForeignPaths.AssemblyLocation"); }

        // 4. A mod that names a stand-in type: a [HarmonyPatch] listing it among a method's argument types names the game
        // type it was made from (ForeignAdapter), and reflection looking up a method by such a list finds the game's.
        if (r.UsesStandInTypes)
        {
            foreach (var ca in attrs)
                if (ca.AttributeType.Namespace == "HarmonyLib" && ca.AttributeType.Name.StartsWith("HarmonyPatch", StringComparison.Ordinal))
                    foreach (var arg in ca.ConstructorArguments) AdaptArgumentTypes(module, arg, refMap, r);
            int n = RewriteReflection(module);
            if (n > 0) { r.Changed = true; r.Notes.Add($"{n} method lookup(s) by parameter types -> StoryKit.Foreign.ForeignReflection"); }
        }

        // 5. Every reference must resolve.
        Preflight(module, attrs, r);

        if (r.Changed && output != null)
        {
            Directory.CreateDirectory(Path.GetDirectoryName(output)!);
            var tmp = output + ".tmp";
            asm.Write(tmp);
            File.Move(tmp, output, true);
        }
        return r;
    }

    public void Dispose() => _resolver.Dispose();

    static void Pin(AssemblyNameReference ar, ForeignWorld.Asm target, RetargetResult r)
    {
        // The binder only takes an assembly at least as new as asked for, with the same public key.
        if (ar.Version > target.Version)
        {
            r.Notes.Add($"version {ar.Name} {ar.Version} -> {target.Version}");
            ar.Version = target.Version;
            r.Changed = true;
        }
        var token = ar.PublicKeyToken ?? Array.Empty<byte>();
        if (!token.AsSpan().SequenceEqual(target.Token))
        {
            r.Notes.Add($"public key {ar.Name} {Hex(token)} -> {Hex(target.Token)}");
            ar.PublicKey = null;
            ar.PublicKeyToken = target.Token.Length == 0 ? Array.Empty<byte>() : target.Token;
            ar.HasPublicKey = false;
            r.Changed = true;
        }
    }

    static string Hex(byte[] b) => b == null || b.Length == 0 ? "none" : Convert.ToHexString(b).ToLowerInvariant();

    /// <summary>Where a top-level type of this name and namespace is: (assembly, namespace, name), or null. A stand-in's
    /// replacement (ForeignTypeMap) comes first.</summary>
    internal (ForeignWorld.Asm asm, string ns, string name)? Locate(string ns, string name, string asmName)
    {
        var full = ForeignWorld.Full(ns, name);
        foreach (var key in new[] { full, full.StartsWith("Il2Cpp", StringComparison.Ordinal) ? full.Substring(6).TrimStart('.') : "Il2Cpp" + full, string.IsNullOrEmpty(ns) ? "Il2Cpp." + name : null })
            if (key != null && _world.Mapped(key) is { } m) return m;
        var first = _world.Find(asmName) ?? _world.Find("Il2Cpp" + asmName);
        var spaces = new List<string> { ns };
        if (string.IsNullOrEmpty(ns)) spaces.Add("Il2Cpp");
        else if (!ns.StartsWith("Il2Cpp", StringComparison.Ordinal)) spaces.Add("Il2Cpp" + ns);
        if (first != null)
            foreach (var s in spaces)
                if (first.Types.Contains(ForeignWorld.Full(s, name))) return (first, s, name);
        foreach (var s in spaces)
        {
            var any = _world.FindType(ForeignWorld.Full(s, name));
            if (any != null) return (any, s, name);
        }
        return null;
    }

    void RetargetType(ModuleDefinition module, TypeReference tr, Dictionary<string, AssemblyNameReference> refMap, RetargetResult r)
    {
        var scope = (AssemblyNameReference)tr.Scope;
        var found = Locate(tr.Namespace, tr.Name, scope.Name);
        if (found == null) return; // reported by the preflight
        var (asm, ns, name) = found.Value;
        bool moved = !string.Equals(asm.Name, scope.Name, StringComparison.Ordinal);
        bool renamed = !string.Equals(ns, tr.Namespace, StringComparison.Ordinal) || !string.Equals(name, tr.Name, StringComparison.Ordinal);
        if (!moved && !renamed) return;
        var before = tr.FullName + " [" + scope.Name + "]";
        if (renamed) { tr.Namespace = ns; tr.Name = name; }
        if (moved) tr.Scope = RefTo(module, asm, refMap, r);
        if (_world.IsMapTarget(asm.Name, ForeignWorld.Full(ns, name))) r.UsesStandInTypes = true;
        r.Changed = true;
        r.Notes.Add($"type {before} -> {tr.FullName} [{asm.Name}]");
    }

    static AssemblyNameReference RefTo(ModuleDefinition module, ForeignWorld.Asm asm, Dictionary<string, AssemblyNameReference> refMap, RetargetResult r)
    {
        if (refMap.TryGetValue(asm.Name, out var have)) return have;
        var ar = new AssemblyNameReference(asm.Name, asm.Version) { PublicKeyToken = asm.Token.Length == 0 ? Array.Empty<byte>() : asm.Token };
        module.AssemblyReferences.Add(ar);
        refMap[asm.Name] = ar;
        r.Notes.Add($"assembly reference added: {asm.Name}");
        return ar;
    }

    void RetargetValue(ModuleDefinition module, CustomAttributeArgument arg, Dictionary<string, AssemblyNameReference> refMap, RetargetResult r)
    {
        switch (arg.Value)
        {
            case TypeReference t:
                RetargetTypeTree(module, t, refMap, r);
                break;
            case CustomAttributeArgument inner:
                RetargetValue(module, inner, refMap, r);
                break;
            case CustomAttributeArgument[] items:
                foreach (var i in items) RetargetValue(module, i, refMap, r);
                break;
        }
    }

    /// <summary>A type written inside an attribute blob: its own TypeReference objects (generic arguments, arrays and
    /// declaring types included).</summary>
    void RetargetTypeTree(ModuleDefinition module, TypeReference t, Dictionary<string, AssemblyNameReference> refMap, RetargetResult r)
    {
        switch (t)
        {
            case GenericInstanceType g:
                RetargetTypeTree(module, g.ElementType, refMap, r);
                foreach (var a in g.GenericArguments) RetargetTypeTree(module, a, refMap, r);
                return;
            case TypeSpecification s:
                RetargetTypeTree(module, s.ElementType, refMap, r);
                return;
            case TypeDefinition:
                return;
        }
        if (t.DeclaringType != null) { RetargetTypeTree(module, t.DeclaringType, refMap, r); return; }
        if (t.Scope is AssemblyNameReference ar)
        {
            // The attribute's own reference may not be in the module's list yet (or may name the old assembly).
            var target = _world.Find(ar.Name) ?? _world.Find("Il2Cpp" + ar.Name);
            if (target != null && !string.Equals(target.Name, ar.Name, StringComparison.Ordinal))
            {
                t.Scope = RefTo(module, target, refMap, r);
                r.Changed = true;
            }
            RetargetType(module, t, refMap, r);
        }
    }

    /// <summary>In a [HarmonyPatch]'s Type[] argument: a stand-in type becomes the game type it is made from.</summary>
    void AdaptArgumentTypes(ModuleDefinition module, CustomAttributeArgument arg, Dictionary<string, AssemblyNameReference> refMap, RetargetResult r)
    {
        if (arg.Value is not CustomAttributeArgument[] items) return;
        for (int i = 0; i < items.Length; i++)
        {
            if (items[i].Value is not TypeReference t || t is TypeSpecification) continue;
            var game = _world.AdapterGameType(t.FullName);
            if (game == null) continue;
            int dot = game.LastIndexOf('.');
            var (gns, gname) = dot < 0 ? ("", game) : (game.Substring(0, dot), game.Substring(dot + 1));
            var at = _world.FindType(game);
            if (at == null) { r.Notes.Add($"[HarmonyPatch] argument {t.FullName}: its game type {game} isn't here"); continue; }
            items[i] = new CustomAttributeArgument(items[i].Type, new TypeReference(gns, gname, module, RefTo(module, at, refMap, r)));
            r.Changed = true;
            r.Notes.Add($"[HarmonyPatch] argument {t.FullName} -> {game}");
        }
    }

    /// <summary>The lookups of a method by its parameter types that ForeignReflection stands in for: declaring type,
    /// name, parameter types. An instance method's shim takes the instance first.</summary>
    static readonly (string type, string name, string[] parameters)[] Lookups =
    {
        ("System.Type", "GetMethod", new[] { "System.String", "System.Type[]" }),
        ("System.Type", "GetMethod", new[] { "System.String", "System.Type[]", "System.Reflection.ParameterModifier[]" }),
        ("System.Type", "GetMethod", new[] { "System.String", "System.Reflection.BindingFlags", "System.Type[]" }),
        ("System.Type", "GetMethod", new[] { "System.String", "System.Reflection.BindingFlags", "System.Reflection.Binder", "System.Type[]", "System.Reflection.ParameterModifier[]" }),
        ("System.Type", "GetMethod", new[] { "System.String", "System.Reflection.BindingFlags", "System.Reflection.Binder", "System.Reflection.CallingConventions", "System.Type[]", "System.Reflection.ParameterModifier[]" }),
        ("HarmonyLib.AccessTools", "Method", new[] { "System.Type", "System.String", "System.Type[]", "System.Type[]" }),
        ("HarmonyLib.AccessTools", "Method", new[] { "System.String", "System.Type[]", "System.Type[]" }),
        ("HarmonyLib.AccessTools", "DeclaredMethod", new[] { "System.Type", "System.String", "System.Type[]", "System.Type[]" }),
        ("HarmonyLib.AccessTools", "DeclaredMethod", new[] { "System.String", "System.Type[]", "System.Type[]" }),
    };

    /// <summary>Calls of <see cref="Lookups"/> become calls of the same-named static methods of
    /// StoryKit.Foreign.ForeignReflection, which try the stand-in types' game types when the lookup finds nothing.</summary>
    static int RewriteReflection(ModuleDefinition module)
    {
        TypeReference host = null;
        int n = 0;
        foreach (var type in module.GetTypes())
        foreach (var method in type.Methods)
        {
            if (!method.HasBody) continue;
            foreach (var ins in method.Body.Instructions)
            {
                if (ins.OpCode != OpCodes.Callvirt && ins.OpCode != OpCodes.Call) continue;
                if (ins.Operand is not MethodReference mr || mr is GenericInstanceMethod) continue;
                var dt = mr.DeclaringType.FullName;
                if (!Lookups.Any(l => l.type == dt && l.name == mr.Name && l.parameters.Length == mr.Parameters.Count
                                      && l.parameters.Select((p, i) => p == mr.Parameters[i].ParameterType.FullName).All(x => x))) continue;
                host ??= new TypeReference("StoryKit.Foreign", "ForeignReflection", module, ForeignRef(module));
                var shim = new MethodReference(mr.Name, mr.ReturnType, host) { HasThis = false };
                if (mr.HasThis) shim.Parameters.Add(new ParameterDefinition(mr.DeclaringType));
                foreach (var p in mr.Parameters) shim.Parameters.Add(new ParameterDefinition(p.ParameterType));
                ins.OpCode = OpCodes.Call;
                ins.Operand = shim;
                n++;
            }
        }
        return n;
    }

    static AssemblyNameReference ForeignRef(ModuleDefinition module)
    {
        var foreign = module.AssemblyReferences.FirstOrDefault(a => a.Name == "StoryKit.Foreign");
        if (foreign == null)
        {
            foreign = new AssemblyNameReference("StoryKit.Foreign", new Version(1, 0, 0, 0)) { PublicKeyToken = Array.Empty<byte>() };
            module.AssemblyReferences.Add(foreign);
        }
        return foreign;
    }

    /// <summary>callvirt Assembly::get_Location() becomes call ForeignPaths::AssemblyLocation(Assembly).</summary>
    static bool RewriteLocation(ModuleDefinition module)
    {
        MethodReference replacement = null;
        bool any = false;
        foreach (var type in module.GetTypes())
        foreach (var method in type.Methods)
        {
            if (!method.HasBody) continue;
            foreach (var ins in method.Body.Instructions)
            {
                if (ins.OpCode != OpCodes.Callvirt && ins.OpCode != OpCodes.Call) continue;
                if (ins.Operand is not MethodReference mr || mr.Name != "get_Location" || mr.DeclaringType.FullName != "System.Reflection.Assembly" || mr.HasParameters) continue;
                if (replacement == null)
                {
                    var host = new TypeReference("StoryKit.Foreign", "ForeignPaths", module, ForeignRef(module));
                    replacement = new MethodReference("AssemblyLocation", mr.ReturnType, host) { HasThis = false };
                    replacement.Parameters.Add(new ParameterDefinition(mr.DeclaringType));
                }
                ins.OpCode = OpCodes.Call;
                ins.Operand = replacement;
                any = true;
            }
        }
        return any;
    }

    void Preflight(ModuleDefinition module, List<CustomAttribute> attrs, RetargetResult r)
    {
        var users = new Dictionary<string, SortedSet<string>>(StringComparer.Ordinal);
        void Missing(string what, string user)
        {
            if (!r.Missing.TryGetValue(what, out var set)) r.Missing[what] = set = new SortedSet<string>(StringComparer.Ordinal);
            if (user != null) set.Add(user);
        }

        // What doesn't resolve.
        var badTypes = new HashSet<string>(StringComparer.Ordinal);
        foreach (var tr in module.GetTypeReferences())
        {
            if (tr.Scope is AssemblyNameReference ar && r.MissingAssemblies.Contains(ar.Name)) { badTypes.Add(tr.FullName); continue; }
            if (Resolve(tr) == null) badTypes.Add(tr.FullName);
        }
        var badMembers = new HashSet<string>(StringComparer.Ordinal);
        foreach (var mr in module.GetMemberReferences())
        {
            var owner = mr.DeclaringType?.GetElementType();
            if (owner != null && badTypes.Contains(owner.FullName)) continue;
            if (Resolve(mr) == null) badMembers.Add(Key(mr));
        }

        // Who uses it.
        foreach (var type in module.GetTypes())
        {
            void Check(TypeReference t, string user)
            {
                var e = t?.GetElementType();
                if (e != null && badTypes.Contains(e.FullName)) Missing("type " + e.FullName + Where(e), user);
            }
            var tname = type.FullName;
            Check(type.BaseType, tname);
            foreach (var i in type.Interfaces) Check(i.InterfaceType, tname);
            foreach (var f in type.Fields) Check(f.FieldType, $"{tname}.{f.Name}");
            foreach (var m in type.Methods)
            {
                var user = $"{type.Name}.{m.Name}";
                Check(m.ReturnType, user);
                foreach (var p in m.Parameters) Check(p.ParameterType, user);
                if (!m.HasBody) continue;
                foreach (var v in m.Body.Variables) Check(v.VariableType, user);
                foreach (var ins in m.Body.Instructions)
                {
                    switch (ins.Operand)
                    {
                        case MethodReference or FieldReference:
                        {
                            var mr = (MemberReference)ins.Operand;
                            var key = Key(mr);
                            if (badMembers.Contains(key)) Missing(Describe(mr), user);
                            Check(mr.DeclaringType, user);
                            break;
                        }
                        case TypeReference t:
                            Check(t, user);
                            break;
                    }
                }
            }
        }

        // Harmony patches name their target by type and method name; a target the game no longer has is the commonest
        // break after a game update.
        foreach (var type in module.GetTypes())
        {
            var patch = type.CustomAttributes.Where(a => a.AttributeType.Name == "HarmonyPatch" && a.AttributeType.Namespace == "HarmonyLib").ToList();
            if (patch.Count == 0) continue;
            TypeReference target = null;
            string method = null;
            foreach (var a in patch)
            {
                if (!a.HasConstructorArguments) continue;
                foreach (var arg in a.ConstructorArguments)
                {
                    if (arg.Value is TypeReference t && target == null) target = t;
                    else if (arg.Value is string s && method == null) method = s;
                }
            }
            if (target == null || method == null) continue;
            var td = Resolve(target);
            if (td == null) { Missing("type " + target.FullName + Where(target), "Harmony patch " + type.Name); continue; }
            bool has = false;
            for (var t = td; t != null && !has; t = t.BaseType == null ? null : Resolve(t.BaseType))
                has = t.Methods.Any(m => m.Name == method) || t.Properties.Any(p => p.Name == method);
            if (!has) Missing($"method {td.FullName}::{method}", "Harmony patch " + type.Name);
        }

        foreach (var a in r.MissingAssemblies) Missing("assembly " + a, null);
        // Types nothing in the code above uses directly (in signatures of members, say) are still worth naming.
        foreach (var tr in module.GetTypeReferences())
        {
            if (!badTypes.Contains(tr.FullName)) continue;
            if (tr.Scope is AssemblyNameReference ar && r.MissingAssemblies.Contains(ar.Name)) continue;
            var key = "type " + tr.FullName + Where(tr);
            if (!r.Missing.ContainsKey(key)) Missing(key, null);
        }
    }

    static string Where(TypeReference t) => t.Scope is AssemblyNameReference ar ? $" [{ar.Name}]" : "";

    static string Key(MemberReference mr) => mr.DeclaringType?.FullName + "::" + mr.Name + "|" + mr.FullName;

    static string Describe(MemberReference mr) => mr switch
    {
        MethodReference m => $"method {m.DeclaringType.FullName}::{m.Name}({string.Join(", ", m.Parameters.Select(p => p.ParameterType.Name))})",
        FieldReference f => $"field {f.DeclaringType.FullName}::{f.Name}",
        _ => mr.FullName,
    };

    static TypeDefinition Resolve(TypeReference t)
    {
        try { return t.Resolve(); } catch { return null; }
    }

    static IMemberDefinition Resolve(MemberReference m)
    {
        try { return m.Resolve(); } catch { return null; }
    }

    static IEnumerable<CustomAttribute> AllAttributes(AssemblyDefinition asm)
    {
        foreach (var a in asm.CustomAttributes) yield return a;
        foreach (var module in asm.Modules)
        {
            foreach (var a in module.CustomAttributes) yield return a;
            foreach (var t in module.GetTypes())
            {
                foreach (var a in t.CustomAttributes) yield return a;
                foreach (var gp in t.GenericParameters) foreach (var a in gp.CustomAttributes) yield return a;
                foreach (var f in t.Fields) foreach (var a in f.CustomAttributes) yield return a;
                foreach (var p in t.Properties) foreach (var a in p.CustomAttributes) yield return a;
                foreach (var e in t.Events) foreach (var a in e.CustomAttributes) yield return a;
                foreach (var m in t.Methods)
                {
                    foreach (var a in m.CustomAttributes) yield return a;
                    foreach (var a in m.MethodReturnType.CustomAttributes) yield return a;
                    foreach (var p in m.Parameters) foreach (var a in p.CustomAttributes) yield return a;
                    foreach (var gp in m.GenericParameters) foreach (var a in gp.CustomAttributes) yield return a;
                }
            }
        }
    }

    /// <summary>Finds assemblies by name in the world, trying the Il2Cpp-prefixed name too.</summary>
    sealed class WorldResolver : IAssemblyResolver
    {
        readonly ForeignWorld _world;
        readonly Dictionary<string, AssemblyDefinition> _cache = new(StringComparer.OrdinalIgnoreCase);
        public WorldResolver(ForeignWorld world) => _world = world;

        public AssemblyDefinition Resolve(AssemblyNameReference name) => Resolve(name, new ReaderParameters());

        public AssemblyDefinition Resolve(AssemblyNameReference name, ReaderParameters parameters)
        {
            var a = _world.Find(name.Name) ?? _world.Find("Il2Cpp" + name.Name);
            if (a == null) return null;
            if (_cache.TryGetValue(a.Path, out var d)) return d;
            try { d = AssemblyDefinition.ReadAssembly(a.Path, new ReaderParameters { AssemblyResolver = this, ReadingMode = ReadingMode.Deferred, InMemory = true }); }
            catch { d = null; }
            _cache[a.Path] = d;
            return d;
        }

        public void Dispose()
        {
            foreach (var d in _cache.Values) d?.Dispose();
            _cache.Clear();
        }
    }

    /// <summary>Resolves a type by its original name or, failing that, by where retargeting would point it (needed to
    /// read attribute blobs with enum arguments before the rewrite).</summary>
    sealed class RetargetMetadataResolver : MetadataResolver
    {
        readonly ForeignRetarget _owner;
        public RetargetMetadataResolver(IAssemblyResolver r, ForeignRetarget owner) : base(r) => _owner = owner;

        public override TypeDefinition Resolve(TypeReference type)
        {
            TypeDefinition d = null;
            try { d = base.Resolve(type); } catch { }
            if (d != null) return d;
            var top = type.GetElementType();
            var chain = new Stack<string>();
            while (top.DeclaringType != null) { chain.Push(top.Name); top = top.DeclaringType; }
            if (top.Scope is not AssemblyNameReference ar) return null;
            var found = _owner.Locate(top.Namespace, top.Name, ar.Name);
            if (found == null) return null;
            var def = AssemblyResolver.Resolve(new AssemblyNameReference(found.Value.asm.Name, found.Value.asm.Version))?.MainModule.GetType(found.Value.ns, found.Value.name);
            while (def != null && chain.Count > 0)
            {
                var n = chain.Pop();
                def = def.NestedTypes.FirstOrDefault(x => x.Name == n);
            }
            return def;
        }
    }

    /// <summary>A short, stable fingerprint of a file and everything its rewrite depends on.</summary>
    public static string CacheKey(string file, string stamp)
    {
        using var sha = SHA256.Create();
        using (var fs = File.OpenRead(file))
        {
            var buf = new byte[81920];
            int n;
            while ((n = fs.Read(buf, 0, buf.Length)) > 0) sha.TransformBlock(buf, 0, n, null, 0);
        }
        var tail = Encoding.UTF8.GetBytes("\n" + stamp);
        sha.TransformFinalBlock(tail, 0, tail.Length);
        return Convert.ToHexString(sha.Hash!).ToLowerInvariant()[..16];
    }
}
