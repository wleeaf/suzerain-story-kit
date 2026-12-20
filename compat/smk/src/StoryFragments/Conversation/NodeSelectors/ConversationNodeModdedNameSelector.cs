// From Suzerain Modding Kit 2.4, Copyright (c) 2026 Shawn Bhumbla, ISC License (LICENSE-SMK.txt).
// Story Kit: the Dialogue System's DialogueEntry and Conversation are stand-ins (StoryKit.Legacy.DialogueSystem); the
// runtime resolves selectors against Suzerain 4.0's flow graph (runtime/SmkCompile.cs).
using StoryKit.Legacy.DialogueSystem;
using DialogueConversation = StoryKit.Legacy.DialogueSystem.Conversation;

namespace SuzerainModdingKit.StoryFragments.Conversation.NodeSelectors;

/// <summary>
/// Selects a modded conversation node by its name.
/// </summary>
public class ConversationNodeModdedNameSelector : ConversationNodeSelector
{
    /// <summary>
    /// The name of the node.
    /// </summary>
    public string Name
    {
        get;
    }
    /// <summary>
    /// Optional: The name of the conversation to search for the node in. If null, searches
    /// the current conversation.
    /// </summary>
    public string ConversationName
    {
        get;
    }

    /// <summary>
    /// Creates a new instance of this class.
    /// </summary>
    /// <param name="name">
    /// The name of the node.
    /// </param>
    /// <param name="conversationName">
    /// Optional: The name of the conversation to search for the node in. If null, searches
    /// the current conversation.
    /// </param>
    /// <exception cref="ArgumentNullException">
    /// Thrown if any required arguments are null.
    /// </exception>
    public ConversationNodeModdedNameSelector(string name, string conversationName = null)
    {
        Name = name ?? throw new ArgumentNullException(nameof(name));
        ConversationName = conversationName;
    }

    public override DialogueEntry Resolve(DialogueConversation currentConversation)
    {
        ArgumentNullException.ThrowIfNull(currentConversation);
        return new DialogueEntry(null, Name, ConversationName ?? currentConversation.Title, isStart: false);
    }
}
