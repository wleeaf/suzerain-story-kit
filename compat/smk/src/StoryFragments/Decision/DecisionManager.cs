// From Suzerain Modding Kit 2.4, Copyright (c) 2026 Shawn Bhumbla, ISC License (LICENSE-SMK.txt).
// Story Kit: the decision panel behind ISmkHost.

namespace SuzerainModdingKit.StoryFragments.Decision;

/// <summary>
/// Static interface for querying and modifying the current active decision.
/// </summary>
public static class DecisionManager
{
    /// <summary>
    /// The name of the current decision. May be null.
    /// </summary>
    public static string CurrentDecisionName => SmkHost.Current?.CurrentDecisionName;

    /// <summary>
    /// Get the list of options in the current decision.
    /// </summary>
    /// <returns>
    /// Returns a list of <c cref="DecisionOptionInfo">DecisionOptionInfo</c> objects representing
    /// the options in the decision.
    /// </returns>
    /// <exception cref="InvalidOperationException">
    /// Thrown if the game is not active.
    /// </exception>
    public static IList<DecisionOptionInfo> GetOptions()
    {
        GameState.ThrowIfInactive();

        return SmkHost.Current.GetDecisionOptions();
    }

    /// <summary>
    /// Add an option to the current decision.
    /// </summary>
    /// <param name="text">
    /// The text of the new option.
    /// </param>
    /// <exception cref="ArgumentNullException">
    /// Thrown if any required arguments are null.
    /// </exception>
    /// <exception cref="InvalidOperationException">
    /// Thrown if the game is not active.
    /// </exception>
    public static void AddOption(string text)
    {
        ArgumentNullException.ThrowIfNull(text);
        GameState.ThrowIfInactive();

        SmkHost.Current.AddDecisionOption(text);
    }
}
