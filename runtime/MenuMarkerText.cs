namespace ModKit.Runtime;

/// <summary>
/// The text of the main menu's line that says the Story Kit is installed (MenuMarker puts it on the menu):
/// "Suzerain Story Kit 0.1.0 · The Zille War 2.0.0", the loaded story mods by name and version (more than two: "· 3 mods").
/// When a story mod failed to load or the load report found problems, a second line says so and names
/// StoryMods/load-report.json. A mod that needs a newer Story Kit (mod.json's "requiresKit") gets a line of its own that
/// tells the player to update the kit. Rich text of the game's text component: names are shown as written (noparse).
/// </summary>
public static class MenuMarkerText
{
    public enum ReportState { Pending, Written, Failed }
    public sealed record Mod(string Name, string Version, bool Loaded);

    public sealed class Summary
    {
        public List<Mod> Mods = new();
        /// <summary>Report entries with an error, missing items or problems.</summary>
        public int ProblemFiles;
        /// <summary>Mods skipped because they need a newer Story Kit: their name and the version they need.</summary>
        public List<(string Name, string Needs)> NeedNewerKit = new();
        public ReportState State = ReportState.Pending;
    }

    public const string ReportPath = "StoryMods/load-report.json";
    /// <summary>The problem line's colour: the game's muted red on the menu's dark panel.</summary>
    public const string ProblemColour = "#E3A08A";

    public static string Make(string kitVersion, Summary s)
    {
        var head = "Suzerain Story Kit " + kitVersion;
        if (s == null || s.State == ReportState.Pending) return head;
        var loaded = s.Mods.Where(m => m.Loaded).ToList();
        string list = loaded.Count switch
        {
            0 => "no story mods",
            <= 2 => string.Join(" · ", loaded.Select(m => Plain(Short(m.Name)) + (string.IsNullOrWhiteSpace(m.Version) ? "" : " " + Plain(Short(m.Version, 16))))),
            _ => $"{loaded.Count} mods",
        };
        var line = head + " · " + list;
        // Mods that need a newer kit are told apart: the player can fix that by updating the kit.
        var newer = s.NeedNewerKit ?? new();
        int failed = s.Mods.Count(m => !m.Loaded) - newer.Count;
        string update = newer.Count switch
        {
            0 => null,
            1 => $"{Plain(Short(newer[0].Name))} needs Story Kit {Plain(Short(newer[0].Needs, 16))} · update the Story Kit to play it",
            _ => $"{newer.Count} story mods need a newer Story Kit (up to {Plain(Short(newer.Select(n => n.Needs).OrderBy(v => v, Comparer<string>.Create(KitVersion.Compare)).Last(), 16))}) · update the Story Kit to play them",
        };
        string problem =
            s.State == ReportState.Failed ? "The load report could not be made · see KitLoader.log"
            : failed > 0 ? $"{failed} story mod{(failed == 1 ? "" : "s")} failed to load · see {ReportPath}"
            : s.ProblemFiles > newer.Count ? $"Story mods loaded with problems · see {ReportPath}"
            : null;
        var lines = new[] { update, problem }.Where(x => x != null).Select(x => $"<color={ProblemColour}>{x}</color>").ToList();
        return lines.Count == 0 ? line : line + "\n" + string.Join("\n", lines);
    }

    static string Short(string s, int max = 40)
    {
        s = (s ?? "").Replace('\n', ' ').Replace('\r', ' ').Trim();
        return s.Length <= max ? s : s.Substring(0, max - 1).TrimEnd() + "...";
    }

    /// <summary>Text shown as written: the game's text component reads tags in it otherwise.</summary>
    static string Plain(string s) => s.Length == 0 ? s : "<noparse>" + s.Replace("</noparse>", "</ noparse>") + "</noparse>";
}
