using HarmonyLib;
using Il2Cpp;
using Il2CppTMPro;
using StoryKit;
using UnityEngine;
using UnityEngine.UI;

namespace ModKit.Runtime;

/// <summary>
/// "Mod Options": a page of the main menu and of the pause menu with every setting the mods' code asked for
/// (<see cref="Settings"/>), mod by mod. It is made from the game's own Options page, whose rows it copies: a name, and
/// the arrows (a choice, a yes/no, a key, a number without limits) or the slider (a number between two others). What the
/// player changes counts at once. The button is there only when a mod has something to set.
/// </summary>
static class ModOptions
{
    const string PageName = "ModKit Mod Options", ButtonName = "ModKit Mod Options Button", Title = "Mod Options";

    /// <summary>What of either menu the page needs.</summary>
    readonly record struct Menu(RectTransform Buttons, RectTransform Options, Il2CppSystem.Collections.Generic.List<RectTransform> Pages, Action<RectTransform, string> Go);
    static Menu Of(MainMenuPanel p) => new(p.menuContainer, p.optionsContainer, p.containers, (r, t) => p.GoToPage(r, t));
    static Menu Of(EscapeMenuPanel p) => new(p.menuContainer, p.optionsContainer, p.containers, (r, t) => p.GoToPage(r, t));

    public static void OnMenu(MainMenuPanel p) => Try(() => Button(Of(p)));
    public static void OnMenu(EscapeMenuPanel p) => Try(() => Button(Of(p)));
    static void Try(Action a) { try { a(); } catch (Exception e) { Plugin.Log.Warning("Mod Options: " + e); } }

    static T Inside<T>(Transform t, string name) where T : Component { foreach (var c in t.GetComponentsInChildren<T>(true)) if (c != null && c.name == name) return c; return null; }

    /// <summary>The button under the game's "Options".</summary>
    static void Button(Menu m)
    {
        if (m.Buttons == null || m.Options == null) return;
        var have = Inside<Button>(m.Buttons, ButtonName); bool any = Settings.Asked().Count > 0;
        if (have != null) { have.gameObject.SetActive(any); return; }
        if (!any) return; var like = Inside<Button>(m.Buttons, "Options Button"); if (like == null) { Plugin.Log.Warning("Mod Options: the menu has no Options button to stand under."); return; }
        var b = UnityEngine.Object.Instantiate(like.gameObject, like.transform.parent).GetComponent<Button>(); b.name = ButtonName; b.transform.SetSiblingIndex(like.transform.GetSiblingIndex() + 1);
        b.onClick = new Button.ButtonClickedEvent(); b.onClick.AddListener((UnityEngine.Events.UnityAction)(() => Try(() => Open(m))));
        var words = b.GetComponentInChildren<TextMeshProUGUI>(true); Own(words); words.text = Title;
        Plugin.Log.Msg($"Mod Options: on the menu, {Settings.Asked().Count} setting(s).");
    }

    /// <summary>A copied text that nothing of the game writes over any more.</summary>
    static void Own(TextMeshProUGUI t) { var s = t.GetComponent<StaticUIText>(); if (s != null) UnityEngine.Object.DestroyImmediate(s); }

    static void Open(Menu m)
    {
        var page = m.Options.parent.Find(PageName)?.TryCast<RectTransform>() ?? Page(m); Fill(page, m.Options); m.Go(page, Title);
        var scroll = page.GetComponentInChildren<ScrollRect>(true); if (scroll != null) scroll.verticalNormalizedPosition = 1;
    }

    /// <summary>The game's Options page once more, empty.</summary>
    static RectTransform Page(Menu m)
    {
        m.Options.gameObject.SetActive(false);
        var page = UnityEngine.Object.Instantiate(m.Options.gameObject, m.Options.parent).GetComponent<RectTransform>(); page.name = PageName; page.gameObject.SetActive(false); m.Pages.Add(page);
        var content = page.GetComponentInChildren<ScrollRect>(true).content; for (int i = content.childCount - 1; i >= 0; i--) UnityEngine.Object.DestroyImmediate(content.GetChild(i).gameObject);
        // Every change counts at once, so there is nothing to apply.
        foreach (var b in page.GetComponentsInChildren<Button>(true))
            if (b.name == "Apply Button") b.gameObject.SetActive(false);
            else if (b.name == "Restore Defaults Button") { b.onClick = new Button.ButtonClickedEvent(); b.onClick.AddListener((UnityEngine.Events.UnityAction)(() => Try(() => { foreach (var i in Settings.Asked()) if (ModOptionsText.CanShow(i)) Settings.Choose(i, i.Fallback); Fill(page, m.Options); }))); }
        return page;
    }

    static void Fill(RectTransform page, RectTransform game)
    {
        var content = page.GetComponentInChildren<ScrollRect>(true).content; for (int i = content.childCount - 1; i >= 0; i--) UnityEngine.Object.DestroyImmediate(content.GetChild(i).gameObject);
        var grid = Inside<GridLayoutGroup>(game, "Volume Options Container"); var name = Inside<TextMeshProUGUI>(game, "Master Volume Text"); var slider = Inside<Slider>(game, "Master Volume Slider"); var arrows = Inside<CarouselComponent>(game, "Typewriter Carousel");
        if (grid == null || name == null || slider == null || arrows == null) { Plugin.Log.Warning("Mod Options: the game's Options page isn't as it was; the settings can be changed in StoryMods/.settings."); return; }
        foreach (var mod in Settings.Asked().GroupBy(i => i.Owner))
        {
            var head = Words(name, content); head.text = mod.Key.Mod.Name; head.fontSize = head.fontSizeMax = 26; head.color = new Color(.93f, .89f, .8f); head.alignment = TextAlignmentOptions.BottomLeft; head.gameObject.AddComponent<LayoutElement>().preferredHeight = 58;
            var rows = UnityEngine.Object.Instantiate(grid.gameObject, content); rows.name = mod.Key.Mod.Id; for (int i = rows.transform.childCount - 1; i >= 0; i--) UnityEngine.Object.DestroyImmediate(rows.transform.GetChild(i).gameObject);
            foreach (var item in mod)
            {
                var label = Words(name, rows.transform); label.text = item.Label; label.enableAutoSizing = true; label.fontSizeMax = name.fontSize; label.fontSizeMin = name.fontSize * .6f; label.textWrappingMode = TextWrappingModes.Normal; label.overflowMode = TextOverflowModes.Truncate;
                if (!ModOptionsText.CanShow(item)) { var v = Words(name, rows.transform); v.text = ModOptionsText.Shown(item.Value) + "  (in the file)"; v.color = new Color(.7f, .67f, .6f); continue; }
                if (item.Least is { } least && item.Most is { } most)
                {
                    var s = UnityEngine.Object.Instantiate(slider.gameObject, rows.transform).GetComponent<Slider>(); s.name = item.Key; s.onValueChanged = new Slider.SliderEvent(); double step = item.Step ?? 1;
                    s.wholeNumbers = true; s.minValue = 0; s.maxValue = (float)Math.Round((most - least) / step); s.value = (float)Math.Round((ModOptionsText.Number(item.Value) - least) / step);
                    void Tell() => label.text = $"{item.Label}  <color=#e8dfc8>{ModOptionsText.Shown(ModOptionsText.At(item, (int)s.value))}</color>"; label.richText = true; Tell();
                    s.onValueChanged.AddListener((UnityEngine.Events.UnityAction<float>)(_ => Try(() => { Settings.Choose(item, ModOptionsText.At(item, (int)s.value)); Tell(); })));
                    continue;
                }
                var c = UnityEngine.Object.Instantiate(arrows.gameObject, rows.transform).GetComponent<CarouselComponent>(); c.name = item.Key; c.onCarouselChanged = new UnityEngine.Events.UnityEvent<int>();
                var (values, at) = ModOptionsText.Values(item); var list = new Il2CppSystem.Collections.Generic.List<string>(); foreach (var v in values) list.Add(ModOptionsText.Shown(v));
                c.Setup(list); c.SetSelectedOption(at); c.RegisterToOnCarouselChanged((UnityEngine.Events.UnityAction<int>)(i => Try(() => { if (i >= 0 && i < values.Count) Settings.Choose(item, values[i]); })));
            }
        }
        LayoutRebuilder.ForceRebuildLayoutImmediate(content);
    }

    // ---- for the playtest
    /// <summary>Presses the button of the menu that shows; false when there is none.</summary>
    public static bool Press() { foreach (var b in UnityEngine.Object.FindObjectsOfType<Button>()) if (b.name == ButtonName) { b.onClick.Invoke(); return true; } return false; }
    /// <summary>Turns a setting's arrows on by one, or puts its slider at a step.</summary>
    public static bool Turn(string key, int by)
    {
        foreach (var c in UnityEngine.Object.FindObjectsOfType<CarouselComponent>()) if (c.name == key) { c.IncrementIndex(by); return true; }
        foreach (var s in UnityEngine.Object.FindObjectsOfType<Slider>()) if (s.name == key) { s.value = by; return true; }
        return false;
    }

    static TextMeshProUGUI Words(TextMeshProUGUI like, Transform into) { var t = UnityEngine.Object.Instantiate(like.gameObject, into).GetComponent<TextMeshProUGUI>(); Own(t); return t; }
}

[HarmonyPatch(typeof(MainMenuPanel), nameof(MainMenuPanel.Show))]
static class ModOptionsOnMainMenu { static void Postfix(MainMenuPanel __instance) => ModOptions.OnMenu(__instance); }

[HarmonyPatch(typeof(EscapeMenuPanel), nameof(EscapeMenuPanel.Show))]
static class ModOptionsOnPause { static void Postfix(EscapeMenuPanel __instance) => ModOptions.OnMenu(__instance); }
