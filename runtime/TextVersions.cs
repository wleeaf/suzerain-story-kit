using System;
using System.Collections.Generic;
using System.Text.RegularExpressions;
using HarmonyLib;
using Il2Cpp;

namespace ModKit.Runtime;

/// <summary>
/// Text versions (the editor's "other versions, shown while a rule holds"): an item's text reads one memory item,
/// {Set.Text_...}, which a repeating conditional instruction of the mod sets to the version whose rule holds. The game
/// runs such instructions only after a step or a scene, so a text shown in the middle of one (a decision a war event
/// opens, say) would show the version of the last step. Here, every time the game fills a text's {…} values, each value
/// that such an instruction keeps is brought up to date first. An instruction counts when it repeats and every row of it
/// does nothing but set the same variable (<see cref="TextVersionRow"/>), which is how the editor writes them. A text written once (a text made
/// of parts, kept as it was first written) is written only while its rule holds and it is not written yet; the mod's
/// facts are checked first, so it reads them as they stand.
/// </summary>
public static class TextVersions
{
    static readonly Regex Placeholder = new(@"\{([^{}]*)\}", RegexOptions.Compiled);
    static Dictionary<string, ConditionalInstructionData> _byVariable;
    static int _builtFrom = -1;
    static bool _busy;

    static Dictionary<string, ConditionalInstructionData> Map()
    {
        var all = EntityDataManager.ConditionalInstructionData;
        int count = all?.Count ?? 0;
        if (_byVariable != null && count == _builtFrom) return _byVariable;
        var map = new Dictionary<string, ConditionalInstructionData>(StringComparer.Ordinal);
        if (all != null)
            foreach (var ci in all)
            {
                var p = ci?.ConditionalInstructionProperties;
                var rows = p?.ConditionalInstructions;
                if (rows == null || rows.Count == 0) continue;
                // One that runs once, or only in a turn or step of its own, waits for the game.
                if (p.IsOneTime || p.CheckOnTurnNo >= 0 || p.CheckOnStepNo >= 0) continue;
                string variable = null;
                bool ok = true;
                foreach (var r in rows)
                {
                    var keeps = TextVersionRow.Keeps(r?.Instruction);
                    if (keeps == null || (variable != null && variable != keeps)) { ok = false; break; }
                    variable = keeps;
                }
                if (ok && variable != null) map[variable] = ci;
            }
        _byVariable = map; _builtFrom = count;
        return map;
    }

    /// <summary>The database is read again with other mods: the records too.</summary>
    internal static void Forget() { _byVariable = null; _builtFrom = -1; }

    static bool WrittenOnce(ConditionalInstructionData ci)
    {
        var rows = ci.ConditionalInstructionProperties?.ConditionalInstructions;
        return rows != null && rows.Count > 0 && (rows[0]?.Instruction ?? "").Contains(TextVersionRow.WrittenOnceMark);
    }

    internal static string Value(string name)
    {
        try { return VeinsLuaHelper.GetVariable(name)?.AsString ?? ""; } catch { return ""; }
    }

    /// <summary>Brings the versions a text shows up to date.</summary>
    public static void Refresh(string text)
    {
        if (_busy || string.IsNullOrEmpty(text) || text.IndexOf('{') < 0) return;
        _busy = true;
        try
        {
            var map = Map();
            if (map.Count == 0) return;
            bool factsChecked = false;
            foreach (Match m in Placeholder.Matches(text))
            {
                var name = m.Groups[1].Value.Trim();
                if (!map.TryGetValue(name, out var ci)) continue;
                // A text written once (its instruction says so) is written from the facts as they stand: check them
                // first, the way a turn's start does, unless it is written already.
                if (!factsChecked && WrittenOnce(ci) && string.IsNullOrEmpty(Value(name))) { TurnStart.Refresh(); factsChecked = true; }
                ConditionalInstructionHelper.Evaluate(ci);
            }
        }
        catch (Exception e) { Plugin.Log.Warning("Text versions: " + e.Message); }
        finally { _busy = false; }
    }
}

[HarmonyPatch(typeof(StringExtensions), nameof(StringExtensions.ToVariableFormatted))]
static class TextVersionsOnFormat
{
    static void Prefix(ref string text)
    {
        using var _ = Perf.Time("TextVersions");
        TextVersions.Refresh(text);
        try
        {
            if (string.IsNullOrEmpty(text) || text.IndexOf('{') < 0) return;
            int lang = LocalisationHooks.Shown();
            if (!Localisation.HasValues(lang)) return;
            var t = Localisation.Slots(lang, text, TextVersions.Value);
            if (!ReferenceEquals(t, text) && t != text) text = t;
        }
        catch (Exception e) { Plugin.Log.Warning("Translations: values: " + e.Message); }
    }
}

/// <summary>
/// The game checks its repeating conditional instructions when a scene, a step or a turn ends, never when a turn
/// begins. So in the first scene of a turn, a mod's facts and text versions still hold what they were at the end of the
/// last turn: a fact that copies the turn number is one behind. Once the turn's start instruction has run (the turn
/// number is set), this checks the mod-added instructions the editor writes to be checked after every scene and step
/// (facts, text versions, text edits, relations, lasting changes), in the mod's order. They only mirror the state, so an
/// extra check changes nothing else; instructions that fire once when a rule comes true (checked per step only) are
/// left to the game.
/// </summary>
public static class TurnStart
{
    static List<ConditionalInstructionData> _mine;

    static List<ConditionalInstructionData> Mine()
    {
        if (_mine != null) return _mine;
        var keys = new List<string>();
        foreach (var rec in Plugin.LastMerge)
            if (rec.Error == null && !rec.ModLeftOut && rec.File.StartsWith("ConditionalInstructionData", StringComparison.Ordinal))
                keys.AddRange(rec.Added);
        var byKey = new Dictionary<string, ConditionalInstructionData>(StringComparer.Ordinal);
        var all = EntityDataManager.ConditionalInstructionData;
        if (all != null)
            foreach (var ci in all)
            {
                if (ci == null) continue;
                if (ci.NameInDatabase != null) byKey[ci.NameInDatabase] = ci;
                if (ci.Id != null) byKey[ci.Id] = ci;
            }
        var list = new List<ConditionalInstructionData>();
        foreach (var k in keys)
        {
            if (!byKey.TryGetValue(k, out var ci)) continue;
            var p = ci.ConditionalInstructionProperties;
            if (p == null || p.IsOneTime || !p.CheckPerStep || !p.CheckPerStoryFragment || p.CheckOnTurnNo >= 0 || p.CheckOnStepNo >= 0) continue;
            if (!list.Contains(ci)) list.Add(ci);
        }
        if (all != null && all.Count > 0) _mine = list;
        return list;
    }

    public static void Refresh()
    {
        foreach (var ci in Mine())
        {
            try { ConditionalInstructionHelper.Evaluate(ci); }
            catch (Exception e) { Plugin.Log.Warning($"Turn start: {ci.NameInDatabase}: {e.Message}"); }
        }
    }
}

/// <summary>After the new turn's number is set (AdvanceTurn) and after its start instruction runs: both, as which comes
/// last in the game's end-of-turn coroutine is not certain, and checking twice is harmless.</summary>
[HarmonyPatch(typeof(GameFlow), nameof(GameFlow.AdvanceTurn))]
static class TurnStartFacts
{
    static void Postfix()
    {
        using var _ = Perf.Time("TurnStart");
        try { TurnStart.Refresh(); } catch (Exception e) { Plugin.Log.Warning("Turn start: " + e.Message); }
        try { MapPaintBridge.Refresh("a turn began"); } catch (Exception e) { Plugin.Log.Warning("Map paint: " + e.Message); }
    }
}

[HarmonyPatch(typeof(GameFlow), nameof(GameFlow.RunTurnStartInstruction))]
static class TurnStartFactsAfterInstruction
{
    static void Postfix() { try { TurnStart.Refresh(); } catch (Exception e) { Plugin.Log.Warning("Turn start: " + e.Message); } }
}
