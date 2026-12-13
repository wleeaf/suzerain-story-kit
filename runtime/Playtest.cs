using System.Text.Json;
using HarmonyLib;
using Il2Cpp;
using UnityEngine;

namespace ModKit.Runtime;

/// <summary>
/// Unattended playtest, armed only by StoryMods/.playtest.json (deleted when read, so it runs once):
/// starts a new campaign of the given story pack and plays it - continues dialogue, picks choices, signs bills, takes
/// decisions, opens the next story fragment - until the target fragment is done or time runs out. Every line and choice
/// goes to StoryMods/playtest/transcript.txt, screenshots to StoryMods/playtest/shots. Normal play never touches it:
/// without a fresh flag file (written in the last hour) nothing here runs and its Harmony patches are not even applied.
/// {"pack": "StoryPack_Rizia", "target": "ModKitTest_Hello", "maxMinutes": 15, "seed": 0, "campaign": "ModKit Playtest"}
/// </summary>
public static class Playtest
{
    public static bool Armed;
    /// <summary>A flag file older than this is a leftover (or came out of someone's zip), not a playtest request.</summary>
    static readonly TimeSpan MaxFlagAge = TimeSpan.FromHours(1);
    static readonly System.Text.RegularExpressions.RegexOptions Rx =
        System.Text.RegularExpressions.RegexOptions.IgnoreCase | System.Text.RegularExpressions.RegexOptions.CultureInvariant;
    static string _pack = "StoryPack_Rizia", _target, _current, _campaign = "ModKit Playtest", _dir;
    static int _seed, _choice, _stage, _idle, _shot;
    static float _at, _deadline;
    static StreamWriter _tx;
    static MonoBehaviour _handler;
    static List<Choice> _choices;
    static readonly Dictionary<string, int> _opened = new();
    static bool _inTarget;
    static List<string> _targets = new();

    public static void Arm(string modsDir)
    {
        if (modsDir == null) return;
        var flag = Path.Combine(modsDir, ".playtest.json");
        if (!File.Exists(flag)) return;
        try
        {
            var age = DateTime.UtcNow - File.GetLastWriteTimeUtc(flag);
            if (age > MaxFlagAge || age < -MaxFlagAge)
            {
                Plugin.Log.Warning($"Playtest flag {flag} is {age.TotalHours:0.#} hours old; ignored and deleted. Write it just before starting the game.");
                File.Delete(flag);
                return;
            }
            using (var doc = JsonDocument.Parse(File.ReadAllText(flag)))
            {
                var r = doc.RootElement;
                if (r.TryGetProperty("pack", out var p)) _pack = p.GetString();
                // "target": one story fragment, or several separated by commas; the run ends when all are done.
                if (r.TryGetProperty("target", out var t)) _target = t.GetString();
                _targets = (_target ?? "").Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries).ToList();
                if (r.TryGetProperty("campaign", out var c)) _campaign = c.GetString();
                if (r.TryGetProperty("seed", out var s)) _seed = s.GetInt32();
                _deadline = 60f * (r.TryGetProperty("maxMinutes", out var m) ? m.GetSingle() : 15f);
            }
            File.Delete(flag);
            _dir = Path.Combine(modsDir, "playtest");
            // Clear only what a playtest writes: never a whole folder that might hold someone's files.
            var shots = Path.Combine(_dir, "shots");
            if (Directory.Exists(shots)) foreach (var f in Directory.GetFiles(shots, "*.png")) File.Delete(f);
            Directory.CreateDirectory(shots);
            _tx = new StreamWriter(Path.Combine(_dir, "transcript.txt")) { AutoFlush = true };
            Armed = true;
            Say(FormattableString.Invariant($"Playtest armed: pack {_pack}, target {_target ?? "(none)"}, seed {_seed}, {_deadline / 60:0} min"));
        }
        catch (Exception e) { Plugin.Log.Error("Playtest config unreadable: " + e.Message); }
    }

    static void Say(string s)
    {
        Plugin.Log.Msg("[Playtest] " + s);
        try { _tx?.WriteLine(s); } catch { }
    }

    static void Stop(string why)
    {
        Armed = false;
        Shot("end");
        Say("Playtest finished: " + why);
        try { _tx?.Dispose(); } catch { }
        _tx = null;
    }

    public static void Shot(string name)
    {
        if (_dir == null) return;
        try { ScreenCapture.CaptureScreenshot(Path.Combine(_dir, "shots", $"{++_shot:D3}_{name}.png")); }
        catch (Exception e) { Plugin.Log.Warning("[Playtest] screenshot failed: " + e.Message); }
    }

    // Called by the handler patches.
    public static void OnLine(MonoBehaviour handler, DialogueLine line)
    {
        if (!Armed || line == null) return;
        try { Line(handler, line); }
        catch (Exception e) { Plugin.Log.Warning("[Playtest] line: " + e.Message); }
    }

    static void Line(MonoBehaviour handler, DialogueLine line)
    {
        _handler = handler;
        _lastLineAt = Time.realtimeSinceStartup;
        if (_chosen != null) { _choices = null; _chosen = null; _retries = 0; }
        var who = line.IsPlayerLine ? "YOU" : ConversationHandler.ResolveSpeaker(line.Speaker)?.CharacterProperties?.CharacterName ?? line.Speaker;
        Say($"  {who}: {line.Text}");
        if (_inTarget) Shot("line");
    }

    public static void OnChoices(MonoBehaviour handler, Il2CppSystem.Collections.Generic.List<Choice> choices)
    {
        if (!Armed || choices == null) return;
        try { Choices(handler, choices); }
        catch (Exception e) { Plugin.Log.Warning("[Playtest] choices: " + e.Message); }
    }

    static void Choices(MonoBehaviour handler, Il2CppSystem.Collections.Generic.List<Choice> choices)
    {
        _handler = handler;
        _lastLineAt = Time.realtimeSinceStartup;
        _chosen = null; _retries = 0;
        _choices = new List<Choice>();
        foreach (var c in choices) if (c != null) _choices.Add(c);
        for (int i = 0; i < _choices.Count; i++) Say($"    [{i + 1}] {_choices[i].MenuText}");
        if (_inTarget) Shot("choices");
    }

    public static void Update()
    {
        if (!Armed) return;
        float now = Time.realtimeSinceStartup;
        try
        {
            if (now > _deadline + _startTime && _stage >= 10) { Stop("time limit"); return; }
            if (now < _at) return;
            Step(now);
        }
        catch (Exception e)
        {
            _at = now + 2;
            if (++_failures > 200) { Armed = false; Plugin.Log.Error("[Playtest] stopped after repeated failures: " + e.Message); return; }
            Say("step failed: " + e.Message);
        }
    }

    static float _startTime;
    static int _failures;

    static T Find<T>() where T : UnityEngine.Object =>
        Resources.FindObjectsOfTypeAll<T>().FirstOrDefault(o => (o as Component)?.gameObject.scene.IsValid() ?? true);

    static void Step(float now)
    {
        switch (_stage)
        {
            case 0:   // main menu up and settled
            {
                var menu = UnityEngine.Object.FindObjectOfType<MainMenuPanel>();
                if (menu == null || !menu.IsShowing()) { _at = now + 2; return; }
                _stage = 1; _at = now + 10; return;
            }
            case 1:
            {
                var menu = UnityEngine.Object.FindObjectOfType<MainMenuPanel>();
                if (menu == null) { _stage = 0; _at = now + 2; return; }
                Shot("menu");
                menu.OnNewGameClick();
                _stage = 2; _at = now + 4; return;
            }
            case 2:
            {
                var sel = UnityEngine.Object.FindObjectOfType<StorySelectionPanel>();
                StoryPackDetails details = null;
                foreach (var d in EntityDataManager.StoryPackDetails)
                    if (StoryPackManager.GetDefinitionOfDetails(d.NameInDatabase)?.NameInDatabase == _pack) details = d;
                if (sel == null || details == null) { Stop($"story selection {(sel == null ? "did not open" : "has no " + _pack)}"); return; }
                sel.SelectStoryPack(details);
                sel.OnSkipPrologueValueChanged(true);
                _stage = 3; _at = now + 3; return;
            }
            case 3:
            {
                var sel = UnityEngine.Object.FindObjectOfType<StorySelectionPanel>();
                if (sel == null) { Stop("story selection closed before starting"); return; }
                Shot("selection");
                sel.OnButtonClick();
                _stage = 4; _at = now + 4; return;
            }
            case 4:
            {
                var ncp = UnityEngine.Object.FindObjectOfType<NewGameConfirmationPanel>();
                Shot("after_start");
                if (ncp == null || !ncp.IsShowing()) { Say("no campaign name panel; going on: " + State()); }
                else { if (ncp.inputField != null) ncp.inputField.text = _campaign; ncp.OnDoneButtonClick(); Say($"New campaign '{_campaign}'"); }
                _stage = 10; _startTime = now; _at = now + 15; return;
            }
            default:
                Play(now);
                return;
        }
    }

    static void Play(float now)
    {
        _at = now + 1.2f;
        // The game marks a fragment done before its last lines play, so also wait for the dialogue to close.
        if (_targets.Count > 0 && GameFlow.DoneStoryFragmentsNames != null && _targets.All(t => GameFlow.DoneStoryFragmentsNames.Contains(t))
            && !VeinsRuntimeManager.IsDialogueActive && _choices == null)
        { Stop($"target {string.Join(", ", _targets)} done"); return; }

        // 0. Confirmation dialogs ("Are you sure?", notices). Never buys, signs in or rates anything.
        var conf = Find<ConfirmationPanel>();
        if (conf != null && conf.IsShowing() && !conf.IsClosing())
        {
            var buttons = new[] { conf.button_1, conf.button_2, conf.button_3 };
            var labels = new[] { conf.buttonText_1, conf.buttonText_2, conf.buttonText_3 };
            var live = Enumerable.Range(0, 3).Where(i => buttons[i] != null && buttons[i].gameObject.activeInHierarchy && buttons[i].interactable).ToList();
            string L(int i) => labels[i]?.text ?? "";
            bool Risky(int i) => System.Text.RegularExpressions.Regex.IsMatch(L(i), "buy|purchase|store|shop|sign in|log ?in|account|rate|review|ticket|watch|ad\\b", Rx);
            bool Yes(int i) => System.Text.RegularExpressions.Regex.IsMatch(L(i), "^(yes|ok|okay|continue|confirm|start|done|proceed|accept)", Rx);
            int pick = live.Where(i => Yes(i) && !Risky(i)).DefaultIfEmpty(-1).First();
            if (pick < 0) pick = live.Where(i => !Risky(i)).DefaultIfEmpty(-1).Last();
            Say($"Confirmation \"{conf.mainText?.text}\" [{string.Join(" | ", live.Select(L))}] -> {(pick >= 0 ? L(pick) : "close")}");
            if (pick >= 0) buttons[pick].onClick.Invoke(); else conf.closeButton?.onClick.Invoke();
            _at = now + 3; _idle = 0; return;
        }

        // Setup panels the story opens in the middle of a conversation.
        var cust = Find<CharacterCustomizationPanel>();
        if (cust != null && cust.IsShowing() && !cust.IsFollowUpTransitionInProgress())
        {
            Shot("customization");
            Say("Character customization: randomize, finish");
            cust.OnRandomize(); cust.OnFinish();
            _at = now + 4; _idle = 0; return;
        }
        var paged = Find<PagedDecisionPanel>();
        if (paged != null && paged.IsShowing() && !paged.IsFollowUpTransitionInProgress())
        {
            if (paged.IsFinishButtonInteractable()) { Shot("paged_decision"); Say("Paged decision: finish with the default picks"); paged.OnFinish(); _pagedTurns = 0; }
            else if (_pagedTurns++ < 30) paged.IncrementPageIndex(1);
            else { Say("Paged decision: finish stays disabled"); _pagedTurns = 0; }
            _at = now + 2; _idle = 0; return;
        }

        // 1. Dialogue: answer a choice, or continue.
        if (_choices != null && _choices.Count > 0 && _handler != null)
        {
            // The game ignores a response while another panel is still closing, so keep clicking until the story moves.
            if (_chosen == null)
            {
                int n = (_seed + _choice++) % _choices.Count;
                _chosen = _choices[n];
                Say($"  -> chose [{n + 1}] {_chosen.MenuText}");
            }
            else if (now - _chosenAt < 2) return;
            else if (++_retries > 20) { Say("  (the game does not take the response)"); _choices = null; _chosen = null; return; }
            _chosenAt = now;
            // The menu becomes clickable only once the handler shows its pending responses, which can need a continue.
            var ch = _handler.TryCast<ConversationHandler>();
            bool shown = ch == null || ch.responsesAreShown;
            if (_retries > 1) Say($"    (attempt {_retries}: responses shown {shown})");
            if (shown) Respond(_handler, _chosen); else Continue(_handler);
            _idle = 0; return;
        }
        if (VeinsRuntimeManager.IsDialogueActive && _handler != null)
        {
            // OnContinue restarts the game's continue coroutine, so calling it every frame would never let it finish.
            if (now - _lastLineAt > 20 && now - _stallShotAt > 20)
            {
                _stallShotAt = now;
                Shot("stall");
                Say($"No new line for {now - _lastLineAt:0} s: {State()}");
            }
            Continue(_handler); _at = now + 0.8f; _idle = 0; return;
        }
        if (_inTarget) { _inTarget = false; Say($"== end of {_current}"); }

        // 2. Panels that wait for the player.
        var bill = Find<BillPanel>();
        if (bill != null && bill.IsShowing())
        {
            bool sign = (_seed + _choice++) % 3 != 2;
            Say($"Bill: {(sign ? "sign" : "veto")}");
            if (sign) bill.SignBill(); else bill.VetoBill();
            _at = now + 8; _idle = 0; return;
        }
        var dec = Find<DecisionPanel>();
        if (dec != null && dec.IsShowing())
        {
            var opts = UnityEngine.Object.FindObjectsOfType<TemplateDecisionOptionButton>().Where(b => b.gameObject.activeInHierarchy).ToArray();
            if (opts.Length > 0)
            {
                int n = (_seed + _choice++) % opts.Length;
                Say($"Decision: option {n + 1}/{opts.Length}");
                opts[n].OnClick();
                _at = now + 6; _idle = 0; return;
            }
        }

        // Setup screens before the story: the parallel-story archetype choice.
        var arch = Find<ArchetypeSelectionPanel>();
        if (arch != null && arch.IsShowing())
        {
            var slots = arch.GetInstantiatedArchetypeSlots();
            var real = new List<TemplateArchetypeSlot>();
            if (slots != null) foreach (var sl in slots) if (sl != null && sl.ArchetypeData != null && sl.gameObject.activeInHierarchy) real.Add(sl);
            if (real.Count > 0)
            {
                var sl = real[(_seed + _choice++) % real.Count];
                Say($"Archetype: {sl.title?.text}");
                sl.OnSelectArchetypeButtonClick();   // asks "Are you sure?"; the confirmation handler answers
            }
            _at = now + 4; _idle = 0; return;
        }

        // The prologue-skip screen: keep its default picks and confirm.
        var skip = Find<SkipProloguePanel>();
        if (skip != null && skip.IsShowing())
        {
            Shot("skip_prologue");
            Say("Skip prologue: confirm the default choices");
            skip.OnConfirmClick();
            _at = now + 5; _idle = 0; return;
        }

        // 3. Open the next story fragment (the target first).
        var gfm = UnityEngine.Object.FindObjectOfType<GameFlowManager>();
        var frs = gfm?.GetEnabledNotDoneStoryFragments();
        if (frs != null && frs.Count > 0)
        {
            var names = new List<(string name, StoryFragmentData f)>();
            foreach (var f in frs) names.Add((NameOf(f), f));
            var pick = names.FirstOrDefault(x => _targets.Contains(x.name));
            if (pick.f == null) pick = names.OrderBy(x => _opened.GetValueOrDefault(x.name)).First();
            if (_opened.GetValueOrDefault(pick.name) >= 3) { Idle(gfm, $"{pick.name} would not open"); return; }
            _opened[pick.name] = _opened.GetValueOrDefault(pick.name) + 1;
            Say($"== open {pick.name} (turn {GameFlow.CurrentTurnNo}, step {GameFlow.CurrentStepNo}; enabled: {string.Join(", ", names.Select(x => x.name))})");
            _inTarget = _targets.Contains(pick.name);
            _current = pick.name;
            if (!Open(pick.f, pick.name)) Say($"   cannot open {pick.name} automatically");
            _at = now + 5; _idle = 0; return;
        }
        Idle(gfm, "nothing enabled");
    }

    static int _idleRounds;
    static float _lastLineAt, _stallShotAt;
    static int _pagedTurns, _retries;
    static Choice _chosen;
    static float _chosenAt;

    static void Idle(GameFlowManager gfm, string why)
    {
        if (++_idle < 6) return;
        _idle = 0;
        var turn = GameFlow.CurrentTurn;
        bool lastStep = turn != null && GameFlow.CurrentStepNo >= turn.Steps.Count;
        if (gfm != null && lastStep)
        {
            Say($"End turn {GameFlow.CurrentTurnNo} ({why})");
            gfm.EndTurn();
            _at = Time.realtimeSinceStartup + 12;
            return;
        }
        Say($"Waiting ({why}): {State()}");
        if (_idleRounds++ % 3 == 0) Shot("idle");
    }

    /// <summary>What is on screen: scene, flow position, and the UI panels that report showing.</summary>
    static string State()
    {
        var showing = new List<string>();
        foreach (var mb in UnityEngine.Object.FindObjectsOfType<MonoBehaviour>())
        {
            var panel = mb.TryCast<IUIPanel>();
            if (panel == null) continue;
            try { if (panel.IsShowing()) showing.Add(mb.GetIl2CppType().Name); } catch { }
        }
        var scene = UnityEngine.SceneManagement.SceneManager.GetActiveScene().name;
        return $"scene {scene}, turn {GameFlow.CurrentTurnNo} step {GameFlow.CurrentStepNo}, dialogue {VeinsRuntimeManager.IsDialogueActive}, panels [{string.Join(", ", showing.Distinct())}]";
    }

    static bool Open(StoryFragmentData f, string name)
    {
        if (f.TryCast<ConversationData>() != null) { Find<ConversationPanel>()?.ForceStartConversation(name); return true; }
        if (f.TryCast<DecisionData>() != null) { Find<DecisionPanel>()?.ForceStartDecision(name); return true; }
        if (f.TryCast<BillData>() != null) { Find<BillPanel>()?.ForceStartBill(name); return true; }
        return false;
    }

    public static string NameOf(StoryFragmentData f) =>
        f?.TryCast<ConversationData>()?.NameInDatabase ?? f?.TryCast<DecisionData>()?.NameInDatabase ??
        f?.TryCast<BillData>()?.NameInDatabase ?? f?.TryCast<NarrationData>()?.NameInDatabase ??
        f?.TryCast<WarFragmentData>()?.NameInDatabase ?? "?";

    static void Respond(MonoBehaviour h, Choice c)
    {
        if (h.TryCast<ConversationHandler>() is { } a) a.OnResponseClick(c);
        else if (h.TryCast<PrologueEpilogueConversationHandler>() is { } b) b.OnResponseClick(c);
        else if (h.TryCast<NarrationConversationHandler>() is { } n) n.OnResponseClick(c);
    }

    static void Continue(MonoBehaviour h)
    {
        if (h.TryCast<ConversationHandler>() is { } a) a.OnContinue();
        else if (h.TryCast<PrologueEpilogueConversationHandler>() is { } b) b.OnContinue();
        else if (h.TryCast<NarrationConversationHandler>() is { } n) n.OnContinue();
    }
}

[HarmonyPatch(typeof(ConversationHandler), nameof(ConversationHandler.OnConversationLine))]
static class PtLine1 { static void Postfix(ConversationHandler __instance, DialogueLine line) => Playtest.OnLine(__instance, line); }
[HarmonyPatch(typeof(PrologueEpilogueConversationHandler), nameof(PrologueEpilogueConversationHandler.OnConversationLine))]
static class PtLine2 { static void Postfix(PrologueEpilogueConversationHandler __instance, DialogueLine line) => Playtest.OnLine(__instance, line); }
[HarmonyPatch(typeof(NarrationConversationHandler), nameof(NarrationConversationHandler.OnConversationLine))]
static class PtLine3 { static void Postfix(NarrationConversationHandler __instance, DialogueLine line) => Playtest.OnLine(__instance, line); }
[HarmonyPatch(typeof(ConversationHandler), nameof(ConversationHandler.OnConversationResponseMenu))]
static class PtChoice1 { static void Postfix(ConversationHandler __instance, Il2CppSystem.Collections.Generic.List<Choice> responses) => Playtest.OnChoices(__instance, responses); }
[HarmonyPatch(typeof(PrologueEpilogueConversationHandler), nameof(PrologueEpilogueConversationHandler.OnConversationResponseMenu))]
static class PtChoice2 { static void Postfix(PrologueEpilogueConversationHandler __instance, Il2CppSystem.Collections.Generic.List<Choice> responses) => Playtest.OnChoices(__instance, responses); }
[HarmonyPatch(typeof(NarrationConversationHandler), nameof(NarrationConversationHandler.OnConversationResponseMenu))]
static class PtChoice3 { static void Postfix(NarrationConversationHandler __instance, Il2CppSystem.Collections.Generic.List<Choice> responses) => Playtest.OnChoices(__instance, responses); }
