// Colour-blind palettes for the game's good / middling / bad colours: situation severity in the Overview panel, the
// top bar's coloured stats (text levels like Unstable / Stable / Growing, and amounts like the budget), and the meter
// beside the portrait (The Neutral Lens).
using HarmonyLib;
using Il2Cpp;
using UnityEngine;

enum ColorLevel { Good, Neutral, Bad }

static class ColorblindColors
{
    internal static Color Get(ColorLevel level) => Unbound.Colorblind switch
    {
        ColorblindPalette.blueOrange => Pick(level, 0x1A85FF, 0xFFC20A, 0xE66100),  // blue, amber, deep orange
        ColorblindPalette.okabeIto   => Pick(level, 0x009E73, 0xF0E442, 0xD55E00),  // bluish green, yellow, vermilion
        ColorblindPalette.ibm        => Pick(level, 0x648FFF, 0xFFB000, 0xDC267F),  // blue, amber, magenta
        ColorblindPalette.tritanopia => Pick(level, 0x009E73, 0x999999, 0xD55E00),  // bluish green, grey, vermilion
        ColorblindPalette.graves     => Pick(level, 0x93D089, 0xEDEA8E, 0xE38DBF),  // light green, light yellow, light pink
        _ => Color.white,
    };

    static Color Pick(ColorLevel level, int good, int neutral, int bad) => Hex(level == ColorLevel.Good ? good : level == ColorLevel.Neutral ? neutral : bad);
    static Color Hex(int rgb) => new(((rgb >> 16) & 0xFF) / 255f, ((rgb >> 8) & 0xFF) / 255f, (rgb & 0xFF) / 255f);
}

// The Overview panel: a situation's severity (Low / Medium / High).
[HarmonyPatch(typeof(TemplateOverviewEntry), nameof(TemplateOverviewEntry.Setup), new[] { typeof(SituationData), typeof(Color) })]
static class ColorblindSituationPatch
{
    static void Prefix(SituationData situationData, ref Color textColor)
    {
        try
        {
            textColor = ColorblindColors.Get(situationData.SituationSeverity switch
            {
                SituationData.SituationSeverityType.Low => ColorLevel.Good,
                SituationData.SituationSeverityType.Medium => ColorLevel.Neutral,
                _ => ColorLevel.Bad,
            });
        }
        catch (Exception e) { Unbound.Fail("Colour-blind palette (situations)", e); }
    }
}

// A top-bar level shown as a word. Both Setup overloads are inlined into their callers in the game, so patching them
// does nothing; every path still calls SetLocalizableTexts, which applies the colour.
[HarmonyPatch(typeof(TemplateHUDTextStat), nameof(TemplateHUDTextStat.SetLocalizableTexts))]
static class ColorblindHUDTextStatPatch
{
    static void Postfix(TemplateHUDTextStat __instance)
    {
        try
        {
            var text = __instance.statValueText;
            if (text == null) return;
            var current = text.color;
            if (current == __instance.red) text.color = ColorblindColors.Get(ColorLevel.Bad);
            else if (current == __instance.yellow) text.color = ColorblindColors.Get(ColorLevel.Neutral);
            else if (current == __instance.green) text.color = ColorblindColors.Get(ColorLevel.Good);
            // black stays black
        }
        catch (Exception e) { Unbound.Fail("Colour-blind palette (top bar levels)", e); }
    }
}

// A top-bar amount: positive, zero or negative.
[HarmonyPatch(typeof(TemplateHUDStat), nameof(TemplateHUDStat.Setup), new[] { typeof(HUDStatData) })]
[HarmonyPatch(typeof(TemplateHUDStat), nameof(TemplateHUDStat.Setup), new Type[0])]
static class ColorblindHUDStatPatch
{
    static void Postfix(TemplateHUDStat __instance)
    {
        try
        {
            var statText = __instance.statText;
            if (statText == null) return;
            // Only the stats the game colours with <color=#...> tags (the budget); the others (personal wealth) are left
            // alone.
            string text = statText.text;
            if (text == null || !text.Contains("<color", StringComparison.OrdinalIgnoreCase)) return;
            int value = __instance.GetCurrentValue();
            var color = ColorblindColors.Get(value > 0 ? ColorLevel.Good : value < 0 ? ColorLevel.Bad : ColorLevel.Neutral);
            statText.text = $"<color=#{ColorUtility.ToHtmlStringRGB(color)}>{StripColorTags(text)}</color>";
        }
        catch (Exception e) { Unbound.Fail("Colour-blind palette (top bar amounts)", e); }
    }

    static string StripColorTags(string text)
    {
        int start;
        while ((start = text.IndexOf("<color", StringComparison.OrdinalIgnoreCase)) >= 0)
        {
            int end = text.IndexOf('>', start);
            if (end < 0) break;
            text = text.Remove(start, end - start + 1);
        }
        return text.Replace("</color>", "", StringComparison.OrdinalIgnoreCase);
    }
}

// The meter beside the portrait. Setup(HUDPortraitStatData) is inlined, but every path still calls the parameterless
// Setup, which picks the fill colour from these three fields: they are set before it runs.
[HarmonyPatch(typeof(TemplateHUDPortraitStat), nameof(TemplateHUDPortraitStat.Setup), new Type[0])]
static class ColorblindHUDPortraitStatPatch
{
    static void Prefix(TemplateHUDPortraitStat __instance)
    {
        try
        {
            __instance.positiveColor = ColorblindColors.Get(ColorLevel.Good);
            __instance.zeroColor = ColorblindColors.Get(ColorLevel.Neutral);
            __instance.negativeColor = ColorblindColors.Get(ColorLevel.Bad);
        }
        catch (Exception e) { Unbound.Fail("Colour-blind palette (portrait meter)", e); }
    }
}
