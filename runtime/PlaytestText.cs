using System.Text;
using Il2CppTMPro;
using UnityEngine;

namespace ModKit.Runtime;

/// <summary>For translations: at each screenshot of a playtest, every text on screen is read for letters its font
/// doesn't have (drawn from another font of the game's, not one a mod brought, or as a box) and for text that doesn't fit its place. Each finding is written
/// once to playtest/texts.txt, with the screenshot it was first seen in.</summary>
static class PlaytestText
{
    static readonly HashSet<string> _said = new();

    public static void Look(string dir, string shot)
    {
        try
        {
            var sb = new StringBuilder();
            foreach (var t in UnityEngine.Object.FindObjectsOfType<TMP_Text>())
            {
                try { One(t, sb, shot); } catch (Exception e) { Add(sb, "error " + e.Message, shot); }
            }
            if (sb.Length > 0) File.AppendAllText(Path.Combine(dir, "texts.txt"), sb.ToString());
        }
        catch (Exception e) { Plugin.Log.Warning("[Playtest] texts: " + e.Message); }
    }

    static void One(TMP_Text t, StringBuilder sb, string shot)
    {
        if (t == null || !t.isActiveAndEnabled || t.color.a < 0.05f || string.IsNullOrWhiteSpace(t.text)) return;
        var info = t.textInfo; var font = t.font;
        if (info == null || font == null || info.characterCount == 0) return;
        var from = new Dictionary<string, SortedSet<char>>();
        var chars = info.characterInfo; int n = Math.Min(info.characterCount, chars.Length);
        for (int i = 0; i < n; i++)
        {
            var c = chars[i];
            if (c.elementType != TMP_TextElementType.Character || char.IsWhiteSpace(c.character) || c.character == '\u200B') continue;
            var f = c.fontAsset;
            string other = c.character == '\u25A1' ? "NO FONT" : f != null && f.Pointer != font.Pointer && !f.name.StartsWith("StoryKit ") ? f.name : null;
            if (other == null) continue;
            if (!from.TryGetValue(other, out var set)) from[other] = set = new();
            set.Add(c.character);
        }
        var words = t.text.Replace("\n", "\\n"); if (words.Length > 70) words = words[..70] + "…";
        foreach (var (other, set) in from) foreach (var ch in set) Add(sb, $"font {font.name}: {ch} from {other}", $"{shot} | {words}");
        var r = t.rectTransform.rect;
        // Only what a player would see cut or running over: a text wider or higher than its place by more than a few units.
        float w = t.renderedWidth - r.width, h = t.renderedHeight - r.height;
        bool cut = t.isTextTruncated || (t.isTextOverflowing && t.overflowMode != TextOverflowModes.Overflow);
        if (cut || w > 4 || h > 8) Add(sb, $"{(cut ? "cut" : "over")} {PathOf(t.transform)} by {Math.Max(0, w):0} x {Math.Max(0, h):0} ({t.fontSize:0} in {font.name}): {words}", shot);
        // One word broken over two lines.
        for (int i = 1; i < n; i++)
            if (chars[i].lineNumber != chars[i - 1].lineNumber && char.IsLetter(chars[i].character) && char.IsLetter(chars[i - 1].character))
            { Add(sb, $"broken word {PathOf(t.transform)}: {words}", shot); break; }
    }

    static string PathOf(Transform t)
    {
        var p = t.name; for (int k = 0; k < 3 && t.parent != null; k++) { t = t.parent; p = t.name + "/" + p; }
        return p;
    }

    static void Add(StringBuilder sb, string what, string where)
    {
        if (_said.Count < 4000 && _said.Add(what)) sb.Append(what).Append("   [").Append(where).Append("]\n");
    }
}
