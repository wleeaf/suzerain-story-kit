using System.Text.RegularExpressions;

namespace ModKit.Runtime;

/// <summary>
/// Whether a row of a conditional instruction only keeps a text (or other value) up to date, so that it may run again
/// whenever the value is shown (<see cref="TextVersions"/>): one Lua assignment, Variable["X"] = …, whose right side
/// neither reads X (a counter would go up each time it is shown) nor sets anything itself. The one other shape is the
/// editor's text written once, which marks itself written and runs no more after that.
/// Game-independent, so MergeTest checks it.
/// </summary>
public static class TextVersionRow
{
    static readonly Regex Slot = new(@"^\s*Variable\s*\[\s*""([^""]+)""\s*\]\s*=(?!=)", RegexOptions.Compiled);
    static readonly Regex Sets = new(@"\bVariable\s*\[(?:[^\[\]]|\[[^\[\]]*\])*\]\s*=(?!=)", RegexOptions.Compiled);

    /// <summary>The editor marks the instruction of a text written once with this Lua comment.</summary>
    public const string WrittenOnceMark = "-- written once";

    /// <summary>The variable the row keeps up to date, or null when running it again could change something else.</summary>
    public static string Keeps(string instruction)
    {
        var m = Slot.Match(instruction ?? "");
        if (!m.Success) return null;
        var name = m.Groups[1].Value;
        if (instruction.Contains(WrittenOnceMark, StringComparison.Ordinal)) return name;
        var value = instruction.Substring(m.Length);
        if (Regex.IsMatch(value, @"\bVariable\s*\[\s*([""'])" + Regex.Escape(name) + @"\1\s*\]")) return null;
        return Sets.IsMatch(value) || !OneExpression(value) ? null : name;
    }

    static readonly HashSet<string> Opens = new(StringComparer.Ordinal) { "function", "if", "do", "repeat" };
    static readonly HashSet<string> Operators = new(StringComparer.Ordinal) { "and", "or", "not" };

    /// <summary>Whether a piece of Lua is a single expression: no second statement after it (a call, another assignment).
    /// Two values next to each other with no operator between them are two statements; what is inside brackets or a
    /// function belongs to the expression.</summary>
    static bool OneExpression(string s)
    {
        int brackets = 0, blocks = 0, i = 0;
        bool value = false, any = false;   // value: the last thing read ends a value
        bool Value() { if (brackets == 0 && blocks == 0 && value) return false; value = any = true; return true; }
        while (i < s.Length)
        {
            char c = s[i];
            if (char.IsWhiteSpace(c)) { i++; continue; }
            if (c == '-' && i + 1 < s.Length && s[i + 1] == '-')
            {
                if (string.CompareOrdinal(s, i + 2, "[[", 0, 2) == 0) { i = s.IndexOf("]]", i + 4, StringComparison.Ordinal); if (i < 0) return false; i += 2; }
                else while (i < s.Length && s[i] != '\n') i++;
                continue;
            }
            if (c is '"' or '\'')
            {
                int j = i + 1;
                while (j < s.Length && s[j] != c) j += s[j] == '\\' ? 2 : 1;
                if (j >= s.Length || !Value()) return false;
                i = j + 1;
                continue;
            }
            if (c == '[' && i + 1 < s.Length && s[i + 1] == '[' && !value)
            {
                i = s.IndexOf("]]", i + 2, StringComparison.Ordinal);
                if (i < 0 || !Value()) return false;
                i += 2;
                continue;
            }
            if (char.IsLetterOrDigit(c) || c == '_')
            {
                int j = i;
                while (j < s.Length && (char.IsLetterOrDigit(s[j]) || s[j] == '_' || s[j] == '.' && char.IsDigit(c) && j + 1 < s.Length && char.IsDigit(s[j + 1]))) j++;
                var word = s.Substring(i, j - i);
                i = j;
                if (Opens.Contains(word)) { if (blocks == 0 && brackets == 0 && word != "function" || !Value()) return false; blocks++; }
                else if (word is "end" or "until") { if (--blocks < 0) return false; value = true; }
                else if (Operators.Contains(word)) value = false;
                else if (!Value()) return false;
                continue;
            }
            i++;
            switch (c)
            {
                case '(': case '[': case '{': brackets++; value = false; any = true; break;   // a call or an index of the value before it, or a group
                case ')': case ']': case '}': if (--brackets < 0) return false; value = true; break;
                case ';': if (brackets == 0 && blocks == 0) return any && s.Substring(i).Trim().Length == 0; value = false; break;
                default: value = false; break;   // an operator, a dot, a comma
            }
        }
        return any && brackets == 0 && blocks == 0;
    }
}
