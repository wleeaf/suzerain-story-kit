using HarmonyLib;
using Il2CppMoonSharp.Interpreter;

namespace ModKit.Runtime;

/// <summary>
/// The game runs every condition and instruction it evaluates through MoonSharp's <c>Script.DoString</c>. MoonSharp
/// compiles each call into the script's one shared bytecode list and keeps its source text, for its debugger, for as
/// long as the script lives. Neither is ever freed. A conditional instruction is checked again after every step and
/// story fragment, so the same strings are compiled again and again and memory grows all game long. With a mod's
/// texts kept up to date (a long instruction that runs on every check) it grew past 20 GB in half an hour.
/// Here the compiled chunk of each string is kept and called again, which is what <c>DoString</c> does after it
/// compiles (load, then call with no arguments). A string is compiled once, and memory stays flat for the game's own
/// checks too. Strings that bring their own global table go to the game's own path. A long string (over 64 KB: a mod's
/// text kept up to date, or the save's variable dump, which runs once per load) is kept by a hash of it, not by a copy
/// of its text. Until stage 13 such strings went to the game's own path, and a text of 154 KB checked after every step
/// and scene was compiled and kept again each time.
/// </summary>
[HarmonyPatch(typeof(Script), nameof(Script.DoString))]
static class LuaChunkCache
{
    /// <summary>Longer strings are kept by a hash (<see cref="LongKey"/>), not by a copy of the text.</summary>
    const int MaxLength = 64 * 1024;
    /// <summary>Above this many distinct strings in one script, the cache starts over (a safety valve: the game's strings
    /// come from its data and repeat, so a run never gets near it).</summary>
    const int MaxEntries = 50000;
    static System.IntPtr _script;
    static readonly Dictionary<string, DynValue> _chunks = new();
    internal static int Hits, Compiled;

    static bool Prefix(Script __instance, string code, Table globalContext, string codeFriendlyName, ref DynValue __result)
    {
        if (globalContext != null || code == null) return true;
        // A new game or a loaded save makes a new script: chunks of the old one would run against its globals.
        if (__instance.Pointer != _script) { _chunks.Clear(); _script = __instance.Pointer; GameBridge.Install(__instance); }
        var key = code.Length > MaxLength ? LongKey(code) : code;
        if (!_chunks.TryGetValue(key, out var fn))
        {
            if (_chunks.Count >= MaxEntries) _chunks.Clear();
            fn = __instance.LoadString(code, null, codeFriendlyName);
            _chunks[key] = fn;
            Compiled++;
        }
        else Hits++;
        __result = __instance.Call(fn);
        return false;
    }

    /// <summary>A long string's key: its length and the SHA-256 of its text, after a "\u0001" no Lua source starts with,
    /// so it can't be taken for a short string kept as itself.</summary>
    internal static string LongKey(string code)
    {
        System.Span<byte> h = stackalloc byte[32];
        System.Security.Cryptography.SHA256.HashData(System.Runtime.InteropServices.MemoryMarshal.AsBytes(code.AsSpan()), h);
        return "\u0001" + code.Length + ":" + System.Convert.ToHexString(h);
    }
}
