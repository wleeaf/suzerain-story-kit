// Read All Reports: one key marks every waiting map report as done, another marks this turn's news articles as read.
// The original's ReadAllController MonoBehaviour: its Update is this class's, its on-screen message (OnGUI) is Ui.Notice.
using Il2Cpp;
using UnityEngine;

static class ReadAll
{
    internal static void Update()
    {
        if (!Story.InGame) return;
        if (Keys.Pressed(Unbound.MapReportsKey)) MapReports();
        if (Keys.Pressed(Unbound.ArticlesKey)) Articles();
    }

    static void MapReports()
    {
        if (UnityEngine.Object.FindObjectOfType<GameFlowManager>() == null) return;
        var journal = UnityEngine.Object.FindObjectOfType<JournalPanel>();
        int count = 0;
        var waiting = GameFlow.AvailableReports;
        if (waiting != null)
        {
            // ReadReport takes the report off this list, so go through a copy.
            var copy = new List<ReportData>();
            for (int i = 0; i < waiting.Count; i++) copy.Add(waiting[i]);
            foreach (var report in copy)
            {
                GameFlow.ReadReport(report);
                journal?.AddReportToJournalReportPage(report);
                count++;
            }
        }
        Counters.Add(Counters.Reports, count);
        Say($"Read All Reports: marked {count} map report(s) as done.");
        UnityEngine.Object.FindObjectOfType<TokenIndicatorPanel>()?.Setup();
    }

    static void Articles()
    {
        var newsPanel = UnityEngine.Object.FindObjectOfType<NewsPanel>();
        if (newsPanel != null && !newsPanel.IsNewsEnabled) { Say("Read All Reports: this story has no news articles."); return; }
        var news = EntityDataManager.NewsData;
        if (news == null) return;
        int turn = Story.Turn, count = 0;
        foreach (var article in news)
        {
            if (article != null && !article.IsRead && article.IsEnabled && article.NewsProperties?.TurnNo == turn)
            {
                article.IsRead = true;
                count++;
            }
        }
        Counters.Add(Counters.Reports, count);
        Say($"Read All Reports: marked {count} news article(s) as read.");
        newsPanel?.Setup();
    }

    static void Say(string text)
    {
        Unbound.Logger.Info(text);
        Ui.Notice(text);
    }
}
