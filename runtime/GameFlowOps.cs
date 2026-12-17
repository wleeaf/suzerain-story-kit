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
///
/// "$turns" (applied before "$steps" of the same item) adds chapters and changes chapter cards:
///   {"newTurn": "Name", "after": 4, "title": "Three Weeks Later", "image": "mod:x/card", "onStart": "…", "steps": 2}
///       a new turn of the mod (a chapter) after the game's turn 4: its steps (empty, 1 when "steps" is left out) come
///       after every step of turn 4, opened by its own chapter card; "after" may name an earlier chapter instead, to
///       come right after it. "onStart" runs when the chapter begins.
///   {"card": 4, "title": "…", "image": "…"}     change turn 4's chapter card (a field left out stays); "card" may name
///                                                 a chapter too.
/// A chapter is not a turn of the game's own: the game's data compares the turn number with fixed numbers about a
/// thousand times (scenes, instructions, resource lines, save entries), so a real turn put in the middle would make
/// every later turn's content run a turn early. A chapter runs inside the game's turn it follows, as that turn's last
/// steps: the turn number stays the game's, and a save made in a chapter is a save of that turn.
/// In "$steps", "turn" may name a chapter: "step" and "newStep" then count the chapter's own steps.
///
/// "$steps" can also change the code of the game's own steps and turns (Story Kit 0.3.0), each guarded by the fingerprint
/// of the game's code: {"code": "stepStart" | "turnStart" | "turnCondition", …}, see <see cref="DoCode"/>.
/// </summary>
public static class GameFlowOps
{
    /// <summary>On each step, while mods are merged: its position among the game's own steps (0-based). Steps without
    /// it were inserted by a mod. Removed from the file once every mod is merged (<see cref="StripMarkers"/>).</summary>
    public const string Marker = "$modkitStep";
    /// <summary>On each step of a mod's chapter, while mods are merged: the chapter's name.</summary>
    public const string ChapterMarker = "$modkitChapter";
    /// <summary>On a chapter's own steps: its position among them (0-based); steps put into a chapter later lack it.</summary>
    public const string ChapterStepMarker = "$modkitChapterStep";
    /// <summary>On a chapter's first step: its card ({"title", "image", "mod"}).</summary>
    public const string CardMarker = "$modkitCard";
    /// <summary>On a turn whose card a mod changed: the mod.</summary>
    public const string CardByMarker = "$modkitCardBy";

    /// <summary>A chapter's card, where the game shows it: the story, the turn and the step (1-based) it begins at.</summary>
    public sealed record Chapter(string Pack, string Name, int Turn, int Step, string Title, string Image, string Mod);
    /// <summary>The chapters of the loaded mods, found when the schedule's markers are removed (after every mod merged).</summary>
    public static readonly List<Chapter> Chapters = new();

    /// <summary>"$turns": new chapters and changed cards.</summary>
    public static void ApplyTurns(JsonObject flow, JsonElement ops, MergeRecord rec)
    {
        if (ops.ValueKind != JsonValueKind.Array) { rec.NotPlaced.Add("$turns is not a list"); return; }
        if (flow["Turns"] is not JsonArray turns) { rec.NotPlaced.Add("this item has no Turns (is it a _GameFlow item?)"); return; }
        Mark(turns);
        foreach (var op in ops.EnumerateArray())
        {
            string desc = op.GetRawText();
            try { desc = DoTurn(turns, op, rec) ?? desc; rec.Placed.Add(desc); }
            catch (Exception e) { rec.NotPlaced.Add($"{desc}: {e.Message}"); }
        }
    }

    static string DoTurn(JsonArray turns, JsonElement op, MergeRecord rec)
    {
        if (op.ValueKind != JsonValueKind.Object) throw new Exception("an operation must be an object");
        bool isNew = op.TryGetProperty("newTurn", out _), isCard = op.TryGetProperty("card", out var cardRef);
        if (isNew == isCard) throw new Exception("give newTurn or card");
        string title = op.TryGetProperty("title", out var tv) ? tv.ValueKind == JsonValueKind.String ? tv.GetString() : throw new Exception("\"title\" must be a text") : null;
        string image = op.TryGetProperty("image", out var iv) ? iv.ValueKind == JsonValueKind.String ? iv.GetString() : throw new Exception("\"image\" must be a text") : null;
        if (isCard)
        {
            if (title == null && image == null) throw new Exception("give title or image (or both)");
            if (cardRef.ValueKind == JsonValueKind.String && !int.TryParse(cardRef.GetString(), out _))
            {
                var name = cardRef.GetString();
                var all = ChapterSteps(turns, name).Select(x => x.step).ToList();
                if (all.Count == 0) throw new Exception($"no chapter is called '{name}'" + ChapterHint(turns, name));
                var first = all.FirstOrDefault(x => x[CardMarker] is JsonObject) ?? all[0];
                var card = first[CardMarker] as JsonObject ?? new JsonObject();
                if (title != null) card["title"] = title;
                if (image != null) card["image"] = image;
                first[CardMarker] = card;
                return $"chapter {name}: card changed";
            }
            int t = Int(op, "card") ?? throw new Exception("\"card\" must be a turn number or a chapter's name");
            CheckTurn(turns, t);
            var turn = (JsonObject)turns[t - 1]!;
            if (turn[CardByMarker] is JsonValue by && by.TryGetValue<string>(out var prev) && prev != rec.ModId)
                rec.Notes.Add($"turn {t}'s card was changed by mod '{prev}' (loaded earlier) too; this one's change is shown");
            if (title != null) turn["TransitionTitle"] = title;
            if (image != null) turn["TransitionImage"] = image;
            turn[CardByMarker] = rec.ModId;
            return $"turn {t}: card changed" + (title != null ? $" (title \"{title.Replace("<br>", " / ")}\")" : "") + (image != null ? $" (picture {(image.Length > 0 ? image : "none")})" : "");
        }
        var chapter = Str(op, "newTurn") ?? throw new Exception("\"newTurn\" must be the chapter's name");
        if (int.TryParse(chapter, out _)) throw new Exception("a chapter's name can't be a number");
        if (ChapterSteps(turns, chapter).Any()) throw new Exception($"a chapter called '{chapter}' is already in the schedule (added by an earlier mod?)");
        int count = Int(op, "steps") ?? 1;
        if (count < 1 || count > 50) throw new Exception("\"steps\" must be 1..50");
        int turnNo, at;
        if (op.TryGetProperty("after", out var after) && after.ValueKind == JsonValueKind.String && !int.TryParse(after.GetString(), out _))
        {
            var other = after.GetString();
            var steps0 = ChapterSteps(turns, other).ToList();
            if (steps0.Count == 0) throw new Exception($"no chapter is called '{other}'");
            turnNo = steps0[^1].turn;
            at = StepsOf(turns, turnNo).IndexOf(steps0[^1].step) + 1;
        }
        else
        {
            turnNo = Int(op, "after") ?? throw new Exception("give \"after\": the game's turn (or a chapter) it comes after");
            CheckTurn(turns, turnNo);
            at = StepsOf(turns, turnNo).Count;   // after every step of the turn, the chapters other mods put there included
        }
        var steps = StepsOf(turns, turnNo);
        for (int i = 0; i < count; i++)
        {
            var s = new JsonObject { ["Fragments"] = new JsonArray(), ["OnStepStartInstruction"] = "", [ChapterMarker] = chapter, [ChapterStepMarker] = i };
            // The card and the chapter's start instruction go to whichever step is the chapter's first once every mod
            // is merged (a mod may put a step before this one): see StripMarkers.
            if (i == 0) s[CardMarker] = new JsonObject { ["title"] = title ?? "", ["image"] = image ?? "", ["mod"] = rec.ModId, ["onStart"] = Str(op, "onStart") ?? "" };
            steps.Insert(at + i, s);
        }
        return $"chapter {chapter} after turn {turnNo}, {count} step{(count == 1 ? "" : "s")} (steps {at + 1}..{at + count} of {steps.Count})";
    }

    /// <summary>A chapter's steps in order, with the turn they are in.</summary>
    static IEnumerable<(int turn, JsonObject step)> ChapterSteps(JsonArray turns, string name)
    {
        for (int t = 0; t < turns.Count; t++)
            if ((turns[t] as JsonObject)?["Steps"] is JsonArray steps)
                foreach (var s in steps.OfType<JsonObject>())
                    if (ChapterOf(s) == name) yield return (t + 1, s);
    }

    static string ChapterOf(JsonObject step) => step[ChapterMarker] is JsonValue v && v.TryGetValue<string>(out var s) ? s : null;

    public static void Apply(JsonObject flow, JsonElement ops, MergeRecord rec)
    {
        if (ops.ValueKind != JsonValueKind.Array) { rec.NotPlaced.Add("$steps is not a list"); return; }
        if (flow["Turns"] is not JsonArray turns) { rec.NotPlaced.Add("this item has no Turns (is it a _GameFlow item?)"); return; }
        Mark(turns);
        foreach (var op in ops.EnumerateArray())
        {
            string desc = op.GetRawText();
            try { desc = Do(turns, op, rec) ?? desc; rec.Placed.Add(desc); }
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
    public static string StripMarkers(string json) => StripMarkers(json, null);

    /// <summary>The same, noting the chapters' cards (where each chapter begins) in <paramref name="chapters"/>, and
    /// the mods' start code of each pack's turn 1 step 1 in <paramref name="firstStarts"/> (see <see cref="FirstStarts"/>).</summary>
    public static string StripMarkers(string json, List<Chapter> chapters, List<FirstStart> firstStarts = null)
    {
        if (!json.Contains("\"" + Marker + "\"", StringComparison.Ordinal) && !json.Contains("\"" + ChapterMarker + "\"", StringComparison.Ordinal)
            && !json.Contains("\"" + CardByMarker + "\"", StringComparison.Ordinal) && !json.Contains("\"" + CodeMarker + "\"", StringComparison.Ordinal)) return json;
        var root = JsonNode.Parse(json)!.AsObject();
        if (root["items"] is JsonArray items)
            foreach (var flow in items.OfType<JsonObject>())
                if (flow["Turns"] is JsonArray turns)
                {
                    var pack = flow["StoryPack"] is JsonValue pv && pv.TryGetValue<string>(out var ps) ? ps : "";
                    for (int t = 0; t < turns.Count; t++)
                    {
                        if (turns[t] is not JsonObject turn) continue;
                        turn.Remove(CardByMarker); turn.Remove(CodeMarker);
                        if (turn["Steps"] is not JsonArray steps) continue;
                        // Each chapter begins at its first step: its card is shown there and its start instruction runs there.
                        var firsts = new Dictionary<string, int>(StringComparer.Ordinal);
                        for (int i = 0; i < steps.Count; i++)
                            if (steps[i] is JsonObject s && ChapterOf(s) is string c) firsts.TryAdd(c, i);
                        for (int i = 0; i < steps.Count; i++)
                        {
                            if (steps[i] is not JsonObject s || s[CardMarker] is not JsonObject card) continue;
                            var name = ChapterOf(s) ?? "";
                            var at = firsts.TryGetValue(name, out var f) ? f : i;
                            var start = Text(card, "onStart");
                            if (start.Trim().Length > 0 && steps[at] is JsonObject first)
                            {
                                var own = Text(first, "OnStepStartInstruction");
                                first["OnStepStartInstruction"] = own.Trim().Length == 0 ? start : start.TrimEnd() + "\n" + own;
                            }
                            chapters?.Add(new Chapter(pack, name, t + 1, at + 1, Text(card, "title"), Text(card, "image"), Text(card, "mod")));
                        }
                        // (Only in a schedule a mod edited: Mark numbered every one of its game steps.)
                        if (t == 0 && firstStarts != null && steps.Count > 0 && steps[0] is JsonObject s0 && TurnSteps(turns).Any(x => x.OfType<JsonObject>().Any(y => OwnNo(y) != null)))
                        {
                            // A step of the game's: the mods' part of its start; a step a mod put first: all of it.
                            var (code, by) = OwnNo(s0) != null
                                ? ((s0[CodeMarker] as JsonObject)?["OnStepStartInstruction"] is JsonObject mk ? (Text(mk, NewGameKey), Text(mk, "by")) : ("", ""))
                                : (Text(s0, "OnStepStartInstruction"), ChapterOf(s0) is string c0 ? $"chapter {c0}" : "a mod's new step");
                            if (code.Trim().Length > 0) firstStarts.Add(new FirstStart(pack, code, by));
                        }
                        foreach (var s in steps.OfType<JsonObject>())
                            foreach (var m in new[] { Marker, ChapterMarker, ChapterStepMarker, CardMarker, CodeMarker }) s.Remove(m);
                    }
                }
        return root.ToJsonString(Files.Json);
    }

    static string Text(JsonObject o, string k) => o[k] is JsonValue v && v.TryGetValue<string>(out var s) ? s : "";

    static string Do(JsonArray turns, JsonElement op, MergeRecord rec)
    {
        if (op.ValueKind != JsonValueKind.Object) throw new Exception("an operation must be an object");
        if (op.TryGetProperty("code", out _)) return DoCode(turns, op, rec);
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
        // "turn" is a game turn's number or a chapter's name.
        string chapter = op.TryGetProperty("turn", out var tp) && tp.ValueKind == JsonValueKind.String && !int.TryParse(tp.GetString(), out _) ? tp.GetString() : null;
        int? turnArg = chapter != null ? ChapterTurn(turns, chapter) : Int(op, "turn");
        string where = chapter != null ? $"chapter {chapter}" : null;
        int turnNo, stepIdx; bool newStep;
        if (anchors.Count == 1)
        {
            var anchor = Str(op, anchors[0]) ?? throw new Exception($"\"{anchors[0]}\" must be a fragment name");
            if (turnArg != null) CheckTurn(turns, turnArg.Value);
            (turnNo, stepIdx) = Find(turns, anchor, turnArg, chapter);
            newStep = anchors[0] != "with";
            if (anchors[0] == "after") stepIdx++;
            // a new step next to a chapter's step belongs to that chapter
            if (newStep) chapter = ChapterOf(StepsOf(turns, turnNo)[anchors[0] == "after" ? stepIdx - 1 : stepIdx] as JsonObject);
        }
        else
        {
            turnNo = turnArg ?? throw new Exception("give with/before/after, or turn with step or newStep");
            CheckTurn(turns, turnNo);
            where ??= $"turn {turnNo}";
            var steps0 = StepsOf(turns, turnNo);
            // the game's own steps of the turn, or the chapter's own steps
            Func<JsonObject, int?> ownNo = chapter == null ? OwnNo : s => ChapterOf(s) == chapter ? ChapterNo(s) : null;
            int own = steps0.OfType<JsonObject>().Count(s => ownNo(s) != null);
            int? ns = Int(op, "newStep"), st = Int(op, "step");
            if (ns != null && st != null) throw new Exception("give step or newStep, not both");
            if (ns != null)
            {
                newStep = true;
                if (ns < 1 || ns > own + 1) throw new Exception($"newStep {ns} is outside 1..{own + 1} ({where} has {own} steps of its own)");
                // A new last step of a game turn goes before the chapters that follow the turn; of a chapter, after its
                // last step.
                stepIdx = ns <= own ? IndexOf(steps0, ownNo, ns.Value - 1)
                    : chapter == null ? FirstChapterIndex(steps0)
                    : steps0.IndexOf(steps0.OfType<JsonObject>().Last(s => ChapterOf(s) == chapter)) + 1;
            }
            else
            {
                newStep = false;
                if (st == null) throw new Exception("give step or newStep");
                if (st < 1 || st > own) throw new Exception($"{where} has no step {st} (it has steps 1..{own})");
                stepIdx = IndexOf(steps0, ownNo, st.Value - 1);
            }
        }
        var steps = StepsOf(turns, turnNo);
        if (newStep)
        {
            if (stepIdx < 0 || stepIdx > steps.Count) throw new Exception($"step position {stepIdx + 1} is outside 1..{steps.Count + 1}");
            var frs = new JsonArray(); foreach (var a in add.Distinct()) frs.Add(a);
            var ns2 = new JsonObject { ["Fragments"] = frs, ["OnStepStartInstruction"] = Str(op, "onStepStart") ?? "" };
            if (chapter != null) ns2[ChapterMarker] = chapter;
            steps.Insert(stepIdx, ns2);
            return $"{string.Join(", ", add)} as a new step in turn {turnNo}{(chapter != null ? $" (chapter {chapter})" : "")} (now step {stepIdx + 1} of {steps.Count})";
        }
        if (stepIdx < 0 || stepIdx >= steps.Count) throw new Exception($"turn {turnNo} has no step {stepIdx + 1}");
        if (steps[stepIdx] is not JsonObject target) throw new Exception($"turn {turnNo} step {stepIdx + 1} is not a step");
        if (target["Fragments"] is not JsonArray fr2) target["Fragments"] = fr2 = new JsonArray();
        foreach (var a in add) if (!Has(fr2, a)) fr2.Add(a);
        return $"{string.Join(", ", add)} in turn {turnNo} step {stepIdx + 1}" + (OwnNo(target) is int o && o != stepIdx ? $" (the game's step {o + 1})" : "")
            + (ChapterOf(target) is string c ? $" (chapter {c} step {(ChapterNo(target) is int k ? (k + 1).ToString() : "added")})" : "");
    }

    /// <summary>On a step or turn whose code a mod changed, while mods are merged: the field's value as the game has it
    /// (before any mod) and the first mod that changed it, {"Field": {"game": "…", "by": "mod"}}.</summary>
    public const string CodeMarker = "$modkitCode";
    const string NewGameKey = "mods";

    /// <summary>Turn 1 step 1's start code that mods added, per story pack: the game begins a new game in that step
    /// without running its start (GameFlow.AdvanceTurn runs a step's start for turns 2 on only), so NewGameStart runs this
    /// once when a new game's first turn begins. The game's own code there stays unrun, as in the game.</summary>
    public sealed record FirstStart(string Pack, string Code, string By);
    public static readonly List<FirstStart> FirstStarts = new();

    /// <summary>"code": the instructions of the game's own steps and turns, and a turn's condition.
    ///   {"code": "stepStart", "with": "Anchor" | "turn": 2, "step": 3, "mode": "set" | "append", "expression": "…", "expect": "…"}
    ///   {"code": "turnStart", "turn": 2 | "with": "Anchor", "mode": "set" | "append", "expression": "…", "expect": "…"}
    ///   {"code": "turnCondition", "turn": 2 | "with": "Anchor", "mode": "set" | "and" | "or", "expression": "…", "expect": "…"}
    /// stepStart is the step's OnStepStartInstruction (run when the step begins), turnStart the turn's
    /// OnTurnStartInstruction, turnCondition the turn's Condition (a turn whose condition fails is skipped; "" always
    /// plays). "expect" is the fingerprint (Fingerprint.Text) of the game's own value, before any mod: an operation whose
    /// expect no longer fits is not applied and is reported (the game changed it since the mod was written). It is needed
    /// for set, and, or; append may leave it out. "only" (a rule) makes the change hold only while the rule does (the
    /// game's code and the mod's side by side behind it, as a conversation edit's setCode writes). When an earlier mod
    /// changed the same field, the change goes on top of it and the clash is noted.</summary>
    static string DoCode(JsonArray turns, JsonElement op, MergeRecord rec)
    {
        var what = Str(op, "code") ?? throw new Exception("\"code\" must be stepStart, turnStart or turnCondition");
        if (what is not ("stepStart" or "turnStart" or "turnCondition")) throw new Exception($"\"code\" is '{what}'; use stepStart, turnStart or turnCondition");
        if (op.TryGetProperty("add", out _) || op.TryGetProperty("remove", out _)) throw new Exception("a code operation adds and removes no fragments");
        bool cond = what == "turnCondition";
        var mode = Str(op, "mode") ?? "set";
        if (!(cond ? mode is "set" or "and" or "or" : mode is "set" or "append"))
            throw new Exception(cond ? $"a turn's condition can be set, or combined with \"and\" or \"or\" (not '{mode}')" : $"an instruction can be set, or added to with \"append\" (not '{mode}')");
        if (!op.TryGetProperty("expression", out var ev) || ev.ValueKind != JsonValueKind.String) throw new Exception("give \"expression\": the new code");
        var add = ev.GetString();
        if (cond && mode != "set" && add.Trim().Length == 0) throw new Exception("a rule to combine with the turn's condition is empty");
        var expect = op.TryGetProperty("expect", out var xv) && xv.ValueKind == JsonValueKind.String ? xv.GetString() : null;
        if (expect == null && mode != "append") throw new Exception("give \"expect\": the fingerprint of the game's own code, so a game update that changes it is noticed");
        var only = (Str(op, "only") ?? "").Trim();
        // An empty condition is one that always holds (the turn always plays): behind a rule, that is "true".
        if (cond && add.Trim().Length == 0 && only.Length > 0) add = "true";

        // Where: the step holding an anchor ("with"), or a turn and (for a step) one of its own steps.
        string chapter = op.TryGetProperty("turn", out var tp) && tp.ValueKind == JsonValueKind.String && !int.TryParse(tp.GetString(), out _) ? tp.GetString() : null;
        int? turnArg = chapter != null ? ChapterTurn(turns, chapter) : Int(op, "turn");
        int turnNo; int stepIdx = -1;
        var anchor = Str(op, "with");
        if (op.TryGetProperty("before", out _) || op.TryGetProperty("after", out _) || op.TryGetProperty("newStep", out _))
            throw new Exception("a code operation names a step with \"with\", or \"turn\" and \"step\"");
        if (anchor != null)
        {
            if (turnArg != null) CheckTurn(turns, turnArg.Value);
            (turnNo, stepIdx) = Find(turns, anchor, turnArg, chapter);
        }
        else
        {
            turnNo = turnArg ?? throw new Exception("give \"with\" (a fragment of the step) or \"turn\"");
            CheckTurn(turns, turnNo);
            if (what == "stepStart")
            {
                var steps0 = StepsOf(turns, turnNo);
                Func<JsonObject, int?> ownNo = chapter == null ? OwnNo : s => ChapterOf(s) == chapter ? ChapterNo(s) : null;
                int own = steps0.OfType<JsonObject>().Count(s => ownNo(s) != null);
                int st = Int(op, "step") ?? throw new Exception("give \"step\": which of the turn's steps");
                if (st < 1 || st > own) throw new Exception($"{(chapter != null ? $"chapter {chapter}" : $"turn {turnNo}")} has no step {st} (it has steps 1..{own})");
                stepIdx = IndexOf(steps0, ownNo, st - 1);
            }
        }
        if (what != "stepStart" && chapter != null) throw new Exception("a chapter of a mod is not a turn of the game: its start is its first step's (code stepStart)");
        JsonObject target; string field;
        if (what == "stepStart")
        {
            target = StepsOf(turns, turnNo)[stepIdx] as JsonObject ?? throw new Exception($"turn {turnNo} step {stepIdx + 1} is not a step");
            field = "OnStepStartInstruction";
        }
        else
        {
            target = turns[turnNo - 1] as JsonObject ?? throw new Exception($"turn {turnNo} is not a turn");
            field = cond ? "Condition" : "OnTurnStartInstruction";
        }
        var where = what == "stepStart"
            ? $"turn {turnNo} step {stepIdx + 1}" + (OwnNo(target) is int o && o != stepIdx ? $" (the game's step {o + 1})" : "") + (ChapterOf(target) is string c ? $" (chapter {c})" : "")
            : $"turn {turnNo}";
        var label = what == "stepStart" ? "start instruction" : cond ? "condition" : "start instruction";

        var now = Text(target, field);
        var marks = target[CodeMarker] as JsonObject;
        var mark = marks?[field] as JsonObject;
        var game = mark != null ? Text(mark, "game") : now;
        var by = mark != null ? Text(mark, "by") : null;
        if (expect != null && Fingerprint.Text(game) != expect)
            throw new Exception($"the game changed the {label} of {where} since the mod was written; not changed");
        if (by != null && by != rec.ModId)
            rec.Notes.Add($"{where}: the {label} was changed by mod '{by}' (loaded earlier) too; this change goes on top of it");
        var next = ConversationEdits.Combine(cond, mode, now, add, only);
        if (mark == null)
        {
            if (marks == null) target[CodeMarker] = marks = new JsonObject();
            marks[field] = mark = new JsonObject { ["game"] = now, ["by"] = rec.ModId };
        }
        target[field] = next;
        // The mods' part alone (the field as it would be had the game's own code been empty): a new game begins in turn 1
        // step 1 without running that step's start, so the runtime runs this part there once (NewGameStart).
        if (what == "stepStart") mark[NewGameKey] = ConversationEdits.Combine(false, mode, Text(mark, NewGameKey), add, only);
        return $"{where}: {label} {(mode == "set" ? (add.Trim().Length == 0 && !cond ? "emptied" : "set") : mode == "append" ? "added to" : $"combined ({mode})")}" + (only.Length > 0 ? $" while {only}" : "");
    }

    static int ChapterTurn(JsonArray turns, string chapter) =>
        ChapterSteps(turns, chapter).Select(x => (int?)x.turn).FirstOrDefault() ?? throw new Exception($"no chapter is called '{chapter}'" + ChapterHint(turns, chapter));

    static string ChapterHint(JsonArray turns, string name)
    {
        var all = AllSteps(turns).Select(ChapterOf).Where(c => c != null).Distinct().ToList();
        var near = all.FirstOrDefault(c => string.Equals(c, name, StringComparison.OrdinalIgnoreCase));
        return near != null ? $" (did you mean '{near}'? names are case-sensitive)" : all.Count > 0 ? $" (chapters: {string.Join(", ", all)})" : " (no mod loaded before it adds one)";
    }

    static int? ChapterNo(JsonObject step) => step.TryGetPropertyValue(ChapterStepMarker, out var v) && v is JsonValue jv && jv.TryGetValue<int>(out var i) ? i : null;

    /// <summary>Where the step numbered <paramref name="own"/> (0-based, by <paramref name="no"/>) is now.</summary>
    static int IndexOf(JsonArray steps, Func<JsonObject, int?> no, int own)
    {
        for (int i = 0; i < steps.Count; i++) if (steps[i] is JsonObject s && no(s) == own) return i;
        throw new Exception($"step {own + 1} is gone");
    }

    /// <summary>The position of the first chapter step in a turn (the turn's own end), or the end of the list.</summary>
    static int FirstChapterIndex(JsonArray steps)
    {
        for (int i = 0; i < steps.Count; i++) if (steps[i] is JsonObject s && ChapterOf(s) != null) return i;
        return steps.Count;
    }

    static void CheckTurn(JsonArray turns, int turnNo)
    {
        if (turnNo < 1 || turnNo > turns.Count) throw new Exception($"turn {turnNo} does not exist (1..{turns.Count})");
    }

    static JsonArray StepsOf(JsonArray turns, int turnNo) =>
        (turns[turnNo - 1] as JsonObject)?["Steps"] as JsonArray ?? throw new Exception($"turn {turnNo} has no steps");

    static int? OwnNo(JsonObject step) => step.TryGetPropertyValue(Marker, out var v) && v is JsonValue jv && jv.TryGetValue<int>(out var i) ? i : null;

    static (int turnNo, int stepIdx) Find(JsonArray turns, string fragment, int? onlyTurn, string onlyChapter = null)
    {
        for (int t = 0; t < turns.Count; t++)
        {
            if (onlyTurn != null && t + 1 != onlyTurn) continue;
            if ((turns[t] as JsonObject)?["Steps"] is not JsonArray steps) continue;
            for (int s = 0; s < steps.Count; s++)
                if (steps[s] is JsonObject so && (onlyChapter == null || ChapterOf(so) == onlyChapter) && so["Fragments"] is JsonArray fr && Has(fr, fragment)) return (t + 1, s);
        }
        throw new Exception($"anchor '{fragment}' is not in the schedule{(onlyChapter != null ? $" of chapter {onlyChapter}" : onlyTurn != null ? $" of turn {onlyTurn}" : "")}" + Hint(turns, fragment));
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
