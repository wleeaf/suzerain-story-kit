using System.Text.Json;

namespace ModKit.Runtime;

/// <summary>What one kit file of a mod holds, read but not yet committed.</summary>
public sealed class KitBatch
{
    public string Type;
    public List<WarOpSpec> Ops = new();
    public List<ObjectiveSpec> Objectives = new();
    public List<UnitTypeSpec> Units = new();
    public List<NewsPictureSpec> NewsPictures = new();
    public List<MapPlaceSpec> Places = new();
    public List<WarMapSpec> Maps = new();
    public List<SceneOrderSpec> Orders = new();
    public List<MapPaintSpec> Paints = new();
    public List<CreditsSpec> Credits = new();
    public List<SaveImportSpec> SaveImports = new();
    public List<MainMenuLookSpec> Looks = new();
    public List<Scene3DSpec> Scenes = new();
}

/// <summary>
/// Kit files: StoryMods/&lt;mod&gt;/kit/&lt;Type&gt;.json, for what the game keeps in Unity assets rather than its database
/// (the war board, objectives, unit types). Each is {"format": n, "items": [...]} in the kit's own documented, versioned shape
/// (docs/mod-format.md, "Kit files"). They are read with the mod's data files, inside the same all-or-nothing load: a kit file that
/// is not JSON, is of an unknown type or is newer than this runtime leaves the whole mod out. Items with a problem are
/// skipped one by one and reported. What loads is kept here for the bridges (WarBridge, ...) to build game objects from.
/// Game-independent, so MergeTest runs it too.
/// </summary>
public static class Kit
{
    /// <summary>The kit types this runtime reads.</summary>
    public static readonly string[] Types = { WarKit.FileType, ObjectiveKit.FileType, UnitTypeKit.FileType, NewsPictureKit.FileType, MapPlaceKit.FileType, WarMapKit.FileType, SceneOrderKit.FileType, MapPaintKit.FileType, CreditsKit.FileType, SaveImportKit.FileType, MainMenuLookKit.FileType, Scene3DKit.FileType };

    /// <summary>War operations of the loaded mods, by operation (OperationData) name. A later mod's operation of the
    /// same name is refused.</summary>
    public static readonly Dictionary<string, WarOpSpec> Operations = new(StringComparer.Ordinal);
    /// <summary>Objectives (kit/Objective.json) by name.</summary>
    public static readonly Dictionary<string, ObjectiveSpec> Objectives = new(StringComparer.Ordinal);
    /// <summary>Unit types (kit/UnitType.json) by asset name.</summary>
    public static readonly Dictionary<string, UnitTypeSpec> UnitTypes = new(StringComparer.Ordinal);
    /// <summary>Pictures on news articles (kit/NewsPicture.json) by article name.</summary>
    public static readonly Dictionary<string, NewsPictureSpec> NewsPictures = new(StringComparer.Ordinal);
    /// <summary>War maps (kit/WarMap.json) by name.</summary>
    public static readonly Dictionary<string, WarMapSpec> WarMaps = new(StringComparer.Ordinal);
    /// <summary>New map places (kit/MapPlace.json) by MapTokenData name.</summary>
    public static readonly Dictionary<string, MapPlaceSpec> Places = new(StringComparer.Ordinal);
    /// <summary>The order of story fragments within a step (kit/SceneOrder.json) by fragment name.</summary>
    public static readonly Dictionary<string, SceneOrderSpec> SceneOrders = new(StringComparer.Ordinal);
    /// <summary>Map paints (kit/MapPaint.json) by name.</summary>
    public static readonly Dictionary<string, MapPaintSpec> Paints = new(StringComparer.Ordinal);
    /// <summary>Lines of the mods in a story's credits (kit/Credits.json), by name.</summary>
    public static readonly Dictionary<string, CreditsSpec> Credits = new(StringComparer.Ordinal);
    /// <summary>What mods make of saves of their older versions (kit/SaveImport.json), by name.</summary>
    public static readonly Dictionary<string, SaveImportSpec> SaveImports = new(StringComparer.Ordinal);
    /// <summary>Looks of the main menu (kit/MainMenuLook.json) in load order; the last one is shown
    /// (<see cref="MainMenuLookKit.Shown"/>).</summary>
    public static readonly List<MainMenuLookSpec> MenuLooks = new();
    /// <summary>3D scenes (kit/Scene3D.json) by name.</summary>
    public static readonly Dictionary<string, Scene3DSpec> Scenes3D = new(StringComparer.Ordinal);
    /// <summary>Pictures of the loaded mods: "mod:&lt;mod&gt;/&lt;name&gt;" → the PNG file (see <see cref="ImageKit"/>).</summary>
    public static readonly Dictionary<string, string> Images = new(StringComparer.Ordinal);
    /// <summary>The loaded mods' music and sounds: "mod:&lt;mod&gt;/&lt;name&gt;" → the file (AudioKit).</summary>
    public static readonly Dictionary<string, string> Audio = new(StringComparer.Ordinal);

    public static void Clear()
    {
        Operations.Clear(); Scenes3D.Clear(); Objectives.Clear(); UnitTypes.Clear(); Images.Clear(); GameImageOwners.Clear(); AnyLangImages = false; Audio.Clear(); NewsPictures.Clear(); Places.Clear(); WarMaps.Clear(); SceneOrders.Clear(); Paints.Clear(); Credits.Clear(); SaveImports.Clear(); MenuLooks.Clear();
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
            case NewsPictureKit.FileType:
                b.NewsPictures = NewsPictureKit.Parse(root, modId, rec.Problems);
                foreach (var n in b.NewsPictures) Key("newsPicture", n.Name, new { name = n.Name, image = n.Image });
                break;
            case WarMapKit.FileType:
                b.Maps = WarMapKit.Parse(root, modId, rec.Problems);
                foreach (var m in b.Maps) Key("warMap", m.Name, new { name = m.Name, image = m.Image, tiles = m.Tiles.Count });
                break;
            case MapPlaceKit.FileType:
                b.Places = MapPlaceKit.Parse(root, modId, rec.Problems);
                foreach (var m in b.Places) Key("mapPlace", m.Name, new { name = m.Name, @base = m.Base, east = m.East, north = m.North, kind = m.Kind });
                break;
            case MapPaintKit.FileType:
                b.Paints = MapPaintKit.Parse(root, modId, rec.Problems);
                foreach (var m in b.Paints) Key("mapPaint", m.Name, new { name = m.Name, layer = m.Layer, regions = m.Regions, parts = m.Parts.Count, band = m.Band != null });
                break;
            case CreditsKit.FileType:
                b.Credits = CreditsKit.Parse(root, modId, rec.Problems);
                foreach (var c in b.Credits) Key("credits", c.Name, new { name = c.Name, pack = c.Pack, at = c.At, rows = c.Rows.Count });
                break;
            case SaveImportKit.FileType:
                b.SaveImports = SaveImportKit.Parse(root, modId, rec.Problems);
                foreach (var x in b.SaveImports) Key("saveImport", x.Name, new { name = x.Name, pack = x.Pack, from = x.From, done = x.Done, names = x.Names.Count, script = x.Script.Length });
                break;
            case MainMenuLookKit.FileType:
                b.Looks = MainMenuLookKit.Parse(root, modId, rec.Problems);
                foreach (var x in b.Looks) Key("mainMenuLook", x.Name, new { name = x.Name, logo = x.Logo, title = x.Title, subtitle = x.Subtitle, rules = x.Rules });
                break;
            case Scene3DKit.FileType:
                b.Scenes = Scene3DKit.Parse(root, modId, Path.GetDirectoryName(Path.GetDirectoryName(Path.GetFullPath(path))), rec.Problems);
                foreach (var x in b.Scenes) Key("scene3d", x.Name, new { name = x.Name, model = x.Model, result = x.Result, clicks = x.Clicks.Count });
                break;
            case SceneOrderKit.FileType:
                b.Orders = SceneOrderKit.Parse(root, modId, rec.Problems);
                foreach (var o in b.Orders) Key("sceneOrder", o.Name, new { name = o.Name, after = o.After, before = o.Before, blocksWar = o.BlocksWar, blocksTurnEnd = o.BlocksTurnEnd });
                break;
        }
        return b;
    }

    /// <summary>Checks what a mod's kit file holds against the database after its data files are merged, and keeps it.
    /// <paramref name="isGameOperation"/> says whether the game itself has an OperationData of that name (the mod then
    /// rebalances the game's operation over its own board: <see cref="WarOpSpec.OverGame"/>), <paramref name="hasRecord"/> whether the merged database has a record of a file and name
    /// ("OperationData", "Mod_Op").</summary>
    public static void Commit(KitBatch b, MergeRecord rec, Func<string, bool> isGameOperation, Func<string, string, bool> hasRecord)
    {
        // Maps first: the mod's operations may be fought on them.
        foreach (var m in b.Maps)
        {
            if (WarMaps.TryGetValue(m.Name, out var other)) { rec.Problems.Add($"war map '{m.Name}' is already defined by {other.Mod}; skipped"); continue; }
            if (m.Image.StartsWith(ImageKit.Prefix, StringComparison.Ordinal) && !Images.ContainsKey(m.Image)) rec.Problems.Add($"war map '{m.Name}': no loaded mod has the picture {m.Image}, so the table stays bare");
            WarMaps[m.Name] = m;
            rec.Added.Add(m.Name);
        }
        foreach (var op in b.Ops)
        {
            if (isGameOperation(op.Operation))
            {
                // A game operation, rebalanced: on its own board (it is the template), fought on the game's map, and
                // never settled without it (the game's story follows the fight).
                if (op.Map != null) { rec.Problems.Add($"operation '{op.Operation}' is one of the game's; it is fought on the game's war map, not on '{op.Map}'. Skipped"); continue; }
                if (op.Template != op.Operation && op.Template != WarKit.DefaultTemplate) rec.Problems.Add($"operation '{op.Operation}' is one of the game's: its board is its own, not '{op.Template}'s");
                if (op.Settle != null) { rec.Problems.Add($"operation '{op.Operation}' is one of the game's: its phases are fought on the map (\"settle\" left out)"); op.Settle = null; }
                op.Template = op.Operation;
                op.OverGame = true;
            }
            if (Operations.TryGetValue(op.Operation, out var other)) { rec.Problems.Add($"operation '{op.Operation}' is already {(op.OverGame ? "rebalanced" : "built")} by {other.Mod}; skipped"); continue; }
            if (op.Map != null && !WarMaps.ContainsKey(op.Map)) { rec.Problems.Add($"operation '{op.Operation}' is fought on the war map '{op.Map}', which no loaded mod defines (kit/WarMap.json); skipped"); continue; }
            if (!hasRecord("OperationData", op.Operation)) rec.Problems.Add($"operation '{op.Operation}' has no OperationData in the database, so the game never starts it (add it under data/OperationData.json)");
            Operations[op.Operation] = op;
            rec.Added.Add(op.Operation);
        }
        foreach (var x in b.Scenes)
        {
            if (Scenes3D.TryGetValue(x.Name, out var other)) { rec.Problems.Add($"3D scene '{x.Name}' is already defined by {other.Mod}; skipped"); continue; }
            Scenes3D[x.Name] = x;
            rec.Added.Add(x.Name);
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
        foreach (var n in b.NewsPictures)
        {
            if (!hasRecord("NewsData", n.Name)) { rec.Problems.Add($"news picture '{n.Name}': there is no news article of that name; skipped"); continue; }
            if (NewsPictures.TryGetValue(n.Name, out var other)) rec.Problems.Add($"news picture '{n.Name}' replaces the one from {other.Mod}");
            if (n.Image.StartsWith(ImageKit.Prefix, StringComparison.Ordinal) && !Images.ContainsKey(n.Image)) rec.Problems.Add($"news picture '{n.Name}': no loaded mod has the picture {n.Image}");
            NewsPictures[n.Name] = n;
            rec.Added.Add(n.Name);
        }
        foreach (var m in b.Places)
        {
            if (Places.TryGetValue(m.Name, out var other)) { rec.Problems.Add($"map place '{m.Name}' is already placed by {other.Mod}; skipped"); continue; }
            if (!hasRecord("MapTokenData", m.Name)) { rec.Problems.Add($"map place '{m.Name}' has no MapTokenData record (add it under data/MapTokenData.json); skipped"); continue; }
            if (!hasRecord("MapTokenData", m.Base)) { rec.Problems.Add($"map place '{m.Name}': the place it copies, '{m.Base}', is not in the database; skipped"); continue; }
            Places[m.Name] = m;
            rec.Added.Add(m.Name);
        }
        foreach (var m in b.Paints)
        {
            if (Paints.TryGetValue(m.Name, out var other)) { rec.Problems.Add($"map paint '{m.Name}' is already defined by {other.Mod}; skipped"); continue; }
            if (m.Regions.StartsWith(ImageKit.Prefix, StringComparison.Ordinal) && !Images.ContainsKey(m.Regions)) rec.Problems.Add($"map paint '{m.Name}': no loaded mod has the region picture {m.Regions}, so it is never drawn");
            Paints[m.Name] = m;
            rec.Added.Add(m.Name);
        }
        foreach (var c in b.Credits)
        {
            if (Credits.TryGetValue(c.Name, out var other)) { rec.Problems.Add($"credits '{c.Name}' are already given by {other.Mod}; skipped"); continue; }
            if (!hasRecord("_StoryPacks", c.Pack)) rec.Problems.Add($"credits '{c.Name}': there is no story {c.Pack}, so they are never shown");
            Credits[c.Name] = c;
            rec.Added.Add(c.Name);
        }
        foreach (var x in b.SaveImports)
        {
            if (SaveImports.TryGetValue(x.Name, out var other)) { rec.Problems.Add($"older saves '{x.Name}' are already read by {other.Mod}; skipped"); continue; }
            if (!hasRecord("_StoryPacks", x.Pack)) rec.Problems.Add($"older saves '{x.Name}': there is no story {x.Pack}, so no save is carried over");
            SaveImports[x.Name] = x;
            rec.Added.Add(x.Name);
        }
        foreach (var x in b.Looks)
        {
            if (x.Logo != null && !Images.ContainsKey(x.Logo)) rec.Problems.Add($"main menu look '{x.Name}': no loaded mod has the picture {x.Logo}, so the game's logo stays");
            var before = MainMenuLookKit.Shown(MenuLooks);
            if (before != null) rec.Notes.Add($"main menu look '{x.Name}' replaces '{before.Name}' of {before.Mod}: the menu shows one look, the last in load order");
            MenuLooks.Add(x);
            rec.Added.Add(x.Name);
        }
        bool IsFragment(string n) => SceneOrderKit.FragmentFiles.Any(f => hasRecord(f, n));
        foreach (var o in b.Orders)
        {
            if (SceneOrders.TryGetValue(o.Name, out var other)) { rec.Problems.Add($"scene order of '{o.Name}' is already given by {other.Mod}; skipped"); continue; }
            if (!IsFragment(o.Name)) { rec.Problems.Add($"scene order: '{o.Name}' is not a story fragment (conversation, decision, bill, narration or war fragment); skipped"); continue; }
            foreach (var n in o.After.Concat(o.Before).Where(n => !IsFragment(n)).ToList())
                rec.Problems.Add($"scene order of '{o.Name}': '{n}' is not a story fragment; it is left out");
            o.After = o.After.Where(IsFragment).ToList(); o.Before = o.Before.Where(IsFragment).ToList();
            SceneOrders[o.Name] = o;
            rec.Added.Add(o.Name);
        }
    }

    /// <summary>Checks a mod's pictures and keeps the good ones under their keys; a bad picture is reported and left
    /// out (it never leaves the mod out).</summary>
    public static void AddImages(StoryMod mod, MergeRecord rec)
    {
        foreach (var (name, path) in mod.Images.OrderBy(p => p.Key, StringComparer.Ordinal))
        {
            var key = ImageKit.Key(mod.Id, name);
            var (w, h, problem) = ImageKit.Check(path);
            rec.ItemKeys.Add(("image", key));
            rec.Items.Add(JsonDocument.Parse(JsonSerializer.Serialize(new { key, w, h })).RootElement.Clone());
            if (problem != null) { rec.Problems.Add($"images/{name}.png {problem}; left out"); continue; }
            Images[key] = path;
            rec.Added.Add(key);
        }
        foreach (var (name, path) in mod.GameImages.OrderBy(p => p.Key, StringComparer.Ordinal))
        {
            var key = ImageKit.GameKey(name);
            var (w, h, problem) = ImageKit.Check(path);
            rec.ItemKeys.Add(("image", key));
            rec.Items.Add(JsonDocument.Parse(JsonSerializer.Serialize(new { key, w, h })).RootElement.Clone());
            if (problem != null) { rec.Problems.Add($"images/game/{Path.GetFileName(path)} {problem}; left out"); continue; }
            if (GameImageOwners.TryGetValue(key, out var first)) { rec.Problems.Add($"images/game/{name}.png: {first} replaces that game picture too, and loads first; its picture is used"); continue; }
            GameImageOwners[key] = mod.Id;
            Images[key] = path;
            rec.Added.Add(key);
        }
        // a language's pictures: a later mod's wins, as with its texts
        foreach (var (language, files) in mod.LangImages.OrderBy(p => p.Key, StringComparer.Ordinal))
            foreach (var (name, path) in files.OrderBy(p => p.Key, StringComparer.Ordinal))
            {
                var key = ImageKit.LangKey(language, name);
                var (w, h, problem) = ImageKit.Check(path);
                rec.ItemKeys.Add(("image", key));
                rec.Items.Add(JsonDocument.Parse(JsonSerializer.Serialize(new { key, w, h })).RootElement.Clone());
                if (problem != null) { rec.Problems.Add($"lang/{language}/{Path.GetFileName(path)} {problem}; left out"); continue; }
                Images[key] = path;
                AnyLangImages = true;
                rec.Added.Add(key);
            }
    }

    /// <summary>Which mod replaces each game picture (the first loaded).</summary>
    public static readonly Dictionary<string, string> GameImageOwners = new(StringComparer.Ordinal);
    public static bool AnyGameImages => GameImageOwners.Count > 0 || AnyLangImages;
    static bool AnyLangImages;
    /// <summary>The key of the picture shown in place of the game's of that name (see <see cref="ImageKit.ReplacementOf"/>), or null.</summary>
    public static string ReplacementOf(string name) => AnyGameImages ? ImageKit.ReplacementOf(name, Localisation.KitLanguage, Images.ContainsKey) : null;

    /// <summary>Checks a mod's music and sounds and keeps the good ones under their keys; a bad file is reported and
    /// left out (it never leaves the mod out).</summary>
    public static void AddAudio(StoryMod mod, MergeRecord rec)
    {
        foreach (var (name, path) in mod.Audio.OrderBy(p => p.Key, StringComparer.Ordinal))
        {
            var key = AudioKit.Key(mod.Id, name);
            var (channels, rate, seconds, problem) = AudioKit.Check(path);
            rec.ItemKeys.Add(("audio", key));
            rec.Items.Add(JsonDocument.Parse(JsonSerializer.Serialize(new { key, channels, rate, seconds = Math.Round(seconds, 2) })).RootElement.Clone());
            if (problem != null) { rec.Problems.Add($"audio/{Path.GetFileName(path)} {problem}; left out"); continue; }
            Audio[key] = path;
            rec.Added.Add(key);
        }
    }

    /// <summary>The mod tracks and sounds a mod's files play that no loaded mod has (a name ending in "_Loop" is found
    /// when its track is: the track then loops whole), as problems of its audio record.</summary>
    public static void CheckAudioUses(StoryMod mod, MergeRecord rec)
    {
        foreach (var (folder, files) in new[] { ("data", mod.DataFiles), ("kit", mod.KitFiles) })
            foreach (var (name, path) in files.OrderBy(p => p.Key, StringComparer.Ordinal))
            {
                string text;
                try { text = StoryMod.ReadText(path); } catch { continue; }
                foreach (var key in AudioKit.PlayedIn(text))
                    if (AudioKit.Resolve(Audio, key, out _) == null)
                        rec.Problems.Add($"{folder}/{name}.json plays {key}, which no loaded mod has (StoryMods/{key.Substring(ImageKit.Prefix.Length).Split('/')[0]}/audio/{key.Split('/').Last()}.ogg or .wav); it stays silent");
            }
    }

    /// <summary>What the load report counts a kit file's items as.</summary>
    public static string Word(string type) => type switch
    {
        WarKit.FileType => "operation(s)", ObjectiveKit.FileType => "objective(s)", UnitTypeKit.FileType => "unit type(s)", NewsPictureKit.FileType => "news picture(s)", MapPlaceKit.FileType => "map place(s)", WarMapKit.FileType => "war map(s)", SceneOrderKit.FileType => "scene order(s)", Scene3DKit.FileType => "3D scene(s)", MapPaintKit.FileType => "map paint(s)", CreditsKit.FileType => "credits line set(s)", SaveImportKit.FileType => "older save reader(s)", MainMenuLookKit.FileType => "main menu look(s)", "images" => "picture(s)", "audio" => "track(s) and sound(s)", _ => "item(s)",
    };
}
