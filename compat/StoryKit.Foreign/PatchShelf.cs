using System;
using System.Collections.Generic;
using System.Linq;
using System.Reflection;
using HarmonyLib;

namespace StoryKit.Foreign;

/// <summary>
/// The Harmony patches of a mod the player switched off: taken off the game's methods, kept, and put back when the mod is
/// switched on again, each with the priority and order it had.
/// </summary>
public static class PatchShelf
{
    readonly record struct Kept(MethodBase Original, Patch Patch, HarmonyPatchType Kind);
    static readonly Dictionary<Assembly, List<Kept>> Shelf = new();

    /// <summary>Takes off every patch whose patch method is in <paramref name="a"/>; returns how many.</summary>
    public static int Take(Assembly a)
    {
        if (a == null) return 0;
        var kept = new List<Kept>();
        foreach (var original in Harmony.GetAllPatchedMethods().ToList())
        {
            Patches info;
            try { info = Harmony.GetPatchInfo(original); } catch { continue; }
            if (info == null) continue;
            foreach (var (list, kind) in new[] { (info.Prefixes, HarmonyPatchType.Prefix), (info.Postfixes, HarmonyPatchType.Postfix), (info.Transpilers, HarmonyPatchType.Transpiler),
                         (info.Finalizers, HarmonyPatchType.Finalizer), (info.ILManipulators, HarmonyPatchType.ILManipulator) })
                foreach (var p in list.Where(p => p.PatchMethod != null && ForeignAdapters.OriginalOf(p.PatchMethod)?.DeclaringType?.Assembly == a))
                    kept.Add(new(original, p, kind));
        }
        int n = 0;
        if (!Shelf.TryGetValue(a, out var shelf)) Shelf[a] = shelf = new();
        foreach (var k in kept)
        {
            try { new Harmony(k.Patch.owner).Unpatch(k.Original, k.Patch.PatchMethod); shelf.Add(k); n++; }
            catch { }
        }
        return n;
    }

    /// <summary>Puts the patches of <paramref name="a"/> back; returns how many are on again, and what kept the others off.</summary>
    public static int PutBack(Assembly a, List<string> problems)
    {
        if (a == null || !Shelf.Remove(a, out var shelf)) return 0;
        int n = 0;
        foreach (var k in shelf)
        {
            var m = new HarmonyMethod(ForeignAdapters.OriginalOf(k.Patch.PatchMethod)) { priority = k.Patch.priority, before = k.Patch.before, after = k.Patch.after, debug = k.Patch.debug };
            try
            {
                var p = new Harmony(k.Patch.owner).CreateProcessor(k.Original);
                switch (k.Kind)
                {
                    case HarmonyPatchType.Prefix: p.AddPrefix(m); break;
                    case HarmonyPatchType.Postfix: p.AddPostfix(m); break;
                    case HarmonyPatchType.Transpiler: p.AddTranspiler(m); break;
                    case HarmonyPatchType.Finalizer: p.AddFinalizer(m); break;
                    default: p.AddILManipulator(m); break;
                }
                p.Patch();
                n++;
            }
            catch (Exception e) { problems?.Add($"{k.Original.DeclaringType?.Name}.{k.Original.Name}: {e.GetBaseException().Message}"); }
        }
        return n;
    }
}
