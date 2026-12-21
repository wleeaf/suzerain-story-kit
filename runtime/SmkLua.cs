using System.Text;
using System.Text.RegularExpressions;

namespace ModKit.Runtime;

/// <summary>
/// The 3.1 Lua an SMK mod gives a conversation node (Dialogue System conditions and scripts, sequencer commands, text
/// markup), as Suzerain 4.0 writes the same things: articy-style expressions, stage directions and plain text. A C# port
/// of tools/zille-import/lua.ts.
///   Variable["A"] == true and (Variable["B"] == true) == false   ->  A == true && (B == true) == false
///   Variable["N"] = (Variable["N"] or 0) + (2);                    ->  N += 2;
/// A condition the stand-in can't say exactly is refused (never dropped silently); a script statement it can't say is
/// left out and reported.
/// </summary>
public static class SmkLua
{
    public sealed class Result
    {
        public string Code = "";
        public readonly List<string> Problems = new();
        /// <summary>A condition: translated exactly (no problems). A script: always usable, maybe with statements left out.</summary>
        public bool Ok => Problems.Count == 0;
    }

    enum K { Id, Str, Num, Op, Var, End }
    readonly record struct Tok(K K, string V);

    static readonly string[] Operators = { "==", "~=", "<=", ">=", "..", "(", ")", ",", ";", "=", "<", ">", "+", "-", "*", "/", "%", "{", "}", "[", "]", ".", ":", "#" };

    static List<Tok> Lex(string src)
    {
        var o = new List<Tok>();
        int i = 0;
        while (i < src.Length)
        {
            char c = src[i];
            if (char.IsWhiteSpace(c)) { i++; continue; }
            if (string.CompareOrdinal(src, i, "--", 0, 2) == 0) { while (i < src.Length && src[i] != '\n') i++; continue; }
            if (string.CompareOrdinal(src, i, "Variable[\"", 0, 10) == 0 || string.CompareOrdinal(src, i, "Variable['", 0, 10) == 0)
            {
                char q = src[i + 9];
                int j = src.IndexOf(q + "]", i + 10, StringComparison.Ordinal);
                if (j < 0) throw new FormatException("an unclosed Variable[...]");
                o.Add(new Tok(K.Var, src.Substring(i + 10, j - i - 10)));
                i = j + 2;
                continue;
            }
            if (c == '"' || c == '\'')
            {
                int j = i + 1; var s = new StringBuilder();
                while (j < src.Length && src[j] != c)
                {
                    if (src[j] == '\\' && j + 1 < src.Length) { s.Append(src[j]).Append(src[j + 1]); j += 2; }
                    else s.Append(src[j++]);
                }
                if (j >= src.Length) throw new FormatException("an unclosed text");
                o.Add(new Tok(K.Str, s.ToString()));
                i = j + 1;
                continue;
            }
            if (c is >= '0' and <= '9')
            {
                var m = Regex.Match(src.Substring(i), "^[0-9]+(\\.[0-9]+)?");
                o.Add(new Tok(K.Num, m.Value)); i += m.Length; continue;
            }
            // Lua's names are ASCII letters; any other letter (outside a text) is no Lua, and is said below.
            if (c is >= 'a' and <= 'z' or >= 'A' and <= 'Z' or '_')
            {
                var m = Regex.Match(src.Substring(i), "^[A-Za-z_][A-Za-z0-9_]*");
                o.Add(new Tok(K.Id, m.Value)); i += m.Length; continue;
            }
            var op = Operators.FirstOrDefault(x => string.CompareOrdinal(src, i, x, 0, x.Length) == 0);
            if (op == null) throw new FormatException($"unexpected \"{c}\"");
            o.Add(new Tok(K.Op, op));
            i += op.Length;
        }
        o.Add(new Tok(K.End, ""));
        return o;
    }

    abstract record Ex;
    sealed record VarEx(string Name) : Ex;
    sealed record Lit(string V) : Ex;
    sealed record Un(string Op, Ex A) : Ex;
    sealed record Bin(string Op, Ex A, Ex B) : Ex;
    sealed record Call(string Fn, List<Ex> Args) : Ex;
    sealed record Or0(string Name, string Def) : Ex;

    sealed class Parser
    {
        public int P;
        public readonly List<Tok> T;
        public readonly List<string> Problems;
        public Parser(List<Tok> t, List<string> problems) { T = t; Problems = problems; }
        public Tok Cur => T[P];
        public bool Is(string v) => (Cur.K == K.Op || Cur.K == K.Id) && Cur.V == v;
        public bool Eat(string v) { if (Is(v)) { P++; return true; } return false; }
        public void Need(string v) { if (!Eat(v)) throw new FormatException($"expected \"{v}\" but found \"{Cur.V}\""); }
        public Ex Expr() => Or();
        Ex Or() { var a = And(); while (Eat("or")) a = new Bin("||", a, And()); return a; }
        Ex And() { var a = Cmp(); while (Eat("and")) a = new Bin("&&", a, Cmp()); return a; }
        Ex Cmp()
        {
            var a = Add();
            for (; ; )
            {
                var op = new[] { "==", "~=", "<=", ">=", "<", ">" }.FirstOrDefault(Is);
                if (op == null) return a;
                P++;
                a = new Bin(op == "~=" ? "!=" : op, a, Add());
            }
        }
        Ex Add()
        {
            var a = Mul();
            for (; ; )
            {
                if (Eat("..")) { a = new Bin("..", a, Mul()); continue; }
                var op = new[] { "+", "-" }.FirstOrDefault(Is);
                if (op == null) return a;
                P++;
                a = new Bin(op, a, Mul());
            }
        }
        Ex Mul()
        {
            var a = Unary();
            for (; ; ) { var op = new[] { "*", "/", "%" }.FirstOrDefault(Is); if (op == null) return a; P++; a = new Bin(op, a, Unary()); }
        }
        Ex Unary()
        {
            if (Eat("not")) return new Un("!", Unary());
            if (Eat("-")) return new Un("-", Unary());
            return Primary();
        }
        Ex Primary()
        {
            var t = Cur;
            if (t.K == K.Var) { P++; return new VarEx(t.V); }
            if (t.K == K.Str) { P++; return new Lit(Quote(Unescape(t.V))); }
            if (t.K == K.Num) { P++; return new Lit(t.V); }
            if (t.K == K.Id)
            {
                if (t.V is "true" or "false") { P++; return new Lit(t.V); }
                if (t.V == "nil") { P++; return new Lit("nil"); }
                P++;
                var fn = t.V;
                while (Eat(".")) { fn += "." + Cur.V; P++; }
                if (Eat("("))
                {
                    var args = new List<Ex>();
                    while (!Is(")")) { args.Add(Expr()); if (!Eat(",")) break; }
                    Need(")");
                    return new Call(fn, args);
                }
                throw new FormatException($"a Lua name \"{fn}\" the stand-in cannot read");
            }
            if (Eat("("))
            {
                // (Variable["X"] or <default>): the variable itself in 4.0
                int save = P;
                if (Cur.K == K.Var && T[P + 1].V == "or")
                {
                    var name = Cur.V;
                    P += 2;
                    var d = Cur;
                    if ((d.K == K.Num || d.K == K.Id || d.K == K.Str) && T[P + 1].V == ")")
                    {
                        P += 2;
                        return new Or0(name, d.K == K.Str ? Quote(d.V) : d.V);
                    }
                    P = save;
                }
                var e = Expr();
                Need(")");
                return e;
            }
            throw new FormatException($"unexpected \"{t.V}\"");
        }
    }

    /// <summary>What a Lua text says: \n and \t are a line break and a tab, any other escaped character is itself.</summary>
    static string Unescape(string s) => Regex.Replace(s, @"\\(.)", m => m.Groups[1].Value switch { "n" => "\n", "t" => "\t", var c => c }, RegexOptions.Singleline);

    static string Quote(string s)
    {
        var sb = new StringBuilder("\"");
        foreach (var ch in s) sb.Append(ch switch { '"' => "\\\"", '\\' => "\\\\", '\n' => "\\n", _ => ch.ToString() });
        return sb.Append('"').ToString();
    }

    static readonly Dictionary<string, int> Prec = new() { ["||"] = 1, ["&&"] = 2, ["=="] = 3, ["!="] = 3, ["<"] = 3, [">"] = 3, ["<="] = 3, [">="] = 3, ["+"] = 4, ["-"] = 4, [".."] = 4, ["*"] = 5, ["/"] = 5, ["%"] = 5 };

    /// <summary>Lua function names 3.1 used that 4.0 calls differently.</summary>
    public static readonly Dictionary<string, string> Rename = new(StringComparer.Ordinal) { ["PlayLoopedMusic"] = "PlayMusic" };

    /// <summary>Lua mode: the code stays MoonSharp Lua, every variable Variable["X"]. The game's conversion
    /// (LuaEngine.ConvertExpression) knows only declared variables, and passes a text holding "Variable[" to Lua as it
    /// is; a variable an SMK mod registered is not declared, so a condition or script that uses one is written so.</summary>
    static bool NeedsLua(List<Tok> toks, Func<string, string> typeOf) =>
        typeOf != null && toks.Any(t => t.K == K.Var && typeOf(t.V) == null);

    static string LuaVar(string name) => $"Variable[{Quote(name)}]";

    static string Show(Ex e, Func<string, string> typeOf, List<string> problems, int parent = 0, bool lua = false)
    {
        switch (e)
        {
            case VarEx v: return lua ? LuaVar(v.Name) : v.Name;
            case Lit l:
                if (!lua && l.V == "nil") problems.Add("compares with nil");
                return l.V;
            case Or0 o when lua: return $"({LuaVar(o.Name)} or {o.Def})";
            case Or0 o:
            {
                var type = typeOf?.Invoke(o.Name);
                bool plain = o.Def is "0" or "false" or "\"\"";
                var own = type switch { "Integer" or "Float" => "0", "Boolean" => "false", "String" => "\"\"", _ => null };
                if (!plain || own != null && own != o.Def) problems.Add($"reads {o.Name} with the default {o.Def}");
                return o.Name;
            }
            case Un u: return (lua && u.Op == "!" ? "not " : u.Op) + Show(u.A, typeOf, problems, 6, lua);
            case Call c: return $"{(Rename.TryGetValue(c.Fn, out var r) ? r : c.Fn)}({string.Join(", ", c.Args.Select(a => Show(a, typeOf, problems, 0, lua)))})";
            case Bin b:
            {
                int p = Prec[b.Op];
                // Comparisons don't chain in the game's expressions: a comparison inside one keeps its brackets.
                int left = p == 3 ? 4 : p;
                var op = b.Op;
                if (lua) op = op switch { "&&" => "and", "||" => "or", "!=" => "~=", _ => op };
                else if (op == "..") { problems.Add("joins texts with \"..\""); op = "+"; }
                var s = $"{Show(b.A, typeOf, problems, left, lua)} {op} {Show(b.B, typeOf, problems, p + 1, lua)}";
                return p < parent ? $"({s})" : s;
            }
        }
        throw new InvalidOperationException();
    }

    /// <summary>A Lua condition as an expression. <paramref name="typeOf"/>: a declared variable's type (Boolean,
    /// Integer, Float, String) or null.</summary>
    public static Result Condition(string src, Func<string, string> typeOf = null)
    {
        var r = new Result();
        if (string.IsNullOrWhiteSpace(src)) return r;
        try
        {
            var toks = Lex(src);
            var p = new Parser(toks, r.Problems);
            var e = p.Expr();
            if (p.Cur.K != K.End) throw new FormatException($"unexpected \"{p.Cur.V}\"");
            r.Code = Show(e, typeOf, r.Problems, 0, NeedsLua(toks, typeOf));
        }
        catch (FormatException x) { r.Code = ""; r.Problems.Add($"condition not converted ({x.Message}): {src}"); }
        return r;
    }

    /// <summary>A Lua script as instructions ("X = 1; Y += 2; Fn(a);", and "if … then … end"). A statement that can't be
    /// converted is left out and reported.</summary>
    public static Result Script(string src, Func<string, string> typeOf = null)
    {
        var r = new Result();
        if (string.IsNullOrWhiteSpace(src)) return r;
        List<Tok> toks;
        try { toks = Lex(src); }
        catch (FormatException x) { r.Problems.Add($"script not converted ({x.Message}): {src}"); return r; }
        var p = new Parser(toks, r.Problems);
        bool lua = NeedsLua(toks, typeOf);
        var outList = new List<string>();
        bool Ends() => p.Cur.K == K.End || p.Is("end") || p.Is("else") || p.Is("elseif");
        string Block()
        {
            var list = new List<string>();
            while (!Ends()) { if (p.Eat(";")) continue; list.Add(Statement()); }
            return string.Join(" ", list);
        }
        string Tail()
        {
            var cond = Show(p.Expr(), typeOf, r.Problems, 0, lua);
            p.Need("then");
            var then = Block();
            if (p.Eat("elseif")) return $"{cond} then {then} elseif {Tail()}";
            if (p.Eat("else")) { var els = Block(); p.Need("end"); return $"{cond} then {then} else {els} end"; }
            p.Need("end");
            return $"{cond} then {then} end";
        }
        string Statement()
        {
            if (p.Eat("if")) return "if " + Tail();
            if (p.Is("for") || p.Is("while") || p.Is("local") || p.Is("function") || p.Is("return")) throw new FormatException($"\"{p.Cur.V}\" statements");
            if (p.Cur.K == K.Var && p.T[p.P + 1].V == "=")
            {
                var name = p.Cur.V;
                p.P += 2;
                var v = p.Expr();
                if (lua) return $"{LuaVar(name)} = {Show(v, typeOf, r.Problems, 0, true)};";
                // X = (X or 0) + (n)  ->  X += n
                if (v is Bin b && (b.Op == "+" || b.Op == "-") && (b.A is Or0 o && o.Name == name || b.A is VarEx ve && ve.Name == name))
                    return $"{name} {b.Op}= {Show(b.B, typeOf, r.Problems)};";
                return $"{name} = {Show(v, typeOf, r.Problems)};";
            }
            var e = p.Expr();
            if (e is not Call) throw new FormatException("a statement that is not an assignment or a call");
            return Show(e, typeOf, r.Problems, 0, lua) + ";";
        }
        while (p.Cur.K != K.End)
        {
            if (p.Eat(";")) continue;
            int start = p.P;
            try
            {
                if (p.Is("end") || p.Is("else") || p.Is("elseif")) throw new FormatException($"an \"{p.Cur.V}\" without its \"if\"");
                outList.Add(Statement());
            }
            catch (FormatException x)
            {
                // Skip to the end of this statement and report it.
                int depth = 0;
                p.P = start;
                int from = p.P;
                while (p.Cur.K != K.End)
                {
                    var v = p.Cur.V;
                    if (p.Cur.K == K.Id && v is "if" or "function" or "for" or "while") depth++;
                    if (v == "end" && p.Cur.K == K.Id) { depth--; p.P++; if (depth <= 0) break; continue; }
                    if (v == ";" && depth == 0) break;
                    p.P++;
                }
                if (p.P == from) p.P++;
                r.Problems.Add($"left out ({x.Message}): {string.Join(" ", p.T.Skip(from).Take(p.P - from).Select(t => t.K == K.Var ? $"Variable[\"{t.V}\"]" : t.K == K.Str ? Quote(t.V) : t.V))}");
            }
        }
        r.Code = string.Join("\n", outList);
        return r;
    }

    /// <summary>
    /// A 3.1 sequence (Pixel Crushers sequencer commands, as SMK's ConversationNodeSequenceBuilder writes them) as 4.0
    /// stage directions: AddConversant(x) and RemoveConversant(x) take the name in quotes, PlaySceneMusic(Category) is the
    /// game's scene music S_Category with its loop, PlaySoundEffect(x) takes it in quotes. WaitForMessage(Continue) and
    /// Continue() have no 4.0 form and need none (every line waits for Continue; a node without a line goes on); a
    /// one-argument SetRichPresenceData and anything else are left out and reported.
    /// </summary>
    public static Result Sequence(string seq)
    {
        var r = new Result();
        var calls = new List<string>();
        foreach (var raw in (seq ?? "").Split(';'))
        {
            var cmd = raw.Trim();
            if (cmd.Length == 0) continue;
            var m = Regex.Match(cmd, "^([A-Za-z]+)\\s*\\((.*)\\)$", RegexOptions.Singleline);
            if (!m.Success) { r.Problems.Add($"a sequencer command the stand-in can't read: {cmd}"); continue; }
            var fn = m.Groups[1].Value;
            var arg = m.Groups[2].Value.Trim().Trim('"', '\'').Trim();
            switch (fn)
            {
                case "AddConversant" or "RemoveConversant" or "PlaySoundEffect" when arg.Length > 0:
                    calls.Add($"{fn}({Quote(arg)})"); break;
                case "PlaySceneMusic" when Regex.IsMatch(arg, "^[A-Za-z0-9_]+$"):
                    var track = arg.StartsWith("S_", StringComparison.Ordinal) ? arg : "S_" + arg;
                    calls.Add($"PlayMusic({Quote(track)}, {Quote(track + "_Loop")})"); break;
                case "Continue" when arg.Length == 0:
                case "WaitForMessage" when arg == "Continue":
                    break;
                case "SetRichPresenceData":
                    r.Problems.Add($"left out (4.0's rich presence takes three values): {cmd}"); break;
                default:
                    r.Problems.Add($"a sequencer command with no 4.0 stage direction: {cmd}"); break;
            }
        }
        r.Code = string.Join("; ", calls) + (calls.Count > 0 ? ";" : "");
        return r;
    }

    /// <summary>A line's text: the Dialogue System's emphasis tags ([em1]…[/em1]) go (4.0 has no such styles);
    /// [var=X] and [lua(…)] stay as written and are reported (4.0 doesn't fill them in).</summary>
    public static Result Text(string text)
    {
        var r = new Result();
        if (text == null) return r;
        var s = Regex.Replace(text, "\\[/?em[0-9]\\]", "");
        foreach (Match m in Regex.Matches(s, "\\[(var|lua)[=(][^\\]]*\\]")) r.Problems.Add($"the text has {m.Value}, which the game shows as written");
        r.Code = s;
        return r;
    }
}
