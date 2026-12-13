using HarmonyLib;
using Il2Cpp;
using Il2CppInterop.Runtime;

namespace ModKit.Runtime;

/// <summary>
/// The game writes its story memory into saves (and into the snapshot it takes when a campaign starts) as Lua
/// assignments. For a text item it turns every double quote into a single quote instead of escaping it, so a text
/// with quotes in it comes back changed after any save or load: a codex entry copied from the game with $valueFrom,
/// <c>Russello "Rusty" Montoro</c>, reads <c>Russello 'Rusty' Montoro</c> once restored. This writes texts with the
/// quotes escaped (<c>\"</c>), which the game's loader (a Lua chunk) reads back unchanged; everything else is left to
/// the game. Saves written this way still load without the mod kit.
/// </summary>
public static class SaveText
{
    /// <summary>A text as a Lua string literal, as the game writes it but with quotes kept.</summary>
    public static string Literal(string s) =>
        "\"" + (s ?? "").Replace("\\", "\\\\").Replace("\"", "\\\"").Replace("\r", "\\r").Replace("\n", "\\n") + "\"";
}

[HarmonyPatch(typeof(VeinsSaveHelper), "GetFieldValueString")]
static class SaveKeepsQuotes
{
    static bool Prefix(Il2CppSystem.Object __0, ref string __result)
    {
        try
        {
            if (__0 == null || __0.GetIl2CppType().FullName != "System.String") return true;
            __result = SaveText.Literal(IL2CPP.Il2CppStringToManaged(__0.Pointer));
            return false;
        }
        catch { return true; }
    }
}
