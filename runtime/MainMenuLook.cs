using Il2Cpp;
using Il2CppTMPro;
using UnityEngine;
using UnityEngine.UI;

namespace ModKit.Runtime;

/// <summary>
/// The main menu look of the mods (kit/MainMenuLook.json, the last in load order): on the maroon band at the top of
/// the menu (MainMenuPanel.logoBackground), the mod's picture in place of the SUZERAIN logo, its aspect kept, and a
/// title block at the bottom of the band, as 3.1's Zille War badge was: the title in the menu header's font and the
/// game's gold between two fine gold rules, the subtitle in the version line's font, in parchment and italics. The
/// logo moves up (or, when it can't fit, becomes smaller) only as far as the block needs; the menu below is left as
/// it was. Everything is placed in the band's own units, so the game's canvas scaling keeps it right at any
/// resolution. Put on whenever the menu shows or changes page (with the Story Kit line, MenuMarker, which sits in
/// the screen's top-left corner, away from the band; the log says if the two ever overlap).
/// </summary>
static class MainMenuLook
{
    const string BlockName = "ModKit Main Menu Title";
    static readonly Color Gold = new(0.965f, 0.878f, 0.612f, 1f);        // the game's notification gold
    static readonly Color Parchment = new(0.86f, 0.82f, 0.72f, 0.92f);
    static readonly Color Rule = new(0.965f, 0.878f, 0.612f, 0.55f);
    /// <summary>The logo's own position and scale, before any look moved it, by the logo object.</summary>
    static readonly Dictionary<IntPtr, (Vector2 pos, Vector3 scale)> _logoWas = new();
    static string _logged;

    public static void Apply(MainMenuPanel panel)
    {
        var look = MainMenuLookKit.Shown(Kit.MenuLooks);
        if (look == null || panel == null) return;
        var band = panel.logoBackground;
        if (band == null) return;
        var logo = Logo(band);
        var block = band.Find(BlockName);

        // The game's logo as it was: kept the first time this band is seen (the band is built again with the menu).
        RectTransform lrt = logo != null ? logo.rectTransform : null;
        if (lrt != null)
        {
            if (block == null || !_logoWas.ContainsKey(lrt.Pointer)) _logoWas[lrt.Pointer] = (lrt.anchoredPosition, lrt.localScale);
            var (pos, scale) = _logoWas[lrt.Pointer];
            lrt.anchoredPosition = pos; lrt.localScale = scale;
        }
        string was = logo != null && logo.sprite != null ? $"{logo.sprite.name} {logo.sprite.rect.width:0}×{logo.sprite.rect.height:0}" : "none";

        if (look.Logo != null && logo != null)
        {
            var s = ImageBridge.Sprite(look.Logo);
            if (s != null)
            {
                logo.sprite = s;
                logo.type = Image.Type.Simple;
                logo.preserveAspect = true;
                logo.overrideSprite = null;
            }
        }

        if (!look.HasBlock)
        {
            if (block != null) block.gameObject.SetActive(false);
            Log(panel, band, logo, was, look, null);
            return;
        }

        float bandW = band.rect.width, bandH = band.rect.height;
        var m = MainMenuLookKit.BlockFor(bandH, look.Title != null, look.Subtitle != null);
        var root = block != null ? block.TryCast<RectTransform>() : null;
        if (root == null)
        {
            var go = new GameObject(BlockName);
            root = go.AddComponent<RectTransform>();
            root.SetParent(band, false);
            Text(root, "Title", panel.headerTitle ?? panel.versionText);
            Text(root, "Subtitle", panel.versionText ?? panel.headerTitle);
            Line(root, "Rule Left"); Line(root, "Rule Right");
        }
        root.gameObject.SetActive(true);
        root.anchorMin = root.anchorMax = root.pivot = new Vector2(0.5f, 0f);
        root.anchoredPosition = Vector2.zero;
        root.localScale = Vector3.one; root.localRotation = Quaternion.identity;
        root.sizeDelta = new Vector2(bandW, m.Height);
        root.SetAsLastSibling();

        var title = root.Find("Title").GetComponent<TextMeshProUGUI>();
        var sub = root.Find("Subtitle").GetComponent<TextMeshProUGUI>();
        var ruleL = root.Find("Rule Left").GetComponent<RectTransform>();
        var ruleR = root.Find("Rule Right").GetComponent<RectTransform>();

        // The title, as wide as the band leaves beside the rules; a long one is made smaller to fit.
        float side = look.Rules ? m.RuleWidth + m.RuleGap : 0;
        float titleW = Math.Max(40, bandW - 2 * (side + 12 * m.Scale));
        Set(title, look.Title, m.TitleSize, Gold, m.TitleY, titleW, 28 * m.Scale);
        title.characterSpacing = 14f;
        Set(sub, look.Subtitle, m.SubtitleSize, Parchment, m.SubtitleY, bandW - 24 * m.Scale, 20 * m.Scale);
        sub.fontStyle = FontStyles.Italic;
        sub.characterSpacing = 4f;

        float shown = look.Title != null ? Math.Min(titleW, title.GetPreferredValues(look.Title, 4000, 0).x) : 0;
        bool rules = look.Rules && look.Title != null;
        foreach (var (rule, dir) in new[] { (ruleL, -1f), (ruleR, 1f) })
        {
            rule.gameObject.SetActive(rules);
            rule.anchorMin = rule.anchorMax = new Vector2(0.5f, 0f);
            rule.pivot = new Vector2(0.5f, 0.5f);
            rule.sizeDelta = new Vector2(m.RuleWidth, 1.5f * m.Scale);
            rule.anchoredPosition = new Vector2(dir * (shown / 2 + m.RuleGap + m.RuleWidth / 2), m.TitleY - 1 * m.Scale);
        }

        // The logo above the block.
        if (lrt != null)
        {
            var (lo, hi) = Span(band, lrt);
            var (scale, up) = MainMenuLookKit.LogoPlace(bandH, lo, hi, m.Height);
            if (scale < 1) lrt.localScale = _logoWas[lrt.Pointer].scale * scale;
            var (lo2, hi2) = Span(band, lrt);
            lrt.anchoredPosition += new Vector2(0, (lo + hi) / 2 + up - (lo2 + hi2) / 2);
        }
        Log(panel, band, logo, was, look, root);
    }

    /// <summary>The logo of the band: its child "Logo", else the first picture under it.</summary>
    static Image Logo(RectTransform band)
    {
        var named = band.Find("Logo");
        var img = named != null ? named.GetComponent<Image>() : null;
        if (img != null) return img;
        foreach (var i in band.GetComponentsInChildren<Image>(true))
            if (i != null && i.transform.Pointer != band.Pointer && !IsMine(i.transform)) return i;
        return null;
    }

    static bool IsMine(Transform t)
    {
        for (; t != null; t = t.parent) if (t.name == BlockName) return true;
        return false;
    }

    /// <summary>The bottom and top of a part of the band, in the band's units up from its bottom edge.</summary>
    static (float lo, float hi) Span(RectTransform band, RectTransform rt)
    {
        var c = Corners(rt);
        float lo = float.MaxValue, hi = float.MinValue;
        foreach (var p in c)
        {
            var y = band.InverseTransformPoint(p).y - band.rect.yMin;
            lo = Math.Min(lo, y); hi = Math.Max(hi, y);
        }
        return (lo, hi);
    }

    static Vector3[] Corners(RectTransform rt)
    {
        var c = new Il2CppInterop.Runtime.InteropTypes.Arrays.Il2CppStructArray<Vector3>(4);
        rt.GetWorldCorners(c);
        return new[] { c[0], c[1], c[2], c[3] };
    }

    static (float, float, float, float) ScreenBox(RectTransform rt)
    {
        var c = Corners(rt);
        return (c.Min(p => p.x), c.Min(p => p.y), c.Max(p => p.x), c.Max(p => p.y));
    }

    static void Text(RectTransform parent, string name, TMP_Text source)
    {
        var go = new GameObject(name);
        go.AddComponent<RectTransform>().SetParent(parent, false);
        var t = go.AddComponent<TextMeshProUGUI>();
        if (source != null) { t.font = source.font; t.fontSharedMaterial = source.fontSharedMaterial; }
        t.alignment = TextAlignmentOptions.Center;
        t.textWrappingMode = TextWrappingModes.NoWrap;
        t.overflowMode = TextOverflowModes.Overflow;
        t.raycastTarget = false;
        t.richText = false;
    }

    static void Set(TextMeshProUGUI t, string text, float size, Color colour, float y, float width, float height)
    {
        t.gameObject.SetActive(text != null);
        if (text == null) return;
        var rt = t.rectTransform;
        rt.anchorMin = rt.anchorMax = new Vector2(0.5f, 0f);
        rt.pivot = new Vector2(0.5f, 0.5f);
        rt.anchoredPosition = new Vector2(0, y);
        rt.sizeDelta = new Vector2(width, height);
        rt.localScale = Vector3.one;
        t.text = text;
        t.color = colour;
        t.enableAutoSizing = true;
        t.fontSizeMax = size;
        t.fontSizeMin = Math.Max(8, size * 0.55f);
        t.fontSize = size;
    }

    static void Line(RectTransform parent, string name)
    {
        var go = new GameObject(name);
        go.AddComponent<RectTransform>().SetParent(parent, false);
        var img = go.AddComponent<Image>();
        img.color = Rule;
        img.raycastTarget = false;
    }

    static void Log(MainMenuPanel panel, RectTransform band, Image logo, string was, MainMenuLookSpec look, RectTransform block)
    {
        var lrt = logo != null ? logo.rectTransform : null;
        var marker = MenuMarker.Box;
        string clash = "";
        if (marker != null && marker.gameObject.activeInHierarchy)
        {
            bool hit = (block != null && MainMenuLookKit.Overlap(ScreenBox(block), ScreenBox(marker)))
                       || (lrt != null && MainMenuLookKit.Overlap(ScreenBox(lrt), ScreenBox(marker)));
            clash = hit ? "; it OVERLAPS the Story Kit line" : "; clear of the Story Kit line";
        }
        var bs = ScreenBox(band);
        string line = $"Main menu look '{look.Name}' of {look.Mod} ({Screen.width}×{Screen.height}): band {band.rect.width:0}×{band.rect.height:0} "
            + $"(world {bs.Item3 - bs.Item1:0}×{bs.Item4 - bs.Item2:0} at {bs.Item1:0},{bs.Item2:0}), "
            + $"logo rect {(lrt != null ? $"{lrt.rect.width:0}×{lrt.rect.height:0} scale {lrt.localScale.x:0.##} at {lrt.anchoredPosition.x:0},{lrt.anchoredPosition.y:0}" : "none")}, "
            + $"game logo {was}" + (look.Logo != null ? $", shows {look.Logo}" : "")
            + (block != null ? $", title '{look.Title}' subtitle '{look.Subtitle}' block {block.rect.height:0} high" : ", no title block") + clash;
        if (line != _logged) { Plugin.Log.Msg(line); _logged = line; }
        if (clash.Contains("OVERLAPS")) Plugin.Log.Warning("Main menu look: the title block or logo overlaps the Story Kit line.");
    }
}
