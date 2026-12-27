using System.Text.Json;
using System.Text.Json.Nodes;

namespace ModKit.Runtime;

/// <summary>
/// Which mods the player switched on or off on the main menu's Mods page: "mods" in StoryMods/.kit-settings.json,
/// <c>{"mods": {"zille-war": false}}</c>. A mod that isn't there is as its mod.json has it (on, unless "enabled" is false),
/// so a new mod is on. A story mod goes by its id, another loader's mod by "dll:" and its file's assembly name. Knows no
/// Unity, so MergeTest checks it.
/// </summary>
public sealed class ModChoices
{
    public const string FileName = ".kit-settings.json";
    readonly string _path;
    readonly Dictionary<string, bool> _said = new(StringComparer.OrdinalIgnoreCase);

    ModChoices(string path) => _path = path;

    public static ModChoices Load(string modsDir)
    {
        var c = new ModChoices(Path.Combine(modsDir, FileName));
        // A file that can't be read: every mod as it comes (LocalisationHooks says that the file is broken).
        try { if (Read(c._path)?["mods"] is JsonObject o) foreach (var (id, v) in o) if (v is JsonValue j && j.TryGetValue<bool>(out var on)) c._said[id] = on; }
        catch { }
        return c;
    }

    static JsonObject Read(string path) => File.Exists(path) ? JsonNode.Parse(File.ReadAllText(path), null, StoryMod.JsonOptions) as JsonObject : null;

    public bool On(string id, bool byItself = true) => _said.TryGetValue(id, out var on) ? on : byItself;

    /// <summary>The player's choice, kept at once; the file's other settings stay. Null, or why it couldn't be kept (it
    /// counts until the game closes then).</summary>
    public string Choose(string id, bool on, bool byItself = true)
    {
        if (on == byItself) _said.Remove(id); else _said[id] = on;
        try
        {
            var root = Read(_path) ?? new JsonObject();
            // As the file has it now: another copy of the game may have written it since.
            var mods = root["mods"] as JsonObject ?? new JsonObject();
            foreach (var same in mods.Select(p => p.Key).Where(k => string.Equals(k, id, StringComparison.OrdinalIgnoreCase)).ToList()) mods.Remove(same);
            if (on != byItself) mods[id] = on;
            if (mods.Count == 0) root.Remove("mods"); else if (mods.Parent == null) root["mods"] = mods;
            Files.WriteAtomic(_path, root.ToJsonString(Files.JsonIndented));
            return null;
        }
        catch (Exception e) { return $"{FileName} can't be written ({e.Message})"; }
    }
}
