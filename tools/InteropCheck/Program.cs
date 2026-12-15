// InteropCheck <ModKit.Runtime.dll> <interop folder>
// Lists the members of the game's interop assemblies the runtime calls but the folder's set lacks, and exits 1 if
// there are any. KitLoader generates the set on the player's machine without Unity's own libraries (it can't ship
// them), so methods IL2CPP stripped from the game are not in it: ImageConversion.LoadImage(tex, bytes, bool) and
// ScreenCapture.CaptureScreenshot(path), for example. A call to one compiles against a set made with Unity's
// libraries (KitLoader/unity-libs, or an older loader's set) and fails in the game with MissingMethodException.
// Run it on the release build against a plain <game>/KitLoader/Interop before a release.
using System.Collections.Immutable;
using System.Reflection.Metadata;
using System.Reflection.PortableExecutable;
using System.Text.RegularExpressions;

if (args.Length != 2) { Console.Error.WriteLine("usage: InteropCheck <ModKit.Runtime.dll> <interop folder>"); return 2; }
var md = new PEReader(File.OpenRead(args[0])).GetMetadataReader();
var sets = new Dictionary<string, MetadataReader>();
int n = 0, missing = 0;
foreach (var h in md.MemberReferences)
{
    var m = md.GetMemberReference(h);
    if (m.Parent.Kind != HandleKind.TypeReference) continue;
    var tr = md.GetTypeReference((TypeReferenceHandle)m.Parent);
    if (tr.ResolutionScope.Kind != HandleKind.AssemblyReference) continue;
    var asm = md.GetString(md.GetAssemblyReference((AssemblyReferenceHandle)tr.ResolutionScope).Name);
    var path = Path.Combine(args[1], asm + ".dll");
    if (!File.Exists(path)) continue;   // not an interop assembly (the BCL, Harmony, the loader)
    if (!sets.TryGetValue(asm, out var r)) sets[asm] = r = new PEReader(File.OpenRead(path)).GetMetadataReader();
    string type = md.GetString(tr.Name), ns = md.GetString(tr.Namespace), name = md.GetString(m.Name);
    bool method = m.GetKind() == MemberReferenceKind.Method;
    var want = method ? Sig.Of(m.DecodeMethodSignature(new Sig(md), null).ParameterTypes) : null;
    n++;
    bool found = false;
    foreach (var th in r.TypeDefinitions)
    {
        var t = r.GetTypeDefinition(th);
        if (r.GetString(t.Name) != type || r.GetString(t.Namespace) != ns) continue;
        if (!method) { foreach (var fh in t.GetFields()) found |= r.GetString(r.GetFieldDefinition(fh).Name) == name; continue; }
        foreach (var mh in t.GetMethods())
        {
            var d = r.GetMethodDefinition(mh);
            if (r.GetString(d.Name) == name && Sig.Of(d.DecodeSignature(new Sig(r), null).ParameterTypes) == want) found = true;
        }
    }
    if (!found) { missing++; Console.WriteLine($"missing: {asm}: {ns}.{type}.{name}{(method ? $"({want})" : "")}"); }
}
Console.WriteLine($"{n} references into the interop set, {missing} missing");
return missing == 0 ? 0 : 1;

/// <summary>Parameter types as text, without assembly names (a type of the same assembly is a definition there).</summary>
sealed class Sig : ISignatureTypeProvider<string, object>
{
    readonly MetadataReader _r;
    public Sig(MetadataReader r) => _r = r;
    public static string Of(ImmutableArray<string> ps) => string.Join(", ", ps);
    public string GetArrayType(string e, ArrayShape s) => e + "[" + new string(',', s.Rank - 1) + "]";
    public string GetByReferenceType(string e) => e + "&";
    public string GetFunctionPointerType(MethodSignature<string> s) => "fnptr";
    public string GetGenericInstantiation(string g, ImmutableArray<string> a) => g + "<" + string.Join(",", a) + ">";
    public string GetGenericMethodParameter(object c, int i) => "!!" + i;
    public string GetGenericTypeParameter(object c, int i) => "!" + i;
    public string GetModifiedType(string mod, string u, bool req) => u;
    public string GetPinnedType(string e) => e;
    public string GetPointerType(string e) => e + "*";
    public string GetPrimitiveType(PrimitiveTypeCode c) => c.ToString();
    public string GetSZArrayType(string e) => e + "[]";
    public string GetTypeFromDefinition(MetadataReader m, TypeDefinitionHandle h, byte k) { var t = m.GetTypeDefinition(h); return Full(m.GetString(t.Namespace), m.GetString(t.Name)); }
    public string GetTypeFromReference(MetadataReader m, TypeReferenceHandle h, byte k) { var t = m.GetTypeReference(h); return Full(m.GetString(t.Namespace), m.GetString(t.Name)); }
    public string GetTypeFromSpecification(MetadataReader m, object c, TypeSpecificationHandle h, byte k) => "spec";
    static string Full(string ns, string n) => ns.Length > 0 ? ns + "." + n : n;
}
