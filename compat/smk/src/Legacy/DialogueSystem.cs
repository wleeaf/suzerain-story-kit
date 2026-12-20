// Story Kit (MIT). Stand-ins for the two Pixel Crushers Dialogue System types in SMK 2.4's public signatures
// (ConversationNodeSelector.Resolve, InjectedConversationNode). Suzerain 4.0 has no Dialogue System: a selector names a
// node of the game's flow graph, which the runtime finds when it compiles the injections.
// A mod that names these types (a selector of its own, InjectedConversationNode) is retargeted to them when it loads.
[assembly: StoryKit.Foreign.ForeignTypeMap("Il2CppPixelCrushers.DialogueSystem.DialogueEntry", "SuzerainModdingKit.Legacy.DialogueEntry")]
[assembly: StoryKit.Foreign.ForeignTypeMap("Il2CppPixelCrushers.DialogueSystem.Conversation", "SuzerainModdingKit.Legacy.Conversation")]

namespace SuzerainModdingKit.Legacy;

/// <summary>A conversation, by its 3.1 title (the 4.0 dialogue key).</summary>
public sealed class Conversation
{
    public string Title { get; }
    public Conversation(string title) { Title = title; }
    public override string ToString() => Title ?? "";
}

/// <summary>A node a selector names: a node of the game by its articy id, a node a mod injected by its name, or the
/// start of a conversation.</summary>
public sealed class DialogueEntry
{
    public string ArticyId { get; }
    public string NodeName { get; }
    public string ConversationTitle { get; }
    public bool IsStart { get; }

    public DialogueEntry(string articyId, string nodeName, string conversationTitle, bool isStart)
    {
        ArticyId = articyId; NodeName = nodeName; ConversationTitle = conversationTitle; IsStart = isStart;
    }

    public override string ToString() => IsStart ? $"start of {ConversationTitle}" : ArticyId ?? NodeName ?? "";
}
