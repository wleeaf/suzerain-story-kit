using System;
using System.Collections;
using System.Collections.Generic;

namespace StoryKit.Foreign;

/// <summary>What a coroutine waits for after yielding a value.</summary>
public readonly struct CoroutineWait
{
    public enum Kinds { NextFrame, Seconds, EndOfFrame, FixedUpdate, Until }
    public Kinds Kind { get; }
    public float Seconds { get; }
    /// <summary>For <see cref="Kinds.Until"/>: true once the wait is over (an AsyncOperation done, a custom yield
    /// instruction no longer waiting).</summary>
    public Func<bool> Done { get; }
    CoroutineWait(Kinds kind, float seconds, Func<bool> done) { Kind = kind; Seconds = seconds; Done = done; }
    public static readonly CoroutineWait NextFrame = new(Kinds.NextFrame, 0, null);
    public static readonly CoroutineWait EndOfFrame = new(Kinds.EndOfFrame, 0, null);
    public static readonly CoroutineWait FixedUpdate = new(Kinds.FixedUpdate, 0, null);
    public static CoroutineWait For(float seconds) => new(Kinds.Seconds, seconds, null);
    public static CoroutineWait Until(Func<bool> done) => new(Kinds.Until, 0, done);
}

/// <summary>
/// Coroutines run in managed code, as MelonLoader runs them on IL2CPP games: an IEnumerator started here is stepped by
/// the kit every frame. Yielding null waits a frame; another IEnumerator runs it to its end first; what
/// <see cref="Start"/> gave for another coroutine waits until that one has ended; the game's wait objects
/// (WaitForSeconds, WaitForEndOfFrame, WaitForFixedUpdate, AsyncOperation, CustomYieldInstruction) are read by the
/// runtime (<see cref="IForeignUnity.Classify"/>). An exception ends that coroutine and counts against its mod.
/// </summary>
public static class ForeignCoroutines
{
    public enum Phase { Update, LateUpdate, FixedUpdate }

    sealed class Routine
    {
        public readonly Stack<IEnumerator> Stack = new();
        public CoroutineWait Wait = CoroutineWait.NextFrame;
        public float Until;
        public Fence Fence;
        public bool Done;
        public string Name;
    }

    static readonly List<Routine> Running = new();
    static readonly List<Routine> Starting = new();

    public static int Count { get { lock (Running) return Running.Count + Starting.Count; } }

    /// <summary>Starts a coroutine; it takes its first step at once, as Unity's do. Returns a token for <see cref="Stop"/>.</summary>
    public static object Start(IEnumerator routine, Fence fence = null)
    {
        if (routine == null) throw new ArgumentNullException(nameof(routine));
        var r = new Routine { Fence = fence ?? ForeignHost.FenceOf(routine.GetType().Assembly), Name = routine.GetType().FullName };
        r.Stack.Push(routine);
        StepAs(r);
        if (!r.Done) lock (Running) Starting.Add(r);
        return r;
    }

    public static void Stop(object token)
    {
        if (token is Routine r) r.Done = true;
    }

    /// <summary>Stops every coroutine of a mod that was switched off.</summary>
    public static void StopAll(Fence fence)
    {
        lock (Running)
        {
            foreach (var r in Running) if (r.Fence == fence) r.Done = true;
            foreach (var r in Starting) if (r.Fence == fence) r.Done = true;
        }
    }

    /// <summary>From the runtime, every frame: Update (frame waits, timed waits, polls), LateUpdate (end of frame),
    /// FixedUpdate.</summary>
    public static void Tick(Phase phase)
    {
        Routine[] list;
        lock (Running)
        {
            if (Starting.Count > 0) { Running.AddRange(Starting); Starting.Clear(); }
            if (Running.Count == 0) return;
            list = Running.ToArray();
        }
        float now = -1;
        foreach (var r in list)
        {
            if (r.Done || r.Fence is { Off: true }) { r.Done = true; continue; }
            bool due;
            switch (r.Wait.Kind)
            {
                case CoroutineWait.Kinds.EndOfFrame: due = phase == Phase.LateUpdate; break;
                case CoroutineWait.Kinds.FixedUpdate: due = phase == Phase.FixedUpdate; break;
                case CoroutineWait.Kinds.Seconds:
                    if (phase != Phase.Update) { due = false; break; }
                    if (now < 0) now = Time();
                    due = now >= r.Until;
                    break;
                case CoroutineWait.Kinds.Until:
                    if (phase != Phase.Update) { due = false; break; }
                    try { due = r.Wait.Done == null || r.Wait.Done(); }
                    catch (Exception e) { Fail(r, e); continue; }
                    break;
                default: due = phase == Phase.Update; break;
            }
            if (due) StepAs(r);
        }
        lock (Running) Running.RemoveAll(r => r.Done);
    }

    static float Time()
    {
        try { return ForeignHost.Unity?.Time ?? 0f; } catch { return 0f; }
    }

    /// <summary>A step with the coroutine's mod current (ForeignHost.Current).</summary>
    static void StepAs(Routine r)
    {
        if (r.Fence == null) { Step(r); return; }
        var outer = ForeignHost.Enter(r.Fence, "coroutine " + r.Name);
        try { Step(r); }
        finally { ForeignHost.Leave(outer); }
    }

    static void Step(Routine r)
    {
        // Nested enumerators run to their end inside the same step, as Unity runs `yield return Nested()`.
        for (int guard = 0; guard < 1000; guard++)
        {
            if (r.Stack.Count == 0) { r.Done = true; return; }
            var top = r.Stack.Peek();
            bool more;
            try { more = top.MoveNext(); }
            catch (Exception e) { Fail(r, e); return; }
            if (!more) { r.Stack.Pop(); continue; }
            var current = top.Current;
            if (current == null) { r.Wait = CoroutineWait.NextFrame; return; }
            if (current is IEnumerator nested) { r.Stack.Push(nested); continue; }
            CoroutineWait w;
            // `yield return MelonCoroutines.Start(Other())`: until that one has ended (or was stopped).
            if (current is Routine other) w = other == r ? CoroutineWait.NextFrame : CoroutineWait.Until(() => other.Done);
            else
                try { w = ForeignHost.Unity?.Classify(current) ?? CoroutineWait.NextFrame; }
                catch { w = CoroutineWait.NextFrame; }
            if (w.Kind == CoroutineWait.Kinds.Until && w.Done is { } nestedDone && nestedDone()) continue;
            r.Wait = w;
            if (w.Kind == CoroutineWait.Kinds.Seconds) r.Until = Time() + w.Seconds;
            return;
        }
        r.Wait = CoroutineWait.NextFrame;
    }

    static void Fail(Routine r, Exception e)
    {
        r.Done = true;
        if (r.Fence != null) r.Fence.Fail(e, $"coroutine {r.Name}");
        else ForeignHost.Log("Story Kit").Error($"coroutine {r.Name}: {Fence.Describe(e)}");
    }
}
