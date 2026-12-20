namespace ModKit.Runtime;

/// <summary>
/// The mod loader ModKit runs on: KitLoader, through the small adapter <c>LoaderEntry</c> (Host/LoaderHost.cs). The
/// kit's code talks only to this, so the loader's API stays in one file.
/// </summary>
public interface IKitHost
{
    /// <summary>"KitLoader 0.1.0": for the log and the load report.</summary>
    string Name { get; }
    IKitLog Log { get; }
    /// <summary>A log of its own name (each foreign mod logs under its name).</summary>
    IKitLog CreateLog(string name);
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
