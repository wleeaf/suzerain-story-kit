// From Suzerain Modding Kit 2.4, Copyright (c) 2026 Shawn Bhumbla, ISC License (LICENSE-SMK.txt).
// Story Kit: Suzerain 4.0's game flow behind ISmkHost; SMK's checks and messages unchanged.
using SuzerainModdingKit.Report;
using SuzerainModdingKit.StoryFragments;
using SuzerainModdingKit.StoryFragments.Conversation;
using SuzerainModdingKit.StoryPack;

namespace SuzerainModdingKit;

/// <summary>
/// Static interface for querying and modifying the current state of the game.
/// </summary>
public static class GameState
{
    private static ISmkHost _host => SmkHost.Current;

    /// <summary>
    /// The current step number. May be null.
    /// </summary>
    public static int? CurrentStepNum => IsGameActive ? _host.CurrentStepNum : null;
    /// <summary>
    /// The current step name (eg. "Sordland_Turn_2_Step_3"). Note that the format of step names
    /// may vary between story packs. May be null.
    /// </summary>
    [Obsolete("Deprecated in v1.2. Use CurrentStepNum, CurrentTurnNum, and CurrentStoryPackName instead.")]
    public static string CurrentStepName => IsGameActive ? _host.CurrentStepName : null;
    /// <summary>
    /// The current turn number. May be null.
    /// </summary>
    public static int? CurrentTurnNum => IsGameActive ? _host.CurrentTurnNum : null;
    /// <summary>
    /// The name of the current story pack. May be null.
    /// </summary>
    public static string CurrentStoryPackName => IsGameActive ? _host.CurrentStoryPackName : null;
    /// <summary>
    /// Is the game active?
    /// </summary>
    public static bool IsGameActive => _host?.IsGameActive ?? false;

    /// <summary>
    /// Check if the current story pack matches the given
    /// <c cref="StoryPackInfo">StoryPackInfo</c>.
    /// </summary>
    /// <param name="storyPack">
    /// The <c cref="StoryPackInfo">StoryPackInfo</c> to test against.
    /// </param>
    /// <returns>
    /// A boolean indicating whether the current story pack matches the given
    /// <c cref="StoryPackInfo">StoryPackInfo</c>.
    /// </returns>
    public static bool IsCurrentStoryPack(StoryPackInfo storyPack)
    {
        return string.Equals(
            storyPack?.StoryPackName,
            CurrentStoryPackName,
            StringComparison.Ordinal);
    }

    /// <summary>
    /// Check if a story fragment exists in the current step.
    /// </summary>
    /// <param name="name">
    /// The name of the story fragment.
    /// </param>
    /// <returns>
    /// A boolean indicating whether the story fragment exists in the current step.
    /// </returns>
    public static bool StoryFragmentExistsInCurrentStep(string name)
    {
        return IsGameActive && name != null && _host.StoryFragmentExistsInCurrentStep(name);
    }

    /// <summary>
    /// Check if a report exists in the current turn.
    /// </summary>
    /// <param name="name">
    /// The name of the report.
    /// </param>
    /// <returns>
    /// A boolean indicating whether the report exists in the current turn.
    /// </returns>
    public static bool ReportExistsInCurrentTurn(string name)
    {
        return IsGameActive && name != null && _host.ReportExistsInCurrentTurn(name);
    }

    /// <summary>
    /// Add a custom story fragment to the current step.
    /// </summary>
    /// <param name="customStoryFragmentData">
    /// The custom story fragment data.
    /// </param>
    /// <param name="options">
    /// Optional parameters for adding the story fragment.
    /// </param>
    /// <returns>
    /// A boolean indicating whether the operation succeeded or not.
    /// </returns>
    /// <exception cref="ArgumentNullException">
    /// Thrown if any required arguments are null.
    /// </exception>
    /// <exception cref="InvalidOperationException">
    /// Thrown if the game is not active.
    /// </exception>
    public static bool AddCustomStoryFragment(
        CustomStoryFragmentData customStoryFragmentData,
        AddStoryFragmentOptions options = null)
    {
            ArgumentNullException.ThrowIfNull(customStoryFragmentData);
        ThrowIfInactive();

        // Turn 1 Step 1 only contains the beginning scene (inauguration, coronation, etc).
        // Trying to add a story fragment during this step will throw an exception.
        if (CurrentTurnNum == 1 && CurrentStepNum == 1)
        {
            SmkHost.Error("Cannot add story fragments on Turn 1 Step 1. " +
                "Turn 1 Step 2 is the earliest step that supports custom story fragments.");
            return false;
        }

        if (StoryFragmentExistsInCurrentStep(customStoryFragmentData.Name))
        {
            SmkHost.Error(
                $"A story fragment with the name '{customStoryFragmentData.Name}' already " +
                "exists in the current step.");
            return false;
        }

        // The game's own enabling (the fragment is a record of the game: merged with the mods, or added now).
        return _host.AddStoryFragment(customStoryFragmentData, options);
    }

    /// <summary>
    /// Add a custom report to the current turn.
    /// </summary>
    /// <param name="customReportData">
    /// The custom report data.
    /// </param>
    /// <returns>
    /// A boolean indicating whether the operation succeeded or not.
    /// </returns>
    /// <exception cref="ArgumentNullException">
    /// Thrown if any required arguments are null.
    /// </exception>
    /// <exception cref="InvalidOperationException">
    /// Thrown if the game is not active.
    /// </exception>
    public static bool AddCustomReport(CustomReportData customReportData)
    {
        ArgumentNullException.ThrowIfNull(customReportData);
        ThrowIfInactive();

        // Turn 1 Step 1 only contains the beginning scene (inauguration, coronation, etc).
        // Trying to add a story fragment during this step will throw an exception.
        if (CurrentTurnNum == 1 && CurrentStepNum == 1)
        {
            SmkHost.Error("Cannot add reports on Turn 1 Step 1. " +
                "Turn 1 Step 2 is the earliest step that supports custom reports.");
            return false;
        }

        if (ReportExistsInCurrentTurn(customReportData.Name))
        {
            SmkHost.Error(
                $"A report with the name '{customReportData.Name}' already " +
                "exists in the current turn.");
            return false;
        }

        return _host.AddReport(customReportData);
    }

    /// <summary>
    /// [EXPERIMENTAL]
    /// Add a custom conversation to the game.
    /// </summary>
    /// <remarks>
    /// Experimental: This feature is incomplete and included for public testing.
    /// Its behavior and API may change significantly—or it may be removed—in
    /// any future release. Do not rely on it in production.
    /// 
    /// The conversation name must exist in the custom conversations registry.
    /// This should be called before adding a conversation story fragment for a
    /// custom conversation to the game.
    /// </remarks>
    /// <param name="name">
    /// The name of the conversation.
    /// </param>
    /// <returns>
    /// A boolean indicating whether the operation succeeded or not.
    /// Fails if the conversation does not exist in the registry or another error occurs.
    /// Succeeds if the conversation was successfully added or it already exists.
    /// </returns>
    public static bool AddCustomConversation(string name)
    {
        if (!ConversationRegistry.CustomConversations.Contains(name))
        {
            SmkHost.Error($"Failed to add conversation '{name}': " +
                "The conversation does not exist in the custom conversation registry.");
            return false;
        }
        return _host?.AddConversation(name) ?? false;
    }

    internal static void ThrowIfInactive()
    {
        if (!IsGameActive)
        {
            throw new InvalidOperationException("The game is not active.");
        }
    }
}
