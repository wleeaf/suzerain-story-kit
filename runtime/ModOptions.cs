using HarmonyLib;
using Il2Cpp;
using Il2CppTMPro;
using StoryKit;
using UnityEngine;
using UnityEngine.UI;

namespace ModKit.Runtime;

/// <summary>
/// "Mods" on the main menu and "Mod Options" on the pause menu: a page made from the game's own Options page. On the main
/// menu it begins with a switch for every mod (<see cref="ModSwitch"/>); what the player switches counts when they leave
/// the page. Then, on both, every setting the mods' code asked for (<see cref="Settings"/>), mod by mod, in rows copied
/// from the game's: a name, and the arrows (a choice, a yes/no, a key, a number without limits) or the slider (a number
/// between two others). A setting counts at once. The button is there only when the page has something on it.
/// </summary>
static class ModOptions
{
    const string PageName = "ModKit Mod Options", ButtonName = "ModKit Mod Options Button", SwitchName = "ModKit Mod Switch ", Note = "Changes apply when you go back. The game reloads for a few seconds.";
    static List<Settings.Item> Asked() => Settings.Asked().Where(i => !i.Owner.Paused).ToList();

    /// <summary>What of either menu the page needs.</summary>
    readonly record struct Menu(RectTransform Buttons, RectTransform Options, Il2CppSystem.Collections.Generic.List<RectTransform> Pages, Action<RectTransform, string> Go, bool Main)
    {
        public string Title => Main ? "Mods" : "Mod Options";
        public bool Any => Asked().Count > 0 || Main && ModSwitch.All.Count > 0;
    }
    static Menu Of(MainMenuPanel p) => new(p.menuContainer, p.optionsContainer, p.containers, (r, t) => p.GoToPage(r, t), true);
    static Menu Of(EscapeMenuPanel p) => new(p.menuContainer, p.optionsContainer, p.containers, (r, t) => p.GoToPage(r, t), false);

    public static void OnMenu(MainMenuPanel p) => Try(() => Button(Of(p)));
    public static void OnMenu(EscapeMenuPanel p) => Try(() => Button(Of(p)));
    static void Try(Action a) { try { a(); } catch (Exception e) { Plugin.Log.Warning("Mod Options: " + e); } }

    static T Inside<T>(Transform t, string name) where T : Component { foreach (var c in t.GetComponentsInChildren<T>(true)) if (c != null && c.name == name) return c; return null; }

    /// <summary>The button under the game's "Options".</summary>
    static void Button(Menu m)
    {
        if (m.Buttons == null || m.Options == null) return;
        var have = Inside<Button>(m.Buttons, ButtonName); bool any = m.Any;
        if (have != null) { have.gameObject.SetActive(any); return; }
        if (!any) return; var like = Inside<Button>(m.Buttons, "Options Button"); if (like == null) { Plugin.Log.Warning("Mod Options: the menu has no Options button to stand under."); return; }
        var b = UnityEngine.Object.Instantiate(like.gameObject, like.transform.parent).GetComponent<Button>(); b.name = ButtonName; b.transform.SetSiblingIndex(like.transform.GetSiblingIndex() + 1);
        b.onClick = new Button.ButtonClickedEvent(); b.onClick.AddListener((UnityEngine.Events.UnityAction)(() => Try(() => Open(m))));
        var words = b.GetComponentInChildren<TextMeshProUGUI>(true); Own(words); words.text = m.Title;
        Plugin.Log.Msg($"{m.Title}: on the menu, {(m.Main ? $"{ModSwitch.All.Count} mod(s), " : "")}{Asked().Count} setting(s).");
    }

    /// <summary>A copied text that nothing of the game writes over any more.</summary>
    static void Own(TextMeshProUGUI t) { var s = t.GetComponent<StaticUIText>(); if (s != null) UnityEngine.Object.DestroyImmediate(s); }

    static void Open(Menu m)
    {
        var page = m.Options.parent.Find(PageName)?.TryCast<RectTransform>() ?? Page(m); Fill(page, m); m.Go(page, m.Title);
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
            else if (b.name == "Restore Defaults Button") { b.onClick = new Button.ButtonClickedEvent(); b.onClick.AddListener((UnityEngine.Events.UnityAction)(() => Try(() => { foreach (var i in Asked()) if (ModOptionsText.CanShow(i)) Settings.Choose(i, i.Fallback); Fill(page, m); }))); }
        return page;
    }

    static void Fill(RectTransform page, Menu m)
    {
        var game = m.Options; var asked = Asked();
        var content = page.GetComponentInChildren<ScrollRect>(true).content; for (int i = content.childCount - 1; i >= 0; i--) UnityEngine.Object.DestroyImmediate(content.GetChild(i).gameObject);
        var grid = Inside<GridLayoutGroup>(game, "Volume Options Container"); var name = Inside<TextMeshProUGUI>(game, "Master Volume Text"); var slider = Inside<Slider>(game, "Master Volume Slider"); var arrows = Inside<CarouselComponent>(game, "Typewriter Carousel");
        if (grid == null || name == null || slider == null || arrows == null) { Plugin.Log.Warning("Mod Options: the game's Options page isn't as it was; the settings can be changed in StoryMods/.settings."); return; }
        foreach (var b in page.GetComponentsInChildren<Button>(true)) if (b.name == "Restore Defaults Button") b.gameObject.SetActive(asked.Any(ModOptionsText.CanShow));
        if (m.Main && ModSwitch.All.Count > 0) Switches(content, name, arrows);
        foreach (var mod in asked.GroupBy(i => i.Owner))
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

    /// <summary>A row for every mod: its name and version, and the game's own check box (the story selection's "Skip
    /// Prologue"); the whole row can be clicked. Without that box, the arrows with On and Off.</summary>
    static void Switches(RectTransform content, TextMeshProUGUI name, CarouselComponent arrows)
    {
        Toggle like = null;
        foreach (var s in Resources.FindObjectsOfTypeAll<StorySelectionPanel>()) if (s != null && s.gameObject.scene.IsValid() && s.skipPrologueToggle != null) { like = s.skipPrologueToggle; break; }
        foreach (var item in ModSwitch.All)
        {
            var row = new GameObject(SwitchName + item.Key); row.transform.SetParent(content, false); row.layer = content.gameObject.layer;
            var rect = row.AddComponent<RectTransform>(); var room = row.AddComponent<LayoutElement>(); room.preferredHeight = 48; room.flexibleWidth = 1;
            var hit = row.AddComponent<Image>(); hit.color = new Color(0, 0, 0, 0);
            var label = Words(name, rect); var lr = label.rectTransform; lr.anchorMin = Vector2.zero; lr.anchorMax = Vector2.one; lr.pivot = new Vector2(0, .5f); lr.offsetMin = Vector2.zero; lr.offsetMax = new Vector2(like != null ? -70 : -300, 0);
            label.alignment = TextAlignmentOptions.MidlineLeft; label.enableAutoSizing = true; label.fontSizeMax = name.fontSize; label.fontSizeMin = name.fontSize * .6f; label.textWrappingMode = TextWrappingModes.NoWrap; label.overflowMode = TextOverflowModes.Ellipsis; label.raycastTarget = false; label.richText = true;
            var (shown, version) = ModSwitch.Shown(item); GameObject mark = null;
            void Tell() { label.text = MenuMarkerText.Plain(shown) + (string.IsNullOrWhiteSpace(version) ? "" : $"  <size=75%><color=#a89f8c>{MenuMarkerText.Plain(version)}</color></size>"); label.alpha = item.On ? 1 : .55f; if (mark != null) mark.SetActive(item.On); }
            Tell();
            if (like == null)
            {
                var c = UnityEngine.Object.Instantiate(arrows.gameObject, rect).GetComponent<CarouselComponent>(); var cr = c.GetComponent<RectTransform>(); cr.anchorMin = new Vector2(1, 0); cr.anchorMax = Vector2.one; cr.pivot = new Vector2(1, .5f); cr.sizeDelta = new Vector2(280, 0); cr.anchoredPosition = Vector2.zero;
                c.onCarouselChanged = new UnityEngine.Events.UnityEvent<int>(); var words = new Il2CppSystem.Collections.Generic.List<string>(); words.Add("Off"); words.Add("On"); c.Setup(words); c.SetSelectedOption(item.On ? 1 : 0);
                c.RegisterToOnCarouselChanged((UnityEngine.Events.UnityAction<int>)(i => Try(() => { ModSwitch.Choose(item, i == 1); Tell(); })));
                continue;
            }
            var box = UnityEngine.Object.Instantiate(like.gameObject, rect).GetComponent<Toggle>(); box.name = "Switch"; box.gameObject.SetActive(true); box.group = null; box.onValueChanged = new Toggle.ToggleEvent(); box.interactable = true;
            foreach (var t in box.GetComponentsInChildren<TMP_Text>(true)) if (box.graphic == null || !box.graphic.transform.IsChildOf(t.transform)) t.gameObject.SetActive(false);
            box.SetIsOnWithoutNotify(item.On); var br = box.GetComponent<RectTransform>(); var size = like.GetComponent<RectTransform>().rect.size;
            br.anchorMin = br.anchorMax = new Vector2(1, .5f); br.pivot = new Vector2(1, .5f); br.sizeDelta = size.x > 1 && size.x < 90 && size.y > 1 ? size : new Vector2(40, 40); br.anchoredPosition = new Vector2(-12, 0);
            // The game shows the box's "On" picture with a script of its own, on the event taken off above.
            foreach (var i in box.GetComponentsInChildren<Image>(true)) if (i.name == "On") mark = i.gameObject;
            Tell();
            box.onValueChanged.AddListener((UnityEngine.Events.UnityAction<bool>)(on => Try(() => { ModSwitch.Choose(item, on); Tell(); })));
            var click = row.AddComponent<Button>(); click.transition = Selectable.Transition.None; click.navigation = new Navigation { mode = Navigation.Mode.None };
            click.onClick.AddListener((UnityEngine.Events.UnityAction)(() => Try(() => box.isOn = !box.isOn)));
        }
        var note = Words(name, content); note.text = Note; note.enableAutoSizing = false; note.fontSize = name.fontSize * .72f; note.fontStyle = FontStyles.Italic; note.color = new Color(.7f, .67f, .6f); note.alignment = TextAlignmentOptions.MidlineLeft; note.textWrappingMode = TextWrappingModes.Normal; note.gameObject.AddComponent<LayoutElement>().preferredHeight = 44;
    }

    // ---- for the playtest
    /// <summary>Clicks a mod's switch, by the mod's id; false when it isn't on the page that shows.</summary>
    public static bool Switch(string key)
    {
        foreach (var b in UnityEngine.Object.FindObjectsOfType<Button>()) if (b.name == SwitchName + key) { b.onClick.Invoke(); return true; }
        return false;
    }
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

/// <summary>Back to the menu's first page (the back button, Escape): what was switched on the Mods page takes effect.</summary>
[HarmonyPatch(typeof(MainMenuPanel), nameof(MainMenuPanel.GoToMainPage))]
static class ModsPageOnLeave
{
    static void Postfix()
    {
        if (!ModSwitch.Changed) return;
        try { ModSwitch.Apply(); } catch (Exception e) { Plugin.Log.Error("Mods: the change couldn't be made; it counts from the next start of the game. " + e); }
    }
}

[HarmonyPatch(typeof(EscapeMenuPanel), nameof(EscapeMenuPanel.Show))]
static class ModOptionsOnPause { static void Postfix(EscapeMenuPanel __instance) => ModOptions.OnMenu(__instance); }
