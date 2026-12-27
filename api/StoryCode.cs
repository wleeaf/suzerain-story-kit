using System;
using System.IO;

namespace StoryKit;

/// <summary>
/// The code of a story mod. Put a class that derives from this in <c>StoryMods/&lt;mod&gt;/code/*.cs</c>; the Story Kit
/// compiles the mod's code when the game starts (only again when a file changes) and makes one instance of every such
/// class.
/// <code>
/// public class Loan : StoryCode
/// {
///     public override void Start()
///     {
///         Story.DecisionFinished += d => { if (d.Is("MyMod_Loan") &amp;&amp; d.Chose("Accept")) Vars.Set("MyMod.LoanTaken", true); };
///     }
/// }
/// </code>
/// Everything a mod's code does is fenced: an exception is caught, logged with the mod's name and file, and after a few
/// the mod's code is switched off; the game and the other mods go on. What follows an <c>await</c> runs on the game's main
/// thread, fenced the same; a timer's callback or a thread of the mod's own is not (docs/code.md, "How it runs").
/// </summary>
public abstract class StoryCode
{
    /// <summary>The mod this code belongs to: its id, name, version and folder.</summary>
    public ModInfo Mod { get; internal set; }

    /// <summary>Writes to the game's log (KitLoader's log file), marked with the mod's name.</summary>
    public ModLog Log { get; internal set; }

    /// <summary>Once, when the game has loaded its database (with every story mod's data in it), before the main menu.
    /// Subscribe to <see cref="Story"/>'s events and read <see cref="Settings"/> here.</summary>
    public virtual void Start() { }

    /// <summary>Every frame, from the main menu on. Keep it light.</summary>
    public virtual void Update() { }

    /// <summary>The player switched the mod off on the main menu's Mods page. From here on none of its code runs: no events, no
    /// <see cref="Update"/>, no Harmony patches, no components of its own. Put back what else it changed in the game here.</summary>
    public virtual void SwitchedOff() { }

    /// <summary>The player switched the mod on again after <see cref="SwitchedOff"/>, in the same session. <see cref="Start"/> isn't
    /// called again; what it subscribed to works again by itself.</summary>
    public virtual void SwitchedOn() { }
}

/// <summary>A story mod, as its mod.json describes it.</summary>
public sealed class ModInfo
{
    /// <summary>mod.json's "id".</summary>
    public string Id { get; }
    /// <summary>mod.json's "name".</summary>
    public string Name { get; }
    /// <summary>mod.json's "version".</summary>
    public string Version { get; }
    /// <summary>The mod's folder, <c>&lt;game&gt;/StoryMods/&lt;mod&gt;</c>.</summary>
    public string Folder { get; }

    internal ModInfo(string id, string name, string version, string folder) { Id = id; Name = name; Version = version; Folder = folder; }

    /// <summary>The full path of a file in the mod's folder (<c>File("data/notes.txt")</c>).</summary>
    public string File(string relativePath) => Path.Combine(Folder, relativePath.Replace('\\', Path.DirectorySeparatorChar).Replace('/', Path.DirectorySeparatorChar));

    /// <inheritdoc/>
    public override string ToString() => $"{Name} {Version}";
}

/// <summary>A mod's log: lines go to the game's log, marked with the mod's name. Safe to call from any thread (a
/// background task, a timer, a network callback): lines are written one at a time, whole.</summary>
public sealed class ModLog
{
    readonly Action<int, string> _write;
    readonly object _lock = new();
    internal ModLog(Action<int, string> write) => _write = write;

    /// <summary>A line of information.</summary>
    public void Info(string message) => Write(0, message);
    /// <summary>Something odd that the mod can live with.</summary>
    public void Warn(string message) => Write(1, message);
    /// <summary>Something that went wrong.</summary>
    public void Error(string message) => Write(2, message);

    void Write(int level, string message)
    {
        // Logging must never take the mod (or a background thread) down.
        try { lock (_lock) _write(level, message ?? ""); }
        catch { }
    }
}
