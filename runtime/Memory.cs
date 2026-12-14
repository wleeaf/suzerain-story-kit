using System.Diagnostics;
using System.Runtime;
using HarmonyLib;
using Il2Cpp;

namespace ModKit.Runtime;

/// <summary>
/// Gives memory back after the game's busiest moment. The merge works on copies of the database files (the dialogue
/// file alone is 137 MB of UTF-8), and once the game has parsed them it drops its own texts too
/// (<c>VeinsDatabaseManager.DropConsumedJson</c>). Both are garbage then, but neither collector looks again for a
/// while: .NET keeps its heap at the merge's peak until an allocation asks for a full collection, and the game's
/// collector keeps the dropped texts until it needs room. The process stayed about 2 GB above what it needs while
/// playing, until a later turn happened to set off both, and a save loaded on top of it went past 6 GB.
/// Here both collect once, at the two moments the garbage is made.
/// </summary>
public static class Memory
{
    /// <summary>The process's working set, in MB.</summary>
    public static long WorkingSetMB() { try { return Process.GetCurrentProcess().WorkingSet64 >> 20; } catch { return -1; } }

    /// <summary>A full .NET collection that also compacts the large object heap (the big texts live there), and,
    /// with <paramref name="game"/>, one of the game's own heap.</summary>
    public static void Trim(string why, bool game)
    {
        try
        {
            var sw = Stopwatch.StartNew();
            long before = WorkingSetMB();
            if (game) Il2CppSystem.GC.Collect();
            GCSettings.LargeObjectHeapCompactionMode = GCLargeObjectHeapCompactionMode.CompactOnce;
            GC.Collect(2, GCCollectionMode.Forced, blocking: true, compacting: true);
            GC.WaitForPendingFinalizers();
            Plugin.Log.Msg($"Memory after {why}: {before} -> {WorkingSetMB()} MB (.NET heap {GC.GetTotalMemory(false) >> 20} MB), in {sw.ElapsedMilliseconds} ms.");
        }
        catch (Exception e) { Plugin.Log.Warning("Memory: " + e.Message); }
    }
}

/// <summary>The game has parsed its database and dropped the texts (its own and the merged ones).</summary>
[HarmonyPatch(typeof(VeinsDatabaseManager), nameof(VeinsDatabaseManager.DropConsumedJson))]
static class MemoryAfterDatabase
{
    static void Postfix() => Memory.Trim("the database loaded", game: true);
}
