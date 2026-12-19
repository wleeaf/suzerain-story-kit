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
    public bool Disabled;
    /// <summary>After this many exceptions the mod's code is switched off for the session.</summary>
    public const int MaxErrors = 5;

    public Owner(ModInfo mod, ModLog log) { Mod = mod; Log = log; }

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

    /// <summary>Runs a mod's code behind the fence.</summary>
    internal static void Guard(Owner owner, string where, Action run)
    {
        if (owner != null && owner.Disabled) return;
        try { run(); }
        catch (Exception e)
        {
            if (owner != null) owner.Fail(e, where);
            else RuntimeError?.Invoke($"{where}: {e}");
        }
    }

    /// <summary>A stack trace without the runtime's and the API's own frames, a few lines long.</summary>
    internal static string Trim(string stack)
    {
        if (string.IsNullOrEmpty(stack)) return "";
        var keep = new List<string>();
        foreach (var line in stack.Split('\n'))
        {
            var l = line.TrimEnd('\r');
            if (l.Contains(" StoryKit.KitCore.") || l.Contains(" StoryKit.Hook`") || l.Contains(" ModKit.Runtime.")) continue;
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

    public void Fire(Action<T> call)
    {
        (Owner, T)[] list;
        lock (_handlers) { if (_handlers.Count == 0) return; list = _handlers.ToArray(); }
        foreach (var (owner, h) in list) KitCore.Guard(owner, _name, () => call(h));
    }
}
