// The cheats, both switched off by default.
using HarmonyLib;
using Il2Cpp;
using Il2CppSteamworks.Data;

// Torpor Mode Unlock: the new game screen lets the player switch Torpor Mode off only once a story has been finished.
// Every story the player owns is reported as finished once.
[HarmonyPatch(typeof(PersistenceManager), nameof(PersistenceManager.IsStoryPackFinishedOnceBefore))]
static class FakeCampaignCompletionPatch
{
    static void Postfix(StoryPackDetails storyPackData, ref bool __result)
    {
        try
        {
            if (storyPackData == null || __result) return;
            // Sordland is always owned; a story pack is owned when it is purchased or playable. An unowned one is left
            // alone, as the game could crash on it.
            if (!storyPackData.IsSordland && !StoryPackStore.IsPurchased(storyPackData) && !StoryPackStore.IsPlayable(storyPackData)) return;
            __result = true;
        }
        catch (Exception e) { Unbound.Fail("Torpor Mode Unlock", e); }
    }
}

// Force Achievements: StoreManager.UnlockAchievement is where every achievement goes (the story's scripts, conditional
// achievements, collection items), and it does nothing with Torpor Mode off. The Steam achievement is set here first.
[HarmonyPatch(typeof(StoreManager), nameof(StoreManager.UnlockAchievement))]
static class ForceAchievementPatch
{
    static void Prefix(string achievementID)
    {
        try
        {
            if (string.IsNullOrEmpty(achievementID)) return;
            new Achievement(achievementID).Trigger(true);
            Unbound.Logger.Info($"Force Achievements: unlocked {achievementID}.");
        }
        catch (Exception e) { Unbound.Logger.Warn($"Force Achievements: {achievementID} could not be unlocked ({e.Message})."); }
    }
}
