using HarmonyLib;
using Il2Cpp;

namespace ModKit.Runtime;

/// <summary>
/// The newest article at the top of its newspaper, as the game means it to be.
///
/// The game's rule (Suzerain.Runtime <c>News</c>, 4.0): an article's place on the page is its
/// <c>NewsProperties.Index</c>, a counter per newspaper; <c>EntityDataManager.NewsData</c> is ordered by Index,
/// highest first (ties keep the database's order), and the news panel lists this turn's enabled articles in that
/// order. An article published by <c>EnableNews</c> (every kit article, and some of the game's) gets the next Index
/// at once. An article published by setting its variable (most of the game's: <c>News_Turn04_V_... = true;</c> in a
/// decision's end instruction) keeps Index -1 until <c>News.SortByIndex</c> numbers it, and the panel calls that only
/// in <c>OnNewsCategoryChanged</c>, after <c>Setup</c> has already built the turn's list. So such an article
/// sat at the bottom, below articles published before it, the first time it was shown (Zille War: Voice of Rizia's
/// turn 4 “Will The Trains Ever Run On Time?” under the war's articles of that turn).
///
/// The fix: number the turn's new articles just before the panel builds its list. <c>Setup</c> runs after every
/// story fragment (<c>GameFlowManager.FinishStoryFragmentCoroutine</c> → <c>Panels.UpdatePanels</c>), so an article
/// gets its Index right after the fragment that published it: news is on top in the order it was published, the
/// game's and the mods' alike. The numbering is the game's own (<c>News.SortByIndex</c>), saved as the game saves it.
/// </summary>
[HarmonyPatch(typeof(NewsPanel), nameof(NewsPanel.Setup), new Type[0])]
static class NewsOrderOnSetup
{
    static void Prefix()
    {
        try { News.SortByIndex(); } catch (Exception e) { Plugin.Log.Error("News: numbering this turn's articles: " + e.Message); }
    }
}
