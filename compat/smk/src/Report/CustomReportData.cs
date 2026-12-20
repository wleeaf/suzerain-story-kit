// From Suzerain Modding Kit 2.4, Copyright (c) 2026 Shawn Bhumbla, ISC License (LICENSE-SMK.txt).
// Story Kit: every report constructed is recorded (the runtime turns them into game records).
using SuzerainModdingKit.StoryPack;
using SuzerainModdingKit.VanillaData;

namespace SuzerainModdingKit.Report;

/// <summary>
/// Represents the data required to define a custom report for injection
/// into the game.
/// </summary>
/// <seealso cref="GameState.AddCustomReport"/>
public class CustomReportData
{
    /// <summary>
    /// The unique identifier of this report.
    /// </summary>
    public string Name
    {
        get;
    }
    /// <summary>
    /// The story pack that this report should appear in.
    /// See <c cref="SuzerainStoryPackInfo">SuzerainStoryPackInfo</c>.
    /// </summary>
    /// <seealso cref="SuzerainStoryPackInfo"/>
    public StoryPackInfo StoryPack
    {
        get;
    }
    /// <summary>
    /// The name of the token this report should appear on.
    /// See <c cref="SuzerainTokenName">SuzerainTokenName</c>.
    /// </summary>
    /// <seealso cref="SuzerainTokenName"/>
    public string AssignedTokenName
    {
        get;
    }
    /// <summary>
    /// The title of this report.
    /// </summary>
    public string Title
    {
        get;
    }
    /// <summary>
    /// The description of this report.
    /// </summary>
    public string Description
    {
        get;
    }

    /// <summary>
    /// Creates a new instance of this class.
    /// </summary>
    /// <param name="name">
    /// The unique identifier of this report.
    /// </param>
    /// <param name="storyPack">
    /// The story pack that this report should appear in.
    /// See <c cref="SuzerainStoryPackInfo">SuzerainStoryPackInfo</c>.
    /// </param>
    /// <param name="assignedTokenName">
    /// The name of the token this report should appear on.
    /// See <c cref="SuzerainTokenName">SuzerainTokenName</c>.
    /// </param>
    /// <param name="title">
    /// The title of this report.
    /// </param>
    /// <param name="description">
    /// The description of this report.
    /// </param>
    /// <exception cref="ArgumentNullException">
    /// Thrown if any required arguments are null.
    /// </exception>
    public CustomReportData(
        string name,
        StoryPackInfo storyPack,
        string assignedTokenName,
        string title,
        string description)
    {
        Name = name ?? throw new ArgumentNullException(nameof(name));
        StoryPack = storyPack ?? throw new ArgumentNullException(nameof(storyPack));
        AssignedTokenName = assignedTokenName ??
            throw new ArgumentNullException(nameof(assignedTokenName));
        Title = title ?? throw new ArgumentNullException(nameof(title));
        Description = description ?? throw new ArgumentNullException(nameof(description));
        SmkHost.NoteConstructed(this);
    }
}
