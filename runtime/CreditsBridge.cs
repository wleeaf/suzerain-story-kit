using Il2Cpp;
using UnityEngine;

namespace ModKit.Runtime;

/// <summary>The story whose roll is about to be shown.</summary>
[HarmonyLib.HarmonyPatch(typeof(CreditsPanel), nameof(CreditsPanel.Show))]
static class CreditsOnShow
{
    internal static string Pack;
    static void Prefix(string storyPackName) => Pack = storyPackName;
}

/// <summary>The game reads a story's credits CSV (a text asset) when the roll is shown; the mods' rows go into a copy,
/// and a kit language's translations of its lines. Hooked where the CSV becomes the roll: GetCreditsCSV is compiled into
/// Show, so a hook there is never called.</summary>
[HarmonyLib.HarmonyPatch(typeof(CreditsPanel), nameof(CreditsPanel.CreateCreditsText))]
static class CreditsOnRoll
{
    static readonly Dictionary<string, TextAsset> Made = new(StringComparer.Ordinal);

    static void Prefix(ref TextAsset creditsCSV)
    {
        var storyPackName = CreditsOnShow.Pack;
        if ((Kit.Credits.Count == 0 && Localisation.InterfaceCount(Localisation.KitLanguage) == 0) || creditsCSV == null) return;
        try
        {
            if (Made.TryGetValue(storyPackName ?? "", out var have) && have != null) { creditsCSV = have; return; }
            var text = CreditsKit.Compose(creditsCSV.text, storyPackName, Kit.Credits.Values);
            int lang = Localisation.KitLanguage, rows = 0;
            if (Localisation.InterfaceCount(lang) > 0)
                text = CreditsKit.Translate(text ?? creditsCSV.text, (t, type) => { var r = CreditsKit.InLanguage(lang, t, type); if (r != t) rows++; return r; }) ?? text;
            if (text == null) return;
            var copy = new TextAsset(text) { name = creditsCSV.name };
            UnityEngine.Object.DontDestroyOnLoad(copy);
            Made[storyPackName ?? ""] = copy;
            creditsCSV = copy;
            if (rows > 0) Plugin.Log.Msg($"Credits: {rows} line(s) of the {storyPackName} roll in {Localisation.Name(lang)}.");
            if (Kit.Credits.Values.Any(c => c.Pack == storyPackName)) Plugin.Log.Msg($"Credits: {Kit.Credits.Values.Where(c => c.Pack == storyPackName).Sum(c => c.Rows.Count)} line(s) of the mods in the {storyPackName} roll.");
        }
        catch (Exception e) { Plugin.Log.Warning("Credits: " + e.Message); }
    }
}
