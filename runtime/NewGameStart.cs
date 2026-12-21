using HarmonyLib;
using Il2Cpp;

namespace ModKit.Runtime;

/// <summary>
/// A new game begins in turn 1 step 1 without running that step's start (OnStepStartInstruction): the game runs a
/// step's start when play moves into it (GameFlow.EndStep) or into a new turn (GameFlow.AdvanceTurn, turns 2 on), and a
/// new game does neither; the end of the prologue runs only turn 1's own start (GameFlow.RunTurnStartInstruction). So
/// what mods put in turn 1 step 1's start ("$steps" code stepStart, or a step a mod puts first) runs here, once, just
/// before turn 1's start, the order turns 2 on have. Only the mods' part runs (<see cref="GameFlowOps.FirstStarts"/>):
/// the game's own code there stays unrun, as in the game. Loading a save runs nothing: the save holds its effects, except
/// one made in the prologue (the game quit before its end), whose turn 1 is still to start: so the end of the prologue
/// itself says that the start is due.
/// (Seen in the game: a new game is PersistenceManager.CreateNewCampaign, then LoadSaveFile of the new campaign's file,
/// then the prologue, whose end runs turn 1's start.)
/// </summary>
static class NewGameStart
{
    static bool _pending, _created;

    public static void NewCampaign() => _pending = _created = true;

    /// <summary>A new campaign loads its own new file right after it is made (SaveImportBridge sees the same): that
    /// load keeps the new game's turn to come; any other is a save, whose effects it holds already.</summary>
    public static void Loaded()
    {
        if (_created) _created = false;
        else _pending = false;
    }

    /// <summary>The prologue ends (the game marks it finished, then runs turn 1's start): in a new game, or in one loaded
    /// from a save made during the prologue.</summary>
    public static void PrologueEnds(StoryPackDetails story, bool finished)
    {
        if (finished && !story.IsPrologueFinished) _pending = true;
    }

    public static void BeforeTurnStart()
    {
        // Whatever step the turn is in: the game runs turn 1's start at the end of the prologue's fade (or the skipped
        // prologue's), and step 1's scene may be finished before that.
        if (!_pending || GameFlow.CurrentTurnNo != 1) return;
        _pending = false;
        var pack = ChapterCards.Pack();
        foreach (var f in GameFlowOps.FirstStarts)
        {
            if (f.Pack != pack) continue;
            try { VeinsLuaHelper.Run(f.Code, null); Plugin.Log.Msg($"New game: turn 1 step 1's start code from {f.By} run (the game begins in that step without running its start)."); }
            catch (Exception e) { Plugin.Log.Warning($"New game: turn 1 step 1's start code from {f.By} failed: {e.Message}"); }
        }
    }
}

[HarmonyPatch(typeof(PersistenceManager), nameof(PersistenceManager.CreateNewCampaign))]
static class NewGameStartOnCampaign
{
    static void Prefix() => NewGameStart.NewCampaign();
}

[HarmonyPatch(typeof(PersistenceManager), nameof(PersistenceManager.LoadSaveFile))]
static class NewGameStartOnLoad
{
    static void Prefix() => NewGameStart.Loaded();
}

[HarmonyPatch(typeof(StoryPackDetails), nameof(StoryPackDetails.IsPrologueFinished), MethodType.Setter)]
static class NewGameStartAtPrologueEnd
{
    static void Prefix(StoryPackDetails __instance, bool __0) { try { NewGameStart.PrologueEnds(__instance, __0); } catch (Exception e) { Plugin.Log.Warning("New game: the prologue's end: " + e.Message); } }
}

[HarmonyPatch(typeof(GameFlow), nameof(GameFlow.RunTurnStartInstruction))]
static class NewGameStartBeforeTurn
{
    static void Prefix() { try { NewGameStart.BeforeTurnStart(); } catch (Exception e) { Plugin.Log.Warning("New game: turn 1 step 1's start: " + e.Message); } }
}
