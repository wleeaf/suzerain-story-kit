using System;
using System.Reflection;

namespace StoryKit;

/// <summary>
/// The game as a program, apart from the story: whether its window is the active one, and when it closes.
/// <code>
/// Game.FocusChanged += focused => Log.Info(focused ? "back" : "Alt-Tabbed away");
/// Game.Quitting += () => SaveMyCounters();
/// </code>
/// </summary>
public static class Game
{
    /// <summary>Whether the game's window is the active one (the player hasn't Alt-Tabbed away). This is the window's
    /// real state: a mod that patches the game's own focus check (to keep it running in the background) doesn't change
    /// it. True when it can't be known.</summary>
    public static bool Focused => Window?.Focused ?? true;

    static readonly Hook<Action<bool>> _focusChanged = new("Game.FocusChanged");
    static readonly Hook<Action> _quitting = new("Game.Quitting");

    /// <summary>The game's window became the active one (true) or stopped being it (false). Comes from the main menu on,
    /// in the frame after the change.</summary>
    public static event Action<bool> FocusChanged { add => _focusChanged.Add(value, Assembly.GetCallingAssembly()); remove => _focusChanged.Remove(value); }

    /// <summary>The game is closing: the last chance to write a file or close a connection. Keep it short. (Settings
    /// changed with <see cref="Settings.Set{T}"/> are written by the kit, before or after this.)</summary>
    public static event Action Quitting { add => _quitting.Add(value, Assembly.GetCallingAssembly()); remove => _quitting.Remove(value); }

    internal static IWindow Window;
    internal static bool WantsFocus => _focusChanged.Any;
    internal static void FireFocusChanged(bool focused) => _focusChanged.Fire(h => h(focused));
    internal static void FireQuitting() => _quitting.Fire(h => h());
}

internal interface IWindow
{
    bool Focused { get; }
}
