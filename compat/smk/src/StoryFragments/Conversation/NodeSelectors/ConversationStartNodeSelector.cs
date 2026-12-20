// From Suzerain Modding Kit 2.4, Copyright (c) 2026 Shawn Bhumbla, ISC License (LICENSE-SMK.txt).
// Story Kit: the Dialogue System's DialogueEntry and Conversation are stand-ins (SuzerainModdingKit.Legacy); the
// runtime resolves selectors against Suzerain 4.0's flow graph (runtime/SmkCompile.cs).
using SuzerainModdingKit.Legacy;
using DialogueConversation = SuzerainModdingKit.Legacy.Conversation;

namespace SuzerainModdingKit.StoryFragments.Conversation.NodeSelectors;

public class ConversationStartNodeSelector : ConversationNodeSelector
{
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
    /// <param name="conversationName">
    /// Optional: The name of the conversation to search for the node in. If null, searches
    /// the current conversation.
    /// </param>
    public ConversationStartNodeSelector(string conversationName = null)
    {
        ConversationName = conversationName;
    }

    public override DialogueEntry Resolve(DialogueConversation currentConversation)
    {
        return new DialogueEntry(null, null, ConversationName ?? currentConversation?.Title, isStart: true);
    }
}
