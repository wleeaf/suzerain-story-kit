using HarmonyLib;
using Il2Cpp;
using Il2CppTMPro;
using UnityEngine;

namespace ModKit.Runtime;

/// <summary>
/// A small line on the main menu that says the Story Kit is installed and which story mods loaded
/// (MenuMarkerText): a copy of the menu's own version line (same font, size and colour), under the menu panel and
/// right-aligned with the version line (above the version line where there is no room under the panel). It takes no
/// clicks. Updated whenever the menu shows and when the load report
/// is written.
/// </summary>
static class MenuMarker
{
    const string Name = "ModKit Story Kit line";
    static TextMeshProUGUI _text;

    public static void Refresh()
    {
        try
        {
            var p = UnityEngine.Object.FindObjectOfType<MainMenuPanel>();
            if (p != null) Place(p);
        }
        catch (Exception e) { Plugin.Log.Warning("Main menu line: " + e.Message); }
    }

    public static void Place(MainMenuPanel panel)
    {
        var v = panel != null ? panel.versionText : null;
        if (v == null) return;
        if (_text == null || _text.gameObject == null || _text.transform.parent != v.transform.parent)
        {
            var go = UnityEngine.Object.Instantiate(v.gameObject, v.transform.parent);
            go.name = Name;
            // Only the text: whatever else the version line carries (a localizer, a layout element) would rewrite or
            // move the copy.
            foreach (var c in go.GetComponents<Component>())
                if (c != null && c.TryCast<TextMeshProUGUI>() == null && c.TryCast<RectTransform>() == null && c.TryCast<CanvasRenderer>() == null)
                    UnityEngine.Object.Destroy(c);
            _text = go.GetComponent<TextMeshProUGUI>();
        }
        var t = _text;
        t.text = MenuMarkerText.Make(Plugin.Version, LoadReport.Last);
        t.richText = true;
        t.raycastTarget = false;
        t.textWrappingMode = TextWrappingModes.NoWrap;
        t.overflowMode = TextOverflowModes.Overflow;
        // Below the menu panel, right-aligned with the version line, in the strip between the panel and the bottom
        // of the screen (nothing of the game's is there); where that strip is too low for the text (another aspect
        // ratio), just above the version line instead. Measured from the corners, whatever the anchors.
        var vr = v.rectTransform; var r = t.rectTransform; var parent = vr.parent;
        Vector3 Corner(RectTransform rt, int i)
        {
            var c = new Il2CppInterop.Runtime.InteropTypes.Arrays.Il2CppStructArray<Vector3>(4);
            rt.GetWorldCorners(c);   // bottom-left, top-left, top-right, bottom-right
            return parent.InverseTransformPoint(c[i]);
        }
        var vTopRight = Corner(vr, 2);
        var vBottomRight = Corner(vr, 3);
        float lineH = Math.Max(vTopRight.y - vBottomRight.y, 10);
        float textH = Math.Max(t.GetPreferredValues(t.text, 2000, 0).y, lineH / 2);
        float gap = lineH * 0.25f;
        var panelRt = panel.panelRect;
        var screenRt = v.canvas != null ? v.canvas.rootCanvas.transform.TryCast<RectTransform>() : null;
        float? panelBottom = panelRt != null ? Corner(panelRt, 0).y : null;
        float? screenBottom = screenRt != null ? Corner(screenRt, 0).y : null;
        r.anchorMin = r.anchorMax = new Vector2(0.5f, 0.5f);
        r.localScale = vr.localScale;
        r.localRotation = vr.localRotation;
        r.sizeDelta = new Vector2(1000, textH);
        if (panelBottom != null && screenBottom != null && panelBottom.Value - screenBottom.Value >= textH + 2 * gap)
        {
            r.pivot = new Vector2(1, 1);
            t.alignment = TextAlignmentOptions.TopRight;
            r.localPosition = new Vector3(vTopRight.x, panelBottom.Value - gap, vTopRight.z);
        }
        else
        {
            r.pivot = new Vector2(1, 0);
            t.alignment = TextAlignmentOptions.BottomRight;
            r.localPosition = new Vector3(vTopRight.x, vTopRight.y + 1, vTopRight.z);
        }
        t.gameObject.SetActive(v.gameObject.activeSelf);
        Plugin.Log.Msg("Main menu line: " + t.text.Replace("\n", " / "));
    }
}

[HarmonyPatch(typeof(MainMenuPanel), nameof(MainMenuPanel.Show))]
static class MenuMarkerOnShow
{
    static void Postfix(MainMenuPanel __instance)
    {
        try { MenuMarker.Place(__instance); }
        catch (Exception e) { Plugin.Log.Warning("Main menu line: " + e.Message); }
    }
}
