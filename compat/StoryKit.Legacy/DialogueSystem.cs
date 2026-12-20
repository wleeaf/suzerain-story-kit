// Story Kit (MIT). Suzerain 3.1 ran its conversations on the Pixel Crushers Dialogue System; 4.0 has its own flow and no
// Dialogue System. These stand in for the Dialogue System types 3.1 mods name, with the members such mods read, made
// from what 4.0 has. Written from the public member names only.
using System;
using System.Collections.Generic;
using Il2Cpp;
using StoryKit.Foreign;

[assembly: ForeignTypeMap("Il2CppPixelCrushers.DialogueSystem.Subtitle", "StoryKit.Legacy.DialogueSystem.Subtitle")]
[assembly: ForeignTypeMap("Il2CppPixelCrushers.DialogueSystem.FormattedText", "StoryKit.Legacy.DialogueSystem.FormattedText")]
[assembly: ForeignTypeMap("Il2CppPixelCrushers.DialogueSystem.CharacterInfo", "StoryKit.Legacy.DialogueSystem.CharacterInfo")]
[assembly: ForeignTypeMap("Il2CppPixelCrushers.DialogueSystem.DialogueEntry", "StoryKit.Legacy.DialogueSystem.DialogueEntry")]
[assembly: ForeignTypeMap("Il2CppPixelCrushers.DialogueSystem.Conversation", "StoryKit.Legacy.DialogueSystem.Conversation")]
// 3.1's OnConversationLine(Subtitle) is 4.0's OnConversationLine(DialogueLine), on the same handlers.
[assembly: ForeignAdapter(typeof(StoryKit.Legacy.DialogueSystem.Subtitle), "Il2Cpp.DialogueLine", nameof(StoryKit.Legacy.DialogueSystem.Subtitle.From))]

namespace StoryKit.Legacy.DialogueSystem;

/// <summary>A line of a conversation as it is shown (3.1: PixelCrushers.DialogueSystem.Subtitle).</summary>
public class Subtitle
{
    public CharacterInfo speakerInfo { get; set; }
    public CharacterInfo listenerInfo { get; set; }
    public FormattedText formattedText { get; set; }
    public DialogueEntry dialogueEntry { get; set; }
    public string sequence { get; set; } = "";
    public string responseMenuSequence { get; set; } = "";
    public string entrytag { get; set; } = "";
    /// <summary>The 4.0 line this was made from (an Il2Cpp.DialogueLine), or null.</summary>
    public object Source { get; set; }

    public Subtitle() { }

    public Subtitle(CharacterInfo speakerInfo, CharacterInfo listenerInfo, FormattedText formattedText, string sequence, string responseMenuSequence, DialogueEntry dialogueEntry)
    {
        this.speakerInfo = speakerInfo;
        this.listenerInfo = listenerInfo;
        this.formattedText = formattedText;
        this.sequence = sequence ?? "";
        this.responseMenuSequence = responseMenuSequence ?? "";
        this.dialogueEntry = dialogueEntry;
    }

    /// <summary>The 3.1 view of a 4.0 line: the speaker as the game's character data has them (their name in the
    /// database, as 3.1 had it), the text, and the node as an entry whose two numbers are the halves of its articy id.</summary>
    public static Subtitle From(DialogueLine line)
    {
        if (line == null) return null;
        string speaker = null, text = null, menu = null, node = null;
        bool player = false;
        try { speaker = line.Speaker; } catch { }
        try { text = line.Text; } catch { }
        try { menu = line.MenuText; } catch { }
        try { node = line.NodeId; } catch { }
        try { player = line.IsPlayerLine; } catch { }
        var entry = DialogueEntry.FromNode(node, text, menu);
        return new Subtitle
        {
            speakerInfo = CharacterInfo.FromSpeaker(speaker, player),
            listenerInfo = null,
            formattedText = new FormattedText(text ?? ""),
            dialogueEntry = entry,
            Source = line,
        };
    }

    public override string ToString() => $"{speakerInfo?.Name}: {formattedText?.text}";
}

/// <summary>A line's text (3.1: PixelCrushers.DialogueSystem.FormattedText).</summary>
public class FormattedText
{
    public string text { get; set; } = "";
    public bool italic { get; set; }
    public int position { get; set; } = -1;
    public bool forceMenu { get; set; }
    public bool forceAuto { get; set; }
    public int pic { get; set; }
    public int picOverride { get; set; }

    public FormattedText() { }
    public FormattedText(string text) { this.text = text ?? ""; }
    public static FormattedText Parse(string text) => new(text);
    public override string ToString() => text;
}

/// <summary>Who speaks (3.1: PixelCrushers.DialogueSystem.CharacterInfo).</summary>
public class CharacterInfo
{
    /// <summary>A number for the character, the same each time (3.1 had actor ids; 4.0 names characters by articy id).</summary>
    public int id { get; set; }
    /// <summary>The character's name in the game's data ("Narrator", "Player_Romus", "Anton Rayne (R)"), as in 3.1.</summary>
    public string nameInDatabase { get; set; }
    /// <summary>The name on screen.</summary>
    public string Name { get; set; }
    public bool isPlayer { get; set; }
    public bool IsPlayer => isPlayer;
    public bool IsNPC => !isPlayer;
    /// <summary>The 4.0 id of the character (an articy id).</summary>
    public string ArticyId { get; set; }

    public CharacterInfo() { }

    static readonly Dictionary<string, (string name, string shown, bool player)> Known = new(StringComparer.Ordinal);

    public static CharacterInfo FromSpeaker(string speaker, bool playerLine)
    {
        var (name, shown, player) = Resolve(speaker);
        return new CharacterInfo
        {
            id = StableId(speaker),
            nameInDatabase = name,
            Name = string.IsNullOrEmpty(shown) ? name : shown,
            isPlayer = player || playerLine,
            ArticyId = speaker,
        };
    }

    static (string, string, bool) Resolve(string speaker)
    {
        if (string.IsNullOrEmpty(speaker)) return ("", "", false);
        lock (Known)
            if (Known.TryGetValue(speaker, out var k)) return k;
        (string, string, bool) r = (speaker, "", false);
        try
        {
            var ch = VeinsRuntimeManager.Entities?.GetById(speaker)?.TryCast<CharacterData>();
            if (ch != null) r = (ch.NameInDatabase ?? speaker, ch.CharacterName ?? "", ch.CharacterProperties?.IsPlayer ?? false);
        }
        catch { }
        lock (Known) Known[speaker] = r;
        return r;
    }

    internal static int StableId(string s)
    {
        if (string.IsNullOrEmpty(s)) return 0;
        uint h = 2166136261;
        foreach (var c in s) h = (h ^ c) * 16777619;
        return (int)(h & 0x7FFFFFFF) | 1;
    }
}

/// <summary>A node of a conversation (3.1: PixelCrushers.DialogueSystem.DialogueEntry). Made from a 4.0 line, its numbers
/// come from the node's articy id (0xAAAAAAAABBBBBBBB: conversationID from A, id from B), the same each time the node is
/// shown. A Suzerain Modding Kit selector names a node with <see cref="ArticyId"/>, <see cref="NodeName"/> or
/// <see cref="IsStart"/>.</summary>
public class DialogueEntry
{
    public int id { get; set; }
    public int conversationID { get; set; }
    public bool isRoot { get; set; }
    public bool isGroup { get; set; }
    public string Title { get; set; } = "";
    public string DialogueText { get; set; } = "";
    public string currentDialogueText { get; set; } = "";
    public string MenuText { get; set; } = "";
    public string currentMenuText { get; set; } = "";
    public string Sequence { get; set; } = "";
    public string ArticyId { get; set; }
    public string NodeName { get; set; }
    public string ConversationTitle { get; set; }
    public bool IsStart { get; set; }

    public DialogueEntry() { }

    public DialogueEntry(string articyId, string nodeName, string conversationTitle, bool isStart)
    {
        ArticyId = articyId; NodeName = nodeName; ConversationTitle = conversationTitle; IsStart = isStart; isRoot = isStart;
        Title = articyId ?? nodeName ?? "";
        SetIds(articyId);
    }

    public static DialogueEntry FromNode(string nodeId, string text, string menuText)
    {
        var e = new DialogueEntry
        {
            ArticyId = nodeId,
            Title = nodeId ?? "",
            DialogueText = text ?? "",
            currentDialogueText = text ?? "",
            MenuText = menuText ?? "",
            currentMenuText = menuText ?? "",
        };
        e.SetIds(nodeId);
        return e;
    }

    void SetIds(string articyId)
    {
        if (string.IsNullOrEmpty(articyId)) return;
        var hex = articyId.StartsWith("0x", StringComparison.OrdinalIgnoreCase) ? articyId.Substring(2) : articyId;
        if (ulong.TryParse(hex, System.Globalization.NumberStyles.HexNumber, null, out var v))
        {
            conversationID = (int)((v >> 32) & 0x7FFFFFFF);
            id = (int)(v & 0x7FFFFFFF);
        }
        else
        {
            conversationID = 1;
            id = CharacterInfo.StableId(articyId);
        }
    }

    public override string ToString() => IsStart ? $"start of {ConversationTitle}" : ArticyId ?? NodeName ?? Title ?? "";
}

/// <summary>A conversation (3.1: PixelCrushers.DialogueSystem.Conversation), by its title (the 4.0 dialogue key).</summary>
public class Conversation
{
    public int id { get; set; }
    public string Title { get; set; }
    public List<DialogueEntry> dialogueEntries { get; set; } = new();

    public Conversation() { }
    public Conversation(string title) { Title = title; id = CharacterInfo.StableId(title); }
    public override string ToString() => Title ?? "";
}
