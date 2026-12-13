using System;
using System.Collections.Generic;
using HarmonyLib;
using Il2Cpp;

namespace ModKit.Runtime;

/// <summary>
/// "Start decision at once" (ForceStartDecision) run by a decision's own option. The game answers a decision in
/// DecisionPanel.OnFinishCoroutine: it runs the option (StoryFragments.Decide), then finishes and hides the panel's
/// current decision. ForceStartDecision has just made the forced decision the current one, so the answered decision is
/// never marked done (it comes back) and the forced one is marked done and hidden before the player sees it. The game's
/// own data never does this; a mod may. Here a decision forced while another is being answered waits until the panel
/// has finished with the first one, and then opens.
/// </summary>
static class ForcedDecisions
{
    // Set while DecisionPanel.OnFinishCoroutine runs. The option's instruction runs inside it (StoryFragments.Decide
    // hands it to the Lua runner, which may finish it a frame later), so the whole coroutine is the unsafe window.
    static float _finishingSince = -1;
    static readonly Queue<string> Pending = new();

    internal static void FinishBegins() => _finishingSince = UnityEngine.Time.realtimeSinceStartup;
    // A coroutine stopped half-way (the panel switched off) never reports its end; after a while the window closes.
    static bool Finishing => _finishingSince >= 0 && UnityEngine.Time.realtimeSinceStartup - _finishingSince < 15f;

    internal static bool Defer(string name)
    {
        if (!Finishing) { Plugin.Log.Msg($"Start decision at once: {name}"); return false; }
        Pending.Enqueue(name);
        Plugin.Log.Msg($"Start decision at once: {name}, when the decision being answered is finished");
        return true;
    }

    internal static void FinishEnds(DecisionPanel panel)
    {
        _finishingSince = -1;
        Release(panel);
    }

    /// <summary>Each frame: a forced decision left waiting (its coroutine never reported the end) is opened.</summary>
    internal static void Update()
    {
        if (Pending.Count > 0 && !Finishing) Release(null);
    }

    static void Release(DecisionPanel panel)
    {
        if (Pending.Count == 0) return;
        if (panel == null) panel = UnityEngine.Object.FindObjectOfType<DecisionPanel>();
        if (panel == null) { Plugin.Log.Warning($"Start decision at once: no decision panel; {string.Join(", ", Pending)} not started."); Pending.Clear(); return; }
        // One at a time: a decision forced by the forced decision waits for that one in turn.
        var name = Pending.Dequeue();
        try { panel.ForceStartDecision(name); }
        catch (Exception e) { Plugin.Log.Error($"Start decision at once: {name} could not be opened: {e.Message}"); }
    }
}

[HarmonyPatch(typeof(DecisionPanel), nameof(DecisionPanel.ForceStartDecision))]
static class ForcedStart
{
    static bool Prefix(string decisionNameInDatabase) => !ForcedDecisions.Defer(decisionNameInDatabase);
}

// The coroutine itself marks the window: DecisionPanel.OnFinish is small enough to be inlined into its callers.
[HarmonyPatch(typeof(DecisionPanel._OnFinishCoroutine_d__24), nameof(DecisionPanel._OnFinishCoroutine_d__24.MoveNext))]
static class ForcedFinish
{
    static void Prefix(DecisionPanel._OnFinishCoroutine_d__24 __instance)
    {
        if (__instance.__1__state == 0) ForcedDecisions.FinishBegins();
    }

    static void Postfix(DecisionPanel._OnFinishCoroutine_d__24 __instance, bool __result)
    {
        if (__result) return;
        try { ForcedDecisions.FinishEnds(__instance.__4__this); }
        catch (Exception e) { Plugin.Log.Error("Start decision at once: " + e.Message); }
    }
}
