// From Suzerain Modding Kit 2.4, Copyright (c) 2026 Shawn Bhumbla, ISC License (LICENSE-SMK.txt).
// Story Kit: the game records are made by the runtime (runtime/SmkCompile.cs), not here.
using SuzerainModdingKit.StoryPack;
using SuzerainModdingKit.VanillaData;
using ConversationType = Il2Cpp.ConversationData.ConversationType;

namespace SuzerainModdingKit.StoryFragments.Conversation;

/// <summary>
/// Represents the data required to define a custom conversation story fragment for injection
/// into the game.
/// </summary>
/// <seealso cref="GameState.AddCustomStoryFragment"/>
public class CustomConversationFragment : CustomStoryFragmentData
{
    /// <summary>
    /// The short title of this bill shown under the assigned token.
    /// </summary>
    public string HubTitle
    {
        get;
    }
    /// <summary>
    /// The short description of this bill shown under the assigned token.
    /// </summary>
    public string HubDescription
    {
        get;
    }
    /// <summary>
    /// The conversation type.
    /// </summary>
    public ConversationType Type
    {
        get;
    }
    /// <summary>
    /// The name of the conversation that this story fragment opens.
    /// </summary>
    public string ConversationName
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
    /// <param name="hubTitle">
    /// The short title of this bill shown under the assigned token.
    /// </param>
    /// <param name="hubDescription">
    /// The short description of this bill shown under the assigned token.
    /// </param>
    /// <param name="type">
    /// The conversation type.
    /// </param>
    /// <param name="conversationName">
    /// The name of the conversation that this story fragment opens.
    /// </param>
    /// <exception cref="ArgumentNullException">
    /// Thrown if any required arguments are null.
    /// </exception>
    public CustomConversationFragment(
        string name,
        StoryPackInfo storyPack,
        string assignedTokenName,
        string hubTitle,
        string hubDescription,
        ConversationType type,
        string conversationName) : base(name, storyPack, assignedTokenName)
    {
        HubTitle = hubTitle ?? throw new ArgumentNullException(nameof(hubTitle));
        HubDescription = hubDescription ?? throw new ArgumentNullException(nameof(hubDescription));
        Type = type;
        ConversationName = conversationName
            ?? throw new ArgumentNullException(nameof(conversationName));
    }
}
