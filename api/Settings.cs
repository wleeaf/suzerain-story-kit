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
/// A mod's settings: choices the player makes once (not per game). Ask for one with its default and a label; the
/// player can change it in <c>StoryMods/.settings/&lt;mod&gt;.json</c>, where every setting a mod asked for is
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
        public bool Dirty;
        public Timer Timer;
    }

    static readonly Dictionary<Owner, File> Files = new();
    static readonly JsonSerializerOptions Pretty = new() { WriteIndented = true };

    /// <summary>How long after the last change the file is written (changes close together are written once).</summary>
    internal static int WriteDelayMs = 1000;

    /// <summary>A yes/no setting.</summary>
    public static bool Bool(string key, bool fallback, string label = null) => Read(Assembly.GetCallingAssembly(), key, fallback, label);

    /// <summary>A whole-number setting.</summary>
    public static int Int(string key, int fallback, string label = null) => Read(Assembly.GetCallingAssembly(), key, fallback, label);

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
        lock (f) { if (SetIfChanged(f.Options, key, "a key: LeftCtrl, F1, Space, Digit1, Escape, ... (Unity's Input System names)")) Changed(f); }
        var value = Read(caller, key, fallback, label);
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
        lock (f) { f.Values[key] = JsonSerializer.SerializeToNode(value); Changed(f); }
    }

    static string ReadChoice(Assembly caller, string key, string fallback, string[] options, string label)
    {
        var owner = Who(caller);
        var f = Load(owner);
        lock (f)
        {
            var list = new JsonArray(options.Select(o => (JsonNode)JsonValue.Create(o)).ToArray());
            if (f.Options[key]?.ToJsonString() != list.ToJsonString()) { f.Options[key] = list; Changed(f); }
        }
        var text = Read(caller, key, fallback, label);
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
            bool changed = !string.IsNullOrEmpty(label) && SetIfChanged(f.Labels, key, label);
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
            if (changed) Changed(f);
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
    static void Changed(File f)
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
            ["about"] = "Settings of a story mod. Change a value under \"settings\" and start the game again; \"labels\" says what each is, \"options\" what a choice or a key may be.",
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
