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
///   {"add": ["F"], "turn": 2, "newStep": 3}     new step at position 3 of turn 2 (count+1 appends)
///   {"remove": ["F"]}                            take F out of every step
/// New steps take "onStepStart" (an instruction) when given.
/// </summary>
public static class GameFlowOps
{
    public static void Apply(JsonObject flow, JsonElement ops, MergeRecord rec)
    {
        if (ops.ValueKind != JsonValueKind.Array) { rec.NotPlaced.Add("$steps is not a list"); return; }
        var turns = flow["Turns"] as JsonArray;
        if (turns == null) { rec.NotPlaced.Add("game flow has no Turns"); return; }
        foreach (var op in ops.EnumerateArray())
        {
            string desc = op.GetRawText();
            try { desc = Do(turns, op) ?? desc; rec.Placed.Add(desc); }
            catch (Exception e) { rec.NotPlaced.Add($"{desc}: {e.Message}"); }
        }
    }

    static string Do(JsonArray turns, JsonElement op)
    {
        var add = Names(op, "add");
        var remove = Names(op, "remove");
        if (remove.Count > 0)
        {
            int n = 0;
            foreach (var step in AllSteps(turns))
            {
                var fr = (JsonArray)step["Fragments"];
                for (int i = fr.Count - 1; i >= 0; i--) if (remove.Contains(fr[i]!.GetValue<string>())) { fr.RemoveAt(i); n++; }
            }
            if (n == 0) throw new Exception("none of them is in the schedule");
            return $"removed {string.Join(", ", remove)}";
        }
        if (add.Count == 0) throw new Exception("nothing to add or remove");

        string anchor = Str(op, "with") ?? Str(op, "before") ?? Str(op, "after");
        int turnNo, stepIdx; bool newStep;
        if (anchor != null)
        {
            (turnNo, stepIdx) = Find(turns, anchor);
            newStep = Str(op, "with") == null;
            if (Str(op, "after") != null) stepIdx++;
        }
        else
        {
            turnNo = Int(op, "turn") ?? throw new Exception("give with/before/after or turn");
            newStep = Int(op, "newStep") != null;
            stepIdx = (Int(op, "newStep") ?? Int(op, "step") ?? throw new Exception("give step or newStep")) - 1;
        }
        if (turnNo < 1 || turnNo > turns.Count) throw new Exception($"turn {turnNo} does not exist (1..{turns.Count})");
        var steps = (JsonArray)turns[turnNo - 1]!["Steps"];
        if (newStep)
        {
            if (stepIdx < 0 || stepIdx > steps.Count) throw new Exception($"step position {stepIdx + 1} is outside 1..{steps.Count + 1}");
            var frs = new JsonArray(); foreach (var a in add) frs.Add(a);
            steps.Insert(stepIdx, new JsonObject { ["Fragments"] = frs, ["OnStepStartInstruction"] = Str(op, "onStepStart") ?? "" });
            return $"{string.Join(", ", add)} as new turn {turnNo} step {stepIdx + 1}";
        }
        if (stepIdx < 0 || stepIdx >= steps.Count) throw new Exception($"turn {turnNo} has no step {stepIdx + 1}");
        var fr2 = (JsonArray)steps[stepIdx]!["Fragments"];
        foreach (var a in add) if (!Has(fr2, a)) fr2.Add(a);
        return $"{string.Join(", ", add)} in turn {turnNo} step {stepIdx + 1}";
    }

    static (int turnNo, int stepIdx) Find(JsonArray turns, string fragment)
    {
        for (int t = 0; t < turns.Count; t++)
        {
            var steps = (JsonArray)turns[t]!["Steps"];
            for (int s = 0; s < steps.Count; s++)
                if (Has((JsonArray)steps[s]!["Fragments"], fragment)) return (t + 1, s);
        }
        throw new Exception($"anchor '{fragment}' is not in the schedule");
    }

    static IEnumerable<JsonObject> AllSteps(JsonArray turns)
    {
        foreach (JsonNode t in turns)
            foreach (JsonNode s in (JsonArray)t["Steps"]) yield return (JsonObject)s;
    }

    static bool Has(JsonArray arr, string name)
    {
        foreach (JsonNode x in arr) if (x != null && x.GetValue<string>() == name) return true;
        return false;
    }

    static List<string> Names(JsonElement op, string name)
    {
        if (!op.TryGetProperty(name, out var v)) return new();
        if (v.ValueKind == JsonValueKind.String) return new() { v.GetString() };
        return v.EnumerateArray().Select(x => x.GetString()).ToList();
    }
    static string Str(JsonElement op, string name) => op.TryGetProperty(name, out var v) && v.ValueKind == JsonValueKind.String ? v.GetString() : null;
    static int? Int(JsonElement op, string name) => op.TryGetProperty(name, out var v) && v.ValueKind == JsonValueKind.Number ? v.GetInt32() : null;
}
