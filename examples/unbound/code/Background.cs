// Run In Background: the game keeps running at full speed when it isn't the active window, and (muted) its sound is
// muted meanwhile. The original's BackgroundMuteController MonoBehaviour got OnApplicationFocus; here Update watches the
// window's real focus instead, read past this mod's own patch.
using HarmonyLib;
using UnityEngine;

static class Background
{
    /// <summary>Set while this mod reads the real focus, so AlwaysFocusedPatch lets the true answer through.</summary>
    internal static bool Bypass;
    static bool? _focused;
    static bool _mutedByUs;
    static float _volume = 1f;

    internal static void Start()
    {
        // The original set this once at start-up; Update keeps it set in case something turns it off.
        Application.runInBackground = true;
        Unbound.Logger.Info($"Run In Background: the window is {(RealFocus() ? "" : "not ")}active, and the game sees it as {(Application.isFocused ? "active" : "not active")}.");
    }

    /// <summary>Whether the game's window really is the active one.</summary>
    internal static bool RealFocus()
    {
        Bypass = true;
        try { return Application.isFocused; }
        finally { Bypass = false; }
    }

    internal static void Update()
    {
        if (!Application.runInBackground) Application.runInBackground = true;
        bool focused = RealFocus();
        if (_focused == focused) return;
        _focused = focused;
        if (Unbound.RunInBackground != BackgroundRunMode.muted) return;
        if (!focused && !_mutedByUs)
        {
            _volume = AudioListener.volume;
            AudioListener.volume = 0f;
            _mutedByUs = true;
        }
        else if (focused && _mutedByUs)
        {
            AudioListener.volume = _volume;
            _mutedByUs = false;
        }
    }
}

// The property the game's scripts read to see whether the player Alt-Tabbed away: always yes.
[HarmonyPatch(typeof(Application), nameof(Application.isFocused), MethodType.Getter)]
static class AlwaysFocusedPatch
{
    static void Postfix(ref bool __result)
    {
        if (!Background.Bypass) __result = true;
    }
}
