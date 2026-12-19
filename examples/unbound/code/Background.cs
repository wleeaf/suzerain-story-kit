// Run In Background: the game keeps running at full speed when it isn't the active window, and (muted) its sound is
// muted meanwhile. The original's BackgroundMuteController MonoBehaviour got OnApplicationFocus; here Game.FocusChanged
// says the same. Game.Focused is the window's real state, so this mod's own patch below (the game is always told it has
// the focus) doesn't hide it.
using HarmonyLib;
using UnityEngine;

static class Background
{
    static bool _mutedByUs;
    static float _volume = 1f;

    internal static void Start()
    {
        // The original set this once at start-up; Update keeps it set in case something turns it off.
        Application.runInBackground = true;
        if (Unbound.RunInBackground == BackgroundRunMode.muted) Game.FocusChanged += Mute;
        Unbound.Logger.Info($"Run In Background: the window is {(Game.Focused ? "" : "not ")}active, and the game sees it as {(Application.isFocused ? "active" : "not active")}.");
    }

    internal static void Update()
    {
        if (!Application.runInBackground) Application.runInBackground = true;
    }

    static void Mute(bool focused)
    {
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
    static void Postfix(ref bool __result) => __result = true;
}
