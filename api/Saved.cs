using System;
using System.Collections.Generic;
using System.Reflection;
using System.Text.Json;
using System.Text.Json.Nodes;

namespace StoryKit;

/// <summary>
/// A mod's own data, kept in the player's save: whatever the mod needs to remember in this game (a list, a class, a
/// number). Each mod has its own; it is written into the game's save with everything else, so it follows the save
/// (loading an older save gives the older data, a new game starts with none).
/// <code>
/// var debts = Saved.Get("debts", new List&lt;int&gt;());
/// debts.Add(50);
/// Saved.Set("debts", debts);      // stored at once; written to disk with the game's next save
/// </code>
/// Values go through System.Text.Json: numbers, texts, bools, lists, dictionaries and classes with public properties.
/// For one bool or number that rules in the editor should see too, declare a variable in the editor and use
/// <see cref="Vars"/> instead.
/// </summary>
public static class Saved
{
    static readonly JsonSerializerOptions Json = new() { IncludeFields = true, WriteIndented = false };
    static readonly Dictionary<Owner, (string text, JsonObject data)> Cache = new();

    /// <summary>A value the mod saved under <paramref name="key"/>, or <paramref name="fallback"/> when there is none
    /// in this game.</summary>
    public static T Get<T>(string key, T fallback = default)
    {
        var data = Data(Who(Assembly.GetCallingAssembly(), "Saved.Get"));
        if (!data.TryGetPropertyValue(key, out var node) || node == null) return fallback;
        try { return node.Deserialize<T>(Json); }
        catch (JsonException e) { throw new InvalidOperationException($"Saved.Get<{typeof(T).Name}>(\"{key}\"): the saved value doesn't fit a {typeof(T).Name}: {e.Message}"); }
    }

    /// <summary>Whether the mod saved something under <paramref name="key"/> in this game.</summary>
    public static bool Has(string key) => Data(Who(Assembly.GetCallingAssembly(), "Saved.Has")).ContainsKey(key);

    /// <summary>Keeps <paramref name="value"/> under <paramref name="key"/> in this game's save.</summary>
    public static void Set<T>(string key, T value)
    {
        var owner = Who(Assembly.GetCallingAssembly(), "Saved.Set");
        var data = Data(owner);
        data[key] = JsonSerializer.SerializeToNode(value, Json);
        Store(owner, data);
    }

    /// <summary>Forgets what the mod saved under <paramref name="key"/>.</summary>
    public static void Remove(string key)
    {
        var owner = Who(Assembly.GetCallingAssembly(), "Saved.Remove");
        var data = Data(owner);
        if (data.Remove(key)) Store(owner, data);
    }

    static Owner Who(Assembly caller, string what)
    {
        if (!(KitCore.Game?.InGame ?? false)) throw new InvalidOperationException($"{what}: there is no game running (saved data belongs to a game).");
        return KitCore.OwnerOf(caller) ?? throw new InvalidOperationException($"{what}: only a story mod's code has saved data.");
    }

    /// <summary>The mod's data, parsed once for as long as the game holds the same text: when another save is loaded (at
    /// whatever moment the game puts its variables in place), the old game's data is never read or written back.</summary>
    static JsonObject Data(Owner owner)
    {
        var text = KitCore.G.SaveSlot(owner) ?? "";
        lock (Cache)
        {
            if (Cache.TryGetValue(owner, out var c) && c.text == text) return c.data;
            JsonObject d;
            try { d = text.Length == 0 ? new JsonObject() : JsonNode.Parse(text) as JsonObject ?? new JsonObject(); }
            catch (JsonException e) { owner.Log.Warn($"The saved data in this game can't be read ({e.Message}); starting empty."); d = new JsonObject(); }
            Cache[owner] = (text, d);
            return d;
        }
    }

    static void Store(Owner owner, JsonObject data)
    {
        var text = data.ToJsonString(Json);
        KitCore.G.SetSaveSlot(owner, text);
        lock (Cache) Cache[owner] = (text, data);
    }

    /// <summary>The runtime: another game was started or loaded, so every mod's data is read again.</summary>
    internal static void Forget() { lock (Cache) Cache.Clear(); }
}
