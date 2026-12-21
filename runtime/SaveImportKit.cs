using System.Globalization;
using System.Text;
using System.Text.Json;

namespace ModKit.Runtime;

/// <summary>What a mod makes of a save of an older version of itself (kit/SaveImport.json, the editor's "older saves").</summary>
public sealed class SaveImportSpec
{
    public string Name, Mod, Pack, Set, From = "moddingkit", Done, Prelude = "", Script = "";
    /// <summary>Older names of phase scenes and unit types in the war board kept in the save, and the names now.</summary>
    public Dictionary<string, string> Names = new(StringComparer.Ordinal);
}

/// <summary>
/// Older saves (kit/SaveImport.json). A save made with an older version of a mod has the mod's story under older names,
/// or not in the save at all (a mod made with SuzerainModdingKit kept its values in moddingkit/&lt;save&gt;.json). When such
/// a save is loaded, the runtime reads the older values once, hands them to the mod's script as a Lua table, and renames
/// the war board kept in the save (<see cref="SaveImportBridge"/>). Everything that does not need the game is here, so
/// MergeTest runs it.
/// </summary>
public static class SaveImportKit
{
    public const int Format = 1;
    public const string FileType = "SaveImport";
    public static readonly string[] Sources = { "moddingkit", "save" };

    /// <summary>Whether SuzerainModdingKit's active.json belongs to the active save: it was written with it (within ten
    /// minutes). There is one active.json for all games, so it may be another game's.</summary>
    public static bool WrittenTogether(string moddingKitFile, string save) =>
        Math.Abs((File.GetLastWriteTimeUtc(moddingKitFile) - File.GetLastWriteTimeUtc(save)).TotalMinutes) <= 10;

    public static List<SaveImportSpec> Parse(JsonElement root, string modId, List<string> problems) =>
        KitDoc.Each(KitDoc.Items(root, FileType, Format), "older saves", modId, problems, (o, p) =>
        {
            var x = new SaveImportSpec
            {
                Name = WarKit.Str(o, "name"), Pack = WarKit.Str(o, "pack"), Set = WarKit.Str(o, "set"), From = WarKit.Str(o, "from") ?? "moddingkit",
                Done = WarKit.Str(o, "done"), Prelude = WarKit.Str(o, "prelude") ?? "", Script = WarKit.Str(o, "script") ?? "", Mod = modId,
            };
            if (string.IsNullOrWhiteSpace(x.Pack)) p.Add("has no \"pack\" (the story whose saves it reads)");
            if (string.IsNullOrWhiteSpace(x.Set) || !WarKit.NameRx.IsMatch(x.Set)) p.Add("has no \"set\" (the mod's value set, letters, digits and _)");
            if (!Sources.Contains(x.From)) p.Add($"\"from\" is {x.From}; use {string.Join(" or ", Sources)}");
            if (string.IsNullOrWhiteSpace(x.Done) || x.Set != null && !x.Done.StartsWith(x.Set + ".", StringComparison.Ordinal)) p.Add("has no \"done\" (a yes/no of the mod's set that turns yes once a save is carried over)");
            if (string.IsNullOrWhiteSpace(x.Script)) p.Add("has no \"script\"");
            if (o.TryGetProperty("names", out var names) && names.ValueKind == JsonValueKind.Object)
                foreach (var n in names.EnumerateObject())
                    if (n.Value.ValueKind == JsonValueKind.String && !string.IsNullOrWhiteSpace(n.Value.GetString())) x.Names[n.Name] = n.Value.GetString();
                    else p.Add($"the name '{n.Name}' is not given a name now");
            return (x.Name, x);
        });

    /// <summary>Whether a save's variables (the Lua text the game keeps in it) hold a value of the set, or the variable
    /// named. The game writes each as <c>["Set.Name"]=value</c>.</summary>
    public static bool Holds(string variables, string setOrName, bool whole)
    {
        if (string.IsNullOrEmpty(variables)) return false;
        return variables.Contains("[\"" + setOrName + (whole ? "\"]" : "."), StringComparison.Ordinal);
    }

    /// <summary>Why a save is not carried over by a spec, or null when it is: a save of another story; one that already
    /// holds the mod's values ("moddingkit") or the spec's yes/no ("save"); a new game.</summary>
    public static string Skip(SaveImportSpec s, string pack, string variables, bool newGame, bool olderFileFound)
    {
        if (newGame) return "a new game";
        if (!string.Equals(pack, s.Pack, StringComparison.Ordinal)) return $"a save of {pack ?? "(no story)"}";
        if (Holds(variables, s.Done, whole: true)) return "already carried over, or made with this version";
        if (s.From == "moddingkit")
        {
            if (Holds(variables, s.Set, whole: false)) return "it keeps the mod's values itself";
            if (!olderFileFound) return "no SuzerainModdingKit file for it";
        }
        else if (!Holds(variables, s.Set, whole: false)) return "it holds none of the mod's values";
        return null;
    }

    /// <summary>SuzerainModdingKit's file of a save: moddingkit/&lt;save file name&gt; next to the saves, active.json for the
    /// game's active save.</summary>
    public static string ModdingKitFile(string savesDir, string saveFileName, bool active)
    {
        if (string.IsNullOrEmpty(savesDir)) return null;
        var name = active ? "active.json" : Path.GetFileName(saveFileName ?? "");
        if (string.IsNullOrEmpty(name)) return null;
        if (!name.EndsWith(".json", StringComparison.OrdinalIgnoreCase)) name += ".json";
        return Path.Combine(savesDir, "moddingkit", name);
    }

    /// <summary>The values of a SuzerainModdingKit file ({"Variables": {...}}), of the set only.</summary>
    public static Dictionary<string, JsonElement> ReadModdingKit(string json, string set)
    {
        var d = new Dictionary<string, JsonElement>(StringComparer.Ordinal);
        using var doc = JsonDocument.Parse(json, StoryMod.JsonOptions);
        if (doc.RootElement.ValueKind != JsonValueKind.Object || !doc.RootElement.TryGetProperty("Variables", out var vars) || vars.ValueKind != JsonValueKind.Object)
            throw new FormatException("no \"Variables\" object");
        foreach (var p in vars.EnumerateObject())
            if (p.Name.StartsWith(set + ".", StringComparison.Ordinal)) d[p.Name] = p.Value.Clone();
        return d;
    }

    /// <summary>A text as a Lua string literal (escapes, so any text reads back the same).</summary>
    public static string LuaString(string s)
    {
        var sb = new StringBuilder(s.Length + 2).Append('"');
        foreach (var c in s)
        {
            switch (c)
            {
                case '\\': sb.Append("\\\\"); break;
                case '"': sb.Append("\\\""); break;
                case '\n': sb.Append("\\n"); break;
                case '\r': sb.Append("\\r"); break;
                case '\t': sb.Append("\\t"); break;
                default:
                    if (c < ' ' || c == '\u007f') sb.Append('\\').Append(((int)c).ToString("000", CultureInfo.InvariantCulture));
                    else sb.Append(c);
                    break;
            }
        }
        return sb.Append('"').ToString();
    }

    /// <summary>One older value as Lua: yes/no, number or text; null for what Lua can't hold (lists, objects, null).</summary>
    public static string LuaValue(JsonElement v) => v.ValueKind switch
    {
        JsonValueKind.True => "true",
        JsonValueKind.False => "false",
        JsonValueKind.Number => v.TryGetInt64(out var l) ? l.ToString(CultureInfo.InvariantCulture) : v.GetDouble().ToString("R", CultureInfo.InvariantCulture),
        JsonValueKind.String => LuaString(v.GetString() ?? ""),
        _ => null,
    };

    /// <summary>The whole chunk the game runs: the older values as <c>__old</c>, the records of the mod the save says were
    /// shown as <c>__shown</c>, the helpers, the mod's script. All local, so nothing of it stays in the game's globals.</summary>
    public static string Chunk(SaveImportSpec s, IEnumerable<KeyValuePair<string, string>> oldLua, IEnumerable<string> shown = null)
    {
        var sb = new StringBuilder();
        sb.Append("do\nlocal __old = {\n");
        foreach (var (k, v) in oldLua) if (v != null) sb.Append('[').Append(LuaString(k)).Append("] = ").Append(v).Append(",\n");
        sb.Append("}\nlocal __shown = {\n");
        foreach (var n in shown ?? Enumerable.Empty<string>()) sb.Append('[').Append(LuaString(n)).Append("] = true,\n");
        sb.Append("}\n").Append(s.Prelude).Append('\n').Append(s.Script).Append("\nend\n");
        return sb.ToString();
    }

    /// <summary>The records of the mod's set (named Set_… or Set.…) that a save's entity updates say were shown: a news
    /// article given a turn (published), a report, decree or other record marked done or enacted.</summary>
    public static HashSet<string> Shown(IEnumerable<(string name, string field, string value)> updates, string set)
    {
        var shown = new HashSet<string>(StringComparer.Ordinal);
        foreach (var (name, field, value) in updates)
        {
            if (name == null || !(name.StartsWith(set + "_", StringComparison.Ordinal) || name.StartsWith(set + ".", StringComparison.Ordinal))) continue;
            if (field == "TurnNo" || (field is "IsDone" or "IsEnacted") && string.Equals(value, "True", StringComparison.OrdinalIgnoreCase)) shown.Add(name);
        }
        return shown;
    }

    /// <summary>The older values read from the save's own variables text (<c>["Set.Name"]=value</c>), of the set, for
    /// "save": as the Lua the game wrote, which reads back as it is.</summary>
    public static List<KeyValuePair<string, string>> FromSaveText(string variables, string set)
    {
        var list = new List<KeyValuePair<string, string>>();
        if (string.IsNullOrEmpty(variables)) return list;
        var head = "[\"" + set + ".";
        int i = 0;
        while ((i = variables.IndexOf(head, i, StringComparison.Ordinal)) >= 0)
        {
            int nameEnd = variables.IndexOf("\"]", i + 2, StringComparison.Ordinal);
            if (nameEnd < 0) break;
            var name = variables.Substring(i + 2, nameEnd - i - 2);
            int eq = nameEnd + 2;
            while (eq < variables.Length && variables[eq] == ' ') eq++;
            if (eq >= variables.Length || variables[eq] != '=') { i = nameEnd; continue; }
            int v = eq + 1;
            while (v < variables.Length && variables[v] == ' ') v++;
            int end = v;
            if (end < variables.Length && variables[end] == '"')
            {
                end++;
                while (end < variables.Length && variables[end] != '"') end += variables[end] == '\\' ? 2 : 1;
                end++;
            }
            else while (end < variables.Length && variables[end] != ',' && variables[end] != '}' && variables[end] != '\n' && variables[end] != ';') end++;
            if (end > variables.Length) break;
            list.Add(new(name, variables.Substring(v, end - v).Trim()));
            i = end;
        }
        return list;
    }

    /// <summary>A name of the war board kept in the save, as this version names it.</summary>
    public static string Renamed(string name, IReadOnlyDictionary<string, string> names) =>
        name != null && names.TryGetValue(name, out var now) ? now : name;
}
