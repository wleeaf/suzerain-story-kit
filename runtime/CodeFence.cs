using Microsoft.CodeAnalysis;
using Microsoft.CodeAnalysis.CSharp;
using Microsoft.CodeAnalysis.CSharp.Syntax;

namespace ModKit.Runtime;

/// <summary>
/// The fence around a mod's Harmony patches, put in by the compiler. The kit's fence catches what a mod's code throws
/// when the kit calls it (Start, Update, event handlers), but the game calls a Harmony patch, and an exception there
/// goes into the game's own code. So after a mod compiles cleanly, the body of every Harmony patch method is wrapped:
/// <code>
/// static bool Prefix(...) { if (Fence.Off) return true; try { ...the body... } catch (Exception e) { Fence.Failed(e, "Class.Prefix"); return true; } }
/// </code>
/// and the mod is compiled again from the wrapped sources. <see cref="StoryKit.PatchFence"/> counts the error toward the
/// mod's limit and names the patch once; when the mod's code is switched off, its patches step aside (<c>Off</c>).
///
/// Which methods: Prefix, Postfix and Finalizer by name in a class with [HarmonyPatch] (on the class or one of its
/// methods), and any method marked [HarmonyPrefix], [HarmonyPostfix] or [HarmonyFinalizer] (so a patch applied by hand
/// with harmony.Patch can be fenced too). Attributes are matched by their HarmonyLib types, not by name. Which shapes: a
/// prefix returning bool (the catch returns true: the game's code runs) and any void patch (the catch returns); out
/// parameters get their default. Anything else (a pass-through postfix, a finalizer returning an exception, an
/// iterator, a method without a body) is left as written.
///
/// Errors and warnings always come from the original sources (so their lines are the author's); if the wrapped sources
/// don't compile, the original is used and the reason is noted.
/// </summary>
public static class CodeFence
{
    /// <summary>The class the wrapped code reaches the fence through, added to the mod's assembly.</summary>
    const string FenceRef = "global::StoryKit.Generated.StoryKitPatchFence.F";

    const string FenceSource = """
        namespace StoryKit.Generated
        {
            [global::System.Runtime.CompilerServices.CompilerGenerated]
            internal static class StoryKitPatchFence
            {
                internal static readonly global::StoryKit.PatchFence F = global::StoryKit.PatchFence.For(typeof(StoryKitPatchFence).Assembly);
            }
        }
        """;

    public sealed class Result
    {
        /// <summary>The compilation with the patches wrapped; null when there was nothing to wrap.</summary>
        public CSharpCompilation Compilation;
        /// <summary>The wrapped patches, as "Class.Method".</summary>
        public List<string> Fenced = new();
    }

    public static Result Wrap(CSharpCompilation comp, CSharpParseOptions parse)
    {
        var r = new Result();
        var types = new Types(comp);
        if (types.Patch == null && types.Prefix == null && types.Postfix == null && types.Finalizer == null) return r;   // no Harmony referenced
        var wrapped = comp;
        foreach (var tree in comp.SyntaxTrees)
        {
            var rewriter = new Rewriter(comp.GetSemanticModel(tree), types, parse, r.Fenced);
            var root = rewriter.Visit(tree.GetRoot());
            if (rewriter.Count > 0) wrapped = wrapped.ReplaceSyntaxTree(tree, tree.WithRootAndOptions(root, tree.Options));
        }
        if (r.Fenced.Count == 0) return r;
        r.Compilation = wrapped.AddSyntaxTrees(CSharpSyntaxTree.ParseText(FenceSource, parse, path: "(patch fence)", encoding: System.Text.Encoding.UTF8));
        return r;
    }

    sealed class Types
    {
        public readonly INamedTypeSymbol Patch, Prefix, Postfix, Finalizer;
        public Types(Compilation c)
        {
            Patch = c.GetTypeByMetadataName("HarmonyLib.HarmonyPatch");
            Prefix = c.GetTypeByMetadataName("HarmonyLib.HarmonyPrefix");
            Postfix = c.GetTypeByMetadataName("HarmonyLib.HarmonyPostfix");
            Finalizer = c.GetTypeByMetadataName("HarmonyLib.HarmonyFinalizer");
        }
    }

    enum Kind { None, Prefix, Postfix, Finalizer }

    sealed class Rewriter : CSharpSyntaxRewriter
    {
        readonly SemanticModel _model;
        readonly Types _t;
        readonly CSharpParseOptions _parse;
        readonly List<string> _fenced;
        public int Count;

        public Rewriter(SemanticModel model, Types t, CSharpParseOptions parse, List<string> fenced) { _model = model; _t = t; _parse = parse; _fenced = fenced; }

        public override SyntaxNode VisitMethodDeclaration(MethodDeclarationSyntax node)
        {
            // Patch methods don't nest, so the original node is looked at, and replaced whole.
            if (_model.GetDeclaredSymbol(node) is not IMethodSymbol m) return node;
            var kind = KindOf(m);
            if (kind == Kind.None || (node.Body == null && node.ExpressionBody == null) || m.IsAsync || m.ReturnsByRef || m.ReturnsByRefReadonly) return node;
            if (node.Body != null && node.Body.DescendantNodes().OfType<YieldStatementSyntax>().Any()) return node;
            string fallback;
            if (m.ReturnsVoid) fallback = "return;";
            else if (kind == Kind.Prefix && m.ReturnType.SpecialType == SpecialType.System_Boolean) fallback = "return true;";
            else return node;

            var outs = string.Concat(m.Parameters.Where(p => p.RefKind == RefKind.Out).Select(p => $"{Escape(p.Name)} = default; "));
            var label = $"{m.ContainingType.ToDisplayString(SymbolDisplayFormat.MinimallyQualifiedFormat)}.{m.Name}";
            string body = node.Body != null
                ? node.Body.ToFullString()
                : m.ReturnsVoid ? "{ " + node.ExpressionBody.Expression.ToFullString() + "; }" : "{ return " + node.ExpressionBody.Expression.ToFullString() + "; }";
            var text = $"{{ if ({FenceRef}.Off) {{ {outs}{fallback} }} try {body} catch (global::System.Exception __storyKitPatchError) {{ {FenceRef}.Failed(__storyKitPatchError, {SymbolDisplay.FormatLiteral(label, true)}); {outs}{fallback} }} }}";
            if (SyntaxFactory.ParseStatement(text, options: _parse) is not BlockSyntax block || block.ContainsDiagnostics) return node;
            Count++;
            _fenced.Add(label);
            var trailing = node.Body != null ? node.Body.GetTrailingTrivia() : node.SemicolonToken.TrailingTrivia;
            return node.WithExpressionBody(null).WithSemicolonToken(default).WithBody(block.WithTrailingTrivia(trailing));
        }

        static string Escape(string name) => SyntaxFacts.GetKeywordKind(name) != SyntaxKind.None || SyntaxFacts.GetContextualKeywordKind(name) != SyntaxKind.None ? "@" + name : name;

        Kind KindOf(IMethodSymbol m)
        {
            foreach (var a in m.GetAttributes())
            {
                if (Is(a, _t.Prefix)) return Kind.Prefix;
                if (Is(a, _t.Postfix)) return Kind.Postfix;
                if (Is(a, _t.Finalizer)) return Kind.Finalizer;
            }
            if (m.Name is not ("Prefix" or "Postfix" or "Finalizer") || !IsPatchClass(m.ContainingType)) return Kind.None;
            return m.Name switch { "Prefix" => Kind.Prefix, "Postfix" => Kind.Postfix, _ => Kind.Finalizer };
        }

        bool IsPatchClass(INamedTypeSymbol type) =>
            type.GetAttributes().Any(a => Is(a, _t.Patch)) || type.GetMembers().OfType<IMethodSymbol>().Any(x => x.GetAttributes().Any(a => Is(a, _t.Patch)));

        static bool Is(AttributeData a, INamedTypeSymbol t)
        {
            if (t == null) return false;
            for (var c = a.AttributeClass; c != null; c = c.BaseType)
                if (SymbolEqualityComparer.Default.Equals(c, t)) return true;
            return false;
        }
    }
}
