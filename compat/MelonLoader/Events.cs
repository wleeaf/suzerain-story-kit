using System;
using System.Collections.Generic;
using System.Linq;
using System.Reflection;
using StoryKit.Foreign;

namespace MelonLoader;

public delegate void LemonAction();
public delegate void LemonAction<T1>(T1 arg1);
public delegate void LemonAction<T1, T2>(T1 arg1, T2 arg2);
public delegate void LemonAction<T1, T2, T3>(T1 arg1, T2 arg2, T3 arg3);
public delegate void LemonAction<T1, T2, T3, T4>(T1 arg1, T2 arg2, T3 arg3, T4 arg4);
public delegate void LemonAction<T1, T2, T3, T4, T5>(T1 arg1, T2 arg2, T3 arg3, T4 arg4, T5 arg5);
public delegate void LemonAction<T1, T2, T3, T4, T5, T6>(T1 arg1, T2 arg2, T3 arg3, T4 arg4, T5 arg5, T6 arg6);
public delegate void LemonAction<T1, T2, T3, T4, T5, T6, T7>(T1 arg1, T2 arg2, T3 arg3, T4 arg4, T5 arg5, T6 arg6, T7 arg7);
public delegate void LemonAction<T1, T2, T3, T4, T5, T6, T7, T8>(T1 arg1, T2 arg2, T3 arg3, T4 arg4, T5 arg5, T6 arg6, T7 arg7, T8 arg8);
public delegate RT LemonFunc<RT>();
public delegate RT LemonFunc<T1, RT>(T1 arg1);
public delegate RT LemonFunc<T1, T2, RT>(T1 arg1, T2 arg2);
public delegate RT LemonFunc<T1, T2, T3, RT>(T1 arg1, T2 arg2, T3 arg3);
public delegate RT LemonFunc<T1, T2, T3, T4, RT>(T1 arg1, T2 arg2, T3 arg3, T4 arg4);
public delegate RT LemonFunc<T1, T2, T3, T4, T5, RT>(T1 arg1, T2 arg2, T3 arg3, T4 arg4, T5 arg5);
public delegate RT LemonFunc<T1, T2, T3, T4, T5, T6, RT>(T1 arg1, T2 arg2, T3 arg3, T4 arg4, T5 arg5, T6 arg6);
public delegate RT LemonFunc<T1, T2, T3, T4, T5, T6, T7, RT>(T1 arg1, T2 arg2, T3 arg3, T4 arg4, T5 arg5, T6 arg6, T7 arg7);
public delegate RT LemonFunc<T1, T2, T3, T4, T5, T6, T7, T8, RT>(T1 arg1, T2 arg2, T3 arg3, T4 arg4, T5 arg5, T6 arg6, T7 arg7, T8 arg8);

/// <summary>An event mods subscribe to, with a priority; each subscriber is called behind its mod's fence.</summary>
public abstract class MelonEventBase<T> where T : Delegate
{
    public class MelonEventSubscriber
    {
        public T del;
        public bool unsubscribeOnFirstInvocation;
        public int priority;
        public MelonAssembly melonAssembly;
    }

    readonly List<MelonEventSubscriber> _subscribers = new();
    public readonly bool oneTimeUse;
    public bool Disposed { get; private set; }

    public MelonEventBase(bool oneTimeUse = false) => this.oneTimeUse = oneTimeUse;

    public bool CheckIfSubscribed(MethodInfo method, object obj = null)
    {
        lock (_subscribers) return _subscribers.Any(s => s.del.Method == method && (obj == null || s.del.Target == obj));
    }

    public void Subscribe(T action, int priority = 0, bool unsubscribeOnFirstInvocation = false)
    {
        if (action == null || Disposed) return;
        lock (_subscribers)
        {
            var s = new MelonEventSubscriber { del = action, priority = priority, unsubscribeOnFirstInvocation = unsubscribeOnFirstInvocation, melonAssembly = MelonAssembly.Of(action.Method?.DeclaringType?.Assembly) };
            int i = _subscribers.FindIndex(x => x.priority > priority);
            if (i < 0) _subscribers.Add(s); else _subscribers.Insert(i, s);
        }
    }

    public void Unsubscribe(T action)
    {
        if (action == null) return;
        lock (_subscribers) _subscribers.RemoveAll(s => s.del.Equals(action));
    }

    public void UnsubscribeAll() { lock (_subscribers) _subscribers.Clear(); }

    public void Unsubscribe(MethodInfo method, object obj = null)
    {
        lock (_subscribers) _subscribers.RemoveAll(s => s.del.Method == method && (obj == null || s.del.Target == obj));
    }

    public MelonEventSubscriber[] GetSubscribers() { lock (_subscribers) return _subscribers.ToArray(); }

    internal bool Any { get { lock (_subscribers) return _subscribers.Count > 0; } }

    protected void Invoke(Action<T> delegateInvoker)
    {
        MelonEventSubscriber[] list;
        lock (_subscribers) list = _subscribers.ToArray();
        foreach (var s in list)
        {
            if (s.unsubscribeOnFirstInvocation) Unsubscribe(s.del);
            var asm = s.del.Method?.DeclaringType?.Assembly;
            var fence = ForeignHost.FenceOf(asm);
            if (fence != null) fence.Run($"{s.del.Method?.DeclaringType?.Name}.{s.del.Method?.Name} (event)", () => delegateInvoker(s.del));
            else
            {
                try { delegateInvoker(s.del); }
                catch (Exception e) { MelonLogger.Write(2, MelonLogger.NameOf(asm), $"{s.del.Method?.Name}: {Fence.Describe(e)}"); }
            }
        }
        if (oneTimeUse) Dispose();
    }

    public void Dispose()
    {
        UnsubscribeAll();
        Disposed = true;
    }
}

public class MelonEvent : MelonEventBase<LemonAction>
{
    public MelonEvent(bool oneTimeUse = false) : base(oneTimeUse) { }
    public void Invoke() => Invoke(d => d());
}

public class MelonEvent<T1> : MelonEventBase<LemonAction<T1>>
{
    public MelonEvent(bool oneTimeUse = false) : base(oneTimeUse) { }
    public void Invoke(T1 arg1) => Invoke(d => d(arg1));
}

public class MelonEvent<T1, T2> : MelonEventBase<LemonAction<T1, T2>>
{
    public MelonEvent(bool oneTimeUse = false) : base(oneTimeUse) { }
    public void Invoke(T1 arg1, T2 arg2) => Invoke(d => d(arg1, arg2));
}

public class MelonEvent<T1, T2, T3> : MelonEventBase<LemonAction<T1, T2, T3>>
{
    public MelonEvent(bool oneTimeUse = false) : base(oneTimeUse) { }
    public void Invoke(T1 arg1, T2 arg2, T3 arg3) => Invoke(d => d(arg1, arg2, arg3));
}

public class MelonEvent<T1, T2, T3, T4> : MelonEventBase<LemonAction<T1, T2, T3, T4>>
{
    public MelonEvent(bool oneTimeUse = false) : base(oneTimeUse) { }
    public void Invoke(T1 arg1, T2 arg2, T3 arg3, T4 arg4) => Invoke(d => d(arg1, arg2, arg3, arg4));
}

public class MelonEvent<T1, T2, T3, T4, T5> : MelonEventBase<LemonAction<T1, T2, T3, T4, T5>>
{
    public MelonEvent(bool oneTimeUse = false) : base(oneTimeUse) { }
    public void Invoke(T1 arg1, T2 arg2, T3 arg3, T4 arg4, T5 arg5) => Invoke(d => d(arg1, arg2, arg3, arg4, arg5));
}

public class MelonEvent<T1, T2, T3, T4, T5, T6> : MelonEventBase<LemonAction<T1, T2, T3, T4, T5, T6>>
{
    public MelonEvent(bool oneTimeUse = false) : base(oneTimeUse) { }
    public void Invoke(T1 arg1, T2 arg2, T3 arg3, T4 arg4, T5 arg5, T6 arg6) => Invoke(d => d(arg1, arg2, arg3, arg4, arg5, arg6));
}

public class MelonEvent<T1, T2, T3, T4, T5, T6, T7> : MelonEventBase<LemonAction<T1, T2, T3, T4, T5, T6, T7>>
{
    public MelonEvent(bool oneTimeUse = false) : base(oneTimeUse) { }
    public void Invoke(T1 arg1, T2 arg2, T3 arg3, T4 arg4, T5 arg5, T6 arg6, T7 arg7) => Invoke(d => d(arg1, arg2, arg3, arg4, arg5, arg6, arg7));
}

public class MelonEvent<T1, T2, T3, T4, T5, T6, T7, T8> : MelonEventBase<LemonAction<T1, T2, T3, T4, T5, T6, T7, T8>>
{
    public MelonEvent(bool oneTimeUse = false) : base(oneTimeUse) { }
    public void Invoke(T1 arg1, T2 arg2, T3 arg3, T4 arg4, T5 arg5, T6 arg6, T7 arg7, T8 arg8) => Invoke(d => d(arg1, arg2, arg3, arg4, arg5, arg6, arg7, arg8));
}

/// <summary>The loader's own events; the stand-in raises them at the same moments as its mods' callbacks.</summary>
public static class MelonEvents
{
    public static readonly MelonEvent OnPreInitialization = new(true);
    public static readonly MelonEvent OnApplicationEarlyStart = new(true);
    public static readonly MelonEvent OnPreModsLoaded = new(true);
    public static readonly MelonEvent OnPreSupportModule = new(true);
    public static readonly MelonEvent OnApplicationStart = new(true);
    public static readonly MelonEvent OnApplicationLateStart = new(true);
    public static readonly MelonEvent OnApplicationDefiniteQuit = new(true);
    public static readonly MelonEvent OnApplicationQuit = new(true);
    public static readonly MelonEvent OnUpdate = new();
    public static readonly MelonEvent OnFixedUpdate = new();
    public static readonly MelonEvent OnLateUpdate = new();
    public static readonly MelonEvent OnGUI = new();
    public static readonly MelonEvent<int, string> OnSceneWasLoaded = new();
    public static readonly MelonEvent<int, string> OnSceneWasInitialized = new();
    public static readonly MelonEvent<int, string> OnSceneWasUnloaded = new();
}
