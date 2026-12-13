using System.Text.Json;
using System.Text.Json.Nodes;

namespace ModKit.Runtime;

/// <summary>
/// Edits a story pack's turn schedule (_GameFlow: Turns[].Steps[].Fragments). A "$patch" item for _GameFlow can carry
/// "$steps": a list of operations. Fragments are story fragment names (conversations, decisions, bills, ...).
/// Placing by anchor keeps working across game updates and other mods:
///   {"add": ["F"], "with": "Anchor"}            add to the step that holds Anchor (shown alongside it)
///   {"add": ["F"], "before": "Anchor"}          new step just before the step holding Anchor
///   {"add": ["F"], "after": "Anchor"}           new step just after it
///   {"add": ["F"], "turn": 2, "step": 3}        add to turn 2 step 3 (1-based)
///   {"add": ["F"], "turn": 2, "newStep": 3}     new step just before step 3 of turn 2 (count+1 appends)
///   {"remove": ["F"]}                            take F out of every step
/// An anchor is found at its first place in the schedule; give "turn" too to look only in that turn. Only one of
/// with/before/after per operation. New steps take "onStepStart" (an instruction) when given.
/// Step numbers always mean the game's own steps, as the game index lists them: steps that this or an earlier mod
/// inserted are not counted, so several mods (or several operations of one mod) numbering steps in the same turn all
/// mean the same step. "remove" takes fragments out but never deletes a step, so it shifts nothing.
/// </summary>
public static class GameFlowOps
{
    /// <summary>On each step, while mods are merged: its position among the game's own steps (0-based). Steps without
    /// it were inserted by a mod. Removed from the file once every mod is merged (<see cref="StripMarkers"/>).</summary>
    public const string Marker = "$modkitStep";

    public static void Apply(JsonObject flow, JsonElement ops, MergeRecord rec)
    {
        if (ops.ValueKind != JsonValueKind.Array) { rec.NotPlaced.Add("$steps is not a list"); return; }
        if (flow["Turns"] is not JsonArray turns) { rec.NotPlaced.Add("this item has no Turns (is it a _GameFlow item?)"); return; }
        Mark(turns);
        foreach (var op in ops.EnumerateArray())
        {
            string desc = op.GetRawText();
            try { desc = Do(turns, op) ?? desc; rec.Placed.Add(desc); }
            catch (Exception e) { rec.NotPlaced.Add($"{desc}: {e.Message}"); }
        }
    }

    /// <summary>Numbers the game's own steps, the first time any mod edits this schedule.</summary>
    static void Mark(JsonArray turns)
    {
        foreach (var steps in TurnSteps(turns))
            foreach (var s in steps.OfType<JsonObject>())
                if (s.ContainsKey(Marker)) return;
        foreach (var steps in TurnSteps(turns))
        {
            int i = 0;
            foreach (var s in steps.OfType<JsonObject>()) s[Marker] = i++;
        }
    }

    /// <summary>The _GameFlow file without the step markers; returns the text unchanged when it has none.</summary>
    public static string StripMarkers(string json)
    {
        if (!json.Contains("\"" + Marker + "\"", StringComparison.Ordinal)) return json;
        var root = JsonNode.Parse(json)!.AsObject();
        if (root["items"] is JsonArray items)
            foreach (var flow in items.OfType<JsonObject>())
                if (flow["Turns"] is JsonArray turns)
                    foreach (var steps in TurnSteps(turns))
                        foreach (var s in steps.OfType<JsonObject>()) s.Remove(Marker);
        return root.ToJsonString(Files.Json);
    }

    static string Do(JsonArray turns, JsonElement op)
    {
        if (op.ValueKind != JsonValueKind.Object) throw new Exception("an operation must be an object");
        var add = Names(op, "add");
        var remove = Names(op, "remove");
        if (remove.Count > 0)
        {
            if (add.Count > 0) throw new Exception("give add or remove, not both");
            int n = 0;
            foreach (var step in AllSteps(turns))
            {
                if (step["Fragments"] is not JsonArray fr) continue;
                for (int i = fr.Count - 1; i >= 0; i--) if (remove.Contains(NameAt(fr, i))) { fr.RemoveAt(i); n++; }
            }
            if (n == 0) throw new Exception("none of them is in the schedule" + Hint(turns, remove[0]));
            return $"removed {string.Join(", ", remove)} ({n}x)";
        }
        if (add.Count == 0) throw new Exception("nothing to add or remove");

        var anchors = new[] { "with", "before", "after" }.Where(a => op.TryGetProperty(a, out _)).ToList();
        if (anchors.Count > 1) throw new Exception($"give only one of with/before/after, not {string.Join(" and ", anchors)}");
        int? turnArg = Int(op, "turn");
        int turnNo, stepIdx; bool newStep;
        if (anchors.Count == 1)
        {
            var anchor = Str(op, anchors[0]) ?? throw new Exception($"\"{anchors[0]}\" must be a fragment name");
            if (turnArg != null) CheckTurn(turns, turnArg.Value);
            (turnNo, stepIdx) = Find(turns, anchor, turnArg);
            newStep = anchors[0] != "with";
            if (anchors[0] == "after") stepIdx++;
        }
        else
        {
            turnNo = turnArg ?? throw new Exception("give with/before/after, or turn with step or newStep");
            CheckTurn(turns, turnNo);
            var steps0 = StepsOf(turns, turnNo);
            int own = steps0.OfType<JsonObject>().Count(s => s.ContainsKey(Marker));
            int? ns = Int(op, "newStep"), st = Int(op, "step");
            if (ns != null && st != null) throw new Exception("give step or newStep, not both");
            if (ns != null)
            {
                newStep = true;
                if (ns < 1 || ns > own + 1) throw new Exception($"newStep {ns} is outside 1..{own + 1} (turn {turnNo} has {own} steps of its own)");
                stepIdx = ns == own + 1 ? steps0.Count : IndexOfOwn(steps0, ns.Value - 1);
            }
            else
            {
                newStep = false;
                if (st == null) throw new Exception("give step or newStep");
                if (st < 1 || st > own) throw new Exception($"turn {turnNo} has no step {st} (it has steps 1..{own})");
                stepIdx = IndexOfOwn(steps0, st.Value - 1);
            }
        }
        var steps = StepsOf(turns, turnNo);
        if (newStep)
        {
            if (stepIdx < 0 || stepIdx > steps.Count) throw new Exception($"step position {stepIdx + 1} is outside 1..{steps.Count + 1}");
            var frs = new JsonArray(); foreach (var a in add.Distinct()) frs.Add(a);
            steps.Insert(stepIdx, new JsonObject { ["Fragments"] = frs, ["OnStepStartInstruction"] = Str(op, "onStepStart") ?? "" });
            return $"{string.Join(", ", add)} as a new step in turn {turnNo} (now step {stepIdx + 1} of {steps.Count})";
        }
        if (stepIdx < 0 || stepIdx >= steps.Count) throw new Exception($"turn {turnNo} has no step {stepIdx + 1}");
        if (steps[stepIdx] is not JsonObject target) throw new Exception($"turn {turnNo} step {stepIdx + 1} is not a step");
        if (target["Fragments"] is not JsonArray fr2) target["Fragments"] = fr2 = new JsonArray();
        foreach (var a in add) if (!Has(fr2, a)) fr2.Add(a);
        return $"{string.Join(", ", add)} in turn {turnNo} step {stepIdx + 1}" + (OwnNo(target) is int o && o != stepIdx ? $" (the game's step {o + 1})" : "");
    }

    static void CheckTurn(JsonArray turns, int turnNo)
    {
        if (turnNo < 1 || turnNo > turns.Count) throw new Exception($"turn {turnNo} does not exist (1..{turns.Count})");
    }

    static JsonArray StepsOf(JsonArray turns, int turnNo) =>
        (turns[turnNo - 1] as JsonObject)?["Steps"] as JsonArray ?? throw new Exception($"turn {turnNo} has no steps");

    static int? OwnNo(JsonObject step) => step.TryGetPropertyValue(Marker, out var v) && v is JsonValue jv && jv.TryGetValue<int>(out var i) ? i : null;

    /// <summary>Where the game's own step number <paramref name="own"/> (0-based) is now.</summary>
    static int IndexOfOwn(JsonArray steps, int own)
    {
        for (int i = 0; i < steps.Count; i++) if (steps[i] is JsonObject s && OwnNo(s) == own) return i;
        throw new Exception($"step {own + 1} is gone");
    }

    static (int turnNo, int stepIdx) Find(JsonArray turns, string fragment, int? onlyTurn)
    {
        for (int t = 0; t < turns.Count; t++)
        {
            if (onlyTurn != null && t + 1 != onlyTurn) continue;
            if ((turns[t] as JsonObject)?["Steps"] is not JsonArray steps) continue;
            for (int s = 0; s < steps.Count; s++)
                if ((steps[s] as JsonObject)?["Fragments"] is JsonArray fr && Has(fr, fragment)) return (t + 1, s);
        }
        throw new Exception($"anchor '{fragment}' is not in the schedule{(onlyTurn != null ? $" of turn {onlyTurn}" : "")}" + Hint(turns, fragment));
    }

    /// <summary>" (did you mean X?)" when the schedule has the name in another case.</summary>
    static string Hint(JsonArray turns, string name)
    {
        foreach (var step in AllSteps(turns))
            if (step["Fragments"] is JsonArray fr)
                for (int i = 0; i < fr.Count; i++)
                    if (NameAt(fr, i) is string x && x != name && string.Equals(x, name, StringComparison.OrdinalIgnoreCase))
                        return $" (did you mean '{x}'? names are case-sensitive)";
        return "";
    }

    static IEnumerable<JsonArray> TurnSteps(JsonArray turns)
    {
        foreach (var t in turns.OfType<JsonObject>())
            if (t["Steps"] is JsonArray steps) yield return steps;
    }

    static IEnumerable<JsonObject> AllSteps(JsonArray turns)
    {
        foreach (var steps in TurnSteps(turns))
            foreach (var s in steps.OfType<JsonObject>()) yield return s;
    }

    static string NameAt(JsonArray arr, int i) => arr[i] is JsonValue v && v.TryGetValue<string>(out var s) ? s : null;

    static bool Has(JsonArray arr, string name)
    {
        for (int i = 0; i < arr.Count; i++) if (NameAt(arr, i) == name) return true;
        return false;
    }

    static List<string> Names(JsonElement op, string name)
    {
        if (!op.TryGetProperty(name, out var v)) return new();
        if (v.ValueKind == JsonValueKind.String) return v.GetString().Length > 0 ? new() { v.GetString() } : new();
        if (v.ValueKind != JsonValueKind.Array) throw new Exception($"\"{name}\" must be a name or a list of names");
        var list = new List<string>();
        foreach (var x in v.EnumerateArray())
        {
            if (x.ValueKind != JsonValueKind.String || x.GetString().Length == 0) throw new Exception($"\"{name}\" holds something that is not a name: {x.GetRawText()}");
            list.Add(x.GetString());
        }
        return list;
    }

    static string Str(JsonElement op, string name) => op.TryGetProperty(name, out var v) && v.ValueKind == JsonValueKind.String && v.GetString().Length > 0 ? v.GetString() : null;

    static int? Int(JsonElement op, string name)
    {
        if (!op.TryGetProperty(name, out var v) || v.ValueKind == JsonValueKind.Null) return null;
        if (v.ValueKind == JsonValueKind.Number && v.TryGetInt32(out var i)) return i;
        if (v.ValueKind == JsonValueKind.String && int.TryParse(v.GetString(), System.Globalization.NumberStyles.Integer, System.Globalization.CultureInfo.InvariantCulture, out var j)) return j;
        throw new Exception($"\"{name}\" must be a whole number");
    }
}
