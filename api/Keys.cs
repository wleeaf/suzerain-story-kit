using System;

namespace StoryKit;

/// <summary>
/// The keyboard, for a mod's own shortcuts. Keys are named as on the keyboard: <c>"F8"</c>, <c>"A"</c>,
/// <c>"LeftCtrl"</c>, <c>"Space"</c>, <c>"Digit1"</c>, <c>"Escape"</c> (Unity's Input System names).
/// <code>
/// public override void Update() { if (Keys.Pressed("F8")) Speech.Stop(); }
/// </code>
/// Read them in <see cref="StoryCode.Update"/>. Make a mod's keys a <see cref="Settings"/> text so a player can change them.
/// </summary>
public static class Keys
{
    /// <summary>Whether the key went down in this frame.</summary>
    public static bool Pressed(string key) => Input?.State(key, 1) ?? false;

    /// <summary>Whether the key is held down.</summary>
    public static bool Held(string key) => Input?.State(key, 0) ?? false;

    /// <summary>Whether the key was let go in this frame.</summary>
    public static bool Released(string key) => Input?.State(key, 2) ?? false;

    /// <summary>Whether a key of that name exists (to check a key name a player wrote in the settings).</summary>
    public static bool Exists(string key) => Input?.Exists(key) ?? false;

    internal static IInput Input;
}

internal interface IInput
{
    /// <summary>0 held, 1 pressed this frame, 2 released this frame.</summary>
    bool State(string key, int what);
    bool Exists(string key);
}

/// <summary>The API's version. A mod's mod.json may say <c>"api": 1</c>; every 1.x Story Kit runs it.</summary>
public static class Api
{
    /// <summary>The major version: what a mod asks for.</summary>
    public const int Major = 1;
    /// <summary>This API's full version.</summary>
    public static readonly Version Version = new(1, 0, 0);
}
