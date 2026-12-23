using System.Globalization;
using System.Text.Json;
using System.Text.Json.Nodes;
using StoryKit;

namespace ModKit.Runtime;

/// <summary>What the page Mod Options offers for a setting, and how it is written there. Knows no Unity, so CodeTest
/// checks it.</summary>
static class ModOptionsText
{
    static readonly string[] Keys = Enumerable.Range(1, 12).Select(i => "F" + i).Concat(Enumerable.Range('A', 26).Select(c => ((char)c).ToString())).Concat(Enumerable.Range(0, 10).Select(i => "Digit" + i))
        .Concat(new[] { "Space", "Tab", "Backquote", "LeftShift", "LeftCtrl", "LeftAlt", "RightShift", "RightCtrl", "RightAlt", "Insert", "Delete", "Home", "End", "PageUp", "PageDown", "UpArrow", "DownArrow", "LeftArrow", "RightArrow" }).ToArray();

    static bool Is(Type t, params Type[] any) => any.Contains(t);
    static bool Whole(Settings.Item i) => Is(i.Type, typeof(int), typeof(long));

    /// <summary>A free text has no row to change it in: that is done in the file.</summary>
    public static bool CanShow(Settings.Item i) => i.Options != null || i.IsKey || Is(i.Type, typeof(bool), typeof(int), typeof(long), typeof(double));

    public static double Number(JsonNode v) { try { return v is JsonValue j && j.TryGetValue<double>(out var d) ? d : double.Parse(v!.ToJsonString(), CultureInfo.InvariantCulture); } catch { return 0; } }

    /// <summary>What the arrows go through, and where they stand now.</summary>
    public static (IReadOnlyList<JsonNode> values, int at) Values(Settings.Item i)
    {
        JsonNode[] all; var now = i.Value;
        if (i.Options != null || i.IsKey)
        {
            var words = i.Options ?? Keys; var is_ = Shown(now); int k = Array.FindIndex(words, w => string.Equals(w, is_, StringComparison.OrdinalIgnoreCase));
            if (k < 0) { if (i.IsKey) { words = words.Prepend(is_).ToArray(); k = 0; } else k = Math.Max(0, Array.IndexOf(words, Shown(i.Fallback))); }
            return (words.Select(w => (JsonNode)JsonValue.Create(w)).ToArray(), k);
        }
        if (i.Type == typeof(bool)) { bool on = false; try { on = now.GetValue<bool>(); } catch { } return (new JsonNode[] { JsonValue.Create(false), JsonValue.Create(true) }, on ? 1 : 0); }
        // A number without limits: a hundred steps either way from where it is.
        double v = Number(now), step = Whole(i) ? 1 : Math.Pow(10, Math.Floor(Math.Log10(Math.Max(Math.Abs(Number(i.Fallback)), 1e-3))) - 1);
        all = Enumerable.Range(-100, 201).Select(n => Make(i, v + n * step)).ToArray(); return (all, 100);
    }

    static JsonNode Make(Settings.Item i, double v) => Whole(i) ? JsonValue.Create((long)Math.Round(v)) : JsonValue.Create(Math.Round(v, 6));

    /// <summary>The value at this step of a number between two others.</summary>
    public static JsonNode At(Settings.Item i, int step) => Make(i, Math.Min(i.Least!.Value + step * i.Step!.Value, i.Most!.Value));

    public static string Shown(JsonNode v)
    {
        if (v is not JsonValue j) return "";
        if (j.TryGetValue<bool>(out var b)) return b ? "On" : "Off"; if (j.TryGetValue<string>(out var s)) return s;
        return Number(v).ToString("0.######", CultureInfo.InvariantCulture);
    }
}
