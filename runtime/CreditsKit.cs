using System.Text;
using System.Text.Json;

namespace ModKit.Runtime;

/// <summary>Lines of a mod in a story's credits (kit/Credits.json): rows of the story's credits CSV ("Text,Type"), at the
/// start (after the CSV's header row) or at the end.</summary>
public sealed class CreditsSpec
{
    public string Name, Mod, Pack, At = "start";
    public List<(string text, string type)> Rows = new();
}

public static class CreditsKit
{
    public const int Format = 1;
    public const string FileType = "Credits";
    /// <summary>The row types the game styles (CreditsPanel.CreateCreditsText reads "-group-title", "-name" and "-role").</summary>
    public static readonly string[] Types = { "primary-group-title", "primary-name", "primary-role" };

    public static List<CreditsSpec> Parse(JsonElement root, string modId, List<string> problems) =>
        KitDoc.Each(KitDoc.Items(root, FileType, Format), "credits", modId, problems, (o, p) =>
        {
            var x = new CreditsSpec { Name = WarKit.Str(o, "name"), Pack = WarKit.Str(o, "pack"), At = WarKit.Str(o, "at") ?? "start", Mod = modId };
            if (string.IsNullOrWhiteSpace(x.Pack)) p.Add("has no \"pack\" (the story whose credits it adds to)");
            if (x.At != "start" && x.At != "end") p.Add($"\"at\" is {x.At}; use start or end");
            if (o.TryGetProperty("rows", out var rows) && rows.ValueKind == JsonValueKind.Array)
                foreach (var r in rows.EnumerateArray())
                {
                    var text = r.ValueKind == JsonValueKind.Object ? WarKit.Str(r, "text") : null;
                    var type = r.ValueKind == JsonValueKind.Object ? WarKit.Str(r, "type") : null;
                    if (string.IsNullOrWhiteSpace(text)) { p.Add("a row has no \"text\""); continue; }
                    if (text.IndexOfAny(new[] { '\r', '\n' }) >= 0) { p.Add($"the row '{text}' runs over more than one line"); continue; }
                    if (!Types.Contains(type)) { p.Add($"the row '{text}' has the type {type ?? "(none)"}; use one of {string.Join(", ", Types)}"); continue; }
                    x.Rows.Add((text, type));
                }
            if (x.Rows.Count == 0) p.Add("has no rows");
            return (x.Name, x);
        });

    /// <summary>A CSV field as the game's reader takes it: quoted when it holds a comma or a quote.</summary>
    static string Field(string s) => s.IndexOfAny(new[] { ',', '"' }) >= 0 ? "\"" + s.Replace("\"", "\"\"") + "\"" : s;

    /// <summary>The story's credits CSV with the mods' rows in it (game-independent, in the self-test): the rows at
    /// "start" after the header row, the rows at "end" after the last row, each mod in load order. Null when no mod
    /// adds to this story.</summary>
    public static string Compose(string csv, string pack, IEnumerable<CreditsSpec> specs)
    {
        var mine = specs.Where(s => s.Pack == pack).ToList();
        if (mine.Count == 0 || string.IsNullOrEmpty(csv)) return null;
        string nl = csv.Contains("\r\n") ? "\r\n" : "\n";
        string Rows(string at)
        {
            var sb0 = new StringBuilder();
            foreach (var s in mine) if (s.At == at) foreach (var (text, type) in s.Rows) sb0.Append(Field(text)).Append(',').Append(type).Append(nl);
            return sb0.ToString();
        }
        int header = csv.IndexOf('\n');
        string start = Rows("start"), end = Rows("end");
        var sb = new StringBuilder();
        if (header < 0) sb.Append(csv).Append(nl).Append(start);
        else sb.Append(csv, 0, header + 1).Append(start).Append(csv, header + 1, csv.Length - header - 1);
        if (end.Length > 0)
        {
            if (sb.Length > 0 && sb[sb.Length - 1] != '\n') sb.Append(nl);
            sb.Append(end);
        }
        return sb.ToString();
    }
}
