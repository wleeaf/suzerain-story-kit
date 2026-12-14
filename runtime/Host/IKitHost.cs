namespace ModKit.Runtime;

/// <summary>
/// The mod loader ModKit runs on. The kit's code talks only to this; each loader gets a small adapter:
/// <c>MelonEntry</c> (MelonLoader, built with -p:KitHost=MelonLoader, the default) and <c>LoaderEntry</c>
/// (KitLoader, built with -p:KitHost=KitLoader).
/// </summary>
public interface IKitHost
{
    /// <summary>"MelonLoader 0.7.3", "KitLoader 0.1.0": for the log and the load report.</summary>
    string Name { get; }
    IKitLog Log { get; }
    /// <summary>The game folder (where Suzerain.exe is).</summary>
    string GameRoot { get; }
    /// <summary>The kit's Harmony instance. Nothing is patched automatically.</summary>
    HarmonyLib.Harmony Harmony { get; }
    /// <summary>A detour on a native function; <paramref name="detour"/> is a function pointer kept alive by the caller.</summary>
    INativeHook<T> CreateNativeHook<T>(IntPtr target, IntPtr detour) where T : Delegate;
}

public interface IKitLog
{
    void Msg(string message);
    void Warning(string message);
    void Error(string message);
}

public interface INativeHook<T> where T : Delegate
{
    bool IsHooked { get; }
    /// <summary>Calls the original function. Valid after <see cref="Attach"/>.</summary>
    T Trampoline { get; }
    void Attach();
}
