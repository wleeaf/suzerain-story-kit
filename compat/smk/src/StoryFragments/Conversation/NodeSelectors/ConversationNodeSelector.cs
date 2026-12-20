// From Suzerain Modding Kit 2.4, Copyright (c) 2026 Shawn Bhumbla, ISC License (LICENSE-SMK.txt).
// Story Kit: the Dialogue System's DialogueEntry and Conversation are stand-ins (StoryKit.Legacy.DialogueSystem); the
// runtime resolves selectors against Suzerain 4.0's flow graph (runtime/SmkCompile.cs).
using StoryKit.Legacy.DialogueSystem;
using DialogueConversation = StoryKit.Legacy.DialogueSystem.Conversation;

namespace SuzerainModdingKit.StoryFragments.Conversation.NodeSelectors;

/// <summary>
/// An abstract class that selects a node in a conversation.
/// </summary>
public abstract class ConversationNodeSelector
{
    /// <summary>
    /// Select the conversation node.
    /// </summary>
    /// <param name="currentConversation">
    /// The current conversation.
    /// </param>
    /// <returns>
    /// The dialogue entry of the resolved node or null if it could not be found.
    /// </returns>
    /// <exception cref="ArgumentNullException">
    /// May throw if required arguments are null.
    /// </exception>
    public abstract DialogueEntry Resolve(DialogueConversation currentConversation);
}
