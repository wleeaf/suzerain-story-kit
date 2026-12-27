using Il2Cpp;
using UnityEngine;

namespace ModKit.Runtime;

/// <summary>
/// Mod pictures on the game's 3D surfaces. The big pictures of its maps (T_Map_Sordland_01 and the like) don't go through
/// the asset loader (<see cref="AssetHook"/>): the map's objects list them (VeinsTextures), a Load fetches them all and
/// each object puts its own on its materials. A picture a mod replaces (images/game/, or lang/&lt;Language&gt;/ for a kit
/// language) takes the game's place in that list. They are big, so they go when the game lets its own go.
/// </summary>
static class SurfaceImages
{
    static readonly Dictionary<IntPtr, List<Texture2D>> _of = new();
    static IntPtr _load;
    static bool _installed;

    /// <summary>After each merge; the hooks go in once, and only when a mod replaces game pictures.</summary>
    public static void Install()
    {
        if (!Kit.AnyGameImages) return;
        if (!_installed) { _installed = true; Plugin.PatchSurfaces(); }
        Dress();
    }

    static void Swap(VeinsTextures on, Il2CppSystem.Collections.Generic.Dictionary<string, Texture2D> textures)
    {
        var slots = on.slots;
        if (slots == null || textures == null) return;
        for (int i = 0; i < slots.Count; i++)
        {
            var name = slots[i]?.key;
            if (string.IsNullOrEmpty(name) || !textures.TryGetValue(name, out var game)) continue;
            var tex = InPlaceOf(name, game, _load);
            if (tex != null) textures[name] = tex;
        }
    }

    /// <summary>The map behind the main menu is there before the mods are read: what is on the surfaces by then is
    /// changed on their materials.</summary>
    static void Dress()
    {
        var made = new Dictionary<string, Texture2D>(StringComparer.Ordinal);
        foreach (var on in UnityEngine.Object.FindObjectsOfType<VeinsTextures>(true))
        {
            var slots = on.slots; var renderer = on.GetComponent<Renderer>();
            if (slots == null || renderer == null) continue;
            var materials = renderer.sharedMaterials;
            for (int i = 0; i < slots.Count; i++)
            {
                var slot = slots[i];
                if (slot == null || string.IsNullOrEmpty(slot.key) || slot.materialIndex < 0 || slot.materialIndex >= materials.Length) continue;
                var m = materials[slot.materialIndex];
                var game = m == null ? null : m.GetTexture(slot.property)?.TryCast<Texture2D>();
                if (game == null) continue;   // not fetched yet: the hook gets it
                if (!made.TryGetValue(slot.key, out var tex)) made[slot.key] = tex = InPlaceOf(slot.key, game, IntPtr.Zero);
                if (tex != null) m.SetTexture(slot.property, tex);
            }
        }
    }

    /// <summary>The mods' picture for the game's of that name, set up like it, or null: none, or already there.</summary>
    static Texture2D InPlaceOf(string name, Texture2D game, IntPtr load)
    {
        var key = Kit.ReplacementOf(ImageKit.GameNameOf(name));
        if (key == null || game == null || game.name == key) return null;
        var sw = System.Diagnostics.Stopwatch.StartNew();
        var tex = Make(Kit.Images[key]);
        if (tex == null) { Plugin.Log.Warning($"Images: {key} could not be read as a picture; the game's stays."); return null; }
        tex.name = key;
        tex.wrapMode = game.wrapMode; tex.filterMode = game.filterMode; tex.anisoLevel = game.anisoLevel;
        tex.hideFlags = HideFlags.DontUnloadUnusedAsset;
        if (!_of.TryGetValue(load, out var mine)) _of[load] = mine = new();
        mine.Add(tex);
        Plugin.Log.Msg($"Images: {key} on the game's {game.name} ({tex.width}x{tex.height}) in {sw.ElapsedMilliseconds} ms.");
        return tex;
    }

    /// <summary>The pictures <see cref="Dress"/> made go once nothing shows them: looked at when the next map is fetched.</summary>
    static void LetGo()
    {
        if (!_of.TryGetValue(IntPtr.Zero, out var mine)) return;
        var used = new HashSet<IntPtr>();
        foreach (var on in UnityEngine.Object.FindObjectsOfType<VeinsTextures>(true))
        {
            var slots = on.slots; var renderer = on.GetComponent<Renderer>();
            if (slots == null || renderer == null) continue;
            var materials = renderer.sharedMaterials;
            for (int i = 0; i < slots.Count; i++)
                if (slots[i] is { } slot && slot.materialIndex >= 0 && slot.materialIndex < materials.Length && materials[slot.materialIndex] is { } m && m != null && m.GetTexture(slot.property) is { } t && t != null) used.Add(t.Pointer);
        }
        if (mine.Any(t => t != null && used.Contains(t.Pointer))) return;
        foreach (var t in mine) if (t != null) UnityEngine.Object.Destroy(t);
        _of.Remove(IntPtr.Zero);
    }

    static Texture2D Make(string file)
    {
        if (Dds.Is(file)) return ImageBridge.DdsTexture(file);
        var tex = new Texture2D(2, 2, TextureFormat.RGBA32, false);
        if (!ImageConversion.LoadImage(tex, new Il2CppInterop.Runtime.InteropTypes.Arrays.Il2CppStructArray<byte>(File.ReadAllBytes(file)))) return null;
        if (tex.width % 4 == 0 && tex.height % 4 == 0) tex.Compress(true);   // a quarter of the memory or less
        tex.Apply(false, true);
        return tex;
    }

    [HarmonyLib.HarmonyPatch(typeof(VeinsTextures.Load), nameof(VeinsTextures.Load.Run))]
    internal static class OnRun
    {
        static void Prefix(VeinsTextures.Load __instance)
        {
            _load = __instance.Pointer;
            try { LetGo(); } catch (Exception e) { Plugin.Log.Warning("Images: " + e.Message); }
        }
    }

    [HarmonyLib.HarmonyPatch(typeof(VeinsTextures), nameof(VeinsTextures.Apply))]
    internal static class OnApply
    {
        static void Prefix(VeinsTextures __instance, Il2CppSystem.Collections.Generic.Dictionary<string, Texture2D> textures)
        {
            try { Swap(__instance, textures); } catch (Exception e) { Plugin.Log.Error("Images: a picture on a 3D surface: " + e); }
        }
    }

    [HarmonyLib.HarmonyPatch(typeof(VeinsTextures.Load), nameof(VeinsTextures.Load.Release))]
    internal static class OnRelease
    {
        static void Postfix(VeinsTextures.Load __instance)
        {
            if (!_of.Remove(__instance.Pointer, out var mine)) return;
            foreach (var t in mine) if (t != null) UnityEngine.Object.Destroy(t);
        }
    }
}
