using System;
using System.Collections.Generic;
using System.Reflection;

namespace StoryKit.Foreign;

/// <summary>
/// Every call into a foreign mod goes through its fence: an exception is logged with the mod's name and where it
/// happened; after <see cref="MaxErrors"/> (or one at start-up) the mod is switched off for the session, its Harmony
/// patches are taken back, and the game and the other mods go on.
/// </summary>
public sealed class Fence
{
    public const int MaxErrors = 5;
    public string Name { get; }
    public IForeignLog Log { get; }
    /// <summary>The mod's assembly, whose Harmony patches go when it is switched off.</summary>
    public Assembly Assembly { get; }
    public int Errors { get; private set; }
    /// <summary>Nothing of the mod runs: it was switched off after errors, or by the player (<see cref="Paused"/>).</summary>
    public bool Off => _off || Paused;
    bool _off;
    /// <summary>The player switched the mod off (the main menu's Mods page); it goes on where it was when on again. Its
    /// Harmony patches are the runtime's to take off and put back (<see cref="PatchShelf"/>).</summary>
    public bool Paused { get; internal set; }
    /// <summary>Why it was switched off.</summary>
    public string Reason { get; private set; }
    /// <summary>Raised once when the mod is switched off.</summary>
    public event Action<Fence> SwitchedOff;

    public Fence(string name, IForeignLog log, Assembly assembly)
    {
        Name = name;
        Log = log;
        Assembly = assembly;
    }

    /// <summary>Runs <paramref name="call"/>; false when the mod is off or the call threw.</summary>
    /// <param name="fatal">An exception switches the mod off at once (start-up: the mod is half set up).</param>
    public bool Run(string where, Action call, bool fatal = false)
    {
        if (Off) return false;
        var outer = ForeignHost.Enter(this, where);
        try { call(); return true; }
        catch (Exception e) { Fail(e, where, fatal); return false; }
        finally { ForeignHost.Leave(outer); }
    }

    /// <summary>The runtime's: this mod's StoryKit.ModContext (<see cref="ForeignHost.EnterAsync"/>).</summary>
    internal object Async = null;

    ForeignContext _context;
    /// <summary>This mod's context (<see cref="ForeignHost.Current"/> while it runs).</summary>
    public ForeignContext Context => _context ??= new ForeignContext(this, ForeignHost.ModuleOf(Assembly), Assembly);

    public void Fail(Exception e, string where, bool fatal = false)
    {
        while (e is TargetInvocationException { InnerException: not null } t) e = t.InnerException;
        Errors++;
        if (Errors <= MaxErrors) Log.Error($"{where}: {Describe(e)}");
        if (!Off && (fatal || Errors >= MaxErrors))
            SwitchOff(fatal ? $"it failed in {where} ({e.GetType().Name}: {e.Message})" : $"{Errors} errors, the last in {where} ({e.GetType().Name}: {e.Message})");
    }

    public void SwitchOff(string reason)
    {
        if (_off) return;
        _off = true;
        Reason = reason;
        int n = 0;
        try { n = ForeignHost.Unpatch(Assembly); } catch { }
        Log.Error($"{Name} is switched off for this session: {reason}." + (n > 0 ? $" Its {n} Harmony patch(es) were taken back." : ""));
        try { SwitchedOff?.Invoke(this); } catch { }
    }

    /// <summary>An exception with the frames that matter: a missing member names what the game no longer has.</summary>
    public static string Describe(Exception e)
    {
        var s = $"{e.GetType().Name}: {e.Message}";
        if (e is MissingMemberException or TypeLoadException or System.IO.FileNotFoundException or System.IO.FileLoadException)
            s += " (the mod was made for another version of the game, or of its loader)";
        var stack = e.StackTrace;
        if (!string.IsNullOrEmpty(stack))
        {
            var lines = new List<string>();
            foreach (var l in stack.Split('\n'))
            {
                if (l.Contains("StoryKit.Foreign.Fence") || l.Contains("ModKit.Runtime.")) continue;
                lines.Add(l.TrimEnd('\r'));
                if (lines.Count >= 6) break;
            }
            if (lines.Count > 0) s += "\n" + string.Join("\n", lines);
        }
        return s;
    }
}
