using System.Text.Json;

namespace ModKit.Runtime;

/// <summary>What one kit file of a mod holds, read but not yet committed.</summary>
public sealed class KitBatch
{
    public string Type;
    public List<WarOpSpec> Ops = new();
    public List<ObjectiveSpec> Objectives = new();
    public List<UnitTypeSpec> Units = new();
}

/// <summary>
/// Kit files: StoryMods/&lt;mod&gt;/kit/&lt;Type&gt;.json, for what the game keeps in Unity assets rather than its database
/// (the war board, objectives, unit types). Each is {"format": n, "items": [...]} in the kit's own documented, versioned shape
/// (README, "Kit files"). They are read with the mod's data files, inside the same all-or-nothing load: a kit file that
/// is not JSON, is of an unknown type or is newer than this runtime leaves the whole mod out. Items with a problem are
/// skipped one by one and reported. What loads is kept here for the bridges (WarBridge, ...) to build game objects from.
/// Game-independent, so MergeTest runs it too.
/// </summary>
public static class Kit
{
    /// <summary>The kit types this runtime reads.</summary>
    public static readonly string[] Types = { WarKit.FileType, ObjectiveKit.FileType, UnitTypeKit.FileType };

    /// <summary>War operations of the loaded mods, by operation (OperationData) name. A later mod's operation of the
    /// same name is refused.</summary>
    public static readonly Dictionary<string, WarOpSpec> Operations = new(StringComparer.Ordinal);
    /// <summary>Objectives (kit/Objective.json) by name.</summary>
    public static readonly Dictionary<string, ObjectiveSpec> Objectives = new(StringComparer.Ordinal);
    /// <summary>Unit types (kit/UnitType.json) by asset name.</summary>
    public static readonly Dictionary<string, UnitTypeSpec> UnitTypes = new(StringComparer.Ordinal);

    public static void Clear()
    {
        Operations.Clear(); Objectives.Clear(); UnitTypes.Clear();
    }

    /// <summary>Reads one kit file of a mod. Returns what it holds, to be committed with <see cref="Commit"/> once the
    /// whole mod has loaded; throws when the file cannot be used at all.</summary>
    public static KitBatch Read(string type, string path, string modId, MergeRecord rec)
    {
        if (!Types.Contains(type)) throw new FormatException($"kit/{type}.json is not a kit type this runtime knows ({string.Join(", ", Types)}); update the mod kit runtime");
        using var doc = JsonDocument.Parse(StoryMod.ReadText(path), StoryMod.JsonOptions);
        var b = new KitBatch { Type = type };
        var root = doc.RootElement;
        void Key(string kind, string name, object shown)
        {
            rec.ItemKeys.Add((kind, name));
            rec.Items.Add(JsonDocument.Parse(JsonSerializer.Serialize(shown)).RootElement.Clone());
        }
        switch (type)
        {
            case WarKit.FileType:
                b.Ops = WarKit.Parse(root, modId, rec.Problems);
                foreach (var op in b.Ops) Key("operation", op.Operation, new { operation = op.Operation, template = op.Template });
                break;
            case ObjectiveKit.FileType:
                b.Objectives = ObjectiveKit.Parse(root, modId, rec.Problems);
                foreach (var o in b.Objectives) Key("objective", o.Name, new { name = o.Name, tile = o.Tile });
                break;
            case UnitTypeKit.FileType:
                b.Units = UnitTypeKit.Parse(root, modId, rec.Problems);
                foreach (var u in b.Units) Key("unitType", u.Name, new { name = u.Name, @base = u.Base });
                break;
        }
        return b;
    }

    /// <summary>Checks what a mod's kit file holds against the database after its data files are merged, and keeps it.
    /// <paramref name="isGameOperation"/> says whether the game itself has an OperationData of that name (its board
    /// can't be replaced), <paramref name="hasRecord"/> whether the merged database has a record of a file and name
    /// ("OperationData", "Mod_Op").</summary>
    public static void Commit(KitBatch b, MergeRecord rec, Func<string, bool> isGameOperation, Func<string, string, bool> hasRecord)
    {
        foreach (var op in b.Ops)
        {
            if (isGameOperation(op.Operation)) { rec.Problems.Add($"operation '{op.Operation}' is one of the game's; a mod can't rebuild its board. Skipped"); continue; }
            if (Operations.TryGetValue(op.Operation, out var other)) { rec.Problems.Add($"operation '{op.Operation}' is already built by {other.Mod}; skipped"); continue; }
            if (!hasRecord("OperationData", op.Operation)) rec.Problems.Add($"operation '{op.Operation}' has no OperationData in the database, so the game never starts it (add it under data/OperationData.json)");
            Operations[op.Operation] = op;
            rec.Added.Add(op.Operation);
        }
        foreach (var o in b.Objectives)
        {
            if (Objectives.TryGetValue(o.Name, out var other)) { rec.Problems.Add($"objective '{o.Name}' is already defined by {other.Mod}; skipped"); continue; }
            Objectives[o.Name] = o;
            rec.Added.Add(o.Name);
        }
        foreach (var u in b.Units)
        {
            if (UnitTypes.TryGetValue(u.Name, out var other)) { rec.Problems.Add($"unit type '{u.Name}' is already defined by {other.Mod}; skipped"); continue; }
            UnitTypes[u.Name] = u;
            rec.Added.Add(u.Name);
        }
    }

    /// <summary>What the load report counts a kit file's items as.</summary>
    public static string Word(string type) => type switch
    {
        WarKit.FileType => "operation(s)", ObjectiveKit.FileType => "objective(s)", UnitTypeKit.FileType => "unit type(s)", _ => "item(s)",
    };
}
