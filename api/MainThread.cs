using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Runtime.ExceptionServices;
using System.Threading;

namespace StoryKit;

/// <summary>
/// Where a mod's <c>await</c> goes on: the game's main thread, behind the mod's fence. Without this, .NET continues an
/// awaiting method on a worker thread, where the game's code can't be called, and an exception in an <c>async void</c>
/// handler is thrown on that thread, which nothing catches: the game closes.
///
/// While the kit runs a mod's code on the main thread, the mod's <see cref="ModContext"/> is the thread's
/// SynchronizationContext, so what follows an <c>await</c> (and an async void method's exception) is posted here, and
/// <see cref="Pump"/> runs it in the next frame. Mod code the game calls itself (a Harmony patch, a Unity component) finds
/// the ambient context, which names the mod by the exception's stack.
///
/// A mod may also block on a task (<c>LoadAsync().Result</c>). Its continuation then waits for a frame that never comes:
/// with a plain main-thread queue the game would hang. So when posted code waits while the main thread itself is stuck
/// in a wait (<see cref="StuckMs"/>, with no frame in between), a worker thread runs it, which is what .NET does
/// without a context, and the wait ends. That is the waiting mod's own code; other mods' code waits for the next frame,
/// unless the wait goes on for <see cref="AnyMs"/> (one mod waiting for another's task). A mod that waits in a busy loop
/// (<c>while (!task.IsCompleted) { }</c>) looks like one that computes: its own code runs after <see cref="BusyMs"/>.
///
/// Off the main thread nothing changes, and before <see cref="Attach"/> nothing is installed. A timer's callback, a raw
/// thread and an async void method started on a worker thread stay outside: .NET gives no hook there.
/// </summary>
internal static class MainThread
{
    /// <summary>How long the main thread must sit in one wait before a worker runs what it may be waiting for.</summary>
    internal const int StuckMs = 100;
    internal const int AnyMs = 1000;
    internal const int BusyMs = 3000;
    const int LookMs = 10;

    sealed class Item
    {
        public ModContext Context;
        public SendOrPostCallback Call;
        public object State;
        /// <summary>For a Send from another thread, which waits for it.</summary>
        public ManualResetEventSlim Done;
        public ExceptionDispatchInfo Thrown;

        public void Run(bool worker)
        {
            if (Done == null) { Context.Execute(Call, State, always: worker); return; }
            try { Context.Direct(Call, State); }
            catch (Exception e) { Thrown = ExceptionDispatchInfo.Capture(e); }
            finally { Done.Set(); }
        }
    }

    static readonly List<Item> Waiting = new();
    static Thread _thread;
    static ModContext _ambient;
    /// <summary>The mod whose code the kit is running on the main thread; null or the ambient context when it isn't one.</summary>
    static volatile ModContext _running;
    static Timer _look;
    static bool _looking;
    static long _beats, _seenBeats;
    static long _stuckSince, _beatSince;

    internal static bool Here => _thread != null && Thread.CurrentThread == _thread;

    /// <summary>From the runtime, on the game's main thread, before any mod's code runs. <paramref name="ambient"/>: what
    /// mod code the game calls itself finds (null for none).</summary>
    internal static void Attach(ModContext ambient)
    {
        _thread = Thread.CurrentThread;
        _ambient = ambient;
        if (ambient != null && SynchronizationContext.Current == null) SynchronizationContext.SetSynchronizationContext(ambient);
    }

    /// <summary>For tests: forgets the main thread.</summary>
    internal static void Detach()
    {
        if (Here && SynchronizationContext.Current is ModContext) SynchronizationContext.SetSynchronizationContext(null);
        _thread = null;
        _ambient = null;
        _running = null;
        lock (Waiting) Waiting.Clear();
    }

    static readonly object Nothing = new();

    /// <summary>Before the kit runs a mod's code: on the main thread, its context becomes the current one. Gives what to
    /// hand to <see cref="Leave"/>.</summary>
    internal static object Enter(ModContext context)
    {
        if (context == null || !Here) return null;
        var outer = SynchronizationContext.Current;
        SynchronizationContext.SetSynchronizationContext(context);
        _running = context;
        return outer ?? Nothing;
    }

    internal static void Leave(object entered)
    {
        if (entered == null) return;
        var outer = entered as SynchronizationContext;
        SynchronizationContext.SetSynchronizationContext(outer);
        _running = outer as ModContext;
    }

    /// <summary>Every frame on the main thread: runs what was posted before this frame (what that posts in turn comes in
    /// the next one, so an endless <c>await Task.Yield()</c> loop takes one step a frame).</summary>
    internal static void Pump()
    {
        if (!Here) return;
        Beat();
        if (_ambient != null && SynchronizationContext.Current == null) SynchronizationContext.SetSynchronizationContext(_ambient);
        int n;
        lock (Waiting) n = Waiting.Count;
        for (; n > 0; n--)
        {
            Item item;
            lock (Waiting) { if (Waiting.Count == 0) return; item = Waiting[0]; Waiting.RemoveAt(0); }
            item.Run(worker: false);
        }
    }

    /// <summary>The main thread isn't stuck on a mod: a frame came, or the kit itself is what waits.</summary>
    internal static void Beat() => Interlocked.Increment(ref _beats);

    internal static void Post(ModContext context, SendOrPostCallback call, object state) =>
        Add(new Item { Context = context, Call = call, State = state });

    internal static void Send(ModContext context, SendOrPostCallback call, object state)
    {
        if (Here) { context.Direct(call, state); return; }
        var done = new ManualResetEventSlim();
        var item = new Item { Context = context, Call = call, State = state, Done = done };
        Add(item);
        done.Wait();
        item.Thrown?.Throw();
    }

    static void Add(Item item)
    {
        lock (Waiting)
        {
            Waiting.Add(item);
            if (_looking) return;
            _looking = true;
            _look ??= new Timer(Look, null, Timeout.Infinite, Timeout.Infinite);
            _look.Change(LookMs, Timeout.Infinite);
        }
    }

    static bool InWait => _thread is { } t && (t.ThreadState & System.Threading.ThreadState.WaitSleepJoin) != 0;

    // On a worker thread, every LookMs while something is posted (one look at a time: the timer is set again at the end).
    static void Look(object _)
    {
        try
        {
            long beats = Interlocked.Read(ref _beats);
            long now = Stopwatch.GetTimestamp();
            long Ms(long since) => since == 0 ? 0 : (now - since) * 1000 / Stopwatch.Frequency;
            if (beats != _seenBeats || _beatSince == 0) _beatSince = now;
            if (!InWait) _stuckSince = 0;
            else if (_stuckSince == 0 || beats != _seenBeats) _stuckSince = now;
            _seenBeats = beats;
            long ms = Ms(_stuckSince);
            bool busy = Ms(_beatSince) >= BusyMs;
            while (Interlocked.Read(ref _beats) == beats)
            {
                var mod = _running;
                bool inMod = mod != null && mod != _ambient;
                if (!(ms >= StuckMs && InWait) && !(busy && inMod)) break;
                Item item;
                lock (Waiting)
                {
                    int i = !inMod || ms >= AnyMs ? 0 : Waiting.FindIndex(w => w.Context == mod);
                    if (i < 0 || i >= Waiting.Count) break;
                    item = Waiting[i];
                    Waiting.RemoveAt(i);
                }
                item.Run(worker: true);
                Thread.Sleep(1);   // that may have ended the wait: let the main thread leave it
            }
        }
        catch (Exception e) { try { Error?.Invoke("waiting mod code: " + e); } catch { } }
        // _stuckSince stays when the queue ran empty: the same wait's next await goes on without another StuckMs.
        lock (Waiting)
        {
            if (Waiting.Count == 0) { _looking = false; return; }
            _look.Change(LookMs, Timeout.Infinite);
        }
    }

    /// <summary>Errors of this class itself (none expected).</summary>
    internal static Action<string> Error = null;
}

/// <summary>One mod's SynchronizationContext on the main thread (see <see cref="MainThread"/>).</summary>
internal sealed class ModContext : SynchronizationContext
{
    readonly Action<Action> _fence;
    readonly Func<bool> _off;

    /// <param name="fence">Runs a posted callback behind the mod's fence; it must not throw.</param>
    /// <param name="off">Whether the mod is switched off: what it posted is then dropped.</param>
    public ModContext(Action<Action> fence, Func<bool> off) { _fence = fence; _off = off; }

    public override void Post(SendOrPostCallback d, object state) => MainThread.Post(this, d, state);
    public override void Send(SendOrPostCallback d, object state) => MainThread.Send(this, d, state);
    public override SynchronizationContext CreateCopy() => this;

    /// <summary>A posted callback, behind the fence. A mod switched off gets nothing more, unless the main thread is stuck
    /// waiting for it (<paramref name="always"/>): then it must run, or the game hangs.</summary>
    internal void Execute(SendOrPostCallback call, object state, bool always)
    {
        var outer = Current;
        SetSynchronizationContext(this);
        try
        {
            if (!_off()) _fence(() => call(state));
            else if (always) try { call(state); } catch { }
        }
        finally { SetSynchronizationContext(outer); }
    }

    /// <summary>A sent callback: its exception is the sender's.</summary>
    internal void Direct(SendOrPostCallback call, object state)
    {
        var outer = Current;
        SetSynchronizationContext(this);
        try { call(state); }
        finally { SetSynchronizationContext(outer); }
    }
}
