using System.Text;
using System.Text.Encodings.Web;
using System.Text.Json;

namespace ModKit.Runtime;

/// <summary>Something wrong with a mod as a whole (its folder or mod.json), for the log and the load report.</summary>
public sealed class ModProblem
{
    public readonly string Mod, File, Message;
    /// <summary>A mod skipped because it needs a newer Story Kit: the version it asks for, and its name for people.</summary>
    public string NeedsKit, ModName;
    public ModProblem(string mod, string file, string message) { Mod = mod; File = file; Message = message; }
}

/// <summary>One mod folder: mod.json plus data/*.json (and kit/*.json). Kept free of game and loader types so the offline
/// MergeTest can run discovery too.</summary>
public class StoryMod
{
    public string Id, Name, Version, Dir;
    /// <summary>mod.json's "requiresKit": the lowest Story Kit the mod needs (the editor works it out), as "x.y.z";
    /// null: none, or not a version (reported, see <see cref="RequiresKitOf"/>).</summary>
    public string RequiresKit;
    public int Format;
    /// <summary>mod.json's "api": the Story Kit API major version the mod's code is written for (1 when not given).</summary>
    public int Api = 1;
    /// <summary>mod.json's "enabled" (true when not given): whether the mod is on until the player says otherwise (<see cref="ModChoices"/>).</summary>
    public bool Enabled = true;
    /// <summary>Game file name (without .json) → path of the mod's file for it.</summary>
    public Dictionary<string, string> DataFiles = new(StringComparer.Ordinal);
    /// <summary>Kit type name (without .json) → path of the mod's kit/&lt;Type&gt;.json (see <see cref="Kit"/>).</summary>
    public Dictionary<string, string> KitFiles = new(StringComparer.Ordinal);
    /// <summary>Picture name (file name without .png) → path of the mod's images/&lt;name&gt;.png (see <see cref="ImageKit"/>).</summary>
    public Dictionary<string, string> Images = new(StringComparer.Ordinal);
    /// <summary>images/game/*.png: replacements for the game's own pictures, by the game picture's name.</summary>
    public Dictionary<string, string> GameImages = new(StringComparer.Ordinal);
    /// <summary>Track or sound name (file name without .ogg/.wav) → path of the mod's audio/&lt;name&gt; file (see <see cref="AudioKit"/>).</summary>
    public Dictionary<string, string> Audio = new(StringComparer.Ordinal);
    /// <summary>lang/&lt;Language&gt;.json: the mod's translations (<see cref="Localisation"/>), language → path.</summary>
    public Dictionary<string, string> LangFiles = new(StringComparer.Ordinal);
    /// <summary>lang/&lt;Language&gt;/*.png|dds: the game's pictures as that language shows them, language → picture name → path.</summary>
    public Dictionary<string, Dictionary<string, string>> LangImages = new(StringComparer.Ordinal);
    /// <summary>fonts/*.ttf|otf: fonts for the mod's translations, used where the game's fonts lack a letter; full paths.</summary>
    public List<string> Fonts = new();
    /// <summary>code/**/*.cs: the mod's C# source, compiled by the kit (<see cref="CodeMods"/>); full paths, in order.</summary>
    public List<string> CodeSources = new();
    /// <summary>code/*.dll: libraries and prebuilt code the mod ships; full paths, in order.</summary>
    public List<string> CodeLibraries = new();

    /// <summary>Whether the mod puts anything into the game's data (records, kit files, pictures, sounds, translations):
    /// switching it on or off means reading the game's database again.</summary>
    public bool HasData => DataFiles.Count + KitFiles.Count + Images.Count + GameImages.Count + Audio.Count + LangFiles.Count + LangImages.Count + Fonts.Count > 0;

    public const int SupportedFormat = 1;
    /// <summary>The folder of a mod's C# code.</summary>
    public const string CodeFolder = "code";

    /// <summary>How mod JSON is read: comments and trailing commas are forgiven (hand-written files have them).</summary>
    public static readonly JsonDocumentOptions JsonOptions = new() { CommentHandling = JsonCommentHandling.Skip, AllowTrailingCommas = true };

    /// <summary>Folders in StoryMods that belong to the runtime, not to mods.</summary>
    /// <summary>Folders in StoryMods that aren't story mods: the playtest's, and those of MelonLoader mods and BepInEx
    /// plugins (their settings; docs/other-mods.md).</summary>
    static readonly string[] OwnFolders = { "playtest", "UserData", "BepInEx" };

    static bool HasDlls(string dir)
    {
        try { return Directory.EnumerateFiles(dir, "*.dll", SearchOption.AllDirectories).Any(); }
        catch { return false; }
    }

    /// <summary>Every mod folder in <paramref name="modsDir"/>, in a fixed order (folder name, case-insensitive, then
    /// ordinal, so Windows, Proton and Linux agree). Folders that cannot load are left out and described in
    /// <paramref name="problems"/>; one bad folder never stops the others.</summary>
    /// <param name="kitVersion">The Story Kit's version (Plugin.Version): a mod whose "requiresKit" is newer is left out,
    /// with a problem that names the version it needs (<see cref="ModProblem.NeedsKit"/>). Null: not checked.</param>
    /// <param name="withOff">Mods whose mod.json has "enabled": false are returned too (<see cref="Enabled"/> false), for the
    /// Mods page, where the player can switch them on; else they are left out.</param>
    public static List<StoryMod> Discover(string modsDir, List<ModProblem> problems, Action<string> info = null, string kitVersion = null, bool withOff = false)
    {
        var mods = new List<StoryMod>();
        string[] dirs;
        try { dirs = Directory.GetDirectories(modsDir); }
        catch (Exception e) { problems.Add(new("StoryMods", "", $"cannot list {modsDir}: {e.Message}")); return mods; }
        foreach (var dir in dirs.OrderBy(d => Path.GetFileName(d), StringComparer.OrdinalIgnoreCase).ThenBy(d => Path.GetFileName(d), StringComparer.Ordinal))
        {
            var folder = Path.GetFileName(dir);
            if (folder.StartsWith(".", StringComparison.Ordinal)) continue;
            try
            {
                var manifest = Path.Combine(dir, "mod.json");
                if (!File.Exists(manifest))
                {
                    // An unzip tool often makes StoryMods/<id>/<id>/mod.json.
                    var nested = Directory.GetDirectories(dir).OrderBy(d => d, StringComparer.Ordinal)
                        .FirstOrDefault(d => File.Exists(Path.Combine(d, "mod.json")));
                    if (nested != null)
                        problems.Add(new(folder, "mod.json", $"mod.json is one folder too deep (StoryMods/{folder}/{Path.GetFileName(nested)}/mod.json). " +
                            $"Move everything inside StoryMods/{folder}/{Path.GetFileName(nested)} up into StoryMods/{folder}. Not loaded."));
                    else if (OwnFolders.Contains(folder, StringComparer.OrdinalIgnoreCase)) { }
                    // A MelonLoader mod or a BepInEx plugin, unzipped as it comes: ForeignMods runs it.
                    else if (HasDlls(dir)) info?.Invoke($"StoryMods/{folder} has no mod.json: not a story mod; its DLLs are run if they are MelonLoader or BepInEx mods.");
                    else
                        problems.Add(new(folder, "mod.json", $"StoryMods/{folder} has no mod.json, so it is not a mod. Not loaded."));
                    continue;
                }
                JsonElement r;
                try
                {
                    using var doc = JsonDocument.Parse(ReadText(manifest), JsonOptions);
                    r = doc.RootElement.Clone();
                }
                catch (Exception e) { problems.Add(new(folder, "mod.json", $"mod.json is not valid JSON ({e.Message}). Not loaded.")); continue; }
                if (r.ValueKind != JsonValueKind.Object) { problems.Add(new(folder, "mod.json", "mod.json must be a JSON object ({\"id\": ...}). Not loaded.")); continue; }
                var m = new StoryMod
                {
                    Dir = dir,
                    Id = Str(r, "id") ?? folder,
                    Name = Str(r, "name") ?? Str(r, "id") ?? folder,
                    Version = Str(r, "version") ?? "0",
                    Format = r.TryGetProperty("format", out var f) && f.ValueKind == JsonValueKind.Number && f.TryGetInt32(out var fi) ? fi : 1,
                    Enabled = !r.TryGetProperty("enabled", out var en) || en.ValueKind != JsonValueKind.False,
                    RequiresKit = RequiresKitOf(r, out var badKit),
                    Api = r.TryGetProperty("api", out var ap) && ap.ValueKind == JsonValueKind.Number && ap.TryGetInt32(out var api) ? api : 1,
                };
                if (!m.Enabled && !withOff) { info?.Invoke($"{m.Id}: disabled in mod.json, skipped."); continue; }
                // A requiresKit that isn't a version: the mod loads as one without the field would (a typo shouldn't
                // lock a mod out), and the load report says so, so the author sees it.
                if (badKit != null)
                {
                    var why = $"mod.json's requiresKit {badKit} is not a Story Kit version (like \"0.2.0\"), so this Story Kit cannot tell whether the mod needs a newer one. Loaded anyway.";
                    problems.Add(new(m.Id, "mod.json", why));
                    info?.Invoke($"{m.Id}: {why}");
                }
                if (kitVersion != null && m.RequiresKit != null && KitVersion.Compare(m.RequiresKit, kitVersion) > 0)
                {
                    problems.Add(new(m.Id, "mod.json", $"{m.Name} needs Story Kit {m.RequiresKit} or newer, and this game has Story Kit {kitVersion}. " +
                        "Update the Story Kit (storykit.wleeaf.dev) to play it. Not loaded.") { NeedsKit = m.RequiresKit, ModName = m.Name });
                    continue;
                }
                if (m.Format > SupportedFormat) { problems.Add(new(m.Id, "mod.json", $"format {m.Format} is newer than this runtime ({SupportedFormat}); update the mod kit runtime. Not loaded.")); continue; }
                var same = mods.FirstOrDefault(x => string.Equals(x.Id, m.Id, StringComparison.OrdinalIgnoreCase));
                if (same != null)
                {
                    problems.Add(new(m.Id, "mod.json", $"StoryMods/{folder} has the same id as StoryMods/{Path.GetFileName(same.Dir)}; only the first is loaded. Remove the old copy."));
                    continue;
                }
                var data = Path.Combine(dir, "data");
                if (Directory.Exists(data))
                {
                    foreach (var file in Directory.GetFiles(data).OrderBy(p => p, StringComparer.Ordinal))
                    {
                        var name = Path.GetFileName(file);
                        if (name.StartsWith(".", StringComparison.Ordinal)) continue;
                        if (!Path.GetExtension(file).Equals(".json", StringComparison.OrdinalIgnoreCase))
                        {
                            info?.Invoke($"{m.Id}: data/{name} is not a .json file; ignored.");
                            continue;
                        }
                        m.DataFiles[Path.GetFileNameWithoutExtension(file)] = file;
                    }
                }
                var kit = Path.Combine(dir, "kit");
                if (Directory.Exists(kit))
                    foreach (var file in Directory.GetFiles(kit).OrderBy(p => p, StringComparer.Ordinal))
                    {
                        var name = Path.GetFileName(file);
                        if (name.StartsWith(".", StringComparison.Ordinal)) continue;
                        if (!Path.GetExtension(file).Equals(".json", StringComparison.OrdinalIgnoreCase)) { info?.Invoke($"{m.Id}: kit/{name} is not a .json file; ignored."); continue; }
                        m.KitFiles[Path.GetFileNameWithoutExtension(file)] = file;
                    }
                var images = Path.Combine(dir, ImageKit.Folder);
                if (Directory.Exists(images))
                    foreach (var file in Directory.GetFiles(images).OrderBy(p => p, StringComparer.Ordinal))
                    {
                        var name = Path.GetFileName(file);
                        if (name.StartsWith(".", StringComparison.Ordinal)) continue;
                        if (!Path.GetExtension(file).Equals(".png", StringComparison.OrdinalIgnoreCase)) { info?.Invoke($"{m.Id}: images/{name} is not a .png file; ignored."); continue; }
                        var key = Path.GetFileNameWithoutExtension(file);
                        if (!ImageKit.NameOk(key)) { info?.Invoke($"{m.Id}: images/{name}: a picture's name may only use letters, digits, _ and -; ignored."); continue; }
                        m.Images[key] = file;
                    }
                var gameImages = Path.Combine(dir, ImageKit.Folder, ImageKit.GameFolder);
                if (Directory.Exists(gameImages))
                    foreach (var file in Directory.GetFiles(gameImages).OrderBy(p => p, StringComparer.Ordinal))
                    {
                        var name = Path.GetFileName(file);
                        if (name.StartsWith(".", StringComparison.Ordinal)) continue;
                        if (!ImageKit.IsPicture(name)) { info?.Invoke($"{m.Id}: images/game/{name} is not a .png or .dds file; ignored."); continue; }
                        var key = Path.GetFileNameWithoutExtension(file);
                        if (!ImageKit.GameNameOk(key)) { info?.Invoke($"{m.Id}: images/game/{name}: the name can't be a game picture's; ignored."); continue; }
                        m.GameImages[key] = file;
                    }
                var audio = Path.Combine(dir, AudioKit.Folder);
                if (Directory.Exists(audio))
                    foreach (var file in Directory.GetFiles(audio).OrderBy(p => p, StringComparer.Ordinal))
                    {
                        var name = Path.GetFileName(file);
                        if (name.StartsWith(".", StringComparison.Ordinal)) continue;
                        if (!AudioKit.IsAudioFile(file)) { info?.Invoke($"{m.Id}: audio/{name} is not an .ogg or .wav file; ignored."); continue; }
                        var key = Path.GetFileNameWithoutExtension(file);
                        if (!AudioKit.NameOk(key)) { info?.Invoke($"{m.Id}: audio/{name}: a track's name may only use letters, digits, _ and -; ignored."); continue; }
                        if (m.Audio.ContainsKey(key)) { info?.Invoke($"{m.Id}: audio/{name}: there is another file named {key}; ignored."); continue; }
                        m.Audio[key] = file;
                    }
                var lang = Path.Combine(dir, Localisation.Folder);
                if (Directory.Exists(lang))
                    foreach (var file in Directory.GetFiles(lang).OrderBy(p => p, StringComparer.Ordinal))
                    {
                        var name = Path.GetFileName(file);
                        if (name.StartsWith(".", StringComparison.Ordinal)) continue;
                        int l = Path.GetExtension(file).Equals(".json", StringComparison.OrdinalIgnoreCase) ? Localisation.LanguageOf(name) : -1;
                        if (l < 0) { info?.Invoke($"{m.Id}: lang/{name} is not a translation (lang/<Language>.json: one of {string.Join(", ", Localisation.Languages.Skip(1))}, or a language the game doesn't have, named in letters, such as Italian.json); ignored."); continue; }
                        m.LangFiles[Localisation.Name(l)] = file;
                    }
                if (Directory.Exists(lang))
                    foreach (var folderOf in Directory.GetDirectories(lang).OrderBy(p => p, StringComparer.Ordinal))
                    {
                        var language = Path.GetFileName(folderOf);
                        if (language.StartsWith(".", StringComparison.Ordinal)) continue;
                        // beside its lang/<Language>.json, so a folder never starts a language of its own
                        int l = m.LangFiles.Keys.Any(k => k.Equals(language, StringComparison.OrdinalIgnoreCase)) ? Localisation.LanguageOf(language) : -1;
                        if (l < Localisation.FirstKitLanguage) { info?.Invoke($"{m.Id}: lang/{language}/ holds pictures of a language, which needs lang/{language}.json beside it and a language the game doesn't have; ignored."); continue; }
                        var of = new Dictionary<string, string>(StringComparer.Ordinal);
                        foreach (var file in Directory.GetFiles(folderOf).OrderBy(p => p, StringComparer.Ordinal))
                        {
                            var name = Path.GetFileName(file);
                            if (name.StartsWith(".", StringComparison.Ordinal)) continue;
                            var key = Path.GetFileNameWithoutExtension(file);
                            if (!ImageKit.IsPicture(name) || !ImageKit.GameNameOk(key)) { info?.Invoke($"{m.Id}: lang/{language}/{name} is not a .png or .dds picture named as one of the game's; ignored."); continue; }
                            of[key] = file;
                        }
                        if (of.Count > 0) m.LangImages[Localisation.Name(l)] = of;
                    }
                var fonts = Path.Combine(dir, "fonts");
                if (Directory.Exists(fonts))
                    foreach (var file in Directory.GetFiles(fonts).OrderBy(p => p, StringComparer.Ordinal))
                    {
                        var name = Path.GetFileName(file);
                        if (name.StartsWith(".", StringComparison.Ordinal)) continue;
                        var ext = Path.GetExtension(file).ToLowerInvariant();
                        if (ext is ".ttf" or ".otf") m.Fonts.Add(file);
                        else if (ext is not ".txt" and not ".md") info?.Invoke($"{m.Id}: fonts/{name} is not a .ttf or .otf font; ignored.");
                    }
                var code = Path.Combine(dir, CodeFolder);
                if (Directory.Exists(code))
                {
                    foreach (var file in Directory.GetFiles(code, "*.cs", SearchOption.AllDirectories).OrderBy(p => p, StringComparer.Ordinal))
                        if (!Path.GetRelativePath(code, file).Split(Path.DirectorySeparatorChar).Any(part => part.StartsWith(".", StringComparison.Ordinal) || part is "bin" or "obj"))
                            m.CodeSources.Add(file);
                    foreach (var file in Directory.GetFiles(code, "*.dll").OrderBy(p => p, StringComparer.Ordinal))
                        if (!Path.GetFileName(file).StartsWith(".", StringComparison.Ordinal)) m.CodeLibraries.Add(file);
                }
                if (m.DataFiles.Count == 0 && m.KitFiles.Count == 0 && m.Images.Count == 0 && m.GameImages.Count == 0 && m.Audio.Count == 0 && m.LangFiles.Count == 0 && m.Fonts.Count == 0 && m.CodeSources.Count == 0 && m.CodeLibraries.Count == 0)
                    problems.Add(new(m.Id, "mod.json", $"StoryMods/{folder} has no data/*.json, kit/*.json or code/*.cs files, so the mod changes nothing."));
                mods.Add(m);
            }
            catch (Exception e) { problems.Add(new(folder, "mod.json", $"cannot read StoryMods/{folder}: {e.Message}. Not loaded.")); }
        }
        return mods;
    }

    /// <summary>A text file as a string: UTF-8 (with or without a BOM), or UTF-16/32 with a BOM; any extra leading
    /// BOM characters are dropped.</summary>
    public static string ReadText(string path) => File.ReadAllText(path).TrimStart('﻿');

    /// <summary>mod.json's "requiresKit" as a version ("0.3.0"); null when there is none (no field, or null). A string
    /// ("0.3.0", "v0.3", "V0.3.0") or a number (0.3 → "0.3.0") is read; anything else that is there is not a version:
    /// null, and <paramref name="bad"/> is how it was written, for the load report.</summary>
    public static string RequiresKitOf(JsonElement r, out string bad)
    {
        bad = null;
        if (!r.TryGetProperty("requiresKit", out var v) || v.ValueKind == JsonValueKind.Null) return null;
        var text = v.ValueKind switch { JsonValueKind.String => v.GetString(), JsonValueKind.Number => v.GetRawText(), _ => null };
        var n = KitVersion.Parse(text);
        if (n != null) return string.Join(".", n);
        bad = v.ValueKind == JsonValueKind.String ? "\"" + Shorten(v.GetString(), 40) + "\"" : Shorten(v.GetRawText(), 40);
        return null;
    }

    static string Shorten(string s, int max) { s = (s ?? "").Replace('\n', ' ').Replace('\r', ' '); return s.Length <= max ? s : s.Substring(0, max - 3) + "..."; }

    static string Str(JsonElement e, string name) =>
        e.TryGetProperty(name, out var v) && v.ValueKind == JsonValueKind.String && !string.IsNullOrWhiteSpace(v.GetString()) ? v.GetString().Trim() : null;
}

/// <summary>Story Kit versions ("0.2.0"): the numbers compared one by one; a suffix ("-beta") is ignored.</summary>
public static class KitVersion
{
    /// <summary>A version's three numbers ("V0.3" → [0, 3, 0]); null when it isn't one, a number too big for an int
    /// included (so "99999999999.0.0" is not read as 0.0.0). As the editor's parseVersion (editor/src/lib/kitversion.ts).</summary>
    public static int[] Parse(string v)
    {
        var m = System.Text.RegularExpressions.Regex.Match(v ?? "", @"^\s*[vV]?([0-9]+)(?:\.([0-9]+))?(?:\.([0-9]+))?(?:[-+].*)?\s*$");
        if (!m.Success) return null;
        var r = new int[3];
        for (int g = 1; g <= 3; g++)
        {
            if (!m.Groups[g].Success) continue;
            if (!int.TryParse(m.Groups[g].Value, System.Globalization.NumberStyles.None, System.Globalization.CultureInfo.InvariantCulture, out r[g - 1])) return null;
        }
        return r;
    }

    /// <summary>Negative when a is older than b; a version that isn't one counts as the oldest.</summary>
    public static int Compare(string a, string b)
    {
        var x = Parse(a) ?? new[] { -1, 0, 0 }; var y = Parse(b) ?? new[] { -1, 0, 0 };
        for (int i = 0; i < 3; i++) if (x[i] != y[i]) return x[i].CompareTo(y[i]);
        return 0;
    }
}

/// <summary>File helpers shared by the runtime and the tests.</summary>
public static class Files
{
    /// <summary>JSON text the way the game writes its own files: UTF-8 kept as is, not \u-escaped.</summary>
    public static readonly JsonSerializerOptions Json = new() { Encoder = JavaScriptEncoder.UnsafeRelaxedJsonEscaping };
    public static readonly JsonSerializerOptions JsonIndented = new() { Encoder = JavaScriptEncoder.UnsafeRelaxedJsonEscaping, WriteIndented = true };

    /// <summary>Writes the whole file under a temporary name, then moves it into place, so a reader (the editor) never
    /// sees half a file. UTF-8 without a BOM.</summary>
    public static void WriteAtomic(string path, string text)
    {
        var dir = Path.GetDirectoryName(Path.GetFullPath(path));
        Directory.CreateDirectory(dir);
        var tmp = Path.Combine(dir, "." + Path.GetFileName(path) + "." + Environment.ProcessId + ".tmp");
        try
        {
            File.WriteAllText(tmp, text, new UTF8Encoding(false));
            File.Move(tmp, path, overwrite: true);
        }
        finally { try { if (File.Exists(tmp)) File.Delete(tmp); } catch { } }
    }
}
