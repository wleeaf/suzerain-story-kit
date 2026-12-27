using System;
using System.Collections.Generic;
using System.Reflection;

namespace StoryKit;

/// <summary>What the runtime plugs in behind the API: the game itself. Nothing here is public, so mods can't reach it
/// and the runtime may change it freely.</summary>
internal interface IGame
{
    bool InGame { get; }
    int Turn { get; }
    int StepNo { get; }
    string Pack { get; }
    bool HasVar(string name);
    /// <summary>Whether the game's data declares the variable (saves keep only declared ones).</summary>
    bool IsDeclared(string name);
    /// <summary>The names of every declared variable.</summary>
    System.Collections.Generic.IEnumerable<string> VarNames();
    object GetVar(string name);
    void SetVar(string name, object value);
    void Run(string code);
    bool Check(string rule);
    object Eval(string expression);
    void AddFunction(string name, Func<object[], object> fn, Owner owner);
    string SaveSlot(Owner owner);
    void SetSaveSlot(Owner owner, string json);
    string SettingsPath(Owner owner);
}

/// <summary>A mod's code as the fence sees it: who to blame, and whether it's still allowed to run.</summary>
internal sealed class Owner
{
    public readonly ModInfo Mod;
    public readonly ModLog Log;
    public int Errors;
    bool _failed;
    /// <summary>Its code doesn't run: it failed too often (for the session), or the player switched the mod off.</summary>
    public bool Disabled { get => _failed || Paused; set => _failed = value; }
    /// <summary>The player switched the mod off (the main menu's Mods page); its code waits until it is on again.</summary>
    public bool Paused;
    /// <summary>After this many exceptions the mod's code is switched off for the session.</summary>
    public const int MaxErrors = 5;

    /// <summary>Where what follows an <c>await</c> in the mod's code goes on (<see cref="MainThread"/>).</summary>
    public readonly ModContext Context;

    public Owner(ModInfo mod, ModLog log)
    {
        Mod = mod;
        Log = log;
        Context = new ModContext(run => KitCore.Posted(this, run), () => Disabled);
    }

    /// <summary>An exception from the mod's code: logged with where it happened; the mod is switched off after
    /// <see cref="MaxErrors"/>, or at once when <paramref name="fatal"/>.</summary>
    /// <param name="quiet">Counted, not logged (a Harmony patch that failed before: said once).</param>
    public void Fail(Exception e, string where, bool fatal = false, bool quiet = false)
    {
        if (e is TargetInvocationException t && t.InnerException != null) e = t.InnerException;
        Errors++;
        if (!quiet) Log.Error($"{where}: {e.GetType().Name}: {e.Message}\n{KitCore.Trim(e.StackTrace)}");
        if (!Disabled && (fatal || Errors >= MaxErrors))
        {
            Disabled = true;
            Log.Error(fatal ? $"{Mod.Name}'s code is switched off: it failed in {where}. The mod's data still plays."
                            : $"{Mod.Name}'s code is switched off after {Errors} errors. The mod's data still plays.");
            KitCore.OnDisabled?.Invoke(this, where, e.Message);
        }
    }
}

internal static class KitCore
{
    internal static IGame Game;
    /// <summary>Code assemblies → their mod.</summary>
    internal static readonly Dictionary<Assembly, Owner> Owners = new();
    /// <summary>A mod's code was switched off (for the load report and the main menu).</summary>
    internal static Action<Owner, string, string> OnDisabled;
    /// <summary>Errors from the runtime's side of the API (not the mods'): the runtime's own log.</summary>
    internal static Action<string> RuntimeError;

    internal static IGame G => Game ?? throw new InvalidOperationException("The Story Kit runtime is not running.");

    /// <summary>The mod whose code a delegate (an event handler, a function) belongs to.</summary>
    internal static Owner OwnerOf(Delegate d, Assembly caller)
    {
        Owner o = null;
        var asm = d?.Method?.DeclaringType?.Assembly;
        if (asm != null && Owners.TryGetValue(asm, out o)) return o;
        if (caller != null && Owners.TryGetValue(caller, out o)) return o;
        return null;
    }

    internal static Owner OwnerOf(Assembly caller) => caller != null && Owners.TryGetValue(caller, out var o) ? o : null;

    /// <summary>Runs a mod's code behind the fence. What it goes on with after an <c>await</c> comes back to the main
    /// thread, behind the same fence (<see cref="MainThread"/>).</summary>
    /// <param name="fatal">An exception switches the mod's code off at once (Start: the mod is half set up).</param>
    internal static void Guard(Owner owner, string where, Action run, bool fatal = false)
    {
        if (owner != null && owner.Disabled) return;
        var outer = MainThread.Enter(owner?.Context);
        try { run(); }
        catch (Exception e)
        {
            if (owner != null) owner.Fail(e, where, fatal);
            else RuntimeError?.Invoke($"{where}: {e}");
        }
        finally { MainThread.Leave(outer); }
    }

    /// <summary>The place named for an exception in code that ran after an <c>await</c>.</summary>
    internal const string AfterAwait = "async code (after an await)";

    /// <summary>For mod code the game calls itself (a Harmony patch, a Unity component): an exception after an
    /// <c>await</c> counts against the mod named by its stack.</summary>
    internal static readonly ModContext Ambient = new(run => Posted(null, run), () => false);

    /// <summary>Runs code that waited for the main thread. An exception counts against the mod its stack names, else the
    /// one that was running when the await began: a patch of one mod may be called while another's code runs.</summary>
    internal static void Posted(Owner owner, Action run)
    {
        var outer = MainThread.Enter(owner?.Context);
        try { run(); }
        catch (Exception e)
        {
            owner = OwnerOf(e) ?? owner;
            if (owner != null) owner.Fail(e, AfterAwait, quiet: owner.Disabled);
            else RuntimeError?.Invoke($"{AfterAwait}: {e}");
        }
        finally { MainThread.Leave(outer); }
    }

    /// <summary>The mod whose code an exception came out of: the first of its frames that is a mod's.</summary>
    internal static Owner OwnerOf(Exception e)
    {
        foreach (var f in new System.Diagnostics.StackTrace(e, false).GetFrames())
            if (f?.GetMethod()?.DeclaringType?.Assembly is { } a && Owners.TryGetValue(a, out var o)) return o;
        return null;
    }

    /// <summary>A stack trace without the runtime's and the API's own frames, a few lines long.</summary>
    internal static string Trim(string stack)
    {
        if (string.IsNullOrEmpty(stack)) return "";
        var keep = new List<string>();
        foreach (var line in stack.Split('\n'))
        {
            var l = line.TrimEnd('\r');
            if (l.Contains(" StoryKit.KitCore.") || l.Contains(" StoryKit.Hook`") || l.Contains(" StoryKit.MainThread.") || l.Contains(" StoryKit.ModContext.") || l.Contains(" ModKit.Runtime.")) continue;
            keep.Add(l);
            if (keep.Count >= 6) break;
        }
        return string.Join("\n", keep);
    }
}

/// <summary>An event's handlers, each with its mod, each called behind the fence.</summary>
internal sealed class Hook<T> where T : Delegate
{
    readonly string _name;
    readonly List<(Owner owner, T handler)> _handlers = new();
    public Hook(string name) => _name = name;

    public void Add(T handler, Assembly caller)
    {
        if (handler == null) return;
        lock (_handlers) _handlers.Add((KitCore.OwnerOf(handler, caller), handler));
    }

    public void Remove(T handler)
    {
        if (handler == null) return;
        lock (_handlers)
        {
            int i = _handlers.FindLastIndex(h => h.handler.Equals(handler));
            if (i >= 0) _handlers.RemoveAt(i);
        }
    }

    public bool Any { get { lock (_handlers) return _handlers.Count > 0; } }
    public bool AnyOf(Func<Owner, bool> which) { lock (_handlers) return _handlers.Exists(h => which(h.owner)); }

    public void Fire(Action<T> call) => Fire(null, call);
    /// <summary>Only for one mod's handlers (null: for all).</summary>
    public void Fire(Owner only, Action<T> call)
    {
        (Owner owner, T)[] list;
        lock (_handlers) { if (_handlers.Count == 0) return; list = _handlers.FindAll(h => only == null || h.owner == only).ToArray(); }
        foreach (var (owner, h) in list) KitCore.Guard(owner, _name, () => call(h));
    }
}
