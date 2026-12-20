using System;
using System.IO;
using System.Reflection;

namespace StoryKit.Foreign;

/// <summary>
/// Which foreign mod is running right now: set around every call a stand-in loader makes into a mod (each lifecycle
/// callback, a BepInEx plugin's Load, a coroutine step, a MelonEvents handler), so code the mod calls into (a
/// SuzerainModdingKit stand-in, the Story Kit API) can tell who is calling without being told. Read it with
/// <see cref="ForeignHost.Current"/>; outside such a call (a Harmony patch of the mod that the game calls) use
/// <see cref="ForeignHost.ContextOf"/> with the calling assembly.
/// </summary>
public sealed class ForeignContext
{
    internal ForeignContext(Fence fence, ForeignModule module, Assembly assembly)
    {
        Fence = fence;
        Module = module;
        Assembly = assembly;
    }

    /// <summary>The mod's fence: report a failure with <c>Fence.Fail</c>, or check <c>Fence.Off</c>.</summary>
    public Fence Fence { get; }
    /// <summary>The mod's DLL as found and loaded (null for an assembly the runtime didn't load from StoryMods).</summary>
    public ForeignModule Module { get; }
    public Assembly Assembly { get; }
    /// <summary>The mod's name (MelonInfo / BepInPlugin), else its fence's, else its assembly's.</summary>
    public string Name => Module?.Name ?? Fence?.Name ?? Assembly?.GetName().Name;
    public string Version => Module?.Version;
    /// <summary>The callback running: "OnInitializeMelon", "Load", "coroutine X", ...; null outside one.</summary>
    public string Where { get; internal set; }
    /// <summary>The folder the mod was unpacked into (<see cref="ForeignModule.Root"/>), else StoryMods.</summary>
    public string Root => Module?.Root ?? ForeignHost.StoryMods;
    /// <summary>The folder holding the mod's DLL.</summary>
    public string Folder => Module?.Original is { } o ? Path.GetDirectoryName(o) : Root;
    /// <summary>A folder of the kit's for what the runtime keeps for this mod: StoryMods/.code/foreign-data/&lt;name&gt;.
    /// Not created until asked for with <see cref="DataDir(bool)"/>.</summary>
    public string DataDir(bool create = true)
    {
        var dir = Path.Combine(ForeignHost.StoryMods ?? ".", ".code", "foreign-data", ForeignHost.SafeName(Name ?? "unknown"));
        if (create) Directory.CreateDirectory(dir);
        return dir;
    }
    public override string ToString() => Where == null ? Name : $"{Name} ({Where})";
}
