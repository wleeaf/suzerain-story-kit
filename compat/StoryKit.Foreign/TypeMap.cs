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

/// <summary>
/// On a stand-in assembly: how to make one of its stand-in types from the game type that took its place. A mod's
/// Harmony patch whose parameter is <c>legacy</c> where the patched game method has <c>gameType</c> (by the parameter's
/// name, or the one parameter of that type) is run through a wrapper with the game's signature that calls
/// <c>converter</c> (a public static method of <c>legacy</c> taking the game value) and then the mod's method. Reflection
/// that looks for a game method by a parameter list naming <c>legacy</c> finds the one with <c>gameType</c>, and so does
/// a [HarmonyPatch] that lists it among its argument types.
/// </summary>
[AttributeUsage(AttributeTargets.Assembly, AllowMultiple = true)]
public sealed class ForeignAdapterAttribute : Attribute
{
    public ForeignAdapterAttribute(Type legacy, string gameType, string converter)
    {
        Legacy = legacy;
        GameType = gameType;
        Converter = converter;
    }

    public Type Legacy { get; }
    /// <summary>The game type's full name, as this game's interop names it ("Il2Cpp.DialogueLine").</summary>
    public string GameType { get; }
    public string Converter { get; }
}
