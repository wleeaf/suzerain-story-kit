namespace ModKit.Runtime;

/// <summary>
/// Which of the top bar's slots a save should show. The game keeps the slots of its top bar in the story's
/// HUDPanelData record only (<c>HUDPanelProperties.HUDSlots</c>): <c>AddHUDSlot</c> and <c>RemoveHUDSlot</c> change
/// that list in memory, and a save doesn't keep it, so a stat a change showed is gone after loading the save in a new
/// session (and one a change hid is back). The game's own stories never call them; mods do.
///
/// A stat can say whether it is on the top bar with a memory item of its own: its value's name followed by
/// <see cref="Suffix"/> (<c>Set.Stat_X</c> → <c>Set.Stat_X_OnTopBar</c>), a yes/no in the stat's own set. The editor
/// declares one for every top-bar stat (yes when it is shown from the start). The runtime turns it yes or no whenever
/// the game adds or removes the slot, and puts the slot back or takes it away when a game is loaded or begins, from the
/// value the save kept. The item is in the mod's set, so the game saves it with the mod's other memory items, and a save
/// loaded without the mod (or without the kit) only carries one value nobody reads. A stat without the item is left as
/// the game handles it. Game-independent, so the merge test covers it.
/// </summary>
public static class HudSlotsKit
{
    public const string Suffix = "_OnTopBar";

    /// <summary>The memory item that says whether a stat is on the top bar, from its value's name (null when it has none).</summary>
    public static string VariableOf(string statVariable) => string.IsNullOrWhiteSpace(statVariable) ? null : statVariable.Trim() + Suffix;

    /// <summary>
    /// The slots to add to the top bar and those to take off it, so that it matches what the stats' items say.
    /// </summary>
    /// <param name="slots">The top bar's slots now.</param>
    /// <param name="stats">Each stat by name, with its item's value: yes, no, or null when the stat has no item (left alone).</param>
    public static (List<string> add, List<string> remove) Plan(IEnumerable<string> slots, IEnumerable<(string slot, bool? shown)> stats)
    {
        var have = new HashSet<string>(slots ?? Enumerable.Empty<string>(), StringComparer.Ordinal);
        var add = new List<string>();
        var remove = new List<string>();
        var seen = new HashSet<string>(StringComparer.Ordinal);
        foreach (var (slot, shown) in stats ?? Enumerable.Empty<(string, bool?)>())
        {
            if (string.IsNullOrEmpty(slot) || shown == null || !seen.Add(slot)) continue;
            if (shown.Value && !have.Contains(slot)) add.Add(slot);
            else if (!shown.Value && have.Contains(slot)) remove.Add(slot);
        }
        return (add, remove);
    }
}
