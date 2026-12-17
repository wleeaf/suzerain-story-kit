using HarmonyLib;
using Il2Cpp;
using Il2CppTMPro;
using UnityEngine;

namespace ModKit.Runtime;

/// <summary>
/// The Prologue Choices panel (SkipProloguePanel, shown when a new game skips the prologue) has no title field: its
/// heading is a text of the panel's own, which the game fills from its translations, and the panel's record
/// (PagedDecisionPanelData, "Panel_&lt;story&gt;_PrologueSkip") is read only for its pages. A mod that rewrites that
/// record's Title (PanelTitles) gets it written into the heading here, whenever the panel is set up or shown and
/// whenever the game writes its translated text again (StaticUIText.SetLocalizableTexts, also its OnEnable).
/// The heading is the text outside the options and the buttons that holds the game's title (in English) or the
/// mod's, else the highest such text on the panel, so it is found in any language.
/// </summary>
static class PrologueHeading
{
    static TMP_Text _heading;
    static int _panel;
    static string _said;

    public static void Apply(SkipProloguePanel p)
    {
        if (PanelTitles.Paged.Count == 0 || p == null) return;
        var pages = new List<string>();
        if (p.instantiatedTemplates != null)
            foreach (var t in p.instantiatedTemplates)
            {
                var n = t != null ? t.currentCarouselChoicePageData?.NameInDatabase : null;
                if (n != null) pages.Add(n);
            }
        var c = PanelTitles.ForPages(pages);
        if (c == null) return;
        var h = Heading(p, c);
        if (h == null)
        {
            if (_said != c.Name + "\0none") { _said = c.Name + "\0none"; Plugin.Log.Warning($"Prologue Choices: {c.Name}'s title was changed by a mod, but the panel shows no heading to write it in."); }
            return;
        }
        var was = h.text;
        if (was != c.Mod) h.text = c.Mod;
        if (_said != c.Name)
        {
            _said = c.Name;
            Plugin.Log.Msg($"Prologue Choices: heading of {c.Name} is now \"{c.Mod}\" (was \"{was}\", {h.name}{(h.GetComponent<StaticUIText>() != null ? ", translated by the game" : "")}).");
        }
    }

    static TMP_Text Heading(SkipProloguePanel p, PanelTitles.Changed c)
    {
        if (_heading != null && _panel == p.GetInstanceID()) return _heading;
        Transform options = p.optionsContainer, template = p.template != null ? p.template.transform : null;
        TMP_Text named = null, top = null;
        float topY = float.MinValue;
        var corners = new Vector3[4];
        foreach (var t in p.GetComponentsInChildren<TMP_Text>(true))
        {
            if (t == null) continue;
            var tr = t.transform;
            if (options != null && tr.IsChildOf(options) || template != null && tr.IsChildOf(template)) continue;
            if (t.GetComponentInParent<UnityEngine.UI.Selectable>() != null) continue;   // button labels
            if (t.text == c.Mod || c.Game != null && t.text == c.Game) { named = t; break; }
            t.rectTransform.GetWorldCorners(corners);
            if (corners[1].y > topY && !string.IsNullOrWhiteSpace(t.text)) { topY = corners[1].y; top = t; }
        }
        _heading = named ?? top;
        _panel = p.GetInstanceID();
        return _heading;
    }
}

[HarmonyPatch(typeof(SkipProloguePanel), nameof(SkipProloguePanel.Setup))]
static class PrologueHeadingOnSetup
{
    static void Postfix(SkipProloguePanel __instance)
    {
        try { PrologueHeading.Apply(__instance); } catch (Exception e) { Plugin.Log.Warning("Prologue Choices heading: " + e.Message); }
    }
}

[HarmonyPatch(typeof(SkipProloguePanel), nameof(SkipProloguePanel.Show))]
static class PrologueHeadingOnShow
{
    static void Postfix(SkipProloguePanel __instance)
    {
        try { PrologueHeading.Apply(__instance); } catch (Exception e) { Plugin.Log.Warning("Prologue Choices heading: " + e.Message); }
    }
}

/// <summary>The game writes a panel's fixed texts from its translations when they are enabled and when the language
/// changes; on the Prologue Choices panel the heading is written again after it.</summary>
[HarmonyPatch(typeof(StaticUIText), nameof(StaticUIText.SetLocalizableTexts))]
static class PrologueHeadingOnText
{
    static void Postfix(StaticUIText __instance)
    {
        if (PanelTitles.Paged.Count == 0) return;
        try
        {
            var p = __instance.GetComponentInParent<SkipProloguePanel>(true);
            if (p != null) PrologueHeading.Apply(p);
        }
        catch (Exception e) { Plugin.Log.Warning("Prologue Choices heading: " + e.Message); }
    }
}
