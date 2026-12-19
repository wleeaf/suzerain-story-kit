using System;
using System.Collections.Generic;
using System.IO;
using System.Reflection;
using System.Text.Json;
using System.Text.Json.Nodes;

namespace StoryKit;

/// <summary>
/// A mod's settings: choices the player makes once (not per game). Ask for one with its default and a label; the
/// player can change it in <c>StoryMods/.settings/&lt;mod&gt;.json</c>, where every setting a mod asked for is
/// written with its label, and a mod update never overwrites it.
/// <code>
/// bool loud = Settings.Bool("announce", true, "Announce the loan in the news");
/// int rate = Settings.Int("rate", 5, "Interest per turn (percent)");
/// </code>
/// </summary>
public static class Settings
{
    sealed class File
    {
        public string Path;
        public JsonObject Values = new();
        public JsonObject Labels = new();
    }

    static readonly Dictionary<Owner, File> Files = new();
    static readonly JsonSerializerOptions Pretty = new() { WriteIndented = true };

    /// <summary>A yes/no setting.</summary>
    public static bool Bool(string key, bool fallback, string label = null) => Read(Assembly.GetCallingAssembly(), key, fallback, label);

    /// <summary>A whole-number setting.</summary>
    public static int Int(string key, int fallback, string label = null) => Read(Assembly.GetCallingAssembly(), key, fallback, label);

    /// <summary>A number setting.</summary>
    public static double Number(string key, double fallback, string label = null) => Read(Assembly.GetCallingAssembly(), key, fallback, label);

    /// <summary>A text setting (a key name, a word).</summary>
    public static string Text(string key, string fallback, string label = null) => Read(Assembly.GetCallingAssembly(), key, fallback, label);

    /// <summary>Changes a setting and writes the file.</summary>
    public static void Set<T>(string key, T value)
    {
        var f = Load(Who(Assembly.GetCallingAssembly()));
        lock (f) { f.Values[key] = JsonSerializer.SerializeToNode(value); Write(f); }
    }

    static T Read<T>(Assembly caller, string key, T fallback, string label)
    {
        if (string.IsNullOrEmpty(key)) throw new ArgumentException("a setting needs a key", nameof(key));
        var f = Load(Who(caller));
        lock (f)
        {
            bool changed = false;
            if (!string.IsNullOrEmpty(label) && (string)f.Labels[key] != label) { f.Labels[key] = label; changed = true; }
            T value = fallback;
            if (f.Values.TryGetPropertyValue(key, out var node) && node != null)
            {
                try { value = node.Deserialize<T>(); }
                catch (Exception e) when (e is JsonException or InvalidOperationException or FormatException)
                {
                    Who(caller).Log.Warn($"Setting \"{key}\" in {f.Path} is not a {typeof(T).Name}; using {fallback}.");
                }
            }
            else { f.Values[key] = JsonSerializer.SerializeToNode(fallback); changed = true; }
            if (changed) Write(f);
            return value;
        }
    }

    static Owner Who(Assembly caller) => KitCore.OwnerOf(caller) ?? throw new InvalidOperationException("Settings: only a story mod's code has settings.");

    static File Load(Owner owner)
    {
        lock (Files)
        {
            if (Files.TryGetValue(owner, out var f)) return f;
            f = new File { Path = KitCore.G.SettingsPath(owner) };
            try
            {
                if (System.IO.File.Exists(f.Path) && JsonNode.Parse(System.IO.File.ReadAllText(f.Path), documentOptions: new JsonDocumentOptions { CommentHandling = JsonCommentHandling.Skip, AllowTrailingCommas = true }) is JsonObject root)
                {
                    if (root["settings"] is JsonObject v) f.Values = Clone(v);
                    if (root["labels"] is JsonObject l) f.Labels = Clone(l);
                }
            }
            catch (Exception e) { owner.Log.Warn($"{f.Path} can't be read ({e.Message}); the defaults are used and the file is written again."); }
            Files[owner] = f;
            return f;
        }
    }

    // .NET 6's JsonNode has no DeepClone, and a node can have one parent only.
    static JsonObject Clone(JsonObject o) => (JsonObject)JsonNode.Parse(o.ToJsonString());

    static void Write(File f)
    {
        var root = new JsonObject
        {
            ["about"] = "Settings of a story mod. Change a value under \"settings\" and start the game again; \"labels\" says what each is.",
            ["settings"] = Clone(f.Values),
            ["labels"] = Clone(f.Labels),
        };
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
