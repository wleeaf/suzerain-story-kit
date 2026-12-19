using Il2Cpp;
using Il2CppInterop.Runtime;
using Il2CppTMPro;
using StoryKit;
using UnityEngine;
using UnityEngine.UI;

namespace ModKit.Runtime;

/// <summary>
/// The window behind StoryKit.Game (is it the active one) and StoryKit.Ui (notices over the game).
/// </summary>
sealed unsafe class CodeScreen : IWindow, IUi
{
    public static readonly CodeScreen Instance = new();

    // ---- Focus ----

    // The engine's own answer, from its internal call: a mod that patches Application.isFocused (to keep the game
    // running in the background) patches the managed method the game's scripts call, not this.
    static delegate* unmanaged[Cdecl]<byte> _isFocused;
    static bool _resolved;
    static bool? _lastFocus;

    public bool Focused
    {
        get
        {
            if (!_resolved)
            {
                _resolved = true;
                try
                {
                    var p = IL2CPP.il2cpp_resolve_icall("UnityEngine.Application::get_isFocused");
                    if (p != IntPtr.Zero) _isFocused = (delegate* unmanaged[Cdecl]<byte>)p;
                    else Plugin.Log.Warning("Story code: the engine's focus check can't be reached; Game.Focused asks Application.isFocused, which a mod may patch.");
                }
                catch (Exception e) { Plugin.Log.Warning("Story code: the engine's focus check: " + e.Message); }
            }
            try { return _isFocused != null ? _isFocused() != 0 : Application.isFocused; }
            catch { return true; }
        }
    }

    // ---- Notices ----
    //
    // Drawn with the game's own UI (a canvas of its own over everything, the game's font), as the main menu's Story Kit
    // line is: the same look, scaled with the screen like the game's panels, and in screenshots. (IMGUI from an
    // injected MonoBehaviour drew nothing in the game.)

    const int MaxShown = 4;
    const float FontSize = 24f, Margin = 24f, Gap = 8f, MaxWidth = 900f;
    static readonly Color TextColour = new(0.93f, 0.89f, 0.80f, 1f);
    static readonly Color BoxColour = new(0.05f, 0.04f, 0.03f, 0.78f);

    sealed class Shown { public string Text; public double Seconds; public float Until; public GameObject Box; }
    static readonly List<Shown> _pending = new(), _shown = new();
    static GameObject _canvas;
    static TMP_FontAsset _font;
    static bool _viewFailed;

    public void Notice(string text, double seconds)
    {
        lock (_pending) _pending.Add(new Shown { Text = text, Seconds = seconds });
    }

    /// <summary>Every frame (CodeMods.Update): focus changes, and notices put on screen and taken off (Time and
    /// GameObjects belong to the main thread; a notice may come from any).</summary>
    public static void Update()
    {
        if (Game.WantsFocus)
        {
            bool f = Instance.Focused;
            if (_lastFocus != f)
            {
                bool first = _lastFocus == null;
                _lastFocus = f;
                if (!first) Game.FireFocusChanged(f);
            }
        }
        List<Shown> added = null;
        lock (_pending)
        {
            if (_pending.Count > 0) { added = new List<Shown>(_pending); _pending.Clear(); }
        }
        if (added == null && _shown.Count == 0) return;
        bool changed = false;
        float now = Time.unscaledTime;
        if (added != null && !_viewFailed)
        {
            try
            {
                foreach (var n in added)
                {
                    n.Until = now + (float)n.Seconds;
                    n.Box = MakeBox(n.Text);
                    _shown.Add(n);
                }
                changed = true;
            }
            catch (Exception e)
            {
                _viewFailed = true;
                Plugin.Log.Error("Story code: notices can't be shown (Ui.Notice): " + e.Message);
            }
        }
        // Expired, destroyed with a scene, or more than fit: taken off, oldest first.
        for (int i = _shown.Count - 1; i >= 0; i--)
        {
            var n = _shown[i];
            if (n.Until > now && n.Box != null && i >= _shown.Count - MaxShown) continue;
            if (n.Box != null) UnityEngine.Object.Destroy(n.Box);
            _shown.RemoveAt(i);
            changed = true;
        }
        if (changed) Layout();
    }

    static GameObject MakeBox(string text)
    {
        if (_canvas == null)
        {
            _canvas = new GameObject("StoryKit notices");
            UnityEngine.Object.DontDestroyOnLoad(_canvas);
            var canvas = _canvas.AddComponent<Canvas>();
            canvas.renderMode = RenderMode.ScreenSpaceOverlay;
            canvas.sortingOrder = 32000;
            var scaler = _canvas.AddComponent<CanvasScaler>();
            scaler.uiScaleMode = CanvasScaler.ScaleMode.ScaleWithScreenSize;
            scaler.referenceResolution = new Vector2(1920, 1080);
            scaler.matchWidthOrHeight = 1f;
        }
        var box = new GameObject("notice");
        box.transform.SetParent(_canvas.transform, false);
        var rect = box.AddComponent<RectTransform>();
        rect.anchorMin = rect.anchorMax = rect.pivot = new Vector2(1, 1);
        var img = box.AddComponent<Image>();
        img.color = BoxColour;
        img.raycastTarget = false;

        var go = new GameObject("text");
        go.transform.SetParent(box.transform, false);
        var t = go.AddComponent<TextMeshProUGUI>();
        var font = Font();
        if (font != null) t.font = font;
        t.fontSize = FontSize;
        t.color = TextColour;
        t.raycastTarget = false;
        t.richText = false;
        t.enableAutoSizing = false;
        t.textWrappingMode = TextWrappingModes.NoWrap;
        t.overflowMode = TextOverflowModes.Ellipsis;
        t.alignment = TextAlignmentOptions.MidlineLeft;
        t.text = text;
        float pad = FontSize * 0.6f;
        var size = t.GetPreferredValues(text, 4000, 0);
        rect.sizeDelta = new Vector2(Mathf.Min(size.x + 2 * pad, MaxWidth), FontSize * 1.9f);
        var tr = t.rectTransform;
        tr.anchorMin = Vector2.zero; tr.anchorMax = Vector2.one;
        tr.offsetMin = new Vector2(pad, 0); tr.offsetMax = new Vector2(-pad, 0);
        return box;
    }

    // The game's own face: the main menu's version line when there is one, else any of the game's texts.
    static TMP_FontAsset Font()
    {
        if (_font != null) return _font;
        try
        {
            _font = UnityEngine.Object.FindObjectOfType<MainMenuPanel>()?.versionText?.font;
            if (_font == null) _font = UnityEngine.Object.FindObjectOfType<TextMeshProUGUI>()?.font;
            if (_font == null) _font = TMP_Settings.defaultFontAsset;
        }
        catch { }
        return _font;
    }

    // Newest on top, at the top right.
    static void Layout()
    {
        float y = -Margin;
        for (int i = _shown.Count - 1; i >= 0; i--)
        {
            var rect = _shown[i].Box.GetComponent<RectTransform>();
            rect.anchoredPosition = new Vector2(-Margin, y);
            y -= rect.sizeDelta.y + Gap;
        }
    }
}
