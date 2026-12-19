// Your mod's code. The game compiles everything in code/ when it starts; errors show in the main menu's load report
// and in KitLoader.log. The guide: https://github.com/wleeaf/suzerain-story-kit/blob/main/docs/code.md
public class MyMod : StoryCode
{
    public override void Start()
    {
        // Runs once, before the main menu. Subscribe to the story's events here.
        Story.TurnStarted += turn =>
        {
            Log.Info($"Turn {turn} of {(Story.IsSordland ? "Sordland" : Story.IsRizia ? "Rizia" : Story.Pack)} begins.");
        };
    }
}
