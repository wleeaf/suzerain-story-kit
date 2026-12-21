using HarmonyLib;
using Il2Cpp;
using StoryKit;

namespace ModKit.Runtime;

/// <summary>
/// Where the game tells the Story Kit API's events (StoryKit.Story): put in only when a story mod has code
/// (Plugin.PatchKit). Each hook is a few lines; what the events mean is documented in api/Story.cs.
/// </summary>
static class CodeHooks
{
    internal static bool Active;
    static bool _newGame, _loaded, _created;
    static (int turn, int step) _last = (-1, -1);

    /// <summary>A campaign was made (CreateNewCampaign), or a save (LoadSaveFile) or the last checkpoint loaded. A new campaign loads its own new
    /// file right after it is made (see NewGameStart): that load is still the new game.</summary>
    internal static void Started(bool loaded)
    {
        GameBridge.Playing = true;
        Saved.Forget();
        _last = (-1, -1);
        if (!loaded) { _newGame = _created = true; _loaded = false; return; }
        if (_created) { _created = false; return; }
        _loaded = true; _newGame = false;
    }

    internal static void MainMenu() { GameBridge.Playing = false; Saved.Forget(); _newGame = _loaded = _created = false; _last = (-1, -1); }

    /// <summary>Before the game evaluates the current step: the first of a game fires NewGame or GameLoaded, the first
    /// of a turn TurnStarted, the first of a step StepStarted; every one StepEvaluating.</summary>
    internal static void BeforeEvaluate()
    {
        if (!Active || !GameBridge.Playing) return;
        _created = false;
        GameBridge.Install();
        var here = (GameFlow.CurrentTurnNo, GameFlow.CurrentStepNo);
        bool wasLoaded = _loaded;
        if (_newGame) { _newGame = false; Story.FireNewGame(); }
        if (_loaded) { _loaded = false; Story.FireGameLoaded(); }
        if (here != _last)
        {
            // A loaded game's turn began before the save: only a turn the player moves into starts here.
            if (here.Item1 != _last.turn && !wasLoaded) Story.FireTurnStarted(here.Item1);
            _last = here;
            Story.FireStepStarted();
        }
        Story.FireStepEvaluating();
    }

    internal static void TurnEnding()
    {
        if (!Active || !GameBridge.Playing) return;
        Story.FireTurnEnded(GameFlow.CurrentTurnNo);
    }

    internal static void FragmentFinished(StoryFragmentData f)
    {
        if (!Active || f == null) return;
        var name = f.TryCast<DecisionData>()?.NameInDatabase ?? f.TryCast<ConversationData>()?.NameInDatabase ?? f.TryCast<BillData>()?.NameInDatabase
            ?? f.TryCast<NarrationData>()?.NameInDatabase ?? f.TryCast<WarFragmentData>()?.NameInDatabase;
        if (name != null) Story.FireFragmentFinished(name);
    }

    internal static Decision DecisionOf(DecisionData data, DecisionProperties.DecisionOption chosen)
    {
        var options = new List<StoryKit.DecisionOption>();
        StoryKit.DecisionOption picked = null;
        var props = data?.DecisionProperties;
        if (props?.Options != null)
            for (int i = 0; i < props.Options.Count; i++)
            {
                var o = props.Options[i];
                var opt = new StoryKit.DecisionOption(i, o?.Text, o?.Condition, o?.Instruction);
                options.Add(opt);
                if (chosen != null && o != null && o.Pointer == chosen.Pointer) picked = opt;
            }
        // An option the panel made up (not in the data): matched by its text.
        if (chosen != null && picked == null)
        {
            picked = options.FirstOrDefault(o => o.Text == chosen.Text) ?? new StoryKit.DecisionOption(-1, chosen.Text, chosen.Condition, chosen.Instruction);
        }
        return new Decision(data?.NameInDatabase, props?.Title, options, picked);
    }

    // A conversation line the game moves past by itself: with its Skip Read Text option on, ConversationHandler's
    // OnConversationLine calls OnContinue itself for a line read before (it is the only place OnContinue is called
    // from inside a line; a player's Continue comes from the button, between lines). So OnContinue while a line is
    // being handled marks that line. Narrations and the prologue call their OnContinue from the line too, but for every
    // line (they move on after the reading time), so theirs isn't marked.
    internal static bool InLine, AutoAdvanced;

    internal static void Line(DialogueLine line, string kind)
    {
        bool auto = kind == "conversation" && AutoAdvanced;
        if (!Active || !Story.WantsLines) return;
        string text = line.Text;
        try { text = StringExtensions.ToVariableFormatted(text); } catch { }
        var (speaker, shown) = SpeakerOf(line.Speaker);
        Story.FireLineShown(new Line(speaker, shown, text, line.IsPlayerLine, line.NodeId, kind, auto));
    }

    static readonly Dictionary<string, (string, string)> Speakers = new(StringComparer.Ordinal);

    /// <summary>A line's speaker (an entity id in the game's data) as its name in the data and its name on screen.</summary>
    static (string name, string shown) SpeakerOf(string id)
    {
        if (string.IsNullOrEmpty(id)) return ("", "");
        if (Speakers.TryGetValue(id, out var known)) return known;
        (string, string) r = (id, "");
        try
        {
            var ch = VeinsRuntimeManager.Entities?.GetById(id)?.TryCast<CharacterData>();
            if (ch != null) r = (ch.NameInDatabase ?? id, ch.CharacterName ?? "");
        }
        catch { }
        Speakers[id] = r;
        return r;
    }
}

[HarmonyPatch(typeof(PersistenceManager), nameof(PersistenceManager.CreateNewCampaign))]
static class CodeOnNewCampaign { static void Postfix() { try { CodeHooks.Started(false); } catch (Exception e) { Plugin.Log.Error("Story code: " + e.Message); } } }

[HarmonyPatch(typeof(PersistenceManager), nameof(PersistenceManager.LoadSaveFile))]
static class CodeOnLoad { static void Postfix() { try { CodeHooks.Started(true); } catch (Exception e) { Plugin.Log.Error("Story code: " + e.Message); } } }

/// <summary>The escape menu's Load Last Checkpoint puts an earlier point of the game back without LoadSaveFile: to a
/// mod it is a load like any other (its saved data and everything it keeps in memory must go back too).</summary>
[HarmonyPatch(typeof(PersistenceManager), nameof(PersistenceManager.LoadLastCheckpoint))]
static class CodeOnLoadCheckpoint { static void Postfix() { try { CodeHooks.Started(true); } catch (Exception e) { Plugin.Log.Error("Story code: " + e.Message); } } }

[HarmonyPatch(typeof(MainMenuPanel), nameof(MainMenuPanel.Show))]
static class CodeOnMainMenu { static void Postfix() => CodeHooks.MainMenu(); }

[HarmonyPatch(typeof(GameFlow), nameof(GameFlow.EvaluateCurrentStep))]
static class CodeOnEvaluate { static void Prefix() { try { CodeHooks.BeforeEvaluate(); } catch (Exception e) { Plugin.Log.Error("Story code: " + e); } } }

[HarmonyPatch(typeof(GameFlow), nameof(GameFlow.AdvanceTurn))]
static class CodeOnAdvanceTurn { static void Prefix() { try { CodeHooks.TurnEnding(); } catch (Exception e) { Plugin.Log.Error("Story code: " + e.Message); } } }

[HarmonyPatch(typeof(GameFlowManager), nameof(GameFlowManager.FinishStoryFragment))]
static class CodeOnFragment { static void Postfix(StoryFragmentData storyFragment) { try { CodeHooks.FragmentFinished(storyFragment); } catch (Exception e) { Plugin.Log.Error("Story code: " + e.Message); } } }

[HarmonyPatch(typeof(GameFlowManager), nameof(GameFlowManager.FinishStoryFragmentDuringWar))]
static class CodeOnFragmentWar { static void Postfix(StoryFragmentData storyFragment) { try { CodeHooks.FragmentFinished(storyFragment); } catch (Exception e) { Plugin.Log.Error("Story code: " + e.Message); } } }

[HarmonyPatch(typeof(DecisionPanel), nameof(DecisionPanel.Setup))]
static class CodeOnDecisionShown
{
    static void Postfix(DecisionData decisionData)
    {
        if (!CodeHooks.Active) return;
        try { Story.FireDecisionShown(CodeHooks.DecisionOf(decisionData, null)); } catch (Exception e) { Plugin.Log.Error("Story code: " + e.Message); }
    }
}

// The option's instruction runs inside the coroutine; its first step is before that, with the chosen option at hand.
[HarmonyPatch(typeof(DecisionPanel._OnFinishCoroutine_d__24), nameof(DecisionPanel._OnFinishCoroutine_d__24.MoveNext))]
static class CodeOnDecisionFinished
{
    static void Prefix(DecisionPanel._OnFinishCoroutine_d__24 __instance)
    {
        if (!CodeHooks.Active || __instance.__1__state != 0) return;
        try { Story.FireDecisionFinished(CodeHooks.DecisionOf(__instance.__4__this?.currentDecisionData, __instance.decisionOption)); }
        catch (Exception e) { Plugin.Log.Error("Story code: " + e.Message); }
    }
}

[HarmonyPatch(typeof(BillPanel._OnFinishCoroutine_d__24), nameof(BillPanel._OnFinishCoroutine_d__24.MoveNext))]
static class CodeOnBillFinished
{
    static void Prefix(BillPanel._OnFinishCoroutine_d__24 __instance)
    {
        if (!CodeHooks.Active || __instance.__1__state != 0) return;
        try
        {
            var data = __instance.__4__this?.currentBillData;
            Story.FireBillFinished(new Bill(data?.NameInDatabase, data?.BillProperties?.Title, __instance.isSigned));
        }
        catch (Exception e) { Plugin.Log.Error("Story code: " + e.Message); }
    }
}

[HarmonyPatch(typeof(ConversationHandler), nameof(ConversationHandler.OnConversationLine))]
static class CodeLine1
{
    static void Prefix() { CodeHooks.InLine = true; CodeHooks.AutoAdvanced = false; }
    static void Postfix(DialogueLine line)
    {
        CodeHooks.InLine = false;
        try { CodeHooks.Line(line, "conversation"); } catch (Exception e) { Plugin.Log.Error("Story code: " + e.Message); }
    }
}
[HarmonyPatch(typeof(ConversationHandler), nameof(ConversationHandler.OnContinue))]
static class CodeLineContinue { static void Prefix() { if (CodeHooks.InLine) CodeHooks.AutoAdvanced = true; } }
[HarmonyPatch(typeof(NarrationConversationHandler), nameof(NarrationConversationHandler.OnConversationLine))]
static class CodeLine2 { static void Postfix(DialogueLine line) { try { CodeHooks.Line(line, "narration"); } catch (Exception e) { Plugin.Log.Error("Story code: " + e.Message); } } }
[HarmonyPatch(typeof(PrologueEpilogueConversationHandler), nameof(PrologueEpilogueConversationHandler.OnConversationLine))]
static class CodeLine3 { static void Postfix(DialogueLine line) { try { CodeHooks.Line(line, "prologue"); } catch (Exception e) { Plugin.Log.Error("Story code: " + e.Message); } } }
