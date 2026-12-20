namespace ModKit.Runtime;

/// <summary>A DLL found under StoryMods that isn't a story mod's.</summary>
sealed class ForeignFile
{
    public string Path;
    /// <summary>melonloader, bepinex, library, native, or what can't run here: bepinex5, patcher, unreadable.</summary>
    public string Kind;
    public string Name;
    public Version Version;
    /// <summary>The folder the mod was unpacked into (see <see cref="ForeignScan.RootOf"/>).</summary>
    public string Root;
    public override string ToString() => $"{Kind} {Name} {Path}";
}

/// <summary>
/// Finds the DLLs of other mod loaders' mods under StoryMods: in any folder that isn't a story mod's (no mod.json), at
/// any depth, or loose. A mod unzipped as it ships (StoryMods/X/Mods/Mod.dll, StoryMods/X/BepInEx/plugins/...,
/// StoryMods/X/Mod.dll, StoryMods/Mod.dll) is found the same way. The loaders' own files and the game's are not mods.
/// </summary>
static class ForeignScan
{
    /// <summary>Folders never looked in: loader installs copied in whole, caches, the kit's own.</summary>
    static readonly HashSet<string> SkipDirs = new(StringComparer.OrdinalIgnoreCase)
    {
        "MelonLoader", "dotnet", "Il2CppAssemblies", "UserData", "playtest", "Managed", "KitLoader",
    };

    /// <summary>Folders under a BepInEx folder that hold BepInEx itself, not plugins.</summary>
    static readonly HashSet<string> SkipUnderBepInEx = new(StringComparer.OrdinalIgnoreCase)
    {
        "core", "interop", "unity-libs", "cache", "config", "patchers", "Unity.IL2CPP", "Unity.Mono",
    };

    /// <summary>Every DLL under <paramref name="storyMods"/> outside story mods, with what it is. Notes say what was
    /// left out and why.</summary>
    public static List<ForeignFile> Find(string storyMods, List<string> notes)
    {
        var found = new List<ForeignFile>();
        if (!Directory.Exists(storyMods)) return found;
        Walk(storyMods, storyMods, false, found, notes, 0);
        return found;
    }

    static void Walk(string storyMods, string dir, bool inBepInEx, List<ForeignFile> found, List<string> notes, int depth)
    {
        if (depth > 12) return;
        if (depth > 0 && File.Exists(Path.Combine(dir, "mod.json"))) return; // a story mod: its code/ is the kit's
        IEnumerable<string> files, dirs;
        try { files = Directory.EnumerateFiles(dir, "*.dll").OrderBy(f => f, StringComparer.OrdinalIgnoreCase).ToList(); }
        catch { return; }
        foreach (var f in files)
        {
            var file = new ForeignFile { Path = f, Root = RootOf(storyMods, f) };
            var name = ForeignWorld.ReadName(f);
            if (name == null)
            {
                file.Kind = "native";
                file.Name = Path.GetFileNameWithoutExtension(f);
            }
            else
            {
                file.Name = name.Name;
                file.Version = name.Version ?? new Version(0, 0, 0, 0);
                file.Kind = ForeignWorld.Classify(f);
            }
            found.Add(file);
        }
        try { dirs = Directory.EnumerateDirectories(dir).OrderBy(d => d, StringComparer.OrdinalIgnoreCase).ToList(); }
        catch { return; }
        foreach (var d in dirs)
        {
            var n = Path.GetFileName(d);
            if (n.StartsWith(".")) continue;
            if (SkipDirs.Contains(n))
            {
                if (n.Equals("MelonLoader", StringComparison.OrdinalIgnoreCase) || n.Equals("dotnet", StringComparison.OrdinalIgnoreCase))
                    notes.Add($"{Rel(storyMods, d)}: MelonLoader's own files, not mods; not looked in (the Story Kit stands in for MelonLoader).");
                continue;
            }
            if (inBepInEx && SkipUnderBepInEx.Contains(n))
            {
                if (n.Equals("patchers", StringComparison.OrdinalIgnoreCase) && Directory.EnumerateFiles(d, "*.dll", SearchOption.AllDirectories).Any())
                    notes.Add($"{Rel(storyMods, d)}: BepInEx patchers change the game's files before it starts; the Story Kit can't run them.");
                continue;
            }
            Walk(storyMods, d, inBepInEx || n.Equals("BepInEx", StringComparison.OrdinalIgnoreCase), found, notes, depth + 1);
        }
    }

    /// <summary>
    /// The folder a mod was unpacked into: the folder holding its BepInEx/ (BepInEx's layout), or its Mods/, Plugins/
    /// or UserLibs/ (MelonLoader's layout); otherwise its top folder under StoryMods, or StoryMods for a loose file.
    /// MelonLoader's and BepInEx's folders (UserLibs, PluginPath, the config) are read from there.
    /// </summary>
    public static string RootOf(string storyMods, string file)
    {
        var rel = Path.GetRelativePath(storyMods, Path.GetDirectoryName(file)!);
        if (rel == "." || rel.StartsWith("..")) return storyMods;
        var parts = rel.Split(new[] { Path.DirectorySeparatorChar, Path.AltDirectorySeparatorChar }, StringSplitOptions.RemoveEmptyEntries);
        for (int i = 0; i < parts.Length; i++)
            if (parts[i].Equals("BepInEx", StringComparison.OrdinalIgnoreCase))
                return i == 0 ? storyMods : Path.Combine(new[] { storyMods }.Concat(parts.Take(i)).ToArray());
        for (int i = 0; i < parts.Length; i++)
            if (parts[i] is var p && (p.Equals("Mods", StringComparison.OrdinalIgnoreCase) || p.Equals("Plugins", StringComparison.OrdinalIgnoreCase) || p.Equals("UserLibs", StringComparison.OrdinalIgnoreCase)))
                return i == 0 ? storyMods : Path.Combine(new[] { storyMods }.Concat(parts.Take(i)).ToArray());
        return Path.Combine(storyMods, parts[0]);
    }

    public static string Rel(string storyMods, string path) => "StoryMods/" + Path.GetRelativePath(storyMods, path).Replace('\\', '/');
}
