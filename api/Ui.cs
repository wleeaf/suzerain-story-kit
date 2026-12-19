using System;

namespace StoryKit;

/// <summary>
/// The kit's own small things on screen, over the game's.
/// <code>
/// if (Keys.Pressed("F1")) Ui.Notice($"Marked {count} reports as read.");
/// </code>
/// </summary>
public static class Ui
{
    /// <summary>A line of text at the top right of the screen for a few seconds, over everything else; several stack
    /// up, the newest on top. For a short confirmation of something the player did (a key pressed), not for the
    /// story: that belongs in the game's own panels. Safe to call from any thread.</summary>
    /// <param name="text">One line; a longer one is cut at the box's edge.</param>
    /// <param name="seconds">How long it stays (0.5 to 30).</param>
    public static void Notice(string text, double seconds = 3)
    {
        if (string.IsNullOrWhiteSpace(text)) return;
        View?.Notice(text.Trim(), Math.Clamp(double.IsFinite(seconds) ? seconds : 3, 0.5, 30));
    }

    internal static IUi View;
}

internal interface IUi
{
    void Notice(string text, double seconds);
}
