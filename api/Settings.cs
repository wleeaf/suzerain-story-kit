using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Reflection;
using System.Text.Json;
using System.Text.Json.Nodes;
using System.Threading;

namespace StoryKit;

/// <summary>
/// A mod's settings: choices the player makes once (not per game). Ask for one with its default and a label, in Start,
/// and it is on the page "Mod Options" of the game's menus, where the player changes it at any time (see
/// <see cref="Changed"/>). It is kept in <c>StoryMods/.settings/&lt;mod&gt;.json</c>, where every setting a mod asked for is
/// written with its label (and, for a choice or a key, what it may be), and a mod update never overwrites it.
/// <code>
/// bool loud = Settings.Bool("announce", true, "Announce the loan in the news");
/// int rate = Settings.Int("rate", 5, "Interest per turn (percent)");
/// string mode = Settings.Choice("mode", "muted", new[] { "off", "unmuted", "muted" }, "Run in the background");
/// string key = Settings.Key("stopKey", "F8", "Key that stops the speech");
/// </code>
/// A value the player wrote that doesn't fit (a word for a number, a choice that isn't one of the options, a key that
/// doesn't exist) is not used: the default is, with a line in the log saying why.
/// </summary>
public static class Settings
{
    sealed class File
    {
        public string Path;
        public Owner Owner;
        public JsonObject Values = new();
        public JsonObject Labels = new();
        public JsonObject Options = new();
        public readonly List<Item> Items = new();
        public bool Dirty;
        public Timer Timer;
    }

    /// <summary>A setting a mod asked for, as the menu page shows it.</summary>
    internal sealed class Item
    {
        public Owner Owner; public string Key, Label; public Type Type; public JsonNode Fallback;
        /// <summary>What it may be (a choice), else null.</summary>
        public string[] Options;
        /// <summary>The least, the most and the step of a number, when the mod said so.</summary>
        public double? Least, Most, Step;
        public bool IsKey;
        public JsonNode Value { get { var f = Load(Owner); lock (f) return f.Values[Key] ?? Fallback; } }
    }

    /// <summary>The player changed a setting of this mod on the menu page; the text is its key. Read it again: every
    /// call that asks for it gives the new value.</summary>
    public static event Action<string> Changed { add => _changed.Add(value, Assembly.GetCallingAssembly()); remove => _changed.Remove(value); }
    static readonly Hook<Action<string>> _changed = new("Settings.Changed");

    /// <summary>Every setting with a label that a mod's code asked for since the game started, mod by mod.</summary>
    internal static IReadOnlyList<Item> Asked() { File[] all; lock (Files) all = Files.Values.ToArray(); return all.SelectMany(f => { lock (f) return f.Items.Where(i => !string.IsNullOrEmpty(i.Label)).ToArray(); }).ToArray(); }

    /// <summary>The player chose this on the menu page.</summary>
    internal static void Choose(Item item, JsonNode value)
    {
        var f = Load(item.Owner);
        lock (f) { if (f.Values[item.Key]?.ToJsonString() == value?.ToJsonString()) return; f.Values[item.Key] = value == null ? null : JsonNode.Parse(value.ToJsonString()); Touch(f); }
        _changed.Fire(item.Owner, h => h(item.Key));
    }

    static Item Note(File f, string key, string label, Type type, object fallback)
    {
        var i = f.Items.Find(x => x.Key == key); if (i == null) f.Items.Add(i = new Item { Owner = f.Owner, Key = key });
        i.Type = type; i.Fallback = JsonSerializer.SerializeToNode(fallback); if (!string.IsNullOrEmpty(label)) i.Label = label; return i;
    }

    static readonly Dictionary<Owner, File> Files = new();
    static readonly JsonSerializerOptions Pretty = new() { WriteIndented = true };

    /// <summary>How long after the last change the file is written (changes close together are written once).</summary>
    internal static int WriteDelayMs = 1000;

    /// <summary>A yes/no setting.</summary>
    public static bool Bool(string key, bool fallback, string label = null) => Read(Assembly.GetCallingAssembly(), key, fallback, label);

    /// <summary>A whole-number setting.</summary>
    public static int Int(string key, int fallback, string label = null) => Read(Assembly.GetCallingAssembly(), key, fallback, label);

    /// <summary>A whole-number setting between two others; what is outside counts as the nearest of them.</summary>
    public static int Int(string key, int fallback, int least, int most, string label = null, int step = 1)
    {
        var caller = Assembly.GetCallingAssembly(); if (least >= most) throw new ArgumentException("the most has to be more than the least", nameof(most));
        int v = Read(caller, key, fallback, label); Between(caller, key, least, most, Math.Max(1, step)); return Math.Clamp(v, least, most);
    }

    /// <summary>A number setting between two others; what is outside counts as the nearest of them.</summary>
    public static double Number(string key, double fallback, double least, double most, string label = null, double step = 0)
    {
        var caller = Assembly.GetCallingAssembly(); if (!(least < most)) throw new ArgumentException("the most has to be more than the least", nameof(most));
        double v = Read(caller, key, fallback, label); Between(caller, key, least, most, step > 0 ? step : (most - least) / 20); return Math.Clamp(v, least, most);
    }
    static void Between(Assembly caller, string key, double least, double most, double step) { var f = Load(Who(caller)); lock (f) { var i = f.Items.Find(x => x.Key == key); (i.Least, i.Most, i.Step) = (least, most, step); } }

    /// <summary>A number setting.</summary>
    public static double Number(string key, double fallback, string label = null) => Read(Assembly.GetCallingAssembly(), key, fallback, label);

    /// <summary>A text setting.</summary>
    public static string Text(string key, string fallback, string label = null) => Read(Assembly.GetCallingAssembly(), key, fallback, label);

    /// <summary>One of a few words: the player writes one of <paramref name="options"/> (in any case), and gets it as
    /// written in the options. The settings file lists them.</summary>
    /// <param name="fallback">The default: one of the options.</param>
    public static string Choice(string key, string fallback, string[] options, string label = null)
    {
        var caller = Assembly.GetCallingAssembly();
        if (options == null || options.Length == 0) throw new ArgumentException("a choice needs options", nameof(options));
        if (!options.Contains(fallback)) throw new ArgumentException($"the default \"{fallback}\" is not one of the options ({string.Join(", ", options)})", nameof(fallback));
        return ReadChoice(caller, key, fallback, options, label);
    }

    /// <summary>One of an enum's values, by name: <c>Settings.Choice("mode", Mode.Muted, "...")</c>. The settings file
    /// lists the names.</summary>
    public static T Choice<T>(string key, T fallback, string label = null) where T : struct, Enum
    {
        var caller = Assembly.GetCallingAssembly();
        var picked = ReadChoice(caller, key, fallback.ToString(), Enum.GetNames(typeof(T)), label);
        return Enum.TryParse<T>(picked, out var v) ? v : fallback;
    }

    /// <summary>A key of the keyboard, by its Input System name (<c>"F8"</c>, <c>"LeftCtrl"</c>, <c>"Space"</c>; see
    /// <see cref="Keys"/>). A name the keyboard doesn't have falls back to the default.</summary>
    public static string Key(string key, string fallback, string label = null)
    {
        var caller = Assembly.GetCallingAssembly();
        var owner = Who(caller);
        var f = Load(owner);
        lock (f) { if (SetIfChanged(f.Options, key, "a key: LeftCtrl, F1, Space, Digit1, Escape, ... (Unity's Input System names)")) Touch(f); }
        var value = Read(caller, key, fallback, label); lock (f) f.Items.Find(x => x.Key == key).IsKey = true;
        if (Keys.Input == null || Keys.Exists(value)) return value;
        owner.Log.Warn($"Setting \"{key}\": there is no key \"{value}\"; using {fallback}.");
        return fallback;
    }

    /// <summary>Changes a setting. The file is written a moment after the last change (and when the game closes), so
    /// a counter may change every frame.</summary>
    public static void Set<T>(string key, T value)
    {
        if (string.IsNullOrEmpty(key)) throw new ArgumentException("a setting needs a key", nameof(key));
        var f = Load(Who(Assembly.GetCallingAssembly()));
        lock (f) { f.Values[key] = JsonSerializer.SerializeToNode(value); Touch(f); }
    }

    static string ReadChoice(Assembly caller, string key, string fallback, string[] options, string label)
    {
        var owner = Who(caller);
        var f = Load(owner);
        lock (f)
        {
            var list = new JsonArray(options.Select(o => (JsonNode)JsonValue.Create(o)).ToArray());
            if (f.Options[key]?.ToJsonString() != list.ToJsonString()) { f.Options[key] = list; Touch(f); }
        }
        var text = Read(caller, key, fallback, label); lock (f) f.Items.Find(x => x.Key == key).Options = options.ToArray();
        var match = options.FirstOrDefault(o => string.Equals(o, text?.Trim(), StringComparison.OrdinalIgnoreCase));
        if (match != null) return match;
        owner.Log.Warn($"Setting \"{key}\" is \"{text}\", which isn't one of {string.Join(", ", options)}; using {fallback}.");
        return fallback;
    }

    static T Read<T>(Assembly caller, string key, T fallback, string label)
    {
        if (string.IsNullOrEmpty(key)) throw new ArgumentException("a setting needs a key", nameof(key));
        var owner = Who(caller);
        var f = Load(owner);
        lock (f)
        {
            Note(f, key, label, typeof(T), fallback); bool changed = !string.IsNullOrEmpty(label) && SetIfChanged(f.Labels, key, label);
            T value = fallback;
            if (f.Values.TryGetPropertyValue(key, out var node) && node != null)
            {
                try { value = node.Deserialize<T>(); }
                catch (Exception e) when (e is JsonException or InvalidOperationException or FormatException)
                {
                    owner.Log.Warn($"Setting \"{key}\" in {f.Path} is not a {typeof(T).Name}; using {fallback}.");
                }
            }
            else { f.Values[key] = JsonSerializer.SerializeToNode(fallback); changed = true; }
            if (changed) Touch(f);
            return value;
        }
    }

    static bool SetIfChanged(JsonObject o, string key, string text)
    {
        if (o[key] is JsonValue v && v.TryGetValue<string>(out var had) && had == text) return false;
        o[key] = text;
        return true;
    }

    static Owner Who(Assembly caller) => KitCore.OwnerOf(caller) ?? throw new InvalidOperationException("Settings: only a story mod's code has settings.");

    static File Load(Owner owner)
    {
        lock (Files)
        {
            if (Files.TryGetValue(owner, out var f)) return f;
            f = new File { Path = KitCore.G.SettingsPath(owner), Owner = owner };
            try
            {
                if (System.IO.File.Exists(f.Path) && JsonNode.Parse(System.IO.File.ReadAllText(f.Path), documentOptions: new JsonDocumentOptions { CommentHandling = JsonCommentHandling.Skip, AllowTrailingCommas = true }) is JsonObject root)
                {
                    if (root["settings"] is JsonObject v) f.Values = Clone(v);
                    if (root["labels"] is JsonObject l) f.Labels = Clone(l);
                    if (root["options"] is JsonObject o) f.Options = Clone(o);
                }
            }
            catch (Exception e) { owner.Log.Warn($"{f.Path} can't be read ({e.Message}); the defaults are used and the file is written again."); }
            Files[owner] = f;
            return f;
        }
    }

    // .NET 6's JsonNode has no DeepClone, and a node can have one parent only.
    static JsonObject Clone(JsonObject o) => (JsonObject)JsonNode.Parse(o.ToJsonString());

    /// <summary>Marks the file to be written a moment after the last change (the caller holds the file's lock).</summary>
    static void Touch(File f)
    {
        f.Dirty = true;
        if (f.Timer == null) f.Timer = new Timer(_ => { lock (f) Write(f); }, null, WriteDelayMs, Timeout.Infinite);
        else f.Timer.Change(WriteDelayMs, Timeout.Infinite);
    }

    /// <summary>Writes every file with changes now: after the mods' Start, and when the game closes.</summary>
    internal static void FlushAll()
    {
        File[] all;
        lock (Files) all = Files.Values.ToArray();
        foreach (var f in all) lock (f) Write(f);
    }

    static void Write(File f)
    {
        if (!f.Dirty) return;
        f.Dirty = false;
        var root = new JsonObject
        {
            ["about"] = "Settings of a story mod. Change them on the page Mod Options of the game's menu, or here under \"settings\" while the game is closed; \"labels\" says what each is, \"options\" what a choice or a key may be.",
            ["settings"] = Clone(f.Values),
            ["labels"] = Clone(f.Labels),
        };
        if (f.Options.Count > 0) root["options"] = Clone(f.Options);
        try
        {
            Directory.CreateDirectory(System.IO.Path.GetDirectoryName(f.Path));
            var tmp = f.Path + ".tmp";
            System.IO.File.WriteAllText(tmp, root.ToJsonString(Pretty));
            System.IO.File.Move(tmp, f.Path, true);
        }
        catch (Exception e) { KitCore.RuntimeError?.Invoke($"Settings: cannot write {f.Path}: {e.Message}"); }
    }
}
