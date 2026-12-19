using Il2CppInterop.Runtime;
using Il2CppInterop.Runtime.Injection;
using StoryKit;
using UnityEngine;

namespace ModKit.Runtime;

/// <summary>
/// The window behind StoryKit.Game (is it the active one) and StoryKit.Ui (notices drawn over the game).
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

    sealed class Shown { public string Text; public double Seconds; public float Until; }
    static readonly List<Shown> _pending = new(), _shown = new();
    static GameObject _view;
    static GUIStyle _style;
    static bool _viewFailed;

    public void Notice(string text, double seconds)
    {
        lock (_pending) _pending.Add(new Shown { Text = text, Seconds = seconds });
    }

    /// <summary>Every frame (CodeMods.Update): focus changes, and notices put on screen (Time and GameObjects belong
    /// to the main thread; a notice may come from any).</summary>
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
        lock (_pending)
        {
            if (_pending.Count == 0) return;
            float now = Time.unscaledTime;
            foreach (var n in _pending) { n.Until = now + (float)n.Seconds; lock (_shown) _shown.Add(n); }
            _pending.Clear();
        }
        if (_view == null && !_viewFailed) MakeView();
    }

    static void MakeView()
    {
        try
        {
            if (!ClassInjector.IsTypeRegisteredInIl2Cpp<StoryKitNoticeView>()) ClassInjector.RegisterTypeInIl2Cpp<StoryKitNoticeView>();
            _view = new GameObject("StoryKit notices");
            UnityEngine.Object.DontDestroyOnLoad(_view);
            _view.hideFlags = HideFlags.DontSave;
            _view.AddComponent(Il2CppType.Of<StoryKitNoticeView>());
        }
        catch (Exception e)
        {
            _viewFailed = true;
            Plugin.Log.Error("Story code: notices can't be shown (Ui.Notice): " + e.Message);
        }
    }

    // The game's IMGUI has no clipping or font setters (stripped), so a long line is cut by an estimate of how many
    // characters fit, and the text is IMGUI's built-in face.
    static string Fit(string text, float chars) => text.Length <= chars ? text : text.Substring(0, Math.Max(1, (int)chars - 1)) + "\u2026";

    /// <summary>From the view's OnGUI: the notices still due, newest on top, at the top right.</summary>
    internal static void Draw()
    {
        Shown[] list;
        lock (_shown)
        {
            float now = Time.unscaledTime;
            _shown.RemoveAll(n => n.Until <= now);
            if (_shown.Count == 0) return;
            list = _shown.AsEnumerable().Reverse().Take(4).ToArray();
        }
        float scale = Mathf.Max(1f, Screen.height / 1080f);
        if (_style == null)
        {
            // GUIStyle's copy constructor is stripped from the game, so GUI.skin.box can't be cloned: the default box
            // is drawn, and a label with its own style on it.
            _style = new GUIStyle { alignment = TextAnchor.MiddleLeft };
            _style.normal.textColor = Color.white;
        }
        _style.fontSize = Mathf.RoundToInt(16 * scale);
        float w = Mathf.Min(Screen.width - 40f, 560f * scale), h = 36f * scale, x = Screen.width - w - 20f * scale, y = 20f * scale;
        foreach (var n in list)
        {
            GUI.Box(new Rect(x, y, w, h), "");
            GUI.Label(new Rect(x + 10f * scale, y, w - 20f * scale, h), Fit(n.Text, (w - 20f * scale) / (_style.fontSize * 0.55f)), _style);
            y += h + 6f * scale;
        }
    }
}

/// <summary>Draws the kit's notices (IMGUI draws only from a MonoBehaviour's OnGUI).</summary>
public sealed class StoryKitNoticeView : MonoBehaviour
{
    public StoryKitNoticeView(IntPtr pointer) : base(pointer) { }

    static bool _failed;

    void OnGUI()
    {
        if (_failed) return;
        try { CodeScreen.Draw(); }
        catch (Exception e) { _failed = true; Plugin.Log.Error("Story code: notices can't be drawn: " + e.Message); }
    }
}
