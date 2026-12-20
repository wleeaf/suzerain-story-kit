// From Suzerain Modding Kit 2.4, Copyright (c) 2026 Shawn Bhumbla, ISC License (LICENSE-SMK.txt).
// Story Kit: the game records are made by the runtime (runtime/SmkCompile.cs), not here.
using SuzerainModdingKit.StoryPack;
using SuzerainModdingKit.VanillaData;

namespace SuzerainModdingKit.StoryFragments.Decision;

/// <summary>
/// Represents the data required to define a custom decision story fragment for injection
/// into the game.
/// </summary>
/// <seealso cref="GameState.AddCustomStoryFragment"/>
public class CustomDecisionFragment : CustomStoryFragmentData
{
    /// <summary>
    /// The full title of this decision shown in the decision panel.
    /// </summary>
    public string Title
    {
        get;
    }
    /// <summary>
    /// The full description of this decision shown in the decision panel.
    /// </summary>
    public string Description
    {
        get;
    }
    /// <summary>
    /// The short title of this decision shown under the assigned token.
    /// </summary>
    public string HubTitle
    {
        get;
    }
    /// <summary>
    /// The short description of this decision shown under the assigned token.
    /// </summary>
    public string HubDescription
    {
        get;
    }

    /// <summary>
    /// Creates a new instance of this class.
    /// </summary>
    /// <param name="name">
    /// The unique identifier of this story fragment.
    /// </param>
    /// <param name="storyPack">
    /// The story pack that this story fragment should appear in.
    /// See <c cref="SuzerainStoryPackInfo">SuzerainStoryPackInfo</c>.
    /// </param>
    /// <param name="assignedTokenName">
    /// The name of the token this story fragment should appear on.
    /// See <c cref="SuzerainTokenName">SuzerainTokenName</c>.
    /// </param>
    /// <param name="title">
    /// The full title of this decision shown in the decision panel.
    /// </param>
    /// <param name="description">
    /// The full description of this decision shown in the decision panel.
    /// </param>
    /// <param name="hubTitle">
    /// The short title of this decision shown under the assigned token.
    /// </param>
    /// <param name="hubDescription">
    /// The short description of this decision shown under the assigned token.
    /// </param>
    /// <exception cref="ArgumentNullException">
    /// Thrown if any required arguments are null.
    /// </exception>
    public CustomDecisionFragment(
        string name,
        StoryPackInfo storyPack,
        string assignedTokenName,
        string title,
        string description,
        string hubTitle,
        string hubDescription) : base(name, storyPack, assignedTokenName)
    {
        Title = title ?? throw new ArgumentNullException(nameof(title));
        Description = description ?? throw new ArgumentNullException(nameof(description));
        HubTitle = hubTitle ?? throw new ArgumentNullException(nameof(hubTitle));
        HubDescription = hubDescription ?? throw new ArgumentNullException(nameof(hubDescription));
    }
}
