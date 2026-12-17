using HarmonyLib;
using Il2Cpp;
using UnityEngine;

namespace ModKit.Runtime;

/// <summary>
/// The chapter cards of mods' new turns ("$turns" newTurn, <see cref="GameFlowOps"/>). A chapter is a run of steps at
/// the end of one of the game's turns; when play moves on into its first step, its card is shown the way the game
/// shows a turn's (<c>FadePanel.Setup(title, picture)</c>, the panel the end of a turn uses), with the title's
/// <c>{Set.Variable}</c> values filled in. Loading a save inside a chapter shows no card: only moving into its first
/// step does.
/// </summary>
static class ChapterCards
{
    /// <summary>The step play is in, as last seen after an evaluation.</summary>
    static (string pack, int turn, int step) _at = ("", -1, -1);
    /// <summary>Set when the game ends a step: the next evaluation is of a step play moved into.</summary>
    static bool _moved;

    public static void StepEnded() => _moved = true;

    public static void Evaluated()
    {
        if (GameFlowOps.Chapters.Count == 0) { _moved = false; return; }
        var here = (Pack(), GameFlow.CurrentTurnNo, GameFlow.CurrentStepNo);
        if (here == _at) return;
        bool moved = _moved;
        _at = here; _moved = false;
        if (!moved) return;
        var ch = GameFlowOps.Chapters.FirstOrDefault(c => c.Pack == here.Item1 && c.Turn == here.Item2 && c.Step == here.Item3);
        if (ch != null) Show(ch);
    }

    internal static string Pack()
    {
        try { return StoryPackManager.GetDefinitionOfDetails(StoryPackManager.CurrentStoryPackDetails?.NameInDatabase)?.NameInDatabase ?? ""; }
        catch { return ""; }
    }

    static void Show(GameFlowOps.Chapter ch)
    {
        var title = ch.Title ?? "";
        try { title = StringExtensions.ToVariableFormatted(title); } catch { }
        Sprite sprite = null;
        if (!string.IsNullOrEmpty(ch.Image))
            sprite = ch.Image.StartsWith(ImageKit.Prefix, StringComparison.Ordinal) ? ImageBridge.Sprite(ch.Image) : AssetLoader.LoadAsset<Sprite>(ch.Image, FileExtension.PNG);
        if (sprite == null)
        {
            // The game's own plain card background (what a turn without a picture shows).
            try { sprite = UnityEngine.Object.FindObjectOfType<GameFlowManager>()?.loadedFadeSprite; } catch { }
        }
        var panel = UnityEngine.Object.FindObjectOfType<FadePanel>();
        if (panel == null) { Plugin.Log.Warning($"Chapters: no card panel to show {ch.Name}'s card on."); return; }
        panel.Setup(title, sprite, true);
        Plugin.Log.Msg($"Chapters: {ch.Name} ({ch.Mod}) begins at turn {ch.Turn} step {ch.Step}: card \"{title.Replace("\n", " / ")}\"{(sprite != null ? $" with {sprite.name}" : "")}.");
    }
}

[HarmonyPatch(typeof(GameFlow), nameof(GameFlow.EndStep))]
static class ChapterOnStepEnd
{
    static void Postfix() => ChapterCards.StepEnded();
}

[HarmonyPatch(typeof(GameFlow), nameof(GameFlow.EvaluateCurrentStep))]
static class ChapterOnEvaluate
{
    static void Postfix()
    {
        try { ChapterCards.Evaluated(); } catch (Exception e) { Plugin.Log.Warning("Chapters: " + e.Message); }
    }
}

/// <summary>Playtest only: every chapter card (the game's turn cards and the mods' chapters) photographed once it has
/// faded in.</summary>
[HarmonyPatch(typeof(FadePanel), nameof(FadePanel.Setup))]
static class PtCardShot
{
    /// <summary>The card fades in and out: photographed three times.</summary>
    static readonly float[] After = { 0.8f, 2.2f, 3.6f };
    static float _start = -1;
    static int _next;
    static string _title;
    static void Postfix(string titleText)
    {
        if (!Playtest.Armed) return;
        _start = Time.realtimeSinceStartup;
        _next = 0;
        _title = titleText;
    }

    /// <summary>From Plugin.Update while a playtest runs.</summary>
    public static void Update()
    {
        if (_start < 0 || Time.realtimeSinceStartup < _start + After[_next]) return;
        var name = new string((_title ?? "").Replace("<br>", " ").Where(char.IsLetterOrDigit).Take(24).ToArray());
        if (_next == 0) Plugin.Log.Msg($"[Playtest] chapter card on screen: \"{_title}\"");
        Playtest.Shot($"card_{name}_{_next + 1}");
        if (++_next == After.Length) _start = -1;
    }
}
