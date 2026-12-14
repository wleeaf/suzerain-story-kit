using Il2Cpp;
using UnityEngine;

namespace ModKit.Runtime;

/// <summary>The game reads a story's credits CSV (a text asset) when the roll is shown; the mods' rows go into a copy.</summary>
[HarmonyLib.HarmonyPatch(typeof(CreditsPanel), nameof(CreditsPanel.GetCreditsCSV))]
static class CreditsOnRoll
{
    static readonly Dictionary<string, TextAsset> Made = new(StringComparer.Ordinal);

    static void Postfix(string storyPackName, ref TextAsset __result)
    {
        if (Kit.Credits.Count == 0 || __result == null) return;
        try
        {
            if (Made.TryGetValue(storyPackName ?? "", out var have) && have != null) { __result = have; return; }
            var text = CreditsKit.Compose(__result.text, storyPackName, Kit.Credits.Values);
            if (text == null) return;
            var copy = new TextAsset(text) { name = __result.name };
            UnityEngine.Object.DontDestroyOnLoad(copy);
            Made[storyPackName ?? ""] = copy;
            __result = copy;
            Plugin.Log.Msg($"Credits: {Kit.Credits.Values.Where(c => c.Pack == storyPackName).Sum(c => c.Rows.Count)} line(s) of the mods in the {storyPackName} roll.");
        }
        catch (Exception e) { Plugin.Log.Warning("Credits: " + e.Message); }
    }
}
