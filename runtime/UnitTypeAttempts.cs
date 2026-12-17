namespace ModKit.Runtime;

/// <summary>
/// Which mod unit types (kit/UnitType.json) could not be made in the game being played, and what to say about it.
/// A unit type is a copy of a game unit type, its base, which the game loads from its war's unit types folder. A story
/// without a war (The Neutral Lens, Sordland) has no such folder, though its production panel still asks for unit
/// types: there a base can't be found yet, which is no fault of the mod, so it is said once a game as information and
/// tried again whenever asked. A base that can't be found while the game has a war folder, or one of another class,
/// is the mod's fault: a warning, and the unit type is left out until the next game starts or loads, when every unit
/// type is tried again (a player may go from a story without a war to one with it in the same session).
/// Game-independent, so the merge test covers it.
/// </summary>
public sealed class UnitTypeAttempts
{
    readonly HashSet<string> _failed = new(StringComparer.Ordinal);
    readonly HashSet<string> _waiting = new(StringComparer.Ordinal);

    /// <summary>A game starts or loads: everything left out is tried again.</summary>
    public void NewGame() { _failed.Clear(); _waiting.Clear(); }

    /// <summary>False when this unit type was left out in this game.</summary>
    public bool ShouldTry(string name) => !_failed.Contains(name);

    /// <summary>Its base was not found. Returns what to log (null: nothing new) and whether it is a warning.</summary>
    /// <param name="warFolder">The game has a war unit types folder now (a story with a war, its war loaded).</param>
    public (string message, bool warn) BaseNotFound(UnitTypeSpec u, bool warFolder)
    {
        if (!warFolder)
        {
            if (!_waiting.Add(u.Name)) return (null, false);
            return ($"{u.Mod}: unit type {u.Name}: its base {u.Base} is not loaded in this story; made when a war needs it.", false);
        }
        _failed.Add(u.Name);
        return ($"{u.Mod}: unit type {u.Name}: its base {u.Base} is not one of the game's unit types; left out.", true);
    }

    /// <summary>Its base was found but doesn't fit (UnitTypeKit.CheckBase): left out in this game, with a warning.</summary>
    public string Unfit(UnitTypeSpec u, string why)
    {
        _failed.Add(u.Name);
        return $"{u.Mod}: unit type {u.Name}: {why}; left out.";
    }

    /// <summary>Made: no longer waiting.</summary>
    public void Made(string name) => _waiting.Remove(name);
}
