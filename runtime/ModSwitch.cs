using System.Reflection;
using Il2Cpp;
using Il2CppInterop.Runtime;
using Il2CppInterop.Runtime.Injection;
using UnityEngine;

namespace ModKit.Runtime;

/// <summary>
/// Mods switched on and off without starting the game again: the switches of the main menu's Mods page (ModOptions). A
/// choice is kept at once (<see cref="ModChoices"/>) and counts when the player leaves the page (<see cref="Apply"/>):
/// <list type="bullet">
/// <item>Code (a story mod's C#, a MelonLoader mod, a BepInEx plugin) stops where it is, its Harmony patches taken off,
/// and goes on when it is switched on again. One that was off since the game started is loaded and started then.</item>
/// <item>Data: the game reads its database again from its own files, as its "Load database" button does for the
/// developers, and the mods that are on are merged into it as at the start of the game. So nothing of a mod that is off
/// is left, and nothing has to be undone.</item>
/// <item>The main menu's scene is loaded again, so what is on screen is as the mods that are on have it.</item>
/// </list>
/// Only in the main menu: a story being played keeps the mods it was loaded with.
/// </summary>
static class ModSwitch
{
    internal sealed class Item
    {
        public string Key, Name, Version;
        /// <summary>On as the mod comes (mod.json's "enabled").</summary>
        public bool ByItself = true;
        /// <summary>What the player wants, and what the game is running.</summary>
        public bool On, Now;
        public StoryMod Story;
        public ForeignFile File;
        public bool HasData => Story != null ? Story.HasData || Now != On && On && CodeMods.NeedsSlot(Story) : ForeignMods.HasData(File);
    }

    static readonly List<Item> Items = new();
    static ModChoices _choices;

    /// <summary>Every mod the player can switch, story mods first, by name.</summary>
    internal static IReadOnlyList<Item> All => Items;
    internal static bool Changed => Items.Any(i => i.On != i.Now);
    internal static int OffCount => Items.Count(i => !i.Now);
    /// <summary>The story mods that are on, for a merge.</summary>
    internal static List<StoryMod> StoriesOn => Items.Where(i => i.Story != null && i.Now).Select(i => i.Story).ToList();
    /// <summary>A mod that is off, by its id: its problems aren't the player's.</summary>
    internal static bool IsOff(string id) => Items.Any(i => !i.Now && i.Story != null && string.Equals(i.Key, id, StringComparison.OrdinalIgnoreCase));

    /// <summary>From Plugin.Initialize: the story mods found, on or off as the player left them. Returns the ones that are on.</summary>
    internal static List<StoryMod> Stories(List<StoryMod> found)
    {
        _choices = ModChoices.Load(Plugin.ModsDir);
        foreach (var m in found)
        {
            bool on = _choices.On(m.Id, m.Enabled);
            Items.Add(new Item { Key = m.Id, Name = m.Name ?? m.Id, Version = m.Version, ByItself = m.Enabled, On = on, Now = on, Story = m });
        }
        return StoriesOn;
    }

    /// <summary>From Plugin.Initialize, once the other loaders' mods are found (and before they start).</summary>
    internal static void Others()
    {
        foreach (var f in ForeignMods.All)
        {
            bool on = IsOn(f);
            Items.Add(new Item { Key = KeyOf(f), Name = f.Name, Version = f.Version?.ToString(3), On = on, Now = on, File = f });
        }
        var off = Items.Where(i => !i.On).Select(i => i.Name).ToList();
        if (off.Count > 0) Plugin.Log.Msg($"Switched off (the main menu's Mods page): {string.Join(", ", off)}.");
    }

    static string KeyOf(ForeignFile f) => "dll:" + f.Name;
    internal static bool IsOn(ForeignFile f) => (_choices ??= ModChoices.Load(Plugin.ModsDir)).On(KeyOf(f));

    /// <summary>The name the mod gives itself, once it has been loaded; its file's name before.</summary>
    internal static (string name, string version) Shown(Item i) =>
        i.File != null && ForeignMods.ModuleOf(i.File) is { Name: { } n } m ? (n, m.Version) : (i.Name, i.Version);

    /// <summary>The player moved a switch: kept for the next start of the game too.</summary>
    internal static void Choose(Item i, bool on)
    {
        if (i.On == on) return;
        i.On = on;
        var why = _choices.Choose(i.Key, on, i.ByItself);
        if (why != null) Plugin.Log.Warning($"Mods: {i.Name} {(on ? "on" : "off")} counts only until the game closes: {why}.");
    }

    /// <summary>The player leaves the page: what changed takes effect. False when nothing did.</summary>
    internal static bool Apply()
    {
        var changed = Items.Where(i => i.On != i.Now).ToList();
        if (changed.Count == 0) return false;
        var game = GameManager.Instance;
        if (game == null || !game.IsInMainMenu()) { Plugin.Log.Warning("Mods: they can be switched only in the main menu."); return false; }
        bool data = changed.Any(i => i.HasData);
        Plugin.Log.Msg($"Mods: {string.Join(", ", changed.Select(i => $"{Shown(i).name} {(i.On ? "on" : "off")}"))}; {(data ? "the game's database is read again" : "no data changes")}.");
        foreach (var i in changed)
        {
            i.Now = i.On;
            try
            {
                if (i.Story != null) { if (i.On) CodeMods.SwitchOn(i.Story); else CodeMods.SwitchOff(i.Story); }
                else if (i.On) ForeignMods.SwitchOn(i.File); else ForeignMods.SwitchOff(i.File);
            }
            catch (Exception e) { Plugin.Log.Error($"Mods: switching {i.Name} {(i.On ? "on" : "off")}: {e}"); }
        }
        Plugin.PatchCodeHooks();
        Clock = System.Diagnostics.Stopwatch.StartNew();
        if (data)
        {
            // From here until the merge the game shows its own texts and pictures: what the scene asks for while it loads
            // must not come from a mod that is going.
            Plugin.Mods = StoriesOn;
            Kit.Clear();
            Localisation.Clear();
            LocalisationHooks.Forget();
            TextVersions.Forget();
            // As the game's own VeinsDatabaseManager.TryUseOverrideDirectory: without a finished load it loads again with the scene.
            VeinsDatabaseManager._LoadTask_k__BackingField = null;
        }
        else Plugin.Mods = StoriesOn;
        KeepSurfaces();
        // As the game does when a story goes back to the menu: without its opening screens (12 seconds of them).
        if (PersistenceManager.Instance is { } keeper) keeper.skipSplashScreen = true;
        game.ReloadCurrentScene();
        return true;
    }

    static readonly List<VeinsTextures.Load> Kept = new();

    /// <summary>The map behind the menu fetches its pictures as it wakes up, waiting for each. Loading the menu's scene from
    /// the menu, those are the pictures the old scene is just letting go of: Unity would wait for their files to be unloaded,
    /// the unloading for the scene, and the game would hang on "Loading...". So the old scene's stay until the new one is
    /// there (<see cref="Done"/>); the new one gets the same ones, and nothing is read twice.</summary>
    static void KeepSurfaces()
    {
        foreach (var on in UnityEngine.Object.FindObjectsOfType<VeinsTextures>(true))
        {
            if (on.ownLoad is not { } load) continue;
            Kept.Add(load);
            on.ownLoad = null;
        }
    }

    /// <summary>The menu is back.</summary>
    internal static void Done()
    {
        if (Clock == null) return;
        foreach (var load in Kept) try { load.Release(); } catch (Exception e) { Plugin.Log.Warning("Mods: the old menu's pictures: " + e.Message); }
        Kept.Clear();
        Plugin.Log.Msg($"Mods: the change took {Clock.Elapsed.TotalSeconds:0.0} s.");
        Clock = null;
    }

    /// <summary>Since the last <see cref="Apply"/>, until the menu is back (for the log).</summary>
    internal static System.Diagnostics.Stopwatch Clock;
}

/// <summary>The Unity components of a mod's own classes, wherever they are: disabled while the mod is off.</summary>
static class ModComponents
{
    static readonly Dictionary<Assembly, List<Behaviour>> Stopped = new();

    internal static int Stop(Assembly a)
    {
        var list = new List<Behaviour>();
        foreach (var t in StoryKit.Foreign.ForeignHost.LoadableTypes(a))
        {
            try
            {
                if (t.IsAbstract || t.ContainsGenericParameters || !typeof(MonoBehaviour).IsAssignableFrom(t) || !ClassInjector.IsTypeRegisteredInIl2Cpp(t)) continue;
                foreach (var o in Resources.FindObjectsOfTypeAll(Il2CppType.From(t)))
                    if (o?.TryCast<Behaviour>() is { } b && b != null && b.enabled) { b.enabled = false; list.Add(b); }
            }
            catch (Exception e) { Plugin.Log.Warning($"Mods: the components {t.FullName} couldn't be stopped: {e.Message}"); }
        }
        if (list.Count > 0) Stopped[a] = list;
        return list.Count;
    }

    internal static void Go(Assembly a)
    {
        if (!Stopped.Remove(a, out var list)) return;
        foreach (var b in list) try { if (b != null) b.enabled = true; } catch { }
    }
}
