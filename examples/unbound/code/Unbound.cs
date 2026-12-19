// Suzerain Unbound: a bundle of quality-of-life, accessibility and (switched off by default) cheat patches, ported
// from a BepInEx plugin. The plugin's ConfigFile became Settings (same features, same defaults), its ManualLogSource
// became Log, and its three injected MonoBehaviours (dialogue skipper, read-all keys, background mute) became plain
// code called from Update(). Almost everything else reaches past the API: Harmony patches on the game's own panels,
// camera and text animator, as the original wrote them.
//
// Each file holds one feature; this one reads the settings, applies each feature's patches when it is switched on, and
// runs the per-frame parts.
using HarmonyLib;
using UnityEngine;

public enum BackgroundRunMode { disabled, unmuted, muted }
public enum ConfirmSkipMode { disabled, skipIngame, skipAll }
public enum MapPanMode { vanilla, stopAtEdge, disabled }
public enum ColorblindPalette { vanilla, blueOrange, okabeIto, ibm, tritanopia, graves }
public enum TextHookMode { disabled, lunaTranslator, clipboard, both }

public class Unbound : StoryCode
{
    // The settings, read once in Start (BepInEx read its config file at load too).
    internal static bool FastDialogue, ReadAllReports, DotaCamera, WideAngleLens, DiscordRpc, TorporUnlock, ForceAchievements, IncludePlayerLines, ShowStrangeRanks;
    internal static string SkipKey, MapReportsKey, ArticlesKey, LunaUrl;
    internal static BackgroundRunMode RunInBackground;
    internal static ConfirmSkipMode YesImSure;
    internal static MapPanMode EdgePan;
    internal static ColorblindPalette Colorblind;
    internal static TextHookMode TextHook;
    internal static float ZoomOutMultiplier;

    internal static ModLog Logger;
    static Harmony _harmony;
    static readonly HashSet<string> _failed = new();

    public override void Start()
    {
        Logger = Log;

        FastDialogue = Settings.Bool("fastDialogue", true, "Fast Dialogue: text appears at once, and holding the skip key fast-forwards conversations");
        SkipKey = Key("dialogueSkipKey", "LeftCtrl", "Fast Dialogue: the key to hold to fast-forward a conversation");
        ReadAllReports = Settings.Bool("readAllReports", true, "Read All Reports: keys that mark every waiting map report, or this turn's news articles, as read");
        MapReportsKey = Key("readAllMapReportsKey", "F1", "Read All Reports: the key that marks all waiting map reports as done");
        ArticlesKey = Key("readAllArticlesKey", "F2", "Read All Reports: the key that marks this turn's news articles as read");
        RunInBackground = Choice("runInBackground", BackgroundRunMode.muted,
            "Run In Background: disabled = the game's own behaviour; unmuted = the game keeps running at full speed when you Alt-Tab; muted = the same, and its sound is muted while it isn't the active window");
        YesImSure = Choice("yesImSure", ConfirmSkipMode.skipIngame,
            "Yes I'm Sure: disabled = never skip the \"Are you sure?\" popups; skipIngame = confirm the in-game and new-game ones by themselves; skipAll = also apply settings, quit, main menu and load checkpoint without asking");
        EdgePan = Choice("fixCameraEdgePan", MapPanMode.stopAtEdge,
            "Fix Camera Edge Pan: vanilla = the game's own; stopAtEdge = the map stops panning when the mouse leaves the window (a second monitor) or the game isn't the active window; disabled = no edge panning at all (drag with the right or middle mouse button)");
        DotaCamera = Settings.Bool("dotaCameraRebind", true, "Dota Camera: drag the map with the middle mouse button too");
        WideAngleLens = Settings.Bool("wideAngleLens", true, "Wide Angle Lens: the camera zooms out further than the game allows");
        ZoomOutMultiplier = (float)Math.Clamp(Settings.Number("zoomOutMultiplier", 1.5, "Wide Angle Lens: how much further out (1.0 = the game's own limit, up to 4)"), 1.0, 4.0);
        DiscordRpc = Settings.Bool("discordRichPresence", true, "Discord Rich Presence: show what you are doing in the story as your Discord status (Discord must be running on this computer)");

        Colorblind = Choice("colorblindMode", ColorblindPalette.vanilla,
            "Colour-blind palette for situation severity, the top bar's coloured stats and the portrait meter: vanilla = the game's green/yellow/red; blueOrange = blue/amber/orange; okabeIto = the Okabe-Ito universal palette; ibm = IBM's colour-blind-safe palette; tritanopia = for blue-yellow colour blindness; graves = pastels, for fun, not for colour blindness");
        TextHook = Choice("textHook", TextHookMode.disabled,
            "Text Hook, for translation and text-to-speech tools: disabled; lunaTranslator = send each line to LunaTranslator's network service; clipboard = copy each line to the clipboard; both");
        LunaUrl = Settings.Text("lunaTranslatorUrl", "http://localhost:2333", "Text Hook: LunaTranslator's network service (LunaTranslator: Settings > Network Service shows the port)").TrimEnd('/');
        IncludePlayerLines = Settings.Bool("textHookIncludePlayerLines", true, "Text Hook: send the player's own lines too (off: only the other characters')");

        TorporUnlock = Settings.Bool("torporModeUnlock", false, "Cheat: Torpor Mode can be switched off in a new game, as if the story had been finished once");
        ForceAchievements = Settings.Bool("forceAchievements", false, "Cheat: Steam achievements unlock even with Torpor Mode off");

        ShowStrangeRanks = Settings.Bool("showStrangeRanks", true, "Strange Counters: write the counters to the log at start, and a line when one reaches a new rank");
        Counters.Load();

        _harmony = new Harmony(Mod.Id);
        if (FastDialogue) Apply("Fast Dialogue", typeof(InstantTextPatch));
        if (RunInBackground != BackgroundRunMode.disabled && Apply("Run In Background", typeof(AlwaysFocusedPatch))) Background.Start();
        if (YesImSure != ConfirmSkipMode.disabled) Guard("Yes I'm Sure", () => ConfirmSkip.Apply(_harmony));
        if (EdgePan != MapPanMode.vanilla) Apply("Fix Camera Edge Pan", typeof(CameraEdgePanPatch));
        if (DotaCamera) Apply("Dota Camera", typeof(DotaCameraPressedPatch), typeof(DotaCameraPressedThisFramePatch));
        if (WideAngleLens) Apply("Wide Angle Lens", typeof(CameraZoomOutPatch));
        if (DiscordRpc && Apply("Discord Rich Presence", typeof(RichPresencePatches))) DiscordPresence.Start();
        if (TextHook != TextHookMode.disabled && Apply("Text Hook", typeof(TextHookLinePatch), typeof(TextHookAutoAdvancePatch))) TextHookSender.Start();
        if (Colorblind != ColorblindPalette.vanilla)
            Apply("Colour-blind palette", typeof(ColorblindSituationPatch), typeof(ColorblindHUDTextStatPatch), typeof(ColorblindHUDStatPatch), typeof(ColorblindHUDPortraitStatPatch));
        if (TorporUnlock) Apply("Torpor Mode Unlock", typeof(FakeCampaignCompletionPatch));
        if (ForceAchievements) Apply("Force Achievements", typeof(ForceAchievementPatch));
        if (ReadAllReports) Notice.Start();

        Log.Info($"Settings: fast dialogue {On(FastDialogue)} (hold {SkipKey}), read all {On(ReadAllReports)} ({MapReportsKey} reports, {ArticlesKey} news), " +
                 $"run in background {RunInBackground}, yes I'm sure {YesImSure}, edge pan {EdgePan}, middle-mouse drag {On(DotaCamera)}, " +
                 $"zoom out {(WideAngleLens ? "x" + ZoomOutMultiplier.ToString("0.##") : "off")}, Discord {On(DiscordRpc)}, colour-blind {Colorblind}, " +
                 $"text hook {TextHook}, Torpor unlock {On(TorporUnlock)}, force achievements {On(ForceAchievements)}.");
        if (ShowStrangeRanks) Counters.Display();
    }

    public override void Update()
    {
        if (RunInBackground != BackgroundRunMode.disabled) Background.Update();
        if (DotaCamera) MiddleMouse.Update();
        if (FastDialogue) DialogueSkipper.Update();
        if (ReadAllReports) ReadAll.Update();
        Counters.Flush();
    }

    /// <summary>Applies one feature's patch classes; a feature whose patch can't be applied (a game update moved what it
    /// patches) is left out with a line in the log, and the others go on.</summary>
    static bool Apply(string feature, params Type[] patches)
    {
        try
        {
            foreach (var t in patches) _harmony.CreateClassProcessor(t).Patch();
            Logger.Info($"{feature}: patched.");
            return true;
        }
        catch (Exception e)
        {
            Logger.Warn($"{feature}: can't be applied to this game version, left out ({e.GetType().Name}: {e.Message}).");
            return false;
        }
    }

    static void Guard(string feature, Action apply)
    {
        try { apply(); }
        catch (Exception e) { Logger.Warn($"{feature}: can't be applied to this game version, left out ({e.GetType().Name}: {e.Message})."); }
    }

    /// <summary>For Harmony patch bodies, where the kit's fence can't reach: logs a feature's first error only, since
    /// most patches run every frame.</summary>
    internal static void Fail(string feature, Exception e)
    {
        if (_failed.Add(feature)) Logger.Error($"{feature}: {e.GetType().Name}: {e.Message} (said once; the feature may not work)");
    }

    static string On(bool b) => b ? "on" : "off";

    T Choice<T>(string key, T fallback, string label) where T : struct, Enum
    {
        var text = Settings.Text(key, fallback.ToString(), label);
        if (Enum.TryParse(text, true, out T v) && Enum.IsDefined(v)) return v;
        Log.Warn($"Setting \"{key}\" is \"{text}\", which isn't one of {string.Join(", ", Enum.GetNames<T>())}; using {fallback}.");
        return fallback;
    }

    // The original offered a fixed list of keys; any Input System key name works here.
    string Key(string key, string fallback, string label)
    {
        var k = Settings.Text(key, fallback, label + " (a key name: LeftCtrl, F1, Insert, ...)");
        if (Keys.Exists(k)) return k;
        Log.Warn($"Setting \"{key}\": there is no key \"{k}\"; using {fallback}.");
        return fallback;
    }
}
