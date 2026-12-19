using System;
using System.Collections.Generic;
using System.ComponentModel;
using System.Reflection;

namespace StoryKit;

/// <summary>
/// The fence around a mod's Harmony patches. Mods don't call it: when the kit compiles a mod, it wraps the body of
/// every Harmony patch method (Prefix, Postfix and Finalizer in a [HarmonyPatch] class, and methods marked
/// [HarmonyPrefix], [HarmonyPostfix] or [HarmonyFinalizer]) in a try/catch that reports here. An exception inside a
/// patch is then counted like any other of the mod's errors, and the patch that threw is named once in the log; a
/// bool prefix that threw lets the game's own code run, and once the mod's code is switched off its patches step aside.
/// </summary>
[EditorBrowsable(EditorBrowsableState.Never)]
public sealed class PatchFence
{
    readonly Assembly _assembly;
    readonly HashSet<string> _told = new();
    Owner _owner;

    PatchFence(Assembly assembly) => _assembly = assembly;

    /// <summary>The fence of a mod's assembly (made once, by the code the kit adds).</summary>
    public static PatchFence For(Assembly assembly) => new(assembly ?? throw new ArgumentNullException(nameof(assembly)));

    Owner Owner => _owner ??= KitCore.OwnerOf(_assembly);

    /// <summary>Whether the mod's code is switched off: its patches then do nothing.</summary>
    public bool Off => Owner?.Disabled == true;

    /// <summary>A patch threw: counted toward the mod's errors; logged the first time for each patch.</summary>
    public void Failed(Exception error, string patch)
    {
        var owner = Owner;
        if (owner == null) { KitCore.RuntimeError?.Invoke($"the Harmony patch {patch}: {error}"); return; }
        bool first;
        lock (_told) first = _told.Add(patch);
        lock (owner) owner.Fail(error, $"the Harmony patch {patch}", quiet: !first);
    }
}
