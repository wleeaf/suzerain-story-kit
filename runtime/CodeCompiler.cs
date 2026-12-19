using System.Reflection.Metadata;
using System.Reflection.PortableExecutable;
using System.Security.Cryptography;
using System.Text;
using Microsoft.CodeAnalysis;
using Microsoft.CodeAnalysis.CSharp;

namespace ModKit.Runtime;

/// <summary>
/// Compiles a story mod's C# (StoryMods/&lt;mod&gt;/code/**/*.cs) with Roslyn, the C# compiler, into a DLL on disk
/// (StoryMods/.code/&lt;mod&gt;.&lt;hash&gt;.dll), which the kit then loads like any other assembly. The hash covers the sources,
/// the API, the runtime and the game's code, so a mod is compiled once and again only when one of them changes. Kept in
/// a class of its own: Roslyn is only loaded when something has to be compiled. No game or loader types here, so the
/// offline test (tests/CodeTest) compiles the same way.
/// </summary>
public static class CodeCompiler
{
    /// <summary>Raised when the way code is compiled changes, so every cached DLL is compiled again.</summary>
    public const int Scheme = 2;   // 2: Harmony patches fenced (CodeFence), System.IO and System.Threading.Tasks in scope

    /// <summary>What every mod file gets without writing it: the usual namespaces and the API.</summary>
    public const string GlobalUsings =
        "global using System;\nglobal using System.Collections.Generic;\nglobal using System.IO;\nglobal using System.Linq;\nglobal using System.Text;\nglobal using System.Threading.Tasks;\nglobal using StoryKit;\n";

    public sealed class Result
    {
        public bool Ok;
        public string Dll;
        public bool FromCache;
        public long Milliseconds;
        /// <summary>Errors as "code/File.cs(12,5): CS0103: The name 'x' does not exist in the current context".</summary>
        public List<string> Errors = new();
        public List<string> Warnings = new();
        /// <summary>Things the author may want to know that aren't problems with the code (a fence that couldn't be put in).</summary>
        public List<string> Notes = new();
        /// <summary>The Harmony patches the kit wrapped in its fence (<see cref="CodeFence"/>), as "Class.Method".</summary>
        public List<string> Fenced = new();
    }

    /// <summary>The DLL of a mod's code: from the cache when nothing changed, else compiled now.</summary>
    /// <param name="sources">The mod's .cs files (full paths).</param>
    /// <param name="libraries">DLLs the mod ships in code/ (referenced, and loaded by the caller).</param>
    /// <param name="references">Everything else the code may use: the API, the framework, the game's interop assemblies.</param>
    /// <param name="stamp">What else invalidates the cache (the runtime's version, the API's and the game code's ids).</param>
    public static Result Build(string modId, string modDir, IReadOnlyList<string> sources, IReadOnlyList<string> libraries,
        IReadOnlyList<string> references, string cacheDir, string stamp)
    {
        var sw = System.Diagnostics.Stopwatch.StartNew();
        var r = new Result();
        var texts = sources.Select(p => (path: p, rel: Rel(modDir, p), text: StoryMod.ReadText(p))).ToList();
        var asmName = AssemblyNameOf(modId);
        var hash = Hash(texts.Select(t => (t.rel, t.text)), libraries.Select(Rel(modDir)), stamp);
        Directory.CreateDirectory(cacheDir);
        var dll = Path.Combine(cacheDir, $"{SafeFile(modId)}.{hash}.dll");
        r.Dll = dll;
        if (File.Exists(dll)) { r.Ok = true; r.FromCache = true; ReadInfo(r, dll); r.Milliseconds = sw.ElapsedMilliseconds; return r; }
        Compile(r, asmName, texts.Select(t => (t.rel, t.text)).ToList(), libraries, references, cacheDir, modId, dll);
        r.Milliseconds = sw.ElapsedMilliseconds;
        return r;
    }

    // Separate, and never inlined: the JIT loads Roslyn's assemblies for the method that uses its types, so a start
    // where every mod comes from the cache never loads the compiler at all.
    [System.Runtime.CompilerServices.MethodImpl(System.Runtime.CompilerServices.MethodImplOptions.NoInlining)]
    static void Compile(Result r, string asmName, List<(string rel, string text)> texts, IReadOnlyList<string> libraries,
        IReadOnlyList<string> references, string cacheDir, string modId, string dll)
    {
        var parse = new CSharpParseOptions(LanguageVersion.CSharp11);
        var trees = new List<SyntaxTree> { CSharpSyntaxTree.ParseText(GlobalUsings, parse, path: "(global usings)", encoding: Encoding.UTF8) };
        foreach (var t in texts) trees.Add(CSharpSyntaxTree.ParseText(t.text, parse, path: t.rel, encoding: Encoding.UTF8));

        var refs = new List<MetadataReference>();
        var seen = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        foreach (var path in libraries.Concat(references))
        {
            // One assembly per name: the first one wins (the mod's own libraries, then the API, then the framework).
            string name;
            try { name = AssemblyNameOfFile(path); } catch { continue; }
            if (name == null || !seen.Add(name)) continue;
            refs.Add(MetadataReference.CreateFromFile(path));
        }

        var options = new CSharpCompilationOptions(OutputKind.DynamicallyLinkedLibrary,
            optimizationLevel: OptimizationLevel.Release, deterministic: true, nullableContextOptions: NullableContextOptions.Disable,
            allowUnsafe: true, concurrentBuild: false)
            // The interop assemblies are built for the game's own mscorlib; their version mismatches are harmless.
            .WithSpecificDiagnosticOptions(new Dictionary<string, ReportDiagnostic> { ["CS1701"] = ReportDiagnostic.Suppress, ["CS1702"] = ReportDiagnostic.Suppress });
        var comp = CSharpCompilation.Create(asmName, trees, refs, options);
        // The author's sources are checked first, so errors and warnings name their own lines; then the Harmony patches
        // are fenced (CodeFence) and the wrapped sources are what's emitted. Wrapped sources that don't compile (a shape
        // the fence didn't foresee) fall back to the original, with a note.
        Report(r, comp.GetDiagnostics());
        if (r.Errors.Count > 0) { r.Ok = false; return; }
        var emitting = comp;
        try
        {
            var fence = CodeFence.Wrap(comp, parse);
            if (fence.Compilation != null)
            {
                var broken = fence.Compilation.GetDiagnostics().FirstOrDefault(d => d.Severity == DiagnosticSeverity.Error);
                if (broken == null) { emitting = fence.Compilation; r.Fenced = fence.Fenced; }
                else r.Notes.Add($"its Harmony patches run without the kit's fence (the wrapped code doesn't compile: {Describe(broken)}); an exception in one of them goes into the game's code.");
            }
        }
        catch (Exception x) { r.Notes.Add($"its Harmony patches run without the kit's fence ({x.GetType().Name}: {x.Message})."); }
        var tmp = dll + ".tmp";
        Microsoft.CodeAnalysis.Emit.EmitResult emit;
        using (var fs = File.Create(tmp)) emit = emitting.Emit(fs);
        if (!emit.Success) Report(r, emit.Diagnostics.Where(d => d.Severity == DiagnosticSeverity.Error));
        r.Ok = emit.Success;
        if (r.Ok)
        {
            // Older builds of this mod go; the new one takes their place.
            foreach (var old in Directory.GetFiles(cacheDir, SafeFile(modId) + ".*.dll"))
                if (!string.Equals(old, dll, StringComparison.Ordinal)) try { File.Delete(old); File.Delete(old + ".info"); } catch { }
            WriteInfo(r, dll);
            File.Move(tmp, dll, true);
        }
        else try { File.Delete(tmp); } catch { }
    }

    // What a build found besides the DLL (the fenced patches, the notes), kept next to it so a start from the cache
    // says the same: lines "fenced Class.Method" and "note ...".
    static void WriteInfo(Result r, string dll)
    {
        try { File.WriteAllLines(dll + ".info", r.Fenced.Select(f => "fenced " + f).Concat(r.Notes.Select(n => "note " + n.Replace('\n', ' ')))); }
        catch { }
    }

    static void ReadInfo(Result r, string dll)
    {
        try
        {
            if (!File.Exists(dll + ".info")) return;
            foreach (var line in File.ReadAllLines(dll + ".info"))
            {
                if (line.StartsWith("fenced ", StringComparison.Ordinal)) r.Fenced.Add(line[7..]);
                else if (line.StartsWith("note ", StringComparison.Ordinal)) r.Notes.Add(line[5..]);
            }
        }
        catch { }
    }

    static void Report(Result r, IEnumerable<Diagnostic> diagnostics)
    {
        foreach (var d in diagnostics.OrderBy(d => d.Location.SourceTree?.FilePath ?? "").ThenBy(d => d.Location.SourceSpan.Start))
        {
            if (d.Severity == DiagnosticSeverity.Error) r.Errors.Add(Describe(d));
            else if (d.Severity == DiagnosticSeverity.Warning && r.Warnings.Count < 20) r.Warnings.Add(Describe(d));
        }
    }

    static string Describe(Diagnostic d)
    {
        var span = d.Location.GetLineSpan();
        var where = d.Location.IsInSource ? $"{span.Path}({span.StartLinePosition.Line + 1},{span.StartLinePosition.Character + 1})" : "(the mod)";
        return $"{where}: {d.Id}: {d.GetMessage(System.Globalization.CultureInfo.InvariantCulture)}";
    }

    /// <summary>The compiled assembly's name: StoryCode.&lt;mod id&gt; with only letters, digits, _ and . kept.</summary>
    public static string AssemblyNameOf(string modId) => "StoryCode." + new string((modId ?? "mod").Select(c => char.IsLetterOrDigit(c) || c == '_' || c == '.' ? c : '_').ToArray());

    static string SafeFile(string modId) => new string((modId ?? "mod").Select(c => char.IsLetterOrDigit(c) || c is '_' or '-' or '.' ? c : '_').ToArray());

    static Func<string, string> Rel(string modDir) => p => Rel(modDir, p);
    static string Rel(string modDir, string p) => Path.GetRelativePath(modDir, p).Replace('\\', '/');

    static string Hash(IEnumerable<(string rel, string text)> sources, IEnumerable<string> libs, string stamp)
    {
        using var sha = SHA256.Create();
        var sb = new StringBuilder();
        sb.Append("scheme ").Append(Scheme).Append('\n').Append(stamp).Append('\n');
        foreach (var l in libs) sb.Append("lib ").Append(l).Append('\n');
        foreach (var (rel, text) in sources) sb.Append("file ").Append(rel).Append(' ').Append(text.Length).Append('\n').Append(text).Append('\n');
        var h = sha.ComputeHash(Encoding.UTF8.GetBytes(sb.ToString()));
        return Convert.ToHexString(h, 0, 8).ToLowerInvariant();
    }

    /// <summary>An assembly's name from its file, without loading it; null when it isn't a .NET assembly.</summary>
    public static string AssemblyNameOfFile(string path)
    {
        using var fs = File.OpenRead(path);
        using var pe = new PEReader(fs);
        if (!pe.HasMetadata) return null;
        var md = pe.GetMetadataReader();
        return md.IsAssembly ? md.GetString(md.GetAssemblyDefinition().Name) : null;
    }

    /// <summary>An assembly's module id (changes with every different build), for the cache stamp; "" when unreadable.</summary>
    public static string ModuleIdOf(string path)
    {
        try
        {
            using var fs = File.OpenRead(path);
            using var pe = new PEReader(fs);
            var md = pe.GetMetadataReader();
            return md.GetGuid(md.GetModuleDefinition().Mvid).ToString("N");
        }
        catch { return ""; }
    }
}
