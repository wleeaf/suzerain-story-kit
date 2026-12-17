using HarmonyLib;
using Il2Cpp;

namespace ModKit.Runtime;

/// <summary>
/// Keeps the top bar's slots that mods show or hide in saves (<see cref="HudSlotsKit"/>): when the game adds or removes
/// a slot (<c>Hud.AddSlotImmediately</c>/<c>RemoveSlotImmediately</c>, which <c>AddHUDSlot</c> and its kin call), the
/// stat's <c>_OnTopBar</c> item is set; when the top bar is set up (<c>HUDPanel.Setup</c>), and once the game has set its
/// variables from a save or to their defaults, the story's slot list is made to match the items again.
/// </summary>
static class HudSlots
{
    /// <summary>The game set its variables: the top bar is checked again on the next frame.</summary>
    static bool _pending;

    /// <summary>After the game added or removed a slot: the stat's item says whether it is there now.</summary>
    public static void Changed(string slot)
    {
        if (string.IsNullOrEmpty(slot)) return;
        var name = VariableOf(slot);
        if (name == null || Read(name) == null) return;
        var panel = Panel();
        var slots = panel?.HUDPanelProperties?.HUDSlots;
        if (slots == null) return;
        bool shown = slots.Contains(slot);
        var lua = VeinsRuntimeManager.Lua;
        if (lua == null) return;
        // As the game's own VeinsLuaHelper.SetVariable writes one: plain Lua, without running the rules on a change.
        lua.ExecuteRaw($"Variable[\"{name.Replace("\\", "\\\\").Replace("\"", "\\\"")}\"] = {(shown ? "true" : "false")}");
        Plugin.Log.Msg($"Top bar: {slot} {(shown ? "shown" : "hidden")}; kept in {name} for saves.");
    }

    public static void VariablesSet() => _pending = true;

    /// <summary>From Plugin.Update.</summary>
    public static void Update()
    {
        if (!_pending) return;
        _pending = false;
        var hud = UnityEngine.Object.FindObjectOfType<HUDPanel>();
        // No top bar yet (the main menu, a scene loading): its Setup matches the slots when it comes.
        var data = hud?.GetHUDPanelData();
        if (data == null) return;
        if (Match(data, "after a load") > 0) hud.Setup(data);
    }

    /// <summary>Makes the story's slots match the stats' items; the number of slots changed.</summary>
    public static int Match(HUDPanelData panel, string when)
    {
        var slots = panel?.HUDPanelProperties?.HUDSlots;
        if (slots == null) return 0;
        var have = new List<string>();
        foreach (var s in slots) have.Add(s);
        var stats = new List<(string, bool?)>();
        foreach (var s in EntityDataManager.HUDStatData) if (s != null) stats.Add((s.NameInDatabase, Read(HudSlotsKit.VariableOf(s.HUDStatProperties?.StatVariable))));
        foreach (var s in EntityDataManager.HUDTextStatData) if (s != null) stats.Add((s.NameInDatabase, Read(HudSlotsKit.VariableOf(s.HUDTextStatProperties?.StatIntVariable))));
        var (add, remove) = HudSlotsKit.Plan(have, stats);
        foreach (var s in add) slots.Add(s);
        foreach (var s in remove) slots.Remove(s);
        int n = add.Count + remove.Count;
        if (n > 0) Plugin.Log.Msg($"Top bar {when}: {string.Join(", ", add.Select(s => "+" + s).Concat(remove.Select(s => "-" + s)))} (as the save kept them).");
        return n;
    }

    static HUDPanelData Panel()
    {
        foreach (var p in EntityDataManager.HUDPanelData) if (p != null) return p;
        return null;
    }

    static string VariableOf(string slot)
    {
        foreach (var s in EntityDataManager.HUDStatData) if (s?.NameInDatabase == slot) return HudSlotsKit.VariableOf(s.HUDStatProperties?.StatVariable);
        foreach (var s in EntityDataManager.HUDTextStatData) if (s?.NameInDatabase == slot) return HudSlotsKit.VariableOf(s.HUDTextStatProperties?.StatIntVariable);
        return null;
    }

    /// <summary>A yes/no item's value; null when there is no such item (or no Lua yet).</summary>
    static bool? Read(string name)
    {
        if (name == null) return null;
        try { var r = VeinsLuaHelper.GetVariable(name); return r.IsNil ? null : r.AsBool; } catch { return null; }
    }
}

[HarmonyPatch(typeof(Hud), nameof(Hud.AddSlotImmediately))]
static class HudSlotAdded
{
    static void Postfix(string __0) { try { HudSlots.Changed(__0); } catch (Exception e) { Plugin.Log.Warning("Top bar: " + e.Message); } }
}

[HarmonyPatch(typeof(Hud), nameof(Hud.RemoveSlotImmediately))]
static class HudSlotRemoved
{
    static void Postfix(string __0) { try { HudSlots.Changed(__0); } catch (Exception e) { Plugin.Log.Warning("Top bar: " + e.Message); } }
}

[HarmonyPatch(typeof(HUDPanel), nameof(HUDPanel.Setup), typeof(HUDPanelData))]
static class HudSlotsOnSetup
{
    static void Prefix(HUDPanelData __0) { try { HudSlots.Match(__0, "set up"); } catch (Exception e) { Plugin.Log.Warning("Top bar: " + e.Message); } }
}

[HarmonyPatch(typeof(LuaEngine), nameof(LuaEngine.ApplyVariableDump))]
static class HudSlotsAfterDump
{
    static void Postfix() => HudSlots.VariablesSet();
}

[HarmonyPatch(typeof(LuaEngine), nameof(LuaEngine.SetVariables))]
static class HudSlotsAfterDefaults
{
    static void Postfix() => HudSlots.VariablesSet();
}
