// From Suzerain Modding Kit 2.4, Copyright (c) 2026 Shawn Bhumbla, ISC License (LICENSE-SMK.txt).
// Story Kit: the Dialogue System's DialogueEntry and Conversation are stand-ins (StoryKit.Legacy.DialogueSystem); the
// runtime resolves selectors against Suzerain 4.0's flow graph (runtime/SmkCompile.cs).
using StoryKit.Legacy.DialogueSystem;
using DialogueConversation = StoryKit.Legacy.DialogueSystem.Conversation;

namespace SuzerainModdingKit.StoryFragments.Conversation.NodeSelectors;

/// <summary>
/// Selects a conversation node by its Articy ID.
/// </summary>
public class ConversationNodeArticyIDSelector : ConversationNodeSelector
{
    /// <summary>
    /// The Articy ID of the node.
    /// </summary>
    public string ArticyID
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
    /// <param name="articyID">
    /// The Articy ID of the node.
    /// </param>
    /// <param name="conversationName">
    /// Optional: The name of the conversation to search for the node in. If null, searches
    /// the current conversation.
    /// </param>
    /// <exception cref="ArgumentNullException">
    /// Thrown if any required arguments are null.
    /// </exception>
    public ConversationNodeArticyIDSelector(string articyID, string conversationName = null)
    {
        ArticyID = articyID ?? throw new ArgumentNullException(nameof(articyID));
        ConversationName = conversationName;
    }

    public override DialogueEntry Resolve(DialogueConversation currentConversation)
    {
        ArgumentNullException.ThrowIfNull(currentConversation);
        return new DialogueEntry(ArticyID, null, ConversationName ?? currentConversation.Title, isStart: false);
    }
}
