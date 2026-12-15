using HarmonyLib;
using Il2Cpp;
using Il2CppTMPro;
using UnityEngine;

namespace ModKit.Runtime;

/// <summary>
/// A small label on the main menu that says the Story Kit is installed and which story mods loaded (MenuMarkerText),
/// in the top-left corner of the screen: the menu's own version-line font, a little larger and lighter, on a dark
/// translucent box so it reads over the map behind the menu. It takes no clicks.
///
/// It used to sit under the menu panel, right-aligned with the version line, in the strip between the panel and the
/// bottom of the screen; on a player's 1920×1080 fullscreen display that strip was cut off, and the line was small
/// and dim. The corner of the screen can't be clipped: the label hangs from a full-screen part of the menu by the
/// top-left anchor, so the game's own canvas scaling keeps it in the corner at any resolution, aspect ratio and window
/// size. Placed whenever the menu shows or changes page, and when the load report is written; hidden with the menu.
/// </summary>
static class MenuMarker
{
    const string Name = "ModKit Story Kit line";
    /// <summary>The label's size against the version line's.</summary>
    const float SizeFactor = 1.3f;
    /// <summary>The text colour: the menu's cream, as its buttons use.</summary>
    static readonly Color TextColour = new(0.93f, 0.89f, 0.80f, 1f);
    static readonly Color BoxColour = new(0.05f, 0.04f, 0.03f, 0.62f);
    static GameObject _box;
    static TextMeshProUGUI _text;
    /// <summary>The label's box, while it exists (the main menu look checks it never covers it).</summary>
    public static RectTransform Box => _box != null ? _box.GetComponent<RectTransform>() : null;

    public static void Refresh()
    {
        try
        {
            var p = UnityEngine.Object.FindObjectOfType<MainMenuPanel>();
            if (p != null) { Place(p); Look(p); }
        }
        catch (Exception e) { Plugin.Log.Warning("Main menu line: " + e.Message); }
    }

    /// <summary>The mods' main menu look (MainMenuLook), put on after the label so it can check the two apart.</summary>
    public static void Look(MainMenuPanel panel)
    {
        try { MainMenuLook.Apply(panel); }
        catch (Exception e) { Plugin.Log.Warning("Main menu look: " + e.Message); }
    }

    public static void Hide()
    {
        try { if (_box != null) _box.SetActive(false); } catch { }
    }

    static Vector3[] Corners(RectTransform rt)
    {
        var c = new Il2CppInterop.Runtime.InteropTypes.Arrays.Il2CppStructArray<Vector3>(4);
        rt.GetWorldCorners(c);   // bottom-left, top-left, top-right, bottom-right
        return new[] { c[0], c[1], c[2], c[3] };
    }

    /// <summary>Whether two rectangles cover the same part of the screen (within half a percent of its size).</summary>
    static bool SameRect(RectTransform a, RectTransform b)
    {
        var (ca, cb) = (Corners(a), Corners(b));
        float tol = Math.Max(Math.Abs(cb[2].x - cb[0].x), Math.Abs(cb[2].y - cb[0].y)) * 0.005f;
        return Vector3.Distance(ca[0], cb[0]) <= tol && Vector3.Distance(ca[2], cb[2]) <= tol;
    }

    /// <summary>The part of the menu the label hangs from: the nearest parent of the version line, up to the menu
    /// panel itself, that covers the whole screen (no mask between it and the screen can clip the label); else the
    /// menu panel, with the label put in the screen's corner by position.</summary>
    static RectTransform Holder(MainMenuPanel panel, RectTransform screen, out bool fullScreen)
    {
        var stop = panel.transform.Pointer;
        for (var tr = panel.versionText.transform.parent; tr != null; tr = tr.parent)
        {
            var rt = tr.TryCast<RectTransform>();
            if (rt != null && SameRect(rt, screen)) { fullScreen = true; return rt; }
            if (tr.Pointer == stop) break;
        }
        fullScreen = false;
        return panel.transform.TryCast<RectTransform>() ?? panel.versionText.transform.parent.TryCast<RectTransform>();
    }

    public static void Place(MainMenuPanel panel)
    {
        var v = panel != null ? panel.versionText : null;
        if (v == null) return;
        var screen = v.canvas != null ? v.canvas.rootCanvas.transform.TryCast<RectTransform>() : null;
        if (screen == null) return;
        var holder = Holder(panel, screen, out bool fullScreen);
        if (holder == null) return;
        if (_box == null || _text == null || _text.gameObject == null || _box.transform.parent == null || _box.transform.parent.Pointer != holder.Pointer)
        {
            if (_box != null) UnityEngine.Object.Destroy(_box);
            _box = new GameObject(Name);
            _box.transform.SetParent(holder, false);
            _box.AddComponent<RectTransform>();
            var img = _box.AddComponent<UnityEngine.UI.Image>();
            img.color = BoxColour;
            img.raycastTarget = false;
            var go = UnityEngine.Object.Instantiate(v.gameObject, _box.transform);
            go.name = Name + " text";
            // Only the text: whatever else the version line carries (a localizer, a layout element) would rewrite or
            // move the copy.
            foreach (var c in go.GetComponents<Component>())
                if (c != null && c.TryCast<TextMeshProUGUI>() == null && c.TryCast<RectTransform>() == null && c.TryCast<CanvasRenderer>() == null)
                    UnityEngine.Object.Destroy(c);
            _text = go.GetComponent<TextMeshProUGUI>();
        }
        var box = _box.GetComponent<RectTransform>();
        var t = _text;
        var r = t.rectTransform;
        t.text = MenuMarkerText.Make(Plugin.Version, LoadReport.Last);
        t.richText = true;
        t.raycastTarget = false;
        t.enableAutoSizing = false;
        t.fontSize = v.fontSize * SizeFactor;
        t.color = TextColour;
        t.alpha = 1;
        t.textWrappingMode = TextWrappingModes.NoWrap;
        t.overflowMode = TextOverflowModes.Overflow;
        t.alignment = TextAlignmentOptions.TopLeft;

        // Sizes in the holder's units: the version line's world scale kept, so the label matches the menu's scaling.
        var hs = holder.lossyScale; var vs = v.rectTransform.lossyScale;
        box.localScale = new Vector3(hs.x != 0 ? vs.x / hs.x : 1, hs.y != 0 ? vs.y / hs.y : 1, 1);
        box.localRotation = Quaternion.identity;
        var size = t.GetPreferredValues(t.text, 4000, 0);
        float pad = t.fontSize * 0.55f, margin = t.fontSize * 1.1f;
        r.anchorMin = Vector2.zero; r.anchorMax = Vector2.one; r.pivot = new Vector2(0, 1);
        r.localScale = Vector3.one; r.localRotation = Quaternion.identity;
        r.offsetMin = new Vector2(pad, pad * 0.6f); r.offsetMax = new Vector2(-pad, -pad * 0.6f);
        box.pivot = new Vector2(0, 1);
        box.sizeDelta = new Vector2(size.x + 2 * pad, size.y + 1.2f * pad);
        if (fullScreen)
        {
            box.anchorMin = box.anchorMax = new Vector2(0, 1);
            box.anchoredPosition = new Vector2(margin * box.localScale.x, -margin * box.localScale.y);
        }
        else
        {
            var topLeft = holder.InverseTransformPoint(Corners(screen)[1]);
            box.anchorMin = box.anchorMax = new Vector2(0.5f, 0.5f);
            box.localPosition = new Vector3(topLeft.x + margin * box.localScale.x, topLeft.y - margin * box.localScale.y, 0);
        }
        box.SetAsLastSibling();
        _box.SetActive(true);
        Plugin.Log.Msg($"Main menu line ({Screen.width}×{Screen.height}, {(fullScreen ? "anchored to " + holder.name : "placed in " + holder.name)}): " + t.text.Replace("\n", " / "));
    }
}

[HarmonyPatch(typeof(MainMenuPanel), nameof(MainMenuPanel.Show))]
static class MenuMarkerOnShow
{
    static void Postfix(MainMenuPanel __instance)
    {
        try { MenuMarker.Place(__instance); }
        catch (Exception e) { Plugin.Log.Warning("Main menu line: " + e.Message); }
        MenuMarker.Look(__instance);
    }
}

/// <summary>A page of the menu (options, after a new resolution, say): placed again.</summary>
[HarmonyPatch(typeof(MainMenuPanel), nameof(MainMenuPanel.GoToPage))]
static class MenuMarkerOnPage
{
    static void Postfix(MainMenuPanel __instance)
    {
        try { MenuMarker.Place(__instance); }
        catch (Exception e) { Plugin.Log.Warning("Main menu line: " + e.Message); }
        MenuMarker.Look(__instance);
    }
}

[HarmonyPatch(typeof(MainMenuPanel), nameof(MainMenuPanel.Hide))]
static class MenuMarkerOnHide
{
    static void Postfix() => MenuMarker.Hide();
}
