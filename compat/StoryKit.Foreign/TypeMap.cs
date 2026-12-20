using System;

namespace StoryKit.Foreign;

/// <summary>
/// On a stand-in assembly (in KitLoader/Mods/libs or libs/compat): mods' references to the type <c>from</c> (a full
/// name as the mods were compiled against it, e.g. "Il2CppPixelCrushers.DialogueSystem.DialogueEntry") are rewritten to
/// the type <c>to</c> (a full name of a top-level type in this assembly) when the runtime retargets them. Nested types
/// follow their declaring type. The runtime reads these from the file without loading it, before any mod runs.
/// </summary>
[AttributeUsage(AttributeTargets.Assembly, AllowMultiple = true)]
public sealed class ForeignTypeMapAttribute : Attribute
{
    public ForeignTypeMapAttribute(string from, string to)
    {
        From = from;
        To = to;
    }

    public string From { get; }
    public string To { get; }
}
