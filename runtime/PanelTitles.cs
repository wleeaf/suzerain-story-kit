using System.Text.Json.Nodes;

namespace ModKit.Runtime;

/// <summary>
/// The titles of the game's paged decision panels (PagedDecisionPanelData) that mods changed, noted after the merge:
/// the record's name, the game's title, the mod's, and the panel's pages. The Prologue Choices panel (SkipProloguePanel)
/// never reads its record's Title: its heading is a text of its own in the panel, so PrologueHeading writes the mod's
/// title there, finding the record by the pages the panel shows. Game-independent, so the merge test covers it.
/// </summary>
public static class PanelTitles
{
    public const string File = "PagedDecisionPanelData";

    public sealed record Changed(string Name, string Game, string Mod, IReadOnlyList<string> Pages);

    /// <summary>By record name; empty when no mod changed a title.</summary>
    public static readonly Dictionary<string, Changed> Paged = new(StringComparer.Ordinal);

    /// <param name="current">The file as the mods left it (null: no mod changed it).</param>
    /// <param name="gameItem">The game's own record by "NameInDatabase\0name", before any mod (null for a mod's own).</param>
    public static void Collect(string current, Func<string, JsonObject> gameItem)
    {
        Paged.Clear();
        if (current == null) return;
        if (JsonNode.Parse(current)?["items"] is not JsonArray items) return;
        foreach (var it in items.OfType<JsonObject>())
        {
            var name = Str(it["NameInDatabase"]);
            var props = it["PagedDecisionPanelProperties"] as JsonObject;
            var title = Str(props?["Title"]);
            if (name == null || string.IsNullOrEmpty(title)) continue;
            var game = Str((gameItem("NameInDatabase\0" + name)?["PagedDecisionPanelProperties"] as JsonObject)?["Title"]);
            if (title == game) continue;
            var pages = (props["Pages"] as JsonArray)?.Select(Str).Where(p => p != null).ToList() ?? new List<string>();
            Paged[name] = new Changed(name, game, title, pages);
        }
    }

    /// <summary>The changed record whose pages include one of these (the pages a panel shows).</summary>
    public static Changed ForPages(IEnumerable<string> shown)
    {
        var set = new HashSet<string>(shown, StringComparer.Ordinal);
        return set.Count == 0 ? null : Paged.Values.FirstOrDefault(c => c.Pages.Any(set.Contains));
    }

    static string Str(JsonNode n) => n is JsonValue v && v.TryGetValue<string>(out var s) ? s : null;
}
