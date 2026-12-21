namespace ModKit.Runtime;

/// <summary>A key as a player writes it in a settings file ("F8", "ctrl", "5", "left arrow") to the Input System's.</summary>
static class KeyText
{
    public static bool TryParse<T>(string text, out T key) where T : struct, Enum
    {
        key = default;
        var n = (text ?? "").Trim().Replace(" ", "");
        // A few names people write: Ctrl, Shift, Alt, Enter, Esc, 0-9.
        n = n.ToLowerInvariant() switch { "ctrl" or "control" => "LeftCtrl", "shift" => "LeftShift", "alt" => "LeftAlt", "esc" => "Escape", "return" => "Enter", _ => n };
        if (n.Length == 1 && n[0] is >= '0' and <= '9') n = "Digit" + n;
        // By name only: Enum.TryParse also takes a number ("12") or a list ("A,B"), and gives some other key for it.
        return n.Length > 0 && char.IsLetter(n[0]) && n.All(char.IsLetterOrDigit) && Enum.TryParse(n, true, out key);
    }
}
