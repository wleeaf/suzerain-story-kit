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
///
/// The end of the turn. The game ends a step, and on the last step of a turn shows the end-turn button
/// (<c>GameFlowManager.ShowEndTurnButton</c>), only once every enabled story fragment of the step is done: it counts
/// them in <c>EvaluateCurrentStep</c>; reports don't count, and no fragment has a flag of its own that makes it
/// required or optional. A mod's fragments placed in the schedule are counted like the game's. The same rule is kept
/// here for the mod fragments the count misses (one enabled by a change after the step's last scene, say): while any
/// fragment a mod adds is enabled and not done (or held by an order), the button is not shown, is hidden again if it
/// was already up, and ending the turn is refused. Once the last of them is done, the button comes back. Every mod
/// fragment does this; the older per-scene "blocksTurnEnd" is no longer needed.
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

    static HashSet<string> _mine;
    static List<MergeRecord> _mineOf;
    /// <summary>The story fragments the loaded mods add (worked out again after each merge).</summary>
    static HashSet<string> Mine()
    {
        if (_mine == null || !ReferenceEquals(_mineOf, Plugin.LastMerge)) { _mine = SceneOrderKit.ModFragments(Plugin.LastMerge); _mineOf = Plugin.LastMerge; }
        return _mine;
    }

    /// <summary>The fragment that keeps the turn from ending, or null.</summary>
    public static string TurnEndBlocker()
    {
        var mine = Mine();
        if (mine.Count == 0) return null;
        var names = new List<string>(_off);
        var list = GameFlow.EnabledNotDoneStoryFragmentsNames;
        if (list != null) foreach (var n in list) names.Add(n);
        return SceneOrderKit.TurnEndBlocker(names, mine);
    }

    /// <summary>The turn and step where the end-turn button was kept back or hidden for a mod's fragment (it is shown
    /// again there when the last of them is done).</summary>
    static (int turn, int step) _heldAt = (-1, -1);
    static (int, int) Here => (GameFlow.CurrentTurnNo, GameFlow.CurrentStepNo);

    /// <summary>Whether the Continue panel would be the main map's end-turn button now: the last step of the turn, no
    /// scene playing, not on the war map (where the same panel ends a war phase).</summary>
    static bool EndTurnMoment()
    {
        var turn = GameFlow.CurrentTurn;
        if (turn == null || GameFlow.CurrentStepNo < turn.Steps.Count || VeinsRuntimeManager.IsDialogueActive) return false;
        var m = Managers.Instance;
        if (m?.WarFlowManager?.currentWarFragmentData != null && m.MapManager != null && m.MapManager.GetCurrentMapType() == MapConfiguration.MapType.War) return false;
        return true;
    }

    public static void Held(string blocker, string how)
    {
        if (_heldAt != Here) Plugin.Log.Msg($"Scene order: the end-turn button {how} at turn {Here.Item1} step {Here.Item2}; {blocker} waits.");
        _heldAt = Here;
    }

    /// <summary>The Continue panel is about to show: false keeps the end-turn button back while a mod's fragment waits.</summary>
    public static bool MayShowContinue()
    {
        if (Mine().Count == 0 || !EndTurnMoment()) return true;
        var b = TurnEndBlocker();
        if (b == null)
        {
            if (_heldAt == Here) Plugin.Log.Msg($"Scene order: the end-turn button is shown at turn {Here.Item1} step {Here.Item2}; no scene of a mod waits any more.");
            _heldAt = (-1, -1);
            return true;
        }
        Held(b, "is kept back");
        return false;
    }

    /// <summary>After each evaluation of the step: the end-turn button hidden again while a mod's fragment waits (one
    /// enabled after the button came up), and shown again once none waits.</summary>
    public static void AfterEvaluation()
    {
        if (Mine().Count == 0 || !EndTurnMoment()) return;
        var panel = UnityEngine.Object.FindObjectOfType<ContinueButtonPanel>();
        if (panel == null) return;
        var b = TurnEndBlocker();
        if (b != null) { if (panel.IsShowing()) { panel.Hide(); Held(b, "is hidden again"); } return; }
        if (_heldAt == Here && !panel.IsShowing()) panel.Show();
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
    static void Postfix()
    {
        using var _ = Perf.Time("SceneOrder");
        try { SceneOrderBridge.Filter(); } catch (Exception e) { Plugin.Log.Error("Scene order: " + e.Message); }
        try { SceneOrderBridge.AfterEvaluation(); } catch (Exception e) { Plugin.Log.Error("Scene order (end of the turn): " + e.Message); }
    }
}

[HarmonyPatch(typeof(GameFlowManager), "OnCurrentStepEvaluatedInGameFlow")]
static class SceneOrderOnAnnounce
{
    static void Prefix() { using var _ = Perf.Time("SceneOrder"); try { SceneOrderBridge.Filter(); } catch (Exception e) { Plugin.Log.Error("Scene order: " + e.Message); } }
}

/// <summary>The game shows its end-turn button through the Continue panel (GameFlowManager.ShowEndTurnButton is not
/// always called as a method of its own, so the panel is where it can be held, as the 3.1 Zille War's guard did).</summary>
[HarmonyPatch(typeof(ContinueButtonPanel), nameof(ContinueButtonPanel.Show))]
static class SceneOrderEndTurnButton
{
    static bool Prefix()
    {
        try { return SceneOrderBridge.MayShowContinue(); }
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
