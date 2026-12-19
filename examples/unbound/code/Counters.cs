// The Strange counters: popups skipped, lines fast-forwarded, reports and articles marked read, each with a rank. They
// live in the settings file, as they lived in the original's config file, and are written there at most every 5 s.
using UnityEngine;

static class Counters
{
    internal const int Popups = 0, Dialogue = 1, Reports = 2;
    static readonly string[] Keys_ = { "strange.popupsSkipped", "strange.dialogueSkipped", "strange.reportsRead" };
    static readonly string[] Items = { "Popup Skipper", "Dialogue Skipper", "Report Reader" };
    static readonly string[] Labels =
    {
        "Strange Counter: \"Are you sure?\" popups Yes I'm Sure answered for you",
        "Strange Counter: times the dialogue skipper moved a conversation on",
        "Strange Counter: map reports and news articles marked read with Read All Reports",
    };
    static readonly int[] _n = new int[3];
    static bool _dirty;
    static float _nextWrite;

    internal static void Load()
    {
        for (int i = 0; i < _n.Length; i++) _n[i] = Math.Max(0, Settings.Int(Keys_[i], 0, Labels[i]));
    }

    internal static void Display()
    {
        Unbound.Logger.Info($"Strange counters: {Rank(_n[Popups])} Popup Skipper, {_n[Popups]} skipped; {Rank(_n[Dialogue])} Dialogue Skipper, " +
                            $"{_n[Dialogue]} skipped; {Rank(_n[Reports])} Report Reader, {_n[Reports]} read.");
    }

    internal static void Add(int which, int by = 1)
    {
        if (by <= 0) return;
        string before = Rank(_n[which]);
        _n[which] += by;
        _dirty = true;
        string after = Rank(_n[which]);
        if (after != before && Unbound.ShowStrangeRanks) Unbound.Logger.Info($"Strange: your {Items[which]} has reached a new rank: {after}!");
    }

    internal static void Flush()
    {
        if (!_dirty || Time.unscaledTime < _nextWrite) return;
        _dirty = false;
        _nextWrite = Time.unscaledTime + 5f;
        for (int i = 0; i < _n.Length; i++) Settings.Set(Keys_[i], _n[i]);
    }

    static string Rank(int count) => count switch
    {
        >= 8500 => "Rayne's Own",
        >= 7500 => "Assembly-Clearing",
        >= 5000 => "Constitution-Melting",
        >= 2500 => "Positively Petr's Own",
        >= 1500 => "Wicked Malenyevist",
        >= 1000 => "Veto-Spattered",
        >= 999 => "Completely Civilian",
        >= 750 => "Spectacularly Rizian",
        >= 500 => "Truly Sollist",
        >= 250 => "Sufficiently Sordish",
        >= 175 => "Slightly Sovereign",
        >= 100 => "Notably Reformist",
        >= 50 => "Somewhat Dictatorial",
        >= 25 => "Mildly Presidential",
        >= 10 => "Scarcely Decisive",
        _ => "Unremarkable",
    };
}
