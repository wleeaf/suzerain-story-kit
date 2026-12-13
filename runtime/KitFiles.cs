using System.Text.Json;

namespace ModKit.Runtime;

/// <summary>
/// Kit files: StoryMods/&lt;mod&gt;/kit/&lt;Type&gt;.json, for what the game keeps in Unity assets rather than its database
/// (the war board). Each is {"format": n, "items": [...]} in the kit's own documented, versioned shape (README, "Kit
/// files"). They are read with the mod's data files, inside the same all-or-nothing load: a kit file that is not JSON,
/// is of an unknown type or is newer than this runtime leaves the whole mod out. Items with a problem are skipped one
/// by one and reported. What loads is kept here for the bridges (WarBridge) to build game objects from.
/// Game-independent, so MergeTest runs it too.
/// </summary>
public static class Kit
{
    /// <summary>The kit types this runtime reads.</summary>
    public static readonly string[] Types = { WarKit.FileType };

    /// <summary>War operations of the loaded mods, by operation (OperationData) name. A later mod's operation of the
    /// same name is refused.</summary>
    public static readonly Dictionary<string, WarOpSpec> Operations = new(StringComparer.Ordinal);

    public static void Clear() => Operations.Clear();

    /// <summary>Reads one kit file of a mod. Returns what it holds, to be committed with <see cref="Commit"/> once the
    /// whole mod has loaded; throws when the file cannot be used at all.</summary>
    public static List<WarOpSpec> Read(string type, string path, string modId, MergeRecord rec)
    {
        if (!Types.Contains(type)) throw new FormatException($"kit/{type}.json is not a kit type this runtime knows ({string.Join(", ", Types)}); update the mod kit runtime");
        using var doc = JsonDocument.Parse(StoryMod.ReadText(path), StoryMod.JsonOptions);
        var ops = WarKit.Parse(doc.RootElement, modId, rec.Problems);
        foreach (var op in ops)
        {
            rec.ItemKeys.Add(("operation", op.Operation));
            rec.Items.Add(JsonDocument.Parse(JsonSerializer.Serialize(new { operation = op.Operation, template = op.Template })).RootElement.Clone());
        }
        return ops;
    }

    /// <summary>Checks a mod's operations against the database after its data files are merged and adds them.
    /// <paramref name="isGameOperation"/> says whether the game itself has an OperationData of that name (its board
    /// can't be replaced), <paramref name="hasOperation"/> whether the merged database has one at all.</summary>
    public static void Commit(List<WarOpSpec> ops, MergeRecord rec, Func<string, bool> isGameOperation, Func<string, bool> hasOperation)
    {
        foreach (var op in ops)
        {
            if (isGameOperation(op.Operation)) { rec.Problems.Add($"operation '{op.Operation}' is one of the game's; a mod can't rebuild its board. Skipped"); continue; }
            if (Operations.TryGetValue(op.Operation, out var other)) { rec.Problems.Add($"operation '{op.Operation}' is already built by {other.Mod}; skipped"); continue; }
            if (!hasOperation(op.Operation)) rec.Problems.Add($"operation '{op.Operation}' has no OperationData in the database, so the game never starts it (add it under data/OperationData.json)");
            Operations[op.Operation] = op;
            rec.Added.Add(op.Operation);
        }
    }
}
