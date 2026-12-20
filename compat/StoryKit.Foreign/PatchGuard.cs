using System;
using System.Collections.Generic;
using System.Linq;
using System.Reflection;
using HarmonyLib;

namespace StoryKit.Foreign;

/// <summary>
/// Makes a Harmony patch that fails leave nothing behind. HarmonyX adds a new patch to its record of the method first
/// and builds the patched method after; when the build fails (a transpiler that throws, a prefix whose parameters don't
/// match, a method this game's IL2CPP build can't take), the exception goes to the mod but the record keeps the broken
/// patch, so every later patch of that method, by any mod or by the kit, fails the same way. A mod that catches the
/// exception itself never tells anyone.
///
/// The guard wraps the one place every patch and unpatch goes through (PatchFunctions.UpdateWrapper): after a build
/// that works it notes the method's patches; after one that fails it puts the record back to those, rebuilds the method
/// from them, says in the mod's log which patches were taken back, and lets the exception go on to the mod as before.
/// Before each build it also gives a patch written against a stand-in type its wrapper (<see cref="ForeignAdapters"/>).
/// </summary>
public static class PatchGuard
{
    public const string HarmonyId = "storykit.patchguard";
    static readonly object Lock = new();
    /// <summary>The patches each method was last built with: prefixes, postfixes, transpilers, finalizers, IL manipulators.</summary>
    static readonly Dictionary<MethodBase, Patch[][]> Built = new();
    static MethodInfo _updateWrapper;
    [ThreadStatic] static bool _rebuilding;

    public static bool Installed => _updateWrapper != null;
    /// <summary>How many failed patches were taken back this session.</summary>
    public static int TakenBack { get; private set; }

    /// <summary>Called with the method, the patches taken back and the error, after a failed patch was undone.</summary>
    public static event Action<MethodBase, IReadOnlyList<Patch>, Exception> Undone;

    /// <summary>Installs the guard once; false (with the reason in <paramref name="error"/>) if this HarmonyX has no
    /// UpdateWrapper to wrap.</summary>
    public static bool Install(out string error)
    {
        error = null;
        lock (Lock)
        {
            if (_updateWrapper != null) return true;
            var target = typeof(Harmony).Assembly.GetType("HarmonyLib.PatchFunctions")?.GetMethod("UpdateWrapper",
                BindingFlags.Static | BindingFlags.NonPublic | BindingFlags.Public, null, new[] { typeof(MethodBase), typeof(PatchInfo) }, null);
            if (target == null) { error = "HarmonyLib.PatchFunctions.UpdateWrapper(MethodBase, PatchInfo) not found"; return false; }
            // What is patched already was built: those are the patches to go back to.
            foreach (var m in Harmony.GetAllPatchedMethods().ToList())
            {
                Patches p;
                try { p = Harmony.GetPatchInfo(m); } catch { continue; }
                if (p != null) Built[m] = new[] { p.Prefixes.ToArray(), p.Postfixes.ToArray(), p.Transpilers.ToArray(), p.Finalizers.ToArray(), p.ILManipulators.ToArray() };
            }
            try
            {
                new Harmony(HarmonyId).Patch(target,
                    prefix: new HarmonyMethod(typeof(PatchGuard).GetMethod(nameof(Prefix), BindingFlags.Static | BindingFlags.NonPublic)),
                    finalizer: new HarmonyMethod(typeof(PatchGuard).GetMethod(nameof(Finalizer), BindingFlags.Static | BindingFlags.NonPublic)));
            }
            catch (Exception e) { error = e.Message; return false; }
            _updateWrapper = target;
            // A mod sees its own patch methods, not the wrappers of adapted ones (ForeignAdapters), when it unpatches
            // one or asks Harmony what is patched.
            try
            {
                var h = new Harmony(HarmonyId);
                h.Patch(AccessTools.Method(typeof(PatchInfo), nameof(PatchInfo.RemovePatch), new[] { typeof(MethodInfo) }),
                    postfix: new HarmonyMethod(typeof(PatchGuard).GetMethod(nameof(RemovePatchPostfix), BindingFlags.Static | BindingFlags.NonPublic)));
                var report = new HarmonyMethod(typeof(PatchGuard).GetMethod(nameof(GetPatchInfoPostfix), BindingFlags.Static | BindingFlags.NonPublic));
                h.Patch(AccessTools.Method(typeof(PatchProcessor), nameof(PatchProcessor.GetPatchInfo), new[] { typeof(MethodBase) }), postfix: report);
                h.Patch(AccessTools.Method(typeof(Harmony), nameof(Harmony.GetPatchInfo), new[] { typeof(MethodBase) }), postfix: report);
            }
            catch (Exception e) { error = "unpatching an adapted patch by its method won't find it: " + e.Message; }
            return true;
        }
    }

    static Patch[][] Snapshot(PatchInfo i) => new[] { i.prefixes, i.postfixes, i.transpilers, i.finalizers, i.ilmanipulators };

    // Harmony matches the parameters by name: UpdateWrapper(MethodBase original, PatchInfo patchInfo).
    // Before the build: a patch written against a stand-in type gets its wrapper (ForeignAdapters).
    static void Prefix(MethodBase original, PatchInfo patchInfo)
    {
        if (_rebuilding || original == null || patchInfo == null) return;
        try { ForeignAdapters.Adapt(original, patchInfo); } catch { }
    }

    static void RemovePatchPostfix(PatchInfo __instance, MethodInfo patch)
    {
        try { ForeignAdapters.RemovedPatch(__instance, patch); } catch { }
    }

    static void GetPatchInfoPostfix(ref Patches __result)
    {
        try { __result = ForeignAdapters.Reported(__result); } catch { }
    }

    static Exception Finalizer(Exception __exception, MethodBase original, PatchInfo patchInfo)
    {
        if (original == null || patchInfo == null) return __exception;
        lock (Lock)
        {
            if (__exception == null)
            {
                Built[original] = Snapshot(patchInfo);
                return null;
            }
            if (_rebuilding) return __exception;
            Built.TryGetValue(original, out var last);
            last ??= new[] { new Patch[0], new Patch[0], new Patch[0], new Patch[0], new Patch[0] };
            var keep = new HashSet<Patch>(last.SelectMany(a => a));
            var dropped = Snapshot(patchInfo).SelectMany(a => a ?? new Patch[0]).Where(p => !keep.Contains(p)).ToList();
            patchInfo.prefixes = last[0];
            patchInfo.postfixes = last[1];
            patchInfo.transpilers = last[2];
            patchInfo.finalizers = last[3];
            patchInfo.ilmanipulators = last[4];
            // The failed build may have left the method half switched over: build it again from the patches that worked.
            _rebuilding = true;
            try { _updateWrapper.Invoke(null, new object[] { original, patchInfo }); }
            catch { }
            finally { _rebuilding = false; }
            TakenBack += dropped.Count;
            try { Report(original, dropped, __exception); } catch { }
            try { Undone?.Invoke(original, dropped, __exception); } catch { }
        }
        return __exception;
    }

    static void Report(MethodBase original, List<Patch> dropped, Exception e)
    {
        e = e.GetBaseException();
        var target = $"{original.DeclaringType?.FullName}.{original.Name}";
        foreach (var byOwner in dropped.GroupBy(p => ForeignAdapters.OriginalOf(p.PatchMethod)?.DeclaringType?.Assembly))
        {
            var ctx = ForeignHost.ContextOf(byOwner.Key) ?? ForeignHost.Current;
            var log = ctx?.Fence?.Log ?? ForeignHost.Log(ctx?.Name ?? byOwner.Key?.GetName().Name ?? "Harmony");
            var names = string.Join(", ", byOwner.Select(p => ForeignAdapters.OriginalOf(p.PatchMethod)).Select(m => $"{m?.DeclaringType?.Name}.{m?.Name}"));
            log.Warning($"Its Harmony patch of {target} ({names}) failed and was taken back, so the method keeps the patches it had and other mods can still patch it. The error: {e.GetType().Name}: {FirstLine(e.Message)}");
        }
    }

    static string FirstLine(string s)
    {
        if (string.IsNullOrEmpty(s)) return s;
        int n = s.IndexOf('\n');
        return n < 0 ? s : s.Substring(0, n).TrimEnd('\r');
    }
}
