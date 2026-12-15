using HarmonyLib;
using Il2Cpp;

namespace ModKit.Runtime;

/// <summary>
/// Scene order within a step (kit/SceneOrder.json, <see cref="SceneOrderKit"/>). Each time the game works out its
/// current step (<c>GameFlow.EvaluateCurrentStep</c>) it rebuilds the list of enabled fragments that are not done yet;
/// the map, the panels and the playtest driver read that list. Fragments that must wait are taken off it, so the
/// player can't open them yet. The game's counters are left alone: a waiting fragment still counts as enabled and not
/// done, so the step can't end without it. The list is filtered when the game announces the evaluation
/// (<c>GameFlowManager.OnCurrentStepEvaluatedInGameFlow</c>, before the panels redraw) and again after it.
/// "Blocks the end of the turn": the End Turn button is not shown, and ending the turn is refused, while such a
/// fragment waits (it can be enabled after the step's last fragment, by a change).
/// </summary>
static class SceneOrderBridge
{
    /// <summary>Fragments taken off the list since the step was last worked out (they still wait).</summary>
    static readonly HashSet<string> _off = new(StringComparer.Ordinal);
    static string _lastSaid = "";

    public static void Reset() => _off.Clear();

    public static void Filter()
    {
        if (Kit.SceneOrders.Count == 0) return;
        var list = GameFlow.EnabledNotDoneStoryFragments;
        if (list == null) return;
        var waiting = new List<string>();
        var war = new HashSet<string>(StringComparer.Ordinal);
        foreach (var f in list)
        {
            var n = Playtest.NameOf(f);
            waiting.Add(n);
            if (f.TryCast<WarFragmentData>() != null) war.Add(n);
        }
        foreach (var n in _off) if (!waiting.Contains(n)) waiting.Add(n);
        var held = SceneOrderKit.Held(waiting, Kit.SceneOrders, war.Contains);
        // Released ones come back when the step is worked out again (the game rebuilds the list from its fragments).
        _off.IntersectWith(held);
        for (int i = list.Count - 1; i >= 0; i--)
        {
            var n = Playtest.NameOf(list[i]);
            if (!held.Contains(n)) continue;
            list.RemoveAt(i);
            _off.Add(n);
        }
        var names = GameFlow.EnabledNotDoneStoryFragmentsNames;
        if (names != null) for (int i = names.Count - 1; i >= 0; i--) if (held.Contains(names[i])) names.RemoveAt(i);
        var said = string.Join(", ", held.OrderBy(x => x, StringComparer.Ordinal));
        if (said != _lastSaid) { _lastSaid = said; Plugin.Log.Msg(held.Count == 0 ? "Scene order: nothing waits." : $"Scene order: waiting: {said}."); }
    }

    /// <summary>The fragment that keeps the turn from ending, or null.</summary>
    public static string TurnEndBlocker()
    {
        if (Kit.SceneOrders.Count == 0) return null;
        var names = new List<string>(_off);
        var list = GameFlow.EnabledNotDoneStoryFragmentsNames;
        if (list != null) foreach (var n in list) names.Add(n);
        return SceneOrderKit.TurnEndBlocker(names, Kit.SceneOrders);
    }
}

[HarmonyPatch(typeof(GameFlow), nameof(GameFlow.EvaluateCurrentStep))]
static class SceneOrderOnEvaluate
{
    static void Prefix()
    {
        // A playtest remembers what was done before the step moves on (the game's done list is per step).
        if (Playtest.Armed) try { Playtest.NoteDone(); } catch { }
        using var _ = Perf.Time("SceneOrder");
        try { SceneOrderBridge.Reset(); } catch (Exception e) { Plugin.Log.Error("Scene order: " + e.Message); }
    }
    static void Postfix() { using var _ = Perf.Time("SceneOrder"); try { SceneOrderBridge.Filter(); } catch (Exception e) { Plugin.Log.Error("Scene order: " + e.Message); } }
}

[HarmonyPatch(typeof(GameFlowManager), "OnCurrentStepEvaluatedInGameFlow")]
static class SceneOrderOnAnnounce
{
    static void Prefix() { using var _ = Perf.Time("SceneOrder"); try { SceneOrderBridge.Filter(); } catch (Exception e) { Plugin.Log.Error("Scene order: " + e.Message); } }
}

[HarmonyPatch(typeof(GameFlowManager), "ShowEndTurnButton")]
static class SceneOrderEndTurnButton
{
    static bool Prefix()
    {
        try
        {
            var b = SceneOrderBridge.TurnEndBlocker();
            if (b == null) return true;
            Plugin.Log.Msg($"Scene order: the End Turn button waits for {b}.");
            return false;
        }
        catch (Exception e) { Plugin.Log.Error("Scene order: " + e.Message); return true; }
    }
}

[HarmonyPatch(typeof(GameFlowManager), nameof(GameFlowManager.EndTurn))]
static class SceneOrderEndTurn
{
    static bool Prefix()
    {
        try
        {
            var b = SceneOrderBridge.TurnEndBlocker();
            if (b == null) return true;
            Plugin.Log.Msg($"Scene order: the turn can't end yet; {b} waits.");
            return false;
        }
        catch (Exception e) { Plugin.Log.Error("Scene order: " + e.Message); return true; }
    }
}
