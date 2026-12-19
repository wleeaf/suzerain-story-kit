// Fast Dialogue: text appears at once (no typewriter, no fade-in), and holding the skip key fast-forwards a
// conversation. The original's DialogueSkipper MonoBehaviour is this class's Update, called from Unbound.Update.
using HarmonyLib;
using Il2Cpp;
using Il2CppFebucci.UI;
using UnityEngine;

[HarmonyPatch(typeof(TypewriterByCharacter), nameof(TypewriterByCharacter.GetWaitAppearanceTimeOf))]
static class InstantTextPatch
{
    static bool _logged;

    // The typewriter asks how long to wait before each character: no time at all. The text animator's fade-ins are
    // switched off here too, as the text is about to show.
    static bool Prefix(ref float __result)
    {
        try
        {
            __result = 0f;
            TextAnimatorSettings.SetAppearancesActive(false);
            if (!_logged) { _logged = true; Unbound.Logger.Info("Fast Dialogue: text shows at once, fade-ins are off."); }
            return false;
        }
        catch (Exception e) { Unbound.Fail("Fast Dialogue", e); return true; }
    }
}

static class DialogueSkipper
{
    const float AdvanceInterval = 0.15f;         // the least time between two skipped lines
    const float ClickAnimationDuration = 0.05f;  // OnContinue waits twice this long (the Continue click animation)
    const float PanelSettleDelay = 0.25f;        // after a centre panel's hide animation; see below
    const float PendingContinueTimeout = 2f;     // a continue still pending by then had its coroutine killed

    static float _nextAdvance, _panelSettled, _pendingExpires;

    internal static void Update()
    {
        if (!Story.InGame || !VeinsRuntimeManager.IsDialogueActive) return;
        var panels = Panels.Instance;
        if (panels == null) return;

        // Panels that take over a conversation (decisions, budget meetings, decrees, assignments) stop "showing" as soon
        // as the player confirms, but apply the result only after their hide animation and one more frame. Advancing in
        // that window walks the conversation past its decision branch, and characters react to the choice the player
        // didn't make. Tracked even while the key is up, in case it is pressed mid-window.
        if (panels.isCenterPanelAnimationPlaying) { _panelSettled = Time.time + PanelSettleDelay; return; }

        if (!Keys.Held(Unbound.SkipKey)) return;
        if (Time.time < _nextAdvance || Time.time < _panelSettled) return;
        if (panels.IsAnyCenterPanelOtherThanConversationPanelShowing() || panels.IsAnyFollowUpTransitionInProgress()) return;

        // Narrations and the prologue/epilogue have their own handlers, which advance by themselves until there is a
        // choice to make, so there is nothing to skip there.
        var handler = panels.ConversationPanel?.conversationHandler;
        if (handler == null || !handler.IsInConversation() || handler.responsesAreShown) return;

        // Calling OnContinue again restarts its wait, so a pending one finishes first.
        if (handler.continueCoroutine != null && Time.time < _pendingExpires) return;

        Continue(handler);
        _nextAdvance = Time.time + AdvanceInterval;
        _pendingExpires = Time.time + PendingContinueTimeout;
        Counters.Add(Counters.Dialogue);
    }

    // The game's own OnContinue rather than VeinsRuntimeManager.Continue(): it checks for open panels before and after
    // its wait.
    static void Continue(ConversationHandler handler)
    {
        var click = handler.continueTextScale;
        if (click == null) { handler.OnContinue(); return; }
        // The coroutine reads the duration when it starts, so a shorter one is needed only for this call.
        float duration = click.duration;
        click.duration = Mathf.Min(duration, ClickAnimationDuration);
        try { handler.OnContinue(); }
        finally { click.duration = duration; }
    }
}
