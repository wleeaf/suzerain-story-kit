// Yes I'm Sure: the "Are you sure?" popups confirm themselves.
//
// Each popup is shown by a method that builds a ConfirmationPanelData and calls ConfirmationPanel.Setup. That method is
// patched: the prefix calls its "Yes" lambda (the one the panel would run on Yes) and returns false, so the popup is never
// built. The system ones (apply settings, back to the main menu, quit, load checkpoint) guard against losing progress on
// a misclick, so they are skipped only with "skipAll".
//
// The lambdas are found by name at run time, not called directly: their compiler-made names (_OnFinish_b__49_1) change
// with any change to the game's code, and a name that is gone should cost only its popup (it is then shown as usual),
// not the whole mod, as a compile error would.
//
// The prefixes are applied by hand (one per popup), so they are marked [HarmonyPrefix]: the kit fences marked methods
// as it fences a [HarmonyPatch] class's, and an exception in one shows the popup as usual.
using System.Reflection;
using HarmonyLib;
using Il2Cpp;

static class ConfirmSkip
{
    readonly record struct Target(Type Type, string Method, string Confirm, bool System, string Label);

    static readonly Target[] Targets =
    {
        new(typeof(PagedDecisionPanel),          "OnFinish",                     "_OnFinish_b__49_1",                     false, "Decisions"),
        new(typeof(WarProductionPanel),          "OnTrainButtonClick",           "_OnTrainButtonClick_b__93_1",           false, "War production"),
        new(typeof(SkipProloguePanel),           "OnConfirmClick",               "_OnConfirmClick_b__24_0",               false, "Skip prologue"),
        new(typeof(TemplateArchetypeSlot),       "OnSelectArchetypeButtonClick", "_OnSelectArchetypeButtonClick_b__17_0", false, "Archetype"),
        new(typeof(CharacterCustomizationPanel), "OnFinish",                     "_OnFinish_b__33_0",                     false, "Customisation"),
        new(typeof(LoadArchetypePanel),          "OnConfirmSaveFileSelection",   "_OnConfirmSaveFileSelection_b__21_0",   false, "Load archetype"),
        new(typeof(OneTimeDecreesPanel),         "OnFinishButtonClick",          "_OnFinishButtonClick_b__37_0",          false, "One-time decrees"),
        new(typeof(AssignmentPanel),             "OnFinish",                     "_OnFinish_b__38_1",                     false, "Assignments"),
        // system: only with skipAll
        new(typeof(OptionsPage),                 "OnApplyClick",                 "_OnApplyClick_b__42_1",                 true,  "Apply settings"),
        new(typeof(EscapeMenuPanel),             "OnMainMenuClick",              "_OnMainMenuClick_b__72_0",              true,  "Back to main menu"),
        new(typeof(MainMenuPanel),               "OnExitClick",                  "_OnExitClick_b__93_0",                  true,  "Quit (main menu)"),
        new(typeof(EscapeMenuPanel),             "OnExitClick",                  "_OnExitClick_b__75_0",                  true,  "Quit (escape menu)"),
        new(typeof(EscapeMenuPanel),             "OnLoadLastCheckpointClick",    "_OnLoadLastCheckpointClick_b__62_0",    true,  "Load last checkpoint"),
    };

    static readonly Dictionary<MethodBase, Target> _byMethod = new();

    internal static void Apply(Harmony harmony)
    {
        var prefix = new HarmonyMethod(AccessTools.Method(typeof(ConfirmSkip), nameof(SkipPrefix)));
        var done = new List<string>();
        foreach (var t in Targets)
        {
            if (t.System && Unbound.YesImSure != ConfirmSkipMode.skipAll) continue;
            var method = t.Type.GetMethod(t.Method, BindingFlags.Instance | BindingFlags.Public | BindingFlags.NonPublic, null, Type.EmptyTypes, null);
            if (method == null) { Unbound.Logger.Warn($"Yes I'm Sure: {t.Type.Name}.{t.Method} is not in this game version; the {t.Label} popup shows as usual."); continue; }
            try
            {
                harmony.Patch(method, prefix: prefix);
                _byMethod[method] = t;
                done.Add(t.Label);
            }
            catch (Exception e) { Unbound.Logger.Warn($"Yes I'm Sure: {t.Label} can't be patched ({e.Message}); it shows as usual."); }
        }
        if (DecreeSignSkip.Apply(harmony)) done.Add("Decree sign");
        Unbound.Logger.Info($"Yes I'm Sure ({Unbound.YesImSure}): skips {string.Join(", ", done)}.");
    }

    [HarmonyPrefix]
    static bool SkipPrefix(object __instance, MethodBase __originalMethod)
    {
        if (!_byMethod.TryGetValue(__originalMethod, out var t)) return true;
        if (!Confirm(__instance, t)) return true;   // the player is never stuck: the popup shows
        Unbound.Logger.Info($"Yes I'm Sure: confirmed the {t.Label} popup.");
        Counters.Add(Counters.Popups);
        return false;
    }

    // The Yes lambda is an instance method of the panel, or (when it uses nothing of the panel, like Quit) a method of
    // the compiler's cached <>c singleton, which the interop names __c with its instance __9.
    static bool Confirm(object panel, Target t)
    {
        const BindingFlags Any = BindingFlags.Instance | BindingFlags.Static | BindingFlags.Public | BindingFlags.NonPublic | BindingFlags.DeclaredOnly;
        try
        {
            var m = t.Type.GetMethod(t.Confirm, Any);
            if (m != null) { m.Invoke(panel, null); return true; }
            foreach (var nested in t.Type.GetNestedTypes(BindingFlags.Public | BindingFlags.NonPublic))
            {
                m = nested.GetMethod(t.Confirm, Any);
                if (m == null) continue;
                var singleton = nested.GetProperty("__9", BindingFlags.Static | BindingFlags.Public | BindingFlags.NonPublic)?.GetValue(null);
                if (singleton == null) { Unbound.Logger.Warn($"Yes I'm Sure: {nested.Name}.{t.Confirm} has no instance to call; the {t.Label} popup shows."); return false; }
                m.Invoke(singleton, null);
                return true;
            }
            Unbound.Logger.Warn($"Yes I'm Sure: {t.Confirm} is not in this game version; the {t.Label} popup shows.");
            return false;
        }
        catch (Exception e)
        {
            Unbound.Logger.Warn($"Yes I'm Sure: confirming {t.Label} failed ({(e is TargetInvocationException { InnerException: { } i } ? i.Message : e.Message)}); the popup shows.");
            return false;
        }
    }
}

// The decree "Are you sure you want to sign this?" popup confirms itself, but not its counsel variant ("The Grand Vizier
// wishes to speak to you before you sign..."): that one is a real choice.
//
// Its Yes lambda lives in a capturing display class (DecreeDetailsPage.<>c__DisplayClass14_0) that also holds
// hasDecreeCounselConversation, the flag the lambda branches on: sign now, or start the counsel conversation. So
// OnSignClick runs as usual (it only builds the popup), and ConfirmationPanel.Setup, called from inside it, reads the flag
// from the real Yes delegate's display class: no counsel, Yes is called and the popup never shows; counsel, it shows.
// The original read the flag at raw memory offsets; the Story Kit's interop names the display class, so it is read by name.
static class DecreeSignSkip
{
    static bool _inSignClick;   // OnSignClick calls Setup directly, so the window is one call deep

    internal static bool Apply(Harmony harmony)
    {
        var signClick = AccessTools.Method(typeof(DecreeDetailsPage), nameof(DecreeDetailsPage.OnSignClick));
        var setup = AccessTools.Method(typeof(ConfirmationPanel), nameof(ConfirmationPanel.Setup), new[] { typeof(ConfirmationPanel.ConfirmationPanelData) });
        if (signClick == null || setup == null) { Unbound.Logger.Warn("Yes I'm Sure: the decree sign popup's methods are not in this game version; it shows as usual."); return false; }
        try
        {
            harmony.Patch(signClick,
                prefix: new HarmonyMethod(AccessTools.Method(typeof(DecreeSignSkip), nameof(SignClickPrefix))),
                finalizer: new HarmonyMethod(AccessTools.Method(typeof(DecreeSignSkip), nameof(SignClickFinalizer))));
            harmony.Patch(setup, prefix: new HarmonyMethod(AccessTools.Method(typeof(DecreeSignSkip), nameof(SetupPrefix))));
            return true;
        }
        catch (Exception e) { Unbound.Logger.Warn($"Yes I'm Sure: the decree sign popup can't be patched ({e.Message}); it shows as usual."); return false; }
    }

    [HarmonyPrefix]
    static void SignClickPrefix() => _inSignClick = true;

    // A finalizer, not a postfix, so the flag is cleared even if OnSignClick throws.
    [HarmonyFinalizer]
    static Exception SignClickFinalizer(Exception __exception) { _inSignClick = false; return __exception; }

    [HarmonyPrefix]
    static bool SetupPrefix(ConfirmationPanel.ConfirmationPanelData confirmationPanelData)
    {
        if (!_inSignClick) return true;   // another popup
        var confirm = confirmationPanelData?.buttonAction_2;
        var captured = confirm?.m_target?.TryCast<DecreeDetailsPage.__c__DisplayClass14_0>();
        if (captured == null) { Unbound.Logger.Warn("Yes I'm Sure: the decree sign popup's counsel state can't be read; it shows."); return true; }
        if (captured.hasDecreeCounselConversation) return true;
        confirm.Invoke();
        Unbound.Logger.Info("Yes I'm Sure: confirmed the Decree sign popup.");
        Counters.Add(Counters.Popups);
        return false;
    }
}
