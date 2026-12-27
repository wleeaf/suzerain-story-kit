namespace ModKit.Runtime;

/// <summary>
/// The text of the main menu's line that says the Story Kit is installed (MenuMarker puts it on the menu):
/// "Suzerain Story Kit 0.1.0 · The Zille War 2.0.0", the loaded story mods by name and version (more than two: "· 3 mods").
/// When a story mod failed to load or the load report found problems, a second line says so and names
/// StoryMods/load-report.json. A mod that needs a newer Story Kit (mod.json's "requiresKit") gets a line of its own that
/// tells the player to update the kit. MelonLoader mods and BepInEx plugins the kit runs are counted ("· 2 other mods");
/// ones found that don't run get a line too. Rich text of the game's text component: names are shown as written (noparse).
/// </summary>
public static class MenuMarkerText
{
    public enum ReportState { Pending, Written, Failed }
    /// <summary>A story mod; <paramref name="Id"/> (mod.json's id, compared without case) ties it to
    /// <see cref="Summary.NeedNewerKit"/>. Null: the name stands for it.</summary>
    public sealed record Mod(string Name, string Version, bool Loaded, string Id = null)
    {
        public string Key => Id ?? Name;
    }

    public sealed class Summary
    {
        public List<Mod> Mods = new();
        /// <summary>Report entries with an error, missing items or problems.</summary>
        public int ProblemFiles;
        /// <summary>Mods skipped because they need a newer Story Kit: their id, name and the version they need. One entry
        /// per skipped folder, so two copies of a mod give two (each is a report entry too).</summary>
        public List<(string Id, string Name, string Needs)> NeedNewerKit = new();
        public ReportState State = ReportState.Pending;
        /// <summary>MelonLoader mods and BepInEx plugins in StoryMods: how many run, and how many were found but don't.</summary>
        public int ForeignRunning, ForeignNotRunning;
        /// <summary>Mods the player switched off on the Mods page.</summary>
        public int Off;
    }

    /// <summary>The summary of a load: the mods found (<paramref name="loaded"/>: whether each reached the game), and the
    /// mods only known from a mod.json problem (a folder that could not load, a mod that needs a newer kit), not loaded.</summary>
    public static Summary From(IEnumerable<StoryMod> mods, Func<StoryMod, bool> loaded, IEnumerable<ModProblem> problems, int problemFiles)
    {
        var found = mods.ToList(); var probs = problems.ToList();
        return new Summary
        {
            Mods = found.Select(m => new Mod(m.Name ?? m.Id, m.Version, loaded(m), m.Id))
                .Concat(probs.Where(p => p.File == "mod.json" && !found.Any(m => string.Equals(m.Id, p.Mod, StringComparison.OrdinalIgnoreCase)))
                    .Select(p => p.Mod).Distinct(StringComparer.OrdinalIgnoreCase).Select(id => new Mod(id, "", false, id)))
                .ToList(),
            ProblemFiles = problemFiles,
            NeedNewerKit = probs.Where(p => p.NeedsKit != null).Select(p => (p.Mod, p.ModName ?? p.Mod, p.NeedsKit)).ToList(),
        };
    }

    static bool IsSmkData(string key) => key != null && key.StartsWith("smk:", StringComparison.OrdinalIgnoreCase);

    public const string ReportPath = "StoryMods/load-report.json";
    /// <summary>The problem line's colour: the game's muted red on the menu's dark panel.</summary>
    public const string ProblemColour = "#E3A08A";

    public static string Make(string kitVersion, Summary s)
    {
        var head = "Suzerain Story Kit " + kitVersion;
        if (s == null || s.State == ReportState.Pending) return head;
        // An original SMK mod's registrations become a story mod "smk:<melon>" (SmkBridge); the mod itself is already
        // counted among the other mods, so its data is not counted again as a story mod.
        var loaded = s.Mods.Where(m => m.Loaded && !IsSmkData(m.Key)).ToList();
        string list = loaded.Count switch
        {
            0 => s.Off > 0 ? "no story mods on" : "no story mods",
            <= 2 => string.Join(" · ", loaded.Select(m => Plain(Short(m.Name)) + (string.IsNullOrWhiteSpace(m.Version) ? "" : " " + Plain(Short(m.Version, 16))))),
            _ => $"{loaded.Count} mods",
        };
        var line = head + " · " + list;
        if (s.ForeignRunning > 0) line += $" · {s.ForeignRunning} other mod{(s.ForeignRunning == 1 ? "" : "s")}";
        if (s.Off > 0) line += $" · {s.Off} off";
        // Mods that need a newer kit are told apart: the player can fix that by updating the kit.
        // One line per mod, not per folder: copies of a mod that all need a newer kit are one mod (the newest need
        // counts). Failed: the mods that did not load and that no copy of needs a newer kit (updating fixes those).
        var skipped = s.NeedNewerKit ?? new();
        var newer = skipped.GroupBy(n => n.Id ?? n.Name, StringComparer.OrdinalIgnoreCase)
            .Select(g => g.OrderBy(n => n.Needs, Comparer<string>.Create(KitVersion.Compare)).Last()).ToList();
        var needIds = new HashSet<string>(newer.Select(n => n.Id ?? n.Name), StringComparer.OrdinalIgnoreCase);
        int failed = s.Mods.Where(m => !m.Loaded && !needIds.Contains(m.Key)).Select(m => m.Key).Distinct(StringComparer.OrdinalIgnoreCase).Count();
        string update = newer.Count switch
        {
            0 => null,
            1 => $"{Plain(Short(newer[0].Name))} needs Story Kit {Plain(Short(newer[0].Needs, 16))} · update the Story Kit to play it",
            _ => $"{newer.Count} story mods need a newer Story Kit (up to {Plain(Short(newer.Select(n => n.Needs).OrderBy(v => v, Comparer<string>.Create(KitVersion.Compare)).Last(), 16))}) · update the Story Kit to play them",
        };
        string problem =
            s.State == ReportState.Failed ? "The load report could not be made · see KitLoader.log"
            : failed > 0 ? $"{failed} story mod{(failed == 1 ? "" : "s")} failed to load · see {ReportPath}"
            : s.ProblemFiles > skipped.Count ? $"Story mods loaded with problems · see {ReportPath}"
            : null;
        string foreign = s.ForeignNotRunning > 0 ? $"{s.ForeignNotRunning} MelonLoader or BepInEx mod{(s.ForeignNotRunning == 1 ? "" : "s")} not running · see {ReportPath}" : null;
        var lines = new[] { update, problem, foreign }.Where(x => x != null).Select(x => $"<color={ProblemColour}>{x}</color>").ToList();
        return lines.Count == 0 ? line : line + "\n" + string.Join("\n", lines);
    }

    static string Short(string s, int max = 40)
    {
        s = (s ?? "").Replace('\n', ' ').Replace('\r', ' ').Trim();
        return s.Length <= max ? s : s.Substring(0, max - 1).TrimEnd() + "...";
    }

    /// <summary>Text shown as written: the game's text component reads tags in it otherwise.</summary>
    internal static string Plain(string s) => s.Length == 0 ? s : "<noparse>" + s.Replace("</noparse>", "</ noparse>") + "</noparse>";
}
