using System.Text.Json;
using MelonLoader;

namespace ModKit.Runtime;

/// <summary>One mod folder: mod.json plus data/*.json.</summary>
public class StoryMod
{
    public string Id, Name, Version, Dir;
    public int Format;
    public bool Enabled = true;
    /// <summary>Game file name (without .json) → path of the mod's file for it.</summary>
    public Dictionary<string, string> DataFiles = new();

    public const int SupportedFormat = 1;

    public static List<StoryMod> Discover(string modsDir, MelonLogger.Instance log)
    {
        var mods = new List<StoryMod>();
        foreach (var dir in Directory.GetDirectories(modsDir).OrderBy(d => d, StringComparer.OrdinalIgnoreCase))
        {
            var manifest = Path.Combine(dir, "mod.json");
            if (!File.Exists(manifest)) continue;
            try
            {
                using var doc = JsonDocument.Parse(File.ReadAllText(manifest));
                var r = doc.RootElement;
                var m = new StoryMod
                {
                    Dir = dir,
                    Id = Str(r, "id") ?? Path.GetFileName(dir),
                    Name = Str(r, "name") ?? Path.GetFileName(dir),
                    Version = Str(r, "version") ?? "0",
                    Format = r.TryGetProperty("format", out var f) && f.TryGetInt32(out var fi) ? fi : 1,
                    Enabled = !r.TryGetProperty("enabled", out var en) || en.ValueKind != JsonValueKind.False,
                };
                if (!m.Enabled) { log.Msg($"{m.Id}: disabled in mod.json, skipped."); continue; }
                if (m.Format > SupportedFormat) { log.Warning($"{m.Id}: format {m.Format} is newer than this runtime ({SupportedFormat}); skipped."); continue; }
                var data = Path.Combine(dir, "data");
                if (Directory.Exists(data))
                    foreach (var file in Directory.GetFiles(data, "*.json"))
                        m.DataFiles[Path.GetFileNameWithoutExtension(file)] = file;
                mods.Add(m);
            }
            catch (Exception e) { log.Error($"{Path.GetFileName(dir)}: cannot read mod.json: {e.Message}"); }
        }
        return mods;
    }

    static string Str(JsonElement e, string name) =>
        e.TryGetProperty(name, out var v) && v.ValueKind == JsonValueKind.String ? v.GetString() : null;
}
