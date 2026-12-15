using System.Text.Json;

namespace ModKit.Runtime;

/// <summary>A mod's look of the main menu (kit/MainMenuLook.json): a picture in place of the SUZERAIN logo, and a title
/// block under the logo (a title between two fine gold rules, a subtitle beneath), as the game's own subtitle would be.</summary>
public sealed class MainMenuLookSpec
{
    public string Name, Mod;
    /// <summary>"mod:&lt;mod&gt;/&lt;name&gt;": the mod picture shown in place of the logo; null keeps the game's logo.</summary>
    public string Logo;
    public string Title, Subtitle;
    /// <summary>The gold rules either side of the title.</summary>
    public bool Rules = true;
    public bool HasBlock => !string.IsNullOrEmpty(Title) || !string.IsNullOrEmpty(Subtitle);
}

/// <summary>
/// The main menu look: read from kit/MainMenuLook.json and the placement worked out without the game (both in the
/// self-test); MainMenuLook.cs puts it on the menu. The main menu has one logo, so one look is shown: the last one
/// loaded, which is the last mod in load order (and the last item of its file); the load report says which it replaced.
/// </summary>
public static class MainMenuLookKit
{
    public const int Format = 1;
    public const string FileType = "MainMenuLook";
    /// <summary>The longest title and subtitle; a long one is shrunk to the band's width in the game.</summary>
    public const int MaxTitle = 40, MaxSubtitle = 60;

    public static List<MainMenuLookSpec> Parse(JsonElement root, string modId, List<string> problems) =>
        KitDoc.Each(KitDoc.Items(root, FileType, Format), "main menu look", modId, problems, (o, p) =>
        {
            var x = new MainMenuLookSpec
            {
                Name = WarKit.Str(o, "name"), Mod = modId, Logo = Blank(WarKit.Str(o, "logo")),
                Title = Blank(WarKit.Str(o, "title")), Subtitle = Blank(WarKit.Str(o, "subtitle")),
                Rules = !(o.TryGetProperty("rules", out var r) && r.ValueKind == JsonValueKind.False),
            };
            if (x.Logo != null && !x.Logo.StartsWith(ImageKit.Prefix, StringComparison.Ordinal)) p.Add($"\"logo\" is {x.Logo}; it must be a mod picture, {ImageKit.Prefix}<mod>/<name>");
            if (x.Title?.IndexOfAny(new[] { '\r', '\n' }) >= 0) p.Add("the title runs over more than one line");
            if (x.Subtitle?.IndexOfAny(new[] { '\r', '\n' }) >= 0) p.Add("the subtitle runs over more than one line");
            if (x.Title?.Length > MaxTitle) p.Add($"the title is {x.Title.Length} characters long; it may be at most {MaxTitle}");
            if (x.Subtitle?.Length > MaxSubtitle) p.Add($"the subtitle is {x.Subtitle.Length} characters long; it may be at most {MaxSubtitle}");
            if (x.Logo == null && !x.HasBlock) p.Add("has no logo, title or subtitle, so it changes nothing");
            return (x.Name, x);
        });

    static string Blank(string s) => string.IsNullOrWhiteSpace(s) ? null : s.Trim();

    /// <summary>The look the menu shows, of looks in load order: the last one. Null when there is none.</summary>
    public static MainMenuLookSpec Shown(IEnumerable<MainMenuLookSpec> inLoadOrder) => inLoadOrder.LastOrDefault();

    /// <summary>The block's height and the place of its lines, in the band's units, for a band of height
    /// <paramref name="bandH"/> (the game's is 160; the sizes scale with it).</summary>
    public readonly record struct Block(float Scale, float Height, float TitleY, float SubtitleY, float TitleSize, float SubtitleSize, float RuleWidth, float RuleGap);

    public static Block BlockFor(float bandH, bool title, bool subtitle)
    {
        float k = Math.Clamp(bandH / 160f, 0.6f, 1.6f);
        float pad = 6 * k, titleH = title ? 28 * k : 0, subH = subtitle ? 20 * k : 0;
        // From the bottom of the band: a little room, the subtitle, then the title (as 3.1's badge: 19 and 44 of 160).
        float subY = pad + subH / 2 + (subtitle ? 3 * k : 0);
        float titleY = pad + (subtitle ? subH + 3 * k : 0) + titleH / 2;
        float h = pad + subH + (subtitle ? 3 * k : 0) + titleH + (title ? 4 * k : 0);
        return new Block(k, h, titleY, subY, 20 * k, 14 * k, 64 * k, 16 * k);
    }

    /// <summary>Where the logo goes so that the block fits under it inside the band (y up from the band's bottom):
    /// moved up only as far as needed, and made smaller only when it can't fit at its size. Returns its scale and the
    /// distance its centre moves up.</summary>
    public static (float scale, float up) LogoPlace(float bandH, float logoMin, float logoMax, float blockH)
    {
        float k = Math.Clamp(bandH / 160f, 0.6f, 1.6f);
        float lo = blockH + 4 * k, hi = bandH - 6 * k;
        float h = logoMax - logoMin, centre = (logoMin + logoMax) / 2;
        if (h <= 0 || hi <= lo) return (1, 0);
        if (h > hi - lo) return ((hi - lo) / h, (lo + hi) / 2 - centre);
        float min = Math.Clamp(logoMin, lo, hi - h);
        return (1, min - logoMin);
    }

    /// <summary>Whether two screen rectangles (xMin, yMin, xMax, yMax) overlap.</summary>
    public static bool Overlap((float x0, float y0, float x1, float y1) a, (float x0, float y0, float x1, float y1) b) =>
        a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;
}
