using System.Text;

namespace ModKit.Runtime;

/// <summary>
/// Right-to-left text for TextMeshPro, which neither joins Arabic letters nor runs a bidi algorithm. Its
/// <c>isRightToLeftText</c> lays a text out from the right, character by character in the order written, so:
/// <list type="bullet">
/// <item><see cref="Shape"/> turns Arabic letters (U+0621–U+064A, and the Persian/Urdu letters پ چ ژ ک گ ی ٱ) into
/// their joined forms (Arabic Presentation Forms-A/B: isolated, final, initial, medial) and lam + alef into one ligature,
/// keeping the order. Harakat are left as they are (TextMeshPro has no mark placement; they sit on the letter before
/// them, roughly).</item>
/// <item><see cref="ForTmp"/> turns runs of left-to-right characters (numbers, Latin words, with the signs that belong
/// to a number) round, so that laid out from the right they read the right way, and mirrors brackets outside them.
/// Rich text tags (&lt;color=…&gt;, &lt;sprite name=…&gt;) are left alone.</item>
/// </list>
/// A translation mod whose texts are already prepared this way ("shaping": "prepared", as Shyizer's Arabic) gets
/// neither; the kit then only turns right-to-left on (<see cref="InterfaceHooks"/>).
/// </summary>
public static class RightToLeft
{
    /// <summary>Whether a text has a letter of a right-to-left script (Hebrew, Arabic, Syriac, Thaana, NKo, ... and the
    /// Arabic presentation forms).</summary>
    public static bool Has(string s)
    {
        if (s == null) return false;
        foreach (var c in s) if (IsRtl(c)) return true;
        return false;
    }

    public static bool IsRtl(char c) => c is >= '֐' and <= 'ࣿ' or >= 'יִ' and <= '﷿' or >= 'ﹰ' and <= '﻿';

    /// <summary>A shaped text, then turned for TextMeshPro's right-to-left layout; texts without right-to-left letters
    /// come back as they are.</summary>
    public static string Prepare(string s) => Has(s) ? ForTmp(Shape(s)) : s;

    // isolated, final, initial, medial (0: the letter has no such form, it joins only to the letter before it)
    static readonly Dictionary<char, (char iso, char fin, char ini, char med)> Forms = new()
    {
        ['ء'] = ('ﺀ', '\0', '\0', '\0'),
        ['آ'] = ('ﺁ', 'ﺂ', '\0', '\0'),
        ['أ'] = ('ﺃ', 'ﺄ', '\0', '\0'),
        ['ؤ'] = ('ﺅ', 'ﺆ', '\0', '\0'),
        ['إ'] = ('ﺇ', 'ﺈ', '\0', '\0'),
        ['ئ'] = ('ﺉ', 'ﺊ', 'ﺋ', 'ﺌ'),
        ['ا'] = ('ﺍ', 'ﺎ', '\0', '\0'),
        ['ب'] = ('ﺏ', 'ﺐ', 'ﺑ', 'ﺒ'),
        ['ة'] = ('ﺓ', 'ﺔ', '\0', '\0'),
        ['ت'] = ('ﺕ', 'ﺖ', 'ﺗ', 'ﺘ'),
        ['ث'] = ('ﺙ', 'ﺚ', 'ﺛ', 'ﺜ'),
        ['ج'] = ('ﺝ', 'ﺞ', 'ﺟ', 'ﺠ'),
        ['ح'] = ('ﺡ', 'ﺢ', 'ﺣ', 'ﺤ'),
        ['خ'] = ('ﺥ', 'ﺦ', 'ﺧ', 'ﺨ'),
        ['د'] = ('ﺩ', 'ﺪ', '\0', '\0'),
        ['ذ'] = ('ﺫ', 'ﺬ', '\0', '\0'),
        ['ر'] = ('ﺭ', 'ﺮ', '\0', '\0'),
        ['ز'] = ('ﺯ', 'ﺰ', '\0', '\0'),
        ['س'] = ('ﺱ', 'ﺲ', 'ﺳ', 'ﺴ'),
        ['ش'] = ('ﺵ', 'ﺶ', 'ﺷ', 'ﺸ'),
        ['ص'] = ('ﺹ', 'ﺺ', 'ﺻ', 'ﺼ'),
        ['ض'] = ('ﺽ', 'ﺾ', 'ﺿ', 'ﻀ'),
        ['ط'] = ('ﻁ', 'ﻂ', 'ﻃ', 'ﻄ'),
        ['ظ'] = ('ﻅ', 'ﻆ', 'ﻇ', 'ﻈ'),
        ['ع'] = ('ﻉ', 'ﻊ', 'ﻋ', 'ﻌ'),
        ['غ'] = ('ﻍ', 'ﻎ', 'ﻏ', 'ﻐ'),
        ['ـ'] = ('ـ', 'ـ', 'ـ', 'ـ'),
        ['ف'] = ('ﻑ', 'ﻒ', 'ﻓ', 'ﻔ'),
        ['ق'] = ('ﻕ', 'ﻖ', 'ﻗ', 'ﻘ'),
        ['ك'] = ('ﻙ', 'ﻚ', 'ﻛ', 'ﻜ'),
        ['ل'] = ('ﻝ', 'ﻞ', 'ﻟ', 'ﻠ'),
        ['م'] = ('ﻡ', 'ﻢ', 'ﻣ', 'ﻤ'),
        ['ن'] = ('ﻥ', 'ﻦ', 'ﻧ', 'ﻨ'),
        ['ه'] = ('ﻩ', 'ﻪ', 'ﻫ', 'ﻬ'),
        ['و'] = ('ﻭ', 'ﻮ', '\0', '\0'),
        ['ى'] = ('ﻯ', 'ﻰ', '\0', '\0'),
        ['ي'] = ('ﻱ', 'ﻲ', 'ﻳ', 'ﻴ'),
        ['ٱ'] = ('ﭐ', 'ﭑ', '\0', '\0'),
        ['پ'] = ('ﭖ', 'ﭗ', 'ﭘ', 'ﭙ'),
        ['چ'] = ('ﭺ', 'ﭻ', 'ﭼ', 'ﭽ'),
        ['ژ'] = ('ﮊ', 'ﮋ', '\0', '\0'),
        ['ک'] = ('ﮎ', 'ﮏ', 'ﮐ', 'ﮑ'),
        ['گ'] = ('ﮒ', 'ﮓ', 'ﮔ', 'ﮕ'),
        ['ی'] = ('ﯼ', 'ﯽ', 'ﯾ', 'ﯿ'),
    };

    // lam + alef: (isolated, final) ligature by the alef
    static readonly Dictionary<char, (char iso, char fin)> LamAlef = new()
    {
        ['آ'] = ('ﻵ', 'ﻶ'), ['أ'] = ('ﻷ', 'ﻸ'),
        ['إ'] = ('ﻹ', 'ﻺ'), ['ا'] = ('ﻻ', 'ﻼ'),
    };

    /// <summary>Harakat and other marks that sit on a letter and don't break its joining.</summary>
    static bool Transparent(char c) => c is >= 'ً' and <= 'ٟ' or 'ٰ' or >= 'ۖ' and <= 'ۭ';

    /// <summary>Whether the letter joins to the one after it (dual-joining, or tatweel).</summary>
    static bool JoinsOn(char c) => Forms.TryGetValue(c, out var f) && f.ini != '\0';

    /// <summary>Where the rich text tag that starts at <paramref name="i"/> ends (the index after '&gt;'), or -1.</summary>
    static int TagEnd(string s, int i)
    {
        if (s[i] != '<' || i + 1 >= s.Length || !(char.IsLetter(s[i + 1]) || s[i + 1] is '/' or '#')) return -1;
        for (int j = i + 1; j < s.Length; j++)
        {
            if (s[j] == '>') return j + 1;
            if (s[j] == '<' || s[j] == '\n') return -1;
        }
        return -1;
    }

    /// <summary>Arabic letters in their joined forms, in the order written. Other characters, tags and letters already in
    /// presentation forms stay as they are.</summary>
    public static string Shape(string s)
    {
        if (string.IsNullOrEmpty(s)) return s;
        bool any = false;
        foreach (var c in s) if (Forms.ContainsKey(c)) { any = true; break; }
        if (!any) return s;
        // characters inside tags: a tag in a word (a coloured name, "ال<color=#5ff>ريزي</color>ة") doesn't break
        // the joining, so letters look past it to their neighbours
        var inTag = new bool[s.Length];
        for (int p = 0; p < s.Length;)
        {
            int e = TagEnd(s, p);
            if (e < 0) { p++; continue; }
            for (int q = p; q < e; q++) inTag[q] = true;
            p = e;
        }
        var sb = new StringBuilder(s.Length);
        int i = 0;
        while (i < s.Length)
        {
            char c = s[i];
            if (inTag[i] || !Forms.TryGetValue(c, out var f)) { sb.Append(c); i++; continue; }
            bool prevJoins = false;
            for (int k = i - 1; k >= 0; k--)
            {
                if (inTag[k] || Transparent(s[k])) continue;
                prevJoins = JoinsOn(s[k]);
                break;
            }
            int next = i + 1;
            while (next < s.Length && (inTag[next] || Transparent(s[next]))) next++;
            // lam-alef is one glyph: only when the two letters are written next to each other
            if (c == 'ل' && next == i + 1 && next < s.Length && LamAlef.TryGetValue(s[next], out var la))
            {
                sb.Append(prevJoins ? la.fin : la.iso);
                i = next + 1;
                continue;
            }
            bool nextJoins = f.ini != '\0' && next < s.Length && Forms.ContainsKey(s[next]);
            sb.Append(prevJoins && nextJoins ? f.med : prevJoins ? (f.fin != '\0' ? f.fin : f.iso) : nextJoins ? f.ini : f.iso);
            i++;
        }
        return sb.ToString();
    }

    static bool StrongLtr(char c) => char.IsLetterOrDigit(c) && !IsRtl(c);
    /// <summary>The digits Arabic and Persian write with: they stand in the right-to-left blocks, but a number of them reads
    /// left to right like any other.</summary>
    static bool ArabicDigit(char c) => c is >= '\u0660' and <= '\u0669' or >= '\u06F0' and <= '\u06F9';
    /// <summary>What may stand inside a number, between two digits: a decimal or thousands mark, a date's or time's.</summary>
    static bool InNumber(char c) => c is '.' or ',' or '/' or ':' or '\u066B' or '\u066C';
    static char Mirror(char c) => c switch { '(' => ')', ')' => '(', '[' => ']', ']' => '[', '{' => '}', '}' => '{', '«' => '»', '»' => '«', _ => c };

    /// <summary>A text written left to right in memory, made ready for TextMeshPro's right-to-left layout: each run of
    /// left-to-right characters (from its first letter or digit to its last, with the spaces and punctuation between,
    /// a sign before a number and a % after it) is turned round, and brackets outside such runs are mirrored. Runs end
    /// at a line break, a tag and a right-to-left letter. A number in Arabic or Persian digits is a run of its own.</summary>
    public static string ForTmp(string s)
    {
        if (string.IsNullOrEmpty(s)) return s;
        var a = s.ToCharArray();
        int i = 0;
        while (i < a.Length)
        {
            int t = TagEnd(s, i);
            if (t > 0) { i = t; continue; }
            if (ArabicDigit(a[i]))
            {
                int e = i + 1;
                while (e < a.Length && (ArabicDigit(a[e]) || InNumber(a[e]) && e + 1 < a.Length && ArabicDigit(a[e + 1]))) e++;
                Array.Reverse(a, i, e - i);
                i = e;
                continue;
            }
            if (!StrongLtr(a[i])) { a[i] = Mirror(a[i]); i++; continue; }
            int start = i, last = i, j = i + 1;
            while (j < a.Length && a[j] != '\n' && !IsRtl(a[j]) && TagEnd(s, j) < 0)
            {
                if (StrongLtr(a[j])) last = j;
                j++;
            }
            int end = last;
            if (char.IsDigit(a[start]) && start > 0 && a[start - 1] is '-' or '+' or '−' or '$' or '€' or '£' or '#' &&
                (start < 2 || !StrongLtr(a[start - 2])))
            {
                start--;
                a[start] = s[start]; // not mirrored: a sign
            }
            if (char.IsDigit(a[end]) && end + 1 < a.Length && a[end + 1] == '%') end++;
            Array.Reverse(a, start, end - start + 1);
            i = end + 1;
        }
        return new string(a);
    }
}
